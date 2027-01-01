import { Buffer } from "node:buffer";
import { createHash, createHmac } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { createSecretEnvelope, hashPassword } from "@arrpilot/security";
import { applyMigrations } from "../test/prisma-fixture.mjs";
import { enableDatabaseWal } from "./wal-maintenance.mjs";
import { insertSessionAssuranceWithinWriter } from "./mfa-policy-store.mjs";
import { readWebSessionUnderStartupLease } from "./web-session-reader.js";
import {
  invitationDigest,
  invitationLifetimeMs,
} from "./local-invitation-token.js";
import {
  administerWebAccountUnderLease,
  readWebAdminInvitationsUnderLease,
  type AdminAccountCommand,
} from "./web-account-administration.js";
const at = 1800000000000;
const admin = "fixture-admin",
  other = "fixture-other",
  observer = "fixture-observer",
  adminEmail = "admin@fixture.invalid",
  otherEmail = "other@fixture.invalid",
  inviteEmail = "invite@fixture.invalid",
  observerEmail = "observer@fixture.invalid";
const password = "An explicitly fictitious Web administrator password";
const key = Buffer.alloc(32, 7),
  seed = Buffer.alloc(20, 8);
const vault = createSecretEnvelope(
  "fixture-key",
  new Map([["fixture-key", key]]),
);
const adminDigest = Buffer.alloc(32, 41),
  otherDigest = Buffer.alloc(32, 42),
  observerDigest = Buffer.alloc(32, 43);
let root: string,
  base: string,
  n = 0;
function dbWork<T>(file: string, work: (db: DatabaseSync) => T) {
  const db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON");
    return work(db);
  } finally {
    db.close();
  }
}
function codeNow(now: number) {
  const block = Buffer.alloc(8);
  block.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const mac = createHmac("sha1", seed).update(block).digest();
  return String(
    (mac.readUInt32BE(mac[mac.length - 1]! & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}
beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "arrpilot-admin-web-fixture-"));
  base = join(root, "base.db");
  applyMigrations(base);
  await enableDatabaseWal(base);
  const hash = await hashPassword(password);
  dbWork(base, (db) => {
    db.prepare(
      "INSERT INTO installation_settings VALUES(1,'fr','Europe/Paris')",
    ).run();
    for (const [actor, email, role, digest, sid] of [
      [
        admin,
        adminEmail,
        "administrator",
        adminDigest,
        "a0000000-0000-4000-8000-000000000001",
      ],
      [
        other,
        otherEmail,
        "administrator",
        otherDigest,
        "a0000000-0000-4000-8000-000000000002",
      ],
      [
        observer,
        observerEmail,
        "observer",
        observerDigest,
        "a0000000-0000-4000-8000-000000000003",
      ],
    ] as const) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, email, role);
      db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
        actor,
        hash,
        at - 60000,
      );
      const factor = actor + "-factor";
      db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
        factor,
        actor,
        vault.seal(seed, { purpose: "totp", ownerId: actor, recordId: factor }),
        at - 60000,
        at - 30000,
        Math.floor((at - 30000) / 30000),
      );
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        sid,
        actor,
        digest,
        at - 3000,
        at - 2000,
        at + 300000,
      );
      expect(insertSessionAssuranceWithinWriter(db, sid, actor, "mfa")).toBe(
        true,
      );
    }
  });
});
afterAll(() => {
  seed.fill(0);
  key.fill(0);
  rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const file = join(root, "case-" + ++n + ".db");
  copyFileSync(base, file);
  let now = at,
    monotonic = 100;
  const controller = new AbortController();
  const run = (
    command: unknown,
    options: {
      actor?: string;
      digest?: Uint8Array;
      password?: unknown;
      code?: unknown;
      confirmed?: unknown;
      open?: typeof vault.open;
    } = {},
  ) =>
    administerWebAccountUnderLease(
      file,
      options.actor ?? admin,
      options.digest ?? adminDigest,
      command,
      options.password ?? password,
      options.code ?? codeNow(now),
      options.confirmed ?? true,
      options.open ?? vault.open,
      controller.signal,
      () => now,
      () => monotonic,
    );
  return {
    file,
    run,
    controller,
    advance: (ms: number) => {
      now += ms;
      monotonic += ms;
    },
    pending: () =>
      readWebAdminInvitationsUnderLease(file, admin, adminDigest, now),
  };
}
const invite: AdminAccountCommand = {
  action: "invite",
  email: inviteEmail,
  role: "user",
};
const disable: AdminAccountCommand = {
  action: "disable",
  email: otherEmail,
  role: "administrator",
};
test("admin invites once and cancels exact invitation; no bearer is persisted or listed", async () => {
  const f = fixture();
  expect(f.pending()).toEqual([]);
  const result = await f.run(invite);
  expect(result?.kind).toBe("issued");
  if (result?.kind !== "issued") throw Error("fixture");
  expect(result.expiresAtMs).toBe(at + invitationLifetimeMs);
  const pending = f.pending();
  expect(pending).toEqual([
    {
      invitationId: expect.any(String),
      email: inviteEmail,
      role: "user",
      expiresAtMs: result.expiresAtMs,
    },
  ]);
  expect(JSON.stringify(pending)).not.toContain(result.token);
  dbWork(f.file, (db) => {
    expect(
      db
        .prepare(
          "SELECT token_digest AS digest FROM offline_account_invitations",
        )
        .get()?.digest,
    ).toBe(invitationDigest(result.token));
    expect(
      db
        .prepare(
          "SELECT count(*) AS n FROM user_accounts WHERE email_normalized=?",
        )
        .get(inviteEmail)?.n,
    ).toBe(0);
  });
  expect(await f.run(invite)).toBeNull();
  f.advance(30000);
  expect(await f.run(invite)).toBeNull();
  expect(
    await f.run({
      action: "cancel-invitation",
      email: inviteEmail,
      invitationId: "a0000000-0000-4000-8000-000000000001",
    }),
  ).toBeNull();
  expect(
    await f.run({
      action: "cancel-invitation",
      email: inviteEmail,
      invitationId: pending![0]!.invitationId,
    }),
  ).toEqual({ kind: "cancelled" });
  expect(f.pending()).toEqual([]);
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT action FROM offline_invitation_events ORDER BY observed_at_ms",
        )
        .all()
        .map((row) => row.action),
    ),
  ).toEqual(["issued", "cancelled"]);
});
test("confirmed admin disables another account, revokes old access, never disables self", async () => {
  const f = fixture();
  expect(await f.run({ ...disable, email: adminEmail })).toBeNull();
  expect(await f.run({ ...disable, role: "observer" })).toBeNull();
  expect(await f.run(disable)).toEqual({ kind: "disabled" });
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare("SELECT is_active AS active FROM user_accounts WHERE id=?")
          .get(other)?.active,
    ),
  ).toBe(0);
  expect(await readWebSessionUnderStartupLease(f.file, otherDigest)).toBeNull();
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM web_session_security_evidence WHERE user_id=?",
          )
          .get(other)?.n,
    ),
  ).toBe(0);
  expect(
    await readWebSessionUnderStartupLease(f.file, adminDigest),
  ).toMatchObject({ userId: admin });
  expect(await f.run(disable)).toBeNull();
});
test("observer, forged digest, bad password/code, malformed action and absent confirmation are denied", async () => {
  const f = fixture();
  expect(
    readWebAdminInvitationsUnderLease(f.file, observer, observerDigest, at),
  ).toBeNull();
  for (const options of [
    { actor: observer, digest: observerDigest },
    { digest: otherDigest },
    { password: "Wrong but sufficiently long password" },
    { code: "12345" },
    { confirmed: false },
  ])
    expect(await f.run(invite, options)).toBeNull();
  expect(await f.run({ ...invite, role: "custom" })).toBeNull();
  expect(await f.run({ ...invite, unexpected: true })).toBeNull();
  expect(await f.run({ ...invite, email: adminEmail })).toBeNull();
  expect(f.pending()).toEqual([]);
  expect(await f.run(invite)).toMatchObject({ kind: "issued" });
});
test("role or policy changes while proof is being checked invalidate the action", async () => {
  for (const sql of [
    "UPDATE user_accounts SET role_key='observer' WHERE id='fixture-admin'",
    "UPDATE installation_mfa_policy SET revision=revision+1 WHERE singleton=1",
  ]) {
    const f = fixture();
    const open: typeof vault.open = (encoded, context) => {
      dbWork(f.file, (db) => db.exec(sql));
      return vault.open(encoded, context);
    };
    expect(await f.run(invite, { open })).toBeNull();
    expect(
      dbWork(
        f.file,
        (db) =>
          db
            .prepare("SELECT count(*) AS n FROM offline_account_invitations")
            .get()?.n,
      ),
    ).toBe(0);
  }
});
test("concurrent confirmation consumes one fresh factor and one invitation", async () => {
  const f = fixture();
  const results = await Promise.all([
    f.run(invite),
    f.run({ ...invite, email: "second@fixture.invalid" }),
  ]);
  expect(results.filter((x) => x?.kind === "issued")).toHaveLength(1);
  expect(f.pending()).toHaveLength(1);
});
test("aborted or expired proof never mutates; failure of audit rolls back state and factor", async () => {
  const f = fixture();
  f.controller.abort();
  expect(await f.run(invite)).toBeNull();
  const g = fixture();
  dbWork(g.file, (db) =>
    db.exec(
      "CREATE TRIGGER fixture_fail_audit BEFORE INSERT ON offline_invitation_events BEGIN SELECT RAISE(ABORT,'fixture'); END;",
    ),
  );
  expect(await g.run(invite)).toBeNull();
  expect(g.pending()).toEqual([]);
  dbWork(g.file, (db) => db.exec("DROP TRIGGER fixture_fail_audit"));
  expect(await g.run(invite)).toMatchObject({ kind: "issued" });
  const h = fixture();
  const open: typeof vault.open = (encoded, context) => {
    h.advance(120000);
    return vault.open(encoded, context);
  };
  expect(await h.run(invite, { open })).toBeNull();
  expect(h.pending()).toEqual([]);
});
test("a stale target role is rechecked in the writer after password and factor verification", async () => {
  const f = fixture();
  const open: typeof vault.open = (encoded, context) => {
    dbWork(f.file, (db) =>
      db.exec(
        "UPDATE user_accounts SET role_key='observer' WHERE id='fixture-other'",
      ),
    );
    return vault.open(encoded, context);
  };
  expect(await f.run(disable, { open })).toBeNull();
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare("SELECT is_active AS active FROM user_accounts WHERE id=?")
          .get(other)?.active,
    ),
  ).toBe(1);
  // No factor step consumed by the failed stale action.
  expect(await f.run({ ...disable, role: "observer" })).toEqual({
    kind: "disabled",
  });
});

test("administrator can create, revise, assign and disable a delegated role only with fresh proof and exact target; no administrator escalation", async () => {
  const f = fixture(),
    role = "custom:family";
  const { administerWebCustomRoleUnderLease, readWebCustomRolesUnderLease } =
    await import("./web-custom-role-admin.js");
  let now = at;
  const run = (
    command: unknown,
    actor = admin,
    digest: Uint8Array = adminDigest,
  ) =>
    administerWebCustomRoleUnderLease(
      f.file,
      actor,
      digest,
      command,
      password,
      codeNow(now),
      true,
      vault.open,
      f.controller.signal,
      () => now,
      () => 100,
    );
  expect(
    readWebCustomRolesUnderLease(f.file, observer, observerDigest, now),
  ).toBeNull();
  expect(
    await run({
      action: "create",
      roleKey: role,
      permissions: ["library:read", "installation:administration"],
    }),
  ).toBeNull();
  expect(
    await run(
      { action: "create", roleKey: role, permissions: ["library:read"] },
      observer,
      observerDigest,
    ),
  ).toBeNull();
  expect(
    await run({
      action: "create",
      roleKey: role,
      permissions: ["library:read", "calendar:read"],
    }),
  ).toEqual({ kind: "created" });
  expect(readWebCustomRolesUnderLease(f.file, admin, adminDigest, now)).toEqual(
    [
      {
        roleKey: role,
        revision: 1,
        permissions: ["library:read", "calendar:read"],
        inUse: 0,
      },
    ],
  );
  now += 30000;
  const assign = {
    action: "assign",
    email: observerEmail,
    expectedRoleKey: "observer",
    expectedRoleRevision: null,
    expectedAssignmentRevision: 1,
    roleKey: role,
    roleRevision: 1,
  };
  expect(
    await run({
      ...assign,
      email: otherEmail,
      expectedRoleKey: "administrator",
    }),
  ).toBeNull();
  expect(await run({ ...assign, expectedAssignmentRevision: 2 })).toBeNull();
  expect(await run(assign)).toEqual({ kind: "assigned" });
  expect(
    await readWebSessionUnderStartupLease(f.file, observerDigest),
  ).toBeNull();
  expect(
    readWebCustomRolesUnderLease(f.file, admin, adminDigest, now)?.[0]?.inUse,
  ).toBe(1);
  now += 30000;
  expect(
    await run({ action: "delete", roleKey: role, expectedRevision: 1 }),
  ).toBeNull();
  expect(
    await run({
      action: "update",
      roleKey: role,
      expectedRevision: 2,
      permissions: ["library:read"],
    }),
  ).toBeNull();
  expect(
    await run({
      action: "update",
      roleKey: role,
      expectedRevision: 1,
      permissions: ["library:read"],
    }),
  ).toEqual({ kind: "updated" });
  now += 30000;
  expect(
    await run({
      ...assign,
      expectedRoleKey: role,
      expectedRoleRevision: 2,
      expectedAssignmentRevision: 2,
      roleKey: "administrator",
      roleRevision: null,
    }),
  ).toBeNull();
  expect(
    await run({
      action: "disable",
      email: observerEmail,
      expectedRoleKey: role,
      expectedRoleRevision: 1,
      expectedAssignmentRevision: 2,
    }),
  ).toBeNull();
  expect(
    await run({
      action: "disable",
      email: observerEmail,
      expectedRoleKey: role,
      expectedRoleRevision: 2,
      expectedAssignmentRevision: 2,
    }),
  ).toEqual({ kind: "disabled" });
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare("SELECT is_active AS active FROM user_accounts WHERE id=?")
          .get(observer)?.active,
    ),
  ).toBe(0);
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT action FROM custom_role_admin_events ORDER BY observed_at_ms",
        )
        .all()
        .map((row) => row.action),
    ),
  ).toEqual([
    "role-created",
    "role-assigned",
    "role-updated",
    "custom-account-disabled",
  ]);
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM user_accounts WHERE role_key='administrator' AND is_active=1",
          )
          .get()?.n,
    ),
  ).toBe(2);
});

test("source grants require current admin proof, exact source and account revisions; revoke/regrant invalidates stale review without disturbing another source", async () => {
  const f = fixture(),
    role = "custom:family-grants",
    source = "arr-11111111-1111-4111-8111-111111111111",
    second = "arr-22222222-2222-4222-8222-222222222222",
    foreign = "arr-33333333-3333-4333-8333-333333333333";
  const {
    administerWebCustomRoleUnderLease,
    readWebRoleAdministrationSnapshotUnderLease,
  } = await import("./web-custom-role-admin.js");
  const { insertCustomRoleDefinitionWithinWriter } =
    await import("./custom-role-store.mjs");
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    expect(
      insertCustomRoleDefinitionWithinWriter(
        db,
        role,
        ["library:read", "media:search", "media:add"],
        at - 2000,
      ),
    ).toBeTruthy();
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id=?").run(
      role,
      observer,
    );
    for (const [i, id] of [source, second, foreign].entries()) {
      db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
        id,
        "radarr",
        id,
      );
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        id,
        "https://radarr.fixture.invalid/",
        vault.seal(Buffer.from("fixture-key"), {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: id,
        }),
        "192.168.10.2",
        "7.0.3.10918",
        at - 5000,
        `a0000000-0000-4000-8000-00000000000${i + 1}`,
      );
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        i === 2 ? other : admin,
        id,
      );
    }
    db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'write')").run(
      observer,
      second,
    );
    db.exec("COMMIT");
  });
  let now = at;
  const run = (c: unknown, actor = admin, digest: Uint8Array = adminDigest) =>
    administerWebCustomRoleUnderLease(
      f.file,
      actor,
      digest,
      c,
      password,
      codeNow(now),
      true,
      vault.open,
      f.controller.signal,
      () => now,
      () => 100,
    );
  function review(id = source) {
    const view = readWebRoleAdministrationSnapshotUnderLease(
      f.file,
      admin,
      adminDigest,
      1,
      now,
    );
    expect(view?.sources.map((s) => s.id)).toEqual([source, second]);
    const s = view?.sources.find((s) => s.id === id),
      a = view?.targets.find((a) => a.email === observerEmail),
      g = a?.grants.find((g) => g.sourceId === id);
    if (!s || !a || !g) throw Error("nonexistent review");
    return {
      action: "source-grant",
      email: a.email,
      expectedRoleKey: a.roleKey,
      expectedRoleRevision: a.roleRevision,
      expectedAssignmentRevision: a.assignmentRevision,
      sourceId: s.id,
      sourceRevision: s.revision,
      expectedLevel: g.level,
      expectedGrantRevision: g.revision,
    };
  }
  const initial = review();
  expect(initial.expectedLevel).toBe("none");
  expect(
    await run({ ...initial, level: "read", sourceId: foreign }),
  ).toBeNull();
  expect(
    await run({ ...initial, level: "read", expectedAssignmentRevision: 99 }),
  ).toBeNull();
  expect(
    await run({ ...initial, level: "read" }, other, otherDigest),
  ).toBeNull();
  expect(await run({ ...initial, level: "read" })).toEqual({
    kind: "source-grant-changed",
  });
  const read = review();
  expect(read.expectedLevel).toBe("read");
  expect(read.expectedGrantRevision).toMatch(/^[a-f0-9]{32}$/u);
  now += 30000;
  expect(await run({ ...read, level: "write" })).toEqual({
    kind: "source-grant-changed",
  });
  const write = review();
  expect(write.expectedLevel).toBe("write");
  expect(
    dbWork(
      f.file,
      (db) =>
        db
          .prepare(
            "SELECT count(*) AS n FROM arr_targeted_search_grants WHERE user_id=?",
          )
          .get(observer)?.n,
    ),
  ).toBe(0);
  function approvalReview() {
    const view = readWebRoleAdministrationSnapshotUnderLease(
      f.file,
      admin,
      adminDigest,
      1,
      now,
    );
    const a = view?.targets.find((a) => a.email === observerEmail),
      native = a?.nativeApprovals.find(
        (n) => n.sourceId === source && n.operation === "movie-addition",
      );
    if (!a || !native) throw Error("missing native review");
    return {
      action: "native-approval",
      email: write.email,
      expectedRoleKey: write.expectedRoleKey,
      expectedRoleRevision: write.expectedRoleRevision,
      expectedAssignmentRevision: write.expectedAssignmentRevision,
      sourceId: write.sourceId,
      sourceRevision: write.sourceRevision,
      expectedGrantRevision: write.expectedGrantRevision,
      operation: native.operation,
      expectedEpoch: native.epoch,
      expectedApprovalRevision: native.revision,
    };
  }
  const beforeNative = approvalReview();
  now += 30000;
  expect(
    await run({ ...beforeNative, operation: "series-addition", enable: true }),
  ).toBeNull();
  expect(await run({ ...beforeNative, enable: true })).toEqual({
    kind: "native-approval-changed",
  });
  const approved = approvalReview();
  expect(approved.expectedEpoch).toMatch(/^[a-f0-9-]{36}$/u);
  expect(review().expectedGrantRevision).toBe(write.expectedGrantRevision);
  dbWork(f.file, (db) =>
    db
      .prepare("INSERT INTO arr_movie_addition_grants VALUES(?,?,?,?,?)")
      .run(
        observer,
        second,
        "a0000000-0000-4000-8000-000000000002",
        "b0000000-0000-4000-8000-000000000002",
        at,
      ),
  );
  now += 30000;
  expect(await run({ ...approved, enable: false })).toEqual({
    kind: "native-approval-changed",
  });
  const revoked = approvalReview();
  expect(revoked.expectedEpoch).toBeNull();
  expect(revoked.expectedApprovalRevision).not.toBe(
    beforeNative.expectedApprovalRevision,
  );
  now += 30000;
  expect(await run({ ...beforeNative, enable: true })).toBeNull();
  expect(await run({ ...revoked, enable: true })).toEqual({
    kind: "native-approval-changed",
  });
  expect(approvalReview().expectedEpoch).not.toBe(approved.expectedEpoch);
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT enabled FROM custom_native_approval_events ORDER BY observed_at_ms",
        )
        .all(),
    ),
  ).toEqual([{ enabled: 1 }, { enabled: 0 }, { enabled: 1 }]);
  now += 30000;
  expect(await run({ ...write, level: "none" })).toEqual({
    kind: "source-grant-changed",
  });
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT instance_id AS id FROM arr_movie_addition_grants WHERE user_id=? ORDER BY instance_id",
        )
        .all(observer),
    ),
  ).toEqual([{ id: second }]);
  const removed = review();
  expect(removed.expectedLevel).toBe("none");
  expect(removed.expectedGrantRevision).not.toBe(initial.expectedGrantRevision);
  now += 30000;
  expect(await run({ ...initial, level: "read" })).toBeNull();
  expect(await run({ ...removed, level: "read" })).toEqual({
    kind: "source-grant-changed",
  });
  now += 30000;
  expect(await run({ ...read, level: "none" })).toBeNull();
  expect(review(second).expectedLevel).toBe("write");
  expect(
    dbWork(f.file, (db) =>
      db
        .prepare(
          "SELECT before_level,after_level FROM custom_source_grant_events ORDER BY observed_at_ms",
        )
        .all(),
    ),
  ).toEqual([
    { before_level: "none", after_level: "read" },
    { before_level: "read", after_level: "write" },
    { before_level: "write", after_level: "none" },
    { before_level: "none", after_level: "read" },
  ]);
}, 15000);

test("custom native authority demands exact current MFA session, operation role, HTTPS pin, generic write and independent native epoch", async () => {
  const f = fixture(),
    role = "custom:native-operator",
    radarr = "arr-11111111-1111-4111-8111-111111111111",
    sonarr = "arr-22222222-2222-4222-8222-222222222222",
    unqualified = "arr-33333333-3333-4333-8333-333333333333",
    session = "a0000000-0000-4000-8000-000000000099",
    digest = Buffer.alloc(32, 99);
  const { businessPermissions } = await import("@arrpilot/security");
  const {
    insertCustomRoleDefinitionWithinWriter,
    updateCustomRoleDefinitionWithinWriter,
  } = await import("./custom-role-store.mjs");
  const {
    customNativeOperations,
    readCustomNativeWriteAuthority,
    readCustomNativeApprovalTarget,
    changeCustomNativeApprovalWithinWriter,
  } = await import("./custom-native-authority.mjs");
  const operations = [
    ["targeted-search", "arr_targeted_search_grants", radarr],
    ["release-grab", "arr_release_grab_grants", radarr],
    ["movie-addition", "arr_movie_addition_grants", radarr],
    ["movie-monitoring", "arr_movie_monitoring_grants", radarr],
    ["series-addition", "arr_series_addition_grants", sonarr],
    ["episode-monitoring", "arr_episode_monitoring_grants", sonarr],
    ["series-policy", "arr_series_policy_grants", sonarr],
    ["season-policy", "arr_season_policy_grants", sonarr],
  ] as const;
  const activation = (source: string) =>
    source === radarr
      ? "a0000000-0000-4000-8000-000000000001"
      : "a0000000-0000-4000-8000-000000000002";
  const epochs: string[] = [];
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    expect(
      insertCustomRoleDefinitionWithinWriter(
        db,
        role,
        businessPermissions,
        at - 2000,
      ),
    ).toBeTruthy();
    db.prepare("UPDATE user_accounts SET role_key=? WHERE id=?").run(
      role,
      observer,
    );
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      session,
      observer,
      digest,
      at - 1000,
      at - 1000,
      at + 300000,
    );
    expect(
      insertSessionAssuranceWithinWriter(db, session, observer, "mfa", 1),
    ).toBe(true);
    for (const [source, kind, v] of [
      [radarr, "radarr", "7.0.3.10918"],
      [sonarr, "sonarr", "4.0.20.3014"],
      [unqualified, "radarr", "7.0.3.10919"],
    ] as const) {
      db.prepare("INSERT INTO arr_instances VALUES(?,?,?,1)").run(
        source,
        kind,
        source,
      );
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
      ).run(
        source,
        "https://arr.fixture.invalid/",
        vault.seal(Buffer.from("fixture-key"), {
          purpose: "arr-api-key",
          ownerId: "arrpilot-instance",
          recordId: source,
        }),
        "192.168.10.2",
        v,
        at - 5000,
        source === unqualified
          ? "a0000000-0000-4000-8000-000000000003"
          : activation(source),
      );
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?, 'write')").run(
        observer,
        source,
      );
    }
    db.exec("COMMIT");
  });
  const check = (
    operation: string,
    sourceId = radarr,
    expectedEpoch?: string,
    sessionDigest: Uint8Array = digest,
  ) =>
    dbWork(f.file, (db) =>
      readCustomNativeWriteAuthority(db, {
        actorId: observer,
        sourceId,
        operation,
        channel: "web",
        expectedEpoch,
        sessionDigest,
        now: at,
      }),
    );
  expect(new Set(customNativeOperations)).toEqual(
    new Set(operations.map((x) => x[0])),
  );
  expect(check("movie-addition")).toBeNull();
  expect(
    dbWork(f.file, (db) =>
      readCustomNativeApprovalTarget(db, {
        actorId: observer,
        sourceId: radarr,
        operation: "movie-addition",
        expectedRoleKey: role,
        expectedRoleRevision: 1,
        expectedAssignmentRevision: 2,
      }),
    ),
  ).toMatchObject({ writeEpoch: null, writeHeld: false });
  dbWork(f.file, (db) => {
    db.prepare("INSERT INTO arr_movie_addition_grants VALUES(?,?,?,?,?)").run(
      observer,
      radarr,
      activation(radarr),
      "b0000000-0000-4000-8000-000000000001",
      at,
    );
  });
  expect(check("movie-addition")).toBeNull(); // a legacy/raw row is not a custom approval
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    const target = (operation: string, sourceId: string) =>
      readCustomNativeApprovalTarget(db, {
        actorId: observer,
        sourceId,
        operation,
        expectedRoleKey: role,
        expectedRoleRevision: 1,
        expectedAssignmentRevision: 2,
      });
    const raw = target("movie-addition", radarr);
    if (!raw) throw Error("fixture raw approval");
    expect(
      changeCustomNativeApprovalWithinWriter(db, raw, false, at),
    ).toBeTruthy();
    for (const [op, , source] of operations) {
      const candidate = target(op, source);
      if (!candidate) throw Error("fixture target");
      const next = changeCustomNativeApprovalWithinWriter(
        db,
        candidate,
        true,
        at,
      );
      if (!next?.writeEpoch) throw Error("fixture approval");
      epochs.push(next.writeEpoch);
    }
    db.exec("COMMIT");
  });
  for (const [i, [op, , source]] of operations.entries()) {
    expect(check(op, source, epochs[i])).toMatchObject({
      operation: op,
      instanceLevel: "write",
      writeEpoch: epochs[i],
      roleRevision: 1,
      assignmentRevision: 2,
    });
    expect(check(op, source, epochs[(i + 1) % operations.length])).toBeNull();
    expect(check(op, unqualified)).toBeNull();
  }
  const timeSpy = vi.spyOn(Date, "now").mockReturnValue(at);
  try {
    const materials = await import("./arr-active-connection.js");
    const readers = [
      [materials.readActiveMovieAdditionMaterialUnderLease, radarr, 2],
      [materials.readActiveMovieMonitoringMaterialUnderLease, radarr, 3],
      [materials.readActiveSeriesAdditionMaterialUnderLease, sonarr, 4],
      [materials.readActiveEpisodeMonitoringMaterialUnderLease, sonarr, 5],
      [materials.readActiveSeriesMonitoringPolicyMaterialUnderLease, sonarr, 6],
      [materials.readActiveSeasonMonitoringPolicyMaterialUnderLease, sonarr, 7],
    ] as const;
    const proof = {
      channel: "web" as const,
      roleKey: role,
      roleRevision: 1,
      assignmentRevision: 2,
    };
    const secret = Buffer.from("fixture-key"),
      keyDigest = createHash("sha256").update(secret).digest();
    for (const [reader, source, ordinal] of readers) {
      const args = [
        f.file,
        observer,
        source,
        "https://arr.fixture.invalid/",
        "192.168.10.2",
        keyDigest,
        digest,
        vault.open,
      ] as const;
      expect(reader(...args)).toBeNull();
      expect(
        reader(...args, undefined, undefined, undefined, {
          ...proof,
          assignmentRevision: 99,
        }),
      ).toBeNull();
      const binding = reader(...args, undefined, undefined, undefined, proof);
      if (!binding || Buffer.isBuffer(binding))
        throw Error("missing actual native binding");
      expect(binding.writeEpoch).toBe(epochs[ordinal]);
      expect(
        reader(
          ...args,
          binding.revision,
          binding.activationId,
          epochs[(ordinal + 1) % epochs.length],
          proof,
        ),
      ).toBeNull();
      const material = reader(
        ...args,
        binding.revision,
        binding.activationId,
        binding.writeEpoch,
        proof,
      );
      expect(material).toEqual(secret);
      if (Buffer.isBuffer(material)) material.fill(0);
    }
    const {
      reserveMovieAdditionUnderLease,
      claimMovieAdditionUnderLease,
      admitMovieAdditionUnderLease,
      settleMovieAdditionUnderLease,
      readMovieAdditionReceiptUnderLease,
    } = await import("./arr-movie-addition-ledger.mjs");
    const intent = {
      operationId: "c0000000-0000-4000-8000-000000000001",
      source: radarr,
      activationId: activation(radarr),
      writeEpoch: epochs[2]!,
      channel: "web" as const,
      tmdbId: 123,
      profileId: 1,
      folderId: 1,
      tagIds: [],
      minimumAvailability: "released" as const,
      mode: "monitor-only" as const,
      evidenceDigest: "d".repeat(64),
    };
    expect(
      reserveMovieAdditionUnderLease(f.file, observer, digest, {
        ...intent,
        channel: "mcp",
      }),
    ).toEqual({ state: "denied" });
    expect(
      reserveMovieAdditionUnderLease(f.file, observer, digest, intent),
    ).toMatchObject({ state: "reserved" });
    const claim = claimMovieAdditionUnderLease(
      f.file,
      observer,
      digest,
      intent,
    );
    if (claim.state !== "claimed") throw Error("native intent not claimed");
    expect(
      admitMovieAdditionUnderLease(
        f.file,
        observer,
        digest,
        intent,
        claim.claimId,
      ),
    ).toEqual({ state: "admitted" });
    dbWork(f.file, (db) => {
      db.exec("BEGIN IMMEDIATE");
      const candidate = readCustomNativeApprovalTarget(db, {
        actorId: observer,
        sourceId: radarr,
        operation: "movie-addition",
        expectedRoleKey: role,
        expectedRoleRevision: 1,
        expectedAssignmentRevision: 2,
      });
      if (!candidate) throw Error("native revoke fixture");
      expect(
        changeCustomNativeApprovalWithinWriter(db, candidate, false, at),
      ).toBeTruthy();
      db.exec("COMMIT");
    });
    expect(
      settleMovieAdditionUnderLease(
        f.file,
        observer,
        digest,
        intent,
        claim.claimId,
        { state: "accepted", nativeMovieId: 10 },
      ),
    ).toEqual({ state: "denied" });
    expect(
      dbWork(
        f.file,
        (db) =>
          db
            .prepare("SELECT state FROM arr_movie_addition_intents WHERE id=?")
            .get(intent.operationId)?.state,
      ),
    ).toBe("outcome-unknown");
    expect(
      readMovieAdditionReceiptUnderLease(
        f.file,
        observer,
        digest,
        intent.operationId,
      ),
    ).toMatchObject({
      state: "observed",
      receipt: { state: "outcome-unknown" },
    });
    expect(
      readMovieAdditionReceiptUnderLease(
        f.file,
        admin,
        adminDigest,
        intent.operationId,
      ),
    ).toEqual({ state: "denied" });
    // Reapprove only to continue the remaining isolated role/hold denial tests.
    dbWork(f.file, (db) => {
      db.exec("BEGIN IMMEDIATE");
      const candidate = readCustomNativeApprovalTarget(db, {
        actorId: observer,
        sourceId: radarr,
        operation: "movie-addition",
        expectedRoleKey: role,
        expectedRoleRevision: 1,
        expectedAssignmentRevision: 2,
      });
      if (!candidate) throw Error("native reapproval fixture");
      expect(
        changeCustomNativeApprovalWithinWriter(db, candidate, true, at)
          ?.writeEpoch,
      ).not.toBe(intent.writeEpoch);
      db.exec("COMMIT");
    });
    const { captureCustomCommandWebProof } =
      await import("./custom-native-authority.mjs");
    const { parseCommandLedgerRequest, runCommandLedgerUnderLease } =
      await import("./arr-command-ledger.mjs");
    const targeted = {
      ...proof,
      operation: "targeted-search" as const,
      sessionDigest: digest,
      sourceId: radarr,
      expectedEpoch: epochs[0]!,
    };
    const release = {
      ...proof,
      operation: "release-grab" as const,
      sessionDigest: digest,
      sourceId: radarr,
      expectedEpoch: epochs[1]!,
    };
    const captured = captureCustomCommandWebProof(targeted);
    expect(Buffer.from(captured?.sessionDigest ?? [])).toEqual(digest);
    expect(captured?.sessionDigest).not.toBe(digest);
    captured?.sessionDigest.fill(0);
    expect(digest).toEqual(Buffer.alloc(32, 99));
    expect(
      captureCustomCommandWebProof({ ...targeted, unexpected: true }),
    ).toBeNull();
    const targetArgs = [
      f.file,
      observer,
      radarr,
      "https://arr.fixture.invalid/",
      "192.168.10.2",
      keyDigest,
      vault.open,
    ] as const;
    expect(
      materials.readActiveArrMaterialUnderLease(...targetArgs, undefined, true),
    ).toBeNull();
    const targetedBinding = materials.readActiveArrMaterialUnderLease(
      ...targetArgs,
      undefined,
      true,
      undefined,
      undefined,
      targeted,
    );
    if (
      !targetedBinding ||
      Buffer.isBuffer(targetedBinding) ||
      !("writeEpoch" in targetedBinding)
    )
      throw Error("missing targeted binding");
    expect(targetedBinding.writeEpoch).toBe(epochs[0]);
    const targetedKey = materials.readActiveArrMaterialUnderLease(
      ...targetArgs,
      targetedBinding.revision,
      true,
      targetedBinding.writeEpoch,
      undefined,
      targeted,
    );
    expect(targetedKey).toEqual(secret);
    if (Buffer.isBuffer(targetedKey)) targetedKey.fill(0);
    expect(
      materials.readActiveArrMaterialUnderLease(
        ...targetArgs,
        targetedBinding.revision,
        true,
        epochs[1],
        undefined,
        targeted,
      ),
    ).toBeNull();
    expect(
      materials.readActiveArrMaterialUnderLease(
        ...targetArgs,
        undefined,
        true,
        undefined,
        undefined,
        release,
      ),
    ).toBeNull();
    expect(
      materials.readReleaseGrabAccessUnderLease(
        f.file,
        observer,
        radarr,
        digest,
      ),
    ).toBeNull();
    const releaseBinding = materials.readReleaseGrabAccessUnderLease(
      f.file,
      observer,
      radarr,
      digest,
      release,
    );
    if (!releaseBinding?.writeEpoch) throw Error("missing release binding");
    expect(releaseBinding.writeEpoch).toBe(epochs[1]);
    const releaseKey = materials.readActiveReleaseGrabKeyUnderLease(
      ...targetArgs,
      releaseBinding.revision,
      releaseBinding.activationId,
      releaseBinding.writeEpoch,
      digest,
      release,
    );
    expect(releaseKey).toEqual(secret);
    releaseKey?.fill(0);
    expect(
      materials.readActiveReleaseGrabKeyUnderLease(
        ...targetArgs,
        releaseBinding.revision,
        releaseBinding.activationId,
        releaseBinding.writeEpoch,
        digest,
        targeted,
      ),
    ).toBeNull();
    const run = (
      action: string,
      value: unknown,
      custom?: typeof targeted | typeof release,
    ) => {
      const request = parseCommandLedgerRequest(action, observer, value);
      if (!request) throw Error("invalid test command");
      return runCommandLedgerUnderLease(f.file, request, custom);
    };
    const target = { kind: "film" as const, movieId: 201, tmdbId: 301 },
      searchId = "c0000000-0000-4000-8000-000000000002",
      releaseId = "c0000000-0000-4000-8000-000000000003";
    const search = {
      sourceId: radarr,
      operationId: searchId,
      operation: "targeted-search",
      channel: "web",
      target,
    };
    expect(run("reserve", search)).toEqual({ state: "not-visible" });
    expect(run("reserve", { ...search, channel: "mcp" }, targeted)).toEqual({
      state: "not-visible",
    });
    expect(
      run("reserve", search, { ...targeted, expectedEpoch: epochs[1]! }),
    ).toEqual({ state: "not-visible" });
    expect(run("reserve", search, release)).toEqual({ state: "not-visible" });
    expect(
      run("preflight", { sourceId: radarr, targets: [target] }, targeted),
    ).toMatchObject({
      state: "preflight",
      entries: [{ target, conflict: "none-observed" }],
    });
    expect(run("reserve", search, targeted)).toMatchObject({
      state: "recorded",
      receipt: { state: "reserved" },
    });
    const searchRef = { sourceId: radarr, operationId: searchId };
    const searchClaim = run("claim", searchRef, targeted);
    if (searchClaim.state !== "claimed") throw Error("search not claimed");
    expect(
      run(
        "admit-dispatch",
        { ...searchRef, claimId: searchClaim.claimId },
        targeted,
      ),
    ).toEqual({ state: "admitted" });
    expect(
      run(
        "settle",
        {
          ...searchRef,
          claimId: searchClaim.claimId,
          outcome: "accepted",
          nativeCommandId: 101,
        },
        targeted,
      ),
    ).toMatchObject({ state: "recorded", receipt: { state: "accepted" } });
    expect(run("read", searchRef, targeted)).toMatchObject({
      state: "visible",
      receipt: { operationId: searchId },
    });
    expect(run("read", searchRef, release)).toEqual({ state: "not-visible" });
    expect(run("list", { sourceId: radarr }, targeted)).toEqual({
      state: "not-visible",
    });
    expect(
      run("list", { sourceId: radarr, operation: "targeted-search" }, targeted),
    ).toMatchObject({ state: "listed", receipts: [{ operationId: searchId }] });
    const grab = {
      sourceId: radarr,
      operationId: releaseId,
      operation: "release-grab",
      channel: "web",
      target: { kind: "film" as const, movieId: 202, tmdbId: 302 },
      releaseEvidence: {
        activationId: activation(radarr),
        fingerprint: {
          version: 1,
          generation: "a".repeat(64),
          scope: "b".repeat(64),
          reference: "c".repeat(64),
        },
      },
    };
    expect(run("reserve", grab, release)).toMatchObject({
      state: "recorded",
      receipt: { state: "reserved" },
    });
    const grabRef = { sourceId: radarr, operationId: releaseId };
    const grabClaim = run("claim", grabRef, release);
    if (grabClaim.state !== "claimed") throw Error("grab not claimed");
    expect(
      run(
        "admit-dispatch",
        { ...grabRef, claimId: grabClaim.claimId },
        release,
      ),
    ).toEqual({ state: "admitted" });
    dbWork(f.file, (db) => {
      db.exec("BEGIN IMMEDIATE");
      const candidate = readCustomNativeApprovalTarget(db, {
        actorId: observer,
        sourceId: radarr,
        operation: "release-grab",
        expectedRoleKey: role,
        expectedRoleRevision: 1,
        expectedAssignmentRevision: 2,
      });
      if (!candidate) throw Error("release revoke fixture");
      expect(
        changeCustomNativeApprovalWithinWriter(db, candidate, false, at),
      ).toBeTruthy();
      db.exec("COMMIT");
    });
    expect(
      run(
        "settle",
        { ...grabRef, claimId: grabClaim.claimId, outcome: "accepted" },
        release,
      ),
    ).toEqual({ state: "not-visible" });
    expect(run("read", grabRef, release)).toMatchObject({
      state: "visible",
      receipt: { state: "outcome-unknown" },
    });
    expect(run("read-release-evidence", grabRef, release)).toMatchObject({
      state: "release-evidence",
    });
    expect(
      run("list", { sourceId: radarr, operation: "release-grab" }, release),
    ).toMatchObject({
      state: "listed",
      receipts: [{ operationId: releaseId }],
    });
    expect(run("read", grabRef, targeted)).toEqual({ state: "not-visible" });
    secret.fill(0);
    keyDigest.fill(0);
  } finally {
    timeSpy.mockRestore();
  }
  expect(check("movie-addition", sonarr)).toBeNull();
  expect(check("series-addition", radarr)).toBeNull();
  expect(check("__proto__")).toBeNull();
  expect(check("movie-addition", radarr, undefined, adminDigest)).toBeNull();
  dbWork(f.file, (db) =>
    db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=1,hold_reason='restored' WHERE id=1",
      )
      .run(),
  );
  expect(check("movie-addition")).toBeNull();
  dbWork(f.file, (db) =>
    db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=0,hold_reason='fresh' WHERE id=1",
      )
      .run(),
  );
  expect(check("movie-addition")).toBeTruthy();
  dbWork(f.file, (db) =>
    db
      .prepare(
        "UPDATE arr_instance_connections SET address='192.168.10.3' WHERE instance_id=?",
      )
      .run(radarr),
  );
  expect(check("movie-addition")).toBeNull();
  expect(check("series-addition", sonarr)).toBeTruthy();
  dbWork(f.file, (db) =>
    db
      .prepare(
        "UPDATE arr_instance_grants SET level='read' WHERE user_id=? AND instance_id=?",
      )
      .run(observer, radarr),
  );
  expect(check("movie-addition")).toBeNull();
  dbWork(f.file, (db) => {
    db.exec("BEGIN IMMEDIATE");
    updateCustomRoleDefinitionWithinWriter(db, role, 1, ["library:read"], at);
    db.exec("COMMIT");
  });
  expect(check("series-addition", sonarr)).toBeNull();
});
