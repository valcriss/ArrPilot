/** AC-08-04: real SDK/HTTP against synthetic bounded Arr transport.
 * Not a native binary, filesystem or production latency benchmark. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { URL } from "node:url";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import {
  createLocalMcpAdminConsentCatalogue,
  createLocalMcpLibrarySearch,
  createLocalMcpLibraryOverview,
} from "../dist/application/local-mcp-private-arr.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "../dist/http/local-mcp-private-catalogue-endpoint.js";
import {
  libraryAppUri,
  libraryAppMime,
  loadLibraryOverviewApp,
} from "../dist/http/local-mcp-library-app.js";
import { startLocalMcpPrivateCatalogueListener } from "../dist/http/local-mcp-private-catalogue-listener.js";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";

test("SDK library scale: 10,000 films and 50,000 episodes with partial, unknown and revoked sources", async (t) => {
  const radarr = "arr-00000000-0000-0000-0000-000000000001";
  const sonarr = "arr-00000000-0000-0000-0000-000000000002";
  const seeds = new Map([
    [
      radarr,
      { kind: "radarr", identity: "synthetic-radarr.invalid", port: 9444 },
    ],
    [
      sonarr,
      { kind: "sonarr", identity: "synthetic-sonarr.invalid", port: 9445 },
    ],
  ]);
  const address = "10.8.4.2";
  const key = randomBytes(32).toString("base64url");
  const digest = createHash("sha256").update(key).digest();
  const revision = "AC-08-04-synthetic-v1";
  for (const seed of seeds.values())
    seed.baseUrl = "https://" + seed.identity + ":" + seed.port + "/arr";
  const actors = [
    { accountId: "fixture-owner", sources: [radarr, sonarr] },
    { accountId: "fixture-limited", sources: [radarr] },
  ].map((actor, index) => ({
    ...actor,
    clientId: "fixture-sdk-" + index,
    consentId: "fixture-consent-" + index,
    token: randomBytes(32).toString("base64url"),
  }));
  const tokens = new Map();
  const approval = {
    admit: createArrPrivateTargetPolicy(
      [...seeds].map(([instanceId, { baseUrl }]) => ({
        instanceId,
        baseUrl,
        addresses: [address],
      })),
    ),
    find(id) {
      const row = seeds.get(id);
      return row
        ? {
            draftId: id,
            baseUrl: row.baseUrl,
            address,
            keySha256: digest.toString("hex"),
          }
        : null;
    },
  };
  const bindingMatches = (owner, id, url, candidate) =>
    actors.some(
      (actor) => actor.accountId === owner && actor.sources.includes(id),
    ) &&
    seeds.get(id)?.baseUrl === url &&
    digest.equals(candidate);
  const store = {
    async readPrivateArrDraftBinding(owner, id, url, candidate) {
      return bindingMatches(owner, id, url, candidate)
        ? { id, kind: seeds.get(id).kind, baseUrl: url, revision }
        : null;
    },
    async readApprovedArrDraftKey(
      owner,
      id,
      url,
      candidate,
      open,
      currentRevision,
    ) {
      assert.equal(typeof open, "function");
      return bindingMatches(owner, id, url, candidate) &&
        currentRevision === revision
        ? Buffer.from(key)
        : null;
    },
  };
  const movies = Buffer.from(
    JSON.stringify(
      Array.from({ length: 10_000 }, (_, i) => ({
        id: i + 1,
        tmdbId: i + 1,
        title: "Synthetic film " + String(i + 1).padStart(5, "0"),
        year: 2026,
        ...(i < 7000 ? { runtime: 100 } : {}),
        monitored: true,
        hasFile: i % 2 === 0,
        ...([0, 2, 4].includes(i)
          ? {
              qualityProfileId: 1,
              movieFileId: 1001 + i,
              movieFile: {
                id: 1001 + i,
                movieId: i === 4 ? 99999 : i + 1,
                quality: { quality: { id: i === 2 ? 7 : 6 } },
                customFormats:
                  i === 2
                    ? []
                    : [{ id: 17, name: "private label" }, { id: 22 }],
                customFormatScore: i === 2 ? 0 : -5,
                mediaInfo: {
                  videoCodec: "HEVC",
                  videoDynamicRangeType: "HDR10",
                  audioStreams:
                    i === 2
                      ? [
                          { codec: "DTS", language: "eng", channels: 5.1 },
                          { codec: "AAC", language: "fra", channels: 2 },
                        ]
                      : [{ codec: "DTS", language: "fra", channels: 5.1 }],
                  subtitleStreams: [{ language: "fra" }],
                },
              },
            }
          : {}),
      })),
    ),
  );
  const series = Array.from({ length: 50 }, (_, i) => ({
    id: i + 1,
    tvdbId: i + 1,
    title: "Synthetic series " + String(i + 1).padStart(2, "0"),
    year: 2026,
    ...(i % 5 === 0 ? {} : { runtime: 42 }),
    monitored: true,
    ...(i % 5 === 0
      ? {}
      : {
          statistics: { episodeFileCount: 400, totalEpisodeCount: 1000 },
          seasons: Array.from({ length: 10 }, (_, n) => ({
            seasonNumber: n + 1,
          })),
        }),
  }));
  let sonarrUnavailable = false;
  let changedProfile = false;
  const hits = { film: 0, series: 0, status: 0, episodes: 0, profiles: 0 };
  const seenEpisodes = new Set();
  const connect = async ({ identity, port }) => {
    const seed = [...seeds.values()].find((row) => row.identity === identity);
    assert.ok(seed);
    assert.equal(port, seed.port);
    const isSonarr = seed.kind === "sonarr";
    return {
      peer: () => ({
        address,
        port,
        tls: { identity, authorized: true, protocol: "TLSv1.3" },
      }),
      close: () => undefined,
      async exchange(request, limit, signal) {
        assert.equal(request.method, "GET");
        signal.throwIfAborted();
        let data;
        if (request.path === "/arr/api/v3/system/status") {
          hits.status++;
          if (isSonarr && sonarrUnavailable)
            return {
              status: 503,
              contentType: "application/json",
              body: Buffer.from("{}"),
            };
          data = {
            appName: isSonarr ? "Sonarr" : "Radarr",
            version: isSonarr ? "4.0.17.2952" : "7.0.3.10918",
          };
        } else if (!isSonarr && request.path === "/arr/api/v3/qualityprofile") {
          hits.profiles++;
          const cutoff = changedProfile && hits.profiles % 2 === 0 ? 2 : 1;
          data = [
            {
              id: 1,
              name: "Synthetic profile",
              upgradeAllowed: true,
              cutoff,
              items: [1, 2].map((id) => ({
                quality: { id, name: "Synthetic " + id },
                allowed: true,
                items: [],
              })),
            },
          ];
        } else if (isSonarr && request.path === "/arr/api/v3/series") {
          hits.series++;
          data = series;
        } else {
          assert.equal(isSonarr, true);
          const match =
            /^\/arr\/api\/v3\/episode\?seriesId=([1-9][0-9]*)(?:&includeEpisodeFile=true)?$/u.exec(
              request.path,
            );
          assert.ok(match);
          const seriesId = Number(match[1]);
          assert.ok(series.some((row) => row.id === seriesId));
          hits.episodes++;
          seenEpisodes.add(seriesId);
          data = Array.from({ length: 1000 }, (_, i) => ({
            id: (seriesId - 1) * 1000 + i + 1,
            seriesId,
            seasonNumber: Math.floor(i / 100) + 1,
            episodeNumber: (i % 100) + 1,
            title: "Synthetic episode " + (i + 1),
            monitored: true,
            ...(i % 5 === 0 ? {} : { hasFile: i % 2 === 0 }),
            ...(request.path.endsWith("&includeEpisodeFile=true") &&
            [2, 4, 6].includes(i)
              ? {
                  episodeFileId: 9000 + i,
                  episodeFile: {
                    id: 9000 + i,
                    seriesId: i === 4 ? seriesId + 1 : seriesId,
                    size: 123456,
                    mediaInfo:
                      i === 6
                        ? {
                            resolution: "1920x1080",
                            videoCodec: "HEVC",
                            videoDynamicRangeType: "HDR10",
                            audioCodec: "DTS",
                            audioChannels: 5.1,
                            audioStreamCount: 2,
                            audioLanguages: "fra/eng",
                            subtitles: "fra",
                          }
                        : {
                            resolution: "1920x1080",
                            videoCodec: "HEVC",
                            videoDynamicRangeType: "HDR10",
                            audioStreams: [
                              { codec: "DTS", language: "fra", channels: 5.1 },
                            ],
                            subtitleStreams: [{ language: "fra" }],
                          },
                    quality: { quality: { id: 5 } },
                    customFormats: [{ id: 17, name: "private episode format" }],
                    customFormatScore: -5,
                    path: "/private/episode-file",
                  },
                }
              : {}),
            airDateUtc: "2020-01-01T00:00:00Z",
          }));
        }
        const body = Buffer.from(JSON.stringify(data));
        assert.ok(body.byteLength <= limit);
        return { status: 200, contentType: "application/json", body };
      },
      async exchangeMovieStream(request, signal, receive) {
        assert.equal(isSonarr, false);
        assert.equal(request.method, "GET");
        assert.equal(request.path, "/arr/api/v3/movie");
        hits.film++;
        return receive(
          (async function* () {
            for (let i = 0; i < movies.length; i += 16384) {
              signal.throwIfAborted();
              yield movies.subarray(i, Math.min(i + 16384, movies.length));
            }
          })(),
          "application/json",
        );
      },
    };
  };
  const inspection = { approval, store, connect, openEnvelope: () => null };
  const revalidate = async ({ token }) => tokens.get(token) ?? null;
  const catalogue = createLocalMcpAdminConsentCatalogue(
    inspection,
    [radarr, sonarr],
    revalidate,
    true,
  );
  const listener = await startLocalMcpPrivateCatalogueListener(
    (resourceOrigin) => {
      for (const actor of actors)
        tokens.set(actor.token, {
          token: actor.token,
          clientId: actor.clientId,
          resource: new URL("/mcp", resourceOrigin),
          scopes: ["library:read"],
          expiresAt: Math.floor(Date.now() / 1000) + 300,
          extra: { accountId: actor.accountId, consentId: actor.consentId },
        });
      return createLocalMcpPrivateCatalogueEndpoint({
        resourceOrigin,
        issuer: resourceOrigin,
        verifier: {
          async verifyAccessToken(token) {
            const auth = tokens.get(token);
            if (!auth)
              throw new OAuthError(
                OAuthErrorCode.InvalidToken,
                "Invalid synthetic token",
              );
            return auth;
          },
        },
        readPage: catalogue.readPage,
        readEpisodes: catalogue.readPage.readEpisodes,
        libraryOverview: createLocalMcpLibraryOverview(inspection, {
          readConsent: catalogue.consent.read,
          revalidate,
        }),
        librarySearch: createLocalMcpLibrarySearch(inspection, {
          readConsent: catalogue.consent.read,
          revalidate,
        }),
      });
    },
  );
  const clients = [];
  t.after(async () => {
    await Promise.all(clients.map((client) => client.close()));
    catalogue.consent.close();
    await listener.close();
    digest.fill(0);
  });
  for (const actor of actors) {
    assert.equal(
      await catalogue.consent.activate({
        id: actor.consentId,
        accountId: actor.accountId,
        clientId: actor.clientId,
        sources: actor.sources,
        stillSignedIn: async () => true,
      }),
      true,
    );
    const client = new Client({ name: actor.clientId, version: "1.0.0" });
    clients.push(client);
    await client.connect(
      new StreamableHTTPClientTransport(new URL("/mcp", listener.origin), {
        authProvider: { token: async () => actor.token },
      }),
    );
  }
  const [owner, limited] = clients;
  const call = (client, name, args) =>
    client.callTool({ name, arguments: args });
  const successful = async (client, name, args) => {
    const result = await call(client, name, args);
    assert.notEqual(result.isError, true, JSON.stringify(result.content));
    assert.ok(!JSON.stringify(result).includes(key));
    assert.ok(result.structuredContent);
    return result.structuredContent;
  };
  const appAsset = loadLibraryOverviewApp();
  const tools = (await owner.listTools()).tools;
  const summaryTool = tools.find((t) => t.name === "get_library_summary");
  const duplicatesTool = tools.find((t) => t.name === "get_library_duplicates");
  assert.ok(summaryTool && duplicatesTool);
  assert.equal(duplicatesTool._meta?.ui?.resourceUri, undefined);
  const beforeAppRead = { ...hits };
  if (appAsset) {
    assert.equal(summaryTool._meta?.ui?.resourceUri, libraryAppUri);
    assert.equal(summaryTool._meta?.["ui/resourceUri"], libraryAppUri);
    assert.equal(summaryTool.annotations?.readOnlyHint, true);
    const listed = (await owner.listResources()).resources.find(
      (r) => r.uri === libraryAppUri,
    );
    assert.equal(listed.mimeType, libraryAppMime);
    const appResult = await owner.readResource({ uri: libraryAppUri });
    assert.equal(appResult.contents[0].mimeType, libraryAppMime);
    assert.equal(appResult.contents[0].text, appAsset);
    assert.deepEqual(appResult.contents[0]._meta.ui.csp, {
      connectDomains: [],
      resourceDomains: [],
      frameDomains: [],
      baseUriDomains: [],
    });
    assert.ok(!JSON.stringify(appResult).includes(key));
  } else {
    assert.equal(summaryTool._meta?.ui?.resourceUri, undefined);
    assert.ok(
      !(await owner.listResources()).resources.some(
        (r) => r.uri === libraryAppUri,
      ),
    );
  }
  assert.deepEqual(hits, beforeAppRead);
  const beforeResourceListing = { ...hits };
  const resourceTemplates = await owner.listResourceTemplates();
  assert.ok(
    resourceTemplates.resourceTemplates.some(
      (e) => e.uriTemplate === "arrpilot://library/summary/{source}",
    ),
  );
  assert.ok(
    resourceTemplates.resourceTemplates.some(
      (e) => e.uriTemplate === "arrpilot://quality/summary/{source}",
    ),
  );
  assert.deepEqual(hits, beforeResourceListing);
  const summaryUri = "arrpilot://library/summary/" + radarr;
  const dynamicSummary = await owner.readResource({ uri: summaryUri });
  assert.equal(dynamicSummary.contents[0].uri, summaryUri);
  const summary = JSON.parse(dynamicSummary.contents[0].text);
  assert.equal(summary.sources[0].source, radarr);
  assert.equal(summary.sources[0].copies, 10000);
  assert.ok(!JSON.stringify(dynamicSummary).includes(key));
  const beforeDeniedResource = { ...hits };
  await assert.rejects(
    limited.readResource({ uri: "arrpilot://quality/summary/" + sonarr }),
  );
  await assert.rejects(owner.readResource({ uri: summaryUri + "?page=2" }));
  assert.deepEqual(hits, beforeDeniedResource);
  const metrics = await successful(owner, "get_library_statistics", {
    sources: [radarr, sonarr],
  });
  assert.equal(metrics.partial, false);
  assert.equal(metrics.physicalStorageTotal, null);
  assert.equal(metrics.sources.length, 2);
  const movieStats = metrics.sources.find(
    (s) => s.source === radarr,
  ).statistics;
  assert.equal(movieStats.titles, 10000);
  assert.equal(movieStats.runtime.unknownTitles, 3000);
  assert.equal(
    movieStats.runtime.buckets.find((b) => b.band === "91-120").count,
    7000,
  );
  assert.deepEqual(movieStats.technical.videoCodecs.buckets, [
    { value: "hevc", count: 2 },
  ]);
  assert.equal(movieStats.technical.videoCodecs.unknownFiles, 4998);
  assert.equal(
    movieStats.technical.audioLanguages.buckets.find((b) => b.value === "fra")
      .count,
    2,
  );
  assert.equal(
    movieStats.technical.audioLanguages.buckets.find((b) => b.value === "eng")
      .count,
    1,
  );
  assert.deepEqual(movieStats.quality.qualityIds.buckets, [
    { id: 6, count: 1 },
    { id: 7, count: 1 },
  ]);
  assert.deepEqual(movieStats.quality.customFormatIds.buckets, [
    { id: 17, count: 1 },
    { id: 22, count: 1 },
  ]);
  assert.deepEqual(movieStats.quality.scoreSigns, {
    negative: 1,
    zero: 1,
    positive: 0,
    unknown: 4998,
  });
  assert.equal(movieStats.quality.customFormatIds.emptyFiles, 1);
  const qualitySearch = await successful(owner, "search_library", {
    sources: [radarr],
    filters: {
      fileQualityId: 6,
      customFormatId: 17,
      minCustomFormatScore: -5,
      maxCustomFormatScore: 0,
    },
  });
  assert.equal(qualitySearch.total, 1);
  assert.deepEqual(qualitySearch.rows[0].fileQualityMetadata, {
    qualityId: 6,
    customFormatIds: [17, 22],
    customFormatScore: -5,
  });
  assert.equal(qualitySearch.sources[0].unknownFilter, 4998);
  const beforeForeignQuality = { ...hits };
  assert.equal(
    (
      await call(owner, "search_library", {
        sources: [radarr, sonarr],
        filters: { customFormatId: 17 },
      })
    ).isError,
    true,
  );
  assert.deepEqual(hits, beforeForeignQuality);
  const seriesStats = metrics.sources.find(
    (s) => s.source === sonarr,
  ).statistics;
  assert.equal(seriesStats.runtime.unknownTitles, 10);
  assert.deepEqual(seriesStats.seriesStructure.seasonDeclarations, {
    knownSeries: 40,
    unknownSeries: 10,
    declaredCount: "400",
    seriesWithSpecials: 0,
  });
  assert.deepEqual(seriesStats.seriesStructure.episodeDeclarations, {
    knownSeries: 40,
    unknownSeries: 10,
    declaredCount: "40000",
  });
  assert.deepEqual(seriesStats.seriesStructure.declaredCoverage, {
    equal: 0,
    below: 40,
    empty: 0,
    unknown: 10,
  });
  assert.equal(hits.episodes, 0);
  const beforeDeniedMetrics = { ...hits };
  const deniedMetrics = await call(limited, "get_library_statistics", {
    sources: [sonarr],
  });
  assert.equal(deniedMetrics.isError, true);
  assert.deepEqual(hits, beforeDeniedMetrics);
  const query = { sources: [radarr, sonarr], pageSize: 100 };
  const first = await successful(owner, "search_library", query);
  assert.equal(first.total, 10050);
  assert.equal(first.partial, false);
  assert.equal(first.rows.length, 100);
  assert.ok(first.nextCursor);
  assert.equal(first.physicalFileEvidence, "not-checked");
  const next = await successful(owner, "search_library", {
    ...query,
    cursor: first.nextCursor,
  });
  assert.equal(next.offset, 100);
  assert.ok(
    next.rows.every(
      (row) =>
        !first.rows.some(
          (previous) =>
            previous.source === row.source &&
            previous.nativeId === row.nativeId,
        ),
    ),
  );
  const filtered = await successful(owner, "search_library", {
    ...query,
    filters: { fileState: "reported" },
  });
  assert.equal(filtered.total, 5040);
  assert.equal(filtered.partial, false);
  assert.equal(
    filtered.sources.find((source) => source.source === sonarr).excluded,
    10,
  );
  const unknownCopies = await successful(owner, "search_library", {
    ...query,
    filters: { fileState: "unknown" },
  });
  assert.equal(unknownCopies.total, 10);
  assert.ok(
    unknownCopies.rows.every(
      (row) => row.source === sonarr && row.fileState === "unknown",
    ),
  );
  const structure = await successful(owner, "search_library", {
    ...query,
    filters: { seasonNumber: 2, declaredSeriesCoverage: "below" },
  });
  assert.equal(structure.total, 40);
  assert.equal(structure.partial, true);
  assert.ok(
    structure.rows.every(
      (row) =>
        row.declaredSeriesCoverage === "below" &&
        row.seriesStructure.declaredTotalEpisodes === 1000,
    ),
  );
  assert.equal(
    structure.sources.find((v) => v.source === sonarr).unknownFilter,
    10,
  );
  const unknownCoverage = await successful(owner, "search_library", {
    ...query,
    filters: { declaredSeriesCoverage: "unknown" },
  });
  assert.equal(unknownCoverage.total, 10);
  assert.equal(hits.episodes, 0);
  const exactTechnical = await successful(owner, "search_library", {
    sources: [radarr],
    filters: {
      videoCodec: "hevc",
      dynamicRange: "hdr10",
      audioCodec: "dts",
      audioLanguage: "fra",
      audioChannels: 5.1,
      subtitleLanguage: "fra",
    },
  });
  assert.equal(exactTechnical.total, 1);
  assert.equal(exactTechnical.rows[0].nativeId, 1);
  assert.equal(exactTechnical.partial, true);
  assert.equal(exactTechnical.sources[0].unknownFilter, 4998);
  assert.equal(exactTechnical.sources[0].excluded, 5001);
  const csvExport = await successful(owner, "export_library", {
    sources: [radarr],
    filters: exactTechnical.filters,
    format: "csv",
  });
  assert.equal(csvExport.format, "csv");
  assert.equal(csvExport.rowCount, 1);
  assert.equal(csvExport.total, 1);
  assert.equal(csvExport.partial, true);
  assert.ok(csvExport.csv.includes('"Synthetic film 00001"'));
  assert.ok(!csvExport.csv.includes('"Synthetic film 00003"'));
  assert.equal(hits.profiles, 0);
  const cutoffQuery = { sources: [radarr], filters: { configuredCutoffId: 1 } };
  const stableCutoff = await successful(owner, "search_library", cutoffQuery);
  assert.equal(stableCutoff.total, 3);
  assert.ok(
    stableCutoff.rows.every(
      (row) => row.configuredCutoffId === 1 && row.qualityProfileId === 1,
    ),
  );
  assert.equal(hits.profiles, 2);
  changedProfile = true;
  const unstableCutoff = await successful(owner, "search_library", cutoffQuery);
  assert.equal(unstableCutoff.total, 0);
  assert.equal(unstableCutoff.partial, true);
  assert.equal(unstableCutoff.sources[0].unknownFilter, 10000);
  assert.equal(hits.profiles, 4);
  changedProfile = false;
  const finalFilmPage = await successful(
    owner,
    "read_local_arr_catalogue_page",
    {
      source: radarr,
      extendedRadarr: true,
      page: 500,
    },
  );
  assert.equal(finalFilmPage.totalMatches, 10000);
  assert.equal(finalFilmPage.nextPage, null);
  assert.equal(finalFilmPage.rows.length, 20);
  assert.equal(finalFilmPage.rows.at(-1).title, "Synthetic film 10000");
  const filmQuery = { sources: [radarr], pageSize: 100 };
  const filmFirst = await successful(owner, "search_library", filmQuery);
  assert.ok(filmFirst.nextCursor);
  const deniedBefore = { ...hits };
  assert.equal(
    (
      await call(limited, "search_library", {
        ...filmQuery,
        cursor: filmFirst.nextCursor,
      })
    ).isError,
    true,
  );
  assert.equal((await call(limited, "search_library", query)).isError, true);
  assert.equal(
    (await call(limited, "export_library", { ...query, format: "csv" }))
      .isError,
    true,
  );
  assert.deepEqual(hits, deniedBefore);

  const references = [];
  for (let page = 1; page <= 3; page++) {
    const result = await successful(owner, "read_local_arr_catalogue_page", {
      source: sonarr,
      includeEpisodeRefs: true,
      page,
    });
    assert.equal(result.totalMatches, 50);
    for (const row of result.rows) {
      assert.match(row.episodeRef, /^eps_[A-Za-z0-9_-]{43}$/u);
      references.push(row.episodeRef);
    }
  }
  assert.equal(new Set(references).size, 50);
  let total = 0,
    unknown = 0,
    reported = 0;
  for (const episodeRef of references) {
    const result = await successful(owner, "list_local_sonarr_episodes", {
      source: sonarr,
      episodeRef,
      page: 1,
    });
    assert.equal(result.state, "observed");
    assert.equal(result.totalMatches, 1000);
    assert.equal(result.rows.length, 20);
    assert.equal(result.nextPage, 2);
    assert.equal(result.seasonCoverage.length, 10);
    assert.ok(result.rows.every((row) => row.declaredFile === undefined));
    total += result.seasonCoverage.reduce((sum, row) => sum + row.total, 0);
    unknown += result.seasonCoverage.reduce((sum, row) => sum + row.unknown, 0);
    reported += result.seasonCoverage.reduce(
      (sum, row) => sum + row.reported,
      0,
    );
  }
  assert.deepEqual(
    {
      total,
      unknown,
      reported,
      series: seenEpisodes.size,
      reads: hits.episodes,
    },
    { total: 50_000, unknown: 10_000, reported: 20_000, series: 50, reads: 50 },
  );
  const unknownPage = await successful(owner, "list_local_sonarr_episodes", {
    source: sonarr,
    episodeRef: references[0],
    availability: "unknown",
    page: 10,
    includeDiagnostics: true,
  });
  assert.equal(unknownPage.totalMatches, 200);
  assert.equal(unknownPage.nextPage, null);
  assert.ok(unknownPage.rows.every((row) => row.hasFile === null));
  assert.ok(Number.isSafeInteger(unknownPage.diagnosticsObservedAtMs));
  assert.equal(unknownPage.diagnosticSeasonSummary.length, 10);
  assert.equal(
    unknownPage.diagnosticSeasonSummary.reduce((n, s) => n + s.total, 0),
    1000,
  );
  assert.equal(
    unknownPage.diagnosticSeasonSummary.reduce((n, s) => n + s.fileUnknown, 0),
    200,
  );

  assert.ok(
    unknownPage.rows.every(
      (row) =>
        row.diagnostic.evidenceState === "partial" &&
        row.diagnostic.findings[0].code === "file-unknown" &&
        row.diagnostic.findings[0].certainty === "unknown",
    ),
  );

  const beforeDetails = hits.episodes;
  const filePage = await successful(owner, "list_local_sonarr_episodes", {
    source: sonarr,
    episodeRef: references[0],
    includeFileDetails: true,
    season: 1,
  });
  assert.equal(hits.episodes, beforeDetails + 1);
  assert.deepEqual(
    filePage.rows.find((r) => r.episodeNumber === 3).declaredFile,
    {
      sizeBytes: 123456,
      resolution: "1920x1080",
      technical: {
        videoCodec: "hevc",
        dynamicRange: "hdr10",
        audioTracks: [{ codec: "dts", language: "fra", channels: 5.1 }],
        subtitleLanguages: ["fra"],
      },
      quality: { qualityId: 5, customFormatIds: [17], customFormatScore: -5 },
    },
  );
  assert.equal(
    filePage.rows.find((r) => r.episodeNumber === 5).declaredFile,
    undefined,
  );
  assert.ok(!JSON.stringify(filePage).includes("private episode format"));
  assert.ok(!JSON.stringify(filePage).includes("private/episode-file"));
  const beforeFilter = hits.episodes;
  const episodeFiltered = await successful(
    owner,
    "list_local_sonarr_episodes",
    {
      source: sonarr,
      episodeRef: references[0],
      includeFileDetails: true,
      season: 1,
      fileFilter: {
        videoCodec: "hevc",
        audioCodec: "dts",
        audioLanguage: "fra",
        audioChannels: 5.1,
        customFormatId: 17,
        maxCustomFormatScore: 0,
      },
    },
  );
  assert.equal(hits.episodes, beforeFilter + 1);
  assert.equal(episodeFiltered.totalMatches, 1);
  assert.deepEqual(episodeFiltered.fileFilterSummary, {
    candidates: 100,
    matched: 1,
    excluded: 40,
    unknown: 59,
  });
  assert.deepEqual(
    episodeFiltered.rows.map((r) => r.episodeNumber),
    [3],
  );
  const nativeAudio = await successful(owner, "list_local_sonarr_episodes", {
    source: sonarr,
    episodeRef: references[0],
    includeFileDetails: true,
    includeFileStatistics: true,
    season: 1,
    fileFilter: {
      reportedAudioCodec: "dts",
      reportedAudioChannels: 5.1,
      reportedAudioLanguage: "eng",
      subtitleLanguage: "fra",
    },
  });
  assert.equal(hits.episodes, beforeFilter + 2);
  assert.deepEqual(
    nativeAudio.rows.map((r) => r.episodeNumber),
    [7],
  );
  assert.deepEqual(nativeAudio.rows[0].declaredFile.audioSummary, {
    codec: "dts",
    channels: 5.1,
    streamCount: 2,
    languages: ["fra", "eng"],
  });
  assert.equal(nativeAudio.rows[0].declaredFile.technical.audioTracks, null);
  assert.equal(nativeAudio.fileStatistics.episodes, 1);
  assert.deepEqual(
    nativeAudio.fileStatistics.distributions.reportedAudioLanguages.buckets,
    [
      { value: "eng", count: 1 },
      { value: "fra", count: 1 },
    ],
  );
  assert.equal(
    nativeAudio.fileStatistics.distributions.trackAudioLanguages
      .unknownEpisodes,
    1,
  );
  const invalidFilter = await owner.callTool({
    name: "list_local_sonarr_episodes",
    arguments: {
      source: sonarr,
      episodeRef: references[0],
      fileFilter: { videoCodec: "hevc" },
    },
  });
  assert.equal(invalidFilter.isError, true);
  assert.equal(hits.episodes, beforeFilter + 2);
  const invalidStats = await owner.callTool({
    name: "list_local_sonarr_episodes",
    arguments: {
      source: sonarr,
      episodeRef: references[0],
      includeFileStatistics: true,
    },
  });
  assert.equal(invalidStats.isError, true);
  assert.equal(hits.episodes, beforeFilter + 2);
  sonarrUnavailable = true;
  const partialMetrics = await successful(owner, "get_library_statistics", {
    sources: [radarr, sonarr],
  });
  assert.equal(partialMetrics.partial, true);
  assert.equal(
    partialMetrics.sources.find((s) => s.source === sonarr).state,
    "unavailable",
  );
  assert.equal(
    partialMetrics.sources.find((s) => s.source === sonarr).statistics,
    undefined,
  );
  const partial = await successful(owner, "search_library", query);
  assert.equal(partial.partial, true);
  assert.equal(partial.total, 10000);
  assert.deepEqual(
    partial.sources.find((source) => source.source === sonarr),
    { source: sonarr, state: "unavailable" },
  );
  sonarrUnavailable = false;
  const beforeRevoke = { ...hits };
  assert.equal(
    catalogue.consent.revokeSource(
      actors[0].accountId,
      actors[0].consentId,
      sonarr,
    ),
    true,
  );
  assert.equal(
    (
      await call(owner, "list_local_sonarr_episodes", {
        source: sonarr,
        episodeRef: references[0],
      })
    ).isError,
    true,
  );
  assert.equal((await call(owner, "search_library", query)).isError, true);
  await assert.rejects(
    owner.readResource({ uri: "arrpilot://library/summary/" + sonarr }),
  );
  assert.deepEqual(hits, beforeRevoke);
  assert.deepEqual(hits, beforeRevoke);
  const remaining = await successful(owner, "search_library", {
    sources: [radarr],
    pageSize: 100,
  });
  assert.equal(remaining.total, 10000);
  assert.equal(remaining.partial, false);
});
