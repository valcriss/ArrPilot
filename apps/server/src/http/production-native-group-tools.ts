import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import {
  productionGroupTools,
  productionGroupScopes,
  productionGroupOutputMatches,
  type ProductionGroupOperation,
  type ProductionGroupAction,
} from "../application/production-native-group-contract.js";

export type ProductionNativeGroup = Readonly<{
  monitoring: boolean;
  addition: boolean;
  run: (
    auth: AuthInfo,
    operation: ProductionGroupOperation,
    action: ProductionGroupAction,
    input: unknown,
    signal: AbortSignal,
  ) => Promise<unknown>;
}>;
export function registerProductionNativeGroupTools(
  server: McpServer,
  auth: AuthInfo,
  service: ProductionNativeGroup,
) {
  if (auth.extra?.["customRole"]) return;
  for (const def of productionGroupTools) {
    if (
      !(def.operation.endsWith("-monitoring")
        ? service.monitoring
        : service.addition) ||
      !productionGroupScopes(def.operation).every((scope) =>
        auth.scopes.includes(scope),
      )
    )
      continue;
    const executing = def.action === "execute";
    server.registerTool(
      def.name,
      {
        description:
          def.action === "prepare"
            ? "Review an exact ordered group of 2–20 independently approved items. Present the entire plan and digest to the user; no writes."
            : executing
              ? "ONLY after explicit human confirmation send the exact reviewed batch reference and digest with confirmedByUser true. There may be partial success or an unknown outcome; never retry automatically. Read the original receipts."
              : def.action === "receipt"
                ? "Read exact original group child receipts using the original ordered plan and batch reference. A missing receipt is not proof of no write."
                : "Discard a pending review without sending any native write.",
        inputSchema: def.input,
        outputSchema: def.output,
        annotations: {
          readOnlyHint: !executing,
          destructiveHint: false,
          idempotentHint: !executing,
          openWorldHint: def.action !== "cancel",
        },
      },
      async (input: unknown, ctx: ServerContext) => {
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(def.action === "cancel" ? 10000 : 70000),
        ]);
        try {
          const result = await service.run(
            auth,
            def.operation,
            def.action,
            input,
            signal,
          );
          if (
            !signal.aborted &&
            productionGroupOutputMatches(def, input, result)
          ) {
            const parsed = def.output.safeParse(result);
            if (
              parsed.success &&
              parsed.data &&
              typeof parsed.data === "object"
            )
              return {
                content: [
                  { type: "text" as const, text: JSON.stringify(parsed.data) },
                ],
                structuredContent: parsed.data as Record<string, unknown>,
              };
          }
        } catch {
          /* No retry. */
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: executing
                ? "Group outcome unavailable or unconfirmed. Read the original receipts; never retry automatically."
                : "Group unavailable or not authorized.",
            },
          ],
        };
      },
    );
  }
}
