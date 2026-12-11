import { expect, test } from "vitest";
import {
  previewDemoSeasonScope,
  readDemoSeasonScope,
  readExactDemoSeasonNumbers,
} from "./demo-season-scope.js";

const observed = { observation: "observed", seasons: [0, 1, 3, 7] } as const;
const snapshot = { ...observed, seasons: [...observed.seasons] };
test("resolves all, recent and explicit plans without counting specials in N", () => {
  expect(previewDemoSeasonScope(snapshot, { mode: "all" })).toEqual({
    state: "resolved",
    numbers: [1, 3, 7],
  });
  expect(
    previewDemoSeasonScope(snapshot, { mode: "latest", count: 2 }),
  ).toEqual({ state: "resolved", numbers: [3, 7] });
  expect(
    previewDemoSeasonScope(snapshot, {
      mode: "latest",
      count: 2,
      includeSpecials: true,
    }),
  ).toEqual({ state: "resolved", numbers: [0, 3, 7] });
  expect(
    previewDemoSeasonScope(snapshot, { mode: "exact", numbers: [7, 0, 1] }),
  ).toEqual({ state: "resolved", numbers: [0, 1, 7] });
  expect(
    previewDemoSeasonScope(snapshot, { mode: "latest", count: 4 }),
  ).toEqual({ state: "not-enough-seasons", numbers: null });
  expect(
    previewDemoSeasonScope(snapshot, { mode: "exact", numbers: [2, 3] }),
  ).toEqual({ state: "unknown-season", numbers: null });
});
test("fails closed for missing evidence, missing specials and malformed explicit choice", () => {
  expect(
    previewDemoSeasonScope(
      { observation: "unavailable", seasons: null },
      { mode: "all" },
    ),
  ).toEqual({ state: "unavailable", numbers: null });
  expect(
    previewDemoSeasonScope(
      { observation: "empty", seasons: [] },
      { mode: "all" },
    ),
  ).toEqual({ state: "no-known-seasons", numbers: null });
  expect(
    previewDemoSeasonScope(
      { observation: "observed", seasons: [0] },
      { mode: "all" },
    ),
  ).toEqual({ state: "no-known-seasons", numbers: null });
  expect(
    previewDemoSeasonScope(
      { observation: "observed", seasons: [1] },
      { mode: "all", includeSpecials: true },
    ),
  ).toEqual({ state: "unknown-season", numbers: null });
  for (const raw of ["", "01", "1, 1", "3, -1", "1,", "1.5", "10000"])
    expect(readExactDemoSeasonNumbers(raw)).toBeNull();
  expect(readExactDemoSeasonNumbers("7 , 0,1")).toEqual([7, 0, 1]);
  const choice = { mode: "latest", count: 2 } as const;
  expect(
    readDemoSeasonScope(
      { ...snapshot, preview: { state: "resolved", numbers: [1, 7] } },
      choice,
    ),
  ).toBeNull();
  expect(
    readDemoSeasonScope(
      { ...snapshot, preview: { state: "resolved", numbers: [3, 7] } },
      choice,
    ),
  ).toEqual({ snapshot, preview: { state: "resolved", numbers: [3, 7] } });
});
