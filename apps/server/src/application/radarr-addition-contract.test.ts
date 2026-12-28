import { describe, it, expect } from "vitest";
import {
  bindMovieAdditionEvidence,
  buildNativeMovieAddition,
  projectNativeMovieAdditionAcceptance,
} from "./radarr-addition-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa";
const initial = {
  operationId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
  source,
  activationId,
  writeEpoch,
  tmdbId: 420,
  profileId: 2,
  folderId: 3,
  tagIds: [4],
  minimumAvailability: "announced",
  mode: "unmonitored",
  evidenceDigest: "0".repeat(64),
  channel: "web",
};
const evidence = {
  source,
  activationId,
  writeEpoch,
  tmdbId: 420,
  title: "Synthetic movie",
  year: 2031,
  profile: { id: 2, label: "HD", nativeDigest: "a".repeat(64) },
  folder: { id: 3, path: "/fixture/movies" },
  tags: [{ id: 4, label: "family" }],
  observedRegistration: "not-observed",
  excluded: false,
};
function intent(mode = "unmonitored") {
  const q = { ...initial, mode };
  return { ...q, evidenceDigest: bindMovieAdditionEvidence(q, evidence)!.hash };
}
describe("pinned Radarr addition contract", () => {
  it("binds private exact settings and does not accept caller path or stale data", () => {
    const q = intent();
    const p = buildNativeMovieAddition(q, evidence);
    expect(p).toEqual({
      tmdbId: 420,
      title: "Synthetic movie",
      qualityProfileId: 2,
      rootFolderPath: "/fixture/movies",
      monitored: false,
      minimumAvailability: "announced",
      tags: [4],
      addOptions: { searchForMovie: false },
    });
    expect(
      buildNativeMovieAddition({ ...q, rootFolderPath: "/override" }, evidence),
    ).toBeNull();
    expect(
      buildNativeMovieAddition(q, {
        ...evidence,
        folder: { id: 3, path: "/other/movies" },
      }),
    ).toBeNull();
    expect(
      buildNativeMovieAddition(q, {
        ...evidence,
        profile: { ...evidence.profile, nativeDigest: "b".repeat(64) },
      }),
    ).toBeNull();
    expect(
      buildNativeMovieAddition(q, { ...evidence, excluded: true }),
    ).toBeNull();
    expect(
      buildNativeMovieAddition(q, {
        ...evidence,
        observedRegistration: "existing",
      }),
    ).toBeNull();
  });
  it.each([
    ["automatic-search", true, true],
    ["manual-later", true, false],
    ["monitor-only", true, false],
    ["unmonitored", false, false],
  ])(
    "maps %s only to requested native flags",
    (mode, monitored, searchForMovie) =>
      expect(buildNativeMovieAddition(intent(mode), evidence)).toMatchObject({
        monitored,
        addOptions: { searchForMovie },
      }),
  );
  it("accepts only exact native 201 proof and never states download", () => {
    const p = buildNativeMovieAddition(intent("automatic-search"), evidence)!;
    expect(
      projectNativeMovieAdditionAcceptance(p, 201, {
        ...p,
        id: 51,
        path: "/private",
      }),
    ).toEqual({
      state: "accepted",
      nativeMovieId: 51,
      tmdbId: 420,
      searchRequested: true,
      download: "not-verified",
    });
    for (const status of [200, 202, 400, 409, 500])
      expect(
        projectNativeMovieAdditionAcceptance(p, status, { ...p, id: 51 }),
      ).toEqual({ state: "unknown" });
    for (const mismatch of [
      { tmdbId: 421 },
      { id: 0 },
      { monitored: false },
      { qualityProfileId: 7 },
      { tags: [] },
      { rootFolderPath: "/different" },
    ])
      expect(
        projectNativeMovieAdditionAcceptance(p, 201, {
          ...p,
          id: 51,
          ...mismatch,
        }),
      ).toEqual({ state: "unknown" });
  });
});
