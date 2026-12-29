import { expect, test } from "vitest";
import {
  acceptCalendar,
  emptyCalendarState,
  nextCalendarSelection,
  rejectCalendar,
  selectCalendar,
} from "./calendar-model";
const first = "arr-00000000-0000-0000-0000-000000000001",
  second = "arr-00000000-0000-0000-0000-000000000002";
const q = {
  sources: [
    { source: first, kind: "sonarr" },
    { source: second, kind: "sonarr" },
  ],
  window: { from: "2026-12-29", to: "2027-01-04", includeUnmonitored: true },
  page: 1,
};
const copy = (source: string, day: string) => ({
  source,
  event: {
    kind: "episode",
    day,
    seriesTitle: "Fixture",
    seasonNumber: 1,
    episodeNumber: 2,
    episodeTitle: null,
    airDateUtc: day + "T08:00:00Z",
    monitored: true,
    hasFile: null,
  },
});
const group = {
  identity: "canonical",
  kind: "episode",
  day: "2026-12-29",
  dateConsistency: "different-declared-dates",
  copies: [copy(first, "2026-12-29"), copy(second, "2027-01-01")],
};
const out = {
  basis: "canonical-source-declared-events-only",
  state: "observed",
  sources: q.sources.map((s) => ({ ...s, state: "observed", events: 1 })),
  page: 1,
  totalMatches: 1,
  totalCopies: 2,
  sourceOnlyGroups: 0,
  nextPage: null,
  groups: [group],
};
const receive = (s: ReturnType<typeof emptyCalendarState>, v: unknown) =>
  acceptCalendar(s, { structuredContent: v });
test("calendar preserves source-bound cross-year conflicts, date-only semantics and the pinned scope", () => {
  const s = selectCalendar(emptyCalendarState(), q);
  expect(s.status).toBe("loading");
  const r = receive(s, out);
  expect(r.status).toBe("ready");
  expect(r.data?.groups[0]?.copies.map((c) => c.event.day)).toEqual([
    "2026-12-29",
    "2027-01-01",
  ]);
  expect(nextCalendarSelection(r, "movie-release")).toEqual({
    ...q,
    eventKind: "movie-release",
  });
  expect(nextCalendarSelection(r, "next")).toBeNull();
  const next = selectCalendar(r, nextCalendarSelection(r, "episode"));
  expect(next.data).toBeNull();
  expect(acceptCalendar(next, { structuredContent: out }, r.version)).toBe(
    next,
  );
  expect(nextCalendarSelection(rejectCalendar(next), "refresh")).toEqual({
    ...q,
    eventKind: "episode",
  });
});
test("invalid sources, filters, windows, inconsistent copies and stale pages fail closed", () => {
  for (const bad of [
    { ...q, page: 0 },
    { ...q, sources: [q.sources[0], q.sources[0]] },
    { ...q, window: { ...q.window, to: "2027-03-01" } },
    { ...q, window: { ...q.window, from: "2026-02-30" } },
    { ...q, untrusted: true },
    {
      ...q,
      monitoring: "unknown",
      window: { ...q.window, includeUnmonitored: false },
    },
  ])
    expect(selectCalendar(emptyCalendarState(), bad).selection).toBeNull();
  const s = selectCalendar(emptyCalendarState(), q);
  for (const bad of [
    null,
    { ...out, sources: [...out.sources].reverse() },
    { ...out, page: 2 },
    { ...out, totalCopies: 3 },
    { ...out, state: "partial" },
    { ...out, groups: [{ ...group, dateConsistency: "same-declared-date" }] },
    { ...out, groups: [{ ...group, identity: "source-only" }] },
    {
      ...out,
      groups: [{ ...group, copies: [group.copies[0], group.copies[0]] }],
    },
    {
      ...out,
      groups: [
        { ...group, copies: [group.copies[0], copy(second, "2027-01-05")] },
      ],
    },
    {
      ...out,
      groups: [
        {
          ...group,
          copies: [
            group.copies[0],
            {
              ...group.copies[1],
              event: { ...group.copies[1]!.event, episodeNumber: 42 },
            },
          ],
        },
      ],
    },
  ])
    expect(receive(s, bad).status).toBe("unavailable");
  expect(
    acceptCalendar(s, { isError: true, structuredContent: out }).data,
  ).toBeNull();
  expect(
    receive(selectCalendar(s, { ...q, fileState: "reported" }), out).data,
  ).toBeNull();
  expect(
    receive(selectCalendar(s, { ...q, eventKind: "movie-release" }), out).data,
  ).toBeNull();
  expect(
    receive(selectCalendar(s, { ...q, monitoring: "unmonitored" }), out).data,
  ).toBeNull();
});
test("partial and unavailable coverage are not represented as a definitive empty agenda", () => {
  const s = selectCalendar(emptyCalendarState(), q);
  const partial = {
    ...out,
    state: "partial",
    totalCopies: 1,
    sources: [
      out.sources[0],
      { ...out.sources[1], state: "unavailable", events: null },
    ],
    groups: [
      { ...group, dateConsistency: "single-copy", copies: [group.copies[0]] },
    ],
  };
  expect(receive(s, partial).data?.state).toBe("partial");
  expect(
    receive(s, {
      ...out,
      state: "unavailable",
      totalCopies: 0,
      totalMatches: 0,
      groups: [],
      sources: out.sources.map((x) => ({
        ...x,
        state: "unavailable",
        events: null,
      })),
    }).data?.state,
  ).toBe("unavailable");
});
