import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import type { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readFixtureGrantedDraftBinding" | "readFixtureGrantedDraftKey"
>;

type FixtureSourceOptions = {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
};

/** Only fixed recipe sources can be offered during Web consent.
 * Lookup checks current rights and approval without contacting Arr. */
export function createLocalMcpPrivateArrFixtureScope(
  { approval, store, openEnvelope }: FixtureSourceOptions,
  draftIds: readonly string[],
) {
  const sources = [...new Set(draftIds)];
  if (sources.length === 0 || sources.length > 16)
    throw new Error("Invalid private Arr recipe sources");
  return async (accountId: string): Promise<ReadonlySet<string>> => {
    const allowed = new Set<string>();
    for (const id of sources) {
      const row = approval.find(id);
      if (row === null) continue;
      const digest = Buffer.from(row.keySha256, "hex");
      try {
        const binding = await store.readFixtureGrantedDraftBinding(
          accountId,
          id,
          row.baseUrl,
          digest,
          openEnvelope,
        );
        if (binding !== null) allowed.add(id);
      } finally {
        digest.fill(0);
      }
    }
    return allowed;
  };
}

/** Independent fixture-only capability: a Web administrator session cannot
 * substitute for OAuth and an OAuth grant cannot substitute for a source right.
 * No draft activation, inferred rights, or runtime listener is created. */
export function createLocalMcpPrivateArrRead({
  approval,
  store,
  openEnvelope,
  connect,
  oauth,
}: FixtureSourceOptions & {
  connect?: ReturnType<typeof createLocalVerifiedArrChannel>;
  oauth: Parameters<typeof createLocalMcpOAuthReadBinding>[0];
}) {
  const bind = createLocalMcpOAuthReadBinding(oauth);
  const inspect = createPrivateArrDraftInspection({
    approval,
    store: {
      readPrivateArrDraftBinding: store.readFixtureGrantedDraftBinding,
      readApprovedArrDraftKey: store.readFixtureGrantedDraftKey,
    },
    openEnvelope,
    ...(connect === undefined ? {} : { connect }),
  });
  return async (auth: AuthInfo, source: string, signal: AbortSignal) => {
    try {
      const current = bind(auth);
      const permitted = async () =>
        !signal.aborted &&
        (await current?.readRestriction())?.has(source) === true &&
        !signal.aborted;
      if (current === null || !(await permitted())) return null;
      const result = await inspect(current.accountId, source, {
        signal,
        stillSignedIn: permitted,
      });
      if (!(await permitted())) return null;
      if (result.state === "available" || result.state === "unavailable")
        return result;
      // Do not distinguish unknown, non-approved, changed, or hidden drafts.
      return null;
    } catch {
      return null;
    }
  };
}
