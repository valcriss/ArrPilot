import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import type {
  CalendarSubscriptionAuthorization,
  CalendarSubscriptionMetadata,
  acquireStartupDatabase,
} from "@arrpilot/database";
import type { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import {
  privateAgendaSubscriptionSelection,
  idPattern,
} from "./private-agenda-subscription-store.js";
import { serializePrivateMixedAgendaIcs } from "./private-mixed-agenda-ics.js";

export type ActiveCalendarSubscriptionStore = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runCalendarSubscription"
>;
type Inspection = Pick<
  ReturnType<typeof createPrivateArrDraftInspection>,
  "checkMixedAgendaSubscriptionAccess" | "collectMixedAgendaSubscription"
>;
type Auth = CalendarSubscriptionAuthorization;
type Meta = CalendarSubscriptionMetadata;

export const activeCalendarSubscriptionFilters = z.strictObject({
  fileState: z.enum(["reported", "none", "unknown"]).optional(),
  eventKind: z
    .enum([
      "episode",
      "movie-release",
      "theatricalOn",
      "digitalOn",
      "physicalOn",
    ])
    .optional(),
  monitoring: z.enum(["monitored", "unmonitored", "unknown"]).optional(),
});
export const activeCalendarSubscriptionSelection =
  privateAgendaSubscriptionSelection
    .safeExtend({ filters: activeCalendarSubscriptionFilters.default({}) })
    .refine(
      (q) =>
        q.filters.monitoring === undefined ||
        q.filters.monitoring === "monitored" ||
        q.includeUnmonitored,
    );
const secretPattern = /^[A-Za-z0-9_-]{43}$/u;
const digest = (token: string) =>
  createHash("sha256").update(token, "ascii").digest("hex");
const pair = (sub: Meta) => ({
  sonarr: sub.sonarr.source,
  radarr: sub.radarr.source,
});
function publicMetadata(sub: Meta) {
  return {
    id: sub.id,
    ...pair(sub),
    horizon: sub.horizon,
    includeUnmonitored: sub.includeUnmonitored,
    filters: sub.filters,
    expiresAtMs: sub.expiresAtMs,
  };
}
function equalSubscription(a: Meta, b: Meta) {
  return (
    a.id === b.id &&
    a.sonarr.source === b.sonarr.source &&
    a.radarr.source === b.radarr.source &&
    a.sonarr.revision === b.sonarr.revision &&
    a.radarr.revision === b.radarr.revision &&
    a.horizon === b.horizon &&
    a.includeUnmonitored === b.includeUnmonitored &&
    a.filters.fileState === b.filters.fileState &&
    a.filters.eventKind === b.filters.eventKind &&
    a.filters.monitoring === b.filters.monitoring &&
    a.expiresAtMs === b.expiresAtMs
  );
}

/** Active-source service only: hashed bearer lookup under lease, current mounted
 * approval checks, complete bounded reads and final revalidation. Web methods
 * are the only paths which can reveal a newly generated plaintext capability. */
export function createActiveCalendarSubscriptions(
  store: ActiveCalendarSubscriptionStore,
  inspection: Inspection,
) {
  let active = 0;
  async function allowed(
    owner: string,
    sources: { sonarr: string; radarr: string },
    signal: AbortSignal,
  ) {
    try {
      return (
        !signal.aborted &&
        (await inspection.checkMixedAgendaSubscriptionAccess(
          owner,
          sources,
          signal,
        ))
      );
    } catch {
      return false;
    }
  }
  async function issue(owner: string, input: unknown, auth: Auth) {
    const selection = activeCalendarSubscriptionSelection.safeParse(input);
    if (
      !selection.success ||
      !(await allowed(owner, selection.data, AbortSignal.timeout(6000)))
    )
      return null;
    const secret = randomBytes(32).toString("base64url");
    const result = await store.runCalendarSubscription(
      owner,
      "create",
      {
        id: randomBytes(16).toString("hex"),
        digest: digest(secret),
        ...selection.data,
      },
      auth,
    );
    if (result.state !== "created") return null;
    if (
      !(await allowed(
        owner,
        pair(result.subscription),
        AbortSignal.timeout(6000),
      ))
    ) {
      await store.runCalendarSubscription(
        owner,
        "revoke",
        { id: result.subscription.id },
        auth,
      );
      return null;
    }
    return { subscription: publicMetadata(result.subscription), secret };
  }
  async function list(owner: string, auth: Auth) {
    const result = await store.runCalendarSubscription(owner, "list", {}, auth);
    if (result.state !== "listed") return null;
    const subscriptions = [];
    for (const sub of result.subscriptions)
      if (await allowed(owner, pair(sub), AbortSignal.timeout(6000)))
        subscriptions.push(publicMetadata(sub));
    return subscriptions;
  }
  async function rotateWeb(
    owner: string,
    id: string,
    sessionDigest: Uint8Array,
  ) {
    if (!idPattern.test(id)) return null;
    const auth = { sessionDigest };
    const visible = await list(owner, auth);
    if (!visible?.some((item) => item.id === id)) return null;
    const secret = randomBytes(32).toString("base64url");
    const result = await store.runCalendarSubscription(
      owner,
      "rotate",
      { id, digest: digest(secret) },
      auth,
    );
    if (
      result.state !== "rotated" ||
      !(await allowed(
        owner,
        pair(result.subscription),
        AbortSignal.timeout(6000),
      ))
    )
      return null;
    return { subscription: publicMetadata(result.subscription), secret };
  }
  async function render(secret: string, requestSignal?: AbortSignal) {
    if (!secretPattern.test(secret) || active >= 4 || requestSignal?.aborted)
      return null;
    active++;
    const tokenDigest = digest(secret),
      timeout = AbortSignal.timeout(60000),
      signal = requestSignal
        ? AbortSignal.any([requestSignal, timeout])
        : timeout;
    try {
      const first = await store.runCalendarSubscription(null, "resolve", {
        digest: tokenDigest,
      });
      if (
        first.state !== "resolved" ||
        !(await allowed(first.owner, pair(first.subscription), signal))
      )
        return null;
      const selection = first.subscription,
        owner = first.owner;
      const stillCurrent = async () => {
        if (signal.aborted) return false;
        const latest = await store.runCalendarSubscription(null, "resolve", {
          digest: tokenDigest,
        });
        return (
          latest.state === "resolved" &&
          latest.owner === owner &&
          equalSubscription(latest.subscription, selection) &&
          !signal.aborted
        );
      };
      if (!(await stillCurrent())) return null;
      const asOf = new Date(first.asOfMs);
      const permission = { signal, stillSignedIn: stillCurrent };
      const entries = await inspection.collectMixedAgendaSubscription(
        owner,
        {
          sonarr: { id: selection.sonarr.source, permission },
          radarr: { id: selection.radarr.source, permission },
        },
        asOf.toISOString().slice(0, 10),
        selection.horizon,
        {
          includeUnmonitored: selection.includeUnmonitored,
          ...selection.filters,
        },
      );
      if (
        entries === null ||
        !(await stillCurrent()) ||
        !(await allowed(owner, pair(selection), signal)) ||
        !(await stillCurrent())
      )
        return null;
      const calendar = serializePrivateMixedAgendaIcs(
        entries,
        pair(selection),
        asOf,
      );
      return Buffer.byteLength(calendar, "utf8") <= 2 * 1024 * 1024 &&
        !signal.aborted
        ? calendar
        : null;
    } catch {
      return null;
    } finally {
      active--;
    }
  }
  return {
    list,
    issueWeb: (owner: string, input: unknown, sessionDigest: Uint8Array) =>
      issue(owner, input, { sessionDigest }),
    async issueMcp(
      owner: string,
      input: unknown,
      authorize: Extract<Auth, { authorize: unknown }>["authorize"],
    ) {
      const result = await issue(owner, input, { authorize });
      // The created URL can only be obtained through an explicit Web rotation.
      return result === null
        ? null
        : {
            subscription: result.subscription,
            requiresWebRotation: true as const,
          };
    },
    rotateWeb,
    async revoke(owner: string, id: string, auth: Auth) {
      if (!idPattern.test(id)) return false;
      return (
        (await store.runCalendarSubscription(owner, "revoke", { id }, auth))
          .state === "revoked"
      );
    },
    render,
  };
}
