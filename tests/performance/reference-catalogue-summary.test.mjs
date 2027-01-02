import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile, readFile, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { referenceLimits } from "../../apps/server/test/reference-cgroup.mjs";
const script = fileURLToPath(
  new URL("./summarize-reference-catalogue.mjs", import.meta.url),
);
test("reference reports require all separate repetitions, do not claim uncapped data, and distinguish low sample counts and target misses", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-reference-summary-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const write = async (limited) => {
    for (const repetition of [1, 2, 3]) {
      await writeFile(
        join(dir, `reference-startup-${repetition}.json`),
        JSON.stringify({
          format: "arrpilot-installed-startup-benchmark-v1",
          noMigrationVerified: true,
          readyQualification: "not-assessed-503",
          samples: [
            {
              readyStatus: 503,
              startupMs: 3100,
              rssMiB: 200,
              limits: {
                enforced: limited,
                cpuQuota: 2,
                memoryMaxBytes: 512 * 1024 * 1024,
                swapMaxBytes: 0,
              },
            },
          ],
        }),
      );
    }

    for (const movies of [5000, 10000])
      for (const mode of movies === 5000
        ? ["fresh", "warmed-cache", "mixed-fresh"]
        : ["fresh", "warmed-cache"])
        for (const repetition of [1, 2, 3]) {
          const value = {
            reference: {
              limits: {
                enforced: limited,
                cpuQuota: 2,
                memoryMaxBytes: 512 * 1024 * 1024,
                swapMaxBytes: 0,
              },
              fixtureProcess: "external-driver",
              episodePopulation: movies === 5000 ? 50000 : 0,
              activeUsers: 5,
              separateReferenceMode: mode,
            },
            negativeControls: {
              unconsented: "refused-zero-upstream",
              revoked: "refused-zero-upstream",
              ...(movies === 5000
                ? { crossUserEpisodeRef: "refused-zero-upstream" }
                : {}),
            },
            idleListenerRssMiB: 120,
            profiles: [
              {
                mode,
                movie: {
                  samples: 25,
                  p95Ms: mode === "warmed-cache" ? 20 : 200,
                },
                sonarrSeriesAndEpisode:
                  mode === "mixed-fresh"
                    ? { samples: repetition === 1 ? 10 : 25, p95Ms: 100 }
                    : null,
                listener: { peakRssMiB: repetition === 3 ? 320 : 250 },
              },
            ],
          };
          await writeFile(
            join(dir, `reference-movie-${movies}-${mode}-${repetition}.json`),
            JSON.stringify(value),
          );
        }
  };
  const read = () =>
    JSON.parse(
      execFileSync(process.execPath, [script, dir], { encoding: "utf8" }),
    );
  await write(false);
  const local = read();
  assert.equal(local.limitsVerified, false);
  assert.equal(
    local.modes[0].movie.assessment,
    "unconstrained-local-observation",
  );
  await write(true);
  const capped = read();
  assert.equal(capped.limitsVerified, true);
  assert.equal(capped.modes[0].movie.assessment, "target-met-all-repetitions");
  assert.equal(capped.modes[0].rssAssessment, "target-not-met-all-repetitions");
  assert.equal(
    capped.modes[2].sonarrSeriesAndEpisode.assessment,
    "insufficient-samples-per-repetition",
  );
  await rm(join(dir, "reference-movie-5000-fresh-2.json"));
  assert.throws(() =>
    execFileSync(process.execPath, [script, dir], { stdio: "pipe" }),
  );
});
test("no reference cap is explicitly unverified and arbitrary cgroup paths are rejected", () => {
  assert.equal(referenceLimits(undefined).enforced, false);
  assert.throws(() => referenceLimits("/sys/fs/cgroup/other"));
});

test("reference wrapper preserves private artifact umask but permits only traversal of disposable root-owned cgroup", async (t) => {
  const wrapper = await readFile(
    new URL("./run-reference-catalogue.sh", import.meta.url),
    "utf8",
  );
  assert.match(wrapper, /^umask 077$/mu);
  assert.match(wrapper, /sudo -n mkdir -m 0711 "\$group"/u);
  assert.match(
    wrapper,
    /for control in cpu\.max memory\.max memory\.swap\.max memory\.current memory\.peak memory\.events; do/u,
  );
  assert.match(wrapper, /test -r "\$group\/\$control"/u);
  assert.doesNotMatch(wrapper, /sudo -n (?:chmod|chown)\b/u);
  assert.match(wrapper, /sudo -n rmdir "\$group"/u);
  // POSIX mkdir -m must override the deliberately private umask.
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-reference-mode-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const directory = join(temp, "group");
  execFileSync("bash", [
    "-ec",
    'umask 077; mkdir -m 0711 "$1"',
    "bash",
    directory,
  ]);
  assert.equal((await stat(directory)).mode & 0o777, 0o711);
});
