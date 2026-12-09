import { expect, test } from "vitest";
import { readDemoHealth } from "./demo-health.js";

test("distinguishes unobserved, unavailable and empty fixtures", () => {
  const checkedAt = "2026-12-09T08:45:00.000Z";
  const sources = [
    {
      id: "east",
      kind: "sonarr",
      state: "unknown",
      checkedAt: null,
      itemCount: null,
    },
    {
      id: "main",
      kind: "radarr",
      state: "unavailable",
      checkedAt,
      itemCount: null,
    },
    { id: "west", kind: "radarr", state: "available", checkedAt, itemCount: 0 },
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
