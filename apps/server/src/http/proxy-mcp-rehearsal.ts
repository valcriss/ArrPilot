import type { FastifyInstance } from "fastify";
import { createLocalMcpPrivateCatalogueEndpoint } from "./local-mcp-private-catalogue-endpoint.js";
import { serveLocalMcpResource } from "./local-mcp-resource-bridge.js";

export type ProxyMcpRehearsal = Pick<
  Parameters<typeof createLocalMcpPrivateCatalogueEndpoint>[0],
  "issuer" | "verifier" | "readPage"
>;

/** Internal loopback recipe, never enabled by a default entrypoint. The shared
 * transport hook admits the edge, then the MCP SDK independently verifies OAuth. */
export function registerProxyMcpRehearsal(
  app: FastifyInstance,
  origin: string,
  { issuer, verifier, readPage }: ProxyMcpRehearsal,
) {
  const url = new URL(origin);
  if (url.protocol !== "https:" || url.hostname !== "127.0.0.1" || !url.port)
    throw new Error("The proxy MCP rehearsal requires loopback HTTPS.");
  const endpoint = createLocalMcpPrivateCatalogueEndpoint({
    resourceOrigin: origin,
    issuer,
    verifier,
    readPage,
  });
  const targets = ["/mcp", "/.well-known/oauth-protected-resource/mcp"];
  app.addHook("onClose", () => endpoint.close());
  for (const target of targets) {
    app.route({
      method: ["GET", "POST", "DELETE", "OPTIONS"],
      url: target,
      exposeHeadRoute: false,
      async onRequest(request, reply) {
        reply.hijack();
        try {
          await serveLocalMcpResource(
            request.raw,
            reply.raw,
            url,
            endpoint,
            "admitted-proxy",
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
