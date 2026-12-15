import { classifyDemoRadarrNativeQuality } from "../dist/application/demo-radarr-native-rank.js";
import {
  linkDemoRadarrFormatPoints,
  projectDemoRadarrNativeProfiles,
} from "../dist/application/demo-radarr-native-profiles.js";
import { maxDemoEpisodesPerSource } from "@arrpilot/core";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { demoSonarrResponse } from "../dist/application/demo-sonarr-fixture.js";
import { demoRadarrResponse } from "../dist/application/demo-radarr-fixture.js";
import {
  createLocalArrHealthFixture,
  createLocalArrQueueFixture,
  createLocalSonarrHistoryFixture,
  createLocalRadarrHistoryFixture,
  createLocalSonarrFollowupFixture,
  createLocalArrReadFixture,
  createLocalRadarrMovieFileFixture,
  createLocalRadarrCollectionFixture,
  createLocalArrNativeProfileFixture,
  createLocalSonarrEpisodeFixture,
} from "../dist/infrastructure/local-arr-read-fixture.js";
import {
  projectDemoSonarrWorks,
  projectDemoRadarrWorks,
} from "../dist/application/demo-work-projection.js";
import {
  demoQueuePageSize,
  projectDemoArrQueue,
} from "../dist/application/demo-arr-queue.js";
import {
  demoHistoryPath,
  demoHistoryWindow,
  projectDemoEpisodeHistory,
} from "../dist/application/demo-episode-history.js";
import {
  demoEpisodeFollowupFixturePath,
  projectDemoEpisodeFollowup,
  projectDemoEpisodeBatchMemberFollowup,
  unknownDemoEpisodeFollowup,
  unknownDemoEpisodeBatchMemberFollowup,
} from "../dist/application/demo-episode-followup.js";
import {
  demoFilmHistoryPath,
  projectDemoFilmHistory,
} from "../dist/application/demo-film-history.js";
import { projectDemoRadarrCollections } from "../dist/application/demo-radarr-collections.js";
import { projectDemoRadarrFile } from "../dist/application/demo-radarr-movie-file.js";
import { projectDemoSonarrEpisodes } from "../dist/application/demo-sonarr-episodes.js";
import { collectDemoLibraries } from "../dist/application/demo-library-sources.js";

async function readLocalFixture(
  basePath,
  endpoint,
  payload,
  createReader,
  signal,
) {
  const key = randomBytes(24).toString("base64url");
  const server = createServer((request, response) => {
    if (
      request.method !== "GET" ||
      request.url !== basePath + endpoint ||
      request.socket.remoteAddress !== "127.0.0.1" ||
      request.headers["x-api-key"] !== key
    ) {
      response.writeHead(404).end();
      return;
    }
    if (payload === null) {
      response.writeHead(503, { Connection: "close" }).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(payload));
  });
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const { port } = server.address();
    return await createReader({ port, basePath, key })(signal);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

// A fresh read of a local HTTP fixture, never an address or provider
// supplied by the browser/MCP. No queue URL or transfer identifier escapes.
export async function readDemoFixtureQueue(
  source,
  { unavailable = false, incomplete = false, activeEpisode, activeFilm } = {},
  signal,
) {
  const records =
    source.id === "radarr-west"
      ? [
          {
            id: 501,
            movieId: 73,
            status: "downloading",
            title: "private-demo-queue-label",
          },
        ]
      : source.id === "sonarr-east"
        ? [
            {
              id: 502,
              seriesId: 21,
              episodeId: 2100104,
              status: "completed",
              trackedDownloadState: "importing",
            },
          ]
        : [];
  if (activeFilm && source.kind === "radarr")
    records.push({ id: 504, movieId: activeFilm, status: "downloading" });
  if (activeEpisode && source.kind === "sonarr") {
    records.push({
      id: 503,
      seriesId: activeEpisode.seriesId,
      episodeId: activeEpisode.episodeId,
      status: "downloading",
    });
  }
  return readLocalFixture(
    "/" + source.id,
    "/api/v3/queue?page=1&pageSize=" + demoQueuePageSize,
    unavailable
      ? null
      : {
          page: 1,
          pageSize: demoQueuePageSize,
          totalRecords: records.length + (incomplete ? demoQueuePageSize : 0),
          records,
        },
    (options) =>
      createLocalArrQueueFixture(
        source.kind === "sonarr" ? "Sonarr" : "Radarr",
        (value) => projectDemoArrQueue(source.kind, value),
        { ...options, timeoutMs: 500 },
      ),
    signal,
  ).catch(() => undefined);
}

export function readDemoFixtureFilmHistory(target, mode, signal) {
  const { source } = target;
  const records = [
    {
      source,
      id: 1,
      filmId: 31,
      tmdbId: 900031,
      candidateId: "candidate-2",
      at: "2026-12-13T04:00:00.000Z",
      event: "imported",
    },
  ];
  if (
    ["requested", "imported", "failed"].includes(mode) &&
    source === "radarr-main"
  )
    records.push({
      source,
      id: 2,
      filmId: 38,
      tmdbId: 900078,
      candidateId: "candidate-2",
      at: "2026-12-13T08:30:00.000Z",
      event: mode,
    });
  return readLocalFixture(
    "/" + source,
    demoFilmHistoryPath,
    mode === "history-unavailable"
      ? null
      : {
          source,
          ...demoHistoryWindow,
          page: 1,
          pageSize: 25,
          totalRecords:
            records.length + (mode === "history-incomplete" ? 1 : 0),
          records,
        },
    (options) =>
      createLocalRadarrHistoryFixture(
        (value) => projectDemoFilmHistory(target, value),
        { ...options, timeoutMs: 500 },
      ),
    signal,
  ).catch(() => undefined);
}

/** Synthetic events only; exact target and ephemeral server are set by the harness. */
export async function readDemoFixtureEpisodeHistory(
  { source, seriesId, tvdbId, nativeEpisodeId, candidateId },
  { unavailable = false, incomplete = false, event } = {},
  signal,
) {
  const target = { source, seriesId, tvdbId, nativeEpisodeId, candidateId };
  const records = [
    {
      source,
      id: 1,
      tvdbId: source === "sonarr-main" ? 900023 : 900092,
      seriesId: source === "sonarr-main" ? 23 : 21,
      nativeEpisodeId: source === "sonarr-main" ? 2300102 : 2100104,
      candidateId: "candidate-5",
      at: "2026-12-13T04:00:00.000Z",
      event: "imported",
    },
  ];
  if (event)
    records.push({
      source,
      id: 2,
      tvdbId: 900023,
      seriesId: 23,
      nativeEpisodeId: 2300102,
      candidateId: "candidate-1",
      at: "2026-12-13T08:30:00.000Z",
      event,
    });
  return readLocalFixture(
    "/" + source,
    demoHistoryPath,
    unavailable
      ? null
      : {
          source,
          ...demoHistoryWindow,
          page: 1,
          pageSize: 25,
          totalRecords: records.length + (incomplete ? 1 : 0),
          records,
        },
    (options) =>
      createLocalSonarrHistoryFixture(
        (value) => projectDemoEpisodeHistory(target, value),
        { ...options, timeoutMs: 500 },
      ),
    signal,
  ).catch(() => undefined);
}

export async function readDemoFixtureEpisodeFollowup(target, scenario) {
  const applies = scenario?.receiptId === target.receiptId;
  const mode = applies ? scenario.mode : "none";
  const steps = [
    "accepted",
    "queued",
    "transferring",
    "transfer-completed",
    "imported",
  ];
  const kinds =
    mode === "file-only" || mode === "none"
      ? []
      : mode === "failed"
        ? ["accepted", "failed"]
        : mode === "conflict"
          ? ["imported", "failed"]
          : mode === "file" || mode === "partial"
            ? steps
            : mode === "other-result"
              ? ["imported"]
              : steps.slice(0, steps.indexOf(mode) + 1);
  const witnessed =
    mode === "other-result"
      ? {
          ...target,
          candidateId:
            target.candidateId === "candidate-1"
              ? "candidate-2"
              : "candidate-1",
        }
      : target;
  const batch = scenario?.batch === true;
  const queueRows =
    mode === "queued"
      ? [{ ...target, id: 1 }]
      : mode === "other-result"
        ? [
            {
              ...witnessed,
              id: 1,
              receiptId: "10203040-5060-4080-90a0-010203040599",
            },
          ]
        : [];
  const records = kinds.map((kind, index) => ({
    ...witnessed,
    kind,
    id: index + 1,
    at: "2026-12-13T15:00:00.000Z",
  }));
  return readLocalFixture(
    "/" + target.source,
    demoEpisodeFollowupFixturePath,
    mode === "unavailable"
      ? null
      : {
          source: target.source,
          ...(batch
            ? {
                queue: {
                  page: 1,
                  pageSize: 25,
                  totalRecords: mode === "partial-queue" ? 1 : queueRows.length,
                  records: queueRows,
                },
              }
            : {}),
          timeline: {
            ...demoHistoryWindow,
            page: 1,
            pageSize: 24,
            totalRecords: records.length + (mode === "partial" ? 1 : 0),
            records,
          },
          file:
            mode === "partial"
              ? { status: "not-checked" }
              : {
                  status: "checked",
                  record: ["file-only", "file", "other-result"].includes(mode)
                    ? { ...witnessed, fileId: 7 }
                    : null,
                },
        },
    (options) =>
      createLocalSonarrFollowupFixture(
        (value) =>
          batch
            ? projectDemoEpisodeBatchMemberFollowup(target, value)
            : projectDemoEpisodeFollowup(target, value),
        { ...options, timeoutMs: 500 },
      ),
  ).catch(() =>
    batch ? unknownDemoEpisodeBatchMemberFollowup : unknownDemoEpisodeFollowup,
  );
}

const episode = (seriesId, episodeNumber, options = {}) => ({
  id: seriesId * 100000 + (options.seasonNumber ?? 1) * 100 + episodeNumber,
  seriesId,
  episodeNumber,
  seasonNumber: 1,
  monitored: true,
  hasFile: false,
  airDate: "2026-12-09",
  ...options,
});

const episodesBySeries = new Map([
  [
    "sonarr-east:21",
    [
      episode(21, 1, {
        airDate: "2026-11-29",
        airDateUtc: "2026-11-30T00:15:00Z",
      }),
      episode(21, 2, {
        airDate: "2026-12-12",
        airDateUtc: "2026-12-12T19:00:00Z",
      }),
      episode(21, 3, {
        airDate: "2026-02-30",
        airDateUtc: "2026-02-28T00:00:00Z",
      }),
      episode(21, 4),
      episode(21, 5, { monitored: false, airDate: "2026-12-08" }),
      episode(21, 6, { hasFile: true }),
      episode(21, 7, {
        airDate: undefined,
        airDateUtc: "2026-12-09T23:59:59Z",
      }),
      episode(21, 9, { hasFile: true }),
      episode(21, 1, { seasonNumber: 2, airDate: "2026-12-12" }),
      episode(21, 1, { seasonNumber: 0 }),
    ],
  ],
  ["sonarr-main:21", [episode(21, 1, { hasFile: true })]],
  ["sonarr-main:23", [episode(23, 2)]],
  ["sonarr-east:44", [episode(44, 1)]],
]);

const radarrCollectionMovies = [
  { title: "L’Écho des dunes", tmdbId: 900031 },
  { title: "Un ciel de papier", tmdbId: 900032 },
  { title: "L’Heure du phare", tmdbId: 900072 },
  { title: "Un matin sur la côte", tmdbId: 900074 },
];

export async function readDemoFixtureSnapshot({
  recover = false,
  loseWest = false,
  calendarShifted = false,
  filesAppeared = false,
  calendarMilestones = false,
  compareCopies = false,
  episodeCandidates = false,
  clock = Date.now,
} = {}) {
  const milestoneEpisodes = calendarMilestones
    ? [
        episode(21, 1, {
          seasonNumber: 3,
          airDate: "2026-11-03",
          hasFile: true,
        }),
        episode(21, 2, {
          seasonNumber: 3,
          airDate: "2026-11-10",
          finaleType: "season",
        }),
        episode(21, 1, {
          seasonNumber: 4,
          airDate: "2026-11-17",
          hasFile: true,
        }),
        episode(21, 2, {
          seasonNumber: 4,
          airDate: "2026-12-09",
          finaleType: "series",
          hasFile: true,
        }),
      ]
    : [];
  const comparisonCopy = (id) => ({
    id,
    title: "Les Balises du soir",
    year: 2020,
    monitored: true,
    hasFile: true,
    tmdbId: 900078,
    qualityProfileId: 7,
  });
  const evidence = new Map();
  function source(id, kind, payload) {
    const endpoint = kind === "sonarr" ? "/api/v3/series" : "/api/v3/movie";
    const adapter =
      kind === "sonarr"
        ? { kind: "Sonarr", project: projectDemoSonarrWorks }
        : { kind: "Radarr", project: projectDemoRadarrWorks };
    return {
      id,
      kind,
      async read(signal) {
        const { catalogue, copies } = await readLocalFixture(
          "/" + id,
          endpoint,
          payload,
          (options) =>
            createLocalArrReadFixture(
              adapter.kind,
              (value) => adapter.project(id, value),
              options,
            ),
          signal,
        );
        evidence.set(id, copies);
        return catalogue;
      },
    };
  }
  const sources = await collectDemoLibraries([
    source(
      "sonarr-main",
      "sonarr",
      demoSonarrResponse.map(({ tvdbId, ...row }) => ({
        ...row,
        ...(row.id === 23 && !episodeCandidates ? {} : { tvdbId }),
        ...(row.id === 22 ? { imdbId: "tt9800022" } : {}),
      })),
    ),
    source("sonarr-east", "sonarr", [
      {
        id: 21,
        title: "Les Archives de l’Est",
        year: 2023,
        monitored: true,
        tvdbId: 900092,
        genres: ["Drama", "Mystery"],
        imdbId: "tt9800022",
      },
      {
        id: 44,
        title: "Latitude Zéro",
        year: 2022,
        monitored: false,
        tvdbId: 900021,
        genres: ["Comedy"],
      },
    ]),
    source("sonarr-offline", "sonarr", recover ? [] : null),
    source(
      "radarr-main",
      "radarr",
      compareCopies
        ? [...demoRadarrResponse, comparisonCopy(38)]
        : demoRadarrResponse,
    ),
    source(
      "radarr-west",
      "radarr",
      loseWest
        ? null
        : [
            {
              id: 71,
              title: "L’Écho des dunes",
              year: 2022,
              monitored: true,
              hasFile: filesAppeared,
              tmdbId: 900031,
              genres: ["Western"],
              minimumAvailability: "released",
              inCinemas: "2025-01-03",
              digitalRelease: "2026-12-11",
            },
            {
              id: 72,
              title: "L’Heure du phare",
              year: 2026,
              monitored: true,
              hasFile: false,
              tmdbId: 900072,
              genres: [],
              minimumAvailability: "released",
              inCinemas: "2026-06-22",
              digitalRelease: "2026-02-30T00:00:00Z",
            },
            {
              id: 73,
              title: "Fenêtre sur l’orage",
              year: 2026,
              monitored: true,
              hasFile: false,
              tmdbId: 900073,
              minimumAvailability: "inCinemas",
              inCinemas: "2026-05-01",
            },
            ...(compareCopies ? [comparisonCopy(78)] : []),
          ],
    ),
  ]);
  // Diagnostics have a separate, bounded phase. A delayed or failed diagnostic
  // cannot spend the catalogue budget or turn its already-read rows into a failure.
  const diagnostics = new Map();
  const readable = sources.filter(({ status }) => status === "available");
  for (let index = 0; index < readable.length; index += 2) {
    await Promise.all(
      readable.slice(index, index + 2).map(async ({ id, kind }) => {
        const fixturePayload =
          id === "sonarr-east"
            ? [
                {
                  code: "fixture-indexer-unreachable",
                  severity: "warning",
                  message: "private-fixture-diagnostic",
                },
              ]
            : id === "radarr-main"
              ? null
              : [];
        const diagnostic = await readLocalFixture(
          "/" + id,
          "/api/v3/health",
          fixturePayload,
          (options) =>
            createLocalArrHealthFixture(
              kind === "sonarr" ? "Sonarr" : "Radarr",
              { ...options, timeoutMs: 500 },
            ),
        ).catch(() => "unobserved");
        diagnostics.set(id, diagnostic);
      }),
    );
  }
  const queues = new Map();
  for (let cursor = 0; cursor < readable.length; cursor += 2) {
    await Promise.all(
      readable.slice(cursor, cursor + 2).map(async (source) => {
        const queue = await readDemoFixtureQueue(source, {
          unavailable:
            loseWest &&
            (source.id === "radarr-main" || source.id === "sonarr-east"),
        });
        if (queue !== undefined) queues.set(source.id, queue);
      }),
    );
  }
  const copies = sources.flatMap(({ id, status }) =>
    status === "available" ? (evidence.get(id) ?? []) : [],
  );
  const collections = new Map();
  await Promise.all(
    readable
      .filter(({ kind }) => kind === "radarr")
      .map(async ({ id }) => {
        const fixturePayload =
          recover && id === "radarr-main"
            ? null
            : loseWest
              ? []
              : [
                  {
                    id: id === "radarr-main" ? 9 : 19,
                    tmdbId: 900090,
                    title: "La Côte de papier",
                    movies: radarrCollectionMovies,
                    rootFolderPath: "/fixture/private-collection-path.example",
                  },
                ];
        const observed = await readLocalFixture(
          "/" + id,
          "/api/v3/collection",
          fixturePayload,
          (options) =>
            createLocalRadarrCollectionFixture(
              (value) => projectDemoRadarrCollections(id, copies, value),
              { ...options, timeoutMs: 500 },
            ),
        ).catch(() => undefined);
        if (observed !== undefined) collections.set(id, observed);
      }),
  );
  const nativeProfiles = new Map();
  await Promise.all(
    readable
      .filter(({ kind }) => kind === "radarr")
      .map(async ({ id }) => {
        const main = id === "radarr-main";
        const payload =
          main && recover
            ? null
            : [
                {
                  id: 7,
                  name: main ? "Profil Cinéma (démo)" : "Profil Ouest (démo)",
                  cutoff: 1000,
                  upgradeAllowed: main,
                  minFormatScore: -10,
                  cutoffFormatScore: 60,
                  formatItems: [
                    { format: 21, name: "WEB démo", score: main ? -5 : 99 },
                    { format: 34, name: "Audio démo", score: 0 },
                    {
                      format: 77,
                      name: "private-profile-only-format",
                      score: 24,
                    },
                  ],
                  items: [
                    {
                      id: 1000,
                      name:
                        !main && compareCopies
                          ? "WEB 2160p"
                          : "BluRay ou WEB 1080p",
                      quality: null,
                      allowed: true,
                      items: [
                        {
                          quality:
                            !main && compareCopies
                              ? { id: 9, name: "WEB-2160p" }
                              : { id: 7, name: "BluRay-1080p" },
                          allowed: true,
                          items: [],
                        },
                      ],
                    },
                  ],
                  unrelated: "private-profile-fixture",
                },
              ];
        const profiles = await readLocalFixture(
          "/" + id,
          "/api/v3/qualityprofile",
          payload,
          (options) =>
            createLocalArrNativeProfileFixture(
              "Radarr",
              projectDemoRadarrNativeProfiles,
              { ...options, timeoutMs: 500 },
            ),
        ).catch(() => undefined);
        if (profiles !== undefined) nativeProfiles.set(id, profiles);
      }),
  );
  // Episode failures do not erase a valid catalogue or imply a missing file.
  const seriesCopies = copies.filter((copy) => copy.kind === "sonarr");
  const episodeObservations = new Map();
  const episodeCounts = new Map();
  for (let cursor = 0; cursor < seriesCopies.length; cursor += 2) {
    await Promise.all(
      seriesCopies.slice(cursor, cursor + 2).map(async (copy) => {
        const {
          source,
          media: { id },
        } = copy;
        const key = source + ":" + id;
        const fixturePayload =
          loseWest && (key === "sonarr-main:23" || key === "sonarr-main:21")
            ? null
            : recover && key === "sonarr-main:21"
              ? []
              : [
                  ...(episodesBySeries.get(key) ?? []),
                  ...(key === "sonarr-east:21" ? milestoneEpisodes : []),
                ].map((row) => {
                  if (
                    filesAppeared &&
                    key === "sonarr-east:21" &&
                    row.seasonNumber === 1 &&
                    row.episodeNumber === 4
                  )
                    return { ...row, hasFile: true };
                  return calendarShifted &&
                    key === "sonarr-east:21" &&
                    row.seasonNumber === 1 &&
                    row.episodeNumber === 2
                    ? {
                        ...row,
                        airDate: "2026-12-13",
                        airDateUtc: "2026-12-13T20:30:00Z",
                      }
                    : row;
                });
        const observed = await readLocalFixture(
          "/" + source,
          "/api/v3/episode?seriesId=" + id,
          fixturePayload,
          (options) =>
            createLocalSonarrEpisodeFixture(
              id,
              (value) => projectDemoSonarrEpisodes(id, value),
              { ...options, timeoutMs: 500 },
            ),
        ).catch(() => undefined);
        if (observed === undefined) return;
        episodeObservations.set(copy, observed);
        episodeCounts.set(
          source,
          (episodeCounts.get(source) ?? 0) + observed.length,
        );
      }),
    );
  }
  const movieCopies = copies.filter(
    (copy) => copy.kind === "radarr" && copy.media.hasFile,
  );
  const fileQuality = new Map();
  for (let cursor = 0; cursor < movieCopies.length; cursor += 2) {
    await Promise.all(
      movieCopies.slice(cursor, cursor + 2).map(async (copy) => {
        const {
          source,
          media: { id },
        } = copy;
        const isExample = source === "radarr-main" && id === 31;
        const comparison =
          compareCopies &&
          ((source === "radarr-main" && id === 38) ||
            (source === "radarr-west" && id === 78));
        const fixturePayload = comparison
          ? [
              {
                id: 402,
                movieId: id,
                quality: {
                  quality:
                    source === "radarr-west"
                      ? { id: 9, resolution: 2160 }
                      : { id: 7, resolution: 1080 },
                },
                ...(source === "radarr-main" ? { size: 4 * 1024 ** 3 } : {}),
                customFormatScore: source === "radarr-west" ? 99 : -5,
                mediaInfo:
                  source === "radarr-west"
                    ? {
                        videoCodec: "x265",
                        videoDynamicRangeType: "HDR10",
                        audioStreams: [
                          {
                            codec: "DTS-HD MA",
                            channels: 5.1,
                            language: "fra",
                            title: "private-demo-track-title",
                          },
                          { codec: "AAC", channels: 0, language: "und" },
                        ],
                        subtitleStreams: [
                          {
                            language: "eng",
                            format: "subrip",
                            forced: true,
                            hearingImpaired: false,
                            title: "private-demo-subtitle-title",
                          },
                          {
                            language: "und",
                            format: "hdmv_pgs_subtitle",
                            hearingImpaired: true,
                          },
                        ],
                      }
                    : {
                        videoCodec: "x264",
                        videoDynamicRangeType: "",
                        subtitleStreams: [],
                      },
                customFormats: [{ id: 21, name: "WEB démo" }],
              },
            ]
          : !isExample
            ? []
            : loseWest
              ? null
              : [
                  {
                    id: 401,
                    movieId: id,
                    path: "/fixture/private-movie-path.example",
                    quality: { quality: { id: 7, resolution: 1080 } },
                    customFormatScore: recover ? 0 : -5,
                    customFormats: recover
                      ? []
                      : [
                          {
                            id: 21,
                            name: "WEB démo",
                            specifications: "private-format-fixture",
                          },
                          { id: 34, name: "Audio démo" },
                        ],
                  },
                ];
        const observed = await readLocalFixture(
          "/" + source,
          "/api/v3/moviefile?movieId=" + id,
          fixturePayload,
          (options) =>
            createLocalRadarrMovieFileFixture(
              id,
              (value) => {
                const facts = projectDemoRadarrFile(id, value);
                return facts === null
                  ? null
                  : { ...facts, fixtureFileId: value[0].id };
              },
              { ...options, timeoutMs: 500 },
            ),
        ).catch(() => undefined);
        if (observed !== undefined) fileQuality.set(copy, observed);
      }),
    );
  }
  return {
    sources,
    copies: copies.map((copy) => {
      if (copy.kind === "radarr") {
        const file = fileQuality.get(copy);
        const declaredResolution = file?.resolution;
        const id = file?.qualityId;
        const profile = nativeProfiles
          .get(copy.source)
          ?.get(copy.nativeProfileId);
        const { ranks, formatPoints, ...nativeProfile } = profile ?? {};
        return {
          ...copy,
          ...(declaredResolution === undefined ? {} : { declaredResolution }),
          declaredFormatScore: file?.customFormatScore ?? null,
          fixtureFileId: file?.fixtureFileId,
          ...(compareCopies &&
          ((copy.source === "radarr-main" && copy.media.id === 38) ||
            (copy.source === "radarr-west" && copy.media.id === 78))
            ? { fileSizeBytes: file?.fileSizeBytes ?? null }
            : {}),
          mediaInfo: file?.mediaInfo ?? null,
          matchedFormats: linkDemoRadarrFormatPoints(
            file?.matchedFormats,
            formatPoints,
          ),
          nativeProfile: profile === undefined ? null : nativeProfile,
          nativeQuality: {
            id: id ?? null,
            state: classifyDemoRadarrNativeQuality(profile, ranks, id),
          },
        };
      }
      const episodeEvidence = episodeObservations.get(copy);
      if (
        episodeEvidence === undefined ||
        episodeCounts.get(copy.source) > maxDemoEpisodesPerSource
      )
        return copy;
      if (copy.source !== "sonarr-east" || copy.media.id !== 21)
        return { ...copy, episodeEvidence };
      // Deliberately opaque, non-monotone quality IDs in the fictional profile.
      // No file read or quality metadata from any real Sonarr installation.
      return {
        ...copy,
        ...(episodeCandidates
          ? {
              episodeReleaseFiles: episodeEvidence
                .filter(
                  ({ season, episode, hasFile }) =>
                    season === 1 && (episode === 6 || episode === 9) && hasFile,
                )
                .map(({ nativeId, episode }) => ({
                  episodeId: nativeId,
                  fileId: 4200 + episode,
                  resolution: episode === 6 ? 1080 : null,
                  sizeBytes: episode === 6 ? 3 * 1024 ** 3 : null,
                  customFormatScore: episode === 6 ? 25 : null,
                })),
            }
          : {}),
        episodeQualityProfile: {
          id: 17,
          cutoff: 3,
          ranks: [8, 3, 5],
          files: episodeEvidence
            .filter(
              (row) =>
                row.hasFile &&
                row.season === 1 &&
                (row.episode === 6 || row.episode === 9),
            )
            .map((row) => ({
              episodeId: row.nativeId,
              profileId: 17,
              qualityId: row.episode === 6 ? 3 : 8,
            })),
        },
        episodeEvidence,
      };
    }),
    diagnostics,
    queues,
    collections,
    checkedAt: new Date(clock()).toISOString(),
  };
}
