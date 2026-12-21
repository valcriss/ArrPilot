/* global AbortController */
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import { readFileSync } from "node:fs";
import {
  createVerifiedPrivateWebCatalogue,
  createVerifiedPrivateSonarrEpisodeReader,
  createVerifiedRadarrStreamProbe,
} from "../../apps/server/dist/application/verified-arr-status.js";
import { projectPrivateMixedCatalogue } from "../../apps/server/dist/application/private-mixed-catalogue.js";
import { createArrPrivateTargetPolicy } from "../../apps/server/dist/network/arr-private-target.js";
import { createLocalVerifiedArrChannel } from "../../apps/server/dist/network/local-verified-arr-channel.js";

import { rehearseNativeCatalogueSdk } from "../../apps/server/test/native-private-catalogue-sdk.mjs";

const { fixtures, authority, mode } = JSON.parse(readFileSync(0, "utf8"));
assert.ok(mode === "full" || mode === "radarr-offline");
const sources = fixtures.map(({ kind, baseUrl, address }, index) => ({
  kind,
  instanceId: "arr-00000000-0000-0000-0000-00000000000" + (index + 1),
  storedBaseUrl: baseUrl,
  addresses: [address],
}));
const [sonarr, radarr] = sources;
const options = {
  admit: createArrPrivateTargetPolicy(
    sources.map(({ instanceId, storedBaseUrl, addresses }) => ({
      instanceId,
      baseUrl: storedBaseUrl,
      addresses,
    })),
  ),
  connect: createLocalVerifiedArrChannel(authority),
  readKey: async (id) =>
    Buffer.from(
      fixtures[sources.findIndex((source) => source.instanceId === id)].key,
    ),
  timeoutMs: 15_000,
};
const permit = (canContinue = async () => true) => ({
  signal: new AbortController().signal,
  canContinue,
});
const catalogue = createVerifiedPrivateWebCatalogue(options);
const filmProbe = createVerifiedRadarrStreamProbe(options);
const [series, movies] = await Promise.all([
  catalogue(sonarr, permit()),
  filmProbe(radarr, permit()),
]);
assert.ok(series?.kind === "sonarr", "Sonarr catalogue was not verified");
const result = projectPrivateMixedCatalogue(
  { seriesPage: 1, filmsPage: 500 },
  { state: "observed", catalogue: series },
  movies.state === "movies-streamed"
    ? {
        state: "observed",
        catalogue: { kind: "radarr", library: { movies: movies.movies } },
      }
    : { state: "unavailable" },
);
assert.equal(result.series.totalMatches, 100);

if (mode === "radarr-offline") {
  assert.equal(result.state, "partial");
  assert.equal(result.films.state, "unavailable");
  console.log(JSON.stringify({ radarrOffline: result.state }));
} else {
  assert.equal(result.state, "observed");
  assert.equal(result.films.totalMatches, 10_000);
  assert.equal(result.films.page, 500);
  assert.equal(result.films.nextPage, null);
  const readEpisodes = createVerifiedPrivateSonarrEpisodeReader(options);
  let rows = 0;
  for (const { id } of series.library.series) {
    const episodes = await readEpisodes(sonarr, permit(), id);
    assert.equal(episodes?.length, 500, "Incomplete verified episode read");
    rows += episodes.length;
  }
  assert.equal(rows, 50_000);
  assert.equal(
    (await catalogue(radarr, permit()))?.state,
    "catalogue-too-large",
  );

  let checks = 0;
  const revoked = await filmProbe(
    radarr,
    permit(async () => ++checks < 4),
  );
  assert.equal(checks, 4, "Permission must be checked after projection");
  assert.equal(revoked.state, "read-denied");
  assert.ok(!("movies" in revoked), "Revoked projection must expose no rows");
  assert.equal(
    await readEpisodes(
      sonarr,
      permit(async () => false),
      series.library.series[0].id,
    ),
    null,
  );
  console.log(
    JSON.stringify(
      await rehearseNativeCatalogueSdk(fixtures[1], radarr, options),
    ),
  );
  console.log(
    JSON.stringify({
      series: 100,
      episodes: rows,
      films: 10_000,
      revoked: revoked.state,
    }),
  );
}
