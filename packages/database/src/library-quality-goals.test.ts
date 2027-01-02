import {
  seedFictionalConfirmedMfa,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { insertCustomRoleDefinitionWithinWriter } from "./custom-role-store.mjs";
import { insertSessionAssuranceWithinWriter } from "./mfa-policy-store.mjs";
import { createProductionOAuthReadGrantStore } from "./production-oauth-read-grant.mjs";
import type { CustomMcpSourceReadAuthorization } from "./web-business-role.js";
import { expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import {
  createHash,
  createSecretKey,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createLibraryQualityGoalUnderLease as create,
  loadLibraryQualityGoalUnderLease as load,
  recordLibraryQualityGoalProgressUnderLease as record,
  listLibraryQualityGoalsUnderLease as list,
  listOwnedLibraryQualityGoalHeadersUnderLease as headers,
  manageLibraryQualityGoalUnderLease as manage,
  configureLibraryQualityGoalScheduleUnderLease as configure,
  revokeDisabledProductionGoalGroupsUnderLease as revokeDisabledGroups,
  revokeDisabledProductionNamedGoalSchedulesUnderLease as revokeDisabledNamed,
  readLibraryQualityGoalScheduleUnderLease as readSchedule,
  claimLibraryQualityGoalScheduleUnderLease as claim,
  preflightLibraryQualityGoalScheduleUnderLease as preflight,
  finishLibraryQualityGoalScheduleUnderLease as finish,
  readLibraryQualityGoalScheduleKeyUnderLease as readClaimKey,
  setLibraryQualityGoalNoticePreferenceUnderLease as setNoticePref,
  readLibraryQualityGoalNoticePreferenceUnderLease as getNoticePref,
  listLibraryQualityGoalNoticesUnderLease as listNotices,
  readNotificationOverviewUnderLease as overview,
  markLibraryQualityGoalNoticeUnderLease as markNotice,
  type LibraryQualityGoalDraft,
} from "./library-quality-goals.js";
const migrations = [
  "20261207164000_accounts_roles",
  "20261208044500_web_sessions",
  "20261209021500_arr_read_grants",
  "20261209024500_arr_instance_drafts",
  "20261222125000_arr_active_connections",
  "20261228134000_library_personal_lists",
  "20261229000500_library_quality_goals",
  "20261229005000_library_quality_goal_schedules",
  "20261229011000_library_quality_goal_notices",
  "20261229014500_library_quality_goal_groups",
  "20261229021500_library_quality_goal_personal_lists",
  "20261229024500_library_quality_goal_sonarr_aggregates",
  "20261229031500_library_quality_goal_mixed_lists",
];
const sources = [
  "arr-00000000-0000-0000-0000-000000000001",
  "arr-00000000-0000-0000-0000-000000000002",
];
function fixture(
  includeGroup = true,
  includeList = true,
  includeMixed = true,
  allMigrations = false,
) {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-qgoal-")),
    file = join(dir, "fixture.db"),
    db = new DatabaseSync(file, { allowExtension: false });
  db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
  const omitted =
    allMigrations || (includeGroup && includeList && includeMixed)
      ? []
      : !includeGroup
        ? migrations.slice(-4)
        : !includeList
          ? migrations.slice(-3)
          : migrations.slice(-1);
  for (const name of readdirSync(
    new URL("../prisma/migrations/", import.meta.url),
    { withFileTypes: true },
  )
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
    .filter((name) => !omitted.includes(name)))
    db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + name + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
  const now = Date.now(),
    sessions = new Map<string, Uint8Array>();
  for (const [actor, role] of [
    ["owner", "user"],
    ["other", "user"],
    ["observer", "observer"],
  ] as const) {
    db.prepare(
      "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
    ).run(actor, actor + "@fixture.invalid", role);
    const digest = randomBytes(32);
    sessions.set(actor, digest);
    seedFictionalConfirmedMfa(db, actor, now - 2000);
    const fixtureSessionId = randomUUID();
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      fixtureSessionId,
      actor,
      digest,
      now - 1000,
      now - 500,
      now + 3600000,
    );
    recordFictionalMfaSession(db, actor, fixtureSessionId);
  }
  const targets: LibraryQualityGoalDraft["targets"] = [];
  for (const [i, source] of sources.entries()) {
    const kind = i === 0 ? "radarr" : "sonarr",
      activationId = randomUUID(),
      url = "https://fixture.invalid/",
      envelope = "fake",
      address = "192.168.10.2",
      version = "7.0.3.10918";
    db.prepare("INSERT INTO arr_instances VALUES (?,?,?,1)").run(
      source,
      kind,
      "Fixture " + i,
    );
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)",
    ).run(source, url, envelope, address, version, now, activationId);
    for (const actor of ["owner", "observer", ...(i === 0 ? ["other"] : [])])
      db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
        actor,
        source,
      );
    const sourceRevision = createHash("sha256")
      .update(
        JSON.stringify([
          source,
          kind,
          url,
          envelope,
          address,
          String(now),
          version,
          activationId,
        ]),
      )
      .digest("hex");
    const target =
      i === 0
        ? { kind: "film" as const, movieId: 21, tmdbId: 401 }
        : {
            kind: "episode" as const,
            episodeId: 22,
            seriesId: 9,
            seasonNumber: 1,
            episodeNumber: 2,
          };
    targets.push({
      source,
      activationId,
      sourceRevision,
      target,
      profileRevision: "a".repeat(64),
    });
  }
  const draft: LibraryQualityGoalDraft = {
    criterion: "configured-quality-cutoff",
    dueOn: "2027-01-31",
    preparedAtMs: now,
    targets,
  };
  const close = () => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { db, file, draft, sessions, close };
}
const count = (
  f: ReturnType<typeof fixture>,
  table: "library_quality_goals" | "library_quality_goal_targets",
) => f.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n;
test("creator and current grant are bound for every selected source; no native write or raw profile exposure", () => {
  const f = fixture();
  try {
    const before = f.db
      .prepare("SELECT * FROM arr_instance_connections ORDER BY instance_id")
      .all();
    const created = create(f.file, "owner", f.draft, {
      sessionDigest: f.sessions.get("owner"),
    });
    expect(created).toMatchObject({ state: "created", version: 1 });
    expect(JSON.stringify(created)).not.toContain(
      f.draft.targets[0]?.profileRevision,
    );
    expect(
      f.db
        .prepare(
          "SELECT creator_id,criterion,version FROM library_quality_goals",
        )
        .all(),
    ).toEqual([
      {
        creator_id: "owner",
        criterion: "configured-quality-cutoff",
        version: 1,
      },
    ]);
    expect(count(f, "library_quality_goal_targets")).toBe(2);
    for (const [actor, token] of [
      ["owner", "other"],
      ["other", "other"],
      ["observer", "observer"],
    ] as const)
      expect(
        create(f.file, actor, f.draft, {
          sessionDigest: f.sessions.get(token),
        }),
      ).toEqual({ state: "not-visible" });
    const wrong = {
      ...f.draft,
      targets: [
        f.draft.targets[0]!,
        { ...f.draft.targets[1]!, activationId: randomUUID() },
      ],
    };
    expect(
      create(f.file, "owner", wrong, {
        sessionDigest: f.sessions.get("owner"),
      }),
    ).toEqual({ state: "not-visible" });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    expect(
      create(f.file, "owner", f.draft, {
        sessionDigest: f.sessions.get("owner"),
      }),
    ).toEqual({ state: "not-visible" });
    expect(count(f, "library_quality_goals")).toBe(1);
    expect(count(f, "library_quality_goal_targets")).toBe(2);
    expect(
      f.db
        .prepare("SELECT * FROM arr_instance_connections ORDER BY instance_id")
        .all(),
    ).toEqual(before);
  } finally {
    f.close();
  }
});
test("OAuth grant must cover all sources in the same live session, again before commit; rollback on denial", () => {
  const f = fixture();
  try {
    let calls = 0;
    const authorize = (actor: string, source: string, revision: string) => {
      expect(actor).toBe("owner");
      expect(
        f.draft.targets.find((x) => x.source === source)?.sourceRevision,
      ).toBe(revision);
      calls++;
      return calls === 4 ? null : Uint8Array.from(f.sessions.get("owner")!);
    };
    expect(create(f.file, "owner", f.draft, { authorize })).toEqual({
      state: "not-visible",
    });
    expect(calls).toBe(4);
    expect(count(f, "library_quality_goals")).toBe(0);
    expect(count(f, "library_quality_goal_targets")).toBe(0);
    expect(
      create(f.file, "owner", f.draft, {
        authorize: () => Uint8Array.from(f.sessions.get("owner")!),
      }),
    ).toMatchObject({ state: "created" });
    expect(count(f, "library_quality_goals")).toBe(1);
  } finally {
    f.close();
  }
});
test("untrusted draft data is strictly bounded and not persisted", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner") };
    for (const d of [
      { ...f.draft, creatorId: "other" },
      { ...f.draft, dueOn: "2027-02-31" },
      { ...f.draft, preparedAtMs: Date.now() - 31_000 },
      { ...f.draft, targets: [f.draft.targets[0]!, f.draft.targets[0]!] },
      { ...f.draft, criterion: "declared-file" },
      {
        ...f.draft,
        targets: [{ ...f.draft.targets[0]!, profileRevision: "secret" }],
      },
    ])
      expect(create(f.file, "owner", d, auth)).toEqual({ state: "invalid" });
    expect(count(f, "library_quality_goals")).toBe(0);
    const c = {
      ...f.draft,
      criterion: "declared-file",
      targets: f.draft.targets.map((x) => ({ ...x, profileRevision: null })),
    };
    expect(create(f.file, "owner", c, auth)).toMatchObject({
      state: "created",
    });
  } finally {
    f.close();
  }
});

test("private loading and result persistence recheck owner, current activation, CAS and observation chronology", async () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner") };
    const made = create(f.file, "owner", f.draft, auth);
    if (made.state !== "created") throw new Error("fixture failed");
    const id = made.goalId;
    expect(
      load(f.file, "other", id, { sessionDigest: f.sessions.get("other") }),
    ).toEqual({ state: "not-visible" });
    expect(
      load(f.file, "owner", id, { sessionDigest: f.sessions.get("other") }),
    ).toEqual({ state: "not-visible" });
    const readOnly = {
      authorizeRead: (actor: string, source: string, revision: string) =>
        actor === "owner" &&
        f.draft.targets.some(
          (t) => t.source === source && t.sourceRevision === revision,
        ),
    };
    expect(load(f.file, "owner", id, readOnly)).toMatchObject({
      state: "loaded",
    });
    expect(create(f.file, "owner", f.draft, readOnly)).toEqual({
      state: "invalid",
    });
    let readCalls = 0;
    expect(
      load(f.file, "owner", id, { authorizeRead: () => ++readCalls < 4 }),
    ).toEqual({ state: "not-visible" });
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: {
        criterion: "configured-quality-cutoff",
        version: 1,
        progress: null,
        targets: f.draft.targets,
      },
    });
    const at = Date.now();
    const p = {
      definitionVersion: 1,
      evaluatedAtMs: at,
      total: 2,
      met: 1,
      notMet: 0,
      unknown: 1,
      profileChanged: 0,
    };
    expect(
      record(f.file, "owner", id, { ...p, definitionVersion: 2 }, auth),
    ).toEqual({ state: "invalid" });
    expect(record(f.file, "owner", id, { ...p, unknown: 0 }, auth)).toEqual({
      state: "invalid",
    });
    expect(record(f.file, "owner", id, p, auth)).toEqual({
      state: "recorded",
      progress: p,
    });
    expect(record(f.file, "owner", id, p, auth)).toEqual({ state: "conflict" });
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: { progress: p },
    });
    await new Promise((resolve) => setTimeout(resolve, 2));
    const next = {
      ...p,
      evaluatedAtMs: Date.now(),
      met: 0,
      unknown: 1,
      profileChanged: 1,
    };
    let calls = 0;
    const guard = {
      authorize: () => {
        calls++;
        return calls === 4 ? null : Uint8Array.from(f.sessions.get("owner")!);
      },
    };
    expect(record(f.file, "owner", id, next, guard)).toEqual({
      state: "not-visible",
    });
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: { progress: p },
    });
    expect(record(f.file, "owner", id, next, auth)).toEqual({
      state: "recorded",
      progress: next,
    });
    f.db
      .prepare("UPDATE library_quality_goals SET status='paused' WHERE id=?")
      .run(id);
    expect(record(f.file, "owner", id, next, auth)).toEqual({
      state: "not-visible",
    });
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), sources[1]!);
    expect(load(f.file, "owner", id, auth)).toEqual({ state: "not-visible" });
  } finally {
    f.close();
  }
});

test("draft without an activation ID obtains the exact binding under the lease, never accepting a changed revision", () => {
  const f = fixture();
  try {
    const q = {
      ...f.draft,
      targets: f.draft.targets.map((row) => ({ ...row, activationId: null })),
    };
    const auth = { sessionDigest: f.sessions.get("owner") };
    const result = create(f.file, "owner", q, auth);
    if (result.state !== "created") throw new Error("fixture failed");
    expect(load(f.file, "owner", result.goalId, auth)).toMatchObject({
      state: "loaded",
      definition: { targets: f.draft.targets },
    });
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), sources[0]!);
    expect(create(f.file, "owner", q, auth)).toEqual({ state: "not-visible" });
  } finally {
    f.close();
  }
});

test("custom quality reader sees only own goals whose exact live source and classified permissions are all authorized", async () => {
  const f = fixture();
  try {
    const original = { sessionDigest: f.sessions.get("owner") };
    const mixed = create(f.file, "owner", f.draft, original);
    const single = create(
      f.file,
      "owner",
      { ...f.draft, targets: [f.draft.targets[0]!] },
      original,
    );
    if (mixed.state !== "created" || single.state !== "created")
      throw Error("fixture");
    const noticeTime = Date.now();
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_notice_preferences VALUES(?,?,?)",
      )
      .run(mixed.goalId, "internal", 1);
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_notices VALUES(?,?,?,?,?,NULL)",
      )
      .run(randomUUID(), mixed.goalId, 1, "goal-met", noticeTime);
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_notices VALUES(?,?,?,?,?,NULL)",
      )
      .run(randomUUID(), single.goalId, 1, "goal-met", noticeTime);
    const roleKey = "custom:quality-reader";
    const permissions = [
      "library:read",
      "preferences:read",
      "quality:read",
    ] as const;
    const sessionDigest = randomBytes(32),
      sid = randomUUID(),
      now = Date.now();
    f.db.exec("BEGIN IMMEDIATE");
    insertCustomRoleDefinitionWithinWriter(
      f.db,
      roleKey,
      [...permissions],
      now,
    );
    f.db
      .prepare("UPDATE user_accounts SET role_key=? WHERE id='owner'")
      .run(roleKey);
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(sid, "owner", sessionDigest, now, now, now + 60000);
    expect(
      insertSessionAssuranceWithinWriter(f.db, sid, "owner", "mfa", 1),
    ).toBe(true);
    f.db.exec("COMMIT");
    const customRead = {
      sessionDigest,
      roleKey,
      roleRevision: 1,
      assignmentRevision: 2,
      permissions: [...permissions],
    };
    const auth = { sessionDigest, customRead };
    const loaded = load(f.file, "owner", mixed.goalId, auth);
    expect(loaded).toMatchObject({
      state: "loaded",
      definition: { id: mixed.goalId, canEdit: false },
    });
    if (loaded.state !== "loaded") throw Error("custom goal");
    expect(loaded.definition.targets[0]?.sourceRevision).not.toBe(
      f.draft.targets[0]?.sourceRevision,
    );
    expect(load(f.file, "owner", mixed.goalId, { sessionDigest })).toEqual({
      state: "not-visible",
    });
    expect(
      load(f.file, "owner", mixed.goalId, {
        sessionDigest,
        customRead: {
          ...customRead,
          permissions: ["library:read", "preferences:read"],
        },
      }),
    ).toEqual({ state: "not-visible" });
    expect(
      getNoticePref(f.file, "owner", mixed.goalId, auth, sources),
    ).toMatchObject({
      state: "preference",
      preference: { mode: "internal", version: 1 },
    });
    expect(
      listNotices(
        f.file,
        "owner",
        { sources, page: 1, unreadOnly: false },
        auth,
      ),
    ).toMatchObject({ state: "notices", total: 2, unread: 2 });
    expect(
      listNotices(
        f.file,
        "owner",
        { sources: null, page: 1, unreadOnly: false },
        auth,
      ),
    ).toEqual({ state: "invalid" });
    expect(readSchedule(f.file, "owner", mixed.goalId, auth)).toEqual({
      state: "schedule",
      schedule: null,
    });
    expect(list(f.file, "owner", { sources, page: 1 }, auth)).toMatchObject({
      state: "listed",
      total: 2,
    });
    expect(
      list(f.file, "owner", { sources, page: 1 }, auth, true),
    ).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [{ id: single.goalId }],
    });
    expect(
      list(f.file, "owner", { sources: [sources[0]], page: 1 }, auth),
    ).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [{ id: single.goalId }],
    });
    expect(
      manage(
        f.file,
        "owner",
        { id: mixed.goalId, action: "pause", expectedVersion: 1 },
        auth,
      ),
    ).not.toMatchObject({ state: "managed" });
    const grants = createProductionOAuthReadGrantStore(f.file, {
      issuer: "https://arrpilot.example.com",
      grantKey: createSecretKey(Buffer.alloc(32, 12)),
    });
    const firstSource = sources[0]!,
      revision = loaded.definition.targets[0]!.sourceRevision;
    const clientId = "aprod-abcdefghijklmnop";
    expect(
      await grants.activate({
        clientId,
        grantId: "quality-goal-fixture",
        accountId: "owner",
        sessionDigest,
        sources: [firstSource],
        revisions: { [firstSource]: revision },
        scope: "library:read preferences:read quality:read",
      }),
    ).toBe(true);
    const grant = await grants.read(clientId, "quality-goal-fixture");
    if (!grant?.customRole) throw Error("custom consent");
    const mcpProof: CustomMcpSourceReadAuthorization = {
      channel: "mcp",
      ...grant.customRole,
      permissions: [...permissions],
      scopes: [...permissions],
    };
    const mcpAuth = {
      customRead: mcpProof,
      authorizeRead: (actor: string, source: string, stamp: string) =>
        actor === "owner" && source === firstSource && stamp === revision,
    };
    expect(load(f.file, "owner", single.goalId, mcpAuth)).toMatchObject({
      state: "loaded",
      definition: { canEdit: false },
    });
    expect(
      listNotices(
        f.file,
        "owner",
        { sources, page: 1, unreadOnly: true },
        mcpAuth,
      ),
    ).toMatchObject({
      state: "notices",
      total: 1,
      unread: 1,
      notices: [{ goalId: single.goalId }],
    });
    expect(
      getNoticePref(f.file, "owner", mixed.goalId, mcpAuth, sources),
    ).toEqual({ state: "not-visible" });
    expect(load(f.file, "owner", mixed.goalId, mcpAuth)).toEqual({
      state: "not-visible",
    });
    expect(list(f.file, "owner", { sources, page: 1 }, mcpAuth)).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [{ id: single.goalId }],
    });
    expect(
      load(f.file, "owner", single.goalId, {
        ...mcpAuth,
        customRead: {
          ...mcpProof,
          scopes: ["library:read", "preferences:read"],
        },
      }),
    ).toEqual({ state: "not-visible" });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    expect(
      listNotices(
        f.file,
        "owner",
        { sources, page: 1, unreadOnly: true },
        auth,
      ),
    ).toMatchObject({
      state: "notices",
      total: 1,
      unread: 1,
      notices: [{ goalId: single.goalId }],
    });
    expect(load(f.file, "owner", mixed.goalId, auth)).toEqual({
      state: "not-visible",
    });
    expect(readSchedule(f.file, "owner", mixed.goalId, auth)).toEqual({
      state: "not-visible",
    });
    expect(list(f.file, "owner", { sources, page: 1 }, auth)).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [{ id: single.goalId }],
    });
    expect(load(f.file, "owner", single.goalId, auth)).toMatchObject({
      state: "loaded",
    });
    expect(count(f, "library_quality_goals")).toBe(2);
  } finally {
    f.close();
  }
});

test("custom owner quality mutations are Web-only, CAS-bound and persist the source pin not a transient role stamp", () => {
  const f = fixture();
  try {
    const known = create(f.file, "owner", f.draft, {
      sessionDigest: f.sessions.get("owner"),
    });
    if (known.state !== "created") throw Error("fixture");
    const roleKey = "custom:quality-planner",
      permissions = [
        "library:read",
        "quality:read",
        "preferences:read",
        "preferences:write",
      ] as const;
    const sessionDigest = randomBytes(32),
      sid = randomUUID(),
      now = Date.now();
    f.db.exec("BEGIN IMMEDIATE");
    insertCustomRoleDefinitionWithinWriter(
      f.db,
      roleKey,
      [...permissions],
      now,
    );
    f.db
      .prepare("UPDATE user_accounts SET role_key=? WHERE id='owner'")
      .run(roleKey);
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(sid, "owner", sessionDigest, now, now, now + 60000);
    expect(
      insertSessionAssuranceWithinWriter(f.db, sid, "owner", "mfa", 1),
    ).toBe(true);
    f.db.exec("COMMIT");
    const customRead = {
      sessionDigest,
      roleKey,
      roleRevision: 1,
      assignmentRevision: 2,
      permissions: [...permissions],
    };
    const auth = { sessionDigest, customRead };
    const loaded = load(f.file, "owner", known.goalId, auth);
    if (loaded.state !== "loaded") throw Error("custom goal");
    expect(loaded.definition.canEdit).toBe(true);
    expect(list(f.file, "owner", { sources, page: 1 }, auth)).toMatchObject({
      state: "listed",
      canEdit: true,
    });
    const readOnly = {
      sessionDigest,
      customRead: {
        ...customRead,
        permissions: ["library:read", "quality:read", "preferences:read"],
      },
    };
    expect(load(f.file, "owner", known.goalId, readOnly)).toMatchObject({
      state: "loaded",
      definition: { canEdit: false },
    });
    expect(list(f.file, "owner", { sources, page: 1 }, readOnly)).toMatchObject(
      { state: "listed", canEdit: false },
    );
    const fresh = {
      ...f.draft,
      preparedAtMs: Date.now(),
      targets: loaded.definition.targets,
    };
    expect(create(f.file, "owner", f.draft, auth)).toEqual({
      state: "not-visible",
    });
    expect(
      create(f.file, "owner", fresh, {
        sessionDigest,
        customRead: {
          ...customRead,
          permissions: ["library:read", "quality:read", "preferences:read"],
        },
      }),
    ).toEqual({ state: "invalid" });
    expect(
      create(f.file, "owner", fresh, {
        sessionDigest,
        customRead: { ...customRead, sessionDigest: randomBytes(32) },
      }),
    ).toEqual({ state: "invalid" });
    const created = create(f.file, "owner", fresh, auth);
    expect(created).toMatchObject({ state: "created", version: 1 });
    if (created.state !== "created") throw Error("custom write");
    const stored = f.db
      .prepare(
        "SELECT source_revision FROM library_quality_goal_targets WHERE goal_id=? ORDER BY ordinal",
      )
      .all(created.goalId);
    expect(stored.map((x) => x.source_revision)).toEqual(
      f.draft.targets.map((x) => x.sourceRevision),
    );
    expect(
      record(
        f.file,
        "owner",
        created.goalId,
        {
          definitionVersion: 1,
          evaluatedAtMs: Date.now(),
          total: 2,
          met: 1,
          notMet: 1,
          unknown: 0,
          profileChanged: 0,
        },
        auth,
      ),
    ).toMatchObject({ state: "recorded" });
    expect(
      manage(
        f.file,
        "owner",
        { id: created.goalId, action: "pause", expectedVersion: 2 },
        auth,
      ),
    ).toEqual({ state: "conflict" });
    expect(
      manage(
        f.file,
        "owner",
        { id: created.goalId, action: "pause", expectedVersion: 1 },
        auth,
      ),
    ).toMatchObject({ state: "updated", version: 2 });
    expect(
      manage(
        f.file,
        "owner",
        { id: created.goalId, action: "resume", expectedVersion: 2 },
        auth,
      ),
    ).toMatchObject({ state: "updated", version: 3 });
    // Schedule enablement remains independently denied; never implicitly
    // grant scheduler authority based on a personal-preference permission.
    expect(
      configure(
        f.file,
        "owner",
        {
          goalId: created.goalId,
          expectedVersion: 3,
          expectedScheduleVersion: 0,
          mode: "daily",
          confirmedByUser: true,
        },
        auth,
      ),
    ).not.toMatchObject({ state: "configured" });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    expect(
      manage(
        f.file,
        "owner",
        { id: created.goalId, action: "delete", expectedVersion: 3 },
        auth,
      ),
    ).toEqual({ state: "not-visible" });
    expect(count(f, "library_quality_goals")).toBe(2);
  } finally {
    f.close();
  }
});

test("owner list filters exact authorized source selection and local pause/delete remain safe after revocation", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner") };
    const first = create(f.file, "owner", f.draft, auth);
    if (first.state !== "created") throw new Error("fixture failed");
    const single = create(
      f.file,
      "owner",
      { ...f.draft, targets: [f.draft.targets[0]!] },
      auth,
    );
    if (single.state !== "created") throw new Error("fixture failed");
    expect(
      list(f.file, "owner", { sources: [sources[0]], page: 1 }, auth),
    ).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [{ id: single.goalId }],
    });
    expect(list(f.file, "owner", { sources, page: 1 }, auth)).toMatchObject({
      state: "listed",
      total: 2,
    });
    expect(
      list(
        f.file,
        "other",
        { sources, page: 1 },
        { sessionDigest: f.sessions.get("other") },
      ),
    ).toMatchObject({ state: "listed", total: 0 });
    expect(
      list(
        f.file,
        "owner",
        { sources, page: 1 },
        { authorizeRead: (_: string, s: string) => s === sources[0] },
      ),
    ).toMatchObject({ state: "listed", total: 1 });
    expect(
      manage(
        f.file,
        "owner",
        { id: first.goalId, action: "pause", expectedVersion: 2 },
        auth,
      ),
    ).toEqual({ state: "conflict" });
    expect(
      manage(
        f.file,
        "owner",
        { id: first.goalId, action: "pause", expectedVersion: 1 },
        auth,
      ),
    ).toMatchObject({ state: "updated", version: 2 });
    expect(
      manage(
        f.file,
        "owner",
        { id: first.goalId, action: "resume", expectedVersion: 2 },
        auth,
      ),
    ).toMatchObject({ state: "updated", version: 3 });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    expect(list(f.file, "owner", { sources, page: 1 }, auth)).toMatchObject({
      state: "listed",
      total: 1,
    });
    const housekeeping = headers(f.file, "owner", { page: 1 }, auth);
    expect(housekeeping).toMatchObject({
      state: "headers",
      total: 2,
      canEdit: true,
    });
    expect(JSON.stringify(housekeeping)).not.toMatch(
      /source|revision|targets|profileRevision/u,
    );
    expect(
      headers(
        f.file,
        "other",
        { page: 1 },
        { sessionDigest: f.sessions.get("other") },
      ),
    ).toMatchObject({ state: "headers", total: 0 });
    expect(
      headers(f.file, "owner", { page: 1 }, { authorizeRead: () => true }),
    ).toEqual({ state: "invalid" });
    expect(
      manage(
        f.file,
        "owner",
        { id: first.goalId, action: "pause", expectedVersion: 3 },
        auth,
      ),
    ).toMatchObject({ state: "updated", version: 4 });
    expect(
      manage(
        f.file,
        "owner",
        { id: first.goalId, action: "resume", expectedVersion: 4 },
        auth,
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      manage(
        f.file,
        "other",
        { id: first.goalId, action: "delete", expectedVersion: 4 },
        { sessionDigest: f.sessions.get("other") },
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      manage(
        f.file,
        "owner",
        { id: first.goalId, action: "delete", expectedVersion: 4 },
        auth,
      ),
    ).toMatchObject({ state: "deleted" });
    expect(count(f, "library_quality_goals")).toBe(1);
    expect(count(f, "library_quality_goal_targets")).toBe(1);
  } finally {
    f.close();
  }
});

const day = 86_400_000;
function scheduledGoal(f: ReturnType<typeof fixture>) {
  const auth = { sessionDigest: f.sessions.get("owner") };
  const g = create(f.file, "owner", f.draft, auth);
  if (g.state !== "created") throw Error("fixture goal not created");
  const input = {
    goalId: g.goalId,
    expectedDefinitionVersion: 1,
    expectedScheduleVersion: 0,
    mode: "daily",
    confirmedByUser: true,
  };
  return { auth, id: g.goalId, input };
}
function due(f: ReturnType<typeof fixture>, id: string) {
  f.db
    .prepare(
      "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
    )
    .run(Date.now(), id);
}
test("periodic evaluation is separately enabled with owner, definition and schedule CAS", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(readSchedule(f.file, "owner", id, auth)).toEqual({
      state: "schedule",
      schedule: null,
    });
    expect(claim(f.file)).toEqual({ state: "idle" });
    expect(
      configure(f.file, "owner", { ...input, confirmedByUser: false }, auth),
    ).toEqual({ state: "invalid" });
    expect(
      configure(f.file, "other", input, {
        sessionDigest: f.sessions.get("other"),
      }),
    ).toEqual({ state: "not-visible" });
    expect(configure(f.file, "owner", input, auth)).toMatchObject({
      state: "configured",
      schedule: { status: "enabled", version: 1, intervalDays: 1 },
    });
    expect(configure(f.file, "owner", input, auth)).toEqual({
      state: "conflict",
    });
    expect(claim(f.file)).toEqual({ state: "idle" });
    const r = readSchedule(f.file, "owner", id, auth);
    expect(r).toMatchObject({
      state: "schedule",
      schedule: { nextDueAtMs: expect.any(Number) },
    });
    expect(JSON.stringify(r)).not.toContain("claimId");
    expect(
      readSchedule(f.file, "other", id, {
        sessionDigest: f.sessions.get("other"),
      }),
    ).toEqual({ state: "not-visible" });
  } finally {
    f.close();
  }
});
test("background claims have no session, one claim globally, exact completion and no replay", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, id);
    f.db.exec("DELETE FROM web_sessions");
    const c = claim(f.file);
    if (c.state !== "claimed") throw Error(JSON.stringify(c));
    expect(c.actor).toBe("owner");
    expect(claim(f.file)).toEqual({ state: "busy" });
    expect(preflight(f.file, { ...c.claim, claimId: randomUUID() })).toEqual({
      state: "not-visible",
    });
    expect(preflight(f.file, c.claim)).toMatchObject({
      state: "authorized",
      actor: "owner",
    });
    const progress = {
      definitionVersion: 1,
      evaluatedAtMs: Date.now(),
      total: 2,
      met: 2,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
    };
    expect(
      finish(f.file, c.claim, { progress: { ...progress, total: 1 } }),
    ).toEqual({ state: "invalid" });
    expect(finish(f.file, c.claim, { progress })).toEqual({
      state: "finished",
    });
    expect(finish(f.file, c.claim, { progress })).toEqual({
      state: "not-visible",
    });
    expect(claim(f.file)).toEqual({ state: "idle" });
    expect(
      f.db
        .prepare(
          "SELECT met,total FROM library_quality_goal_progress WHERE goal_id=?",
        )
        .get(id),
    ).toEqual({ met: 2, total: 2 });
    expect(
      f.db
        .prepare(
          "SELECT next_due_at_ms AS due,claim_id AS claim FROM library_quality_goal_schedules WHERE goal_id=?",
        )
        .get(id),
    ).toMatchObject({ due: expect.any(Number), claim: null });
    expect(
      Number(
        f.db
          .prepare(
            "SELECT next_due_at_ms AS due FROM library_quality_goal_schedules WHERE goal_id=?",
          )
          .get(id)?.due,
      ),
    ).toBeGreaterThan(Date.now() + day - 1000);
  } finally {
    f.close();
  }
});
test("grant revoke then regrant before the next check suspends the durable opt-in", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, id);
    const c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    f.db
      .prepare("INSERT INTO arr_instance_grants VALUES('owner',?,'read')")
      .run(sources[1]!);
    expect(preflight(f.file, c.claim)).toEqual({ state: "not-visible" });
    expect(finish(f.file, c.claim, { progress: null })).toEqual({
      state: "not-visible",
    });
    expect(readSchedule(f.file, "owner", id, auth)).toMatchObject({
      state: "schedule",
      schedule: {
        status: "suspended",
        reason: "authority-changed",
        version: 2,
        nextDueAtMs: null,
      },
    });
    expect(
      configure(
        f.file,
        "owner",
        { ...input, expectedScheduleVersion: 1 },
        auth,
      ),
    ).toEqual({ state: "conflict" });
    expect(claim(f.file)).toEqual({ state: "idle" });
    expect(
      configure(
        f.file,
        "owner",
        { ...input, expectedScheduleVersion: 2, mode: "weekly" },
        auth,
      ),
    ).toMatchObject({
      state: "configured",
      schedule: { status: "enabled", version: 3, intervalDays: 7 },
    });
  } finally {
    f.close();
  }
});
test("expired claim consumes its interval without catch-up; profile replacement suspends rather than invents success", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, id);
    const c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000);
    expect(preflight(f.file, c.claim)).toEqual({ state: "not-visible" });
    expect(claim(f.file)).toEqual({ state: "interrupted" });
    expect(claim(f.file)).toEqual({ state: "idle" });
    due(f, id);
    const next = claim(f.file);
    if (next.state !== "claimed") throw Error("not claimed");
    expect(
      finish(f.file, next.claim, {
        progress: {
          definitionVersion: 1,
          evaluatedAtMs: Date.now(),
          total: 2,
          met: 0,
          notMet: 0,
          unknown: 1,
          profileChanged: 1,
        },
      }),
    ).toEqual({ state: "suspended" });
    expect(readSchedule(f.file, "owner", id, auth)).toMatchObject({
      state: "schedule",
      schedule: {
        status: "suspended",
        reason: "profile-changed",
        nextDueAtMs: null,
      },
    });
    expect(claim(f.file)).toEqual({ state: "idle" });
  } finally {
    vi.useRealTimers();
    f.close();
  }
});
test("disabling an orphaned objective is allowed; pause invalidates claim and resume does not enroll", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, id);
    const c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    expect(
      manage(
        f.file,
        "owner",
        { id, action: "pause", expectedVersion: 1 },
        auth,
      ),
    ).toMatchObject({ state: "updated", version: 2 });
    expect(preflight(f.file, c.claim)).toEqual({ state: "not-visible" });
    expect(
      manage(
        f.file,
        "owner",
        { id, action: "resume", expectedVersion: 2 },
        auth,
      ),
    ).toMatchObject({ state: "updated", version: 3 });
    expect(readSchedule(f.file, "owner", id, auth)).toMatchObject({
      state: "schedule",
      schedule: { status: "suspended", reason: "goal-changed", version: 2 },
    });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[0]!);
    expect(
      configure(
        f.file,
        "owner",
        {
          ...input,
          expectedDefinitionVersion: 3,
          expectedScheduleVersion: 2,
          mode: "off",
        },
        auth,
      ),
    ).toMatchObject({
      state: "configured",
      schedule: { status: "disabled", version: 3 },
    });
    expect(claim(f.file)).toEqual({ state: "idle" });
  } finally {
    f.close();
  }
});

test("claim-specific pinned key admits only exact sources, zeroes rejected bytes and rejects revoked claims", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, id);
    const c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    const material = Buffer.from("fixture-local-key"),
      digest = createHash("sha256").update(material).digest();
    const open = vi.fn(() => Buffer.from(material));
    expect(
      readClaimKey(
        f.file,
        c.claim,
        sources[0],
        "https://other.invalid/",
        "192.168.10.2",
        digest,
        open,
      ),
    ).toBeNull();
    expect(
      readClaimKey(
        f.file,
        c.claim,
        "arr-00000000-0000-0000-0000-000000000003",
        "https://fixture.invalid/",
        "192.168.10.2",
        digest,
        open,
      ),
    ).toBeNull();
    expect(open).not.toHaveBeenCalled();
    const wrong = Buffer.from(material),
      badOpen = vi.fn(() => wrong);
    expect(
      readClaimKey(
        f.file,
        c.claim,
        sources[0],
        "https://fixture.invalid/",
        "192.168.10.2",
        Buffer.alloc(32),
        badOpen,
      ),
    ).toBeNull();
    expect(wrong.every((b) => b === 0)).toBe(true);
    const key = readClaimKey(
      f.file,
      c.claim,
      sources[0],
      "https://fixture.invalid/",
      "192.168.10.2",
      digest,
      open,
    );
    expect(key).toEqual(material);
    key?.fill(0);
    expect(open).toHaveBeenCalledWith("fake", {
      purpose: "arr-api-key",
      ownerId: "arrpilot-instance",
      recordId: sources[0],
    });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    expect(
      readClaimKey(
        f.file,
        c.claim,
        sources[0],
        "https://fixture.invalid/",
        "192.168.10.2",
        digest,
        open,
      ),
    ).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  } finally {
    f.close();
  }
});

test("single global claim does not starve another due goal and a newer manual observation wins CAS", () => {
  const f = fixture();
  try {
    const first = scheduledGoal(f),
      second = scheduledGoal(f);
    expect(configure(f.file, "owner", first.input, first.auth).state).toBe(
      "configured",
    );
    expect(configure(f.file, "owner", second.input, second.auth).state).toBe(
      "configured",
    );
    f.db
      .prepare(
        "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
      )
      .run(Date.now() - 100, first.id);
    due(f, second.id);
    const c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    expect(c.claim.goalId).toBe(first.id);
    expect(claim(f.file)).toEqual({ state: "busy" });
    const at = Date.now();
    const auto = {
      definitionVersion: 1,
      evaluatedAtMs: at,
      total: 2,
      met: 0,
      notMet: 2,
      unknown: 0,
      profileChanged: 0,
    };
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at + 100);
    expect(
      record(
        f.file,
        "owner",
        first.id,
        { ...auto, evaluatedAtMs: Date.now(), met: 2, notMet: 0 },
        first.auth,
      ).state,
    ).toBe("recorded");
    expect(finish(f.file, c.claim, { progress: auto })).toEqual({
      state: "superseded",
    });
    expect(
      f.db
        .prepare(
          "SELECT met FROM library_quality_goal_progress WHERE goal_id=?",
        )
        .get(first.id),
    ).toEqual({ met: 2 });
    const next = claim(f.file);
    if (next.state !== "claimed") throw Error("second not claimed");
    expect(next.claim.goalId).toBe(second.id);
    expect(finish(f.file, next.claim, { progress: null })).toEqual({
      state: "interrupted",
    });
    expect(claim(f.file)).toEqual({ state: "idle" });
  } finally {
    vi.useRealTimers();
    f.close();
  }
});
test("brief source revision change and account role downgrade permanently suspend automatic consent", () => {
  const f = fixture();
  try {
    const a = scheduledGoal(f);
    expect(configure(f.file, "owner", a.input, a.auth).state).toBe(
      "configured",
    );
    const row = f.db
      .prepare(
        "SELECT activation_id FROM arr_instance_connections WHERE instance_id=?",
      )
      .get(sources[0]!);
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), sources[0]!);
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(row!.activation_id as string, sources[0]!);
    expect(readSchedule(f.file, "owner", a.id, a.auth)).toMatchObject({
      state: "schedule",
      schedule: {
        status: "suspended",
        reason: "authority-changed",
        version: 2,
      },
    });
    expect(
      configure(
        f.file,
        "owner",
        { ...a.input, expectedScheduleVersion: 2 },
        a.auth,
      ).state,
    ).toBe("configured");
    f.db.exec(
      "UPDATE user_accounts SET role_key='observer' WHERE id='owner'; UPDATE user_accounts SET role_key='user' WHERE id='owner';",
    );
    // Restoring the previous role must not revive the original authentication
    // evidence. A newly proven owner can inspect the still-suspended rule.
    expect(readSchedule(f.file, "owner", a.id, a.auth).state).toBe(
      "not-visible",
    );
    const renewed = randomBytes(32),
      renewedId = randomUUID(),
      renewedAt = Date.now();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        renewedId,
        "owner",
        renewed,
        renewedAt,
        renewedAt,
        renewedAt + 60000,
      );
    recordFictionalMfaSession(f.db, "owner", renewedId);
    expect(
      readSchedule(f.file, "owner", a.id, { sessionDigest: renewed }),
    ).toMatchObject({
      state: "schedule",
      schedule: {
        status: "suspended",
        reason: "authority-changed",
        version: 4,
      },
    });
    expect(claim(f.file)).toEqual({ state: "idle" });
  } finally {
    f.close();
  }
});

test("owner notices are opt-in, emitted once for newly observed scheduled milestones, and never shared by source", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(getNoticePref(f.file, "owner", id, auth, null)).toEqual({
      state: "preference",
      preference: { mode: "none", version: 0 },
    });
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, id);
    let c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    const p = {
      definitionVersion: 1,
      evaluatedAtMs: Date.now(),
      total: 2,
      met: 2,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
    };
    expect(finish(f.file, c.claim, { progress: p }).state).toBe("finished");
    expect(
      listNotices(
        f.file,
        "owner",
        { sources: null, page: 1, unreadOnly: false },
        auth,
      ),
    ).toEqual({ state: "notices", page: 1, total: 0, unread: 0, notices: [] });
    const pref = {
      goalId: id,
      expectedVersion: 0,
      mode: "internal",
      confirmedByUser: true,
    };
    expect(
      setNoticePref(f.file, "other", pref, {
        sessionDigest: f.sessions.get("other"),
      }),
    ).toEqual({ state: "not-visible" });
    expect(
      setNoticePref(f.file, "owner", { ...pref, confirmedByUser: false }, auth),
    ).toEqual({ state: "invalid" });
    expect(setNoticePref(f.file, "owner", pref, auth)).toEqual({
      state: "preference",
      preference: { mode: "internal", version: 1 },
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 1000);
    due(f, id);
    c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    expect(
      finish(f.file, c.claim, { progress: { ...p, evaluatedAtMs: Date.now() } })
        .state,
    ).toBe("finished");
    expect(
      listNotices(
        f.file,
        "owner",
        { sources: null, page: 1, unreadOnly: false },
        auth,
      ),
    ).toMatchObject({ total: 0 }); // no historical backfill
    for (const met of [0, 2, 2, 0, 2]) {
      vi.setSystemTime(Date.now() + 1000);
      due(f, id);
      c = claim(f.file);
      if (c.state !== "claimed") throw Error("not claimed");
      expect(
        finish(f.file, c.claim, {
          progress: { ...p, evaluatedAtMs: Date.now(), met, notMet: 2 - met },
        }).state,
      ).toBe("finished");
    }
    const inbox = listNotices(
      f.file,
      "owner",
      { sources: null, page: 1, unreadOnly: false },
      auth,
    );
    if (inbox.state !== "notices") throw Error("notices unavailable");
    expect(inbox).toMatchObject({
      total: 1,
      unread: 1,
      notices: [{ goalId: id, code: "goal-met", readAtMs: null }],
    });
    const n = inbox.notices[0]!;
    expect(
      listNotices(
        f.file,
        "other",
        { sources: null, page: 1, unreadOnly: false },
        { sessionDigest: f.sessions.get("other") },
      ),
    ).toMatchObject({ total: 0, unread: 0 });
    expect(
      listNotices(
        f.file,
        "owner",
        { sources: [sources[0]], page: 1, unreadOnly: false },
        auth,
      ),
    ).toMatchObject({ total: 0, unread: 0 });
    expect(
      markNotice(
        f.file,
        "other",
        { id: n.id, sources: null },
        { sessionDigest: f.sessions.get("other") },
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      markNotice(f.file, "owner", { id: n.id, sources: null }, auth),
    ).toMatchObject({ state: "marked", id: n.id });
    expect(
      listNotices(
        f.file,
        "owner",
        { sources: null, page: 1, unreadOnly: true },
        auth,
      ),
    ).toMatchObject({ total: 0, unread: 0 });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    expect(
      listNotices(
        f.file,
        "owner",
        { sources: null, page: 1, unreadOnly: false },
        auth,
      ),
    ).toMatchObject({ total: 0, unread: 0 });
    expect(
      markNotice(f.file, "owner", { id: n.id, sources: null }, auth),
    ).toEqual({ state: "not-visible" });
  } finally {
    vi.useRealTimers();
    f.close();
  }
});
test("profile change notice records the actual scheduled observation and OAuth cannot ask global inbox", () => {
  const f = fixture();
  try {
    const { auth, id, input } = scheduledGoal(f);
    expect(
      setNoticePref(
        f.file,
        "owner",
        {
          goalId: id,
          expectedVersion: 0,
          mode: "internal",
          confirmedByUser: true,
        },
        auth,
      ).state,
    ).toBe("preference");
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, id);
    const c = claim(f.file);
    if (c.state !== "claimed") throw Error("not claimed");
    expect(
      finish(f.file, c.claim, {
        progress: {
          definitionVersion: 1,
          evaluatedAtMs: Date.now(),
          total: 2,
          met: 0,
          notMet: 0,
          unknown: 1,
          profileChanged: 1,
        },
      }).state,
    ).toBe("suspended");
    const guard = { authorizeRead: () => true };
    expect(
      listNotices(
        f.file,
        "owner",
        { sources: null, page: 1, unreadOnly: false },
        guard,
      ),
    ).toEqual({ state: "invalid" });
    expect(
      listNotices(
        f.file,
        "owner",
        { sources, page: 1, unreadOnly: false },
        guard,
      ),
    ).toMatchObject({
      total: 1,
      unread: 1,
      notices: [{ code: "profile-changed", goalId: id }],
    });
    expect(
      listNotices(
        f.file,
        "owner",
        { sources, page: 1, unreadOnly: false },
        { authorizeRead: () => false },
      ),
    ).toMatchObject({ total: 0, unread: 0 });
  } finally {
    f.close();
  }
});

test("bounded group preserves original members and forces explicit review after change", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! };
    const draft = {
      ...f.draft,
      targets: [f.draft.targets[0]!],
      group: { kind: "radarr-instance" as const, source: sources[0]! },
    };
    expect(
      create(f.file, "owner", { ...draft, targets: f.draft.targets }, auth)
        .state,
    ).toBe("invalid");
    const c = create(f.file, "owner", draft, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    const id = c.goalId;
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: { reference: draft.group, state: "reviewed" },
        targets: [{ source: sources[0] }],
      },
    });
    const p = {
      definitionVersion: 1,
      evaluatedAtMs: Date.now(),
      total: 1,
      met: 1,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
    };
    expect(record(f.file, "owner", id, p, auth).state).toBe("invalid");
    expect(
      record(
        f.file,
        "owner",
        id,
        {
          progress: p,
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("recorded");
    expect(
      setNoticePref(
        f.file,
        "owner",
        {
          goalId: id,
          expectedVersion: 0,
          mode: "internal",
          confirmedByUser: true,
        },
        auth,
      ).state,
    ).toBe("preference");
    expect(
      configure(
        f.file,
        "owner",
        {
          goalId: id,
          expectedDefinitionVersion: 1,
          expectedScheduleVersion: 0,
          mode: "daily",
          confirmedByUser: true,
        },
        auth,
      ).state,
    ).toBe("configured");
    f.db
      .prepare(
        "UPDATE library_quality_goal_schedules SET next_due_at_ms=? WHERE goal_id=?",
      )
      .run(Date.now() - 1, id);
    const worker = claim(f.file);
    expect(worker.state).toBe("claimed");
    if (worker.state !== "claimed") throw Error("claim");
    expect(
      finish(f.file, worker.claim, {
        progress: { ...p, evaluatedAtMs: Date.now() },
      }).state,
    ).toBe("invalid");
    expect(
      finish(f.file, worker.claim, {
        progress: null,
        groupCheck: {
          state: "changed",
          definitionVersion: 1,
          checkedAtMs: Date.now(),
        },
      }).state,
    ).toBe("suspended");
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: { state: "review-required" },
        progress: p,
        targets: [{ source: sources[0] }],
      },
    });
    expect(readSchedule(f.file, "owner", id, auth)).toMatchObject({
      schedule: { status: "suspended", reason: "goal-changed", version: 2 },
    });
    expect(
      configure(
        f.file,
        "owner",
        {
          goalId: id,
          expectedDefinitionVersion: 1,
          expectedScheduleVersion: 2,
          mode: "daily",
          confirmedByUser: true,
        },
        auth,
      ).state,
    ).toBe("conflict");
    expect(
      record(
        f.file,
        "owner",
        id,
        {
          progress: { ...p, evaluatedAtMs: Date.now() },
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("invalid");
    expect(
      listNotices(
        f.file,
        "owner",
        { page: 1, sources: null, unreadOnly: false },
        auth,
      ),
    ).toMatchObject({
      total: 1,
      notices: [{ code: "group-changed", goalId: id }],
    });
    expect(
      listNotices(
        f.file,
        "other",
        { page: 1, sources: null, unreadOnly: false },
        { sessionDigest: f.sessions.get("other")! },
      ),
    ).toMatchObject({ total: 0 });
  } finally {
    f.close();
  }
});

test("group migration retains previous private notice identities and read timestamps", () => {
  const f = fixture(false);
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! };
    const c = create(f.file, "owner", f.draft, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    const id = randomUUID(),
      now = Date.now();
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_notice_preferences VALUES(?,'internal',1)",
      )
      .run(c.goalId);
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_notices VALUES(?,?,1,'goal-met',?,?)",
      )
      .run(id, c.goalId, now, now);
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-4) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-3) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-2) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-1) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(
      listNotices(
        f.file,
        "owner",
        { page: 1, sources: null, unreadOnly: false },
        auth,
      ),
    ).toMatchObject({
      total: 1,
      unread: 0,
      notices: [
        {
          id,
          goalId: c.goalId,
          code: "goal-met",
          observedAtMs: now,
          readAtMs: now,
        },
      ],
    });
    expect(f.db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    f.close();
  }
});

test("manual group review is owner-only and a stale proof cannot restore a reviewed denominator", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! };
    const c = create(
      f.file,
      "owner",
      {
        ...f.draft,
        targets: [f.draft.targets[0]!],
        group: { kind: "radarr-instance", source: sources[0] },
      },
      auth,
    );
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    const id = c.goalId,
      checked = Date.now();
    const proof = {
      progress: null,
      groupCheck: {
        state: "changed",
        definitionVersion: 1,
        checkedAtMs: checked,
      },
    };
    expect(
      record(f.file, "other", id, proof, {
        sessionDigest: f.sessions.get("other")!,
      }).state,
    ).toBe("not-visible");
    expect(
      record(
        f.file,
        "owner",
        id,
        {
          ...proof,
          groupCheck: { ...proof.groupCheck, checkedAtMs: checked - 60_000 },
        },
        auth,
      ).state,
    ).toBe("invalid");
    expect(record(f.file, "owner", id, proof, auth).state).toBe(
      "review-required",
    );
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: { group: { state: "review-required" }, progress: null },
    });
    expect(record(f.file, "owner", id, proof, auth).state).toBe("invalid");
    expect(
      manage(f.file, "owner", { id, action: "pause", expectedVersion: 1 }, auth)
        .state,
    ).toBe("updated");
    expect(
      manage(
        f.file,
        "owner",
        { id, action: "resume", expectedVersion: 2 },
        auth,
      ).state,
    ).toBe("conflict");

    expect(
      listNotices(
        f.file,
        "owner",
        { page: 1, sources: null, unreadOnly: false },
        auth,
      ),
    ).toMatchObject({ total: 0 });
  } finally {
    f.close();
  }
});

test("owner film list is rechecked atomically at goal creation and progress commit", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      listId = randomUUID(),
      now = Date.now();
    f.db
      .prepare(
        "INSERT INTO library_personal_lists VALUES(?,?,'Fixture','custom',1,?,?)",
      )
      .run(listId, "owner", now, now);
    f.db
      .prepare(
        "INSERT INTO library_personal_list_items VALUES(?,'film',401,NULL,1,?)",
      )
      .run(listId, now);
    const draft = {
      ...f.draft,
      targets: [f.draft.targets[0]!],
      group: { kind: "radarr-personal-list", source: sources[0], listId },
    };
    expect(
      create(f.file, "other", draft, {
        sessionDigest: f.sessions.get("other")!,
      }).state,
    ).toBe("not-visible");
    const c = create(f.file, "owner", draft, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    const id = c.goalId,
      p = {
        definitionVersion: 1,
        evaluatedAtMs: Date.now(),
        total: 1,
        met: 1,
        notMet: 0,
        unknown: 0,
        profileChanged: 0,
      };
    f.db
      .prepare("UPDATE library_personal_lists SET name='Renamed' WHERE id=?")
      .run(listId);
    expect(
      record(
        f.file,
        "owner",
        id,
        {
          progress: p,
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("recorded");
    f.db
      .prepare(
        "INSERT INTO library_personal_list_items VALUES(?,'film',402,NULL,2,?)",
      )
      .run(listId, now);
    expect(create(f.file, "owner", draft, auth).state).toBe("not-visible");
    expect(
      record(
        f.file,
        "owner",
        id,
        {
          progress: { ...p, evaluatedAtMs: Date.now() },
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("review-required");
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: { reference: draft.group, state: "review-required" },
        progress: p,
      },
    });
    f.db.prepare("DELETE FROM library_personal_lists WHERE id=?").run(listId);
    expect(load(f.file, "owner", id, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: { reference: draft.group, state: "review-required" },
      },
    });
  } finally {
    f.close();
  }
});

test("personal-list migration preserves reviewed and historical native group records", () => {
  const f = fixture(true, false);
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      draft = { ...f.draft, targets: [f.draft.targets[0]!] };
    const c = create(f.file, "owner", draft, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    const now = Date.now();
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_groups VALUES(?,?,?,NULL,NULL,'review-required',?)",
      )
      .run(c.goalId, "radarr-instance", sources[0]!, now);
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-3) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-2) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-1) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(load(f.file, "owner", c.goalId, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: {
          reference: { kind: "radarr-instance", source: sources[0] },
          state: "review-required",
          checkedAtMs: now,
        },
      },
    });
    expect(f.db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    f.close();
  }
});

test("Sonarr aggregate persists exact canonical series manifest and refuses malformed identities", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! };
    const target = f.draft.targets[1]!;
    if (target.target.kind !== "episode") throw Error("episode expected");
    const series = [
      { seriesId: target.target.seriesId, tvdbId: 401 },
      { seriesId: target.target.seriesId + 1, tvdbId: 402 },
    ];
    const draft = {
      ...f.draft,
      targets: [target],
      group: {
        kind: "sonarr-instance" as const,
        source: target.source,
        series,
      },
    };
    expect(
      create(
        f.file,
        "owner",
        { ...draft, group: { ...draft.group, series: [series[1]!] } },
        auth,
      ).state,
    ).toBe("invalid");
    expect(
      create(
        f.file,
        "owner",
        {
          ...draft,
          group: { ...draft.group, series: [series[0]!, series[0]!] },
        },
        auth,
      ).state,
    ).toBe("invalid");
    const c = create(f.file, "owner", draft, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    expect(load(f.file, "owner", c.goalId, auth)).toMatchObject({
      state: "loaded",
      definition: { group: { reference: draft.group, state: "reviewed" } },
    });
    f.db
      .prepare(
        "UPDATE library_quality_goal_groups SET series_json=? WHERE goal_id=?",
      )
      .run(JSON.stringify([series[1]]), c.goalId);
    expect(load(f.file, "owner", c.goalId, auth).state).not.toBe("loaded");
  } finally {
    f.close();
  }
});

test("owner series list atomically includes series with zero sampled episodes", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      listId = randomUUID(),
      now = Date.now();
    const target = f.draft.targets[1]!;
    if (target.target.kind !== "episode") throw Error("episode expected");
    const series = [
      { seriesId: target.target.seriesId, tvdbId: 401 },
      { seriesId: target.target.seriesId + 1, tvdbId: 402 },
    ];
    f.db
      .prepare(
        "INSERT INTO library_personal_lists VALUES(?,?,'Fixture','custom',1,?,?)",
      )
      .run(listId, "owner", now, now);
    for (const [i, row] of series.entries())
      f.db
        .prepare(
          "INSERT INTO library_personal_list_items VALUES(?,'series',?,NULL,?,?)",
        )
        .run(listId, row.tvdbId, i + 1, now);
    const draft = {
      ...f.draft,
      targets: [target],
      group: {
        kind: "sonarr-personal-list" as const,
        source: target.source,
        listId,
        series,
      },
    };
    const c = create(f.file, "owner", draft, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    const p = {
      definitionVersion: 1,
      evaluatedAtMs: Date.now(),
      total: 1,
      met: 1,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
    };
    expect(
      record(
        f.file,
        "owner",
        c.goalId,
        {
          progress: p,
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("recorded");
    f.db
      .prepare(
        "DELETE FROM library_personal_list_items WHERE list_id=? AND canonical_id=402",
      )
      .run(listId);
    expect(
      record(
        f.file,
        "owner",
        c.goalId,
        {
          progress: { ...p, evaluatedAtMs: Date.now() },
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("review-required");
    expect(load(f.file, "owner", c.goalId, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: { reference: draft.group, state: "review-required" },
        progress: p,
      },
    });
    expect(create(f.file, "owner", draft, auth).state).toBe("not-visible");
  } finally {
    f.close();
  }
});

test("mixed owner list binds both grants and exact canonical namespaces, including empty series", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      listId = randomUUID(),
      now = Date.now();
    const film = f.draft.targets[0]!,
      episode = f.draft.targets[1]!;
    if (film.target.kind !== "film" || episode.target.kind !== "episode")
      throw Error("fixture");
    const series = [
      { seriesId: episode.target.seriesId, tvdbId: film.target.tmdbId },
      { seriesId: episode.target.seriesId + 1, tvdbId: film.target.tmdbId + 1 },
    ];
    f.db
      .prepare(
        "INSERT INTO library_personal_lists VALUES(?,?,'Fixture','custom',1,?,?)",
      )
      .run(listId, "owner", now, now);
    const add = f.db.prepare(
      "INSERT INTO library_personal_list_items VALUES(?,?,?,NULL,?,?)",
    );
    add.run(listId, "film", film.target.tmdbId, 1, now);
    series.forEach((v, i) => add.run(listId, "series", v.tvdbId, i + 2, now));
    const group = {
      kind: "mixed-personal-list" as const,
      listId,
      filmSource: film.source,
      seriesSource: episode.source,
      series,
    };
    const draft = { ...f.draft, group };
    expect(
      create(f.file, "owner", { ...draft, targets: [film] }, auth).state,
    ).toBe("invalid");
    expect(
      create(
        f.file,
        "owner",
        { ...draft, group: { ...group, seriesSource: film.source } },
        auth,
      ).state,
    ).toBe("invalid");
    expect(
      create(f.file, "other", draft, {
        sessionDigest: f.sessions.get("other")!,
      }).state,
    ).toBe("not-visible");
    const c = create(f.file, "owner", draft, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    expect(load(f.file, "owner", c.goalId, auth)).toMatchObject({
      state: "loaded",
      definition: { group: { reference: group, state: "reviewed" } },
    });
    expect(
      list(f.file, "owner", { page: 1, sources: [film.source] }, auth),
    ).toMatchObject({ total: 0 });
    expect(
      list(
        f.file,
        "owner",
        { page: 1, sources: [film.source, episode.source] },
        auth,
      ),
    ).toMatchObject({ total: 1 });
    const p = {
      definitionVersion: 1,
      evaluatedAtMs: Date.now(),
      total: 2,
      met: 2,
      notMet: 0,
      unknown: 0,
      profileChanged: 0,
    };
    expect(
      record(
        f.file,
        "owner",
        c.goalId,
        {
          progress: p,
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("recorded");
    f.db
      .prepare(
        "DELETE FROM library_personal_list_items WHERE list_id=? AND kind='series' AND canonical_id=?",
      )
      .run(listId, series[1]!.tvdbId);
    expect(
      record(
        f.file,
        "owner",
        c.goalId,
        {
          progress: { ...p, evaluatedAtMs: Date.now() },
          groupCheck: {
            state: "matched",
            definitionVersion: 1,
            checkedAtMs: Date.now(),
          },
        },
        auth,
      ).state,
    ).toBe("review-required");
    expect(load(f.file, "owner", c.goalId, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: { reference: group, state: "review-required" },
        progress: p,
      },
    });
    expect(create(f.file, "owner", draft, auth).state).toBe("not-visible");
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(episode.source);
    expect(load(f.file, "owner", c.goalId, auth).state).not.toBe("loaded");
    expect(
      list(
        f.file,
        "owner",
        { page: 1, sources: [film.source, episode.source] },
        auth,
      ),
    ).toMatchObject({ total: 0 });
  } finally {
    f.close();
  }
});

test("migration to mixed lists preserves a prior Sonarr list reference and canonical manifest", () => {
  const f = fixture(true, true, false);
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      oldList = randomUUID();
    const target = f.draft.targets[1]!;
    if (target.target.kind !== "episode") throw Error("episode expected");
    const series = [
      { seriesId: target.target.seriesId, tvdbId: 401 },
      { seriesId: target.target.seriesId + 1, tvdbId: 402 },
    ];
    const c = create(f.file, "owner", { ...f.draft, targets: [target] }, auth);
    expect(c.state).toBe("created");
    if (c.state !== "created") throw Error("create");
    const checkedAtMs = Date.now();
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_groups VALUES(?,?,?,NULL,NULL,'review-required',?,?,?)",
      )
      .run(
        c.goalId,
        "sonarr-personal-list",
        target.source,
        checkedAtMs,
        oldList,
        JSON.stringify(series),
      );
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/" + migrations.at(-1) + "/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(load(f.file, "owner", c.goalId, auth)).toMatchObject({
      state: "loaded",
      definition: {
        group: {
          reference: {
            kind: "sonarr-personal-list",
            source: target.source,
            listId: oldList,
            series,
          },
          state: "review-required",
          checkedAtMs,
        },
      },
    });
    expect(f.db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    f.close();
  }
});

test("notification overview uses current grants and activation for every selected source, private goals, and independent windows", () => {
  const f = fixture(true, true, true, true);
  try {
    const { auth, id } = scheduledGoal(f);
    const now = Date.now();
    const noticeId = randomUUID();
    f.db
      .prepare(
        "INSERT INTO library_quality_goal_notices VALUES(?,?,1,'goal-met',?,NULL)",
      )
      .run(noticeId, id, now - 8 * 86400000);
    const ids = sources.map(() => randomUUID());
    for (const [index, source] of sources.entries()) {
      f.db
        .prepare(
          "INSERT INTO arr_notification_preferences VALUES(?,?,'health','individual')",
        )
        .run("owner", source);
      const target = f.draft.targets[index]!;
      f.db
        .prepare(
          "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          ids[index]!,
          "fixture-" + index,
          source,
          target.activationId!,
          "health",
          "native-health-warning",
          "opened",
          "warning",
          now - 100 - index,
          null,
        );
    }
    // Older activation, stale source period, system event, and another user's
    // read receipt must not change the owner's overview.
    const extra = f.db.prepare(
      "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
    );
    extra.run(
      randomUUID(),
      "old-activation",
      sources[0]!,
      randomUUID(),
      "health",
      "native-health-warning",
      "opened",
      "warning",
      now - 100,
      null,
    );
    extra.run(
      randomUUID(),
      "old-period",
      sources[0]!,
      f.draft.targets[0]!.activationId!,
      "health",
      "native-health-warning",
      "opened",
      "warning",
      now - 8 * 86400000,
      null,
    );
    extra.run(
      randomUUID(),
      "system",
      null,
      null,
      "system",
      "backup-failed",
      "opened",
      "critical",
      now - 10,
      null,
    );
    f.db
      .prepare("INSERT INTO arr_notification_reads VALUES(?,?,?)")
      .run("other", ids[0]!, now);
    expect(overview(f.file, "owner", { sources, days: 7 }, auth)).toMatchObject(
      {
        state: "overview",
        inboxes: [
          {
            source: sources[0],
            unread: 1,
            items: [{ id: ids[0], readAtMs: null }],
          },
          {
            source: sources[1],
            unread: 1,
            items: [{ id: ids[1], readAtMs: null }],
          },
        ],
        goals: { total: 1, unread: 1, notices: [{ id: noticeId }] },
      },
    );
    expect(
      overview(f.file, "owner", { sources: [sources[0]], days: 7 }, auth),
    ).toMatchObject({ state: "overview", goals: { total: 0 } });
    expect(
      overview(
        f.file,
        "other",
        { sources, days: 7 },
        { sessionDigest: f.sessions.get("other") },
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      overview(
        f.file,
        "other",
        { sources: [sources[0]], days: 7 },
        { sessionDigest: f.sessions.get("other") },
      ),
    ).toMatchObject({
      state: "overview",
      inboxes: [{ unread: 0, items: [] }],
      goals: { total: 0 },
    });
    const queried: string[] = [];
    const authorizeRead = (actor: string, source: string, revision: string) => {
      queried.push(source);
      return (
        actor === "owner" &&
        f.draft.targets.some(
          (t) => t.source === source && t.sourceRevision === revision,
        )
      );
    };
    expect(
      overview(f.file, "owner", { sources, days: 7 }, { authorizeRead }),
    ).toMatchObject({ state: "overview" });
    expect(new Set(queried)).toEqual(new Set(sources));
    expect(
      overview(
        f.file,
        "owner",
        { sources, days: 7 },
        { authorizeRead: (_: string, s: string) => s === sources[0] },
      ),
    ).toEqual({ state: "not-visible" });
    let requests = 0;
    expect(
      overview(
        f.file,
        "owner",
        { sources, days: 7 },
        { authorizeRead: () => ++requests <= 2 },
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      overview(
        f.file,
        "owner",
        { sources: [sources[0], sources[0]], days: 7 },
        auth,
      ),
    ).toEqual({ state: "invalid" });
    expect(overview(f.file, "owner", { sources, days: 2 }, auth)).toEqual({
      state: "invalid",
    });
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='owner' AND instance_id=?",
      )
      .run(sources[1]!);
    expect(overview(f.file, "owner", { sources, days: 7 }, auth)).toEqual({
      state: "not-visible",
    });
    expect(
      overview(f.file, "owner", { sources: [sources[0]], days: 7 }, auth),
    ).toMatchObject({ state: "overview", goals: { total: 0 } });
    f.db
      .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='owner'")
      .run(Date.now());
    expect(
      overview(f.file, "owner", { sources: [sources[0]], days: 7 }, auth),
    ).toEqual({ state: "not-visible" });
  } finally {
    f.close();
  }
});

test("production quality goal scheduling requires fresh owner consent and fences legacy local schedules", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner") };
    const draft = { ...f.draft, targets: [f.draft.targets[0]!] };
    const g = create(f.file, "owner", draft, auth);
    if (g.state !== "created") throw Error("fixture");
    const input = {
      goalId: g.goalId,
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      mode: "daily",
      confirmedByUser: true,
    };
    expect(configure(f.file, "owner", input, auth).state).toBe("configured");
    due(f, g.goalId);
    expect(claim(f.file, "production")).toEqual({ state: "idle" });
    expect(
      readSchedule(f.file, "owner", g.goalId, auth, "production"),
    ).toMatchObject({
      state: "schedule",
      schedule: { version: 1, status: "disabled", nextDueAtMs: null },
    });
    expect(
      configure(
        f.file,
        "owner",
        { ...input, expectedScheduleVersion: 1 },
        auth,
        "production",
      ),
    ).toMatchObject({
      state: "configured",
      schedule: { version: 2, status: "enabled" },
    });
    expect(
      configure(
        f.file,
        "owner",
        { ...input, expectedScheduleVersion: 2 },
        auth,
      ),
    ).toEqual({ state: "not-visible" });
    due(f, g.goalId);
    expect(claim(f.file)).toEqual({ state: "idle" });
    const c = claim(f.file, "production");
    if (c.state !== "claimed") throw Error(JSON.stringify(c));
    expect(preflight(f.file, c.claim)).toEqual({ state: "not-visible" });
    expect(preflight(f.file, c.claim, "production")).toMatchObject({
      state: "authorized",
      actor: "owner",
    });
    f.db
      .prepare(
        "UPDATE custom_source_grant_revisions SET revision=lower(hex(randomblob(16))) WHERE user_id=? AND instance_id=?",
      )
      .run("owner", sources[0]);
    expect(preflight(f.file, c.claim, "production")).toEqual({
      state: "not-visible",
    });
    expect(claim(f.file, "production")).toEqual({ state: "suspended" });
    expect(
      readSchedule(f.file, "owner", g.goalId, auth, "production"),
    ).toMatchObject({
      state: "schedule",
      schedule: { status: "suspended", reason: "authority-changed" },
    });
  } finally {
    f.close();
  }
});

test("production schedule does not silently admit multi-target goals or downgraded owner authority", () => {
  const f = fixture();
  try {
    const group = scheduledGoal(f);
    expect(
      configure(f.file, "owner", group.input, group.auth, "production"),
    ).toEqual({ state: "not-visible" });
    const g = create(
      f.file,
      "owner",
      { ...f.draft, targets: [f.draft.targets[0]!] },
      group.auth,
    );
    if (g.state !== "created") throw Error("fixture");
    const input = {
      goalId: g.goalId,
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      mode: "weekly",
      confirmedByUser: true,
    };
    expect(
      configure(f.file, "owner", input, group.auth, "production"),
    ).toMatchObject({ state: "configured" });
    f.db
      .prepare(
        "UPDATE account_role_assignment_revisions SET revision=revision+1 WHERE user_id='owner'",
      )
      .run();
    due(f, g.goalId);
    expect(claim(f.file, "production")).toEqual({ state: "suspended" });
    expect(
      f.db
        .prepare(
          "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
        )
        .get(g.goalId),
    ).toMatchObject({ status: "suspended" });
  } finally {
    f.close();
  }
});

test("explicit film group visibility is bounded before pagination and never adds scheduler consent", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner") };
    const first = f.draft.targets[0]!;
    const group = create(
      f.file,
      "owner",
      {
        ...f.draft,
        targets: [
          first,
          { ...first, target: { kind: "film", movieId: 33, tmdbId: 999 } },
        ],
      },
      auth,
    );
    if (group.state !== "created") throw Error("group fixture");
    const query = { sources: [sources[0]], page: 1 };
    expect(list(f.file, "owner", query, auth, true)).toMatchObject({
      state: "listed",
      total: 0,
    });
    expect(list(f.file, "owner", query, auth, true, 10)).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [
        {
          id: group.goalId,
          targets: [
            first,
            { target: { kind: "film", movieId: 33, tmdbId: 999 } },
          ],
        },
      ],
    });
    expect(
      configure(
        f.file,
        "owner",
        {
          goalId: group.goalId,
          expectedDefinitionVersion: 1,
          expectedScheduleVersion: 0,
          mode: "daily",
          confirmedByUser: true,
        },
        auth,
        "production",
      ),
    ).toEqual({ state: "not-visible" });
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_consents",
        )
        .get()?.n,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test("selected production group schedule needs distinct realm, exact digest, and never revives after operator revocation", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner") };
    const first = f.draft.targets[0]!;
    const g = create(
      f.file,
      "owner",
      {
        ...f.draft,
        targets: [
          first,
          { ...first, target: { kind: "film", movieId: 33, tmdbId: 999 } },
        ],
      },
      auth,
    );
    if (g.state !== "created") throw Error("group fixture");
    const input = {
      goalId: g.goalId,
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      mode: "daily",
      confirmedByUser: true,
    };
    expect(configure(f.file, "owner", input, auth, "production")).toEqual({
      state: "not-visible",
    });
    expect(
      configure(f.file, "owner", input, auth, "production-group"),
    ).toMatchObject({
      state: "configured",
      schedule: { version: 1, status: "enabled" },
    });
    expect(
      f.db
        .prepare(
          "SELECT selection_digest FROM library_production_quality_goal_group_consents WHERE goal_id=?",
        )
        .get(g.goalId)?.selection_digest,
    ).toMatch(/^[a-f0-9]{64}$/);
    due(f, g.goalId);
    expect(claim(f.file, "local")).toEqual({ state: "idle" });
    const c = claim(f.file, "production-group");
    if (c.state !== "claimed") throw Error(JSON.stringify(c));
    expect(preflight(f.file, c.claim, "production-group")).toMatchObject({
      state: "authorized",
      actor: "owner",
    });
    expect(preflight(f.file, c.claim, "production")).toEqual({
      state: "not-visible",
    });
    f.db
      .prepare(
        "UPDATE library_quality_goal_targets SET native_id=34 WHERE goal_id=? AND ordinal=1",
      )
      .run(g.goalId);
    expect(preflight(f.file, c.claim, "production-group")).toEqual({
      state: "not-visible",
    });
    expect(claim(f.file, "production-group")).toEqual({ state: "suspended" });
    const suspended = f.db
      .prepare(
        "SELECT version,status FROM library_quality_goal_schedules WHERE goal_id=?",
      )
      .get(g.goalId);
    expect(suspended?.status).toBe("suspended");
    expect(
      configure(
        f.file,
        "owner",
        { ...input, expectedScheduleVersion: suspended?.version },
        auth,
        "production-group",
      ),
    ).toMatchObject({ state: "configured" });
    expect(revokeDisabledGroups(f.file)).toBe(true);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_group_consents",
        )
        .get()?.n,
    ).toBe(0);
    expect(
      f.db
        .prepare(
          "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
        )
        .get(g.goalId)?.status,
    ).toBe("suspended");
    expect(claim(f.file, "production-group")).toEqual({ state: "idle" });
    expect(
      configure(
        f.file,
        "owner",
        { ...input, expectedScheduleVersion: 0 },
        auth,
        "production-group",
      ),
    ).toMatchObject({ state: "conflict" });
  } finally {
    f.close();
  }
});

test("production named series list stays separate from aggregate and from scheduled film permissions", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      target = f.draft.targets[1]!;
    if (target.target.kind !== "episode") throw Error("episode expected");
    const reference = {
      kind: "sonarr-series" as const,
      source: target.source,
      seriesId: target.target.seriesId,
      tvdbId: 401,
    };
    const named = create(
      f.file,
      "owner",
      { ...f.draft, targets: [target], group: reference },
      auth,
    );
    if (named.state !== "created") throw Error("goal fixture");
    const aggregate = create(
      f.file,
      "owner",
      {
        ...f.draft,
        targets: [target],
        group: {
          kind: "sonarr-instance",
          source: target.source,
          series: [{ seriesId: target.target.seriesId, tvdbId: 401 }],
        },
      },
      auth,
    );
    if (aggregate.state !== "created") throw Error("aggregate fixture");
    const listId = randomUUID(),
      now = Date.now();
    f.db
      .prepare(
        "INSERT INTO library_personal_lists VALUES(?,?,'Fixture','custom',1,?,?)",
      )
      .run(listId, "owner", now, now);
    f.db
      .prepare(
        "INSERT INTO library_personal_list_items VALUES(?,'series',?,NULL,?,?)",
      )
      .run(listId, 401, 1, now);
    f.db
      .prepare(
        "INSERT INTO library_personal_list_items VALUES(?,'series',?,NULL,?,?)",
      )
      .run(listId, 402, 2, now);
    const aggregateList = create(
      f.file,
      "owner",
      {
        ...f.draft,
        targets: [target],
        group: {
          kind: "sonarr-personal-list",
          source: target.source,
          listId,
          series: [
            { seriesId: target.target.seriesId, tvdbId: 401 },
            { seriesId: target.target.seriesId + 1, tvdbId: 402 },
          ],
        },
      },
      auth,
    );
    if (aggregateList.state !== "created") throw Error("list fixture");
    const query = { sources: [target.source], page: 1 };
    expect(list(f.file, "owner", query, auth, true, 10)).toMatchObject({
      state: "listed",
      total: 0,
    });
    expect(list(f.file, "owner", query, auth, true, 10, true)).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [{ id: named.goalId, group: { reference } }],
    });
    const included = list(
      f.file,
      "owner",
      query,
      auth,
      true,
      10,
      true,
      false,
      true,
    );
    expect(included).toMatchObject({ state: "listed", total: 3 });
    if (included.state !== "listed") throw Error("list");
    expect(included.definitions.map((d) => d.id).sort()).toEqual(
      [named.goalId, aggregate.goalId, aggregateList.goalId].sort(),
    );
    expect(
      list(f.file, "owner", query, auth, true, 10, false, false, true),
    ).toMatchObject({ state: "invalid" });
    expect(
      configure(
        f.file,
        "owner",
        {
          goalId: aggregate.goalId,
          expectedDefinitionVersion: 1,
          expectedScheduleVersion: 0,
          mode: "daily",
          confirmedByUser: true,
        },
        auth,
        {
          kind: "production-named",
          explicitGroups: false,
          films: false,
          series: true,
        },
      ),
    ).toMatchObject({ state: "not-visible" });
    const aggregateRealm = {
      kind: "production-named" as const,
      explicitGroups: false,
      films: false,
      series: true,
      aggregates: true,
    };
    const aggregateRule = {
      goalId: aggregateList.goalId,
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      mode: "daily",
      confirmedByUser: true,
    };
    expect(
      configure(f.file, "owner", aggregateRule, auth, aggregateRealm),
    ).toMatchObject({ state: "configured" });
    expect(
      f.db
        .prepare(
          "SELECT reference_kind,selection_digest FROM library_production_quality_goal_aggregate_consents WHERE goal_id=?",
        )
        .get(aggregateList.goalId),
    ).toMatchObject({
      reference_kind: "sonarr-personal-list",
      selection_digest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_named_consents",
        )
        .get()?.n,
    ).toBe(0);
    due(f, aggregateList.goalId);
    const aggregateClaim = claim(f.file, aggregateRealm);
    if (aggregateClaim.state !== "claimed") throw Error("aggregate claim");
    expect(
      preflight(f.file, aggregateClaim.claim, aggregateRealm),
    ).toMatchObject({ state: "authorized" });
    expect(
      preflight(f.file, aggregateClaim.claim, {
        ...aggregateRealm,
        aggregates: false,
      }),
    ).toMatchObject({ state: "not-visible" });
    // Removing a zero-episode series from both the owner list and manifest must
    // not silently keep an older consent or allow its delayed execution.
    f.db
      .prepare(
        "DELETE FROM library_personal_list_items WHERE list_id=? AND canonical_id=402",
      )
      .run(listId);
    f.db
      .prepare(
        "UPDATE library_quality_goal_groups SET series_json=? WHERE goal_id=?",
      )
      .run(
        JSON.stringify([{ seriesId: target.target.seriesId, tvdbId: 401 }]),
        aggregateList.goalId,
      );
    expect(
      preflight(f.file, aggregateClaim.claim, aggregateRealm),
    ).toMatchObject({ state: "not-visible" });
    expect(claim(f.file, aggregateRealm)).toMatchObject({ state: "suspended" });
    expect(
      configure(
        f.file,
        "owner",
        { ...aggregateRule, goalId: named.goalId },
        auth,
        aggregateRealm,
      ),
    ).toMatchObject({ state: "configured" });
    expect(revokeDisabledNamed(f.file, true, false, false)).toBe(true);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_aggregate_consents",
        )
        .get()?.n,
    ).toBe(0);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_named_consents WHERE goal_id=?",
        )
        .get(named.goalId)?.n,
    ).toBe(1);
    expect(
      f.db
        .prepare(
          "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
        )
        .get(named.goalId)?.status,
    ).toBe("enabled");
    expect(claim(f.file, aggregateRealm)).toMatchObject({ state: "idle" });
    const input = {
      goalId: named.goalId,
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      mode: "daily",
      confirmedByUser: true,
    };
    expect(
      configure(f.file, "owner", input, auth, "production-group"),
    ).toMatchObject({ state: "not-visible" });
    expect(configure(f.file, "owner", input, auth, "production")).toMatchObject(
      { state: "not-visible" },
    );
    expect(
      list(
        f.file,
        "owner",
        query,
        { authorizeRead: () => true },
        true,
        10,
        true,
      ),
    ).toMatchObject({ state: "invalid" });
  } finally {
    f.close();
  }
});

test("production named film references filter before pagination and never acquire scheduling authority", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      target = f.draft.targets[0]!,
      source = target.source;
    const group = { kind: "radarr-instance" as const, source };
    const named = create(
      f.file,
      "owner",
      { ...f.draft, targets: [target], group },
      auth,
    );
    if (named.state !== "created") throw Error("fixture");
    const single = create(
      f.file,
      "owner",
      { ...f.draft, targets: [target] },
      auth,
    );
    if (single.state !== "created") throw Error("fixture");
    const query = { sources: [source], page: 1 };
    expect(
      list(f.file, "owner", query, auth, true, 10, true, false),
    ).toMatchObject({
      state: "listed",
      total: 1,
      definitions: [{ id: single.goalId }],
    });
    const listed = list(f.file, "owner", query, auth, true, 1, false, true);
    expect(listed).toMatchObject({ state: "listed", total: 2 });
    expect(
      listed.state === "listed" ? listed.definitions.map((d) => d.id) : [],
    ).toEqual(expect.arrayContaining([named.goalId, single.goalId]));
    expect(
      list(
        f.file,
        "owner",
        query,
        { authorizeRead: () => true },
        true,
        10,
        false,
        true,
      ),
    ).toMatchObject({ state: "invalid" });
    const input = {
      goalId: named.goalId,
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      mode: "daily",
      confirmedByUser: true,
    };
    expect(
      configure(f.file, "owner", input, auth, "production-group"),
    ).toMatchObject({ state: "not-visible" });
  } finally {
    f.close();
  }
});

test("named production schedule binds the exact reference with distinct scope and revokes each disabled type", () => {
  const f = fixture();
  try {
    const auth = { sessionDigest: f.sessions.get("owner")! },
      film = f.draft.targets[0]!,
      episode = f.draft.targets[1]!;
    if (episode.target.kind !== "episode") throw Error("fixture");
    const c = create(
      f.file,
      "owner",
      {
        ...f.draft,
        targets: [film],
        group: {
          kind: "radarr-collection",
          source: film.source,
          collectionId: 3,
          tmdbId: 777,
        },
      },
      auth,
    );
    const s = create(
      f.file,
      "owner",
      {
        ...f.draft,
        targets: [episode],
        group: {
          kind: "sonarr-series",
          source: episode.source,
          seriesId: episode.target.seriesId,
          tvdbId: 401,
        },
      },
      auth,
    );
    if (c.state !== "created" || s.state !== "created") throw Error("fixture");
    const q = (goalId: string) => ({
      goalId,
      expectedDefinitionVersion: 1,
      expectedScheduleVersion: 0,
      mode: "daily",
      confirmedByUser: true,
    });
    const films = {
        kind: "production-named" as const,
        explicitGroups: false,
        films: true,
        series: false,
      },
      both = { ...films, series: true };
    expect(
      configure(f.file, "owner", q(c.goalId), auth, "production-group"),
    ).toMatchObject({ state: "not-visible" });
    expect(configure(f.file, "owner", q(s.goalId), auth, films)).toMatchObject({
      state: "not-visible",
    });
    expect(configure(f.file, "owner", q(c.goalId), auth, films)).toMatchObject({
      state: "configured",
    });
    expect(configure(f.file, "owner", q(s.goalId), auth, both)).toMatchObject({
      state: "configured",
    });
    expect(
      f.db
        .prepare(
          "SELECT reference_kind,selection_digest FROM library_production_quality_goal_named_consents WHERE goal_id=?",
        )
        .get(c.goalId),
    ).toMatchObject({
      reference_kind: "radarr-collection",
      selection_digest: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_group_consents",
        )
        .get()?.n,
    ).toBe(0);
    due(f, c.goalId);
    const current = claim(f.file, films);
    if (current.state !== "claimed") throw Error(JSON.stringify(current));
    expect(preflight(f.file, current.claim, films)).toMatchObject({
      state: "authorized",
    });
    expect(preflight(f.file, current.claim, "production-group")).toMatchObject({
      state: "not-visible",
    });
    f.db
      .prepare(
        "UPDATE library_quality_goal_groups SET provider_id=778 WHERE goal_id=?",
      )
      .run(c.goalId);
    expect(preflight(f.file, current.claim, films)).toMatchObject({
      state: "not-visible",
    });
    expect(claim(f.file, films)).toMatchObject({ state: "suspended" });
    // The series consent survives operator disabling films and no group approval
    // is promoted. Re-enabling film references alone cannot restore the old rule.
    expect(revokeDisabledNamed(f.file, true, false)).toBe(true);
    expect(
      f.db
        .prepare(
          "SELECT reference_kind FROM library_production_quality_goal_named_consents",
        )
        .all(),
    ).toMatchObject([{ reference_kind: "sonarr-series" }]);
    expect(claim(f.file, both)).toMatchObject({ state: "idle" });
    expect(revokeDisabledNamed(f.file, false, false)).toBe(true);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM library_production_quality_goal_named_consents",
        )
        .get()?.n,
    ).toBe(0);
    expect(
      f.db
        .prepare(
          "SELECT status FROM library_quality_goal_schedules WHERE goal_id=?",
        )
        .get(s.goalId)?.status,
    ).toBe("suspended");
    expect(claim(f.file, both)).toMatchObject({ state: "idle" });
  } finally {
    f.close();
  }
});
