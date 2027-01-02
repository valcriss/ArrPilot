import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import type { NativeMonitoringOperation } from "@arrpilot/database";
import {
  productionMonitoringDescription,
  productionMonitoringMutates,
  productionMonitoringOutputMatches,
  productionMonitoringScopes,
  productionMonitoringTools,
  type ProductionMonitoringAction,
} from "../application/production-native-monitoring-contract.js";

export type ProductionNativeMonitoring = (
  auth: AuthInfo,
  operation: NativeMonitoringOperation,
  action: ProductionMonitoringAction,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;

/** Deliberately separate production-only registry. The existing fixture
 * series/movie scopes, mode, group, scheduled and other writes are untouched. */
export function registerProductionNativeMonitoringTools(
  server: McpServer,
  auth: AuthInfo,
  run: ProductionNativeMonitoring,
) {
  if (!productionMonitoringScopes.every((scope) => auth.scopes.includes(scope)))
    return;
  for (const def of productionMonitoringTools) {
    const mutates = productionMonitoringMutates(def.action);
    const executing = def.action === "execute" || def.action === "executeUndo";
    server.registerTool(
      def.name,
      {
        description: productionMonitoringDescription(def),
        inputSchema: def.input,
        outputSchema: def.output,
        annotations: {
          readOnlyHint: !mutates,
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint: executing || def.action === "reconcile",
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
            productionMonitoringOutputMatches(def, input, result)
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
          /* never retry a native command */
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: executing
                ? "Outcome unavailable or unconfirmed. Read the receipt; never retry automatically."
                : "Monitoring unavailable or not authorized.",
            },
          ],
        };
      },
    );
  }
}
