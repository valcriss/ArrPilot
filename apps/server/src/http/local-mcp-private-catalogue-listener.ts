import { once } from "node:events";
import { createServer } from "node:http";
import type { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";

import { serveLocalMcpResource } from "./local-mcp-resource-bridge.js";

const host = "127.0.0.1";
type Endpoint = ReturnType<typeof createLocalMcpPrivateCatalogueEndpoint>;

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
      void serveLocalMcpResource(request, response, origin, endpoint).catch(
        () => {
          if (!response.destroyed && !response.headersSent)
            response.writeHead(503, { "Cache-Control": "no-store" }).end();
        },
      );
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
