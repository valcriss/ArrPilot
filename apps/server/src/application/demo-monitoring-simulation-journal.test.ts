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
