import {
  matchesPrivateReleasePage,
  privateReleasePageOutput,
} from "../application/private-arr-release-search.js";
import {
  matchesPrivateWantedPage,
  privateWantedOutput,
} from "../application/private-arr-wanted.js";
import {
  targetedReview,
  releaseReview,
} from "../application/production-native-command-contract.js";
import type {
  AuthInfo,
  McpServer,
  ServerContext,
} from "@modelcontextprotocol/server";
import type { NativeCommandOperation } from "@arrpilot/database";
import {
  productionCommandTools,
  productionCommandScopes,
  productionCommandMutates,
  exactCommandReceipt,
  matchesProductionCommandTarget,
  targetedExecute,
  type ProductionCommandAction,
} from "../application/production-native-command-contract.js";
import { z } from "zod";
export type ProductionNativeCommands = Readonly<{
  targeted: boolean;
  releaseGrab: boolean;
  run: (
    auth: AuthInfo,
    operation: NativeCommandOperation,
    action: ProductionCommandAction,
    input: unknown,
    signal: AbortSignal,
  ) => Promise<unknown>;
}>;
const object = z
  .object({ source: z.string(), operationId: z.uuidv4().optional() })
  .loose();
export function registerProductionNativeCommandTools(
  server: McpServer,
  auth: AuthInfo,
  service: ProductionNativeCommands,
) {
  for (const def of productionCommandTools) {
    if (
      !(def.operation === "targeted-search"
        ? service.targeted
        : service.releaseGrab) ||
      !productionCommandScopes(def.operation).every((scope) =>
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
          readOnlyHint: !productionCommandMutates(def.action),
          destructiveHint: false,
          idempotentHint: true,
          openWorldHint:
            executing ||
            def.action === "observe" ||
            def.action === "reconcile" ||
            def.action === "review",
        },
      },
      async (input: unknown, ctx: ServerContext) => {
        const signal = AbortSignal.any([
          ctx.mcpReq.signal,
          AbortSignal.timeout(
            def.operation === "release-grab" &&
              (def.action === "review" || executing)
              ? 110000
              : executing
                ? 45000
                : 30000,
          ),
        ]);
        try {
          const q = def.input.safeParse(input),
            common = object.safeParse(input);
          if (q.success && common.success) {
            const result = await service.run(
              auth,
              def.operation,
              def.action,
              q.data,
              signal,
            );
            const checked = def.output.safeParse(result);
            if (!signal.aborted && checked.success) {
              const r = checked.data as Record<string, unknown>,
                source = common.data.source;
              const sourceMatches = !("source" in r) || r.source === source;
              const idMatches =
                !("operationId" in r) ||
                common.data.operationId === undefined ||
                r.operationId === common.data.operationId;
              const receiptMatches =
                !("receipt" in r) ||
                !!exactCommandReceipt(
                  r.receipt,
                  def.operation,
                  source,
                  common.data.operationId ??
                    String((q.data as Record<string, unknown>).preparationRef),
                );
              let exactReview = true;
              if (
                def.action === "review" &&
                def.operation === "targeted-search"
              ) {
                const request = targetedReview.safeParse(q.data),
                  output = privateWantedOutput.safeParse(r);
                exactReview =
                  request.success &&
                  output.success &&
                  matchesPrivateWantedPage(output.data, {
                    source: request.data.source,
                    mode: "missing",
                    monitored: true,
                    page: request.data.page,
                    triage: true,
                    selection: [request.data.target],
                    targetedSearch: request.data.preparationRef
                      ? {
                          stage: "confirm",
                          preparationRef: request.data.preparationRef,
                        }
                      : { stage: "prepare" },
                  });
              } else if (
                def.action === "review" &&
                def.operation === "release-grab"
              ) {
                const request = releaseReview.safeParse(q.data),
                  output = privateReleasePageOutput.safeParse(r);
                exactReview =
                  request.success &&
                  output.success &&
                  matchesPrivateReleasePage(output.data, request.data);
              } else if (
                def.action === "execute" &&
                def.operation === "targeted-search"
              ) {
                const request = targetedExecute.safeParse(q.data);
                exactReview =
                  request.success &&
                  (!("operationId" in r) ||
                    r.operationId === request.data.preparationRef) &&
                  (!("receipt" in r) ||
                    matchesProductionCommandTarget(
                      exactCommandReceipt(
                        r.receipt,
                        def.operation,
                        source,
                        request.data.preparationRef,
                      )?.target,
                      request.data.target,
                    ));
              }
              // Never project a mismatched receipt or source even if the internal callback returned it.
              if (sourceMatches && idMatches && receiptMatches && exactReview)
                return {
                  content: [
                    {
                      type: "text" as const,
                      text: JSON.stringify(checked.data),
                    },
                  ],
                  structuredContent: checked.data,
                };
            }
          }
        } catch {
          /* no implicit retry */
        }
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: executing
                ? "Command outcome unavailable. Check the original receipt; never retry automatically."
                : "Command review or receipt unavailable or not authorized.",
            },
          ],
        };
      },
    );
  }
}
