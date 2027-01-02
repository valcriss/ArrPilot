import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import {
  productionTargetedBatchScopes,
  productionTargetedBatchTools,
  productionTargetedBatchDescription,
  productionTargetedBatchResultMatches,
  type ProductionTargetedBatchAction,
} from "../application/production-targeted-batch-contract.js";
export type ProductionTargetedBatch = (
  auth: AuthInfo,
  action: ProductionTargetedBatchAction,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;
export function registerProductionTargetedBatchTools(
  server: McpServer,
  auth: AuthInfo,
  run: ProductionTargetedBatch,
) {
  if (!productionTargetedBatchScopes.every((s) => auth.scopes.includes(s)))
    return;
  for (const def of productionTargetedBatchTools) {
    const execute = def.action === "execute";
    server.registerTool(
      def.name,
      {
        description: productionTargetedBatchDescription(def.action),
        inputSchema: def.input,
        outputSchema: def.output,
        annotations: {
          readOnlyHint: def.action === "review" || def.action === "receipt",
          destructiveHint: false,
          idempotentHint: !execute,
          openWorldHint: execute || def.action === "reconcile",
        },
      },
      async (input: unknown, ctx: ServerContext) => {
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(
            execute ? 70000 : def.action === "receipt" ? 10000 : 30000,
          ),
        ]);
        try {
          const result = await run(auth, def.action, input, signal);
          if (
            !signal.aborted &&
            productionTargetedBatchResultMatches(def, input, result)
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
        } catch {
          /* never retry */
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: execute
                ? "Outcome unavailable or unconfirmed. Read exact batch child receipts; never retry the batch."
                : "Targeted batch unavailable or not authorized.",
            },
          ],
        };
      },
    );
  }
}
