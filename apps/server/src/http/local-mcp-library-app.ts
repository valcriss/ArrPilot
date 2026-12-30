import { createHash } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import type { McpServer } from "@modelcontextprotocol/server";

export const libraryAppUri = "ui://arrpilot/library-overview.html";
export const calendarAppUri = "ui://arrpilot/grouped-calendar.html";
export const diagnosticsAppUri = "ui://arrpilot/source-diagnostics.html";
export const queueAppUri = "ui://arrpilot/download-queue.html";
export const healthAppUri = "ui://arrpilot/instance-health.html";
export const wantedAppUri = "ui://arrpilot/wanted-media.html";
export const moviePreparationAppUri = "ui://arrpilot/movie-preparation.html";
export const seriesPreparationAppUri = "ui://arrpilot/series-preparation.html";
export const releaseAppUri = "ui://arrpilot/release-observation.html";
export const movieLookupAppUri = "ui://arrpilot/movie-lookup.html";
export const seriesLookupAppUri = "ui://arrpilot/series-lookup.html";
export const listsAppUri = "ui://arrpilot/personal-lists.html";
export const qualityAppUri = "ui://arrpilot/quality-profiles.html";
export const libraryAppMime = "text/html;profile=mcp-app";
const maxBytes = 512 * 1024;
const file = new URL(
  "../../../mcp-apps/dist/library-overview.html",
  import.meta.url,
);
const csp = {
  connectDomains: [],
  resourceDomains: [],
  frameDomains: [],
  baseUriDomains: [],
};
const resourceMeta = { ui: { csp, permissions: {}, prefersBorder: true } };
const hash = (value: string) =>
  "'sha256-" + createHash("sha256").update(value).digest("base64") + "'";

/** A static, build-produced asset. No request path, source, token or account
 * data is interpolated into HTML. Old/offline bundles may lack the view: the
 * existing structured/text tool remains available without a UI reference. */
export function loadLibraryOverviewApp(path = file): string | null {
  return loadApp(path);
}
export function loadGroupedCalendarApp(
  path = new URL(
    "../../../mcp-apps/dist/grouped-calendar.html",
    import.meta.url,
  ),
): string | null {
  return loadApp(path);
}
export function loadSourceDiagnosticsApp(
  path = new URL(
    "../../../mcp-apps/dist/source-diagnostics.html",
    import.meta.url,
  ),
): string | null {
  return loadApp(path);
}
export function loadDownloadQueueApp(
  path = new URL("../../../mcp-apps/dist/download-queue.html", import.meta.url),
): string | null {
  return loadApp(path);
}
export function loadInstanceHealthApp(
  path = new URL(
    "../../../mcp-apps/dist/instance-health.html",
    import.meta.url,
  ),
): string | null {
  return loadApp(path);
}
export function loadWantedApp(
  path = new URL("../../../mcp-apps/dist/wanted-media.html", import.meta.url),
): string | null {
  return loadApp(path);
}
export function loadQualityApp(
  path = new URL(
    "../../../mcp-apps/dist/quality-profiles.html",
    import.meta.url,
  ),
): string | null {
  return loadApp(path);
}
export function loadListsApp(
  path = new URL("../../../mcp-apps/dist/personal-lists.html", import.meta.url),
): string | null {
  return loadApp(path);
}
export function loadMovieLookupApp(
  path = new URL("../../../mcp-apps/dist/movie-lookup.html", import.meta.url),
): string | null {
  return loadApp(path);
}
export function loadSeriesLookupApp(
  path = new URL("../../../mcp-apps/dist/series-lookup.html", import.meta.url),
): string | null {
  return loadApp(path);
}
export function loadReleaseApp(
  path = new URL(
    "../../../mcp-apps/dist/release-observation.html",
    import.meta.url,
  ),
): string | null {
  return loadApp(path);
}
export function loadMoviePreparationApp(
  path = new URL(
    "../../../mcp-apps/dist/movie-preparation.html",
    import.meta.url,
  ),
): string | null {
  return loadApp(path);
}
export function loadSeriesPreparationApp(
  path = new URL(
    "../../../mcp-apps/dist/series-preparation.html",
    import.meta.url,
  ),
): string | null {
  return loadApp(path);
}
function loadApp(path: URL): string | null {
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.size <= 0 || info.size >= maxBytes) return null;
    const bytes = readFileSync(path);
    if (bytes.length !== info.size || bytes.length >= maxBytes) return null;
    const html = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (
      !/^<!doctype html>/iu.test(html) ||
      Buffer.byteLength(JSON.stringify(html), "utf8") >= maxBytes - 1024
    )
      return null;
    const script = /<script type="module">([\s\S]*?)<\/script>/u.exec(html),
      style = /<style>([\s\S]*?)<\/style>/u.exec(html);
    if (!script?.[1] || !style?.[1]) return null;
    const policy = `default-src 'none'; script-src ${hash(script[1])}; style-src ${hash(style[1])}; connect-src 'none'; img-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`;
    const skeleton = html.replace(script[0], "").replace(style[0], "");
    if (
      !skeleton.includes(
        `<meta http-equiv="Content-Security-Policy" content="${policy}">`,
      ) ||
      /<script|<style|<link[^>]+href=|<iframe|<object|<embed|<base|<form/iu.test(
        skeleton,
      )
    )
      return null;
    return html;
  } catch {
    return null;
  }
}

/** The base SDK accepts the same standard metadata emitted by the official
 * ext-apps server helpers. Both URI keys support older conversation hosts;
 * CSP and zero requested permissions belong to the resource, not the tool. */
export function registerLibraryOverviewApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    libraryAppUri,
    "arrpilot_library_overview_view",
    "ArrPilot library view",
    "library",
  );
}
export function registerGroupedCalendarApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    calendarAppUri,
    "arrpilot_grouped_calendar_view",
    "ArrPilot calendar view",
    "calendar",
  );
}
export function registerSourceDiagnosticsApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    diagnosticsAppUri,
    "arrpilot_source_diagnostics_view",
    "ArrPilot source diagnostics",
    "diagnostics",
  );
}
export function registerDownloadQueueApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    queueAppUri,
    "arrpilot_download_queue_view",
    "ArrPilot download queue",
    "download queue",
  );
}
export function registerInstanceHealthApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    healthAppUri,
    "arrpilot_instance_health_view",
    "ArrPilot instance health",
    "instance health",
  );
}
export function registerWantedApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    wantedAppUri,
    "arrpilot_wanted_media_view",
    "ArrPilot wanted media",
    "wanted media",
  );
}
export function registerQualityApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    qualityAppUri,
    "arrpilot_quality_profiles_view",
    "ArrPilot native quality profiles",
    "quality profiles",
  );
}
export function registerListsApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    listsAppUri,
    "arrpilot_personal_lists_view",
    "ArrPilot personal lists",
    "personal lists",
  );
}
export function registerMovieLookupApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    movieLookupAppUri,
    "arrpilot_movie_lookup_view",
    "ArrPilot movie metadata",
    "movie metadata",
  );
}
export function registerSeriesLookupApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    seriesLookupAppUri,
    "arrpilot_series_lookup_view",
    "ArrPilot series metadata",
    "series metadata",
  );
}
export function registerReleaseApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    releaseAppUri,
    "arrpilot_release_observation_view",
    "ArrPilot release observations",
    "release observations",
  );
}
export function registerMoviePreparationApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    moviePreparationAppUri,
    "arrpilot_movie_preparation_view",
    "ArrPilot movie preparation",
    "movie preparation",
  );
}
export function registerSeriesPreparationApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
) {
  return registerReadOnlyApp(
    server,
    html,
    seriesPreparationAppUri,
    "arrpilot_series_preparation_view",
    "ArrPilot series preparation",
    "series preparation",
  );
}
function registerReadOnlyApp(
  server: Pick<McpServer, "registerResource">,
  html: string,
  appUri: string,
  name: string,
  title: string,
  domain: string,
) {
  server.registerResource(
    name,
    appUri,
    {
      title,
      description: `Static read-only ${domain} interface; no account or source data embedded.`,
      mimeType: libraryAppMime,
      _meta: resourceMeta,
      cacheHint: { ttlMs: 0, cacheScope: "private" },
    },
    (uri) => {
      if (uri.href !== appUri) throw Error("App resource unavailable");
      return {
        contents: [
          {
            uri: appUri,
            mimeType: libraryAppMime,
            text: html,
            _meta: resourceMeta,
          },
        ],
      };
    },
  );
  return {
    ui: { resourceUri: appUri, visibility: ["model", "app"] },
    "ui/resourceUri": appUri,
  };
}
