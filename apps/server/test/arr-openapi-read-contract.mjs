import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export function blobSha(bytes) {
  return createHash("sha1")
    .update("blob " + bytes.length + "\0")
    .update(bytes)
    .digest("hex");
}

function visitReadChecks(document, source, check) {
  for (const path of source.get200) {
    check(path, "GET 200", () => {
      const responses = document.paths?.[path]?.get?.responses;
      assert.ok(
        responses && Object.hasOwn(responses, "200"),
        "GET 200 missing: " + path,
      );
    });
  }
  for (const catalogue of [source.catalogue, source.episodes]) {
    if (catalogue !== undefined) {
      check(catalogue.path, "response", () =>
        compareCatalogue(document, catalogue),
      );
    }
  }
  if (source.queue !== undefined) {
    check(source.queue.path, "response", () =>
      compareQueue(document, source.queue),
    );
  }
  for (const [kind, contract] of [
    ["integer", source.integerQuery],
    ["integerArray", source.integerArrayQuery ?? {}],
  ]) {
    for (const [path, names] of Object.entries(contract)) {
      for (const name of names) {
        check(path, "query", () => {
          const label = path + " " + name;
          const parameters = document.paths?.[path]?.get?.parameters ?? [];
          assert.ok(
            Array.isArray(parameters),
            "Invalid query parameter list: " + path,
          );
          const match = parameters.filter(
            (parameter) => parameter?.in === "query" && parameter.name === name,
          );
          assert.equal(
            match.length,
            1,
            "Query parameter missing or duplicated: " + label,
          );
          if (kind === "integer") {
            assert.equal(
              match[0].schema?.type,
              "integer",
              "Query parameter type changed: " + label,
            );
          } else {
            assert.equal(
              match[0].schema?.type,
              "array",
              "Query array type changed: " + label,
            );
            assert.equal(
              match[0].schema.items?.type,
              "integer",
              "Query array element type changed: " + label,
            );
            assert.ok(
              match[0].style === undefined || match[0].style === "form",
              "Query array encoding changed: " + label,
            );
            assert.ok(
              match[0].explode === undefined || match[0].explode === true,
              "Query array encoding changed: " + label,
            );
          }
        });
      }
    }
  }
}

export function compareOriginal(bytes, source) {
  assert.equal(blobSha(bytes), source.blobSha, "Unexpected upstream Git blob");
  const document = JSON.parse(bytes.toString("utf8"));
  assert.equal(document.openapi, source.openapiVersion);
  visitReadChecks(document, source, (_path, _section, run) => run());
}

export function compareCandidate(document, source) {
  const observations = [];
  visitReadChecks(document, source, (path, section, run) => {
    try {
      run();
    } catch (error) {
      if (!(error instanceof assert.AssertionError)) throw error;
      observations.push({
        path,
        section,
        reason: error.message.split("\n", 1)[0],
      });
    }
  });
  return observations;
}

export function compareCatalogue(document, { path, itemSchema, fields }) {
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
      properties[name]?.type,
      type,
      path + " catalogue field type changed: " + name,
    );
  }
}

export function compareQueue(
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
