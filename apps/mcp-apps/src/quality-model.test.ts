import { expect, test } from "vitest";
import {
  acceptQuality,
  emptyQualityState,
  nextQualitySelection,
  qualitySelectionMeta,
  rejectQuality,
  selectQuality,
} from "./quality-model";
const source = "arr-00000000-0000-0000-0000-000000000001";
const foreign = "arr-00000000-0000-0000-0000-000000000002";
const query = { source };
const profile = {
  id: 7,
  name: "Example profile",
  upgradeAllowed: true,
  cutoffId: 1001,
};
const base = {
  state: "observed",
  kind: "radarr",
  observedAt: "2026-12-30T08:00:00Z",
  profiles: [
    profile,
    { id: 8, name: "Second profile", upgradeAllowed: false, cutoffId: 0 },
  ],
  selected: { state: "not-requested" },
  provenance: "source-native-profile-order",
  compliance: "not-evaluated",
};
const detail = {
  ...profile,
  cutoff: { kind: "group", id: 1001, name: "1080p group", allowed: true },
  orderedItems: [
    { kind: "quality", quality: { id: 0, name: "Unknown", allowed: false } },
    {
      kind: "group",
      id: 1001,
      name: "1080p group",
      allowed: true,
      qualities: [
        { id: 3, name: "HDTV-1080p", allowed: true },
        { id: 7, name: "Bluray-1080p", allowed: false },
      ],
    },
  ],
  formatScores: [{ id: 12, name: "Example format", score: -5 }],
  minFormatScore: -10,
  cutoffFormatScore: 500,
  minUpgradeFormatScore: 3,
};
const full = { ...base, selected: { state: "observed", profile: detail } };
const response = (data: unknown = base, selection: unknown = query) => ({
  structuredContent: data,
  _meta: { [qualitySelectionMeta]: selection },
});
test("quality App lists then reads an exact visible native profile, retaining groups and signed scores", () => {
  const pending = selectQuality(emptyQualityState(), query);
  const ready = acceptQuality(pending, response());
  expect(ready.status).toBe("ready");
  expect(nextQualitySelection(ready, { kind: "select", profileId: 7 })).toEqual(
    { source, profileId: 7 },
  );
  expect(
    nextQualitySelection(ready, { kind: "select", profileId: 999 }),
  ).toBeNull();
  const next = selectQuality(
    ready,
    nextQualitySelection(ready, { kind: "select", profileId: 7 }),
  );
  expect(next.data).toBeNull();
  expect(acceptQuality(next, response(), ready.version)).toBe(next);
  const selected = acceptQuality(
    next,
    response(full, { source, profileId: 7 }),
  );
  expect(selected.data?.selected).toEqual({
    state: "observed",
    profile: detail,
  });
  expect(nextQualitySelection(selected, "refresh")).toEqual({
    source,
    profileId: 7,
  });
  expect(nextQualitySelection(selected, "back")).toEqual(query);
  expect(
    nextQualitySelection(rejectQuality(selected), {
      kind: "select",
      profileId: 8,
    }),
  ).toBeNull();
});
test("rejects foreign/missing selection metadata and unsupported assessment/cache input", () => {
  const pending = selectQuality(emptyQualityState(), query);
  for (const bad of [
    { structuredContent: base },
    response(base, { source: foreign }),
    response(base, { source, profileId: 7 }),
    { ...response(), isError: true },
    response({ ...base, profiles: [profile, profile] }),
    response({ ...base, profiles: [{ ...profile, name: "token=secret" }] }),
    response({ ...base, observation: { observedAt: base.observedAt } }),
    response({ ...base, assessment: {} }),
    response({ state: "unavailable" }),
  ]) {
    expect(acceptQuality(pending, bad).status).toBe("unavailable");
  }
  for (const bad of [
    { source, target: { kind: "film", movieId: 5 } },
    { source, reuseObservation: true },
    { source, profileId: 0 },
  ])
    expect(selectQuality(emptyQualityState(), bad).selection).toBeNull();
});
test("checks detail identity, native cutoff and unique rank and format identities", () => {
  const q = { source, profileId: 7 },
    pending = selectQuality(emptyQualityState(), q);
  for (const wrong of [
    { ...detail, id: 8 },
    { ...detail, upgradeAllowed: false },
    {
      ...detail,
      cutoff: { kind: "group", id: 1001, name: "1080p group", allowed: false },
    },
    { ...detail, cutoff: { kind: "unknown", id: 1001 } },
    {
      ...detail,
      orderedItems: [...detail.orderedItems, detail.orderedItems[0]],
    },
    {
      ...detail,
      formatScores: [...detail.formatScores, ...detail.formatScores],
    },
  ]) {
    expect(
      acceptQuality(
        pending,
        response(
          { ...base, selected: { state: "observed", profile: wrong } },
          q,
        ),
      ).status,
    ).toBe("unavailable");
  }
  expect(
    acceptQuality(
      pending,
      response(
        { ...base, selected: { state: "detail-unavailable", profileId: 7 } },
        q,
      ),
    ).status,
  ).toBe("ready");
  expect(
    acceptQuality(
      pending,
      response(
        { ...base, selected: { state: "not-observed", profileId: 7 } },
        q,
      ),
    ).status,
  ).toBe("unavailable");
});
test("unknown cutoff, absent format data and unobserved profile stay distinct", () => {
  const q = { source, profileId: 7 },
    pending = selectQuality(emptyQualityState(), q);
  const unknown = {
    ...detail,
    cutoffId: 23,
    cutoff: { kind: "unknown", id: 23 },
    formatScores: null,
    minFormatScore: null,
    cutoffFormatScore: null,
    minUpgradeFormatScore: null,
  };
  const o = {
    ...base,
    profiles: [{ ...profile, cutoffId: 23 }],
    selected: { state: "observed", profile: unknown },
  };
  expect(acceptQuality(pending, response(o, q)).status).toBe("ready");
  const absentQuery = { source, profileId: 99 };
  expect(
    acceptQuality(
      selectQuality(emptyQualityState(), absentQuery),
      response(
        { ...base, selected: { state: "not-observed", profileId: 99 } },
        absentQuery,
      ),
    ).status,
  ).toBe("ready");
});
