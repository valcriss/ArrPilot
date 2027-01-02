import { createHmac, type KeyObject } from "node:crypto";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { McpToolRecorder } from "./local-mcp-telemetry.js";

const actorPattern = /^[A-Za-z0-9_-]{1,128}$/u;
const clientPattern =
  /^(?:aprod-[A-Za-z0-9_-]{32}|arrpilot-manual-[A-Za-z0-9_-]{8,96})$/u;
const chatgptMetadata = "https://chatgpt.com/oauth/client.json";
/** Stable installation-local pseudonyms derived from a separately admitted
 * key. The only caller is the production endpoint's verified AuthInfo path.
 * No raw account ID, client metadata URL or token enters aggregate storage. */
export function createProductionMcpIdentityProjection(key: KeyObject) {
  if (key.type !== "secret" || key.symmetricKeySize !== 32)
    throw Error("Production MCP telemetry key unavailable");
  const pseudonym = (domain: "actor" | "client", value: string) =>
    domain +
    "-" +
    createHmac("sha256", key)
      .update(JSON.stringify(["arrpilot-mcp-statistics-v1", domain, value]))
      .digest("hex");
  return (auth: AuthInfo) => {
    const actor = auth.extra?.["accountId"],
      client = auth.clientId;
    return {
      actor:
        typeof actor === "string" && actorPattern.test(actor)
          ? pseudonym("actor", actor)
          : "unknown",
      client:
        typeof client === "string" &&
        (clientPattern.test(client) || client === chatgptMetadata)
          ? pseudonym("client", client)
          : "unknown",
    };
  };
}

/** No queue, replay or retry. A busy/closing/failed lease can drop the
 * observation without changing the original tool result. The statistics are
 * observed executed callbacks, never a complete transport request ledger. */
export function createBoundedProductionMcpRecorder(
  record: McpToolRecorder,
  closing: () => boolean,
): McpToolRecorder {
  let active = 0;
  return async (observation) => {
    if (closing() || active >= 4) return false;
    active++;
    try {
      return await record(observation);
    } catch {
      return false;
    } finally {
      active--;
    }
  };
}
