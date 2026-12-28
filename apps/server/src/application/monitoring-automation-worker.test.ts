import { expect, test, vi } from "vitest";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createMonitoringAutomationWorker } from "./monitoring-automation-worker.js";
import {
  monitoringRuleOperationId,
  prepareMonitoringRule,
  projectMovieRuleObservation,
  projectSeriesRuleObservation,
} from "./monitoring-rule-contract.js";
import { readExactRadarrMovieMonitoring } from "./radarr-movie-monitoring-contract.js";
import { projectEpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision = "a".repeat(64),
  fence = "b".repeat(64),
  now = Date.parse("2026-12-24T00:00:00Z");
type Options = Parameters<typeof createMonitoringAutomationWorker>[0];
const response = (body: unknown, status = 200) => ({
  status,
  contentType: "application/json",
  body: Buffer.from(JSON.stringify(body)),
});
function fixture(kind: "radarr" | "sonarr", scenario = "success") {
  const host = kind + ".lan",
    baseUrl = "https://" + host + ":9443/arr/",
    address = "10.8.4.2";
  const approval = parsePrivateArrApproval({
    version: 1,
    sources: [
      { draftId: source, baseUrl, address, keySha256: "ab".repeat(32) },
    ],
  });
  const movie = {
    id: 81,
    tmdbId: 420,
    title: "Fixture",
    year: 2020,
    monitored: false,
    qualityProfileId: 2,
    minimumAvailability: "released",
    path: "/fixture/movie",
    rootFolderPath: "/fixture",
    tags: [],
    hasFile: false,
  };
  const series = {
    id: 81,
    tvdbId: 420,
    monitored: false,
    monitorNewItems: "none",
    qualityProfileId: 2,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/private",
    seasons: [{ seasonNumber: 1, monitored: true }],
    tags: [7],
  };
  const episodes = [
    {
      id: 13,
      tvdbId: 502,
      seriesId: 81,
      seasonNumber: 1,
      episodeNumber: 1,
      monitored: true,
      hasFile: false,
      episodeFileId: 0,
    },
  ];
  const binding = { source, activationId, writeEpoch, revision };
  const draft = {
    ruleId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
    creatorId: "owner",
    channel: "web",
    ...binding,
    target:
      kind === "radarr"
        ? { kind: "radarr-movie", nativeMovieId: 81, tmdbId: 420 }
        : { kind: "sonarr-series", seriesId: 81, tvdbId: 420 },
    reviewedAtMs: now,
    startAtMs: now,
    desiredMonitored: true,
    finalPolicy:
      scenario === "condition"
        ? {
            kind: "condition",
            condition: { kind: "movie-file-present" },
            pollMs: 900000,
          }
        : { kind: "none" },
  };
  const movieEvidence = readExactRadarrMovieMonitoring(
    { source, tmdbId: 420, nativeMovieId: 81 },
    Buffer.from(JSON.stringify([movie])),
  );
  const o =
    kind === "radarr"
      ? projectMovieRuleObservation(draft, binding, movieEvidence, fence)
      : projectSeriesRuleObservation(
          draft,
          projectEpisodeMonitoringEvidence(binding, series, episodes),
          fence,
        );
  const review = prepareMonitoringRule(draft, o);
  if (review.state !== "review-required") throw Error("fixture");
  if (scenario === "condition") movie.hasFile = true;
  const rule = review.rule;
  let admitted = false,
    reported = false,
    reads = 0,
    writes = 0,
    originalDigest = "";
  const events: string[] = [];
  const run = vi.fn<Options["store"]["runMonitoringAutomationWorker"]>(
    async (action, raw) => {
      events.push(action);
      const v = raw as Record<string, unknown>;
      if (action === "claim-due")
        return {
          state: "claimed",
          runId: rule.ruleId,
          claimId: activationId,
          rule,
          phase: { phase: "start", nextCheckMs: now },
        };
      if (action === "preflight")
        return {
          state: scenario === "maintenance" ? "maintenance" : "authorized",
        };
      if (action === "reserve") {
        originalDigest = String(v.expectedObservationDigest);
        return {
          state: "reserved",
          operationId: monitoringRuleOperationId(rule, "start"),
        };
      }
      if (action === "admit") {
        admitted = true;
        return { state: "admitted" };
      }
      if (action === "settle") {
        if (v.outcome === "reported") {
          reported = true;
          return { state: "reported" };
        }
        return {
          state: v.outcome === "refused" ? "refused" : "unknown",
          reason: "fixture",
        };
      }
      if (action === "observe") {
        expect(reported).toBe(true);
        return {
          state:
            v.observationDigest === originalDigest ? "observed" : "unknown",
          reason: "fixture",
        };
      }
      if (action === "defer")
        return { state: "deferred", reason: String(v.reason) };
      if (action === "suspend")
        return { state: "suspended", reason: String(v.reason) };
      return { state: "not-authorized" };
    },
  );
  const peer = () => ({
    address,
    port: 9443,
    tls: { authorized: true, identity: host, protocol: "TLSv1.3" },
  });
  const connect: NonNullable<Options["connect"]> = async () => ({
    peer,
    close() {},
    exchange: async (q) => {
      if (q.path.endsWith("/system/status"))
        return response({
          appName: kind === "radarr" ? "Radarr" : "Sonarr",
          version: kind === "radarr" ? "7.0.3.10918" : "4.0.20.3014",
        });
      if (q.path.endsWith("/movie?tmdbId=420")) {
        reads++;
        if (scenario === "change-before" && reads === 2)
          movie.qualityProfileId = 9;
        if (scenario === "observation-lost" && reads >= 3)
          throw Error("lost read");
        return response([movie]);
      }
      if (q.path.endsWith("/series/81")) return response(series);
      if (q.path.endsWith("/episode?seriesId=81")) return response(episodes);
      throw Error("unexpected path");
    },
  });
  const movieConnect: NonNullable<Options["movieConnect"]> = async () => ({
    peer,
    close() {},
    dispatch: async (q) => {
      expect(admitted).toBe(true);
      expect(q.command).toEqual({
        movieIds: [81],
        monitored: true,
        moveFiles: false,
      });
      writes++;
      movie.monitored = true;
      if (scenario === "lost") throw Error("response lost");
      return response([movie]);
    },
  });
  const seriesConnect: NonNullable<Options["seriesConnect"]> = async () => ({
    peer,
    close() {},
    dispatch: async (q) => {
      expect(admitted).toBe(true);
      expect(q.command).toEqual({
        seriesIds: [81],
        monitored: true,
        moveFiles: false,
      });
      writes++;
      series.monitored = true;
      return response([series], 202);
    },
  });
  const worker = createMonitoringAutomationWorker({
    store: {
      runMonitoringAutomationWorker: run,
      readMonitoringAutomationWorkerKey: async () =>
        Buffer.from("fictional-key"),
    },
    approval,
    openEnvelope: () => null,
    connect,
    movieConnect,
    seriesConnect,
    nativeQualified: () => scenario !== "disabled",
    now: () => now,
  });
  return { worker, events, run, writes: () => writes };
}
for (const kind of ["radarr", "sonarr"] as const)
  test("worker observes exact admitted " + kind + " state", async () => {
    const f = fixture(kind);
    expect(await f.worker.cycle()).toMatchObject({ state: "observed" });
    expect(f.writes()).toBe(1);
    expect(f.events.indexOf("reserve")).toBeLessThan(f.events.indexOf("admit"));
    expect(f.events.indexOf("settle")).toBeLessThan(
      f.events.indexOf("observe"),
    );
  });
test("maintenance, condition already met, disabled engine and changed preflight never dispatch", async () => {
  for (const [scenario, state] of [
    ["maintenance", "deferred"],
    ["condition", "suspended"],
    ["disabled", "disabled"],
    ["change-before", "refused"],
  ]) {
    const f = fixture("radarr", scenario);
    expect((await f.worker.cycle()).state).toBe(state);
    expect(f.writes()).toBe(0);
  }
});
test("lost acknowledgement and lost separate observation stay uncertain without replay", async () => {
  for (const scenario of ["lost", "observation-lost"]) {
    const f = fixture("radarr", scenario);
    expect((await f.worker.cycle()).state).toBe("unknown");
    expect(f.writes()).toBe(1);
    expect(f.events.filter((a) => a === "admit")).toHaveLength(1);
  }
});
