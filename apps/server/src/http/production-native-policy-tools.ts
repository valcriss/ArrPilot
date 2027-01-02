import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import type { NativePolicyOperation } from "@arrpilot/database";
import {
  productionPolicyDescription,
  productionPolicyMutates,
  productionPolicyOutputMatches,
  productionPolicyScopes,
  productionPolicyTools,
  type ProductionPolicyAction,
} from "../application/production-native-policy-contract.js";

export type ProductionNativePolicy = (
  auth: AuthInfo,
  operation: NativePolicyOperation,
  action: ProductionPolicyAction,
  input: unknown,
  signal: AbortSignal,
) => Promise<unknown>;

/** Deliberately separate production-only registry. No group, scheduled, episode or other write is implied. */
export function registerProductionNativePolicyTools(
  server: McpServer,
  auth: AuthInfo,
  run: ProductionNativePolicy,
) {
  for (const def of productionPolicyTools) {
    if (
      !productionPolicyScopes(def.operation).every((scope) =>
        auth.scopes.includes(scope),
      )
    )
      continue;
    const mutates = productionPolicyMutates(def.action);
    const executing = def.action === "execute" || def.action === "executeUndo";
    server.registerTool(
      def.name,
      {
        description: productionPolicyDescription(def),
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
            productionPolicyOutputMatches(def, input, result)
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
                : "Policy unavailable or not authorized.",
            },
          ],
        };
      },
    );
  }
}
