import type { createLocalMcpOAuthAccountView } from "../application/local-mcp-oauth-account-library.js";
import { createLocalMcpLibraryBrowse } from "../application/local-mcp-library-browse.js";
import {
  createMcpHandler,
  McpServer,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import {
  registerDemoLibrarySourcesReadTool,
  registerDemoSeriesReadTool,
  registerDemoMissingEpisodesTool,
  registerDemoMissingFilmsTool,
  registerLocalOAuthLibraryBrowseTool,
} from "./demo-series-mcp.js";
import { registerDemoAgenda } from "./demo-calendar-mcp.js";
import { createLocalMcpOAuthResource } from "./local-mcp-oauth-resource.js";

/** Only mounted by a dedicated local test harness. The regular server and
 * the Web demo retain their existing auth and capabilities. */
export function createLocalMcpOAuthCatalogue(options: {
  resourceOrigin: string;
  issuer: string;
  verifier: OAuthTokenVerifier;
  readAccountView?: ReturnType<typeof createLocalMcpOAuthAccountView>;
}) {
  const readView = options.readAccountView;
  const readAccountLibrary = async (auth: AuthInfo) =>
    (await readView?.(auth))?.library ?? null;
  const browse = readView
    ? createLocalMcpLibraryBrowse(readAccountLibrary)
    : undefined;
  const transport = createMcpHandler(
    ({ authInfo }) => {
      const server = new McpServer({
        name: "arrpilot-oauth-fixture-reader",
        version: "0.0.0",
      });
      if (!readView) {
        registerDemoSeriesReadTool(server);
      } else {
        registerDemoLibrarySourcesReadTool(server, async () =>
          authInfo === undefined ? null : readAccountLibrary(authInfo),
        );
        registerDemoMissingFilmsTool(server, async () =>
          authInfo === undefined
            ? null
            : ((await readView(authInfo))?.missingFilms ?? null),
        );
        registerDemoMissingEpisodesTool(server, async () =>
          authInfo === undefined
            ? null
            : ((await readView(authInfo))?.missingEpisodes ?? null),
        );
        registerDemoAgenda(server, async () =>
          authInfo === undefined
            ? null
            : ((await readView(authInfo))?.calendar ?? null),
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
