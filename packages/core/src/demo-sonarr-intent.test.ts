import { expect, test } from "vitest";
import {
  matchesDemoSonarrIntent,
  previewDemoSonarrIntent,
  withDemoSonarrIntent,
} from "./demo-sonarr-intent.js";
const unknown = { observation: "unavailable" } as const;
const observed = { observation: "observed" } as const;
const exact = {
  ...observed,
  preview: { state: "resolved", positions: [{ season: 2, episode: 1 }] },
};
const future = {
  ...observed,
  futurePreview: { intent: "only", state: "unverified" },
} as const;
test("requests neither infer monitoring nor broaden an exact episode search", () => {
  expect(withDemoSonarrIntent(exact, {})).toEqual(exact);
  expect(previewDemoSonarrIntent(exact, { search: "later" })).toEqual({
    monitor: null,
    search: "later",
    state: "needs-intent",
    capability: "not-verified",
  });
  const result = withDemoSonarrIntent(exact, {
    monitor: "scope",
    search: "now",
  });
  expect(result).toEqual({
    ...exact,
    intentPreview: {
      monitor: "scope",
      search: "now",
      state: "consultative",
      capability: "not-verified",
    },
  });
  expect(matchesDemoSonarrIntent(result, result.intentPreview)).toBe(true);
  expect(
    matchesDemoSonarrIntent(
      {
        ...result,
        intentPreview: { ...result.intentPreview, capability: "verified" },
      },
      result.intentPreview,
    ),
  ).toBe(false);
  expect(
    matchesDemoSonarrIntent({ intentPreview: null }, result.intentPreview),
  ).toBe(false);
  expect(matchesDemoSonarrIntent({}, result.intentPreview)).toBe(false);
  expect(matchesDemoSonarrIntent(result, undefined)).toBe(false);
  expect(matchesDemoSonarrIntent({}, undefined)).toBe(true);
});
test("rejects contradictory intent, unproved searches and unavailable observations", () => {
  for (const search of ["now", "later"] as const)
    expect(
      previewDemoSonarrIntent(exact, { monitor: "none", search })?.state,
    ).toBe("conflict");
  expect(
    previewDemoSonarrIntent(future, { monitor: "none", search: "none" })?.state,
  ).toBe("conflict");
  expect(
    previewDemoSonarrIntent(future, { monitor: "scope", search: "later" })
      ?.state,
  ).toBe("needs-scope");
  expect(
    previewDemoSonarrIntent(future, { monitor: "scope", search: "none" })
      ?.state,
  ).toBe("consultative");
  expect(
    previewDemoSonarrIntent(observed, { monitor: "scope", search: "none" })
      ?.state,
  ).toBe("needs-scope");
  expect(
    previewDemoSonarrIntent(observed, { monitor: "none", search: "none" })
      ?.state,
  ).toBe("consultative");
  expect(
    previewDemoSonarrIntent(unknown, { monitor: "scope", search: "none" })
      ?.state,
  ).toBe("unavailable");
  expect(
    previewDemoSonarrIntent(
      { ...future, futurePreview: { intent: "only", state: "conflict" } },
      { monitor: "scope", search: "none" },
    )?.state,
  ).toBe("conflict");
});
