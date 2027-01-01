import { Buffer } from "node:buffer";
import { createHmac } from "node:crypto";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, expect, test } from "vitest";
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
