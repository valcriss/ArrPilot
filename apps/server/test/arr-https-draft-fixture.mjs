import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:https";
import { connect } from "node:net";
import { URL } from "node:url";
import {
  createVerifiedArrFixtureCatalogue,
  createVerifiedArrFixtureReferences,
  createVerifiedArrFixtureRegistration,
  createVerifiedArrStatus,
} from "../dist/application/verified-arr-status.js";
import { verifyArrTlsSocket } from "../dist/network/verify-arr-tls-socket.js";
import { makeFixtureCertificate, sendOnFixture } from "./arr-tls-fixture.mjs";

import { readPackagedFixtureCertificate } from "./fixture-tls-material.mjs";

const address = "127.0.0.1";
const vendors = new Map([
  [
    "sonarr",
    {
      product: "Sonarr",
      version: "4.0.20.3014",
      path: "/api/v3/series",
      rows: [
        {
          id: 21,
          tvdbId: 401,
          title: "Série fictive",
          year: 2024,
          monitored: true,
        },
      ],
    },
  ],
  [
    "radarr",
    {
      product: "Radarr",
      version: "7.0.3.10918",
      path: "/api/v3/movie",
      rows: [
        {
          id: 21,
          tmdbId: 401,
          title: "Film fictif",
          year: 2025,
          monitored: true,
          hasFile: false,
        },
      ],
    },
  ],
]);

export async function startArrHttpsDraftFixture(
  kind = "sonarr",
  {
    datedEpisodes = false,
    datedMovies = false,
    calendarFixture = false,
    shiftedCalendarFixture = false,
    futureCalendarFixture = false,
    seasonCalendarFixture = false,
    releaseSearch = false,
    metadataLookup = false,
    knownCollections = false,
    movieAddition = false,
    movieAdditionResponseLost = false,
    seriesAddition = false,
    seriesAdditionResponseLost = false,
    episodeMonitoring = false,
    episodeMonitoringResponseLost = false,
    episodeMonitoringUndo = false,
    episodeMonitoringBatch = false,
    episodeMonitoringMode = false,
    movieMonitoring = false,
    movieMonitoringResponseLost = false,
    movieMonitoringUndo = false,
    movieMonitoringBatch = false,
    movieMonitoringCutoff = false,
    detailedLibrary = false,
    sonarrAggregate = false,
  } = {},
) {
  const vendor = vendors.get(kind);
  if (!vendor) throw new Error("Unapproved fixture vendor");
  const { product, version, path } = vendor;
  const rows = detailedLibrary
    ? vendor.rows.map((row) =>
        kind === "radarr"
          ? {
              ...row,
              runtime: 102,
              qualityProfileId: 11,
              hasFile: true,
              movieFileId: 71,
              movieFile: {
                id: 71,
                movieId: row.id,
                size: 345_678_901,
                quality: { quality: { id: 5, resolution: 1080 } },
                customFormats: [
                  { id: 17, name: "private format name" },
                  { id: 22 },
                ],
                customFormatScore: -5,
                mediaInfo: {
                  videoCodec: "HEVC",
                  videoDynamicRangeType: "HDR10",
                  audioStreams: [
                    { codec: "DTS", language: "fra", channels: 5.1 },
                    { codec: "DTS", language: "fra", channels: 2 },
                    { codec: "AAC", language: null, channels: 2 },
                  ],
                  subtitleStreams: [{ language: "fra" }],
                },
                path: "/fixture/private-stats-file",
              },
            }
          : {
              ...row,
              runtime: 42,
              seasons: [
                { seasonNumber: 0 },
                { seasonNumber: 1 },
                { seasonNumber: 2 },
              ],
              statistics: {
                episodeFileCount: 2,
                totalEpisodeCount: 5,
                sizeOnDisk: 123456,
              },
            },
      )
    : vendor.rows;
  const identity = kind + "-draft.fixture.invalid";
  const basePath = "/fixture/" + kind + "-draft";
  const { key, cert, ca } =
    readPackagedFixtureCertificate(kind) ??
    (await makeFixtureCertificate(identity));
  const apiKey = randomBytes(24).toString("base64url");
  let keyReads = 0;
  let received = 0;
  let changedVersion = false;
  let trust = true;
  let revision = 0;
  let referenceScenario = "normal";
  const aggregateMode = () =>
    sonarrAggregate ||
    ["sonarr-aggregate-enabled", "sonarr-canonical-changed"].includes(
      referenceScenario,
    );
  const aggregateRows = () =>
    [
      {
        ...rows[0],
        tvdbId: referenceScenario === "sonarr-canonical-changed" ? 420 : 401,
      },
      { ...rows[0], id: 22, tvdbId: 402, title: "Second synthetic series" },
    ].map((row) => ({
      ...row,
      qualityProfileId: 11,
      seasons: [
        { seasonNumber: 0, monitored: false },
        { seasonNumber: 1, monitored: true },
      ],
    }));
  let currentFileDeclared = false;
  let addedMovie = null;
  let moviePosts = 0;
  let seriesPosts = 0,
    addedSeries = null;
  let monitoringPuts = 0;
  const monitoringRows = [
    {
      id: 33,
      seriesId: 21,
      tvdbId: 501,
      seasonNumber: 0,
      episodeNumber: 1,
      monitored: false,
      hasFile: false,
      episodeFileId: 0,
    },
    {
      id: 34,
      seriesId: 21,
      tvdbId: 502,
      seasonNumber: 1,
      episodeNumber: 1,
      monitored: true,
      hasFile: true,
      episodeFileId: 71,
    },
    {
      id: 35,
      seriesId: 21,
      tvdbId: 503,
      seasonNumber: 1,
      episodeNumber: 2,
      monitored: false,
      hasFile: false,
      episodeFileId: 0,
    },
  ];
  if (episodeMonitoringMode && kind === "sonarr") {
    monitoringRows[1].airDateUtc = "2025-01-01T00:00:00Z";
    monitoringRows[2].airDateUtc = "2027-01-01T00:00:00Z";
  }
  if (episodeMonitoringBatch && kind === "sonarr")
    for (const id of [22, 23, 24]) {
      monitoringRows.push(
        ...monitoringRows.slice(0, 3).map((e, i) => ({
          ...e,
          id: id * 10 + i,
          seriesId: id,
          tvdbId: id * 100 + i,
          monitored: id === 22 ? true : e.monitored,
        })),
      );
    }
  let movieMonitoringPuts = 0;
  let movieMonitoringGets = 0;
  let cutoffQualityId = null,
    cutoffProfileChanged = false;
  const monitoredMovies =
    kind === "radarr"
      ? [
          {
            ...rows[0],
            monitored: false,
            qualityProfileId: 11,
            minimumAvailability: "released",
            path: "/fixture/private-name",
            rootFolderPath: "/fixture",
            tags: [12],
          },
          {
            ...rows[0],
            id: 22,
            tmdbId: 402,
            monitored: true,
            qualityProfileId: 11,
            minimumAvailability: "released",
            path: "/fixture/private-other",
            rootFolderPath: "/fixture",
            tags: [12],
          },
        ]
      : [];
  if (movieMonitoringCutoff && kind === "radarr")
    monitoredMovies[0].movieFileId = 0;
  if (movieMonitoringBatch && kind === "radarr")
    for (const [id, tmdbId] of [
      [23, 403],
      [24, 404],
    ])
      monitoredMovies.push({
        ...monitoredMovies[0],
        id,
        tmdbId,
        path: "/fixture/private-" + id,
      });
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      received += 1;
      const headers = { Connection: "close" };
      if (req.headers["x-api-key"] !== apiKey)
        return res.writeHead(401, headers).end();
      if (
        req.method === "POST" &&
        movieAddition &&
        kind === "radarr" &&
        req.url === basePath + "/api/v3/movie"
      ) {
        moviePosts += 1;
        if (addedMovie !== null) return res.writeHead(409, headers).end();
        const expected = {
          tmdbId: 420,
          title: "Film nouveau fictif",
          qualityProfileId: 11,
          rootFolderPath: "/demo/radarr-recette",
          monitored: false,
          minimumAvailability: "announced",
          tags: [12],
          addOptions: { searchForMovie: false },
        };
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
          size += chunk.length;
          if (size > 4096) req.destroy();
          else chunks.push(chunk);
        });
        req.on("end", () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (
              Object.keys(payload).length !== Object.keys(expected).length ||
              Object.entries(expected).some(
                ([k, v]) => JSON.stringify(payload[k]) !== JSON.stringify(v),
              )
            ) {
              return res.writeHead(400, headers).end();
            }
            addedMovie = { ...payload, id: 81 };
            if (movieAdditionResponseLost) return res.destroy();
            res
              .writeHead(201, {
                ...headers,
                "Content-Type": "application/json",
              })
              .end(JSON.stringify(addedMovie));
          } catch {
            res.writeHead(400, headers).end();
          }
        });
        return;
      }
      if (
        req.method === "POST" &&
        seriesAddition &&
        kind === "sonarr" &&
        req.url === basePath + "/api/v3/series"
      ) {
        seriesPosts += 1;
        if (addedSeries !== null) return res.writeHead(409, headers).end();
        const expected = {
          tvdbId: 420,
          title: "Série nouvelle",
          qualityProfileId: 11,
          rootFolderPath: "/demo/sonarr-recette",
          monitored: false,
          seriesType: "anime",
          seasonFolder: true,
          monitorNewItems: "none",
          seasons: [0, 1, 2].map((seasonNumber) => ({
            seasonNumber,
            monitored: false,
          })),
          tags: [12],
          addOptions: {
            monitor: "none",
            searchForMissingEpisodes: false,
            searchForCutoffUnmetEpisodes: false,
          },
        };
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
          size += chunk.length;
          if (size > 4096) req.destroy();
          else chunks.push(chunk);
        });
        req.on("end", () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (
              Object.keys(payload).length !== Object.keys(expected).length ||
              Object.entries(expected).some(
                ([k, v]) => JSON.stringify(payload[k]) !== JSON.stringify(v),
              )
            ) {
              return res.writeHead(400, headers).end();
            }
            addedSeries = { ...payload, id: 81 };
            if (seriesAdditionResponseLost) return res.destroy();
            res
              .writeHead(201, {
                ...headers,
                "Content-Type": "application/json",
              })
              .end(JSON.stringify(addedSeries));
          } catch {
            res.writeHead(400, headers).end();
          }
        });
        return;
      }
      if (
        req.method === "PUT" &&
        episodeMonitoring &&
        kind === "sonarr" &&
        req.url === basePath + "/api/v3/episode/monitor"
      ) {
        monitoringPuts++;
        if (
          monitoringPuts >
          (episodeMonitoringUndo ||
          episodeMonitoringBatch ||
          episodeMonitoringMode
            ? 2
            : 1)
        )
          return res.writeHead(409, headers).end();
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
          size += chunk.length;
          if (size > 2048) req.destroy();
          else chunks.push(chunk);
        });
        req.on("end", () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            const target = episodeMonitoringMode
              ? monitoringPuts === 1
                ? 34
                : 35
              : episodeMonitoringBatch
                ? monitoringPuts === 1
                  ? 33
                  : 230
                : 33;
            if (
              Object.keys(payload).length !== 2 ||
              JSON.stringify(payload.episodeIds) !== JSON.stringify([target]) ||
              payload.monitored !==
                (episodeMonitoringMode
                  ? monitoringPuts === 2
                  : episodeMonitoringBatch || monitoringPuts === 1)
            )
              return res.writeHead(400, headers).end();
            const changed = monitoringRows.find((e) => e.id === target);
            changed.monitored = payload.monitored;
            if (
              episodeMonitoringResponseLost ||
              (episodeMonitoringBatch && monitoringPuts === 2)
            )
              return res.destroy();
            res
              .writeHead(202, {
                ...headers,
                "Content-Type": "application/json",
              })
              .end(JSON.stringify([changed]));
          } catch {
            res.writeHead(400, headers).end();
          }
        });
        return;
      }
      if (
        req.method === "PUT" &&
        movieMonitoring &&
        kind === "radarr" &&
        req.url === basePath + "/api/v3/movie/editor"
      ) {
        movieMonitoringPuts++;
        if (
          movieMonitoringPuts >
          (movieMonitoringUndo || movieMonitoringBatch ? 2 : 1)
        )
          return res.writeHead(409, headers).end();
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
          size += chunk.length;
          if (size > 2048) req.destroy();
          else chunks.push(chunk);
        });
        req.on("end", () => {
          try {
            const payload = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (
              Object.keys(payload).length !== 3 ||
              JSON.stringify(payload.movieIds) !==
                JSON.stringify([
                  movieMonitoringBatch && movieMonitoringPuts === 2 ? 23 : 21,
                ]) ||
              payload.monitored !==
                (movieMonitoringBatch || movieMonitoringPuts === 1) ||
              payload.moveFiles !== false
            )
              return res.writeHead(400, headers).end();
            const row = monitoredMovies.find(
              (m) => m.id === payload.movieIds[0],
            );
            row.monitored = payload.monitored;
            if (
              movieMonitoringResponseLost ||
              (movieMonitoringBatch && movieMonitoringPuts === 2)
            )
              return res.destroy();
            res
              .writeHead(200, {
                ...headers,
                "Content-Type": "application/json",
              })
              .end(JSON.stringify([row]));
          } catch {
            res.writeHead(400, headers).end();
          }
        });
        return;
      }
      if (req.method !== "GET") return res.writeHead(405, headers).end();
      let payload;
      const calendarPath = basePath + "/api/v3/calendar";
      switch (
        calendarFixture && req.url.startsWith(calendarPath + "?")
          ? calendarPath
          : req.url
      ) {
        case calendarPath: {
          if (!calendarFixture || kind !== "sonarr")
            return res.writeHead(404, headers).end();
          const query = new URL(req.url, "https://fixture.invalid")
            .searchParams;
          const start = Date.parse(query.get("start")),
            end = Date.parse(query.get("end")),
            unmonitored = query.get("unmonitored");
          if (
            !Number.isFinite(start) ||
            !Number.isFinite(end) ||
            start > end ||
            end - start >= 31 * 86400000 ||
            query.get("includeSeries") !== "true" ||
            !["true", "false"].includes(unmonitored)
          )
            return res.writeHead(400, headers).end();
          payload = [
            {
              id: 34,
              seriesId: 21,
              seasonNumber: 1,
              episodeNumber: 1,
              title: "Calendar fixture premiere",
              airDateUtc: shiftedCalendarFixture
                ? "2025-03-01T11:00:00Z"
                : "2025-03-01T10:00:00Z",
              monitored: true,
              hasFile: false,
              series: {
                id: 21,
                title: "Série fictive",
                monitored: true,
                tvdbId: 401,
              },
            },
            {
              id: 35,
              seriesId: 21,
              seasonNumber: 1,
              episodeNumber: 2,
              title: "Calendar fixture unmonitored",
              airDateUtc: "2025-03-02T10:00:00Z",
              monitored: false,
              hasFile: false,
              series: {
                id: 21,
                title: "Série fictive",
                monitored: true,
                tvdbId: 401,
              },
            },
            {
              id: 36,
              seriesId: 21,
              seasonNumber: 1,
              episodeNumber: 3,
              title: "Calendar fixture unknown",
              airDateUtc: "2025-03-03T10:00:00Z",
              hasFile: false,
              series: {
                id: 21,
                title: "Série fictive",
                monitored: true,
                tvdbId: 401,
              },
            },
            ...(futureCalendarFixture
              ? [
                  {
                    id: 37,
                    seriesId: 21,
                    seasonNumber: 2,
                    episodeNumber: 1,
                    title: "Upcoming synthetic episode",
                    airDateUtc:
                      new Date().toISOString().slice(0, 10) + "T12:00:00Z",
                    monitored: true,
                    hasFile: false,
                    series: { id: 21, title: "Série fictive", monitored: true },
                  },
                ]
              : []),
          ].filter(
            (e) =>
              Date.parse(e.airDateUtc) >= start &&
              Date.parse(e.airDateUtc) <= end &&
              (unmonitored === "true" || e.monitored === true),
          );
          break;
        }
        case basePath + "/api/v3/system/status":
          payload = {
            appName: product,
            version: changedVersion ? "0.0.0.1" : version,
          };
          break;
        case basePath + "/api/v3/collection":
        case basePath + "/api/v3/collection?tmdbId=777":
        case basePath + "/api/v3/collection?tmdbId=778":
          if (kind !== "radarr" || !knownCollections)
            return res.writeHead(404, headers).end();
          payload = req.url.endsWith("=778")
            ? []
            : [
                {
                  id: 8,
                  tmdbId: 777,
                  title: "Fictional collection",
                  monitored: false,
                  searchOnAdd: false,
                  rootFolderPath: "/private/not-exposed",
                  movies: [
                    {
                      tmdbId: 401,
                      title: "Film fictif",
                      year: 2025,
                      status: "released",
                      isExisting: true,
                      isExcluded: false,
                    },
                    {
                      tmdbId: 402,
                      title: "Future fictional film",
                      year: 2035,
                      status: "announced",
                      isExisting: referenceScenario === "group-member-added",
                      isExcluded: false,
                    },
                  ],
                },
              ];
          break;
        case basePath + "/api/v3/movie?tmdbId=420":
        case basePath + "/api/v3/movie?tmdbId=401":
        case basePath + "/api/v3/movie?tmdbId=402":
        case basePath + "/api/v3/movie?tmdbId=403":
        case basePath + "/api/v3/movie?tmdbId=404":
          if (movieMonitoring && kind === "radarr") {
            movieMonitoringGets++;
            payload = monitoredMovies.filter(
              (row) => row.tmdbId === Number(req.url.split("=")[1]),
            );
            break;
          }
          if (kind !== "radarr" || !metadataLookup)
            return res.writeHead(404, headers).end();
          payload = [
            ...rows,
            ...(addedMovie ? [addedMovie] : []),
            ...(referenceScenario === "group-member-added"
              ? [
                  {
                    ...rows[0],
                    id: 22,
                    tmdbId: 402,
                    title: "Future fictional film",
                  },
                ]
              : []),
          ].filter((row) => row.tmdbId === Number(req.url.split("=")[1]));
          if (
            addedMovie &&
            payload.some((row) => row.id === addedMovie.id) &&
            referenceScenario === "registration-conflict"
          )
            payload = [...payload, { ...addedMovie, id: 82 }];
          break;
        case basePath + "/api/v3/series?tvdbId=401":
        case basePath + "/api/v3/series?tvdbId=402":
        case basePath + "/api/v3/series?tvdbId=420":
          if (kind !== "sonarr" || (!metadataLookup && !aggregateMode()))
            return res.writeHead(404, headers).end();
          payload = [
            ...(aggregateMode() ? aggregateRows() : rows),
            ...(addedSeries ? [addedSeries] : []),
          ].filter((row) => row.tvdbId === Number(req.url.split("=")[1]));
          if (
            addedSeries &&
            payload.some((row) => row.id === addedSeries.id) &&
            referenceScenario === "registration-conflict"
          )
            payload = [...payload, { ...addedSeries, id: 82 }];
          break;
        case basePath + "/api/v3/tag":
          if (!metadataLookup) return res.writeHead(404, headers).end();
          payload = [{ id: 12, label: "famille" }];
          break;
        case basePath + "/api/v3/series/lookup?term=tvdb%3A420":
        case basePath + "/api/v3/series/lookup?term=imdb%3Att0000420":
        case basePath + "/api/v3/series/lookup?term=S%C3%A9rie+nouvelle+2025":
          if (kind !== "sonarr" || !metadataLookup)
            return res.writeHead(404, headers).end();
          payload = [
            {
              id: 0,
              tvdbId: 420,
              title: "Série nouvelle",
              year: 2025,
              imdbId: "tt0000420",
              seriesType: "anime",
              status: "continuing",
              seasons: [
                { seasonNumber: 2 },
                { seasonNumber: 0 },
                { seasonNumber: 1 },
              ],
              overview: "Synopsis fictif",
              path: "/not-exposed/fixture",
              remotePoster: "https://fixture.invalid/poster",
            },
          ];
          break;
        case basePath + "/api/v3/movie/lookup?term=tmdb%3A420":
          if (kind !== "radarr" || !metadataLookup)
            return res.writeHead(404, headers).end();
          payload = [
            {
              id: 0,
              tmdbId: 420,
              title: "Film nouveau fictif",
              year: 2025,
              imdbId: "tt0000420",
              overview: "Synopsis fictif",
              path: "/not-exposed/fixture",
              remotePoster: "https://fixture.invalid/poster",
            },
          ];
          break;
        case basePath + path:
          if (referenceScenario === "registration-refused")
            return res.writeHead(503, headers).end();
          payload =
            referenceScenario === "group-member-added" && kind === "radarr"
              ? [
                  ...rows,
                  {
                    ...rows[0],
                    id: 22,
                    tmdbId: 402,
                    title: "Second synthetic group member",
                  },
                ]
              : referenceScenario === "registration-conflict"
                ? [...rows, { ...rows[0], id: 22 }]
                : referenceScenario === "registration-incomplete"
                  ? rows.map((row) => ({
                      ...row,
                      tvdbId: undefined,
                      tmdbId: undefined,
                    }))
                  : rows;
          if (
            kind === "sonarr" &&
            aggregateMode() &&
            [
              "normal",
              "sonarr-aggregate-enabled",
              "sonarr-canonical-changed",
            ].includes(referenceScenario)
          )
            payload = aggregateRows();
          if (kind === "radarr" && datedMovies) {
            payload = payload.map((row) => ({
              ...row,
              inCinemas: "2025-02-01T00:00:00Z",
              digitalRelease: "2025-03-01T00:00:00Z",
              ...(futureCalendarFixture
                ? {
                    physicalRelease:
                      new Date().toISOString().slice(0, 10) + "T00:00:00Z",
                  }
                : {}),
            }));
          }
          break;
        case basePath + "/api/v3/series/21":
        case basePath + "/api/v3/series/22":
        case basePath + "/api/v3/series/23":
        case basePath + "/api/v3/series/24": {
          const seriesId = Number(req.url.split("/").at(-1));
          if (
            (!episodeMonitoring && !aggregateMode()) ||
            kind !== "sonarr" ||
            (seriesId !== 21 &&
              !episodeMonitoringBatch &&
              !(aggregateMode() && seriesId === 22))
          )
            return res.writeHead(404, headers).end();
          payload = {
            ...rows[0],
            id: seriesId,
            tvdbId:
              aggregateMode() &&
              seriesId === 21 &&
              referenceScenario === "sonarr-canonical-changed"
                ? 420
                : seriesId + 380,
            qualityProfileId: 11,
            path:
              seriesId === 21
                ? "/fixture/private-series"
                : "/fixture/private-series-" + seriesId,
            seasonFolder: true,
            seriesType: "standard",
            monitorNewItems: "none",
            seasons: [
              { seasonNumber: 0, monitored: false },
              { seasonNumber: 1, monitored: true },
            ],
            tags: [12],
          };
          break;
        }
        case basePath + "/api/v3/episode?seriesId=22":
        case basePath + "/api/v3/episode?seriesId=23":
        case basePath + "/api/v3/episode?seriesId=24":
        case basePath + "/api/v3/episode?seriesId=21":
          if (kind !== "sonarr") return res.writeHead(404, headers).end();
          if (episodeMonitoring || aggregateMode()) {
            const seriesId = Number(req.url.split("=").at(-1));
            if (
              seriesId !== 21 &&
              !episodeMonitoringBatch &&
              !(aggregateMode() && seriesId === 22)
            )
              return res.writeHead(404, headers).end();
            payload = monitoringRows.filter((e) => e.seriesId === seriesId);
            break;
          }
          payload = [
            {
              id: 33,
              seriesId: 21,
              seasonNumber: 0,
              episodeNumber: 1,
              title: "Bonus fictif",
              monitored: false,
              episodeFile: { path: "/fixture/private-name" },
            },
            {
              id: 34,
              seriesId: 21,
              seasonNumber: 1,
              episodeNumber: 1,
              title: "Épisode fictif",
              monitored: true,
              hasFile: false,
              airDate: "2024-01-02",
            },
          ];
          if (seasonCalendarFixture)
            payload.push(
              {
                id: 37,
                seriesId: 21,
                seasonNumber: 2,
                episodeNumber: 1,
                title: "Season two date-only",
                monitored: false,
                hasFile: false,
                airDate: new Date().toISOString().slice(0, 10),
              },
              {
                id: 38,
                seriesId: 21,
                seasonNumber: 3,
                episodeNumber: 1,
                title: "Season three premiere",
                monitored: true,
                hasFile: true,
                airDate: "2025-03-01",
                finaleType: "midseason",
              },
              {
                id: 39,
                seriesId: 21,
                seasonNumber: 3,
                episodeNumber: 2,
                title: "Season three declared finale",
                monitored: true,
                hasFile: true,
                airDate: "2025-03-02",
                finaleType: "season",
              },
              {
                id: 40,
                seriesId: 21,
                seasonNumber: 4,
                episodeNumber: 1,
                title: "Unknown end despite reported file",
                monitored: true,
                hasFile: true,
              },
            );
          if (datedEpisodes)
            payload.push(
              {
                id: 35,
                seriesId: 21,
                seasonNumber: 1,
                episodeNumber: 2,
                title: "Épisode diffusé",
                monitored: true,
                hasFile: false,
                airDate: "2024-01-03",
                airDateUtc: "2024-01-03T12:00:00Z",
              },
              {
                id: 36,
                seriesId: 21,
                seasonNumber: 1,
                episodeNumber: 3,
                title: "Épisode futur",
                monitored: true,
                hasFile: false,
                airDate: "2099-01-01",
                airDateUtc: "2099-01-01T12:00:00Z",
              },
            );
          if (releaseSearch && currentFileDeclared)
            payload = payload.map((row) => ({
              ...row,
              hasFile: row.id === 34,
              episodeFileId: row.id === 34 ? 71 : 0,
            }));
          break;
        case basePath + "/api/v3/episode?seriesId=21&includeEpisodeFile=true":
          if (kind !== "sonarr") return res.writeHead(404, headers).end();
          payload = [
            {
              id: 33,
              seriesId: 21,
              seasonNumber: 0,
              episodeNumber: 1,
              title: "Bonus fictif",
              monitored: false,
              hasFile: true,
              episodeFileId: 8,
              episodeFile: {
                id: 8,
                seriesId: 21,
                size: 345_678_901,
                mediaInfo: { resolution: "1920x1080" },
                path: "/fixture/private-name",
              },
            },
          ];
          break;
        case basePath + "/api/v3/movie/21":
          if (kind === "radarr" && detailedLibrary) {
            payload = rows[0];
            break;
          }
          if (kind !== "radarr" || !releaseSearch)
            return res.writeHead(404, headers).end();
          payload = {
            ...rows[0],
            hasFile: currentFileDeclared,
            movieFileId: currentFileDeclared ? 71 : 0,
          };
          break;
        case basePath + "/api/v3/moviefile/71":
        case basePath + "/api/v3/episodefile/71":
          if (
            kind === "radarr" &&
            detailedLibrary &&
            req.url === basePath + "/api/v3/moviefile/71"
          ) {
            payload = rows[0].movieFile;
            break;
          }
          if (
            movieMonitoringCutoff &&
            kind === "radarr" &&
            req.url.endsWith("/moviefile/71") &&
            cutoffQualityId !== null
          ) {
            payload = {
              id: 71,
              movieId: 21,
              size: 80,
              quality: {
                quality: {
                  id: cutoffQualityId,
                  name: "Fixture quality",
                  resolution: 1080,
                },
              },
              customFormatScore: 0,
              customFormats: [],
              languages: [],
              mediaInfo: null,
              path: "/fixture/private-file-name",
            };
            break;
          }
          if (
            !releaseSearch ||
            !currentFileDeclared ||
            req.url !==
              basePath +
                (kind === "radarr"
                  ? "/api/v3/moviefile/71"
                  : "/api/v3/episodefile/71")
          )
            return res.writeHead(404, headers).end();
          payload = {
            id: 71,
            ...(kind === "radarr"
              ? { movieId: 21 }
              : { seriesId: 21, seasonNumber: 1 }),
            size: 80,
            quality: { quality: { id: 4, name: "720p", resolution: 720 } },
            customFormatScore: -3,
            languages: [{ id: 2, name: "French" }],
            mediaInfo: { resolution: "1280x720" },
            path: "/fixture/private-file-name",
          };
          break;
        case basePath + "/api/v3/queue?page=1&pageSize=25&movieIds=21":
        case basePath + "/api/v3/queue?page=1&pageSize=25&seriesIds=21":
          if (
            !releaseSearch ||
            req.url !==
              basePath +
                "/api/v3/queue?page=1&pageSize=25&" +
                (kind === "radarr" ? "movieIds=21" : "seriesIds=21")
          )
            return res.writeHead(404, headers).end();
          payload = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
          break;
        case basePath +
          "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&movieIds=21":
        case basePath +
          "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=21":
          if (
            !releaseSearch ||
            req.url !==
              basePath +
                "/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
                (kind === "radarr"
                  ? "includeMovie=true&movieIds=21"
                  : "includeSeries=true&includeEpisode=true&seriesIds=21")
          )
            return res.writeHead(404, headers).end();
          payload = {
            page: 1,
            pageSize: 25,
            totalRecords: 1,
            records: [
              {
                id: 4,
                ...(kind === "radarr"
                  ? { movieId: 21 }
                  : { seriesId: 21, episodeId: 34 }),
                eventType: "grabbed",
                data: {
                  Protocol: "1",
                  Guid: "https://private.invalid/guid-first",
                  Indexer: "Fixture",
                },
              },
            ],
          };
          break;
        case basePath + "/api/v3/release?movieId=21":
        case basePath + "/api/v3/release?episodeId=34": {
          if (
            !releaseSearch ||
            req.url !==
              basePath +
                (kind === "radarr"
                  ? "/api/v3/release?movieId=21"
                  : "/api/v3/release?episodeId=34")
          )
            return res.writeHead(404, headers).end();
          const mapped =
            kind === "radarr"
              ? { mappedMovieId: 21, tmdbId: 401 }
              : {
                  mappedSeriesId: 21,
                  mappedSeasonNumber: 1,
                  mappedEpisodeNumbers: [1],
                  mappedEpisodeInfo: [
                    { id: 34, seasonNumber: 1, episodeNumber: 1 },
                  ],
                  fullSeason: false,
                };
          const first = {
            ...mapped,
            approved: true,
            rejected: false,
            temporarilyRejected: false,
            downloadAllowed: true,
            title: "Fixture 1080p",
            guid: "https://private.invalid/guid-first",
            indexerId: 7,
            indexer: "Fixture",
            protocol: "usenet",
            rejections: [],
            size: 125,
            customFormatScore: 4,
            quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
            publishDate: "2026-01-01T00:00:00Z",
            releaseGroup: "Fixture",
            languages: [{ id: 1, name: "English" }],
            downloadUrl: "https://private.invalid/no-download",
          };
          payload = [
            first,
            {
              ...first,
              title: "Fixture 720p",
              guid: "https://private.invalid/guid-second",
              size: 65,
              customFormatScore: -3,
              quality: { quality: { id: 4, name: "720p", resolution: 720 } },
              rejected: true,
              rejections: ["Release is blocklisted", "secret/private/path"],
              ...(kind === "sonarr" ? { fullSeason: true } : {}),
            },
          ];
          break;
        }
        case basePath + "/api/v3/qualityprofile":
          if (detailedLibrary && (kind === "radarr" || aggregateMode())) {
            payload = [
              {
                id: 11,
                name:
                  referenceScenario === "profile-renamed"
                    ? "Renamed exact profile"
                    : "Exact fixture profile",
                cutoff: 5,
                upgradeAllowed: true,
                items: [
                  {
                    id: 0,
                    name: null,
                    quality: { id: 5, name: "Fixture 1080p" },
                    allowed: true,
                    items: [],
                  },
                ],
                minFormatScore: -10,
                cutoffFormatScore: 0,
                minUpgradeFormatScore: 0,
                formatItems: [],
              },
            ];
            break;
          }
          if (movieMonitoringCutoff && kind === "radarr") {
            const leaf = (id) => ({
              id: 0,
              name: null,
              quality: { id, name: "Fixture " + id },
              allowed: true,
              items: [],
            });
            payload = [
              {
                id: 11,
                name: "Fixture cutoff",
                cutoff: 1001,
                upgradeAllowed: false,
                items: [
                  leaf(19),
                  {
                    id: 1001,
                    name: "Fixture group",
                    allowed: true,
                    quality: null,
                    items: [leaf(3), leaf(7)],
                  },
                ],
                minFormatScore: 0,
                cutoffFormatScore: cutoffProfileChanged ? 600 : 500,
                minUpgradeFormatScore: 1,
                formatItems: [],
              },
            ];
            break;
          }
          if (referenceScenario === "profiles-refused")
            return res.writeHead(403, headers).end();
          payload = [
            {
              id: 11,
              name:
                product +
                (referenceScenario === "profile-renamed"
                  ? " HD modifié"
                  : " HD recette"),
            },
          ];
          break;
        case basePath + "/api/v3/rootfolder":
          if (referenceScenario === "roots-refused")
            return res.writeHead(403, headers).end();
          payload =
            referenceScenario === "roots-empty"
              ? []
              : [{ id: 31, path: "/demo/" + kind + "-recette" }];
          break;
        default:
          return res.writeHead(404, headers).end();
      }
      res
        .writeHead(200, {
          ...headers,
          "Content-Type": "application/json",
        })
        .end(JSON.stringify(payload));
    },
  );
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  const { port } = server.address();
  const authority = identity + ":" + port;
  const baseUrl = "https://" + authority + basePath;
  const bind = (draftId) => {
    const readOptions = {
      // Only a test runner may use this fixed loopback binding. It must not
      // widen the admission rules for an installation or serve a typed URL.
      admit: (id, url, observedAddresses) =>
        id === draftId &&
        url === baseUrl &&
        observedAddresses.length === 1 &&
        observedAddresses[0] === address
          ? {
              hostname: identity,
              authority,
              port,
              secure: true,
              basePath,
              addresses: [address],
              allowsPeer: (peer) =>
                peer.address === address &&
                peer.port === port &&
                peer.tls.authorized &&
                peer.tls.identity === identity &&
                ["TLSv1.2", "TLSv1.3"].includes(peer.tls.protocol),
            }
          : null,
      connect: async (target, signal) => {
        if (
          !target.secure ||
          target.address !== address ||
          target.port !== port ||
          target.identity !== identity
        )
          throw new Error("Unapproved test destination");
        const raw = connect({ host: address, port });
        try {
          await once(raw, "connect", { signal });
          const channel = await verifyArrTlsSocket(
            raw,
            {
              address,
              port,
              identity,
              ...(trust ? { ca } : {}),
            },
            signal,
          );
          return {
            peer: channel.observe,
            exchange: (...args) => sendOnFixture(channel.socket, ...args),
            close: () => channel.socket.destroy(),
          };
        } catch (error) {
          raw.destroy();
          throw error;
        }
      },
      readKey: async (id) => {
        if (id !== draftId) return null;
        keyReads += 1;
        return Buffer.from(apiKey, "ascii");
      },
    };
    const readStatus = createVerifiedArrStatus(readOptions);
    const readCatalogue = createVerifiedArrFixtureCatalogue(readOptions);
    const readReferences = createVerifiedArrFixtureReferences(readOptions);
    const readRegistration = createVerifiedArrFixtureRegistration(readOptions);
    const input = {
      kind: product,
      instanceId: draftId,
      storedBaseUrl: baseUrl,
      addresses: [address],
    };
    return {
      expectedBaseUrl: baseUrl,
      digest: createHash("sha256").update(apiKey, "ascii").digest(),
      fixtureTransport: Object.freeze({
        admit: readOptions.admit,
        connect: readOptions.connect,
      }),
      pinnedVersion: version,
      readStatus: (permit) => readStatus(input, permit),
      readCatalogue: (permit) => readCatalogue(input, permit),
      async readRegistration(permit) {
        const status = await readStatus(input, permit);
        if (status.state !== "reachable" || status.version !== version)
          return null;
        return readRegistration(input, permit);
      },
      async readReferences(permit) {
        const status = await readStatus(input, permit);
        if (status.state !== "reachable" || status.version !== version) {
          return (await permit.canContinue())
            ? {
                profiles: { state: "unavailable" },
                folders: { state: "unavailable" },
              }
            : null;
        }
        return readReferences(input, permit);
      },
    };
  };
  return {
    apiKey,
    baseUrl,
    ca,
    bind,
    revision: () => revision,
    changeVersion() {
      changedVersion = true;
      revision += 1;
      return () => {
        changedVersion = false;
        revision += 1;
      };
    },
    setReferenceScenario(value) {
      if (
        ![
          "normal",
          "profiles-refused",
          "roots-refused",
          "roots-empty",
          "profile-renamed",
          "group-member-added",
          "sonarr-canonical-changed",
          "sonarr-aggregate-enabled",
          "registration-conflict",
          "registration-incomplete",
          "registration-refused",
        ].includes(value)
      )
        throw new Error("Unapproved fixture situation");
      if (referenceScenario !== value) {
        referenceScenario = value;
        revision += 1;
      }
    },
    setTrust(value) {
      if (trust !== value) {
        trust = value;
        revision += 1;
      }
    },
    setCurrentFile(value) {
      if (!releaseSearch || typeof value !== "boolean")
        throw Error("Invalid fixture file state");
      currentFileDeclared = value;
    },
    countReads: () => ({ keyReads, received }),
    countMoviePosts: () => moviePosts,
    countSeriesPosts: () => seriesPosts,
    setMovieMonitoringCutoffQuality(quality) {
      if (
        !movieMonitoringCutoff ||
        kind !== "radarr" ||
        ![null, 19, 3, 111].includes(quality)
      )
        throw Error("Invalid cutoff fixture state");
      cutoffQualityId = quality;
      monitoredMovies[0].hasFile = quality !== null;
      monitoredMovies[0].movieFileId = quality === null ? 0 : 71;
    },
    changeMovieMonitoringCutoffProfile() {
      if (!movieMonitoringCutoff || kind !== "radarr")
        throw Error("No cutoff fixture");
      cutoffProfileChanged = true;
    },
    countMovieMonitoringPuts: () => movieMonitoringPuts,
    countMovieMonitoringGets: () => movieMonitoringGets,
    movieMonitoringSnapshot: () => monitoredMovies.map((r) => ({ ...r })),
    countEpisodeMonitoringPuts: () => monitoringPuts,
    episodeMonitoringSnapshot: () => monitoringRows.map((r) => ({ ...r })),
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
