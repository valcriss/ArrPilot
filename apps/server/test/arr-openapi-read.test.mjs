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
    assert.ok(
      paths.includes(source.queue.path),
      "Queue path not in GET coverage",
    );
    if (kind === "sonarr") {
      assert.ok(
        paths.includes(source.episodes.path),
        "Episode path not in GET coverage",
      );
    } else {
      assert.equal(source.episodes, undefined);
    }
    assert.ok(
      paths.includes(source.catalogue.path),
      "Catalogue path not in GET coverage",
    );
    assert.ok(Object.keys(source.catalogue.fields).length > 0);
    for (const type of Object.values(source.catalogue.fields)) {
      assert.ok(
        ["integer", "string", "boolean"].includes(type),
        "Unsupported field type",
      );
    }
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
  if (source.episodes !== undefined)
    compareCatalogue(document, source.episodes);
  if (source.queue !== undefined) compareQueue(document, source.queue);
  if (source.catalogue !== undefined)
    compareCatalogue(document, source.catalogue);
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

function compareCatalogue(document, { path, itemSchema, fields }) {
  const shape =
    document.paths?.[path]?.get?.responses?.["200"]?.content?.[
      "application/json"
    ]?.schema;
  assert.equal(shape?.type, "array", path + " must return a JSON array");
  assert.equal(
    shape.items?.$ref,
    "#/components/schemas/" + itemSchema,
    path + " catalogue item schema changed",
  );
  const properties = document.components?.schemas?.[itemSchema]?.properties;
  for (const [name, type] of Object.entries(fields)) {
    assert.ok(
      properties && Object.hasOwn(properties, name),
      path + " catalogue field missing: " + name,
    );
    assert.equal(
      properties[name].type,
      type,
      path + " catalogue field type changed: " + name,
    );
  }
}

function compareQueue(
  document,
  { path, pageSchema, itemSchema, pageFields, itemFields, states },
) {
  const shape =
    document.paths?.[path]?.get?.responses?.["200"]?.content?.[
      "application/json"
    ]?.schema;
  const schemas = document.components?.schemas;
  assert.equal(
    shape?.$ref,
    "#/components/schemas/" + pageSchema,
    "Queue page schema changed",
  );
  const page = schemas?.[pageSchema]?.properties;
  for (const [field, type] of Object.entries(pageFields)) {
    assert.equal(
      page?.[field]?.type,
      type,
      "Queue page field missing or type changed: " + field,
    );
  }
  assert.equal(
    page?.records?.items?.$ref,
    "#/components/schemas/" + itemSchema,
    "Queue item schema changed",
  );
  const item = schemas?.[itemSchema]?.properties;
  for (const [field, type] of Object.entries(itemFields)) {
    assert.equal(
      item?.[field]?.type,
      type,
      "Queue item field missing or type changed: " + field,
    );
  }
  for (const [field, { schema, values }] of Object.entries(states)) {
    assert.equal(
      item?.[field]?.$ref,
      "#/components/schemas/" + schema,
      "Queue state reference changed: " + field,
    );
    const definition = schemas?.[schema];
    assert.equal(
      definition?.type,
      "string",
      "Queue state type changed: " + field,
    );
    for (const value of values) {
      assert.ok(
        Array.isArray(definition.enum) && definition.enum.includes(value),
        "Queue state missing: " + field + " " + value,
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

test("catalogue replay detects a changed array, reference, field or type", () => {
  const catalogue = {
    path: "/api/v3/demo",
    itemSchema: "Demo",
    fields: { id: "integer" },
  };
  const schema = {
    type: "array",
    items: { $ref: "#/components/schemas/Demo" },
  };
  const properties = { id: { type: "integer" }, extra: { type: "string" } };
  const original = {
    paths: {
      [catalogue.path]: {
        get: {
          responses: { 200: { content: { "application/json": { schema } } } },
        },
      },
    },
    components: { schemas: { Demo: { properties } } },
  };
  compareCatalogue(original, catalogue);
  schema.type = "object";
  assert.throws(() => compareCatalogue(original, catalogue), /JSON array/u);
  schema.type = "array";
  schema.items.$ref = "#/components/schemas/Other";
  assert.throws(
    () => compareCatalogue(original, catalogue),
    /item schema changed/u,
  );
  schema.items.$ref = "#/components/schemas/Demo";
  properties.id.type = "number";
  assert.throws(
    () => compareCatalogue(original, catalogue),
    /field type changed: id/u,
  );
  delete properties.id;
  assert.throws(
    () => compareCatalogue(original, catalogue),
    /field missing: id/u,
  );
});

test("queue replay checks page completeness fields and only the states the reader uses", () => {
  const path = "/api/v3/queue";
  const page = {
    totalRecords: { type: "integer" },
    records: { type: "array", items: { $ref: "#/components/schemas/Item" } },
  };
  const content = {
    "application/json": { schema: { $ref: "#/components/schemas/Page" } },
  };
  const doc = {
    paths: { [path]: { get: { responses: { 200: { content } } } } },
    components: {
      schemas: {
        Page: { properties: page },
        Item: {
          properties: {
            id: { type: "integer" },
            state: { $ref: "#/components/schemas/State" },
          },
        },
        State: { type: "string", enum: ["done", "unknownNewState"] },
      },
    },
  };
  const source = {
    path,
    pageSchema: "Page",
    itemSchema: "Item",
    pageFields: { totalRecords: "integer", records: "array" },
    itemFields: { id: "integer" },
    states: { state: { schema: "State", values: ["done"] } },
  };
  compareQueue(doc, source);
  page.totalRecords.type = "string";
  assert.throws(
    () => compareQueue(doc, source),
    /page field missing or type changed: totalRecords/u,
  );
  page.totalRecords.type = "integer";
  page.records.items.$ref = "#/components/schemas/Other";
  assert.throws(() => compareQueue(doc, source), /item schema changed/u);
  page.records.items.$ref = "#/components/schemas/Item";
  doc.components.schemas.State.enum = ["unknownNewState"];
  assert.throws(() => compareQueue(doc, source), /state missing: state done/u);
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
