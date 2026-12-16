import { Buffer } from "node:buffer";
import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";

const host = "127.0.0.1";
const maxBodyBytes = 16 * 1024;
type Endpoint = ReturnType<typeof createLocalMcpPrivateCatalogueEndpoint>;

function requestHeaders(request: IncomingMessage, authority: string) {
  const headers = new Headers();
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i]!.toLowerCase();
    const value = request.rawHeaders[i + 1]!;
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

async function serve(
  request: IncomingMessage,
  response: ServerResponse,
  origin: URL,
  endpoint: Endpoint,
) {
  const reply = (status: number) => {
    response
      .writeHead(status, { "Cache-Control": "no-store", Connection: "close" })
      .end();
  };
  if (
    request.socket.localAddress !== host ||
    request.socket.remoteAddress !== host ||
    request.socket.localPort !== Number(origin.port)
  )
    return reply(403);
  const headers = requestHeaders(request, origin.host);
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
    const result = await endpoint.fetch(
      new Request(new URL(path, origin), {
        method,
        headers,
        ...(size ? { body: new Uint8Array(Buffer.concat(chunks)) } : {}),
        signal: signal.signal,
      }),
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

/** Internal listener; no proxy, user agent launch, shared HTTP server or
 * externally supplied bind address. An explicit caller owns authentication. */
export async function startLocalMcpPrivateCatalogueListener(
  createEndpoint: (resourceOrigin: string) => Endpoint,
) {
  let endpoint: Endpoint | undefined;
  let origin: URL | undefined;
  const server = createServer(
    {
      requestTimeout: 10_000,
      headersTimeout: 5_000,
      connectionsCheckingInterval: 1000,
    },
    (request, response) => {
      if (!endpoint || !origin) {
        response.writeHead(503).end();
        return;
      }
      void serve(request, response, origin, endpoint).catch(() => {
        if (!response.destroyed && !response.headersSent)
          response.writeHead(503, { "Cache-Control": "no-store" }).end();
      });
    },
  );
  server.maxConnections = 16;
  server.setTimeout(8000, (socket) => socket.destroy());
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      await Promise.all([
        new Promise<void>((resolve, reject) => {
          server.close((error) =>
            error &&
            (!("code" in error) || error.code !== "ERR_SERVER_NOT_RUNNING")
              ? reject(error)
              : resolve(),
          );
          server.closeAllConnections();
        }),
        endpoint?.close(),
      ]);
    })());
  try {
    const listening = once(server, "listening");
    server.listen(0, host);
    await listening;
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Local resource unavailable");
    origin = new URL(`http://${host}:${String(address.port)}`);
    endpoint = createEndpoint(origin.origin);
    return Object.freeze({ origin: origin.origin, close });
  } catch {
    await close();
    throw new Error("Unable to start private MCP resource");
  }
}
