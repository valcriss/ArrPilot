import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import { test } from "node:test";
import { URL } from "node:url";
import { Buffer } from "node:buffer";

function readJson(name) {
  return JSON.parse(readFileSync(new URL(name, import.meta.url), "utf8"));
}

const matrix = readJson("./arr-compatibility-matrix.json");
const lock = readJson("./arr-openapi-read-lock.json");

function compareMatrix(coverage, snapshot) {
  assert.equal(coverage.schemaVersion, 1);
  assert.equal(snapshot.schemaVersion, 1);
  assert.deepEqual(Object.keys(coverage.adapters).sort(), ["radarr", "sonarr"]);
  assert.deepEqual(Object.keys(snapshot.sources).sort(), ["radarr", "sonarr"]);
  for (const [kind, entry] of Object.entries(coverage.adapters)) {
    const source = snapshot.sources[kind];
    assert.equal(source.applicationVersion, entry.applicationVersion, kind);
    assert.match(source.blobSha, /^[0-9a-f]{40}$/u);
    assert.match(source.openapiVersion, /^3\.[0-9]+\.[0-9]+$/u);
    const paths = entry.isolatedReadPaths.map(
      (path) => entry.apiPathPrefix + path,
    );
    assert.ok(paths.length > 0);
    assert.equal(new Set(paths).size, paths.length, "Duplicate read path");
    assert.deepEqual(source.get200, paths.sort(), kind + " GET coverage drift");
    assert.ok(Object.keys(source.integerQuery).length > 0);
    for (const [path, names] of Object.entries(source.integerQuery)) {
      assert.ok(
        paths.includes(path),
        "Query path not in GET coverage: " + path,
      );
      assert.ok(names.length > 0);
      assert.deepEqual(
        names,
        [...new Set(names)].sort(),
        "Invalid query parameter list",
      );
    }
  }
}

function blobSha(bytes) {
  return createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex");
}

function compareOriginal(bytes, source) {
  assert.equal(blobSha(bytes), source.blobSha, "Unexpected upstream Git blob");
  const document = JSON.parse(bytes.toString("utf8"));
  assert.equal(document.openapi, source.openapiVersion);
  for (const path of source.get200) {
    const responses = document.paths?.[path]?.get?.responses;
    assert.ok(
      responses && Object.hasOwn(responses, "200"),
      "GET 200 missing: " + path,
    );
  }
  for (const [path, names] of Object.entries(source.integerQuery)) {
    const parameters = document.paths?.[path]?.get?.parameters ?? [];
    for (const name of names) {
      const match = parameters.filter(
        (parameter) => parameter.in === "query" && parameter.name === name,
      );
      assert.equal(
        match.length,
        1,
        "Query parameter missing or duplicated: " + path + " " + name,
      );
      assert.equal(
        match[0].schema?.type,
        "integer",
        "Query parameter type changed: " + path + " " + name,
      );
    }
  }
}

test("the pinned OpenAPI read facts match the isolated compatibility matrix", () => {
  compareMatrix(matrix, lock);
});

test("a new route or binary version cannot silently inherit OpenAPI coverage", () => {
  const change = () => JSON.parse(JSON.stringify(matrix));
  const newPath = change();
  newPath.adapters.sonarr.isolatedReadPaths.push("/unverified");
  assert.throws(() => compareMatrix(newPath, lock), /GET coverage drift/u);
  const newVersion = change();
  newVersion.adapters.radarr.applicationVersion = "0.0.0.0";
  assert.throws(() => compareMatrix(newVersion, lock), /radarr/u);
});

test("source replay requires an exact blob and a documented GET 200", () => {
  const doc = {
    openapi: "3.0.1",
    paths: { "/api/v3/demo": { get: { responses: { 200: {} } } } },
  };
  const bytes = Buffer.from(JSON.stringify(doc));
  const source = {
    blobSha: blobSha(bytes),
    openapiVersion: "3.0.1",
    get200: ["/api/v3/demo"],
    integerQuery: {},
  };
  compareOriginal(bytes, source);
  assert.throws(
    () => compareOriginal(Buffer.from("different"), source),
    /Unexpected upstream Git blob/u,
  );
  doc.paths["/api/v3/demo"] = { post: { responses: { 200: {} } } };
  const changed = Buffer.from(JSON.stringify(doc));
  assert.throws(
    () => compareOriginal(changed, { ...source, blobSha: blobSha(changed) }),
    /GET 200 missing/u,
  );
});

test("source replay detects missing, moved and changed query parameters", () => {
  const path = "/api/v3/demo";
  function replay(parameters) {
    const bytes = Buffer.from(
      JSON.stringify({
        openapi: "3.0.1",
        paths: { [path]: { get: { responses: { 200: {} }, parameters } } },
      }),
    );
    compareOriginal(bytes, {
      blobSha: blobSha(bytes),
      openapiVersion: "3.0.1",
      get200: [path],
      integerQuery: { [path]: ["page"] },
    });
  }
  const page = { in: "query", name: "page", schema: { type: "integer" } };
  replay([page, { ...page, name: "unused" }]);
  assert.throws(() => replay([]), /Query parameter missing/u);
  assert.throws(
    () => replay([{ ...page, in: "header" }]),
    /Query parameter missing/u,
  );
  assert.throws(
    () => replay([page, page]),
    /Query parameter missing or duplicated/u,
  );
  assert.throws(
    () => replay([{ ...page, schema: { type: "string" } }]),
    /Query parameter type changed/u,
  );
});

const sonarr = process.env.ARR_SONARR_OPENAPI;
const radarr = process.env.ARR_RADARR_OPENAPI;
if (sonarr !== undefined || radarr !== undefined) {
  test("the supplied official OpenAPI files reproduce the committed read facts", () => {
    assert.ok(sonarr && radarr, "Both local upstream file paths are required");
    compareOriginal(readFileSync(sonarr), lock.sources.sonarr);
    compareOriginal(readFileSync(radarr), lock.sources.radarr);
  });
}
