import { expect, test } from "vitest";
import {
  isDemoFinaleType,
  projectDemoSeasonFiles,
  type DemoFinaleType,
} from "./demo-season-milestones.js";

function epi(episode: number, hasFile = true, finaleType?: DemoFinaleType) {
  return { season: 1, episode, hasFile, ...(finaleType ? { finaleType } : {}) };
}

test("a whole-season finale and a contiguous inventory are separate evidence", () => {
  const cases = [
    { rows: [epi(1), epi(2, true, "season")], result: "complete" },
    { rows: [epi(1, false), epi(2, true, "series")], result: "missing" },
    { rows: [epi(1), epi(3, true, "season")], result: "unconfirmed" },
    { rows: [epi(1), epi(1), epi(3, true, "season")], result: "unconfirmed" },
    { rows: [epi(1), epi(2, true, "season"), epi(3)], result: "unconfirmed" },
    {
      rows: [epi(1, true, "season"), epi(2, true, "series")],
      result: "unconfirmed",
    },
    { rows: [epi(1), epi(2, true, "midseason")], result: undefined },
    { rows: [epi(1), epi(2)], result: undefined },
  ] as const;
  for (const { rows, result } of cases) {
    expect(projectDemoSeasonFiles(rows).get(1)).toBe(result);
    expect(projectDemoSeasonFiles([...rows].reverse()).get(1)).toBe(result);
  }
  expect(
    projectDemoSeasonFiles([{ ...epi(1, true, "season"), season: 0 }]).size,
  ).toBe(0);
  expect(isDemoFinaleType("SEASON")).toBe(false);
  expect(isDemoFinaleType("final")).toBe(false);
});
