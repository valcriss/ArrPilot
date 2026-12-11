import { expect, test } from "vitest";
import {
  readDemoHealth,
  recordDemoHealthChange,
  selectDemoHealthSource,
} from "./demo-health.js";

test("distinguishes unobserved, unavailable and empty fixtures", () => {
  const checkedAt = "2026-12-09T08:45:00.000Z";
  const sources = [
    {
      id: "east",
      kind: "sonarr",
      state: "unknown",
      checkedAt: null,
      itemCount: null,
      diagnostic: null,
      changes: [],
    },
    {
      id: "main",
      kind: "radarr",
      state: "unavailable",
      checkedAt,
      itemCount: null,
      diagnostic: null,
      changes: [{ at: checkedAt, from: null, to: "unavailable" }],
    },
    {
      id: "west",
      kind: "radarr",
      state: "available",
      checkedAt,
      itemCount: 0,
      diagnostic: "clear",
      changes: [{ at: checkedAt, from: null, to: "available" }],
    },
  ];
  expect(
    readDemoHealth({
      sources: sources.map((row) => ({ ...row, hidden: "private" })),
    }),
  ).toEqual({ sources });
  expect(readDemoHealth({ sources: [sources[0], sources[0]] })).toBeNull();
  expect(
    readDemoHealth({ sources: [{ ...sources[1], itemCount: 0 }] }),
  ).toBeNull();
  expect(
    readDemoHealth({ sources: [{ ...sources[2], itemCount: -1 }] }),
  ).toBeNull();
  expect(
    readDemoHealth({
      sources: [{ ...sources[2], checkedAt: "2026-02-31T08:45:00.000Z" }],
    }),
  ).toBeNull();
});

test("keeps four distinct observations with no implicit availability", () => {
  const t = (second: number) =>
    new Date(Date.UTC(2026, 11, 9, 8, 45, second)).toISOString();
  const first = recordDemoHealthChange([], "unavailable", t(0));
  expect(first).toEqual([{ from: null, to: "unavailable", at: t(0) }]);
  expect(recordDemoHealthChange(first, "unavailable", t(1))).toEqual(first);
  const a = recordDemoHealthChange(first, "available", t(2));
  const b = recordDemoHealthChange(a, "unavailable", t(3));
  const c = recordDemoHealthChange(b, "available", t(4));
  const last = recordDemoHealthChange(c, "unavailable", t(5));
  expect(last.map(({ at }) => at)).toEqual([t(5), t(4), t(3), t(2)]);
  const row = {
    id: "demo",
    kind: "sonarr",
    checkedAt: t(6),
    state: "unavailable",
    itemCount: null,
    diagnostic: null,
    changes: last,
  };
  expect(readDemoHealth({ sources: [row] })).toEqual({ sources: [row] });
  expect(
    readDemoHealth({ sources: [{ ...row, diagnostic: "clear" }] }),
  ).toBeNull();
  for (const changes of [
    [],
    [...last, last[0]],
    [null],
    [{}],
    [{ ...last[0], at: t(7) }],
    [{ ...last[0], from: "unavailable" }],
    [last[0], last[2]],
    [{ ...last[0], from: null }, last[1]],
  ]) {
    expect(readDemoHealth({ sources: [{ ...row, changes }] })).toBeNull();
  }
});

test("only accepts finite diagnostic codes on reachable sources", () => {
  const checkedAt = "2026-12-09T08:45:00.000Z";
  const base = {
    id: "east",
    kind: "sonarr",
    state: "available",
    checkedAt,
    itemCount: 2,
    changes: [{ at: checkedAt, from: null, to: "available" }],
  };
  for (const diagnostic of ["clear", "indexer-degraded", "unobserved"]) {
    const row = { ...base, diagnostic };
    expect(readDemoHealth({ sources: [row] })).toEqual({ sources: [row] });
  }
  expect(
    readDemoHealth({ sources: [{ ...base, diagnostic: "raw-error" }] }),
  ).toBeNull();
  expect(
    readDemoHealth({ sources: [{ ...base, diagnostic: null }] }),
  ).toBeNull();
});

test("filters only previously authorized health observations", () => {
  const snapshot = readDemoHealth({
    sources: [
      {
        id: "east",
        kind: "sonarr",
        state: "unknown",
        checkedAt: null,
        itemCount: null,
        diagnostic: null,
        changes: [],
      },
    ],
  });
  expect(snapshot).not.toBeNull();
  if (snapshot === null) return;
  expect(selectDemoHealthSource(snapshot, undefined)).toBe(snapshot);
  expect(selectDemoHealthSource(snapshot, "east")).toStrictEqual(snapshot);
  expect(selectDemoHealthSource(snapshot, "unlisted-or-hidden")).toStrictEqual({
    sources: [],
  });
});
