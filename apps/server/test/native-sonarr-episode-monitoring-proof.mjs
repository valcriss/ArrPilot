import assert from "node:assert/strict";
import process from "node:process";
import {
  bindEpisodeMonitoringEvidence,
  buildNativeEpisodeMonitoring,
  projectEpisodeMonitoringEvidence,
  projectNativeEpisodeMonitoringAcceptance,
  verifyEpisodeMonitoringObservation,
} from "../dist/application/sonarr-episode-monitoring-contract.js";

const binding = {
  source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
  activationId: "11111111-2222-4333-8444-555555555555",
  writeEpoch: "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision: "a".repeat(64),
};
// Invoked solely inside the existing loopback-only synthetic metadata proof.
// Setup globally enables this disposable, dormant fixture with every season
// and episode still disabled. This is NOT a qualified user-facing operation.
export async function assertNativeSonarrEpisodeMonitoring(
  api,
  seriesId,
  tvdbId,
) {
  async function observe() {
    const s = await api("series/" + seriesId);
    const episodes = await api("episode?seriesId=" + seriesId);
    const evidence = projectEpisodeMonitoringEvidence(binding, s, episodes);
    assert.ok(evidence, "Strict complete native episode evidence");
    return { s, evidence };
  }
  const dormant = await observe();
  assert.equal(dormant.evidence.series.tvdbId, tvdbId);
  assert.equal(dormant.evidence.series.monitored, false);
  assert.ok(dormant.evidence.episodes.every((e) => !e.monitored && !e.hasFile));
  await api(
    "series/" + seriesId + "?moveFiles=false",
    "PUT",
    { ...dormant.s, monitored: true },
    202,
  );
  const initial = await observe();
  assert.deepEqual(
    initial.evidence,
    {
      ...dormant.evidence,
      series: { ...dormant.evidence.series, monitored: true },
    },
    "Synthetic setup must not alter any episode or season flags",
  );

  let counter = 0;
  async function change(before, operation, seasons) {
    const targets = before.episodes
      .filter((e) => seasons.includes(e.seasonNumber))
      .map(({ id, tvdbId, seasonNumber, episodeNumber }) => ({
        id,
        tvdbId,
        seasonNumber,
        episodeNumber,
      }));
    assert.equal(targets.length, seasons.length);
    const intent = {
      ...binding,
      operationId:
        "aaaaaaaa-bbbb-4ccc-8ddd-" + String(++counter).padStart(12, "0"),
      channel: "web",
      tvdbId,
      seriesId,
      operation,
      includeSpecials: seasons.includes(0),
      targets,
      evidenceDigest: "0".repeat(64),
    };
    const plan = bindEpisodeMonitoringEvidence(intent, before);
    assert.ok(plan);
    intent.evidenceDigest = plan.hash;
    const command = buildNativeEpisodeMonitoring(intent, before);
    assert.equal(command?.state, "ready");
    assert.deepEqual(
      command.payload.episodeIds,
      [...targets.map((t) => t.id)].sort((a, b) => a - b),
    );
    const reply = await api("episode/monitor", "PUT", command.payload, 202);
    assert.equal(
      projectNativeEpisodeMonitoringAcceptance(intent, before, 202, reply)
        .state,
      "reported",
    );
    const after = (await observe()).evidence;
    assert.equal(
      verifyEpisodeMonitoringObservation(intent, before, after).state,
      "change-observed",
      "Independent reads must agree exactly with requested episode flags and preserve all other evidence",
    );
    return after;
  }
  const added = await change(initial.evidence, "add-only", [1, 2]);
  assert.deepEqual(
    added.episodes
      .filter((e) => e.monitored)
      .map((e) => e.seasonNumber)
      .sort((a, b) => a - b),
    [1, 2],
  );
  const specials = await change(added, "add-only", [0]);
  assert.deepEqual(
    specials.episodes
      .filter((e) => e.monitored)
      .map((e) => e.seasonNumber)
      .sort((a, b) => a - b),
    [0, 1, 2],
  );
  const removed = await change(specials, "remove-only", [1]);
  assert.deepEqual(
    removed.episodes
      .filter((e) => e.monitored)
      .map((e) => e.seasonNumber)
      .sort((a, b) => a - b),
    [0, 2],
  );
  assert.deepEqual(removed.series, initial.evidence.series);
  process.stdout.write(
    "Pinned Sonarr native proof: exact additive and removal episode flags, S00 explicit, unchanged seasons/future/file state.\n",
  );
}
