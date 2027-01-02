import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import {
  productionEpisodeModeScopes,
  productionEpisodeModeTools,
  productionEpisodeModeDescription,
  productionEpisodeModeResultMatches,
  type ProductionEpisodeModeAction,
} from "../application/production-episode-mode-contract.js";
export type ProductionEpisodeMode = (
  auth: AuthInfo,
  action: ProductionEpisodeModeAction,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;
export function registerProductionEpisodeModeTools(
  server: McpServer,
  auth: AuthInfo,
  run: ProductionEpisodeMode,
) {
  if (!productionEpisodeModeScopes.every((s) => auth.scopes.includes(s)))
    return;
  for (const def of productionEpisodeModeTools) {
    const execute = def.action === "execute";
    server.registerTool(
      def.name,
      {
        description: productionEpisodeModeDescription(def.action),
        inputSchema: def.input,
        outputSchema: def.output,
        annotations: {
          readOnlyHint: def.action === "prepare" || def.action === "receipt",
          destructiveHint: false,
          idempotentHint: !execute,
          openWorldHint: execute || def.action === "reconcile",
        },
      },
      async (input: unknown, ctx: ServerContext) => {
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(
            execute ? 120000 : def.action === "receipt" ? 10000 : 30000,
          ),
        ]);
        try {
          const result = await run(auth, def.action, input, signal);
          if (
            !signal.aborted &&
            productionEpisodeModeResultMatches(def, input, result)
          ) {
            const parsed = def.output.safeParse(result);
            if (parsed.success)
              return {
                content: [
                  { type: "text" as const, text: JSON.stringify(parsed.data) },
                ],
                structuredContent: parsed.data,
              };
          }
        } catch {
          /* never retry */
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: execute
                ? "Outcome unavailable or unconfirmed. Read exact step receipts; never retry the mode."
                : "Mode unavailable or not authorized.",
            },
          ],
        };
      },
    );
  }
}
