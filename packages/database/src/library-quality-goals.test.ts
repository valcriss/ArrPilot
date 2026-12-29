import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  createLibraryQualityGoalUnderLease as create,
  loadLibraryQualityGoalUnderLease as load,
  recordLibraryQualityGoalProgressUnderLease as record,
  listLibraryQualityGoalsUnderLease as list,
  listOwnedLibraryQualityGoalHeadersUnderLease as headers,
  manageLibraryQualityGoalUnderLease as manage,
  type LibraryQualityGoalDraft,
} from "./library-quality-goals.js";
const migrations = [
  "20261207164000_accounts_roles",
  "20261208044500_web_sessions",
  "20261209021500_arr_read_grants",
  "20261209024500_arr_instance_drafts",
  "20261222125000_arr_active_connections",
  "20261229000500_library_quality_goals",
];
const sources = [
  "arr-00000000-0000-0000-0000-000000000001",
  "arr-00000000-0000-0000-0000-000000000002",
];
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-qgoal-")),
    file = join(dir, "fixture.db"),
    db = new DatabaseSync(file, { allowExtension: false });
  db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
  for (const name of migrations)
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
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      randomUUID(),
      actor,
      digest,
      now - 1000,
      now - 500,
      now + 3600000,
    );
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
