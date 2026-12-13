import { expect, test } from "vitest";
import {
  assessFixtureRegistration,
  projectFixtureRegistrationRows,
} from "./fixture-addition-registration.js";

const target = {
  source: "radarr-test",
  kind: "radarr",
  candidate: { service: "tmdb", id: 401 },
};
const evidence = (
  ...rows: { nativeId: number; canonicalId: number | null }[]
) => ({
  source: "radarr-test",
  kind: "radarr",
  rows,
});

test("interprets an external identity only in the exact authorized fixture", () => {
  const snapshot = evidence({ nativeId: 21, canonicalId: 401 });
  expect(assessFixtureRegistration(target, snapshot)).toEqual({
    state: "existing",
    nativeId: 21,
  });
  expect(
    assessFixtureRegistration(target, { ...snapshot, source: "other-radarr" }),
  ).toBeNull();
  expect(
    assessFixtureRegistration(
      { ...target, candidate: { service: "tvdb", id: 401 } },
      snapshot,
    ),
  ).toBeNull();
  expect(assessFixtureRegistration(target, null)).toBeNull();
});

test("does not mistake an incomplete personal catalogue for absence", () => {
  expect(assessFixtureRegistration(target, evidence())).toEqual({
    state: "not-observed",
  });
  expect(
    assessFixtureRegistration(
      target,
      evidence({ nativeId: 21, canonicalId: null }),
    ),
  ).toEqual({ state: "indeterminate" });
  expect(
    assessFixtureRegistration(
      target,
      evidence({ nativeId: 401, canonicalId: 20 }),
    ),
  ).toEqual({ state: "not-observed" });
});

test("reports conflicting native or external identities without selecting a copy", () => {
  const a = { nativeId: 21, canonicalId: 401 };
  expect(
    assessFixtureRegistration(target, evidence(a, { ...a, nativeId: 22 })),
  ).toEqual({ state: "conflicting" });
  expect(
    assessFixtureRegistration(target, evidence(a, { ...a, canonicalId: 405 })),
  ).toEqual({ state: "conflicting" });
});

test("projects only explicit external identities by kind without filtering bad rows", () => {
  const vendor = { id: 21, tmdbId: 408, tvdbId: 571, title: "Not evidence" };
  expect(projectFixtureRegistrationRows("radarr", [vendor])).toEqual([
    { nativeId: 21, canonicalId: 408 },
  ]);
  expect(
    projectFixtureRegistrationRows("sonarr", [vendor, { id: 22 }]),
  ).toEqual([
    { nativeId: 21, canonicalId: 571 },
    { nativeId: 22, canonicalId: null },
  ]);
  expect(
    projectFixtureRegistrationRows("sonarr", [
      vendor,
      { id: 22, tvdbId: "571" },
    ]),
  ).toBeNull();
  expect(projectFixtureRegistrationRows("radarr", { rows: [] })).toBeNull();
  expect(
    projectFixtureRegistrationRows(
      "radarr",
      Array.from({ length: 129 }, () => vendor),
    ),
  ).toBeNull();
});
