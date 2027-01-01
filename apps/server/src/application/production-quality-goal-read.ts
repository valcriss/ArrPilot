import { customMcpReadFromBoundAuth } from "./custom-mcp-role-proof.js";
import type { CustomSourceReadAuthorization } from "@arrpilot/database";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { LocalFixtureReadConsent } from "./local-mcp-oauth-account-library.js";
import { productionPreferenceScope } from "./production-preference-oauth-projection.js";
import {
  createPrivateLibraryQualityGoals,
  qualityGoalListInput,
  qualityGoalReadInput,
  qualityGoalMcpNoticeListInput,
} from "./private-library-quality-goals.js";
import {
  qualityGoalGroupReference,
  qualityGoalGroupSources,
} from "./private-quality-goal-group.js";
import {
  createPrivateNotificationOverview,
  notificationOverviewInput,
} from "./private-notification-overview.js";

type Permission = {
  customRead?: CustomSourceReadAuthorization;
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
  readRestriction: () => Promise<ReadonlySet<string> | null>;
};
type Guard = {
  customRead?: CustomSourceReadAuthorization;
  authorizeRead: (actor: string, source: string, revision: string) => boolean;
};
type Options = Readonly<{
  revalidate: (auth: AuthInfo) => Promise<AuthInfo | null>;
  readConsent: (
    id: string,
    client: string,
  ) => Promise<LocalFixtureReadConsent | null>;
  readRevision: (
    actor: string,
    source: string,
    customRead?: CustomSourceReadAuthorization,
  ) => Promise<string | null>;
  clock?: () => number;
}>;
const sourceId = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;

/** A short-lived, per-request read capability, not a local fixture grant.
 * Renewals, revocation and changed bindings never silently enlarge it.
 * The DB read guard is synchronous under the lease; asynchronous fresh
 * token/consent/revision checks surround every disclosure and native read. */
export function createProductionQualityGoalReadAuthorization({
  revalidate,
  readConsent,
  readRevision,
  clock = Date.now,
}: Options) {
  return async <T>(
    auth: AuthInfo,
    sources: readonly string[],
    signal: AbortSignal,
    read: (
      actor: string,
      permission: Permission,
      guard: Guard,
    ) => Promise<T | null>,
  ): Promise<T | null> => {
    const customRead = customMcpReadFromBoundAuth(auth);
    if (
      auth.extra?.["customRole"] &&
      (!customRead ||
        !customRead.permissions.includes("quality:read") ||
        !customRead.permissions.includes("preferences:read"))
    )
      return null;
    const actor = auth.extra?.["accountId"],
      id = auth.extra?.["consentId"],
      deadline = auth.expiresAt;
    if (
      typeof actor !== "string" ||
      !actor ||
      typeof id !== "string" ||
      !id ||
      !auth.clientId ||
      !auth.resource ||
      deadline === undefined ||
      !Number.isSafeInteger(deadline) ||
      auth.scopes.length !== productionPreferenceScope.length ||
      !productionPreferenceScope.every((s) => auth.scopes.includes(s)) ||
      sources.length < 1 ||
      sources.length > 2 ||
      new Set(sources).size !== sources.length ||
      sources.some((s) => !sourceId.test(s))
    )
      return null;
    const accountId = actor,
      consentId = id,
      expiry = deadline;
    const selected = Object.freeze([...sources]);
    let revoked = false;
    let highWater = 0;
    function live() {
      try {
        const at = clock();
        if (!Number.isSafeInteger(at) || at < 0) {
          revoked = true;
          return false;
        }
        highWater = Math.max(highWater, at);
        if (signal.aborted || expiry <= Math.floor(highWater / 1000))
          revoked = true;
        return !revoked;
      } catch {
        revoked = true;
        return false;
      }
    }
    const matchesCustom = (fresh: AuthInfo) => {
      if (!customRead) return !fresh.extra?.["customRole"];
      const r = fresh.extra?.["customRole"] as
        Record<string, unknown> | undefined;
      return (
        !!r &&
        r.roleKey === customRead.roleKey &&
        r.roleRevision === customRead.roleRevision &&
        r.assignmentRevision === customRead.assignmentRevision &&
        r.grantDigest === customRead.grantDigest
      );
    };
    const matchesToken = (fresh: AuthInfo | null) =>
      !!fresh &&
      fresh.token === auth.token &&
      fresh.clientId === auth.clientId &&
      fresh.resource?.href === auth.resource?.href &&
      fresh.expiresAt === deadline &&
      fresh.extra?.["accountId"] === actor &&
      fresh.extra?.["consentId"] === id &&
      matchesCustom(fresh) &&
      fresh.scopes.length === productionPreferenceScope.length &&
      productionPreferenceScope.every((s) => fresh.scopes.includes(s));
    const matchesConsent = (
      g: LocalFixtureReadConsent | null,
    ): g is LocalFixtureReadConsent =>
      !!g &&
      g.id === id &&
      g.clientId === auth.clientId &&
      g.accountId === actor &&
      g.preferencesRead === true &&
      g.preferencesWrite !== true &&
      g.sources.every((s) => sourceId.test(s)) &&
      g.sources.length >= 1 &&
      g.sources.length <= 2 &&
      new Set(g.sources).size === g.sources.length &&
      selected.every((s) => g.sources.includes(s));
    async function snapshot() {
      if (!live() || !matchesToken(await revalidate(auth))) return null;
      const grant = await readConsent(consentId, auth.clientId);
      if (!matchesConsent(grant)) return null;
      const revisions = new Map<string, string>();
      for (const source of selected) {
        const revision = await readRevision(
          accountId,
          source,
          ...(customRead ? ([customRead] as const) : []),
        );
        if (!revision || !live()) return null;
        revisions.set(source, revision);
      }
      const fresh = await readConsent(consentId, auth.clientId);
      if (
        !matchesConsent(fresh) ||
        JSON.stringify(grant.sources) !== JSON.stringify(fresh.sources) ||
        !matchesToken(await revalidate(auth)) ||
        !live()
      )
        return null;
      return { revisions, grantSources: [...grant.sources] };
    }
    try {
      const initial = await snapshot();
      if (!initial) return null;
      const stillSignedIn = async () => {
        try {
          const fresh = await snapshot();
          if (
            fresh &&
            JSON.stringify(fresh.grantSources) ===
              JSON.stringify(initial.grantSources) &&
            selected.every(
              (s) => fresh.revisions.get(s) === initial.revisions.get(s),
            ) &&
            live()
          )
            return true;
        } catch {
          /* fail closed */
        }
        revoked = true;
        return false;
      };
      const guard: Guard = {
        ...(customRead ? { customRead } : {}),
        authorizeRead: (currentActor, source, revision) =>
          live() &&
          currentActor === actor &&
          initial.revisions.has(source) &&
          typeof revision === "string" &&
          initial.revisions.get(source) === revision,
      };
      const result = await read(
        actor,
        {
          signal,
          ...(customRead ? { customRead } : {}),
          stillSignedIn,
          readRestriction: async () =>
            (await stillSignedIn()) ? new Set(selected) : null,
        },
        guard,
      );
      return (await stillSignedIn()) ? result : null;
    } catch {
      return null;
    } finally {
      revoked = true;
    }
  };
}

/** Only read callbacks exist on the production adapter. No creation,
 * refresh/evaluation, schedule, notice preference writes or mark-as-read. */
export function createProductionQualityGoalReads(
  options: Parameters<typeof createPrivateLibraryQualityGoals>[0],
  auth: Options,
) {
  const authorize = createProductionQualityGoalReadAuthorization(auth),
    goals = createPrivateLibraryQualityGoals(options),
    overview = createPrivateNotificationOverview(options.store);
  return {
    previewGroup(token: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalGroupReference.safeParse(input);
      return q.success
        ? authorize(
            token,
            qualityGoalGroupSources(q.data),
            signal,
            (actor, p, g) =>
              goals.previewGroup(actor, q.data, p, g.authorizeRead),
          )
        : Promise.resolve(null);
    },
    list(token: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalListInput.safeParse(input);
      return q.success
        ? authorize(token, q.data.sources, signal, (actor, p, g) =>
            goals.list(actor, q.data, p, g),
          )
        : Promise.resolve(null);
    },
    read(token: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalReadInput.safeParse(input);
      return q.success
        ? authorize(token, q.data.sources, signal, (actor, p, g) =>
            goals.read(actor, q.data, p, g),
          )
        : Promise.resolve(null);
    },
    schedule(token: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalReadInput.safeParse(input);
      return q.success
        ? authorize(token, q.data.sources, signal, (actor, p, g) =>
            goals.schedule(actor, q.data, p, g),
          )
        : Promise.resolve(null);
    },
    noticePreference(token: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalReadInput.safeParse(input);
      return q.success
        ? authorize(token, q.data.sources, signal, (actor, p, g) =>
            goals.noticePreference(actor, q.data, p, g),
          )
        : Promise.resolve(null);
    },
    notices(token: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = qualityGoalMcpNoticeListInput.safeParse(input);
      return q.success
        ? authorize(token, q.data.sources, signal, (actor, p, g) =>
            goals.notices(actor, q.data, p, g),
          )
        : Promise.resolve(null);
    },
    notificationOverview(token: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = notificationOverviewInput.safeParse(input);
      return q.success
        ? authorize(token, q.data.sources, signal, (actor, p, g) =>
            overview(actor, q.data, p, g),
          )
        : Promise.resolve(null);
    },
  };
}
