/** Disposable native database fixture only. Never used by product runtime.
 * Reads the actual native profile first, then seeds two declared file models
 * after the isolated native process has stopped. No media file is created.
 * The proof relaunches the actual binary and allows only exact native GETs. */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:https";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import process from "node:process";
import {
  createVerifiedPersistentMonitoringRuleReader,
  createVerifiedPrivateWebCatalogue,
  createVerifiedPrivateSonarrMonitoringSampleReader,
} from "../dist/application/verified-arr-status.js";
import {
  projectPrivateMonitoringSummary,
  privateMonitoringSummaryOutput,
} from "../dist/application/private-monitoring-summary.js";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import {
  prepareMonitoringRule,
  evaluateMonitoringRule,
} from "../dist/application/monitoring-rule-contract.js";

const address = "192.168.249.17";
async function assertDisposable(kind, data) {
  assert.ok(process.getuid() > 0);
  assert.match(
    data,
    new RegExp("/arrpilot-native-" + kind + "-addition-[^/]+/appdata$", "u"),
  );
  const net = await readFile("/proc/net/dev", "utf8");
  assert.deepEqual(
    net
      .split("\n")
      .slice(2)
      .map((line) => line.split(":")[0].trim())
      .filter(Boolean),
    ["lo"],
  );
  assert.doesNotMatch(
    await readFile("/proc/net/route", "utf8"),
    /^\S+\s+00000000\s/mu,
  );
}
function nativeRanks(profile) {
  assert.ok(Array.isArray(profile.items));
  return profile.items.flatMap((item) => {
    if (!item.allowed) return [];
    const children =
      Array.isArray(item.items) && item.items.length ? item.items : [item];
    const quality = children.find(
      (x) => Number.isSafeInteger(x.quality?.id) && x.quality.id > 0,
    )?.quality.id;
    if (!quality) return [];
    const id =
      children !== undefined && item.items?.length ? item.id : item.quality?.id;
    assert.ok(Number.isSafeInteger(id) && id > 0);
    return [{ quality, id }];
  });
}
function insertFile(db, table, fields, required) {
  const columns = new Set(
    db
      .prepare("PRAGMA table_info(" + table + ")")
      .all()
      .map((row) => row.name),
  );
  for (const key of required)
    assert.ok(columns.has(key), "Missing declared file fixture column " + key);
  const names = Object.keys(fields).filter((key) => columns.has(key));
  const result = db
    .prepare(
      "INSERT INTO " +
        table +
        " (" +
        names.join(",") +
        ") VALUES (" +
        names.map(() => "?").join(",") +
        ")",
    )
    .run(...names.map((key) => fields[key]));
  assert.equal(result.changes, 1);
  return Number(result.lastInsertRowid);
}
export async function seedNativeMonitoringCutoff({
  kind,
  data,
  profile,
  targets,
}) {
  await assertDisposable(kind, data);
  assert.equal(targets.length, 2);
  const ranks = nativeRanks(profile);
  assert.ok(ranks.length >= 2, "Native profile needs two allowed ranks");
  const lower = ranks[0],
    upper = ranks.at(-1);
  assert.notEqual(lower.id, upper.id);
  assert.notEqual(lower.quality, upper.quality);
  const db = new DatabaseSync(join(data, kind + ".db"));
  try {
    db.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    assert.equal(
      db
        .prepare(
          "UPDATE QualityProfiles SET Cutoff=?,UpgradeAllowed=0 WHERE Id=?",
        )
        .run(upper.id, profile.id).changes,
      1,
    );
    const files = [];
    for (const [index, target] of targets.entries()) {
      const quality = index === 0 ? lower.quality : upper.quality;
      const filename = "arrpilot-cutoff-fixture-" + index + ".mkv";
      const fields = {
        RelativePath: filename,
        Path: join(data, filename),
        Quality: JSON.stringify({ quality, revision: { version: 1, real: 0 } }),
        Size: 1000000 + index,
        DateAdded: "2024-01-03T00:00:00Z",
        Languages: "[]",
        IndexerFlags: 0,
      };
      if (kind === "radarr") {
        const row = db
          .prepare(
            "SELECT QualityProfileId AS profileId,MovieFileId AS fileId FROM Movies WHERE Id=?",
          )
          .get(target.nativeMovieId);
        assert.equal(row.profileId, profile.id);
        assert.equal(row.fileId, 0);
        const id = insertFile(
          db,
          "MovieFiles",
          { ...fields, MovieId: target.nativeMovieId },
          ["MovieId", "RelativePath", "Quality", "Size", "DateAdded"],
        );
        assert.equal(
          db
            .prepare(
              "UPDATE Movies SET MovieFileId=? WHERE Id=? AND MovieFileId=0",
            )
            .run(id, target.nativeMovieId).changes,
          1,
        );
        files.push({ ...target, fileId: id, quality });
      } else {
        const row = db
          .prepare(
            "SELECT SeriesId AS seriesId,EpisodeFileId AS fileId,SeasonNumber AS season,EpisodeNumber AS episode FROM Episodes WHERE Id=?",
          )
          .get(target.episodeId);
        assert.equal(row.seriesId, target.seriesId);
        assert.equal(row.season, target.seasonNumber);
        assert.equal(row.episode, target.episodeNumber);
        assert.equal(row.fileId, 0);
        assert.equal(
          db
            .prepare(
              "SELECT QualityProfileId AS profileId FROM Series WHERE Id=?",
            )
            .get(target.seriesId).profileId,
          profile.id,
        );
        const id = insertFile(
          db,
          "EpisodeFiles",
          {
            ...fields,
            SeriesId: target.seriesId,
            SeasonNumber: target.seasonNumber,
            MediaInfo: JSON.stringify({
              width: 1920,
              height: 1080,
              audioLanguages: [],
              subtitles: [],
            }),
          },
          [
            "SeriesId",
            "RelativePath",
            "Quality",
            "Size",
            "DateAdded",
            "MediaInfo",
          ],
        );
        assert.equal(
          db
            .prepare(
              "UPDATE Episodes SET EpisodeFileId=? WHERE Id=? AND EpisodeFileId=0",
            )
            .run(id, target.episodeId).changes,
          1,
        );
        files.push({ ...target, fileId: id, quality });
      }
    }
    db.exec("COMMIT");
    return { kind, profileId: profile.id, cutoffId: upper.id, files };
  } finally {
    if (db.isTransaction) db.exec("ROLLBACK");
    db.close();
  }
}
export async function verifyNativeMonitoringCutoff({
  seed,
  api,
  apiKey,
  key,
  cert,
  ca,
  identity,
}) {
  const { kind, profileId, cutoffId, files } = seed,
    radarr = kind === "radarr";
  const paths = new Set([
    "system/status",
    "qualityprofile",
    radarr ? "movie" : "series",
  ]);
  for (const f of files) {
    if (radarr) {
      paths.add("movie?tmdbId=" + f.tmdbId);
      paths.add("moviefile/" + f.fileId);
    } else {
      paths.add("series/" + f.seriesId);
      paths.add("episode?seriesId=" + f.seriesId);
      paths.add("episodefile/" + f.fileId);
    }
  }
  const seen = [];
  const server = createServer({ key, cert }, (req, res) => {
    void (async () => {
      if (
        req.method !== "GET" ||
        req.headers.host !== identity + ":" + server.address().port ||
        req.headers["x-api-key"] !== apiKey ||
        !req.url?.startsWith("/compat/api/v3/")
      ) {
        res.writeHead(403).end();
        return;
      }
      const path = req.url.slice("/compat/api/v3/".length);
      if (!paths.has(path)) {
        res.writeHead(403).end();
        return;
      }
      seen.push(path);
      const value = await api(path);
      res
        .writeHead(200, { "Content-Type": "application/json" })
        .end(JSON.stringify(value));
    })().catch(() => {
      if (!res.headersSent && !res.destroyed) res.writeHead(502).end();
      else res.destroy();
    });
  });
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  try {
    const source = "arr-11111111-2222-4333-8444-555555555555",
      baseUrl = "https://" + identity + ":" + server.address().port + "/compat";
    const options = {
      admit: createArrPrivateTargetPolicy([
        { instanceId: source, baseUrl, addresses: [address] },
      ]),
      connect: createLocalVerifiedArrChannel(ca),
      readKey: async (id, signal) =>
        id === source && !signal.aborted ? Buffer.from(apiKey) : null,
    };
    const reader = createVerifiedPersistentMonitoringRuleReader(options);
    const input = {
      kind: radarr ? "Radarr" : "Sonarr",
      instanceId: source,
      storedBaseUrl: baseUrl,
      addresses: [address],
    };
    const binding = {
      source,
      activationId: randomUUID(),
      writeEpoch: randomUUID(),
      revision: "a".repeat(64),
    };
    const t = Date.now(),
      fence = "b".repeat(64);
    async function read(file, expected) {
      const target = radarr
        ? {
            kind: "radarr-movie",
            nativeMovieId: file.nativeMovieId,
            tmdbId: file.tmdbId,
          }
        : {
            kind: "sonarr-series",
            seriesId: file.seriesId,
            tvdbId: file.tvdbId,
          };
      const condition = radarr
        ? { kind: "movie-profile-cutoff" }
        : {
            kind: "episode-profile-cutoff",
            positions: [
              {
                seasonNumber: file.seasonNumber,
                episodeNumber: file.episodeNumber,
              },
            ],
            includeSpecials: file.seasonNumber === 0,
          };
      const draft = {
        ruleId: randomUUID(),
        creatorId: "native-fixture",
        channel: "web",
        ...binding,
        target,
        reviewedAtMs: t,
        startAtMs: t + 60000,
        desiredMonitored: !file.monitored,
        finalPolicy: { kind: "condition", condition, pollMs: 900000 },
      };
      const result = await reader(
        input,
        {
          signal: globalThis.AbortSignal.timeout(25000),
          canContinue: async () => true,
        },
        draft,
        fence,
      );
      assert.ok(
        result.observation && result.qualityTarget,
        "Native selected profile, file pointer and configured cutoff must be observed",
      );
      assert.deepEqual(result.qualityTarget, {
        profileId,
        cutoffId,
        cutoffResolved: true,
        basis: "configured-quality-order",
        state: expected,
        customFormatsEvaluated: false,
        diskEvidence: "not-checked",
      });
      assert.equal(result.observation.condition, expected);
      if (radarr)
        assert.equal(result.evidence.nativeMovieId, file.nativeMovieId);
      else
        assert.equal(
          result.evidence.episodes.find((e) => e.id === file.episodeId)
            ?.episodeFileId,
          file.fileId,
        );
      const prepared = prepareMonitoringRule(draft, result.observation);
      assert.equal(prepared.state, "review-required");
      const decision = evaluateMonitoringRule(
        prepared.rule,
        { phase: "start", nextCheckMs: draft.startAtMs },
        result.observation,
        draft.startAtMs,
        "authorized",
      );
      assert.equal(
        decision.state,
        expected === "satisfied" ? "suspend" : "ready",
      );
      if (expected === "satisfied")
        assert.equal(decision.reason, "condition-satisfied");
      return result;
    }
    await read(files[0], "not-satisfied");
    await read(files[1], "satisfied");
    assert.equal(seen.filter((x) => x === "qualityprofile").length, 4);
    for (const f of files)
      assert.ok(
        seen.includes((radarr ? "moviefile/" : "episodefile/") + f.fileId),
      );
    // Actual pinned synthetic binary, read-only catalogue and parent sample.
    // Compare the projection with independent raw native responses, not a
    // mock catalogue or a claimed physical file check.
    const permit = {
      signal: globalThis.AbortSignal.timeout(25000),
      canContinue: async () => true,
    };
    const catalogue = await createVerifiedPrivateWebCatalogue(options)(
      input,
      permit,
    );
    assert.ok(catalogue && catalogue.kind === kind);
    const rawCatalogue = await api(radarr ? "movie" : "series");
    const seriesSamples = radarr
      ? []
      : [
          ...new Map(
            files.map((f) => [
              f.seriesId,
              { seriesId: f.seriesId, tvdbId: f.tvdbId },
            ]),
          ).values(),
        ];
    const samples = [];
    let totalObserved = 0,
      configured = 0,
      effective = 0,
      futureAll = 0,
      futureNone = 0,
      futureUnknown = 0;
    for (const s of seriesSamples) {
      const rawSeries = await api("series/" + s.seriesId),
        rawEpisodes = await api("episode?seriesId=" + s.seriesId);
      assert.equal(rawSeries.tvdbId, s.tvdbId);
      const sample = await createVerifiedPrivateSonarrMonitoringSampleReader(
        options,
      )(input, permit, s.seriesId, s.tvdbId);
      assert.ok(sample);
      assert.equal(sample.beforeMonitored, rawSeries.monitored);
      assert.equal(sample.afterMonitored, rawSeries.monitored);
      assert.equal(sample.episodes.length, rawEpisodes.length);
      assert.deepEqual(
        sample.episodes.map((e) => e.episodeId).sort((a, b) => a - b),
        rawEpisodes.map((e) => e.id).sort((a, b) => a - b),
      );
      totalObserved += rawEpisodes.length;
      configured += rawEpisodes.filter((e) => e.monitored === true).length;
      effective += rawEpisodes.filter(
        (e) => e.monitored === true && rawSeries.monitored === true,
      ).length;
      if (rawSeries.monitorNewItems === "all") futureAll++;
      else if (rawSeries.monitorNewItems === "none") futureNone++;
      else futureUnknown++;
      samples.push(sample);
    }
    const overview = projectPrivateMonitoringSummary(
      { source, kind, seriesSamples },
      catalogue,
      samples,
      Date.now(),
    );
    assert.ok(privateMonitoringSummaryOutput.safeParse(overview).success);
    assert.equal(overview.state, "observed");
    assert.deepEqual(overview.copies, {
      total: rawCatalogue.length,
      monitored: rawCatalogue.filter((r) => r.monitored === true).length,
      unmonitored: rawCatalogue.filter((r) => r.monitored === false).length,
    });
    if (!radarr) {
      assert.equal(overview.episodes.verified, seriesSamples.length);
      assert.equal(overview.episodes.totalObserved, totalObserved);
      assert.equal(overview.episodes.configured.monitored, configured);
      assert.equal(overview.episodes.effective.monitored, effective);
      assert.deepEqual(overview.episodes.futurePolicy, {
        all: futureAll,
        none: futureNone,
        unknown: futureUnknown,
      });
    }
    assert.equal(overview.diskEvidence, "not-checked");
    assert.ok(seen.includes(radarr ? "movie" : "series"));
    process.stdout.write(
      "Monitoring overview native proof: complete verified source copy counts, bounded exact parent/episode/parent sample for Sonarr, observed configured/effective flags, no file check or write.\n",
    );
    process.stdout.write(
      "Persistent " +
        (radarr ? "Radarr" : "Sonarr") +
        " quality cutoff native proof: configured order (upgrades disabled), exact declared file below and at cutoff, pinned GET-only, no native command or physical file.\n",
    );
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}
