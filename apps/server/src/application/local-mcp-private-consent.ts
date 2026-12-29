import { invalidatePrivateCatalogueObservations } from "./private-catalogue-observation-cache.js";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { privateCataloguePageInput } from "./local-mcp-private-catalogue-page.js";

type SourceBinding = Readonly<{
  id: string;
  revision: string;
  writeEpoch?: string;
  activationId?: string;
}>;
type Consent = Readonly<{
  id: string;
  accountId: string;
  clientId: string;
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
type Activation = Consent &
  Readonly<{
    // Closed over the originating Web session. This must not accept another
    // login for the same account and does not receive an OAuth credential.
    stillSignedIn: () => Promise<boolean>;
    sessionDigest?: () => Uint8Array | null;
  }>;
type Grant = Omit<Consent, "sources"> & {
  expiresAt: number;
  stillSignedIn: Activation["stillSignedIn"];
  sessionDigest?: () => Uint8Array | null;
  sources: Map<string, SourceBinding>;
};
const lifetimeMs = 5 * 60_000;
const maxGrants = 32;

/** An in-memory policy for a local OAuth provider, not an issuer or token
 * verifier. Only its trusted caller can activate an explicitly approved,
 * uniquely issued provider grant. */
export function createLocalMcpPrivateConsent({
  readBinding,
  readTargetedBinding,
  readMovieAdditionBinding,
  readSeriesAdditionBinding,
  readEpisodeMonitoringBinding,
  readSeriesMonitoringPolicyBinding,
  readSeasonMonitoringPolicyBinding,
  readMovieMonitoringBinding,
  readReleaseGrabBinding,
  clock = Date.now,
}: {
  readBinding: (
    accountId: string,
    source: string,
  ) => Promise<SourceBinding | null>;
  readTargetedBinding?: (
    accountId: string,
    source: string,
  ) => Promise<SourceBinding | null>;
  readMovieAdditionBinding?: (
    accountId: string,
    source: string,
    digest: Uint8Array,
  ) => Promise<SourceBinding | null>;
  readSeriesAdditionBinding?: (
    accountId: string,
    source: string,
    digest: Uint8Array,
  ) => Promise<SourceBinding | null>;
  readEpisodeMonitoringBinding?: (
    accountId: string,
    source: string,
    digest: Uint8Array,
  ) => Promise<SourceBinding | null>;
  readSeriesMonitoringPolicyBinding?: (
    accountId: string,
    source: string,
    digest: Uint8Array,
  ) => Promise<SourceBinding | null>;
  readSeasonMonitoringPolicyBinding?: (
    accountId: string,
    source: string,
    digest: Uint8Array,
  ) => Promise<SourceBinding | null>;
  readMovieMonitoringBinding?: (
    accountId: string,
    source: string,
    digest: Uint8Array,
  ) => Promise<SourceBinding | null>;
  readReleaseGrabBinding?: (
    accountId: string,
    source: string,
    digest: Uint8Array,
  ) => Promise<SourceBinding | null>;
  clock?: () => number;
}) {
  const grants = new Map<string, Grant>();
  const pending = new Set<string>();
  const inactiveObservationGrants = new WeakSet<Grant>();
  function invalidateInactiveGrant(grant: Grant) {
    if (inactiveObservationGrants.has(grant)) return;
    inactiveObservationGrants.add(grant);
    invalidatePrivateCatalogueObservations();
  }
  let highWater = 0;
  let closed = false;
  function now() {
    const time = clock();
    if (
      !Number.isSafeInteger(time) ||
      time < 0 ||
      !Number.isSafeInteger(time + lifetimeMs)
    )
      throw new RangeError("Invalid local consent clock");
    highWater = Math.max(time, highWater);
    return highWater;
  }
  function sweep(time: number) {
    for (const [id, grant] of grants)
      if (grant.expiresAt <= time) {
        grants.delete(id);
        invalidatePrivateCatalogueObservations();
      }
  }
  const live = (id: string, grant: Grant) =>
    !closed && grants.get(id) === grant && grant.expiresAt > now();

  async function movieBinding(
    accountId: string,
    source: string,
    sessionDigest?: () => Uint8Array | null,
  ) {
    const d = sessionDigest?.();
    if (!d || !readMovieAdditionBinding) return null;
    try {
      return await readMovieAdditionBinding(accountId, source, d);
    } finally {
      d.fill(0);
    }
  }
  async function seriesBinding(
    accountId: string,
    source: string,
    sessionDigest?: () => Uint8Array | null,
  ) {
    const d = sessionDigest?.();
    if (!d || !readSeriesAdditionBinding) return null;
    try {
      return await readSeriesAdditionBinding(accountId, source, d);
    } finally {
      d.fill(0);
    }
  }
  async function monitorBinding(
    accountId: string,
    source: string,
    sessionDigest?: () => Uint8Array | null,
  ) {
    const d = sessionDigest?.();
    if (!d || !readEpisodeMonitoringBinding) return null;
    try {
      return await readEpisodeMonitoringBinding(accountId, source, d);
    } finally {
      d.fill(0);
    }
  }
  async function seriesPolicyBinding(
    accountId: string,
    source: string,
    sessionDigest?: () => Uint8Array | null,
  ) {
    const d = sessionDigest?.();
    if (!d || !readSeriesMonitoringPolicyBinding) return null;
    try {
      return await readSeriesMonitoringPolicyBinding(accountId, source, d);
    } finally {
      d.fill(0);
    }
  }
  async function seasonPolicyBinding(
    accountId: string,
    source: string,
    sessionDigest?: () => Uint8Array | null,
  ) {
    const d = sessionDigest?.();
    if (!d || !readSeasonMonitoringPolicyBinding) return null;
    try {
      return await readSeasonMonitoringPolicyBinding(accountId, source, d);
    } finally {
      d.fill(0);
    }
  }
  async function movieMonitorBinding(
    accountId: string,
    source: string,
    sessionDigest?: () => Uint8Array | null,
  ) {
    const d = sessionDigest?.();
    if (!d || !readMovieMonitoringBinding) return null;
    try {
      return await readMovieMonitoringBinding(accountId, source, d);
    } finally {
      d.fill(0);
    }
  }
  async function releaseGrabBinding(
    accountId: string,
    source: string,
    sessionDigest?: () => Uint8Array | null,
  ) {
    if (!readReleaseGrabBinding) return null;
    const d = sessionDigest?.();
    if (!d) return null;
    try {
      return await readReleaseGrabBinding(accountId, source, d);
    } finally {
      d.fill(0);
    }
  }
  async function activate(input: Activation): Promise<boolean> {
    try {
      const time = now();
      sweep(time);
      if (
        closed ||
        grants.size + pending.size >= maxGrants ||
        pending.has(input.id) ||
        grants.has(input.id) ||
        [input.id, input.clientId, input.accountId].some(
          (id) => !id || id.length > 128,
        ) ||
        (input.releaseGrab === true &&
          (!input.sessionDigest ||
            !readReleaseGrabBinding ||
            input.seriesPolicy === true ||
            input.seasonPolicy === true ||
            input.seriesMonitor === true ||
            input.movieMonitor === true ||
            input.mediaSearch === true ||
            input.mediaAdd === true ||
            input.seriesAdd === true ||
            input.targetedSearch === true ||
            input.supervisionRead === true ||
            input.preferencesRead === true ||
            input.preferencesWrite === true)) ||
        (input.seriesPolicy === true &&
          (!input.sessionDigest ||
            !readSeriesMonitoringPolicyBinding ||
            input.seriesMonitor === true ||
            input.movieMonitor === true ||
            input.mediaSearch === true ||
            input.mediaAdd === true ||
            input.seriesAdd === true ||
            input.targetedSearch === true ||
            input.supervisionRead === true ||
            input.preferencesRead === true ||
            input.preferencesWrite === true)) ||
        (input.seasonPolicy === true &&
          (!input.sessionDigest ||
            !readSeasonMonitoringPolicyBinding ||
            input.seriesPolicy === true ||
            input.seriesMonitor === true ||
            input.movieMonitor === true ||
            input.mediaSearch === true ||
            input.mediaAdd === true ||
            input.seriesAdd === true ||
            input.targetedSearch === true ||
            input.supervisionRead === true ||
            input.preferencesRead === true ||
            input.preferencesWrite === true)) ||
        (input.seriesMonitor === true &&
          (!input.sessionDigest ||
            !readEpisodeMonitoringBinding ||
            input.mediaSearch === true ||
            input.mediaAdd === true ||
            input.seriesAdd === true ||
            input.targetedSearch === true ||
            input.supervisionRead === true ||
            input.preferencesRead === true ||
            input.preferencesWrite === true)) ||
        (input.movieMonitor === true &&
          (!input.sessionDigest ||
            !readMovieMonitoringBinding ||
            input.seriesMonitor === true ||
            input.mediaSearch === true ||
            input.mediaAdd === true ||
            input.seriesAdd === true ||
            input.targetedSearch === true ||
            input.supervisionRead === true ||
            input.preferencesRead === true ||
            input.preferencesWrite === true)) ||
        (input.mediaAdd === true &&
          (!input.mediaSearch ||
            !input.sessionDigest ||
            !readMovieAdditionBinding ||
            input.seriesAdd === true)) ||
        (input.seriesAdd === true &&
          (!input.mediaSearch ||
            !input.sessionDigest ||
            !readSeriesAdditionBinding ||
            input.mediaAdd === true)) ||
        (input.mediaSearch === true &&
          (!input.sessionDigest ||
            input.supervisionRead === true ||
            input.preferencesRead === true ||
            input.preferencesWrite === true ||
            input.targetedSearch === true)) ||
        (input.supervisionRead === true &&
          (!input.sessionDigest ||
            input.preferencesRead === true ||
            input.preferencesWrite === true ||
            input.targetedSearch === true)) ||
        (input.preferencesWrite === true &&
          (input.preferencesRead !== true || !input.sessionDigest)) ||
        (input.targetedSearch === true &&
          (input.preferencesRead !== true ||
            input.preferencesWrite === true ||
            !input.sessionDigest ||
            !readTargetedBinding)) ||
        input.sources.length < 1 ||
        input.sources.length > 2 ||
        new Set(input.sources).size !== input.sources.length ||
        !input.sources.every(
          (source) => privateCataloguePageInput.safeParse({ source }).success,
        )
      )
        return false;
      const { id, accountId, clientId, stillSignedIn } = input;
      const ids = [...input.sources];
      pending.add(id);
      try {
        if (!(await stillSignedIn()) || closed) return false;
        const sources = new Map<string, SourceBinding>();
        for (const source of ids) {
          const binding = await readBinding(accountId, source);
          if (binding?.id !== source || !binding.revision) return false;
          const write =
            input.releaseGrab === true
              ? await releaseGrabBinding(accountId, source, input.sessionDigest)
              : input.movieMonitor === true
                ? await movieMonitorBinding(
                    accountId,
                    source,
                    input.sessionDigest,
                  )
                : input.seasonPolicy === true
                  ? await seasonPolicyBinding(
                      accountId,
                      source,
                      input.sessionDigest,
                    )
                  : input.seriesPolicy === true
                    ? await seriesPolicyBinding(
                        accountId,
                        source,
                        input.sessionDigest,
                      )
                    : input.seriesMonitor === true
                      ? await monitorBinding(
                          accountId,
                          source,
                          input.sessionDigest,
                        )
                      : input.seriesAdd === true
                        ? await seriesBinding(
                            accountId,
                            source,
                            input.sessionDigest,
                          )
                        : input.mediaAdd === true
                          ? await movieBinding(
                              accountId,
                              source,
                              input.sessionDigest,
                            )
                          : input.targetedSearch === true
                            ? await readTargetedBinding?.(accountId, source)
                            : null;
          if (
            (input.targetedSearch === true ||
              input.mediaAdd === true ||
              input.seriesAdd === true ||
              input.seriesMonitor === true ||
              input.seriesPolicy === true ||
              input.seasonPolicy === true ||
              input.movieMonitor === true ||
              input.releaseGrab === true) &&
            (!write ||
              write.id !== source ||
              write.revision !== binding.revision ||
              !write.writeEpoch ||
              ((input.mediaAdd === true ||
                input.seriesAdd === true ||
                input.seriesMonitor === true ||
                input.seriesPolicy === true ||
                input.seasonPolicy === true ||
                input.movieMonitor === true ||
                input.releaseGrab === true) &&
                !write.activationId))
          )
            return false;
          sources.set(
            source,
            Object.freeze({
              id: binding.id,
              revision: binding.revision,
              ...(write?.writeEpoch ? { writeEpoch: write.writeEpoch } : {}),
              ...(write?.activationId
                ? { activationId: write.activationId }
                : {}),
            }),
          );
        }
        const expiresAt = time + lifetimeMs;
        if (!(await stillSignedIn()) || closed || expiresAt <= now())
          return false;
        grants.set(id, {
          id,
          accountId,
          clientId,
          ...(input.preferencesRead === true
            ? { preferencesRead: true as const }
            : {}),
          ...(input.preferencesWrite === true && input.sessionDigest
            ? {
                preferencesWrite: true as const,
                sessionDigest: input.sessionDigest,
              }
            : {}),
          ...(input.supervisionRead === true && input.sessionDigest
            ? {
                supervisionRead: true as const,
                sessionDigest: input.sessionDigest,
              }
            : {}),
          ...(input.mediaSearch === true ? { mediaSearch: true as const } : {}),
          ...(input.mediaAdd === true && input.sessionDigest
            ? { mediaAdd: true as const, sessionDigest: input.sessionDigest }
            : {}),
          ...(input.seriesMonitor === true && input.sessionDigest
            ? {
                seriesMonitor: true as const,
                sessionDigest: input.sessionDigest,
              }
            : {}),
          ...(input.seriesPolicy === true && input.sessionDigest
            ? {
                seriesPolicy: true as const,
                sessionDigest: input.sessionDigest,
              }
            : {}),
          ...(input.seasonPolicy === true && input.sessionDigest
            ? {
                seasonPolicy: true as const,
                sessionDigest: input.sessionDigest,
              }
            : {}),
          ...(input.releaseGrab === true && input.sessionDigest
            ? { releaseGrab: true as const, sessionDigest: input.sessionDigest }
            : {}),
          ...(input.movieMonitor === true && input.sessionDigest
            ? {
                movieMonitor: true as const,
                sessionDigest: input.sessionDigest,
              }
            : {}),
          ...(input.seriesAdd === true && input.sessionDigest
            ? { seriesAdd: true as const, sessionDigest: input.sessionDigest }
            : {}),
          ...(input.targetedSearch === true
            ? { targetedSearch: true as const }
            : {}),
          stillSignedIn,
          expiresAt,
          sources,
        });
        invalidatePrivateCatalogueObservations();
        return true;
      } finally {
        pending.delete(id);
      }
    } catch {
      return false;
    }
  }

  async function read(id: string): Promise<Consent | null> {
    const grant = grants.get(id);
    try {
      if (!grant) return null;
      if (!live(id, grant) || !(await grant.stillSignedIn())) {
        invalidateInactiveGrant(grant);
        return null;
      }
      const observed: string[] = [];
      for (const [source, snapshot] of grant.sources) {
        const binding = await readBinding(grant.accountId, source);
        const write =
          grant.releaseGrab === true
            ? await releaseGrabBinding(
                grant.accountId,
                source,
                grant.sessionDigest,
              )
            : grant.movieMonitor === true
              ? await movieMonitorBinding(
                  grant.accountId,
                  source,
                  grant.sessionDigest,
                )
              : grant.seasonPolicy === true
                ? await seasonPolicyBinding(
                    grant.accountId,
                    source,
                    grant.sessionDigest,
                  )
                : grant.seriesPolicy === true
                  ? await seriesPolicyBinding(
                      grant.accountId,
                      source,
                      grant.sessionDigest,
                    )
                  : grant.seriesMonitor === true
                    ? await monitorBinding(
                        grant.accountId,
                        source,
                        grant.sessionDigest,
                      )
                    : grant.seriesAdd === true
                      ? await seriesBinding(
                          grant.accountId,
                          source,
                          grant.sessionDigest,
                        )
                      : grant.mediaAdd === true
                        ? await movieBinding(
                            grant.accountId,
                            source,
                            grant.sessionDigest,
                          )
                        : grant.targetedSearch === true
                          ? await readTargetedBinding?.(grant.accountId, source)
                          : null;
        if (
          binding?.id === source &&
          binding.revision === snapshot.revision &&
          ((grant.targetedSearch !== true &&
            grant.mediaAdd !== true &&
            grant.seriesAdd !== true &&
            grant.seriesMonitor !== true &&
            grant.seriesPolicy !== true &&
            grant.seasonPolicy !== true &&
            grant.movieMonitor !== true &&
            grant.releaseGrab !== true) ||
            (write?.id === source &&
              write.revision === snapshot.revision &&
              write.writeEpoch === snapshot.writeEpoch &&
              ((grant.mediaAdd !== true &&
                grant.seriesAdd !== true &&
                grant.seriesMonitor !== true &&
                grant.seriesPolicy !== true &&
                grant.seasonPolicy !== true &&
                grant.movieMonitor !== true &&
                grant.releaseGrab !== true) ||
                write.activationId === snapshot.activationId)))
        )
          observed.push(source);
        // Never restore authorization merely by reverting stale configuration.
        else if (grant.sources.delete(source))
          invalidatePrivateCatalogueObservations();
      }
      if (!(await grant.stillSignedIn()) || !live(id, grant)) {
        invalidateInactiveGrant(grant);
        return null;
      }
      const sources = observed.filter((source) => grant.sources.has(source));
      if (!sources.length) return null;
      inactiveObservationGrants.delete(grant);
      return {
        id,
        accountId: grant.accountId,
        clientId: grant.clientId,
        ...(grant.preferencesRead === true
          ? { preferencesRead: true as const }
          : {}),
        ...(grant.preferencesWrite === true
          ? { preferencesWrite: true as const }
          : {}),
        ...(grant.supervisionRead === true
          ? { supervisionRead: true as const }
          : {}),
        ...(grant.mediaSearch === true ? { mediaSearch: true as const } : {}),
        ...(grant.mediaAdd === true ? { mediaAdd: true as const } : {}),
        ...(grant.seriesAdd === true ? { seriesAdd: true as const } : {}),
        ...(grant.seriesMonitor === true
          ? { seriesMonitor: true as const }
          : {}),
        ...(grant.seriesPolicy === true ? { seriesPolicy: true as const } : {}),
        ...(grant.seasonPolicy === true ? { seasonPolicy: true as const } : {}),
        ...(grant.movieMonitor === true ? { movieMonitor: true as const } : {}),
        ...(grant.releaseGrab === true ? { releaseGrab: true as const } : {}),
        ...(grant.targetedSearch === true
          ? { targetedSearch: true as const }
          : {}),
        sources,
      };
    } catch {
      return null;
    }
  }

  return {
    activate,
    read,
    /** Only an explicit movie-addition grant obtains its originating MFA
     * session digest. Callers independently revalidate the token and live
     * source binding before any operation; the digest never leaves the server. */
    movieAdditionDigest(auth: AuthInfo, source: string, signal: AbortSignal) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 3 ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("media:search") ||
        !auth.scopes.includes("media:add") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.mediaAdd !== true ||
        !grant.sessionDigest ||
        !snapshot.activationId ||
        !snapshot.writeEpoch
      )
        return null;
      try {
        return live(id, grant) &&
          deadline > Math.floor(now() / 1000) &&
          !signal.aborted
          ? grant.sessionDigest()
          : null;
      } catch {
        return null;
      }
    },
    seriesAdditionDigest(auth: AuthInfo, source: string, signal: AbortSignal) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 3 ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("media:search") ||
        !auth.scopes.includes("series:add") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.seriesAdd !== true ||
        !grant.sessionDigest ||
        !snapshot.activationId ||
        !snapshot.writeEpoch
      )
        return null;
      try {
        return live(id, grant) &&
          deadline > Math.floor(now() / 1000) &&
          !signal.aborted
          ? grant.sessionDigest()
          : null;
      } catch {
        return null;
      }
    },
    episodeMonitoringDigest(
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 2 ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("series:monitor") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.seriesMonitor !== true ||
        !grant.sessionDigest ||
        !snapshot.activationId ||
        !snapshot.writeEpoch
      )
        return null;
      try {
        return live(id, grant) &&
          deadline > Math.floor(now() / 1000) &&
          !signal.aborted
          ? grant.sessionDigest()
          : null;
      } catch {
        return null;
      }
    },
    seriesMonitoringPolicyDigest(
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 2 ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("series:policy") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.seriesPolicy !== true ||
        !grant.sessionDigest ||
        !snapshot.activationId ||
        !snapshot.writeEpoch
      )
        return null;
      try {
        return live(id, grant) &&
          deadline > Math.floor(now() / 1000) &&
          !signal.aborted
          ? grant.sessionDigest()
          : null;
      } catch {
        return null;
      }
    },
    seasonMonitoringPolicyDigest(
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 2 ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("season:policy") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.seasonPolicy !== true ||
        !grant.sessionDigest ||
        !snapshot.activationId ||
        !snapshot.writeEpoch
      )
        return null;
      try {
        return live(id, grant) &&
          deadline > Math.floor(now() / 1000) &&
          !signal.aborted
          ? grant.sessionDigest()
          : null;
      } catch {
        return null;
      }
    },
    movieMonitoringDigest(auth: AuthInfo, source: string, signal: AbortSignal) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 2 ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("movie:monitor") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.movieMonitor !== true ||
        !grant.sessionDigest ||
        !snapshot.activationId ||
        !snapshot.writeEpoch
      )
        return null;
      try {
        return live(id, grant) &&
          deadline > Math.floor(now() / 1000) &&
          !signal.aborted
          ? grant.sessionDigest()
          : null;
      } catch {
        return null;
      }
    },
    releaseGrabDigest(auth: AuthInfo, source: string, signal: AbortSignal) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 2 ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("release:grab") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.releaseGrab !== true ||
        !grant.sessionDigest ||
        !snapshot.activationId ||
        !snapshot.writeEpoch
      )
        return null;
      try {
        return live(id, grant) &&
          deadline > Math.floor(now() / 1000) &&
          !signal.aborted
          ? grant.sessionDigest()
          : null;
      } catch {
        return null;
      }
    },
    supervisionDigest(auth: AuthInfo, signal: AbortSignal) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        auth.scopes.length !== 2 ||
        !auth.scopes.includes("supervision:read") ||
        !auth.scopes.includes("library:read") ||
        signal.aborted
      )
        return null;
      const grant = grants.get(id);
      if (
        !grant ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.supervisionRead !== true ||
        !grant.sessionDigest ||
        !grant.sources.size
      )
        return null;
      try {
        if (
          !live(id, grant) ||
          deadline <= Math.floor(now() / 1000) ||
          signal.aborted
        )
          return null;
        return grant.sessionDigest();
      } catch {
        return null;
      }
    },
    // This closure is invoked synchronously *inside* the preference DB
    // transaction after the active revision was verified. No raw session or
    // digest crosses the MCP boundary. The fresh verifier is called before
    // acquiring the DB lock; the closure checks expiry, grant, source and
    // process-local revocation again after the lock is acquired.
    /** Read-only snapshot guard for an internal goal definition. The async
     * originating-session check is still mandatory outside the DB read. */
    qualityGoalReadAuthorization(
      auth: AuthInfo,
      source: string,
      signal: AbortSignal,
    ) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"],
        deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        deadline === undefined ||
        !Number.isSafeInteger(deadline) ||
        !auth.scopes.includes("library:read") ||
        !auth.scopes.includes("preferences:read") ||
        auth.scopes.some(
          (s) =>
            !["library:read", "preferences:read", "preferences:write"].includes(
              s,
            ),
        )
      )
        return null;
      const grant = grants.get(id),
        snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.preferencesRead !== true ||
        (auth.scopes.includes("preferences:write") &&
          grant.preferencesWrite !== true)
      )
        return null;
      return (
        currentActor: string,
        currentSource: string,
        revision: string,
      ) => {
        try {
          return (
            !signal.aborted &&
            live(id, grant) &&
            deadline > Math.floor(now() / 1000) &&
            currentActor === actor &&
            currentSource === source &&
            revision === snapshot.revision &&
            grant.sources.get(source) === snapshot
          );
        } catch {
          return false;
        }
      };
    },
    writeAuthorization(auth: AuthInfo, source: string, signal: AbortSignal) {
      const id = auth.extra?.["consentId"],
        actor = auth.extra?.["accountId"];
      const deadline = auth.expiresAt;
      if (
        typeof id !== "string" ||
        typeof actor !== "string" ||
        !Number.isSafeInteger(deadline) ||
        deadline === undefined ||
        !auth.scopes.includes("preferences:read") ||
        !auth.scopes.includes("preferences:write") ||
        !auth.scopes.includes("library:read") ||
        auth.scopes.length !== 3
      )
        return null;
      const grant = grants.get(id);
      const snapshot = grant?.sources.get(source);
      if (
        !grant ||
        !snapshot ||
        grant.accountId !== actor ||
        grant.clientId !== auth.clientId ||
        grant.preferencesWrite !== true ||
        !grant.sessionDigest
      )
        return null;
      return (
        currentActor: string,
        currentSource: string,
        revision: string,
      ) => {
        try {
          if (
            signal.aborted ||
            !live(id, grant) ||
            deadline <= Math.floor(now() / 1000) ||
            currentActor !== actor ||
            currentSource !== source ||
            revision !== snapshot.revision ||
            grant.sources.get(source) !== snapshot
          )
            return null;
          return grant.sessionDigest?.() ?? null;
        } catch {
          return null;
        }
      };
    },
    revokeSource(accountId: string, id: string, source: string) {
      const grant = grants.get(id);
      const removed =
        grant?.accountId === accountId && grant.sources.delete(source);
      if (removed) invalidatePrivateCatalogueObservations();
      return removed;
    },
    close() {
      closed = true;
      grants.clear();
      invalidatePrivateCatalogueObservations();
    },
  };
}
