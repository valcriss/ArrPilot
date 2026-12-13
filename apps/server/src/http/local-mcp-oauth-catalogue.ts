import {
  createMcpHandler,
  McpServer,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import { registerDemoSeriesReadTool } from "./demo-series-mcp.js";
import { createLocalMcpOAuthResource } from "./local-mcp-oauth-resource.js";

/** Only mounted by a dedicated local test harness. The regular server and
 * the Web demo retain their existing auth and capabilities. */
export function createLocalMcpOAuthCatalogue(options: {
  resourceOrigin: string;
  issuer: string;
  verifier: OAuthTokenVerifier;
}) {
  const transport = createMcpHandler(
    () => {
      const server = new McpServer({
        name: "arrpilot-oauth-fixture-reader",
        version: "0.0.0",
      });
      registerDemoSeriesReadTool(server);
      return server;
    },
    { maxRequestBodySize: 256 * 1024 },
  );
  return {
    fetch: createLocalMcpOAuthResource({
      ...options,
      read: (request, authInfo) => {
        if (request.method !== "POST")
          return Promise.resolve(
            new Response(null, { status: 405, headers: { Allow: "POST" } }),
          );
        return transport.fetch(request, { authInfo });
      },
    }),
    close: transport.close,
  };
}
