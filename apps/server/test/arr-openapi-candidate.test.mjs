import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";
import { compareCandidate } from "./arr-openapi-read-contract.mjs";

test("candidate comparison reports independent GET and query differences without an exact blob", () => {
  const baseline = { get200: ["/a", "/b"], integerQuery: { "/a": ["page"] } };
  const doc = {
    openapi: "3.1.0",
    paths: {
      "/a": {
        get: {
          responses: { 200: {} },
          parameters: [
            { in: "query", name: "page", schema: { type: "integer" } },
          ],
        },
      },
      "/b": { get: { responses: { 200: {} } } },
    },
  };
  assert.deepEqual(compareCandidate(doc, baseline), []);
  doc.paths["/a"].get.parameters[0].schema.type =
    "untrusted candidate text must not appear in the report";
  delete doc.paths["/b"];
  assert.deepEqual(compareCandidate(doc, baseline), [
    { path: "/b", section: "GET 200", reason: "GET 200 missing: /b" },
    {
      path: "/a",
      section: "query",
      reason: "Query parameter type changed: /a page",
    },
  ]);
});

test("candidate CLI separates detected differences from unanalyzable input", () => {
  const dir = mkdtempSync(join(tmpdir(), "arr-openapi-candidate-"));
  function run(kind, path) {
    const entry = fileURLToPath(
      new URL("./arr-openapi-candidate.mjs", import.meta.url),
    );
    const result = spawnSync(process.execPath, [entry, kind, path], {
      encoding: "utf8",
    });
    assert.equal(result.stderr, "");
    return [result.status, JSON.parse(result.stdout)];
  }
  try {
    const file = join(dir, "candidate.json");
    writeFileSync(file, JSON.stringify({ openapi: "3.1.0", paths: {} }));
    const [code, review] = run("sonarr", file);
    assert.equal(code, 1);
    assert.equal(review.status, "review-needed");
    assert.ok(
      review.observations.some(
        ({ path, section }) =>
          path === "/api/v3/episode" && section === "GET 200",
      ),
    );
    assert.deepEqual(run("radarr", dir)[0], 2);
    assert.deepEqual(run("unknown", file)[0], 2);
    writeFileSync(file, '{"openapi":');
    const invalid = run("radarr", file);
    assert.equal(invalid[0], 2);
    assert.equal(invalid[1].status, "not-analyzed");
    assert.equal(Object.hasOwn(invalid[1], "observations"), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
