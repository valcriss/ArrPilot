import type { McpServer, AuthInfo } from "@modelcontextprotocol/server";
import type { acquireStartupDatabase } from "@arrpilot/database";
export type McpToolRecorder = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>["recordMcpToolObservation"];
const identity = /^[A-Za-z0-9_-]{1,128}$/u;
function verifiedIdentity(value: unknown) {
  return typeof value === "string" && identity.test(value) ? value : "unknown";
}
/** Per-request server registration wrapper. Capture only the developer-defined
 * tool name, provider-verified identities, callback result class and elapsed
 * time. No input, output, token, resource, error message or request metadata
 * is copied to storage. Registration and original result semantics are intact. */
export function instrumentMcpToolCallbacks(
  server: McpServer,
  auth: AuthInfo,
  record: McpToolRecorder,
  projectIdentity?: (auth: AuthInfo) => { actor: string; client: string },
) {
  const original = server.registerTool;
  const { actor, client } = projectIdentity?.(auth) ?? {
    actor: verifiedIdentity(auth.extra?.["accountId"]),
    client: verifiedIdentity(auth.clientId),
  };
  server.registerTool = ((
    name: string,
    config: unknown,
    callback: (...args: never[]) => unknown,
  ) => {
    async function tracked(this: unknown, ...args: unknown[]) {
      const started = performance.now();
      let outcome: "success" | "error" = "error";
      try {
        const result: unknown = await Reflect.apply(callback, this, args);
        outcome =
          typeof result === "object" &&
          result !== null &&
          "isError" in result &&
          result.isError === true
            ? "error"
            : "success";
        return result;
      } finally {
        const latencyMs = Math.round(performance.now() - started);
        try {
          await record({ tool: name, actor, client, outcome, latencyMs });
        } catch {
          /* telemetry cannot alter the tool result */
        }
      }
    }
    return Reflect.apply(original, server, [name, config, tracked]);
  }) as McpServer["registerTool"];
}
