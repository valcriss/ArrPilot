import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID, randomBytes } from "node:crypto";
import { createSecretEnvelope } from "@arrpilot/security";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createScheduledSearchDraftUnderLease as create,
  readScheduledSearchDraftBindingUnderLease as binding,
  readScheduledSearchDraftUnderLease as read,
  listScheduledSearchDraftsUnderLease as list,
  cancelScheduledSearchDraftUnderLease as cancel,
  createProductionQualityUpgradeDraftUnderLease as createUpgrade,
  readProductionQualityUpgradeDraftBindingUnderLease as bindUpgrade,
  readProductionQualityUpgradeDraftUnderLease as readUpgrade,
  listProductionQualityUpgradeDraftsUnderLease as listUpgrade,
} from "./arr-active-connection.js";
import {
  parseScheduledSearchDraft,
  scheduledDraftTargetKey,
} from "./scheduled-search-draft.js";
const day = 86_400_000;
const now = Date.now();
const source = "arr-00000000-0000-0000-0000-000000000001";
const episodeSource = "arr-00000000-0000-0000-0000-000000000002";
const film = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const episode = {
  kind: "episode" as const,
  seriesId: 8,
  episodeId: 91,
  seasonNumber: 0,
  episodeNumber: 1,
};
const activation = randomUUID(),
  epoch = randomUUID();
const input = {
  sourceId: source,
  activationId: activation,
  writeEpoch: epoch,
  mode: "missing",
  nextRunMs: now + day,
  intervalMs: day,
  perRun: 10,
  perDay: 50,
  cooldownMs: day,
  targets: [{ target: film, profileRevision: "a".repeat(64), priority: 0 }],
};
test("strict draft shape cannot request activation, change limits or substitute identities", () => {
  expect(parseScheduledSearchDraft(input)?.targets[0]?.key).toBe(
    scheduledDraftTargetKey(film),
  );
  for (const patch of [
    { sourceId: "bad" },
    { activationId: "wrong" },
    { writeEpoch: "bad" },
    { mode: "other" },
    { status: "scheduled" },
    { nextRunMs: 0 },
    { intervalMs: day - 1 },
    { perRun: 0 },
    { perDay: 9 },
    { perDay: 51 },
    { cooldownMs: day - 1 },
    { targets: null },
    { targets: [] },
    { targets: Array.from({ length: 26 }, () => input.targets[0]) },
    { targets: [{ ...input.targets[0], priority: 101 }] },
    { targets: [{ ...input.targets[0], profileRevision: "bad" }] },
    { targets: [{ ...input.targets[0], target: { ...film, movieId: 0 } }] },
    { targets: [{ ...input.targets[0], target: { ...film, tmdbId: 0 } }] },
    {
      targets: [
        { ...input.targets[0], target: { ...film, source: "substitute" } },
      ],
    },
    { targets: [{ ...input.targets[0], target: { ...episode, seriesId: 0 } }] },
    {
      targets: [{ ...input.targets[0], target: { ...episode, episodeId: 0 } }],
    },
    {
      targets: [
        { ...input.targets[0], target: { ...episode, seasonNumber: -1 } },
      ],
    },
    {
      targets: [
        { ...input.targets[0], target: { ...episode, episodeNumber: 0 } },
      ],
    },
    {
      targets: [
        { ...input.targets[0] },
        { ...input.targets[0], target: { ...film, tmdbId: 402 } },
      ],
    },
  ])
    expect(parseScheduledSearchDraft({ ...input, ...patch })).toBeNull();
  expect(parseScheduledSearchDraft(null)).toBeNull();
  expect(parseScheduledSearchDraft([])).toBeNull();
  expect(
    parseScheduledSearchDraft({
      ...input,
      targets: [{ ...input.targets[0], target: episode }],
    }),
  ).toBeTruthy();
});
test("SQLite disabled draft lifecycle: exact binding, persistence, stale cancellation and fail-closed data", () => {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-scheduled-vt-"));
  const file = join(dir, "test.db");
  const db = new DatabaseSync(file, { allowExtension: false });
  const time = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
    const root = new URL("../prisma/migrations/", import.meta.url);
    for (const entry of readdirSync(root, { withFileTypes: true })
      .filter((x) => x.isDirectory())
      .sort((a, b) => a.name.localeCompare(b.name))) {
      db.exec(
        readFileSync(new URL(entry.name + "/migration.sql", root), "utf8"),
      );
    }
    const session = randomBytes(32),
      otherSession = randomBytes(32);
    for (const [actor, role, digest] of [
      ["admin", "administrator", session],
      ["reader", "user", otherSession],
    ] as const) {
      db.prepare(
        "INSERT INTO user_accounts VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, actor + "@fixture.invalid", role);
      const factorId = randomUUID();
      const sealed = createSecretEnvelope(
        "fixture",
        new Map([["fixture", Buffer.alloc(32, 32)]]),
      ).seal(Buffer.alloc(20, 12), {
        purpose: "totp",
        ownerId: actor,
        recordId: factorId,
      });
      db.prepare("INSERT INTO totp_factors VALUES (?,?,?,1,2,0)").run(
        factorId,
        actor,
        sealed,
      );
      seedFictionalPasswordCredential(db, actor, now - 2000);
      const fixtureSessionId = randomUUID();
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        fixtureSessionId,
        actor,
        digest,
        now - 1000,
        now - 500,
        now + 60000,
      );
      recordFictionalMfaSession(db, actor, fixtureSessionId);
    }
    for (const [id, kind] of [
      [source, "radarr"],
      [episodeSource, "sonarr"],
    ]) {
      db.prepare("INSERT INTO arr_instances VALUES (?,?,?,1)").run(
        id!,
        kind!,
        "Fixture",
      );
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)",
      ).run(
        id!,
        "https://fixture.invalid/",
        "fixture",
        "192.168.10.2",
        "7.0.3.10918",
        now,
        activation,
      );
      db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'write')").run(
        "admin",
        id!,
      );
      db.prepare(
        "INSERT INTO arr_targeted_search_grants VALUES (?,?,?,?,?)",
      ).run("admin", id!, activation, epoch, now);
    }
    expect(binding(file, "admin", source, session)).toMatchObject({
      sourceId: source,
      kind: "radarr",
      activationId: activation,
      writeEpoch: epoch,
      revision: expect.stringMatching(/^[0-9a-f]{64}$/u),
    });
    expect(binding(file, "reader", source, otherSession)).toBeNull();
    expect(binding(file, "admin", "bad", session)).toBeNull();
    expect(binding(file, "admin", source, randomBytes(32))).toBeNull();
    expect(create(file, "reader", input, otherSession)).toBeNull();
    expect(create(file, "admin", input, randomBytes(32))).toBeNull();
    expect(create(file, "admin", input, new Uint8Array(4))).toBeNull();
    expect(create(file, "admin", null, session)).toBeNull();
    expect(
      create(file, "admin", { ...input, nextRunMs: now }, session),
    ).toBeNull();
    expect(
      create(file, "admin", { ...input, activationId: randomUUID() }, session),
    ).toBeNull();
    expect(
      create(file, "admin", { ...input, writeEpoch: randomUUID() }, session),
    ).toBeNull();
    expect(
      create(
        file,
        "admin",
        { ...input, targets: [{ ...input.targets[0], target: episode }] },
        session,
      ),
    ).toBeNull();
    const webBinding = binding(file, "admin", source, session)!;
    const scopedProof = (_db: DatabaseSync, actor: string, id: string) =>
      actor === "admin" && id === source
        ? {
            ...webBinding,
            kind: "radarr" as const,
            epoch: "1".repeat(32),
            stamp: "2".repeat(64),
          }
        : null;
    const upgrade = { ...input, mode: "upgrade", perRun: 1, perDay: 1 };
    expect(bindUpgrade(file, "admin", source, scopedProof)).toEqual(webBinding);
    expect(bindUpgrade(file, "reader", source, scopedProof)).toBeNull();
    expect(createUpgrade(file, "admin", input, scopedProof)).toBeNull();
    expect(
      createUpgrade(
        file,
        "admin",
        { ...upgrade, perRun: 2, perDay: 2 },
        scopedProof,
      ),
    ).toBeNull();
    expect(
      createUpgrade(
        file,
        "admin",
        {
          ...upgrade,
          targets: [
            upgrade.targets[0],
            {
              ...upgrade.targets[0],
              target: { ...film, movieId: 9, tmdbId: 402 },
            },
          ],
        },
        scopedProof,
      ),
    ).toBeNull();
    const unstable = vi
      .fn(scopedProof)
      .mockImplementationOnce(scopedProof)
      .mockReturnValueOnce(null);
    expect(() => createUpgrade(file, "admin", upgrade, unstable)).toThrow(
      "ARR_UPGRADE_DRAFT_AUTHORITY_CHANGED",
    );
    expect(listUpgrade(file, "admin", source, scopedProof)).toEqual([]);
    const staged = createUpgrade(file, "admin", upgrade, scopedProof)!;
    expect(staged).toMatchObject({
      status: "draft",
      execution: "not-attempted",
      mode: "upgrade",
    });
    expect(readUpgrade(file, "admin", source, staged.id, scopedProof)).toEqual(
      staged,
    );
    expect(
      readUpgrade(file, "reader", source, staged.id, scopedProof),
    ).toBeNull();
    expect(listUpgrade(file, "admin", source, scopedProof)).toEqual([
      { id: staged.id, createdAtMs: now, visibility: "current" },
    ]);
    expect(cancel(file, "admin", staged.id, session)).toBe(true);
    expect(listUpgrade(file, "admin", source, scopedProof)).toEqual([]);
    const d = create(file, "admin", input, session)!;
    expect(d.status).toBe("draft");
    expect(read(file, "admin", d.id, session)).toEqual(d);
    expect(read(file, "admin", "not-a-uuid", session)).toBeNull();
    expect(read(file, "admin", d.id, randomBytes(32))).toBeNull();
    expect(read(file, "reader", d.id, otherSession)).toBeNull();
    expect(read(file, "admin", randomUUID(), session)).toBeNull();
    expect(list(file, "admin", source, session)).toEqual([
      { id: d.id, createdAtMs: now, visibility: "current" },
    ]);
    expect(list(file, "reader", source, otherSession)).toBeNull();
    expect(list(file, "admin", "bad", session)).toBeNull();
    const ep = create(
      file,
      "admin",
      {
        ...input,
        sourceId: episodeSource,
        mode: "upgrade",
        targets: [{ ...input.targets[0], target: episode }],
      },
      session,
    )!;
    expect(read(file, "admin", ep.id, session)).toEqual(ep);
    db.prepare(
      "UPDATE arr_scheduled_search_draft_targets SET target_key=? WHERE draft_id=?",
    ).run("b".repeat(64), d.id);
    expect(read(file, "admin", d.id, session)).toBeNull();
    db.prepare(
      "UPDATE arr_scheduled_search_draft_targets SET target_key=? WHERE draft_id=?",
    ).run(scheduledDraftTargetKey(film), d.id);
    db.prepare(
      "DELETE FROM arr_targeted_search_grants WHERE instance_id=?",
    ).run(source);
    expect(binding(file, "admin", source, session)).toBeNull();
    expect(read(file, "admin", d.id, session)).toBeNull();
    expect(list(file, "admin", source, session)).toEqual([
      { id: d.id, createdAtMs: now, visibility: "stale" },
    ]);
    expect(cancel(file, "reader", d.id, otherSession)).toBe(false);
    expect(cancel(file, "admin", d.id, randomBytes(32))).toBe(false);
    expect(cancel(file, "admin", "bad", session)).toBe(false);
    expect(cancel(file, "admin", d.id, session)).toBe(true);
    expect(cancel(file, "admin", d.id, session)).toBe(false);
    expect(list(file, "admin", source, session)).toEqual([]);
    // Explicitly check capacity across drafts; no implicit dispatch.
    for (let i = 1; i < 20; i++)
      expect(
        create(
          file,
          "admin",
          {
            ...input,
            sourceId: episodeSource,
            targets: [{ ...input.targets[0], target: episode }],
          },
          session,
        ),
      ).not.toBeNull();
    expect(
      create(
        file,
        "admin",
        {
          ...input,
          sourceId: episodeSource,
          targets: [{ ...input.targets[0], target: episode }],
        },
        session,
      ),
    ).toBeNull();
    expect(list(file, "admin", episodeSource, session)).toHaveLength(20);
    expect(() =>
      db
        .prepare(
          "UPDATE arr_scheduled_search_drafts SET status='scheduled' WHERE id=?",
        )
        .run(ep.id),
    ).toThrow();
    expect(
      db.prepare("SELECT count(*) AS n FROM arr_command_intents").get()?.n,
    ).toBe(0);
  } finally {
    time.mockRestore();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
