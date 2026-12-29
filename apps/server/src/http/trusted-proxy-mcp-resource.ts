import type { FastifyInstance } from "fastify";
import { readProductionOrigin } from "../network/production-origin.js";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import { serveLocalMcpResource } from "./local-mcp-resource-bridge.js";
import { createTrustedProxyTransportPolicy } from "./web-auth-origin.js";

type Catalogue = Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0];
type ReadOnlyAdmission = Pick<Catalogue, "verifier" | "readPage">;

/** Explicit resource-side production building block. Does not create a
 * listener, issuer, database, accounts, browser sessions or write tools. The
 * supplied verifier/reader must enforce current grants. This is intentionally
 * not registered by the default or private service entrypoint. */
export function registerTrustedProxyMcpResource(
  app: FastifyInstance,
  config: Readonly<{ origin: string; proxyAddresses: readonly string[] }>,
  { verifier, readPage }: ReadOnlyAdmission,
) {
  const origin = readProductionOrigin(config.origin);
  if (!origin) throw new Error("Invalid production MCP resource origin");
  const proxyAddresses = Object.freeze([...config.proxyAddresses]);
  const admitsTransport = createTrustedProxyTransportPolicy({
    origin: origin.origin,
    proxyAddresses,
  });
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin.origin,
    issuer: origin.origin,
    originMode: "trusted-https-edge",
    verifier,
    readPage,
  });
  app.addHook("onClose", () => endpoint.close());
  for (const path of ["/mcp", "/.well-known/oauth-protected-resource/mcp"]) {
    app.route({
      method: ["GET", "POST", "DELETE", "OPTIONS"],
      url: path,
      exposeHeadRoute: false,
      async onRequest(request, reply) {
        if (!admitsTransport(request.raw))
          return reply.code(403).header("cache-control", "no-store").send();
        reply.hijack();
        try {
          await serveLocalMcpResource(
            request.raw,
            reply.raw,
            origin,
            endpoint,
            { kind: "trusted-https-edge", proxyAddresses },
          );
        } catch {
          if (!reply.raw.destroyed && !reply.raw.headersSent)
            reply.raw.writeHead(503, { "Cache-Control": "no-store" }).end();
        }
      },
      handler(_request, reply) {
        return reply.code(404).send();
      },
    });
  }
}
