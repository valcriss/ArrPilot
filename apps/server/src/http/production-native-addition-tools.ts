import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import type { NativeAdditionOperation } from "@arrpilot/database";
import {
  productionAdditionMutates,
  productionAdditionOutputMatches,
  productionAdditionScopes,
  productionAdditionTools,
  type ProductionAdditionAction,
} from "../application/production-native-addition-contract.js";
export type ProductionNativeAddition = (
  auth: AuthInfo,
  operation: NativeAdditionOperation,
  action: ProductionAdditionAction,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;
/** Exact singleton production tools only, never the existing fixture batch registry. */
export function registerProductionNativeAdditionTools(
  server: McpServer,
  auth: AuthInfo,
  run: ProductionNativeAddition,
) {
  for (const def of productionAdditionTools) {
    if (
      !productionAdditionScopes(def.operation).every((scope) =>
        auth.scopes.includes(scope),
      )
    )
      continue;
    const executing = def.action === "execute";
    server.registerTool(
      def.name,
      {
        description: def.description,
        inputSchema: def.input,
        outputSchema: def.output,
        annotations: {
          readOnlyHint: !productionAdditionMutates(def.action),
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: def.action !== "receipt",
        },
      },
      async (input: unknown, ctx: ServerContext) => {
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(
            executing ? 90000 : def.action === "receipt" ? 10000 : 30000,
          ),
        ]);
        try {
          const result = await run(
            auth,
            def.operation,
            def.action,
            input,
            signal,
          );
          if (
            !signal.aborted &&
            productionAdditionOutputMatches(def, input, result)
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
          /* no retry after uncertain native admission */
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Exact addition unavailable; never automatically repeat an uncertain submission.",
            },
          ],
        };
      },
    );
  }
}
