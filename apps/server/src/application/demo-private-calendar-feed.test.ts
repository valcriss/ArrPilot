import { expect, test } from "vitest";
import type { DemoCalendar } from "@arrpilot/core";
import { createDemoPrivateCalendarFeeds } from "./demo-private-calendar-feed.js";

const start = Date.parse("2026-12-09T14:00:00Z");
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
const fresh = {
  id: "radarr-later",
  kind: "radarr",
  status: "available",
} as const;
function row({
  source,
  id,
  date,
  title,
  monitored = true,
}: {
  source: string;
  id: number;
  date: string;
  title: string;
  monitored?: boolean;
}): DemoCalendar["events"][number] {
  const show = source === east.id;
  return {
    id: source + ":" + id,
    kind: show ? "broadcast" : "digital",
    date,
    season: show ? 1 : null,
    episode: show ? 2 : null,
    copies: [
      {
        source,
        mediaId: id,
        title,
        monitored,
        hasFile: false,
        announcedOn: null,
        broadcastAt: null,
      },
    ],
  };
}
const eastVisible = row({
  source: east.id,
  id: 21,
  date: "2026-12-09",
  title: "L’Archive",
});
const eastUnmonitored = row({
  source: east.id,
  id: 22,
  date: "2027-01-07",
  title: "Non suivi",
  monitored: false,
});
const boundary = row({
  source: east.id,
  id: 23,
  date: "2027-01-07",
  title: "Borne incluse",
});
const beyond = row({
  source: east.id,
  id: 24,
  date: "2027-01-08",
  title: "Hors horizon",
});
const westVisible = row({
  source: west.id,
  id: 71,
  date: "2026-12-12",
  title: "Film Ouest",
});
const later = row({
  source: fresh.id,
  id: 72,
  date: "2026-12-12",
  title: "Film sous nouveau droit",
});
const base: DemoCalendar = {
  asOf: "2026-12-09",
  sources: [east, west],
  events: [eastVisible, eastUnmonitored, boundary, beyond, westVisible],
};
function scoped(
  sources: DemoCalendar["sources"],
  events = base.events,
): DemoCalendar {
  return {
    ...base,
    sources,
    events: events.filter((event) =>
      event.copies.every((copy) =>
        sources.some(
          (source) =>
            source.id === copy.source && source.status !== "unavailable",
        ),
      ),
    ),
  };
}

test("issues an opaque fixture capability once and renders only the owner's current scope and fixed selection", async () => {
  let snapshot: DemoCalendar | null = base;
  const feeds = createDemoPrivateCalendarFeeds({
    clock: () => start,
    readCalendar: (owner) => (owner === "owner" ? snapshot : null),
  });
  const result = await feeds.issue("owner", options);
  expect(result).not.toBeNull();
  const { secret, id } = result!;
  expect(secret).toMatch(/^[a-zA-Z0-9_-]{43}$/u);
  expect(secret).not.toBe(id);
  expect(await feeds.issue("other", options)).toBeNull();
  expect(await feeds.list("other")).toEqual([]);
  expect(await feeds.list("owner")).toEqual([
    { id, selection: options, expiresAt: start + day },
  ]);
  expect(JSON.stringify(await feeds.list("owner"))).not.toContain(secret);
  const initial = await feeds.render(secret);
  expect(initial).toContain("BEGIN:VCALENDAR\r\n");
  expect(initial).toContain("DTSTART;VALUE=DATE:20261209");
  expect(initial).toContain("Borne incluse");
  expect(initial).toContain("Film Ouest");
  expect(initial).not.toMatch(/Non suivi|Hors horizon|ATTENDEE|https?:/u);
  expect(initial).not.toContain(secret);

  snapshot = scoped([east, fresh], [...base.events, later]);
  const narrowed = await feeds.render(secret);
  expect(narrowed).toContain("L’Archive");
  expect(narrowed).not.toMatch(/Film Ouest|Film sous nouveau droit/u);
  snapshot = scoped([fresh], [later]);
  expect(await feeds.render(secret)).toBeNull();
  expect(await feeds.list("owner")).toEqual([]);
  snapshot = null;
  expect(await feeds.render(secret)).toBeNull();
});

test("rejects unavailable catalogs but serves a genuinely empty authorized calendar", async () => {
  let snapshot = base;
  const feeds = createDemoPrivateCalendarFeeds({
    clock: () => start,
    readCalendar: () => snapshot,
  });
  const issued = (await feeds.issue("owner", {
    ...options,
    source: east.id,
    kind: "broadcast",
    includeUnmonitored: true,
  }))!;
  const rendered = await feeds.render(issued.secret);
  expect(rendered).toContain("Non suivi");
  expect(rendered).not.toContain("Film Ouest");
  snapshot = scoped([{ ...east, status: "unavailable" }, west]);
  expect(await feeds.render(issued.secret)).toBeNull();
  snapshot = scoped([{ ...east, status: "partial" }, west]);
  expect(await feeds.render(issued.secret)).toBeNull();
  snapshot = scoped([east, west], [westVisible]);
  const empty = await feeds.render(issued.secret);
  expect(empty).toContain("BEGIN:VCALENDAR");
  expect(empty).not.toContain("BEGIN:VEVENT");

  for (const invalid of [
    { ...options, horizonDays: 31 },
    { ...options, lifetimeDays: 0 },
    { ...options, source: "hidden" },
    { ...options, source: east.id, kind: "digital" },
    { ...options, externalUrl: "https://example.invalid" },
  ])
    expect(await feeds.issue("owner", invalid)).toBeNull();
});

test("only the owner can revoke; revocation and expiry during a read fail closed", async () => {
  let time = start;
  let delay: Promise<DemoCalendar> | undefined;
  let resume!: (value: DemoCalendar) => void;
  const feeds = createDemoPrivateCalendarFeeds({
    clock: () => time,
    readCalendar: () => delay ?? base,
  });
  const first = (await feeds.issue("owner", options))!;
  const second = (await feeds.issue("owner", options))!;
  expect(first.secret).not.toBe(second.secret);
  delay = new Promise((resolve) => {
    resume = resolve;
  });
  const rendering = feeds.render(first.secret);
  expect(feeds.revoke("other", first.id)).toBe(false);
  expect(feeds.revoke("owner", first.id)).toBe(true);
  resume(base);
  expect(await rendering).toBeNull();
  expect(await feeds.render(first.secret)).toBeNull();
  delay = new Promise((resolve) => {
    resume = resolve;
  });
  const expiring = feeds.render(second.secret);
  time += day;
  resume(base);
  expect(await expiring).toBeNull();
  time = start;
  expect(await feeds.render(second.secret)).toBeNull();
  expect(await feeds.list("owner")).toEqual([]);
  expect(await feeds.render("missing")).toBeNull();
});

test("bounds fixture memory across concurrent issuance and reclaims expired slots", async () => {
  let time = start;
  const feeds = createDemoPrivateCalendarFeeds({
    clock: () => time,
    readCalendar: () => base,
  });
  const issued = await Promise.all(
    Array.from({ length: 60 }, (_, index) =>
      feeds.issue("owner-" + Math.floor(index / 6), options),
    ),
  );
  expect(issued.filter(Boolean)).toHaveLength(40);
  expect(await feeds.list("owner-0")).toHaveLength(5);
  time += day;
  expect(await feeds.list("owner-0")).toEqual([]);
  expect(await feeds.issue("owner-0", options)).not.toBeNull();
});

test("rotation keeps the original scope and deadline and invalidates concurrent old reads and replacements", async () => {
  const waiters: Array<(value: DemoCalendar) => void> = [];
  let block = false;
  let snapshot = base;
  let time = start;
  const feeds = createDemoPrivateCalendarFeeds({
    clock: () => time,
    readCalendar: () =>
      block ? new Promise((resolve) => waiters.push(resolve)) : snapshot,
  });
  const first = (await feeds.issue("owner", options))!;
  expect(await feeds.rotate("other", first.id)).toBeNull();

  time += 800;
  snapshot = scoped([east, fresh], [...base.events, later]);
  block = true;
  const pendingRead = feeds.render(first.secret);
  const rotate = feeds.rotate("owner", first.id);
  const concurrent = feeds.rotate("owner", first.id);
  expect(waiters).toHaveLength(3);
  waiters[1]!(snapshot);
  const replacement = (await rotate)!;
  waiters[2]!(snapshot);
  waiters[0]!(snapshot);
  expect(await concurrent).toBeNull();
  expect(await pendingRead).toBeNull();
  block = false;

  expect(replacement.secret === first.secret).toBe(false);
  expect(replacement.id).toBe(first.id);
  expect(replacement.selection).toEqual(first.selection);
  expect(replacement.expiresAt).toBe(first.expiresAt);
  expect(await feeds.render(first.secret)).toBeNull();
  const accessible = await feeds.render(replacement.secret);
  expect(accessible).toContain("L’Archive");
  expect(accessible).not.toMatch(/Film Ouest|Film sous nouveau droit/u);
  const listed = await feeds.list("owner");
  expect(listed).toEqual([
    { id: first.id, selection: options, expiresAt: start + day },
  ]);
  expect(JSON.stringify(listed).includes(replacement.secret)).toBe(false);
  time = start + day;
  expect(await feeds.render(replacement.secret)).toBeNull();
  expect(await feeds.rotate("owner", first.id)).toBeNull();
});

test("rotation refuses if current access is lost or revocation or expiry wins while checking it", async () => {
  let snapshot: DemoCalendar | null = base;
  let delayed: Promise<DemoCalendar> | undefined;
  let resume!: (value: DemoCalendar) => void;
  let time = start;
  const feeds = createDemoPrivateCalendarFeeds({
    clock: () => time,
    readCalendar: () => delayed ?? snapshot,
  });
  const revoked = (await feeds.issue("owner", options))!;
  const expiring = (await feeds.issue("owner", options))!;
  snapshot = scoped([fresh], [later]);
  expect(await feeds.rotate("owner", revoked.id)).toBeNull();
  snapshot = scoped([{ ...east, status: "unavailable" }, west]);
  expect(await feeds.rotate("owner", revoked.id)).toBeNull();
  snapshot = null;
  expect(await feeds.rotate("owner", revoked.id)).toBeNull();
  snapshot = base;
  expect(await feeds.render(revoked.secret)).toContain("BEGIN:VCALENDAR");

  delayed = new Promise((resolve) => {
    resume = resolve;
  });
  const lost = feeds.rotate("owner", revoked.id);
  const expired = feeds.rotate("owner", expiring.id);
  expect(feeds.revoke("owner", revoked.id)).toBe(true);
  time += day;
  resume(base);
  expect(await lost).toBeNull();
  expect(await expired).toBeNull();
  delayed = undefined;
  expect(await feeds.list("owner")).toEqual([]);
});
