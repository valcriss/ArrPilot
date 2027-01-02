import { expect, test } from "vitest";
import {
  parseWantedPreferenceSummaries,
  parsePersonalWantedPreference,
  validPreferenceFields,
} from "./private-business-wanted-preference-contract";
const source = "arr-11111111-1111-4111-8111-111111111111",
  target = { kind: "film", movieId: 7, tmdbId: 42000 } as const;
const prefs = {
  priority: "normal",
  exclusion: "none",
  effectiveExclusion: "none",
  expired: false,
  version: 0,
  updatedAtMs: null,
  untilMs: null,
  reason: null,
};
test("preference summaries only describe targets in current exact source page", () => {
  const row = { target, ...prefs };
  expect(
    parseWantedPreferenceSummaries({ state: "observed", entries: [row] }, [
      target,
    ]),
  ).toEqual([
    {
      priority: "normal",
      exclusion: "none",
      effectiveExclusion: "none",
      expired: false,
    },
  ]);
  for (const rows of [
    [row, row],
    [{ ...row, target: { ...target, tmdbId: 99 } }],
    [{ ...row, effectiveExclusion: "ignored" }],
  ])
    expect(
      parseWantedPreferenceSummaries({ state: "observed", entries: rows }, [
        target,
      ]),
    ).toBeNull();
});
test("form reads and writes require exact source, target, owner-local effect and CAS progression", () => {
  const raw = {
    state: "visible",
    source,
    target,
    preference: prefs,
    effect: "personal-local-only",
    canEdit: true,
  };
  expect(
    parsePersonalWantedPreference(raw, source, target)?.preference.version,
  ).toBe(0);
  for (const bad of [
    { ...raw, source: "other" },
    { ...raw, target: { ...target, movieId: 9 } },
    { ...raw, effect: "native-write" },
    { ...raw, preference: { ...prefs, version: 1 } },
  ])
    expect(parsePersonalWantedPreference(bad, source, target)).toBeNull();
  const saved = {
    ...raw,
    state: "saved",
    preference: { ...prefs, priority: "high", version: 1, updatedAtMs: 100 },
  };
  expect(
    parsePersonalWantedPreference(saved, source, target, 0)?.preference
      .priority,
  ).toBe("high");
  expect(parsePersonalWantedPreference(saved, source, target, 1)).toBeNull();
  expect(
    parsePersonalWantedPreference(saved, source, target, 0, {
      priority: "low",
      exclusion: "none",
      untilMs: null,
      reason: null,
    }),
  ).toBeNull();
  expect(
    parsePersonalWantedPreference(
      { ...saved, canEdit: false },
      source,
      target,
      0,
    ),
  ).toBeNull();
});
test("explicit defer uses future local instant and validates optional reason", () => {
  const now = 1000;
  expect(
    validPreferenceFields(
      {
        priority: "high",
        exclusion: "deferred",
        untilMs: now + 1,
        reason: "Vacation",
      },
      now,
    ),
  ).toBe(true);
  expect(
    validPreferenceFields(
      { priority: "normal", exclusion: "none", untilMs: null, reason: null },
      now,
    ),
  ).toBe(true);
  for (const bad of [
    { priority: "high", exclusion: "deferred", untilMs: now, reason: null },
    { priority: "high", exclusion: "none", untilMs: now + 1, reason: null },
    {
      priority: "high",
      exclusion: "ignored",
      untilMs: null,
      reason: "bad\nreason",
    },
  ])
    expect(validPreferenceFields(bad, now)).toBe(false);
});
