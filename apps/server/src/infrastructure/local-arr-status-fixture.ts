import { request, type IncomingMessage } from "node:http";
import {
  requireLocalArrFixtureOptions,
  type LocalArrOptions,
} from "./local-arr-read-fixture.js";

export type LocalArrStatus =
  | Readonly<{ state: "reachable"; version: string }>
  | Readonly<{
      state: "auth-rejected" | "unexpected-service" | "timeout" | "unavailable";
    }>;

const maxBytes = 32 * 1024;
const host = "127.0.0.1";

async function parseStatus(
  response: IncomingMessage,
  kind: "Sonarr" | "Radarr",
): Promise<LocalArrStatus> {
  const type = response.headers["content-type"] ?? "";
  const size = response.headers["content-length"];
  if (
    !/^application\/json(?:\s*;|$)/iu.test(type) ||
    (size !== undefined && (!/^\d+$/u.test(size) || Number(size) > maxBytes))
  )
    return { state: "unexpected-service" };

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const part of response as AsyncIterable<Buffer>) {
    total += part.length;
    if (total > maxBytes) return { state: "unexpected-service" };
    chunks.push(part);
  }

  let value: unknown;
  try {
    value = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        Buffer.concat(chunks, total),
      ),
    );
  } catch {
    return { state: "unexpected-service" };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return { state: "unexpected-service" };
  const { appName, version } = value as Record<string, unknown>;
  return appName === kind &&
    typeof version === "string" &&
    /^(?:\d{1,5}\.){3}\d{1,5}$/u.test(version)
    ? { state: "reachable", version }
    : { state: "unexpected-service" };
}

/**
 * Private compatibility probe. Only the isolated runner provides the port,
 * key and prefix. It accepts no address or URL and has no web/MCP entry point.
 * A valid status does not establish admission for a configured real instance.
 */
export function createLocalArrStatusFixture(
  kind: "Sonarr" | "Radarr",
  options: LocalArrOptions,
): () => Promise<LocalArrStatus> {
  const { port, key, basePath, timeoutMs } = requireLocalArrFixtureOptions(
    kind,
    options,
  );
  return () =>
    new Promise((resolve) => {
      const timeout = AbortSignal.timeout(timeoutMs);
      // A fresh direct socket to a numeric IPv4 address: no resolution, proxy
      // or socket reuse. The native client never follows a redirect.
      const probe = request({
        hostname: host,
        family: 4,
        port,
        path: basePath + "/api/v3/system/status",
        method: "GET",
        agent: false,
        signal: timeout,
        headers: { Accept: "application/json", "X-Api-Key": key },
      });
      const unavailable = () =>
        resolve({ state: timeout.aborted ? "timeout" : "unavailable" });
      probe.on("error", unavailable);
      probe.on("response", (response) => {
        response.on("error", unavailable);
        const socket = response.socket;
        if (
          socket.remoteAddress !== host ||
          socket.remotePort !== port ||
          socket.localAddress !== host
        ) {
          resolve({ state: "unavailable" });
          response.destroy();
          return;
        }
        const code = response.statusCode;
        if (code !== 200) {
          resolve({
            state:
              code === 401 || code === 403
                ? "auth-rejected"
                : code !== undefined && code >= 500
                  ? "unavailable"
                  : "unexpected-service",
          });
          response.destroy();
          return;
        }
        void parseStatus(response, kind).then((status) => {
          resolve(status);
          response.destroy();
        }, unavailable);
      });
      probe.end();
    });
}
