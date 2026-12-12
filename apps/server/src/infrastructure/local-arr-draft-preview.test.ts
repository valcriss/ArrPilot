import { once } from "node:events";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { expect, test, vi } from "vitest";
import {
  createBoundLocalArrFixturePreview,
  createLocalArrDraftPreview,
} from "./local-arr-draft-preview.js";

const draftId = "arr-12345678-1000-1000-1000-123456789abc";
const key = "test-adapter-key-42";
const version = "1.2.3.4";

test.each(["sonarr", "radarr"] as const)(
  "a verified %s fixture returns only its selected catalogue",
  async (kind) => {
    const product = kind === "sonarr" ? "Sonarr" : "Radarr";
    const catalogue = kind === "sonarr" ? "/series" : "/movie";
    const calls: string[] = [];
    let blocked = false;
    const server = createServer((request, response) => {
      const expected = request.headers["x-api-key"] === key;
      const path = request.url ?? "";
      const payload =
        path === "/api/v3/system/status"
          ? { appName: product, version: blocked ? "9.0.0.1" : version }
          : path === "/api/v3" + catalogue
            ? []
            : undefined;
      calls.push(path);
      response
        .writeHead(expected && payload !== undefined ? 200 : 503, {
          "Content-Type": "application/json",
        })
        .end(JSON.stringify(payload ?? null));
    });
    const ready = once(server, "listening");
    server.listen(0, "127.0.0.1");
    try {
      await ready;
      const address = server.address();
      if (address === null || typeof address === "string")
        throw new Error("Cannot start fixture");
      const url = "http://127.0.0.1:" + address.port + "/";
      const digest = createHash("sha256").update(key).digest();
      const readBinding = vi.fn(async () => ({
        id: draftId,
        kind,
        baseUrl: url,
        revision: "a".repeat(64),
      }));
      const options = {
        kind,
        sourceId: "test-source",
        draftId,
        connection: { port: address.port, key },
        pinnedVersion: version,
        readBinding,
      };
      expect(() =>
        createLocalArrDraftPreview({ ...options, pinnedVersion: "latest" }),
      ).toThrow("Invalid isolated Arr draft source");
      const fixture = createLocalArrDraftPreview(options);
      expect(await fixture.read("admin", draftId)).toEqual({
        state: "not-validated",
      });
      expect(calls).toEqual([]);
      expect(await fixture.validate("admin", draftId)).toEqual({
        state: "validated",
        sourceId: "test-source",
      });
      expect(readBinding).toHaveBeenLastCalledWith(
        "admin",
        draftId,
        url,
        digest,
      );
      expect(await fixture.read("admin", draftId)).toEqual({
        state: "available",
        library: {
          sources: [
            {
              id: "test-source",
              kind,
              status: "available",
              library: kind === "sonarr" ? { series: [] } : { movies: [] },
            },
          ],
        },
      });
      expect(calls).toEqual([
        "/api/v3/system/status",
        "/api/v3/system/status",
        "/api/v3" + catalogue,
      ]);
      blocked = true;
      expect(await fixture.read("admin", draftId)).toEqual({
        state: "unavailable",
      });
      expect(calls.at(-1)).toBe("/api/v3/system/status");
    } finally {
      await new Promise<void>((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      );
    }
  },
);

test("the approved binding does not substitute a different vendor catalogue", async () => {
  const baseUrl = "https://sonarr.fixture.invalid/fixture";
  const revision = "a".repeat(64);
  const input = {
    draftId,
    kind: "sonarr" as const,
    sourceId: "test-source",
    expectedBaseUrl: baseUrl,
    digest: createHash("sha256").update(key).digest(),
    pinnedVersion: version,
    readBinding: vi.fn(async () => ({
      id: draftId,
      kind: "sonarr" as const,
      baseUrl,
      revision,
    })),
    readStatus: async () => ({ state: "reachable", version }),
    readCatalogue: async () => ({
      kind: "radarr" as const,
      library: { movies: [] },
    }),
  };
  expect(() =>
    createBoundLocalArrFixturePreview({ ...input, digest: new Uint8Array(0) }),
  ).toThrow("Invalid isolated Arr draft source");
  const fixture = createBoundLocalArrFixturePreview(input);
  expect(await fixture.validate("admin", draftId)).toMatchObject({
    state: "validated",
  });
  expect(await fixture.publication.readBinding("admin")).toBe(revision);
  expect(await fixture.read("admin", draftId)).toStrictEqual({
    state: "unavailable",
  });
  input.readBinding.mockResolvedValueOnce({
    id: draftId,
    kind: "sonarr",
    baseUrl: baseUrl + "/modified",
    revision,
  });
  expect(await fixture.publication.readBinding("admin")).toBeNull();
});
