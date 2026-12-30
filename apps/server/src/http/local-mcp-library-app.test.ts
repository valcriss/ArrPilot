import { createHash } from "node:crypto";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { expect, test } from "vitest";
import {
  calendarAppUri,
  diagnosticsAppUri,
  queueAppUri,
  healthAppUri,
  wantedAppUri,
  qualityAppUri,
  listsAppUri,
  movieLookupAppUri,
  releaseAppUri,
  moviePreparationAppUri,
  seriesPreparationAppUri,
  loadMoviePreparationApp,
  loadSeriesPreparationApp,
  registerMoviePreparationApp,
  registerSeriesPreparationApp,
  loadReleaseApp,
  registerReleaseApp,
  seriesLookupAppUri,
  loadMovieLookupApp,
  loadSeriesLookupApp,
  registerMovieLookupApp,
  registerSeriesLookupApp,
  loadListsApp,
  registerListsApp,
  loadQualityApp,
  registerQualityApp,
  loadWantedApp,
  registerWantedApp,
  loadInstanceHealthApp,
  registerInstanceHealthApp,
  loadDownloadQueueApp,
  registerDownloadQueueApp,
  loadSourceDiagnosticsApp,
  registerSourceDiagnosticsApp,
  loadGroupedCalendarApp,
  registerGroupedCalendarApp,
  libraryAppMime,
  libraryAppUri,
  loadLibraryOverviewApp,
  registerLibraryOverviewApp,
} from "./local-mcp-library-app.js";

const script = "console.log('fixture');",
  style = "body{color:inherit}";
const hash = (v: string) =>
  "'sha256-" + createHash("sha256").update(v).digest("base64") + "'";
const policy = `default-src 'none'; script-src ${hash(script)}; style-src ${hash(style)}; connect-src 'none'; img-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`;
const html = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}"><style>${style}</style></head><body><script type="module">${script}</script>Fixture static app only</body></html>`;

test("library App asset loader fails closed when absent, oversized, malformed or symlinked", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-library-app-"));
  const path = join(dir, "view.html");
  try {
    const url = pathToFileURL(path);
    expect(loadLibraryOverviewApp(url)).toBeNull();
    await writeFile(path, "<html>no CSP</html>");
    expect(loadLibraryOverviewApp(url)).toBeNull();
    await writeFile(path, Buffer.alloc(512 * 1024));
    expect(loadLibraryOverviewApp(url)).toBeNull();
    await writeFile(path, Buffer.from([0xff, 0xff]));
    expect(loadLibraryOverviewApp(url)).toBeNull();
    await writeFile(path, html.replace(script, "console.log('tampered');"));
    expect(loadLibraryOverviewApp(url)).toBeNull();
    await writeFile(
      path,
      html.replace(
        "</body>",
        "<script src='https://invalid.example/a.js'></script></body>",
      ),
    );
    expect(loadLibraryOverviewApp(url)).toBeNull();
    await writeFile(path, html);
    expect(loadLibraryOverviewApp(url)).toBe(html);
    expect(loadGroupedCalendarApp(url)).toBe(html);
    expect(loadSourceDiagnosticsApp(url)).toBe(html);
    expect(loadDownloadQueueApp(url)).toBe(html);
    expect(loadInstanceHealthApp(url)).toBe(html);
    expect(loadWantedApp(url)).toBe(html);
    expect(loadQualityApp(url)).toBe(html);
    expect(loadListsApp(url)).toBe(html);
    expect(loadMovieLookupApp(url)).toBe(html);
    expect(loadReleaseApp(url)).toBe(html);
    expect(loadMoviePreparationApp(url)).toBe(html);
    expect(loadSeriesPreparationApp(url)).toBe(html);
    expect(loadSeriesLookupApp(url)).toBe(html);
    expect(loadListsApp(pathToFileURL(join(dir, "missing.html")))).toBeNull();
    const alias = join(dir, "alias.html");
    await symlink(path, alias);
    expect(loadLibraryOverviewApp(pathToFileURL(alias))).toBeNull();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
test("MCP App resource metadata is normalized, private and static; no data tool is called", async () => {
  const handler = createMcpHandler(() => {
    const server = new McpServer({ name: "fixture", version: "1.0.0" });
    const meta = registerLibraryOverviewApp(server, html);
    expect(meta).toEqual({
      ui: { resourceUri: libraryAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": libraryAppUri,
    });
    const calendar = registerGroupedCalendarApp(server, html);
    expect(calendar).toEqual({
      ui: { resourceUri: calendarAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": calendarAppUri,
    });
    const diagnostics = registerSourceDiagnosticsApp(server, html);
    expect(diagnostics).toEqual({
      ui: { resourceUri: diagnosticsAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": diagnosticsAppUri,
    });
    const queue = registerDownloadQueueApp(server, html);
    expect(queue).toEqual({
      ui: { resourceUri: queueAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": queueAppUri,
    });
    const health = registerInstanceHealthApp(server, html);
    expect(health).toEqual({
      ui: { resourceUri: healthAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": healthAppUri,
    });
    const wanted = registerWantedApp(server, html);
    expect(wanted).toEqual({
      ui: { resourceUri: wantedAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": wantedAppUri,
    });
    const quality = registerQualityApp(server, html);
    expect(quality).toEqual({
      ui: { resourceUri: qualityAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": qualityAppUri,
    });
    const lists = registerListsApp(server, html);
    expect(lists).toEqual({
      ui: { resourceUri: listsAppUri, visibility: ["model", "app"] },
      "ui/resourceUri": listsAppUri,
    });
    for (const [uri, meta] of [
      [movieLookupAppUri, registerMovieLookupApp(server, html)],
      [releaseAppUri, registerReleaseApp(server, html)],
      [seriesLookupAppUri, registerSeriesLookupApp(server, html)],
      [moviePreparationAppUri, registerMoviePreparationApp(server, html)],
      [seriesPreparationAppUri, registerSeriesPreparationApp(server, html)],
    ])
      expect(meta).toEqual({
        ui: { resourceUri: uri, visibility: ["model", "app"] },
        "ui/resourceUri": uri,
      });
    return server;
  });
  async function rpc(method: string, params?: unknown) {
    const response = await handler.fetch(
      new Request("http://127.0.0.1:30801/mcp", {
        method: "POST",
        headers: {
          Accept: "application/json, text/event-stream",
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-11-25",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      }),
    );
    expect(response.status).toBe(200);
    if (response.headers.get("content-type")?.startsWith("text/event-stream")) {
      const line = (await response.text())
        .split("\n")
        .find((x) => x.startsWith("data: "));
      if (!line) throw Error("No MCP event");
      return JSON.parse(line.slice(6));
    }
    return response.json();
  }
  const metadata = {
    ui: {
      csp: {
        connectDomains: [],
        resourceDomains: [],
        frameDomains: [],
        baseUriDomains: [],
      },
      permissions: {},
      prefersBorder: true,
    },
  };
  try {
    expect(await rpc("resources/list")).toMatchObject({
      result: {
        resources: [
          { uri: libraryAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: calendarAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: diagnosticsAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: queueAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: healthAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: wantedAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: qualityAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: listsAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: movieLookupAppUri, mimeType: libraryAppMime, _meta: metadata },
          { uri: releaseAppUri, mimeType: libraryAppMime, _meta: metadata },
          {
            uri: seriesLookupAppUri,
            mimeType: libraryAppMime,
            _meta: metadata,
          },
          {
            uri: moviePreparationAppUri,
            mimeType: libraryAppMime,
            _meta: metadata,
          },
          {
            uri: seriesPreparationAppUri,
            mimeType: libraryAppMime,
            _meta: metadata,
          },
        ],
      },
    });
    expect(await rpc("resources/read", { uri: libraryAppUri })).toMatchObject({
      result: {
        contents: [
          {
            uri: libraryAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(await rpc("resources/read", { uri: calendarAppUri })).toMatchObject({
      result: {
        contents: [
          {
            uri: calendarAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(
      await rpc("resources/read", { uri: diagnosticsAppUri }),
    ).toMatchObject({
      result: {
        contents: [
          {
            uri: diagnosticsAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(await rpc("resources/read", { uri: queueAppUri })).toMatchObject({
      result: {
        contents: [
          {
            uri: queueAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(await rpc("resources/read", { uri: qualityAppUri })).toMatchObject({
      result: {
        contents: [
          {
            uri: qualityAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(await rpc("resources/read", { uri: listsAppUri })).toMatchObject({
      result: {
        contents: [
          {
            uri: listsAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(
      await rpc("resources/read", { uri: listsAppUri + "?source=other" }),
    ).toHaveProperty("error");
    for (const uri of [
      movieLookupAppUri,
      seriesLookupAppUri,
      releaseAppUri,
      moviePreparationAppUri,
      seriesPreparationAppUri,
    ]) {
      expect(await rpc("resources/read", { uri })).toMatchObject({
        result: {
          contents: [
            { uri, mimeType: libraryAppMime, text: html, _meta: metadata },
          ],
        },
      });
      expect(
        await rpc("resources/read", { uri: uri + "?source=other" }),
      ).toHaveProperty("error");
    }
    expect(await rpc("resources/read", { uri: wantedAppUri })).toMatchObject({
      result: {
        contents: [
          {
            uri: wantedAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(await rpc("resources/read", { uri: healthAppUri })).toMatchObject({
      result: {
        contents: [
          {
            uri: healthAppUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: metadata,
          },
        ],
      },
    });
    expect(
      await rpc("resources/read", { uri: healthAppUri + "?source=other" }),
    ).toHaveProperty("error");
    expect(
      await rpc("resources/read", { uri: queueAppUri + "?source=other" }),
    ).toHaveProperty("error");
    expect(
      await rpc("resources/read", { uri: diagnosticsAppUri + "?source=other" }),
    ).toHaveProperty("error");
    expect(
      await rpc("resources/read", { uri: calendarAppUri + "?source=other" }),
    ).toHaveProperty("error");
    expect(
      await rpc("resources/read", { uri: libraryAppUri + "?source=other" }),
    ).toHaveProperty("error");
  } finally {
    await handler.close();
  }
});
