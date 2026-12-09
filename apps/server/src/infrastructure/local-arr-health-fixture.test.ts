import { expect, test } from "vitest";
import { projectLocalFixtureHealth } from "./local-arr-read-fixture.js";

test("local fixture diagnostics return interpreted codes, never raw messages", () => {
  const warning = {
    code: "fixture-indexer-unreachable",
    severity: "warning",
    message: "fixture raw text",
  };
  expect(projectLocalFixtureHealth([])).toBe("clear");
  expect(projectLocalFixtureHealth([warning])).toBe("indexer-degraded");
  for (const payload of [
    null,
    {},
    [null],
    [{}],
    [{ ...warning, severity: "other" }],
    [warning, { ...warning, code: "unknown" }],
    Array(9).fill(warning),
  ])
    expect(projectLocalFixtureHealth(payload)).toBeNull();
});
