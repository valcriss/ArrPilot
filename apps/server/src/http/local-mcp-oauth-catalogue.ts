import { createLocalMcpLibraryBrowse } from "../application/local-mcp-library-browse.js";
import {
  createMcpHandler,
  McpServer,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import type { DemoLibraryResult } from "@arrpilot/core";
import {
  registerDemoLibrarySourcesReadTool,
  registerDemoSeriesReadTool,
  registerLocalOAuthLibraryBrowseTool,
} from "./demo-series-mcp.js";
import { createLocalMcpOAuthResource } from "./local-mcp-oauth-resource.js";

/** Only mounted by a dedicated local test harness. The regular server and
 * the Web demo retain their existing auth and capabilities. */
export function createLocalMcpOAuthCatalogue(options: {
  resourceOrigin: string;
  issuer: string;
  verifier: OAuthTokenVerifier;
  readAccountLibrary?: (auth: AuthInfo) => Promise<DemoLibraryResult | null>;
}) {
  const readAccountLibrary = options.readAccountLibrary;
  const browse = readAccountLibrary
    ? createLocalMcpLibraryBrowse(readAccountLibrary)
    : undefined;
  const transport = createMcpHandler(
    ({ authInfo }) => {
      const server = new McpServer({
        name: "arrpilot-oauth-fixture-reader",
        version: "0.0.0",
      });
      if (readAccountLibrary === undefined) {
        registerDemoSeriesReadTool(server);
      } else {
        registerDemoLibrarySourcesReadTool(server, async () =>
          authInfo === undefined ? null : readAccountLibrary(authInfo),
        );
        if (browse)
          registerLocalOAuthLibraryBrowseTool(server, async (query) =>
            authInfo === undefined
              ? { kind: "unavailable" }
              : browse(authInfo, query),
          );
      }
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
