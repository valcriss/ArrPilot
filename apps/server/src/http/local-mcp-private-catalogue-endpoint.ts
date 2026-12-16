import {
  createMcpHandler,
  McpServer,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import {
  privateCataloguePageInput,
  privateCataloguePageOutput,
} from "../application/local-mcp-private-catalogue-page.js";
import type { createLocalMcpPrivateCataloguePage } from "../application/local-mcp-private-arr.js";
import { createLocalMcpOAuthResource } from "./local-mcp-oauth-resource.js";

type ReadPage = ReturnType<typeof createLocalMcpPrivateCataloguePage>;

export function registerLocalPrivateCataloguePageTool(
  server: McpServer,
  auth: AuthInfo | undefined,
  readPage: ReadPage,
) {
  server.registerTool(
    "read_local_arr_catalogue_page",
    {
      description:
        "Read a fresh page of up to 20 titles from one explicitly approved source. Pages do not pin a snapshot. File states come from the source, not a disk check. No activation or writes.",
      inputSchema: privateCataloguePageInput,
      outputSchema: privateCataloguePageOutput,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      },
    },
    async (input, ctx) => {
      const signal = AbortSignal.any([
        AbortSignal.timeout(6000),
        ctx.mcpReq.signal,
      ]);
      let result: Awaited<ReturnType<ReadPage>> = null;
      try {
        if (auth && !signal.aborted)
          result = await readPage(auth, input, signal);
      } catch {
        // Never send upstream errors, credential values or internal context.
      }
      const output = privateCataloguePageOutput.safeParse(result);
      if (!output.success || signal.aborted)
        return {
          isError: true,
          content: [{ type: "text", text: "Source not visible." }],
        };
      return {
        content: [{ type: "text", text: JSON.stringify(output.data) }],
        structuredContent: output.data,
      };
    },
  );
}

/** No listener and no fixture registrations. The caller must supply a live
 * verifier, a reader that revalidates source consent, and local admission. */
export function createLocalMcpPrivateCatalogueEndpoint(options: {
  resourceOrigin: string;
  issuer: string;
  verifier: OAuthTokenVerifier;
  readPage: ReadPage;
}) {
  const transport = createMcpHandler(
    ({ authInfo }) => {
      const server = new McpServer({
        name: "arrpilot-private-catalogue",
        version: "0.0.0",
      });
      registerLocalPrivateCataloguePageTool(server, authInfo, options.readPage);
      return server;
    },
    { maxRequestBodySize: 16 * 1024 },
  );
  return {
    fetch: createLocalMcpOAuthResource({
      resourceOrigin: options.resourceOrigin,
      issuer: options.issuer,
      verifier: options.verifier,
      resourceName: "ArrPilot private catalogue",
      read: (request, authInfo) =>
        request.method === "POST"
          ? transport.fetch(request, { authInfo })
          : Promise.resolve(
              new Response(null, { status: 405, headers: { Allow: "POST" } }),
            ),
    }),
    close: transport.close,
  };
}
