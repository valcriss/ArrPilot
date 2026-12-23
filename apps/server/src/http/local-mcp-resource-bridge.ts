import { Buffer } from "node:buffer";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";

const host = "127.0.0.1";
const maxBodyBytes = 16 * 1024;
type Endpoint = ReturnType<typeof createLocalMcpPrivateCatalogueEndpoint>;

function requestHeaders(
  request: IncomingMessage,
  authority: string,
  transport: "direct-loopback" | "admitted-proxy",
) {
  if (request.rawHeaders.length % 2 !== 0) return null;
  const headers = new Headers();
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i]!.toLowerCase();
    const value = request.rawHeaders[i + 1]!;
    if (
      transport === "admitted-proxy" &&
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
  transport: "direct-loopback" | "admitted-proxy" = "direct-loopback",
) {
  const reply = (status: number) => {
    response
      .writeHead(status, { "Cache-Control": "no-store", Connection: "close" })
      .end();
  };
  if (
    request.socket.localAddress !== host ||
    request.socket.remoteAddress !== host ||
    (transport === "direct-loopback" &&
      request.socket.localPort !== Number(origin.port))
  )
    return reply(403);
  const headers = requestHeaders(request, origin.host, transport);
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
        // Only a fully authenticated direct local media:add tool call may
        // outlive the default eight-second idle socket deadline. The body
        // was already bounded; native execution has its own 70s deadline.
        if (
          transport !== "direct-loopback" ||
          method !== "POST" ||
          path !== "/mcp" ||
          !payload ||
          [...auth.scopes].sort().join(" ") !==
            "library:read media:add media:search"
        )
          return;
        try {
          const message = JSON.parse(Buffer.from(payload).toString("utf8"));
          if (
            message?.method === "tools/call" &&
            ["review_movie_addition", "add_movie"].includes(
              message.params?.name,
            )
          )
            response.setTimeout(75000);
          else if (
            message?.method === "tools/call" &&
            message.params?.name === "reconcile_movie_addition_receipt"
          )
            response.setTimeout(20000);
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
