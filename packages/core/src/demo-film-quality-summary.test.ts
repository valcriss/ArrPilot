import { expect, test } from "vitest";
import {
  readDemoFilmQualitySummary,
  summarizeDemoFilmQuality,
} from "./demo-film-quality-summary.js";
import type { DemoFilmQuality } from "./demo-film-quality.js";

const sources = [
  { id: "east", status: "available" },
  { id: "west", status: "available" },
  { id: "offline", status: "unavailable" },
  { id: "empty", status: "available" },
] as const;
const row: DemoFilmQuality = {
  source: "east",
  film: { id: 1, title: "Test", year: 2026, hasFile: true, monitored: false },
  observed: 1080,
  target: 2160,
  state: "below-target",
  nativeQuality: { id: 7, state: "not-allowed" },
  formatScore: {
    observed: 2,
    meetsMinimum: true,
    meetsTarget: false,
    meetsEffectiveCutoff: false,
  },
};
const unknownCopy: DemoFilmQuality = {
  source: "west",
  film: row.film,
  target: row.target,
  state: "unknown",
  observed: null,
};

test("counts authorized copies per source and keeps missing proofs independent", () => {
  const report = summarizeDemoFilmQuality(sources, [
    row,
    unknownCopy,
    { ...row, source: "hidden" },
    { ...row, source: "offline" },
  ]);
  expect(report).toEqual([
    {
      source: "east",
      observations: {
        covered: 1,
        resolution: { reached: 0, below: 1, unknown: 0 },
        nativeQuality: { reached: 0, below: 0, notAllowed: 1, unknown: 0 },
        scoreMinimum: { reached: 1, below: 0, unknown: 0 },
        scoreTarget: { reached: 0, below: 1, unknown: 0 },
      },
    },
    {
      source: "west",
      observations: {
        covered: 1,
        resolution: { reached: 0, below: 0, unknown: 1 },
        nativeQuality: { reached: 0, below: 0, notAllowed: 0, unknown: 1 },
        scoreMinimum: { reached: 0, below: 0, unknown: 1 },
        scoreTarget: { reached: 0, below: 0, unknown: 1 },
      },
    },
    { source: "offline", observations: null },
    expect.objectContaining({
      source: "empty",
      observations: expect.objectContaining({ covered: 0 }),
    }),
  ]);
  expect(
    readDemoFilmQualitySummary(report, sources, [row, unknownCopy]),
  ).toEqual(report);
  const [first, ...rest] = report;
  for (const bad of [
    null,
    [],
    [...report, { source: "hidden", observations: null }],
    [null, ...rest],
    [{ ...first, observations: null }, ...rest],
    [
      { ...first, observations: { ...first?.observations, covered: 2 } },
      ...rest,
    ],
    [{ ...first, source: "west" }, ...rest],
  ]) {
    expect(
      readDemoFilmQualitySummary(bad, sources, [row, unknownCopy]),
    ).toBeNull();
  }
});
