import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import {
  productionReleaseGroupScopes,
  productionReleaseGroupTools,
  productionReleaseGroupResultMatches,
  type ProductionReleaseGroupAction,
} from "../application/production-release-group-contract.js";
export type ProductionReleaseGroup = (
  auth: AuthInfo,
  action: ProductionReleaseGroupAction,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;
export function registerProductionReleaseGroupTools(
  server: McpServer,
  auth: AuthInfo,
  run: ProductionReleaseGroup,
) {
  if (!productionReleaseGroupScopes.every((s) => auth.scopes.includes(s)))
    return;
  for (const def of productionReleaseGroupTools) {
    const execute = def.action === "execute";
    server.registerTool(
      def.name,
      {
        description: def.description,
        inputSchema: def.input,
        outputSchema: def.output,
        annotations: {
          readOnlyHint: !execute && def.action !== "cancel",
          destructiveHint: false,
          idempotentHint: !execute,
          openWorldHint:
            execute || def.action === "review" || def.action === "observe",
        },
      },
      async (input: unknown, ctx: ServerContext) => {
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(
            execute
              ? 190000
              : def.action === "review"
                ? 110000
                : def.action === "receipt"
                  ? 10000
                  : 30000,
          ),
        ]);
        try {
          const q = def.input.safeParse(input);
          if (q.success) {
            const result = await run(auth, def.action, q.data, signal);
            if (
              !signal.aborted &&
              productionReleaseGroupResultMatches(def.action, q.data, result)
            ) {
              const p = def.output.safeParse(result);
              if (p.success)
                return {
                  content: [
                    { type: "text" as const, text: JSON.stringify(p.data) },
                  ],
                  structuredContent: p.data,
                };
            }
          }
        } catch {
          /* no retry */
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: execute
                ? "Outcome unavailable or unconfirmed. Read exact group child receipts; never retry the group."
                : "Release group unavailable or not authorized.",
            },
          ],
        };
      },
    );
  }
}
