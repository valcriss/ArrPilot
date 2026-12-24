import { describe, expect, it } from "vitest";
import {
  privateMonitoringSummaryOutput,
  projectPrivateMonitoringSummary,
} from "./private-monitoring-summary.js";
const source = "arr-11111111-2222-4333-8444-555555555555";
const now = Date.parse("2026-12-24T00:00:00Z");
describe("private monitoring summary, exact source and bounded observed episode subset", () => {
  it("counts source copies independently of the media ID or file presence; distinguishes unavailable and empty", () => {
    const input = { source, kind: "radarr" };
    const row = {
      title: "Film",
      year: 2025,
      monitored: true,
      id: 1,
      hasFile: false,
      canonicalId: 20,
    };
    const result = projectPrivateMonitoringSummary(
      input,
      {
        kind: "radarr",
        library: {
          movies: [row, { ...row, id: 2, monitored: false, hasFile: true }],
        },
      },
      [],
      now,
    );
    expect(result).toMatchObject({
      state: "observed",
      copies: { total: 2, monitored: 1, unmonitored: 1 },
    });
    expect(privateMonitoringSummaryOutput.safeParse(result).success).toBe(true);
    expect(projectPrivateMonitoringSummary(input, null, [], now)).toMatchObject(
      { state: "unavailable" },
    );
    expect(
      projectPrivateMonitoringSummary(
        input,
        { state: "catalogue-too-large" },
        [],
        now,
      ),
    ).toMatchObject({ reason: "catalogue-too-large" });
    expect(
      projectPrivateMonitoringSummary(
        input,
        { kind: "radarr", library: { movies: [] } },
        [],
        now,
      ),
    ).toMatchObject({ state: "observed", copies: { total: 0 } });
  });
  it("uses only exact selected and independently current samples; knows effective flag when parent is off", () => {
    const input = {
      source,
      kind: "sonarr",
      seriesSamples: [
        { seriesId: 1, tvdbId: 20 },
        { seriesId: 2, tvdbId: 21 },
        { seriesId: 3, tvdbId: 22 },
      ],
    };
    const series = [
      { id: 1, title: "A", year: 2025, monitored: false, canonicalId: 20 },
      { id: 2, title: "B", year: 2025, monitored: true, canonicalId: 21 },
      { id: 3, title: "C", year: 2025, monitored: true, canonicalId: 22 },
    ];
    const episode = {
      seasonNumber: 1,
      episodeNumber: 1,
      title: null,
      monitored: true,
      hasFile: false,
      airDateUtc: "2026-12-01T00:00:00Z",
      airDate: null,
    };
    const result = projectPrivateMonitoringSummary(
      input,
      { kind: "sonarr", library: { series } },
      [
        {
          seriesId: 1,
          tvdbId: 20,
          beforeMonitored: false,
          afterMonitored: false,
          episodes: [
            episode,
            { ...episode, episodeNumber: 2, monitored: null },
          ],
        },
        {
          seriesId: 2,
          tvdbId: 999,
          beforeMonitored: true,
          afterMonitored: true,
          episodes: [episode],
        },
        {
          seriesId: 3,
          tvdbId: 22,
          beforeMonitored: true,
          afterMonitored: false,
          episodes: [episode],
        },
      ],
      now,
    );
    expect(result).toMatchObject({
      kind: "sonarr",
      episodes: {
        requested: 3,
        verified: 1,
        totalObserved: 2,
        configured: { monitored: 1, unmonitored: 0, unknown: 1 },
        effective: { monitored: 0, unmonitored: 2, unknown: 0 },
        airedMissingUnmonitored: 2,
      },
    });
    expect(privateMonitoringSummaryOutput.safeParse(result).success).toBe(true);
  });
  it("rejects duplicated sample identity, rows, mismatched source kind and invalid observation times", () => {
    const row = {
      id: 1,
      title: "X",
      year: 2026,
      monitored: true,
      hasFile: true,
    };
    const catalogue = {
      kind: "radarr" as const,
      library: { movies: [row, row] },
    };
    expect(
      projectPrivateMonitoringSummary(
        { source, kind: "radarr" },
        catalogue,
        [],
        now,
      ),
    ).toMatchObject({ state: "unavailable" });
    expect(
      projectPrivateMonitoringSummary(
        { source, kind: "sonarr" },
        catalogue,
        [],
        now,
      ),
    ).toMatchObject({ state: "unavailable" });
    expect(
      projectPrivateMonitoringSummary(
        { source, kind: "radarr" },
        catalogue,
        [],
        NaN,
      ),
    ).toBeNull();
    expect(
      projectPrivateMonitoringSummary(
        {
          source,
          kind: "sonarr",
          seriesSamples: [
            { seriesId: 1, tvdbId: 20 },
            { seriesId: 1, tvdbId: 21 },
          ],
        },
        null,
        [],
        now,
      ),
    ).toBeNull();
  });
});

it("filters bounded exact advisory candidates with all ordered preference rows, not partial or crossed replies", async () => {
  const {
    collectPrivateMonitoringCandidates,
    applyPrivateMonitoringPreferences,
    matchesPrivateMonitoringSummary,
  } = await import("./private-monitoring-summary.js");
  const input = { source, kind: "radarr", recommendations: true };
  const rows = Array.from({ length: 22 }, (_, i) => ({
    id: i + 1,
    canonicalId: 100 + i,
    title: "Fixture",
    year: 2025,
    monitored: false,
    hasFile: false,
  }));
  const catalogue = { kind: "radarr" as const, library: { movies: rows } };
  const selected = collectPrivateMonitoringCandidates(
    input,
    catalogue,
    [],
    now,
  )!;
  expect(selected.candidates).toHaveLength(20);
  expect(selected.truncated).toBe(true);
  const prefs = selected.candidates.map((c, i) => ({
    target: c.target,
    effectiveExclusion: i === 0 ? "ignored" : i === 1 ? "deferred" : "none",
  }));
  expect(
    applyPrivateMonitoringPreferences(selected, {
      state: "page",
      entries: prefs.slice(1),
    }),
  ).toEqual({ state: "unavailable" });
  expect(
    applyPrivateMonitoringPreferences(selected, {
      state: "page",
      entries: [...prefs].reverse(),
    }),
  ).toEqual({ state: "unavailable" });
  const result = applyPrivateMonitoringPreferences(selected, {
    state: "page",
    entries: prefs,
  });
  expect(result).toMatchObject({
    state: "observed",
    candidates: selected.candidates.slice(2),
    truncated: true,
    effect: "advisory-only",
  });
  const output = {
    ...projectPrivateMonitoringSummary(input, catalogue, [], now),
    recommendations: result,
  };
  const parsed = privateMonitoringSummaryOutput.safeParse(output);
  expect(parsed.success).toBe(true);
  if (parsed.success) {
    expect(matchesPrivateMonitoringSummary(parsed.data, input)).toBe(true);
    expect(
      matchesPrivateMonitoringSummary(parsed.data, {
        ...input,
        recommendations: false,
      }),
    ).toBe(false);
  }
});

it("never suggests undated, future, monitored, duplicate or unidentifiable episode candidates", async () => {
  const { collectPrivateMonitoringCandidates } =
    await import("./private-monitoring-summary.js");
  const input = {
    source,
    kind: "sonarr",
    recommendations: true,
    seriesSamples: [{ seriesId: 1, tvdbId: 20 }],
  };
  const catalogue = {
    kind: "sonarr" as const,
    library: {
      series: [
        { id: 1, title: "A", year: 2026, monitored: true, canonicalId: 20 },
      ],
    },
  };
  const ep = {
    episodeId: 10,
    seasonNumber: 1,
    episodeNumber: 1,
    title: null,
    monitored: false,
    hasFile: false,
    airDateUtc: "2026-12-01T00:00:00Z",
    airDate: null,
  };
  const sample = {
    seriesId: 1,
    tvdbId: 20,
    beforeMonitored: true,
    afterMonitored: true,
    monitorNewItems: "none" as const,
    episodes: [
      ep,
      { ...ep, episodeId: 11, episodeNumber: 2, airDateUtc: null },
      {
        ...ep,
        episodeId: 12,
        episodeNumber: 3,
        airDateUtc: "2027-01-01T00:00:00Z",
      },
      { ...ep, episodeId: 13, episodeNumber: 4, monitored: true },
      {
        seasonNumber: 1,
        episodeNumber: 5,
        title: null,
        monitored: false,
        hasFile: false,
        airDateUtc: ep.airDateUtc,
        airDate: null,
      },
    ],
  };
  expect(
    projectPrivateMonitoringSummary(input, catalogue, [sample], now),
  ).toMatchObject({
    episodes: { futurePolicy: { none: 1, all: 0, unknown: 0 } },
  });
  expect(
    collectPrivateMonitoringCandidates(input, catalogue, [sample], now),
  ).toEqual({
    candidates: [
      {
        target: {
          kind: "episode",
          seriesId: 1,
          episodeId: 10,
          seasonNumber: 1,
          episodeNumber: 1,
        },
        reason: "episode-aired-missing-unmonitored",
      },
    ],
    truncated: false,
  });
  expect(
    collectPrivateMonitoringCandidates(
      input,
      catalogue,
      [{ ...sample, episodes: [ep, { ...ep, episodeNumber: 2 }] }],
      now,
    ),
  ).toBeNull();
});
