import { request, type IncomingMessage } from "node:http";
import {
  requireLocalArrFixtureOptions,
  type LocalArrOptions,
} from "./local-arr-read-fixture.js";

import {
  acceptsArrStatusContentType,
  arrStatusWithoutBody,
  maxArrStatusBytes,
  projectArrStatus,
  type ArrKind,
  type ArrStatus,
} from "../application/arr-status-response.js";

const host = "127.0.0.1";

async function parseStatus(
  response: IncomingMessage,
  kind: ArrKind,
): Promise<ArrStatus> {
  const type = response.headers["content-type"] ?? "";
  const size = response.headers["content-length"];
  if (
    !acceptsArrStatusContentType(type) ||
    (size !== undefined &&
      (!/^\d+$/u.test(size) || Number(size) > maxArrStatusBytes))
  )
    return { state: "unexpected-service" };

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const part of response as AsyncIterable<Buffer>) {
    total += part.length;
    if (total > maxArrStatusBytes) return { state: "unexpected-service" };
    chunks.push(part);
  }

  return projectArrStatus(kind, Buffer.concat(chunks, total));
}

/**
 * Private compatibility probe. Only the isolated runner provides the port,
 * key and prefix. It accepts no address or URL and has no web/MCP entry point.
 * A valid status does not establish admission for a configured real instance.
 */
export function createLocalArrStatusFixture(
  kind: ArrKind,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<ArrStatus> {
  const { port, key, basePath, timeoutMs } = requireLocalArrFixtureOptions(
    kind,
    options,
  );
  return (signal) =>
    new Promise((resolve) => {
      const timeout = AbortSignal.timeout(timeoutMs);
      const deadline =
        signal === undefined ? timeout : AbortSignal.any([signal, timeout]);
      // A fresh direct socket to a numeric IPv4 address: no resolution, proxy
      // or socket reuse. The native client never follows a redirect.
      const probe = request({
        hostname: host,
        family: 4,
        port,
        path: basePath + "/api/v3/system/status",
        method: "GET",
        agent: false,
        signal: deadline,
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
          resolve(arrStatusWithoutBody(code));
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
