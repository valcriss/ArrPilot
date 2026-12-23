import { randomBytes } from "node:crypto";
import { demoSourceIdPattern } from "@arrpilot/core";

type OpenRequest = Readonly<{
  providerRequest: string;
  accountId: string;
  client: string;
  renewalAvailable?: boolean;
  preferencesRead?: true;
  sources: readonly string[];
}>;
type Decision =
  | { kind: "deny" }
  | {
      kind: "approve";
      sources: readonly string[];
      renew?: true | undefined;
      preferencesRead?: true | undefined;
    };
type Entry = OpenRequest & {
  handle: string;
  expiresAt: number;
  phase: "pending" | "checking" | "decided";
  decision?: Decision;
  sessionGuard?: () => Promise<boolean>;
};

type ConsentOptions = {
  readScope: (owner: string) => Promise<ReadonlySet<string> | null>;
  now?: () => number;
};

function createConsentRequests({ readScope, now = Date.now }: ConsentOptions) {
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
      scope:
        entry.preferencesRead === true
          ? ("library:read preferences:read" as const)
          : ("library:read" as const),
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
    sessionGuard?: () => Promise<boolean>,
  ) {
    const entry = current(handle, accountId);
    if (entry?.phase !== "pending") return false;
    const renew = request.kind === "approve" && request.renew === true;
    if (renew && entry.renewalAvailable !== true) return false;
    if (
      request.kind === "approve" &&
      (request.preferencesRead === true) !== (entry.preferencesRead === true)
    )
      return false;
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
              ...(entry.preferencesRead === true
                ? { preferencesRead: true as const }
                : {}),
            });
      if (selected !== null && sessionGuard) entry.sessionGuard = sessionGuard;
      entry.phase = "decided";
      return true;
    } catch {
      return false;
    } finally {
      if (entry.phase === "checking") entry.phase = "pending";
    }
  }

  async function take(providerRequest: string) {
    const entry = providers.get(providerRequest);
    if (entry?.phase !== "decided" || !(now() < entry.expiresAt)) return null;
    const value = entry.decision;
    const sessionGuard = entry.sessionGuard;
    delete entry.decision;
    delete entry.sessionGuard;
    if (!value) return null;
    // Keep an exhausted request reserved until the short expiry.
    if (value.kind === "deny") return { decision: value };
    try {
      const currentScope = await readScope(entry.accountId);
      if (
        currentScope &&
        value.sources.every((id) => currentScope.has(id)) &&
        (!sessionGuard || (await sessionGuard())) &&
        now() < entry.expiresAt
      )
        return { decision: value, sessionGuard };
    } catch {
      // A local identity or source lookup failed. Do not issue access.
    }
    return { decision: { kind: "deny" as const } };
  }

  return { open, preview, decide, take };
}

/** The pre-existing fixture never delegates a browser session. */
export function createLocalFixtureConsentRequests(options: ConsentOptions) {
  const { open, preview, decide, take } = createConsentRequests(options);
  return {
    open: (input: OpenRequest) =>
      input.preferencesRead === true ? null : open(input),
    preview,
    decide,
    async take(providerRequest: string): Promise<Decision | null> {
      return (await take(providerRequest))?.decision ?? null;
    },
  };
}

/** Only an authenticated Web request can attach the exact session guard.
 * The provider consumes only the decision for its exact interaction once. */
export function createLocalPrivateWebConsentRequests(
  options: ConsentOptions & { enablePreferences?: boolean },
) {
  const { open, preview, decide, take } = createConsentRequests(options);
  return {
    open: (input: Omit<OpenRequest, "renewalAvailable">) =>
      input.sources.length < 1 ||
      input.sources.length > 2 ||
      (input.preferencesRead === true && !options.enablePreferences)
        ? null
        : open({ ...input, renewalAvailable: false }),
    preview,
    decideBound: (
      accountId: string,
      handle: string,
      decision: Decision,
      stillOwner: () => Promise<boolean>,
      stillSignedIn: () => Promise<boolean>,
    ) => decide(accountId, handle, decision, stillOwner, stillSignedIn),
    async take(providerRequest: string) {
      const result = await take(providerRequest);
      if (result === null) return null;
      if (result.decision.kind === "deny" || !result.sessionGuard)
        return { kind: "deny" as const };
      return {
        kind: "approve" as const,
        sources: result.decision.sources,
        ...(result.decision.preferencesRead === true
          ? { preferencesRead: true as const }
          : {}),
        stillSignedIn: result.sessionGuard,
      };
    },
  };
}
