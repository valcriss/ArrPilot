import { randomBytes } from "node:crypto";
import { demoSourceIdPattern } from "@arrpilot/core";

type OpenRequest = Readonly<{
  providerRequest: string;
  accountId: string;
  client: string;
  renewalAvailable?: boolean;
  preferencesRead?: true;
  preferencesWrite?: true;
  targetedSearch?: true;
  supervisionRead?: true;
  mediaSearch?: true;
  mediaAdd?: true;
  seriesAdd?: true;
  seriesMonitor?: true;
  seriesPolicy?: true;
  seasonPolicy?: true;
  movieMonitor?: true;
  releaseGrab?: true;
  sources: readonly string[];
}>;
type Decision =
  | { kind: "deny" }
  | {
      kind: "approve";
      sources: readonly string[];
      renew?: true | undefined;
      preferencesRead?: true | undefined;
      preferencesWrite?: true | undefined;
      targetedSearch?: true | undefined;
      supervisionRead?: true | undefined;
      mediaSearch?: true | undefined;
      mediaAdd?: true | undefined;
      seriesAdd?: true | undefined;
      seriesMonitor?: true | undefined;
      seriesPolicy?: true | undefined;
      seasonPolicy?: true | undefined;
      movieMonitor?: true | undefined;
      releaseGrab?: true | undefined;
    };
type Entry = OpenRequest & {
  handle: string;
  expiresAt: number;
  phase: "pending" | "checking" | "decided";
  decision?: Decision;
  sessionGuard?: () => Promise<boolean>;
  sessionDigest?: () => Uint8Array | null;
};

type ConsentOptions = {
  readScope: (owner: string) => Promise<ReadonlySet<string> | null>;
  readTargetedScope?: (owner: string) => Promise<ReadonlySet<string> | null>;
  readMediaSearchScope?: (owner: string) => Promise<ReadonlySet<string> | null>;
  readMediaAdditionScope?: (
    owner: string,
  ) => Promise<ReadonlySet<string> | null>;
  readSeriesAdditionScope?: (
    owner: string,
  ) => Promise<ReadonlySet<string> | null>;
  readSeriesMonitoringPolicyScope?: (
    owner: string,
  ) => Promise<ReadonlySet<string> | null>;
  readSeasonMonitoringPolicyScope?: (
    owner: string,
  ) => Promise<ReadonlySet<string> | null>;
  readEpisodeMonitoringScope?: (
    owner: string,
  ) => Promise<ReadonlySet<string> | null>;
  readMovieMonitoringScope?: (
    owner: string,
  ) => Promise<ReadonlySet<string> | null>;
  readReleaseGrabScope?: (owner: string) => Promise<ReadonlySet<string> | null>;
  bindReadSessionDigest?: true;
  fixtureMetadataClientId?: string;
  now?: () => number;
};

function createConsentRequests({
  readScope,
  readTargetedScope,
  readMediaSearchScope,
  readMediaAdditionScope,
  readSeriesAdditionScope,
  readEpisodeMonitoringScope,
  readSeriesMonitoringPolicyScope,
  readSeasonMonitoringPolicyScope,
  readMovieMonitoringScope,
  readReleaseGrabScope,
  bindReadSessionDigest,
  fixtureMetadataClientId,
  now = Date.now,
}: ConsentOptions) {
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
      (input.releaseGrab === true &&
        (!readReleaseGrabScope ||
          input.seriesPolicy === true ||
          input.seasonPolicy === true ||
          input.seriesMonitor === true ||
          input.movieMonitor === true ||
          input.mediaSearch === true ||
          input.mediaAdd === true ||
          input.seriesAdd === true ||
          input.supervisionRead === true ||
          input.targetedSearch === true ||
          input.preferencesRead === true ||
          input.preferencesWrite === true)) ||
      (input.seriesPolicy === true &&
        (!readSeriesMonitoringPolicyScope ||
          input.seriesMonitor === true ||
          input.movieMonitor === true ||
          input.mediaSearch === true ||
          input.mediaAdd === true ||
          input.seriesAdd === true ||
          input.supervisionRead === true ||
          input.targetedSearch === true ||
          input.preferencesRead === true ||
          input.preferencesWrite === true)) ||
      (input.seasonPolicy === true &&
        (!readSeasonMonitoringPolicyScope ||
          input.seriesPolicy === true ||
          input.seriesMonitor === true ||
          input.movieMonitor === true ||
          input.mediaSearch === true ||
          input.mediaAdd === true ||
          input.seriesAdd === true ||
          input.supervisionRead === true ||
          input.targetedSearch === true ||
          input.preferencesRead === true ||
          input.preferencesWrite === true)) ||
      (input.seriesMonitor === true &&
        (!readEpisodeMonitoringScope ||
          input.mediaSearch === true ||
          input.mediaAdd === true ||
          input.seriesAdd === true ||
          input.supervisionRead === true ||
          input.targetedSearch === true ||
          input.preferencesRead === true ||
          input.preferencesWrite === true)) ||
      (input.movieMonitor === true &&
        (!readMovieMonitoringScope ||
          input.seriesMonitor === true ||
          input.mediaSearch === true ||
          input.mediaAdd === true ||
          input.seriesAdd === true ||
          input.supervisionRead === true ||
          input.targetedSearch === true ||
          input.preferencesRead === true ||
          input.preferencesWrite === true)) ||
      (input.mediaAdd === true &&
        (!input.mediaSearch ||
          !readMediaAdditionScope ||
          input.seriesAdd === true)) ||
      (input.seriesAdd === true &&
        (!input.mediaSearch ||
          !readSeriesAdditionScope ||
          input.mediaAdd === true)) ||
      (input.mediaSearch === true &&
        (!readMediaSearchScope ||
          input.supervisionRead === true ||
          input.preferencesRead === true ||
          input.preferencesWrite === true ||
          input.targetedSearch === true)) ||
      (input.supervisionRead === true &&
        (input.preferencesRead === true ||
          input.preferencesWrite === true ||
          input.targetedSearch === true)) ||
      (input.preferencesWrite === true && input.preferencesRead !== true) ||
      (input.targetedSearch === true &&
        (input.preferencesRead !== true ||
          input.preferencesWrite === true ||
          !readTargetedScope)) ||
      (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,59}$/u.test(input.client) &&
        !(
          bindReadSessionDigest === true &&
          fixtureMetadataClientId === input.client &&
          /^https:\/\/[a-z0-9.-]+\.(?:test|invalid):[1-9][0-9]{0,4}\/[A-Za-z0-9._~/-]{1,400}$/u.test(
            input.client,
          )
        )) ||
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
    const allowed = await (entry.releaseGrab === true
      ? readReleaseGrabScope?.(accountId)
      : entry.movieMonitor === true
        ? readMovieMonitoringScope?.(accountId)
        : entry.seasonPolicy === true
          ? readSeasonMonitoringPolicyScope?.(accountId)
          : entry.seriesPolicy === true
            ? readSeriesMonitoringPolicyScope?.(accountId)
            : entry.seriesMonitor === true
              ? readEpisodeMonitoringScope?.(accountId)
              : entry.seriesAdd === true
                ? readSeriesAdditionScope?.(accountId)
                : entry.mediaAdd === true
                  ? readMediaAdditionScope?.(accountId)
                  : entry.mediaSearch === true
                    ? readMediaSearchScope?.(accountId)
                    : entry.targetedSearch === true
                      ? readTargetedScope?.(accountId)
                      : readScope(accountId));
    if (
      !allowed ||
      current(handle, accountId) !== entry ||
      entry.phase !== "pending"
    )
      return null;
    return {
      client: entry.client,
      scope:
        entry.releaseGrab === true
          ? ("library:read release:grab" as const)
          : entry.movieMonitor === true
            ? ("library:read movie:monitor" as const)
            : entry.seasonPolicy === true
              ? ("library:read season:policy" as const)
              : entry.seriesPolicy === true
                ? ("library:read series:policy" as const)
                : entry.seriesMonitor === true
                  ? ("library:read series:monitor" as const)
                  : entry.seriesAdd === true
                    ? ("library:read media:search series:add" as const)
                    : entry.mediaAdd === true
                      ? ("library:read media:add media:search" as const)
                      : entry.mediaSearch === true
                        ? ("library:read media:search" as const)
                        : entry.supervisionRead === true
                          ? ("library:read supervision:read" as const)
                          : entry.targetedSearch === true
                            ? ("downloads:write library:read preferences:read releases:search" as const)
                            : entry.preferencesWrite === true
                              ? ("library:read preferences:read preferences:write" as const)
                              : entry.preferencesRead === true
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
    sessionDigest?: () => Uint8Array | null,
  ) {
    const entry = current(handle, accountId);
    if (entry?.phase !== "pending") return false;
    const renew = request.kind === "approve" && request.renew === true;
    if (renew && entry.renewalAvailable !== true) return false;
    if (
      request.kind === "approve" &&
      ((bindReadSessionDigest === true && (!sessionGuard || !sessionDigest)) ||
        (request.preferencesRead === true) !==
          (entry.preferencesRead === true) ||
        (request.preferencesWrite === true) !==
          (entry.preferencesWrite === true) ||
        (request.targetedSearch === true) !== (entry.targetedSearch === true) ||
        (request.supervisionRead === true) !==
          (entry.supervisionRead === true) ||
        (request.mediaSearch === true) !== (entry.mediaSearch === true) ||
        (request.mediaAdd === true) !== (entry.mediaAdd === true) ||
        (request.seriesAdd === true) !== (entry.seriesAdd === true) ||
        (request.seriesMonitor === true) !== (entry.seriesMonitor === true) ||
        (request.seriesPolicy === true) !== (entry.seriesPolicy === true) ||
        (request.seasonPolicy === true) !== (entry.seasonPolicy === true) ||
        (request.movieMonitor === true) !== (entry.movieMonitor === true) ||
        (request.releaseGrab === true) !== (entry.releaseGrab === true) ||
        (entry.releaseGrab === true && (!sessionGuard || !sessionDigest)) ||
        ((entry.preferencesWrite === true ||
          entry.targetedSearch === true ||
          entry.supervisionRead === true ||
          entry.mediaSearch === true ||
          entry.seriesMonitor === true ||
          entry.seriesPolicy === true ||
          entry.seasonPolicy === true ||
          entry.movieMonitor === true ||
          entry.releaseGrab === true) &&
          !sessionDigest))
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
      const allowed = await (entry.releaseGrab === true
        ? readReleaseGrabScope?.(accountId)
        : entry.movieMonitor === true
          ? readMovieMonitoringScope?.(accountId)
          : entry.seasonPolicy === true
            ? readSeasonMonitoringPolicyScope?.(accountId)
            : entry.seriesPolicy === true
              ? readSeriesMonitoringPolicyScope?.(accountId)
              : entry.seriesMonitor === true
                ? readEpisodeMonitoringScope?.(accountId)
                : entry.seriesAdd === true
                  ? readSeriesAdditionScope?.(accountId)
                  : entry.mediaAdd === true
                    ? readMediaAdditionScope?.(accountId)
                    : entry.mediaSearch === true
                      ? readMediaSearchScope?.(accountId)
                      : entry.targetedSearch === true
                        ? readTargetedScope?.(accountId)
                        : readScope(accountId));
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
              ...(entry.preferencesWrite === true
                ? { preferencesWrite: true as const }
                : {}),
              ...(entry.mediaSearch === true
                ? { mediaSearch: true as const }
                : {}),
              ...(entry.mediaAdd === true ? { mediaAdd: true as const } : {}),
              ...(entry.seriesAdd === true ? { seriesAdd: true as const } : {}),
              ...(entry.seriesMonitor === true
                ? { seriesMonitor: true as const }
                : {}),
              ...(entry.seriesPolicy === true
                ? { seriesPolicy: true as const }
                : {}),
              ...(entry.seasonPolicy === true
                ? { seasonPolicy: true as const }
                : {}),
              ...(entry.releaseGrab === true
                ? { releaseGrab: true as const }
                : {}),
              ...(entry.movieMonitor === true
                ? { movieMonitor: true as const }
                : {}),
              ...(entry.supervisionRead === true
                ? { supervisionRead: true as const }
                : {}),
              ...(entry.targetedSearch === true
                ? { targetedSearch: true as const }
                : {}),
              ...(entry.preferencesRead === true
                ? { preferencesRead: true as const }
                : {}),
            });
      if (selected !== null && sessionGuard) entry.sessionGuard = sessionGuard;
      if (
        selected !== null &&
        (bindReadSessionDigest === true ||
          entry.preferencesWrite === true ||
          entry.targetedSearch === true ||
          entry.supervisionRead === true ||
          entry.mediaSearch === true ||
          entry.seriesMonitor === true ||
          entry.seriesPolicy === true ||
          entry.seasonPolicy === true ||
          entry.movieMonitor === true ||
          entry.releaseGrab === true) &&
        sessionDigest
      )
        entry.sessionDigest = sessionDigest;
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
    const sessionDigest = entry.sessionDigest;
    delete entry.decision;
    delete entry.sessionGuard;
    delete entry.sessionDigest;
    if (!value) return null;
    // Keep an exhausted request reserved until the short expiry.
    if (value.kind === "deny") return { decision: value };
    try {
      const currentScope = await (entry.releaseGrab === true
        ? readReleaseGrabScope?.(entry.accountId)
        : entry.movieMonitor === true
          ? readMovieMonitoringScope?.(entry.accountId)
          : entry.seasonPolicy === true
            ? readSeasonMonitoringPolicyScope?.(entry.accountId)
            : entry.seriesPolicy === true
              ? readSeriesMonitoringPolicyScope?.(entry.accountId)
              : entry.seriesMonitor === true
                ? readEpisodeMonitoringScope?.(entry.accountId)
                : entry.seriesAdd === true
                  ? readSeriesAdditionScope?.(entry.accountId)
                  : entry.mediaAdd === true
                    ? readMediaAdditionScope?.(entry.accountId)
                    : entry.mediaSearch === true
                      ? readMediaSearchScope?.(entry.accountId)
                      : readScope(entry.accountId));
      if (
        currentScope &&
        value.sources.every((id) => currentScope.has(id)) &&
        (!sessionGuard || (await sessionGuard())) &&
        now() < entry.expiresAt
      )
        return { decision: value, sessionGuard, sessionDigest };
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
      input.preferencesRead === true ||
      input.preferencesWrite === true ||
      input.targetedSearch === true ||
      input.supervisionRead === true ||
      input.mediaSearch === true ||
      input.mediaAdd === true ||
      input.seriesAdd === true ||
      input.seriesMonitor === true ||
      input.seriesPolicy === true ||
      input.seasonPolicy === true ||
      input.movieMonitor === true ||
      input.releaseGrab === true
        ? null
        : open(input),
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
  options: ConsentOptions & {
    enablePreferences?: boolean;
    enablePreferenceWrite?: boolean;
    enableTargetedSearch?: boolean;
    enableSupervision?: boolean;
    enableMediaSearch?: boolean;
    enableMediaAdd?: boolean;
    enableSeriesAdd?: boolean;
    enableSeriesMonitor?: boolean;
    enableSeriesPolicy?: boolean;
    enableSeasonPolicy?: boolean;
    enableMovieMonitor?: boolean;
    enableReleaseGrab?: boolean;
  },
) {
  const { open, preview, decide, take } = createConsentRequests(options);
  return {
    open: (input: Omit<OpenRequest, "renewalAvailable">) =>
      input.sources.length < 1 ||
      input.sources.length > 2 ||
      (options.bindReadSessionDigest === true &&
        [
          input.preferencesRead,
          input.preferencesWrite,
          input.targetedSearch,
          input.supervisionRead,
          input.mediaSearch,
          input.mediaAdd,
          input.seriesAdd,
          input.seriesMonitor,
          input.seriesPolicy,
          input.seasonPolicy,
          input.movieMonitor,
          input.releaseGrab,
        ].some((flag) => flag === true)) ||
      (input.preferencesRead === true && !options.enablePreferences) ||
      (input.preferencesWrite === true && !options.enablePreferenceWrite) ||
      (input.targetedSearch === true && !options.enableTargetedSearch) ||
      (input.supervisionRead === true && !options.enableSupervision) ||
      (input.mediaSearch === true && !options.enableMediaSearch) ||
      (input.mediaAdd === true && !options.enableMediaAdd) ||
      (input.seriesAdd === true && !options.enableSeriesAdd) ||
      (input.seriesMonitor === true && !options.enableSeriesMonitor) ||
      (input.seriesPolicy === true && !options.enableSeriesPolicy) ||
      (input.seasonPolicy === true && !options.enableSeasonPolicy) ||
      (input.movieMonitor === true && !options.enableMovieMonitor) ||
      (input.releaseGrab === true && !options.enableReleaseGrab)
        ? null
        : open({ ...input, renewalAvailable: false }),
    preview,
    decideBound: (
      accountId: string,
      handle: string,
      decision: Decision,
      stillOwner: () => Promise<boolean>,
      stillSignedIn: () => Promise<boolean>,
      sessionDigest?: () => Uint8Array | null,
    ) =>
      decide(
        accountId,
        handle,
        decision,
        stillOwner,
        stillSignedIn,
        sessionDigest,
      ),
    async take(providerRequest: string) {
      const result = await take(providerRequest);
      if (result === null) return null;
      if (
        result.decision.kind === "deny" ||
        !result.sessionGuard ||
        (options.bindReadSessionDigest === true && !result.sessionDigest)
      )
        return { kind: "deny" as const };
      return {
        kind: "approve" as const,
        sources: result.decision.sources,
        ...(options.bindReadSessionDigest === true && result.sessionDigest
          ? { sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.preferencesRead === true
          ? { preferencesRead: true as const }
          : {}),
        ...(result.decision.preferencesWrite === true && result.sessionDigest
          ? {
              preferencesWrite: true as const,
              sessionDigest: result.sessionDigest,
            }
          : {}),
        ...(result.decision.mediaSearch === true && result.sessionDigest
          ? { mediaSearch: true as const, sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.mediaAdd === true && result.sessionDigest
          ? { mediaAdd: true as const, sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.seriesMonitor === true && result.sessionDigest
          ? {
              seriesMonitor: true as const,
              sessionDigest: result.sessionDigest,
            }
          : {}),
        ...(result.decision.seriesPolicy === true && result.sessionDigest
          ? { seriesPolicy: true as const, sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.seasonPolicy === true && result.sessionDigest
          ? { seasonPolicy: true as const, sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.releaseGrab === true && result.sessionDigest
          ? { releaseGrab: true as const, sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.movieMonitor === true && result.sessionDigest
          ? { movieMonitor: true as const, sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.seriesAdd === true && result.sessionDigest
          ? { seriesAdd: true as const, sessionDigest: result.sessionDigest }
          : {}),
        ...(result.decision.supervisionRead === true && result.sessionDigest
          ? {
              supervisionRead: true as const,
              sessionDigest: result.sessionDigest,
            }
          : {}),
        ...(result.decision.targetedSearch === true && result.sessionDigest
          ? {
              targetedSearch: true as const,
              sessionDigest: result.sessionDigest,
            }
          : {}),
        stillSignedIn: result.sessionGuard,
      };
    },
  };
}
