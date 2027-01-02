import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { test } from "node:test";
import { URL } from "node:url";
import {
  createLocalArrReadFixture,
  createLocalArrQueueFixture,
  createLocalRadarrMovieFileFixture,
  createLocalSonarrEpisodeFixture,
} from "../dist/infrastructure/local-arr-read-fixture.js";
import { projectDemoArrQueue } from "../dist/application/demo-arr-queue.js";
import { projectDemoSonarrEpisodes } from "../dist/application/demo-sonarr-episodes.js";
import { createLocalRadarrMoviesReader } from "../dist/infrastructure/local-radarr-movies-reader.js";
import { createLocalSonarrSeriesReader } from "../dist/infrastructure/local-sonarr-series-reader.js";
import { projectDemoRadarrWorks } from "../dist/application/demo-work-projection.js";
import { projectDemoRadarrFile } from "../dist/application/demo-radarr-movie-file.js";
import { startDualArrHttpFixture } from "./dual-arr-http-fixture.mjs";
import { checkArrReadParity } from "./sonarr-read-parity.mjs";
import { checkRadarrEmptyFileCatalogue } from "./radarr-file-read-proof.mjs";
import {
  checkArrReferenceLists,
  pinnedSonarrDefaultProfileNames,
  createArrReferenceReader,
} from "./arr-reference-read-proof.mjs";

import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope } from "@arrpilot/security";
import { fixture } from "./bootstrap-fixture.mjs";
import { initializeOfflineAdministrator } from "../dist/infrastructure/offline-bootstrap.js";

import { createLocalArrDraftPreview } from "../dist/infrastructure/local-arr-draft-preview.js";

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createIsolatedArrPublication } from "../dist/application/isolated-arr-publication.js";
import { openIsolatedArrPublicationStore } from "./isolated-arr-publication-store.mjs";

const queryContract = JSON.parse(
  readFileSync(
    new URL("./arr-openapi-read-lock.json", import.meta.url),
    "utf8",
  ),
);

function assertQueriesMatchOpenApi(kind, requests) {
  const expected = queryContract.sources[kind].integerQuery;
  const seen = new Set();
  for (const [method, target] of requests) {
    const url = new URL(target, "http://127.0.0.1");
    assert.ok(url.pathname.startsWith("/compat/"));
    const path = url.pathname.slice("/compat".length);
    if (!url.search && !Object.hasOwn(expected, path)) continue;
    assert.equal(method, "GET");
    assert.ok(Object.hasOwn(expected, path), "Undeclared query path: " + path);
    assert.deepEqual([...url.searchParams.keys()].sort(), expected[path], path);
    for (const [, value] of url.searchParams) {
      assert.match(value, /^-?\d+$/u);
      assert.ok(Number.isSafeInteger(Number(value)));
    }
    seen.add(path);
  }
  assert.deepEqual([...seen].sort(), Object.keys(expected).sort());
}

test("the authenticated web and MCP handler share a read-only Sonarr projection", async () => {
  const key = "test-fixture-sonarr-key";
  const requests = [];
  let library = [];
  let queueTotal = 0;
  const queuePath = "/compat/api/v3/queue?page=1&pageSize=25";
  const visible = {
    id: 21,
    title: "Le Phare en carton",
    year: 2024,
    monitored: true,
  };
  const server = createServer((request, response) => {
    requests.push([request.method, request.url, request.headers["x-api-key"]]);
    if (request.headers["x-api-key"] !== key) {
      response.writeHead(401, { Connection: "close" }).end();
      return;
    }
    const body =
      request.url === "/compat/api/v3/episode?seriesId=21"
        ? [
            {
              id: 8,
              seriesId: 21,
              seasonNumber: 1,
              episodeNumber: 1,
              monitored: true,
              hasFile: false,
              airDate: "2024-01-02",
            },
          ]
        : request.url === queuePath
          ? {
              page: 1,
              pageSize: 25,
              totalRecords: queueTotal,
              records: Array.from(
                { length: Math.min(queueTotal, 25) },
                (_, index) => ({
                  id: index + 1,
                  status: "completed",
                  trackedDownloadState: "imported",
                }),
              ),
            }
          : library;
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(body));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  const { port } = server.address();
  async function stop() {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
  try {
    await checkArrReadParity({
      read: createLocalSonarrSeriesReader({ port, key, basePath: "/compat" }),
      stop,
      readEpisodes: (id, reject) =>
        createLocalSonarrEpisodeFixture(
          id,
          (raw) => projectDemoSonarrEpisodes(id, raw),
          {
            port,
            key: reject ? "invalid-test-key-not-from-user" : key,
            basePath: "/compat",
          },
        )(),
      readQueue: (reject) =>
        createLocalArrQueueFixture(
          "Sonarr",
          (raw) => projectDemoArrQueue("sonarr", raw),
          {
            port,
            key: reject ? "invalid-test-key-not-from-user" : key,
            basePath: "/compat",
          },
        )(),
      preparePartialQueue: () => {
        queueTotal = 26;
        return () => {
          queueTotal = 0;
        };
      },
      populate: async () => {
        library = [{ ...visible, overview: "Payload excluded from ArrPilot" }];
        return { series: [visible] };
      },
    });
    assertQueriesMatchOpenApi("sonarr", requests);
    const episodeReads = requests.filter(([, path]) =>
      path.includes("/episode?"),
    );
    assert.deepEqual(episodeReads, [
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      ["GET", "/compat/api/v3/episode?seriesId=21", key],
      [
        "GET",
        "/compat/api/v3/episode?seriesId=21",
        "invalid-test-key-not-from-user",
      ],
      [
        "GET",
        "/compat/api/v3/episode?seriesId=21",
        "invalid-test-key-not-from-user",
      ],
    ]);
    const seriesReads = requests.filter(([, path]) => path.endsWith("/series"));
    const queueReads = requests.filter(([, path]) => path === queuePath);
    assert.deepEqual(
      queueReads,
      [
        key,
        key,
        "invalid-test-key-not-from-user",
        "invalid-test-key-not-from-user",
        key,
        key,
        key,
        key,
      ].map((observedKey) => ["GET", queuePath, observedKey]),
    );
    assert.equal(seriesReads.length, 20);
    for (const observed of seriesReads)
      assert.deepEqual(observed, ["GET", "/compat/api/v3/series", key]);
    assert.equal(
      requests.length,
      seriesReads.length + episodeReads.length + queueReads.length,
    );
  } finally {
    await stop();
  }
});

test("the authenticated web and MCP handler share a read-only Radarr projection", async () => {
  const key = "test-fixture-radarr-key";
  const requests = [];
  let library = [];
  let queueTotal = 0;
  const queuePath = "/compat/api/v3/queue?page=1&pageSize=25";
  const visible = {
    id: 21,
    title: "L'Île en papier",
    year: 2024,
    monitored: true,
    hasFile: false,
  };
  const server = createServer((request, response) => {
    requests.push([request.method, request.url, request.headers["x-api-key"]]);
    if (request.headers["x-api-key"] !== key) {
      response.writeHead(401, { Connection: "close" }).end();
      return;
    }
    const body =
      request.url === queuePath
        ? {
            page: 1,
            pageSize: 25,
            totalRecords: queueTotal,
            records: Array.from(
              { length: Math.min(queueTotal, 25) },
              (_, index) => ({
                id: index + 1,
                status: "completed",
                trackedDownloadState: "imported",
              }),
            ),
          }
        : library;
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(body));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  const { port } = server.address();
  async function stop() {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  }
  try {
    await checkArrReadParity({
      kind: "radarr",
      read: createLocalRadarrMoviesReader({ port, key, basePath: "/compat" }),
      expectedFilmDateSources: ["digital", "physical"],
      readFilmWorks: (source) =>
        createLocalArrReadFixture(
          "Radarr",
          (raw) => projectDemoRadarrWorks(source, raw),
          { port, key, basePath: "/compat" },
        )(),
      readQueue: (reject) =>
        createLocalArrQueueFixture(
          "Radarr",
          (raw) => projectDemoArrQueue("radarr", raw),
          {
            port,
            key: reject ? "invalid-test-key-not-from-user" : key,
            basePath: "/compat",
          },
        )(),
      preparePartialQueue: () => {
        queueTotal = 26;
        return () => {
          queueTotal = 0;
        };
      },
      stop,
      populate: async () => {
        library = [
          {
            ...visible,
            overview: "Payload excluded from ArrPilot",
            minimumAvailability: "released",
            digitalRelease: "2024-01-02",
            physicalRelease: "2024-01-02",
          },
        ];
        return { movies: [visible] };
      },
    });
    // The three accessible snapshots (empty, populated, regranted) each
    // cause six film GETs, plus four for the unavailable and partial cases.
    // Signed-out and revoked reads never call Radarr.
    assertQueriesMatchOpenApi("radarr", requests);
    const filmReads = requests.filter(([, path]) => path.endsWith("/movie"));
    const queueReads = requests.filter(([, path]) => path === queuePath);
    assert.deepEqual(
      filmReads,
      Array.from({ length: 22 }, () => ["GET", "/compat/api/v3/movie", key]),
    );
    assert.deepEqual(
      queueReads,
      [
        key,
        key,
        key,
        key,
        "invalid-test-key-not-from-user",
        "invalid-test-key-not-from-user",
        key,
        key,
        key,
        key,
      ].map((observedKey) => ["GET", queuePath, observedKey]),
    );
    assert.equal(requests.length, filmReads.length + queueReads.length);
  } finally {
    await stop();
  }
});

async function openCatalogueFixture(path, key, readBody) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push([request.method, request.url, request.headers["x-api-key"]]);
    if (
      request.method !== "GET" ||
      request.url !== path ||
      request.headers["x-api-key"] !== key
    ) {
      response.writeHead(401, { Connection: "close" }).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(readBody()));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  return {
    requests,
    port: server.address().port,
    async stop() {
      if (server.listening)
        await new Promise((resolve) => server.close(resolve));
    },
  };
}

test("two local HTTP sources remain independent in the Web and MCP", async () => {
  const series = {
    id: 21,
    title: "Le Phare en carton",
    year: 2024,
    monitored: true,
  };
  const movie = {
    id: 21,
    title: "L’Île en papier",
    year: 2024,
    monitored: true,
    hasFile: false,
  };
  let seriesRows = [];
  const sonarrKey = "mixed-test-sonarr";
  const radarrKey = "mixed-test-radarr";
  const sonarrPath = "/compat/api/v3/series";
  const radarrPath = "/compat/api/v3/movie";
  const sonarr = await openCatalogueFixture(
    sonarrPath,
    sonarrKey,
    () => seriesRows,
  );
  try {
    const radarr = await openCatalogueFixture(radarrPath, radarrKey, () => [
      movie,
    ]);
    try {
      await checkArrReadParity({
        read: createLocalSonarrSeriesReader({
          port: sonarr.port,
          key: sonarrKey,
          basePath: "/compat",
        }),
        peer: {
          read: createLocalRadarrMoviesReader({
            port: radarr.port,
            key: radarrKey,
            basePath: "/compat",
          }),
          library: { movies: [movie] },
        },
        populate: async () => {
          seriesRows = [series];
          return { series: [series] };
        },
        stop: () => sonarr.stop(),
      });
      // Shared native IDs are scoped to their source. All calls to the
      // revoked primary are suppressed while the peer remains accessible.
      assert.deepEqual(
        sonarr.requests,
        Array.from({ length: 12 }, () => ["GET", sonarrPath, sonarrKey]),
      );
      assert.deepEqual(
        radarr.requests,
        Array.from({ length: 14 }, () => ["GET", radarrPath, radarrKey]),
      );
    } finally {
      await radarr.stop();
    }
  } finally {
    await sonarr.stop();
  }
});

test("the catalogue readers enforce the projected field types without exposing extra fields", async () => {
  const common = {
    id: 21,
    title: "Catalogue fictif",
    year: 2024,
    monitored: false,
  };
  const cases = [
    {
      kind: "sonarr",
      bucket: "series",
      row: common,
      createReader: createLocalSonarrSeriesReader,
    },
    {
      kind: "radarr",
      bucket: "movies",
      row: { ...common, hasFile: false },
      createReader: createLocalRadarrMoviesReader,
    },
  ];
  for (const { kind, bucket, row, createReader } of cases) {
    const { path, fields } = queryContract.sources[kind].catalogue;
    assert.deepEqual(Object.keys(fields).sort(), Object.keys(row).sort(), kind);
    const key = "test-catalogue-" + kind;
    const unavailable =
      kind === "sonarr"
        ? "Local Sonarr series unavailable"
        : "Local Radarr movies unavailable";
    let payload = [{ ...row, overview: "Excluded from the projection" }];
    const fixture = await openCatalogueFixture(
      "/compat" + path,
      key,
      () => payload,
    );
    try {
      const read = createReader({
        port: fixture.port,
        key,
        basePath: "/compat",
      });
      assert.deepEqual(await read(), { [bucket]: [row] });
      payload = { results: [row] };
      await assert.rejects(
        read,
        { message: unavailable },
        kind + " rejects a non-array response",
      );
      for (const field of Object.keys(row)) {
        const incomplete = { ...row };
        delete incomplete[field];
        payload = [incomplete];
        await assert.rejects(
          read,
          { message: unavailable },
          kind + " missing " + field,
        );
        payload = [
          {
            ...row,
            [field]: typeof row[field] === "string" ? 42 : String(row[field]),
          },
        ];
        await assert.rejects(
          read,
          { message: unavailable },
          kind + " wrong type for " + field,
        );
      }
    } finally {
      await fixture.stop();
    }
  }
});

test("episode and queue projections keep verified absence distinct from uncertainty", () => {
  const episode = {
    id: 2,
    seriesId: 21,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: false,
  };
  const [missing] = projectDemoSonarrEpisodes(21, [episode]);
  assert.equal(missing.monitored, true);
  assert.equal(missing.hasFile, false);
  assert.deepEqual(projectDemoSonarrEpisodes(21, []), []);
  assert.equal(
    projectDemoSonarrEpisodes(21, [{ ...episode, seriesId: 22 }]),
    null,
  );
  assert.equal(
    projectDemoSonarrEpisodes(21, [{ ...episode, hasFile: "false" }]),
    null,
  );
  for (const [kind, binding, expected] of [
    ["sonarr", { seriesId: 21, episodeId: 2 }, "21:2"],
    ["radarr", { movieId: 21 }, "21"],
  ]) {
    const empty = { page: 1, pageSize: 25, totalRecords: 0, records: [] };
    const download = { id: 7, status: "downloading", ...binding };
    const active = { ...empty, totalRecords: 1, records: [download] };
    assert.deepEqual(projectDemoArrQueue(kind, empty), new Set());
    assert.deepEqual(projectDemoArrQueue(kind, active), new Set([expected]));
    assert.equal(
      projectDemoArrQueue(kind, { ...active, totalRecords: 2 }),
      null,
    );
    assert.equal(
      projectDemoArrQueue(kind, {
        ...active,
        records: [{ id: 7, status: "downloading" }],
      }),
      null,
    );
    assert.equal(
      projectDemoArrQueue(kind, {
        ...active,
        records: [{ ...download, status: "unknownNewState" }],
      }),
      null,
    );
    assert.equal(projectDemoArrQueue(kind, { ...empty, records: null }), null);
  }
});

test("the Radarr file reader distinguishes an authorized empty list from a denied read", async () => {
  const key = "test-fixture-empty-movie-file";
  const path = "/compat/api/v3/moviefile?movieId=21";
  const fixture = await openCatalogueFixture(path, key, () => []);
  try {
    await checkRadarrEmptyFileCatalogue(21, {
      port: fixture.port,
      key,
      basePath: "/compat",
    });
    assert.deepEqual(fixture.requests, [
      ["GET", path, key],
      ["GET", path, "invalid-test-key-not-from-user"],
    ]);
  } finally {
    await fixture.stop();
  }
});

test("the Web and MCP retain the Radarr film when resolution is refused, then recover", async () => {
  const key = "test-fictional-radarr-metadata";
  const movie = {
    id: 21,
    title: "Métadonnées fictives",
    year: 2024,
    monitored: true,
    hasFile: false,
  };
  let catalogue = [];
  let files = [];
  const server = createServer((request, response) => {
    const route = request.url;
    if (request.method !== "GET" || request.headers["x-api-key"] !== key) {
      response.writeHead(401).end();
      return;
    }
    const payload =
      route === "/compat/api/v3/movie"
        ? catalogue
        : route === "/compat/api/v3/moviefile?movieId=21"
          ? files
          : null;
    if (payload === null) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(payload));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  const options = { port: server.address().port, key, basePath: "/compat" };
  const stop = async () => {
    if (server.listening) await new Promise((resolve) => server.close(resolve));
  };
  try {
    await checkArrReadParity({
      kind: "radarr",
      read: createLocalRadarrMoviesReader(options),
      stop,
      populate: async () => {
        catalogue = [
          {
            ...movie,
            minimumAvailability: "released",
            digitalRelease: "2024-01-02",
            physicalRelease: "2024-01-02",
          },
        ];
        return { movies: [movie] };
      },
      expectedFilmDateSources: ["digital", "physical"],
      readFilmWorks: (source) =>
        createLocalArrReadFixture(
          "Radarr",
          (raw) => projectDemoRadarrWorks(source, raw),
          options,
        )(),
      prepareFilmMetadata: async () => {
        catalogue = [{ ...catalogue[0], hasFile: true }];
        files = [
          { id: 7, movieId: 21, quality: { quality: { resolution: 1080 } } },
        ];
        return { movies: [{ ...movie, hasFile: true }] };
      },
      readFilmResolution: async (movieId, reject) => {
        const observation = await createLocalRadarrMovieFileFixture(
          movieId,
          (raw) => projectDemoRadarrFile(movieId, raw),
          reject
            ? { ...options, key: "invalid-test-key-not-from-user" }
            : options,
        )();
        return observation.resolution;
      },
    });
  } finally {
    await stop();
  }
});

test("Sonarr and Radarr read native profiles and distinguish an empty root list from refused access", async () => {
  const key = "test-fictional-arr-references";
  const requests = [];
  const profilePath = "/compat/api/v3/qualityprofile";
  const folderPath = "/compat/api/v3/rootfolder";
  const server = createServer((request, response) => {
    const allowed = request.headers["x-api-key"] === key;
    requests.push([request.method, request.url, allowed]);
    if (request.method !== "GET" || !allowed) {
      response.writeHead(401).end();
      return;
    }
    const rows =
      request.url === profilePath
        ? [{ id: 5, name: "Profil fictif" }]
        : request.url === folderPath
          ? []
          : null;
    if (rows === null) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(rows));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  try {
    for (const kind of ["Sonarr", "Radarr"]) {
      await checkArrReferenceLists(kind, {
        port: server.address().port,
        key,
        basePath: "/compat",
      });
      assert.deepEqual(requests.splice(0), [
        ["GET", profilePath, true],
        ["GET", folderPath, true],
        ["GET", profilePath, false],
        ["GET", folderPath, false],
        ["GET", profilePath, true],
        ["GET", folderPath, true],
      ]);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("pinned fresh Sonarr reference readiness waits for the final native profile before strict parity", async () => {
  const key = "test-fictional-sonarr-profile-startup";
  const requests = [];
  let reads = 0;
  const profilePath = "/compat/api/v3/qualityprofile";
  const folderPath = "/compat/api/v3/rootfolder";
  const all = pinnedSonarrDefaultProfileNames.map((name, i) => ({
    id: i + 1,
    name,
  }));
  const server = createServer((request, response) => {
    const allowed = request.headers["x-api-key"] === key;
    requests.push([request.method, request.url, allowed]);
    if (request.method !== "GET" || !allowed) {
      response.writeHead(401).end();
      return;
    }
    const rows =
      request.url === profilePath
        ? ++reads === 1
          ? all.slice(0, -1)
          : all
        : request.url === folderPath
          ? []
          : null;
    if (rows === null) {
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/json",
        Connection: "close",
      })
      .end(JSON.stringify(rows));
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  try {
    assert.deepEqual(
      await checkArrReferenceLists(
        "Sonarr",
        {
          port: server.address().port,
          key,
          basePath: "/compat",
        },
        pinnedSonarrDefaultProfileNames,
      ),
      all,
    );
    assert.deepEqual(requests, [
      ["GET", profilePath, true],
      ["GET", profilePath, true],
      ["GET", folderPath, true],
      ["GET", profilePath, false],
      ["GET", folderPath, false],
      ["GET", profilePath, true],
      ["GET", folderPath, true],
    ]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("authenticated destination settings preserve native profiles, empty roots, and grant boundaries", async () => {
  const key = "test-fictional-web-destination";
  const profilePath = "/compat/api/v3/qualityprofile";
  const folderPath = "/compat/api/v3/rootfolder";
  const nativeProfiles = [
    { id: 5, name: "Profil fictif", extra: "not projected" },
  ];
  const cases = [
    [
      "sonarr",
      "Sonarr",
      "/compat/api/v3/series",
      createLocalSonarrSeriesReader,
    ],
    ["radarr", "Radarr", "/compat/api/v3/movie", createLocalRadarrMoviesReader],
  ];
  for (const [kind, vendor, cataloguePath, createReader] of cases) {
    const requests = [];
    const server = createServer((request, response) => {
      const allowed = request.headers["x-api-key"] === key;
      if (request.url !== cataloguePath) {
        requests.push([request.method, request.url, allowed]);
      }
      if (request.method !== "GET" || !allowed) {
        response.writeHead(401).end();
        return;
      }
      const payload =
        request.url === profilePath
          ? nativeProfiles
          : [folderPath, cataloguePath].includes(request.url)
            ? []
            : null;
      if (payload === null) {
        response.writeHead(404).end();
        return;
      }
      response
        .writeHead(200, {
          "Content-Type": "application/json",
          Connection: "close",
        })
        .end(JSON.stringify(payload));
    });
    const ready = once(server, "listening");
    server.listen(0, "127.0.0.1");
    await ready;
    const stop = async () => {
      if (server.listening)
        await new Promise((resolve) => server.close(resolve));
    };
    try {
      const options = { port: server.address().port, key, basePath: "/compat" };
      await checkArrReadParity({
        kind,
        read: createReader(options),
        stop,
        destinationReferences: {
          profiles: [{ id: 5, name: "Profil fictif" }],
          read: createArrReferenceReader(vendor, options),
        },
      });
      assert.deepEqual(
        requests,
        [true, false, true, true].flatMap((accepted) => [
          ["GET", profilePath, true],
          ["GET", folderPath, accepted],
        ]),
      );
    } finally {
      await stop();
    }
  }
});

test("one dual-source Web and MCP journey keeps evidence and grants separate", async () => {
  const simulated = await startDualArrHttpFixture({ observe: true });
  const { sonarr, radarr } = simulated;
  try {
    await checkArrReadParity({
      peer: {},
      stop: sonarr.stop,
      dual: {
        sonarr: sonarr.config,
        radarr: radarr.config,
        requestCounts: () => [sonarr.requests.length, radarr.requests.length],
        changeSonarrIdentity(change) {
          const restore = simulated.changeSonarrIdentity(change);
          const before = sonarr.requests.length;
          return () => {
            restore();
            const sample = sonarr.requests.slice(before);
            assert.ok(sample.length > 0);
            assert.ok(
              sample.every(([, path]) => path.endsWith("/system/status")),
            );
          };
        },
      },
      populate: simulated.populate,
    });
    assert.ok(sonarr.requests.some(([, path]) => path.includes("/episode?")));
    assert.ok(radarr.requests.some(([, path]) => path.endsWith("/movie")));
    for (const { config, requests } of [sonarr, radarr])
      assert.ok(
        requests.every(
          ([method, , key]) => method === "GET" && key === config.key,
        ),
      );
  } finally {
    await simulated.close();
  }
});

test("the private draft binding reflects an exact current connection without returning secrets", async (t) => {
  let close;
  t.after(() => close?.());
  const { file, input, withDb } = await fixture(t);
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  close = lease.release;
  const vault = createSecretEnvelope(
    "fixture-key",
    new Map([["fixture-key", randomBytes(32)]]),
  );
  const firstUrl = "http://127.0.0.1:32100/compat";
  const secondUrl = "http://127.0.0.1:32101/compat";
  const apiKey = randomBytes(24).toString("base64url");
  const draft = await lease.createArrDraft(
    admin.id,
    { kind: "sonarr", name: "Disposable", baseUrl: firstUrl, apiKey },
    vault,
  );
  assert.ok(draft);
  withDb((db) => {
    db.prepare(
      "INSERT INTO user_accounts (id,email_normalized,is_active,role_key,created_at) VALUES (?,?,1,'observer',?)",
    ).run(
      "observer",
      "fixture.observer@example.invalid",
      new Date().toISOString(),
    );
  });
  const expected = createHash("sha256").update(apiKey).digest();
  let clear;
  let opens = 0;
  let context;
  const open = (encoded, bound) => {
    opens++;
    context = bound;
    clear = vault.open(encoded, bound);
    return clear;
  };
  const binding = (actor, id, url, key = expected, decrypt = open) =>
    lease.readPrivateArrDraftBinding(actor, id, url, key, decrypt);
  assert.equal(
    await binding(admin.id, draft.id, firstUrl, Buffer.alloc(32)),
    null,
  );
  assert.ok(clear.byteLength > 0 && clear.every((byte) => byte === 0));
  assert.equal(
    await binding(admin.id, draft.id, firstUrl, expected, () => null),
    null,
  );
  assert.equal(
    await binding(admin.id, draft.id, firstUrl, expected, () => {
      throw new Error("unavailable test vault");
    }),
    null,
  );
  const first = await binding(admin.id, draft.id, firstUrl);
  assert.ok(first);
  assert.deepEqual(context, {
    purpose: "arr-api-key",
    ownerId: "arrpilot-instance",
    recordId: draft.id,
  });
  assert.ok(clear.every((byte) => byte === 0));
  const openCount = opens;
  assert.deepEqual(Object.keys(first).sort(), [
    "baseUrl",
    "id",
    "kind",
    "revision",
  ]);
  assert.match(first.revision, /^[a-f0-9]{64}$/u);
  assert.equal(JSON.stringify(first).includes(apiKey), false);
  assert.equal(await binding("observer", draft.id, firstUrl), null);
  assert.equal(await binding(admin.id, draft.id, secondUrl), null);
  assert.equal(opens, openCount);
  assert.deepEqual(await lease.readArrReadScope(admin.id), []);

  assert.equal(
    await lease.renameArrDraft(admin.id, {
      draftId: draft.id,
      expectedName: "Disposable",
      name: "Renamed",
    }),
    "changed",
  );
  assert.deepEqual(await binding(admin.id, draft.id, firstUrl), first);
  for (const [before, after] of [
    [firstUrl, secondUrl],
    [secondUrl, firstUrl],
  ]) {
    assert.equal(
      await lease.changeArrDraftAddress(admin.id, {
        draftId: draft.id,
        expectedBaseUrl: before,
        baseUrl: after,
      }),
      "changed",
    );
    assert.equal(await binding(admin.id, draft.id, after), null);
  }
  assert.equal(
    await lease.addArrDraftKey(
      admin.id,
      {
        draftId: draft.id,
        expectedBaseUrl: firstUrl,
        apiKey,
      },
      vault,
    ),
    "changed",
  );
  const rekeyed = await binding(admin.id, draft.id, firstUrl);
  assert.notEqual(rekeyed?.revision, first.revision);

  withDb((db) =>
    db
      .prepare("UPDATE user_accounts SET is_active = 0 WHERE id = ?")
      .run(admin.id),
  );
  assert.equal(await binding(admin.id, draft.id, firstUrl), null);
});

test("the approved local draft connects only to its own disposable catalogue", async (t) => {
  let release;
  let stop;
  t.after(async () => {
    await release?.();
    await stop?.();
  });
  const { file, input } = await fixture(t);
  const admin = await initializeOfflineAdministrator(file, input);
  assert.equal(admin.kind, "created");
  const lease = await acquireStartupDatabase(file);
  assert.equal(lease.status, "verified");
  release = lease.release;
  const vault = createSecretEnvelope(
    "fixture-key",
    new Map([["fixture-key", randomBytes(32)]]),
  );
  const sources = await startDualArrHttpFixture({
    observe: true,
    populated: true,
  });
  stop = sources.close;
  const { sonarr, radarr } = sources;
  const config = sonarr.config;
  const url = "http://127.0.0.1:" + config.port + config.basePath;
  const draft = await lease.createArrDraft(
    admin.id,
    { kind: "sonarr", name: "Disposable", baseUrl: url, apiKey: config.key },
    vault,
  );
  assert.ok(draft);
  const wrong = await lease.createArrDraft(
    admin.id,
    {
      kind: "sonarr",
      name: "Another draft",
      baseUrl: url,
      apiKey: radarr.config.key,
    },
    vault,
  );
  assert.ok(wrong);
  const create = (draftId, pinnedVersion = config.pinnedVersion) =>
    createLocalArrDraftPreview({
      kind: "sonarr",
      sourceId: "sonarr-preview",
      draftId,
      connection: config,
      pinnedVersion,
      readBinding: (actor, id, approved, digest) =>
        lease.readPrivateArrDraftBinding(
          actor,
          id,
          approved,
          digest,
          vault.open,
        ),
    });
  const preview = create(draft.id);
  assert.deepEqual(await create(wrong.id).validate(admin.id, wrong.id), {
    state: "not-validated",
  });
  assert.deepEqual(await preview.validate(admin.id, wrong.id), {
    state: "not-validated",
  });
  assert.deepEqual(await preview.read(admin.id, draft.id), {
    state: "not-validated",
  });
  assert.deepEqual(sonarr.requests, []);
  assert.deepEqual(
    await create(draft.id, "1.0.0.1").validate(admin.id, draft.id),
    { state: "unavailable" },
  );
  assert.deepEqual(await preview.validate(admin.id, draft.id), {
    state: "validated",
    sourceId: "sonarr-preview",
  });
  const result = await preview.read(admin.id, draft.id);
  assert.equal(result.state, "available");
  assert.deepEqual(
    result.library.sources.map(({ id }) => id),
    ["sonarr-preview"],
  );
  assert.deepEqual(
    result.library.sources[0].library.series.map(({ title }) => title),
    ["Série fictive"],
  );
  assert.ok(!JSON.stringify(result).includes(config.key));
  assert.deepEqual(radarr.requests, []);

  await sonarr.stop();
  assert.deepEqual(await preview.read(admin.id, draft.id), {
    state: "unavailable",
  });
  assert.equal(
    await lease.changeArrDraftAddress(admin.id, {
      draftId: draft.id,
      expectedBaseUrl: url,
      baseUrl: "https://not-approved.invalid/",
    }),
    "changed",
  );
  assert.deepEqual(await preview.read(admin.id, draft.id), {
    state: "not-validated",
  });
  assert.deepEqual(await lease.readArrReadScope(admin.id), []);
});

test("the approved fixture publication and its explicit grant survive a store reopen", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-publication-proof-"));
  const file = join(temp, "isolated.sqlite");
  let db;
  t.after(async () => {
    db?.close();
    await rm(temp, { recursive: true, force: true });
  });
  const scope = "a".repeat(64);
  const binding = "b".repeat(64);
  let validated = true;
  function reopen() {
    db?.close();
    db = new DatabaseSync(file);
    const store = openIsolatedArrPublicationStore(db, scope);
    assert.throws(
      () => openIsolatedArrPublicationStore(db, "c".repeat(64)),
      /unavailable/,
    );
    return createIsolatedArrPublication({
      owner: "fixture-admin",
      viewer: "fixture-observer",
      sourceId: "sonarr-publication",
      kind: "sonarr",
      store,
      canAdminister: async () => true,
      canObserve: async () => true,
      readBinding: async () => binding,
      readValidatedBinding: async () => (validated ? binding : null),
      readFixture: async () => ({
        sources: [
          {
            id: "sonarr-publication",
            kind: "sonarr",
            status: "available",
            library: { series: [] },
          },
        ],
      }),
    });
  }
  let gate = reopen();
  const published = await gate.change("fixture-admin", "publish", "initial");
  assert.equal(published.state, "available");
  assert.deepEqual(await gate.read("fixture-observer"), { sources: [] });
  const staleChange = await gate.change("fixture-admin", "grant", randomUUID());
  assert.equal(staleChange.state, "stale");
  const granted = await gate.change(
    "fixture-admin",
    "grant",
    published.generation,
  );
  assert.equal(granted.viewerAllowed, true);
  validated = false;

  gate = reopen();
  const snapshot = await gate.read("fixture-observer");
  assert.equal(snapshot.sources[0].id, "sonarr-publication");
  assert.deepEqual(snapshot.sources[0].library, { series: [] });
  const revoked = await gate.change(
    "fixture-admin",
    "revoke",
    granted.generation,
  );
  assert.equal(revoked.viewerAllowed, false);
  gate = reopen();
  assert.deepEqual(await gate.read("fixture-observer"), { sources: [] });
  assert.equal(
    (await gate.read("fixture-admin")).sources[0].id,
    "sonarr-publication",
  );
  const stopped = await gate.change(
    "fixture-admin",
    "withdraw",
    revoked.generation,
  );
  assert.equal(stopped.published, false);
  assert.deepEqual(await reopen().read("fixture-admin"), { sources: [] });
});
