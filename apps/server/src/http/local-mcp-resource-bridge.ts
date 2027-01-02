import {
  productionGroupScopes,
  productionGroupTools,
} from "../application/production-native-group-contract.js";
import { createTrustedProxyTransportPolicy } from "./web-auth-origin.js";
import { Buffer } from "node:buffer";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";

const host = "127.0.0.1";
const maxBodyBytes = 16 * 1024;
type Endpoint = ReturnType<typeof createLocalMcpPrivateCatalogueEndpoint>;

function requestHeaders(
  request: IncomingMessage,
  authority: string,
  proxy: boolean,
) {
  if (request.rawHeaders.length % 2 !== 0) return null;
  const headers = new Headers();
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i]!.toLowerCase();
    const value = request.rawHeaders[i + 1]!;
    if (
      proxy &&
      (name === "x-forwarded-proto" ||
        name === "x-forwarded-for" ||
        name === "cookie")
    )
      continue;
    if (
      headers.has(name) ||
      name === "forwarded" ||
      name === "via" ||
      name === "x-real-ip" ||
      name.startsWith("x-forwarded-")
    )
      return null;
    headers.append(name, value);
  }
  if (headers.get("host") !== authority) return null;
  const site = headers.get("sec-fetch-site");
  return site === null || site === "same-origin" ? headers : null;
}

/** Adapts the two exact local routes to the SDK's Fetch interface.
 * Proxy admission is only valid after the shared HTTP transport hook. */
export async function serveLocalMcpResource(
  request: IncomingMessage,
  response: ServerResponse,
  origin: URL,
  endpoint: Endpoint,
  transport:
    | "direct-loopback"
    | "admitted-proxy"
    | Readonly<{
        kind: "trusted-https-edge";
        proxyAddresses: readonly string[];
      }> = "direct-loopback",
) {
  const reply = (status: number) => {
    response
      .writeHead(status, { "Cache-Control": "no-store", Connection: "close" })
      .end();
  };
  const proxy = transport !== "direct-loopback";
  if (typeof transport === "object") {
    // Do not rely solely on a caller's claim that a proxy hook ran. Prove
    // the immediate peer and the exact edge envelope at this boundary too.
    if (
      transport.kind !== "trusted-https-edge" ||
      !createTrustedProxyTransportPolicy({
        origin: origin.origin,
        proxyAddresses: transport.proxyAddresses,
      })(request)
    )
      return reply(403);
  } else if (
    ("encrypted" in request.socket && request.socket.encrypted === true) ||
    request.socket.localAddress !== host ||
    request.socket.remoteAddress !== host ||
    (transport === "direct-loopback" &&
      request.socket.localPort !== Number(origin.port))
  )
    return reply(403);
  const headers = requestHeaders(request, origin.host, proxy);
  if (!headers) return reply(403);
  // Only these two literal request-targets can reach the resource handler.
  // Never reinterpret an absolute target, encoded separator or forwarded URL.
  const path = request.url;
  if (path !== "/mcp" && path !== "/.well-known/oauth-protected-resource/mcp")
    return reply(404);

  const signal = new AbortController();
  const cancel = () => signal.abort();
  response.once("close", cancel);
  try {
    let size = 0;
    const chunks: Buffer[] = [];
    // Bound the bytes retained before constructing the Fetch request.
    // The listener also has independent connection and request deadlines.
    const expected = Number(headers.get("content-length") ?? 0);
    if (expected > maxBodyBytes) return reply(413);
    for await (const chunk of request.iterator({ destroyOnReturn: false })) {
      const bytes = chunk as Buffer;
      size += bytes.byteLength;
      if (size > maxBodyBytes) return reply(413);
      chunks.push(bytes);
    }
    const method = request.method ?? "GET";
    if ((method === "GET" || method === "HEAD") && size > 0) return reply(400);
    if (signal.signal.aborted) return;
    const payload = size ? new Uint8Array(Buffer.concat(chunks)) : undefined;
    const result = await endpoint.fetch(
      new Request(new URL(path, origin), {
        method,
        headers,
        ...(payload ? { body: payload } : {}),
        signal: signal.signal,
      }),
      (auth) => {
        // A bounded timeout relaxation is available only after exact bearer
        // authentication, on the admitted direct loopback RPC and tool.
        const productionMonitor =
          typeof transport === "object" &&
          auth.scopes.includes("library:read") &&
          auth.scopes.includes("monitoring:write");
        const productionMovieAdd =
          typeof transport === "object" &&
          ["library:read", "media:search", "media:add"].every((s) =>
            auth.scopes.includes(s),
          );
        const productionSeriesAdd =
          typeof transport === "object" &&
          ["library:read", "media:search", "series:add"].every((s) =>
            auth.scopes.includes(s),
          );
        if (
          (transport !== "direct-loopback" &&
            !productionMonitor &&
            !productionMovieAdd &&
            !productionSeriesAdd) ||
          method !== "POST" ||
          path !== "/mcp" ||
          !payload
        )
          return;
        const scope = [...auth.scopes].sort().join(" ");
        const mediaAdd = scope === "library:read media:add media:search";
        const mediaSearch = scope === "library:read media:search";
        const seriesAdd = scope === "library:read media:search series:add";
        const seriesMonitor = scope === "library:read series:monitor";
        const seriesPolicy = scope === "library:read series:policy";
        const seasonPolicy = scope === "library:read season:policy";
        const movieMonitor = scope === "library:read movie:monitor";
        if (
          !productionMonitor &&
          !productionMovieAdd &&
          !productionSeriesAdd &&
          !mediaAdd &&
          !mediaSearch &&
          !seriesAdd &&
          !seriesMonitor &&
          !seriesPolicy &&
          !seasonPolicy &&
          !movieMonitor
        )
          return;
        try {
          const message = JSON.parse(Buffer.from(payload).toString("utf8"));
          if (message?.method !== "tools/call") return;
          const name = message.params?.name;
          if (typeof transport === "object") {
            const group = productionGroupTools.find((d) => d.name === name);
            if (
              group &&
              group.action !== "cancel" &&
              productionGroupScopes(group.operation).every((scope) =>
                auth.scopes.includes(scope),
              )
            ) {
              response.setTimeout(75000);
              return;
            }
          }

          if (productionMovieAdd || productionSeriesAdd) {
            if (
              (productionMovieAdd && name === "add_movie") ||
              (productionSeriesAdd && name === "add_series")
            ) {
              response.setTimeout(95000);
              return;
            }
            if (
              (productionMovieAdd &&
                [
                  "review_movie_addition",
                  "reconcile_movie_addition_receipt",
                ].includes(name)) ||
              (productionSeriesAdd &&
                [
                  "review_series_addition",
                  "reconcile_series_addition_receipt",
                ].includes(name))
            ) {
              response.setTimeout(35000);
              return;
            }
            if (!productionMonitor) return;
          }
          if (productionMonitor) {
            if (
              [
                "set_movie_monitoring",
                "undo_movie_monitoring",
                "set_episode_monitoring",
                "undo_episode_monitoring",
              ].includes(name)
            )
              response.setTimeout(95000);
            else if (
              [
                "inspect_movie_monitoring",
                "review_movie_monitoring",
                "prepare_movie_monitoring_undo",
                "reconcile_movie_monitoring_receipt",
                "inspect_series_episode_monitoring",
                "review_episode_monitoring",
                "prepare_episode_monitoring_undo",
                "reconcile_episode_monitoring_receipt",
              ].includes(name)
            )
              response.setTimeout(35000);
            return;
          }
          if (seriesMonitor && name === "set_episode_monitoring_mode")
            response.setTimeout(125000);
          else if (
            (seriesMonitor &&
              ["set_episode_monitoring", "undo_episode_monitoring"].includes(
                name,
              )) ||
            (movieMonitor && name === "set_movie_monitoring") ||
            (seriesPolicy &&
              [
                "set_series_monitoring_policy",
                "undo_series_monitoring_policy",
              ].includes(name)) ||
            (seasonPolicy &&
              [
                "set_season_monitoring_policy",
                "undo_season_monitoring_policy",
              ].includes(name))
          )
            response.setTimeout(95000);
          else if (
            seriesMonitor &&
            [
              "review_episode_monitoring_batch",
              "set_episode_monitoring_batch",
              "get_episode_monitoring_batch_receipts",
            ].includes(name)
          )
            response.setTimeout(75000);
          else if (
            movieMonitor &&
            [
              "review_movie_monitoring_batch",
              "set_movie_monitoring_batch",
              "get_movie_monitoring_batch_receipts",
            ].includes(name)
          )
            response.setTimeout(75000);
          else if (
            movieMonitor &&
            [
              "inspect_movie_monitoring",
              "review_movie_monitoring",
              "prepare_movie_monitoring_undo",
              "reconcile_movie_monitoring_receipt",
            ].includes(name)
          )
            response.setTimeout(35000);
          else if (
            seriesMonitor &&
            [
              "inspect_series_episode_monitoring",
              "review_episode_monitoring",
              "review_episode_monitoring_mode",
              "prepare_episode_monitoring_undo",
              "reconcile_episode_monitoring_receipt",
            ].includes(name)
          )
            response.setTimeout(35000);
          else if (
            seriesPolicy &&
            [
              "inspect_series_monitoring_policy",
              "review_series_monitoring_policy",
              "prepare_series_monitoring_policy_undo",
              "reconcile_series_monitoring_policy_receipt",
            ].includes(name)
          )
            response.setTimeout(35000);
          else if (
            seasonPolicy &&
            [
              "inspect_season_monitoring_policy",
              "review_season_monitoring_policy",
              "prepare_season_monitoring_policy_undo",
              "reconcile_season_monitoring_policy_receipt",
            ].includes(name)
          )
            response.setTimeout(35000);
          else if (
            (mediaAdd &&
              [
                "review_movie_addition",
                "add_movie",
                "review_movie_addition_batch",
                "add_movies",
                "get_movie_addition_batch_receipts",
              ].includes(name)) ||
            (seriesAdd &&
              [
                "review_series_addition",
                "add_series",
                "review_series_addition_batch",
                "add_multiple_series",
                "get_series_addition_batch_receipts",
              ].includes(name))
          )
            response.setTimeout(75000);
          else if (
            (mediaAdd && name === "reconcile_movie_addition_receipt") ||
            (seriesAdd && name === "reconcile_series_addition_receipt")
          )
            response.setTimeout(20000);
          else if (
            ((mediaSearch || seriesAdd) &&
              name === "prepare_series_addition") ||
            name === "prepare_movie_addition"
          )
            response.setTimeout(30000);
          else if (
            name === "search_local_radarr_titles" ||
            ((mediaSearch || seriesAdd) &&
              name === "search_local_sonarr_titles")
          )
            response.setTimeout(15000);
        } catch {
          /* Invalid JSON retains the default idle deadline. */
        }
      },
    );
    const body = Buffer.from(await result.arrayBuffer());
    if (!signal.signal.aborted)
      response
        .writeHead(result.status, Object.fromEntries(result.headers))
        .end(body);
  } finally {
    response.off("close", cancel);
  }
}
