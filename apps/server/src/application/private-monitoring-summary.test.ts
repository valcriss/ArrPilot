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
