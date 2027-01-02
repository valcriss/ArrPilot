import process from "node:process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const out = process.argv[2];
assert.ok(out);
const all = [];
for (const movies of [5000, 10000]) {
  const modes =
    movies === 5000
      ? ["fresh", "warmed-cache", "mixed-fresh"]
      : ["fresh", "warmed-cache"];
  for (const mode of modes)
    for (const repetition of [1, 2, 3]) {
      const value = JSON.parse(
        readFileSync(
          join(out, `reference-movie-${movies}-${mode}-${repetition}.json`),
          "utf8",
        ),
      );
      assert.equal(value.reference.activeUsers, 5);
      assert.equal(value.reference.fixtureProcess, "external-driver");
      assert.equal(
        value.reference.episodePopulation,
        movies === 5000 ? 50000 : 0,
      );
      assert.equal(value.reference.separateReferenceMode, mode);
      assert.equal(value.negativeControls.unconsented, "refused-zero-upstream");
      assert.equal(value.negativeControls.revoked, "refused-zero-upstream");
      if (movies === 5000)
        assert.equal(
          value.negativeControls.crossUserEpisodeRef,
          "refused-zero-upstream",
        );
      assert.deepEqual(
        value.profiles.map((p) => p.mode),
        [mode],
      );
      all.push({ movies, mode, repetition, value });
    }
}
const startups = [];
for (const repetition of [1, 2, 3]) {
  const value = JSON.parse(
    readFileSync(join(out, `reference-startup-${repetition}.json`), "utf8"),
  );
  assert.equal(value.format, "arrpilot-installed-startup-benchmark-v1");
  assert.equal(value.noMigrationVerified, true);
  assert.equal(value.readyQualification, "not-assessed-503");
  assert.equal(value.samples.length, 1);
  assert.equal(value.samples[0].readyStatus, 503);
  startups.push(value.samples[0]);
}
const startupLimitsVerified = startups.every(
  (s) =>
    s.limits?.enforced &&
    s.limits.cpuQuota === 2 &&
    s.limits.memoryMaxBytes === 512 * 1024 * 1024 &&
    s.limits.swapMaxBytes === 0,
);
const limitsVerified = all.every(
  ({ value }) =>
    value.reference.limits?.enforced === true &&
    value.reference.limits.cpuQuota === 2 &&
    value.reference.limits.memoryMaxBytes === 512 * 1024 * 1024 &&
    value.reference.limits.swapMaxBytes === 0,
);
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const modes = [];
for (const movies of [5000, 10000]) {
  for (const mode of movies === 5000
    ? ["fresh", "warmed-cache", "mixed-fresh"]
    : ["fresh", "warmed-cache"]) {
    const group = all
      .filter((row) => row.movies === movies && row.mode === mode)
      .map((row) => row.value.profiles[0]);
    assert.equal(group.length, 3);
    const perOperation = (key, target) => {
      const observations = group.map((p) => p[key]);
      if (observations.some((o) => !o || o.samples < 20))
        return {
          targetMs: target,
          assessment: "insufficient-samples-per-repetition",
          samples: observations.map((o) => o?.samples ?? 0),
        };
      const p95 = observations.map((o) => o.p95Ms);
      return {
        targetMs: target,
        assessment: limitsVerified
          ? Math.max(...p95) < target
            ? "target-met-all-repetitions"
            : "target-not-met-all-repetitions"
          : "unconstrained-local-observation",
        samples: observations.map((o) => o.samples),
        p95Ms: {
          min: Math.min(...p95),
          median: median(p95),
          max: Math.max(...p95),
        },
      };
    };
    const rss = group.map((p) => p.listener.peakRssMiB);
    modes.push({
      movies,
      mode,
      actors: 5,
      listenerPeakRssMiB: {
        min: Math.min(...rss),
        median: median(rss),
        max: Math.max(...rss),
      },
      routineRssTargetMiB: 300,
      rssAssessment: limitsVerified
        ? Math.max(...rss) < 300
          ? "target-met-all-repetitions"
          : "target-not-met-all-repetitions"
        : "unconstrained-local-observation",
      movie: perOperation("movie", mode === "warmed-cache" ? 100 : 500),
      ...(mode === "mixed-fresh"
        ? {
            sonarrSeriesAndEpisode: perOperation("sonarrSeriesAndEpisode", 500),
          }
        : {}),
    });
  }
}
process.stdout.write(
  JSON.stringify(
    {
      format: "arrpilot-reference-catalogue-summary-v1",
      limitsVerified,
      qualification:
        "synthetic fixture only; no installed runtime startup, real Arr/client or user-load claim",
      idleListenerRssMiB: all.map(({ value }) => value.idleListenerRssMiB),
      idleTargetMiB: 150,
      installedStartup: {
        qualification:
          "live only; readiness deliberately unassessed (503); no migrations in timer",
        limitsVerified: startupLimitsVerified,
        targetMs: 15000,
        startupMs: {
          min: Math.min(...startups.map((s) => s.startupMs)),
          median: median(startups.map((s) => s.startupMs)),
          max: Math.max(...startups.map((s) => s.startupMs)),
        },
        rssMiB: startups.map((s) => s.rssMiB),
        assessment: startupLimitsVerified
          ? Math.max(...startups.map((s) => s.startupMs)) < 15000
            ? "target-met-all-repetitions"
            : "target-not-met-all-repetitions"
          : "unconstrained-local-observation",
      },

      modes,
    },
    null,
    2,
  ) + "\n",
);
