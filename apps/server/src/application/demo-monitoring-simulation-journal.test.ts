import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DemoSeriesSnapshot } from "@arrpilot/core";
import { expect, test } from "vitest";
import { createSqliteDemoMonitoringSimulationStore } from "../infrastructure/demo-monitoring-simulation-sqlite.js";
import { createDemoMonitoringSimulationJournal } from "./demo-monitoring-simulation-journal.js";

const film = {
  id: 21,
  title: "Test",
  year: 2020,
  monitored: false,
  hasFile: false,
};
const snapshot: DemoSeriesSnapshot = {
  library: {
    sources: [
      {
        id: "radarr-main",
        kind: "radarr",
        status: "available",
        library: { movies: [film] },
      },
    ],
  },
  copies: [{ source: "radarr-main", kind: "radarr", media: film }],
};
const request = {
  items: [
    {
      source: "radarr-main",
      kind: "movie",
      movieId: 21,
      title: "Test",
      year: 2020,
      expectedMonitored: false,
    },
  ],
  targetMonitored: true,
  confirmed: true,
} as const;

test("persists only confirmed fixture simulations, isolates owners and rechecks undo", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-monitoring-journal-"));
  const file = join(dir, "journal.sqlite");
  let db = new DatabaseSync(file);
  let current = structuredClone(snapshot);
  let date = "2026-12-13T19:00:00.000Z";
  const open = () =>
    createDemoMonitoringSimulationJournal({
      store: createSqliteDemoMonitoringSimulationStore(db),
      observationFor: (owner) =>
        Promise.resolve(owner === "inactive" ? null : current),
      now: () => date,
    });
  try {
    let journal = open();
    expect(
      await journal.record("active", "web", {
        ...request,
        items: [
          ...request.items,
          { ...request.items[0], source: "radarr-denied" },
        ],
      }),
    ).toEqual({ state: "stale" });
    expect((await journal.read("active"))?.events).toEqual([]);
    expect(await journal.record("inactive", "web", request)).toBeNull();
    expect(
      await journal.record("active", "web", {
        ...request,
        targetMonitored: false,
      }),
    ).toEqual({ state: "no-changes" });

    const receipt = await journal.record("active", "web", request);
    expect(receipt?.state).toBe("recorded");
    if (receipt?.state !== "recorded")
      throw new Error("Missing simulation receipt");
    const id = receipt.eventIds[0]!;
    db.close();
    db = new DatabaseSync(file);
    journal = open();
    expect((await journal.read("active"))?.events).toMatchObject([
      { id, channel: "web", actor: "operator", before: false, after: true },
    ]);
    expect((await journal.read("other"))?.events).toEqual([]);
    expect(await journal.undo("other", id)).toEqual({ state: "unavailable" });
    expect(await journal.undo("active", id)).toEqual({
      state: "preview",
      simulatedFrom: true,
      simulatedTo: false,
      observedMonitored: false,
    });
    expect(current).toEqual(snapshot);
    const changed = { ...film, monitored: true };
    current = {
      library: {
        sources: [
          {
            id: "radarr-main",
            kind: "radarr",
            status: "available",
            library: { movies: [changed] },
          },
        ],
      },
      copies: [{ source: "radarr-main", kind: "radarr", media: changed }],
    };
    expect(await journal.undo("active", id)).toEqual({ state: "conflict" });
    current = { library: { sources: [] }, copies: [] };
    expect((await journal.read("active"))?.events).toEqual([]);
    expect(await journal.undo("active", id)).toEqual({ state: "unavailable" });
    current = structuredClone(snapshot);

    const latest = await journal.record("active", "mcp", request);
    if (latest?.state !== "recorded") throw new Error("Missing recent receipt");
    expect(await journal.undo("active", id)).toEqual({ state: "conflict" });
    const newId = latest.eventIds[0]!;
    expect((await journal.undo("active", newId))?.state).toBe("preview");
    date = "2027-01-12T19:00:00.000Z";
    expect(await journal.undo("active", newId)).toEqual({ state: "expired" });
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("rolls back a batch if a row fails, keeps bounded per-account data and hides malformed journal", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const store = createSqliteDemoMonitoringSimulationStore(db);
    const journal = createDemoMonitoringSimulationJournal({
      store,
      observationFor: () => Promise.resolve(snapshot),
      now: () => "2026-12-13T19:00:00.000Z",
    });
    for (let i = 0; i < 30; i++)
      expect((await journal.record("one", "mcp", request))?.state).toBe(
        "recorded",
      );
    expect((await journal.record("two", "web", request))?.state).toBe(
      "recorded",
    );
    const entries = store.read("one");
    if (!entries?.[0]) throw new Error("Missing journal");
    expect(entries).toHaveLength(24);
    expect(
      store.append("two", [{ ...entries[0], id: "mh-temporary" }, entries[0]]),
    ).toBe(false);
    expect(store.read("two")).toHaveLength(1);
    db.prepare(
      "UPDATE demo_monitoring_simulations SET payload = ? WHERE owner = ?",
    ).run("{}", "one");
    expect(await journal.read("one")).toBeNull();
    expect(await journal.record("one", "web", request)).toBeNull();
    expect(store.read("two")).toHaveLength(1);
  } finally {
    db.close();
  }
});

test("recovers an exact confirmation from SQLite after reopen without duplicating history", async () => {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-monitoring-receipt-"));
  const file = join(dir, "journal.sqlite");
  let db = new DatabaseSync(file);
  const retry = {
    nonce: "0123456789abcdef0123456789abcdef",
    issuedAt: "2026-12-13T19:00:00.000Z",
  };
  let date = retry.issuedAt;
  let visible = true;
  const open = () =>
    createDemoMonitoringSimulationJournal({
      store: createSqliteDemoMonitoringSimulationStore(db),
      observationFor: async () =>
        visible ? snapshot : { library: { sources: [] }, copies: [] },
      now: () => date,
    });
  const confirmation = { ...request, retry };
  try {
    let journal = open();
    const [first, repeated] = await Promise.all([
      journal.record("active", "web", confirmation),
      journal.record("active", "web", confirmation),
    ]);
    expect(first?.state).toBe("recorded");
    expect(repeated).toEqual(first);
    db.close();
    db = new DatabaseSync(file);
    journal = open();
    date = "2026-12-13T19:05:00.000Z";
    expect(await journal.record("active", "web", confirmation)).toEqual(first);
    expect((await journal.read("active"))?.events).toHaveLength(1);
    expect(
      await journal.record("active", "web", {
        ...confirmation,
        targetMonitored: false,
      }),
    ).toEqual({ state: "stale" });
    visible = false;
    expect(await journal.record("active", "web", confirmation)).toEqual({
      state: "stale",
    });
    visible = true;
    const differentOwner = await journal.record("other", "web", confirmation);
    expect(differentOwner?.state).toBe("recorded");
    expect(differentOwner).not.toEqual(first);
    expect(await journal.record("active", "mcp", confirmation)).not.toEqual(
      first,
    );
    date = "2026-12-13T19:10:00.000Z";
    expect(await journal.record("active", "web", confirmation)).toEqual({
      state: "stale",
    });
    expect((await journal.read("active"))?.events).toHaveLength(2);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("does not evict live confirmations or recreate an entry pruned from the visible journal", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    let date = "2026-12-13T19:00:00.000Z";
    const journal = createDemoMonitoringSimulationJournal({
      store: createSqliteDemoMonitoringSimulationStore(db),
      observationFor: async () => snapshot,
      now: () => date,
    });
    const withRetry = (nonce: number) => ({
      ...request,
      retry: { nonce: nonce.toString(16).padStart(32, "0"), issuedAt: date },
    });
    const old = withRetry(0);
    const first = await journal.record("active", "web", old);
    expect(first?.state).toBe("recorded");
    for (let index = 1; index < 24; index++)
      expect(
        (await journal.record("active", "web", withRetry(index)))?.state,
      ).toBe("recorded");
    expect(await journal.record("active", "web", withRetry(24))).toBeNull();
    expect(await journal.record("active", "web", old)).toEqual(first);
    // A legacy repeat without retry metadata can push the entry out of the visible history.
    expect((await journal.record("active", "web", request))?.state).toBe(
      "recorded",
    );
    expect(await journal.record("active", "web", old)).toEqual({
      state: "stale",
    });
    expect((await journal.read("active"))?.events).toHaveLength(24);
    date = "2026-12-13T19:10:00.000Z";
    expect((await journal.record("active", "web", withRetry(25)))?.state).toBe(
      "recorded",
    );
    expect(await journal.record("active", "web", old)).toEqual({
      state: "stale",
    });
  } finally {
    db.close();
  }
});

test("rolls back simulated history if the receipt cannot be written", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    const issuedAt = "2026-12-13T19:00:00.000Z";
    const journal = createDemoMonitoringSimulationJournal({
      store: createSqliteDemoMonitoringSimulationStore(db),
      observationFor: async () => snapshot,
      now: () => issuedAt,
    });
    const input = {
      ...request,
      retry: { nonce: "0123456789abcdef0123456789abcdef", issuedAt },
    };
    db.exec(`
      CREATE TRIGGER reject_fixture_receipt BEFORE INSERT ON demo_monitoring_simulation_receipts
      BEGIN SELECT RAISE(ABORT, 'fixture-receipt-write-failed'); END;
    `);
    expect(await journal.record("active", "web", input)).toBeNull();
    expect((await journal.read("active"))?.events).toEqual([]);
    db.exec("DROP TRIGGER reject_fixture_receipt");
    expect((await journal.record("active", "web", input))?.state).toBe(
      "recorded",
    );
    expect((await journal.read("active"))?.events).toHaveLength(1);
  } finally {
    db.close();
  }
});

test("previews only selected undo rows from one fresh scoped read without exposing unavailable entries", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    let date = "2026-11-30T12:00:00.000Z";
    let reads = 0;
    let revoked = false;
    const movies = [film, { ...film, id: 22 }, { ...film, id: 23 }];
    let live = movies;
    const store = createSqliteDemoMonitoringSimulationStore(db);
    const journal = createDemoMonitoringSimulationJournal({
      store,
      observationFor: async () => {
        reads++;
        return {
          library: {
            sources: revoked
              ? []
              : [
                  {
                    id: "radarr-main",
                    kind: "radarr",
                    status: "available",
                    library: { movies: live },
                  },
                ],
          },
          copies: revoked
            ? []
            : live.map((media) => ({
                source: "radarr-main",
                kind: "radarr",
                media,
              })),
        };
      },
      now: () => date,
    });
    async function append(movieId: number, owner = "active") {
      const row = await journal.record(owner, "web", {
        ...request,
        items: [{ ...request.items[0], movieId }],
      });
      if (row?.state !== "recorded" || !row.eventIds[0])
        throw Error("Missing test event");
      return row.eventIds[0];
    }
    const expired = await append(23);
    date = "2026-12-30T12:00:00.000Z";
    const superseded = await append(21);
    const changed = await append(22);
    const ready = await append(21);
    const otherOwner = await append(21, "other");
    live = [movies[0]!, { ...movies[1]!, monitored: true }, movies[2]!];
    const before = store.read("active");
    const selection = [
      ready,
      changed,
      superseded,
      otherOwner,
      expired,
      "mh-missing",
    ];
    reads = 0;
    expect(await journal.undoBatch("active", selection)).toEqual({
      rows: [
        {
          state: "preview",
          simulatedFrom: true,
          simulatedTo: false,
          observedMonitored: false,
        },
        { state: "observed-change" },
        { state: "superseded" },
        { state: "unavailable" },
        { state: "expired" },
        { state: "unavailable" },
      ],
    });
    expect(reads).toBe(1);
    expect(await journal.undoBatch("active", [ready, ready])).toBeNull();
    expect(await journal.undoBatch("active", [ready + "\n"])).toBeNull();
    expect(
      await journal.undoBatch(
        "active",
        Array.from({ length: 9 }, (_, i) => "mh-test-" + i),
      ),
    ).toBeNull();
    expect(reads).toBe(1);
    expect(await journal.undo("active", changed)).toEqual({
      state: "conflict",
    });
    expect(await journal.undo("active", superseded)).toEqual({
      state: "conflict",
    });
    revoked = true;
    expect(await journal.undoBatch("active", selection)).toEqual({
      rows: selection.map(() => ({ state: "unavailable" })),
    });
    expect(store.read("active")).toEqual(before);
  } finally {
    db.close();
  }
});
