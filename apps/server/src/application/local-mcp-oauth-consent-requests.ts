import { randomBytes } from "node:crypto";
import { demoSourceIdPattern } from "@arrpilot/core";

type OpenRequest = Readonly<{
  providerRequest: string;
  accountId: string;
  client: string;
  renewalAvailable?: boolean;
  sources: readonly string[];
}>;
type Decision =
  | { kind: "deny" }
  | { kind: "approve"; sources: readonly string[]; renew?: true | undefined };
type Entry = OpenRequest & {
  handle: string;
  expiresAt: number;
  phase: "pending" | "checking" | "decided";
  decision?: Decision;
};

/** Local test coordinator, not an OAuth issuer or a browser route. Only a
 * verified test provider interaction opens a request; only that interaction
 * can consume its decision. No credential or callback URL is stored. */
export function createLocalFixtureConsentRequests({
  readScope,
  now = Date.now,
}: {
  readScope: (owner: string) => Promise<ReadonlySet<string> | null>;
  now?: () => number;
}) {
  const handles = new Map<string, Entry>();
  const providers = new Map<string, Entry>();

  function purge(at: number) {
    for (const [handle, entry] of handles) {
      if (entry.expiresAt <= at) {
        handles.delete(handle);
        providers.delete(entry.providerRequest);
      }
    }
  }

  function open(input: OpenRequest): string | null {
    const at = now();
    if (
      !Number.isSafeInteger(at) ||
      at < 0 ||
      !Number.isSafeInteger(at + 120_000)
    )
      return null;
    purge(at);
    if (
      handles.size >= 32 ||
      providers.has(input.providerRequest) ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(input.providerRequest) ||
      !input.accountId ||
      !/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(input.client) ||
      !input.sources.length ||
      input.sources.length > 32 ||
      new Set(input.sources).size !== input.sources.length ||
      !input.sources.every((id) => demoSourceIdPattern.test(id))
    )
      return null;
    const handle = randomBytes(16).toString("hex");
    const entry: Entry = {
      ...input,
      sources: Object.freeze([...input.sources]),
      handle,
      expiresAt: at + 120_000,
      phase: "pending",
    };
    handles.set(handle, entry);
    providers.set(input.providerRequest, entry);
    return handle;
  }

  function current(handle: string, accountId: string) {
    const entry = handles.get(handle);
    if (!entry || entry.accountId !== accountId || !(now() < entry.expiresAt))
      return null;
    return entry;
  }

  async function preview(accountId: string, handle: string) {
    const entry = current(handle, accountId);
    if (entry?.phase !== "pending") return null;
    const allowed = await readScope(accountId);
    if (
      !allowed ||
      current(handle, accountId) !== entry ||
      entry.phase !== "pending"
    )
      return null;
    return {
      client: entry.client,
      scope: "library:read" as const,
      ...(entry.renewalAvailable === true
        ? { renewalAvailable: true as const }
        : {}),
      sources: entry.sources.filter((id) => allowed.has(id)),
    };
  }

  async function decide(
    accountId: string,
    handle: string,
    request: Decision,
    stillOwner: () => Promise<boolean> = async () => true,
  ) {
    const entry = current(handle, accountId);
    if (entry?.phase !== "pending") return false;
    const renew = request.kind === "approve" && request.renew === true;
    if (renew && entry.renewalAvailable !== true) return false;
    const selected = request.kind === "approve" ? [...request.sources] : null;
    if (
      selected !== null &&
      (!selected.length ||
        selected.length > 32 ||
        new Set(selected).size !== selected.length ||
        !selected.every((id) => entry.sources.includes(id)))
    )
      return false;
    entry.phase = "checking";
    try {
      const allowed = await readScope(accountId);
      if (
        !allowed ||
        !(await stillOwner()) ||
        current(handle, accountId) !== entry ||
        (selected !== null && !selected.every((id) => allowed.has(id)))
      )
        return false;
      entry.decision =
        selected === null
          ? Object.freeze({ kind: "deny" })
          : Object.freeze({
              kind: "approve",
              sources: Object.freeze(selected),
              ...(renew ? { renew: true as const } : {}),
            });
      entry.phase = "decided";
      return true;
    } catch {
      return false;
    } finally {
      if (entry.phase === "checking") entry.phase = "pending";
    }
  }

  async function take(providerRequest: string): Promise<Decision | null> {
    const entry = providers.get(providerRequest);
    if (entry?.phase !== "decided" || !(now() < entry.expiresAt)) return null;
    const value = entry.decision ?? null;
    delete entry.decision;
    // Keep an exhausted request reserved until the short expiry.
    if (value?.kind !== "approve") return value;
    try {
      const currentScope = await readScope(entry.accountId);
      return currentScope &&
        now() < entry.expiresAt &&
        value.sources.every((id) => currentScope.has(id))
        ? value
        : { kind: "deny" };
    } catch {
      return { kind: "deny" };
    }
  }

  return { open, preview, decide, take };
}
