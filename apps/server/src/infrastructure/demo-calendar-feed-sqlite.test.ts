import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { DemoCalendar } from "@arrpilot/core";
import { expect, test } from "vitest";
import { createDemoPrivateCalendarFeeds } from "../application/demo-private-calendar-feed.js";
import { createSqliteDemoCalendarFeedStore } from "./demo-calendar-feed-sqlite.js";

const start = Date.parse("2026-12-10T12:00:00Z");
const day = 86_400_000;
const options = { horizonDays: 30, lifetimeDays: 1 };
const east = {
  id: "sonarr-east",
  kind: "sonarr",
  status: "available",
} as const;
const west = {
  id: "radarr-west",
  kind: "radarr",
  status: "available",
} as const;
const empty: DemoCalendar = { asOf: "2026-12-10", sources: [east], events: [] };

function isolatedFixture() {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-calendar-test-"));
  const file = join(directory, "fixture.sqlite");
  const open = new Set<DatabaseSync>();
  return {
    connect() {
      const connection = new DatabaseSync(file);
      open.add(connection);
      return connection;
    },
    close(connection: DatabaseSync) {
      connection.close();
      open.delete(connection);
    },
    dispose() {
      for (const connection of open) connection.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

test("isolated SQLite reopens with the same digest, scope and expiration without restoring revoked generations", async () => {
  const fixture = isolatedFixture();
  let time = start;
  let observed = empty;
  const connectFeedService = (database: DatabaseSync) =>
    createDemoPrivateCalendarFeeds({
      store: createSqliteDemoCalendarFeedStore(database),
      clock: () => time,
      readCalendar: (id) => (id === "test-owner" ? observed : null),
    });
  try {
    let db = fixture.connect();
    let service = connectFeedService(db);
    const original = (await service.issue("test-owner", options))!;
    const toRevoke = (await service.issue("test-owner", {
      ...options,
      lifetimeDays: 4,
    }))!;
    fixture.close(db);

    db = fixture.connect();
    service = connectFeedService(db);
    const raw = db
      .prepare("SELECT * FROM demo_calendar_feeds WHERE id = ?")
      .get(original.id);
    expect(raw?.digest).toBe(
      createHash("sha256").update(original.secret, "ascii").digest("hex"),
    );
    const stored = JSON.stringify(
      db.prepare("SELECT * FROM demo_calendar_feeds").all(),
    );
    expect(
      stored.includes(original.secret) || stored.includes(toRevoke.secret),
    ).toBe(false);
    expect(await service.list("some-other-account")).toEqual([]);
    expect(await service.render(original.secret)).toContain("BEGIN:VCALENDAR");

    observed = {
      ...empty,
      sources: [east, west],
      events: [
        {
          id: "radarr-west:9",
          kind: "digital",
          date: "2026-12-11",
          season: null,
          episode: null,
          copies: [
            {
              source: "radarr-west",
              mediaId: 9,
              title: "Not originally granted",
              monitored: true,
              hasFile: false,
              announcedOn: null,
              broadcastAt: null,
            },
          ],
        },
      ],
    };
    expect(await service.render(original.secret)).not.toContain(
      "Not originally granted",
    );
    expect(await service.rotate("some-other-account", original.id)).toBeNull();
    const rotated = (await service.rotate("test-owner", original.id))!;
    expect(rotated.id).toBe(original.id);
    expect(rotated.expiresAt).toBe(original.expiresAt);
    expect(service.revoke("test-owner", toRevoke.id)).toBe(true);
    fixture.close(db);

    db = fixture.connect();
    service = connectFeedService(db);
    expect(await service.render(original.secret)).toBeNull();
    expect(await service.render(toRevoke.secret)).toBeNull();
    expect(await service.render(rotated.secret)).toContain("BEGIN:VCALENDAR");
    expect(await service.render(rotated.secret)).not.toContain(
      "Not originally granted",
    );
    observed = { ...observed, sources: [west] };
    expect(await service.render(rotated.secret)).toBeNull();
    observed = empty;
    time = start + day;
    expect(await service.render(rotated.secret)).toBeNull();
    fixture.close(db);

    time = start;
    db = fixture.connect();
    service = connectFeedService(db);
    expect(await service.render(rotated.secret)).toBeNull();
    const fresh = await service.issue("test-owner", options);
    expect(fresh?.expiresAt).toBe(start + 2 * day);
  } finally {
    fixture.dispose();
  }
});

test("independent SQLite connections cannot overwrite a newer rotation or authorize a pending old read", async () => {
  const fixture = isolatedFixture();
  const waiting: Array<(calendar: DemoCalendar) => void> = [];
  let block = false;
  try {
    const a = createDemoPrivateCalendarFeeds({
      store: createSqliteDemoCalendarFeedStore(fixture.connect()),
      clock: () => start,
      readCalendar: () =>
        block ? new Promise((resolve) => waiting.push(resolve)) : empty,
    });
    const b = createDemoPrivateCalendarFeeds({
      store: createSqliteDemoCalendarFeedStore(fixture.connect()),
      clock: () => start,
      readCalendar: () => empty,
    });
    const initial = (await a.issue("test-owner", options))!;
    block = true;
    const staleRead = a.render(initial.secret);
    const staleWrite = a.rotate("test-owner", initial.id);
    expect(waiting).toHaveLength(2);
    const winner = (await b.rotate("test-owner", initial.id))!;
    waiting.forEach((resolve) => resolve(empty));
    expect(await staleRead).toBeNull();
    expect(await staleWrite).toBeNull();
    expect(await b.render(initial.secret)).toBeNull();
    expect(await b.render(winner.secret)).toContain("BEGIN:VCALENDAR");
    expect(b.revoke("test-owner", initial.id)).toBe(true);
    block = false;
    expect(await a.render(winner.secret)).toBeNull();
  } finally {
    fixture.dispose();
  }
});
