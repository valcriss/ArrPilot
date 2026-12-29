import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { AuthInfo } from "@modelcontextprotocol/server";
import type { CalendarSubscriptionBinding } from "@arrpilot/database";
import {
  createActiveCalendarSubscriptions,
  activeCalendarSubscriptionFilters,
  activeCalendarSubscriptionSelection,
  type ActiveCalendarSubscriptionStore,
} from "./active-calendar-subscriptions.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";
import type { createLocalMcpPrivateConsent } from "./local-mcp-private-consent.js";
import {
  privateAgendaSubscriptionSelection,
  idPattern,
} from "./private-agenda-subscription-store.js";

export const calendarSubscriptionPublic = z.strictObject({
  id: z.string().regex(idPattern),
  sonarr: privateAgendaSubscriptionSelection.shape.sonarr,
  radarr: privateAgendaSubscriptionSelection.shape.radarr,
  horizon: privateAgendaSubscriptionSelection.shape.horizon,
  includeUnmonitored: z.boolean(),
  filters: activeCalendarSubscriptionFilters,
  expiresAtMs: z.int().positive(),
});
export const calendarSubscriptionCreateInput = z.strictObject({
  selection: activeCalendarSubscriptionSelection,
  confirmedByUser: z.literal(true),
});
export const calendarSubscriptionRevokeInput = z.strictObject({
  id: z.string().regex(idPattern),
  confirmedByUser: z.literal(true),
});
export const calendarSubscriptionListOutput = z.strictObject({
  subscriptions: z.array(calendarSubscriptionPublic).max(5),
});
export const calendarSubscriptionCreateOutput = z.strictObject({
  subscription: calendarSubscriptionPublic,
  requiresWebRotation: z.literal(true),
});
export const calendarSubscriptionRevokeOutput = z.strictObject({
  revoked: z.literal(true),
});

export function createLocalMcpCalendarSubscriptions(
  options: Parameters<typeof createPrivateArrDraftInspection>[0] & {
    store: ActiveCalendarSubscriptionStore;
  },
  oauth: Parameters<typeof createLocalMcpOAuthReadBinding>[0],
  approvals: ReturnType<typeof createLocalMcpPrivateConsent>,
) {
  const bind = createLocalMcpOAuthReadBinding(oauth);
  const service = createActiveCalendarSubscriptions(
    options.store,
    createPrivateArrDraftInspection(options, "private-web", {
      streamRadarr: true,
    }),
  );
  const readGuard =
    (auth: AuthInfo, signal: AbortSignal) =>
    (
      actor: string,
      sonarr: CalendarSubscriptionBinding,
      radarr: CalendarSubscriptionBinding,
    ) => {
      const a = approvals.qualityGoalReadAuthorization(
        auth,
        sonarr.source,
        signal,
      );
      const b = approvals.qualityGoalReadAuthorization(
        auth,
        radarr.source,
        signal,
      );
      return (
        a?.(actor, sonarr.source, sonarr.revision) === true &&
        b?.(actor, radarr.source, radarr.revision) === true
      );
    };
  const writeGuard =
    (auth: AuthInfo, signal: AbortSignal) =>
    (
      actor: string,
      sonarr: CalendarSubscriptionBinding,
      radarr: CalendarSubscriptionBinding,
    ) => {
      const a = approvals.writeAuthorization(auth, sonarr.source, signal)?.(
        actor,
        sonarr.source,
        sonarr.revision,
      );
      const b = approvals.writeAuthorization(auth, radarr.source, signal)?.(
        actor,
        radarr.source,
        radarr.revision,
      );
      try {
        return a instanceof Uint8Array &&
          b instanceof Uint8Array &&
          a.length === 32 &&
          b.length === 32 &&
          timingSafeEqual(a, b)
          ? Buffer.from(a)
          : null;
      } finally {
        a?.fill(0);
        b?.fill(0);
      }
    };
  return {
    async list(auth: AuthInfo, signal: AbortSignal) {
      if (!auth.scopes.includes("preferences:read") || signal.aborted)
        return null;
      const bound = bind(auth);
      if (!bound || !(await bound.readRestriction())) return null;
      const values = await service.list(bound.accountId, {
        authorizeRead: readGuard(auth, signal),
      });
      const current = await bound.readRestriction();
      if (values === null || !current || signal.aborted) return null;
      return {
        subscriptions: values.filter(
          (sub) => current.has(sub.sonarr) && current.has(sub.radarr),
        ),
      };
    },
    async create(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = calendarSubscriptionCreateInput.safeParse(input);
      if (
        !q.success ||
        !auth.scopes.includes("preferences:write") ||
        signal.aborted
      )
        return null;
      const bound = bind(auth);
      if (!bound) return null;
      const before = await bound.readRestriction();
      if (
        !before?.has(q.data.selection.sonarr) ||
        !before.has(q.data.selection.radarr)
      )
        return null;
      const result = await service.issueMcp(
        bound.accountId,
        q.data.selection,
        writeGuard(auth, signal),
      );
      const after = await bound.readRestriction();
      if (
        !after?.has(q.data.selection.sonarr) ||
        !after.has(q.data.selection.radarr) ||
        signal.aborted
      )
        return null;
      return result;
    },
    async revoke(auth: AuthInfo, input: unknown, signal: AbortSignal) {
      const q = calendarSubscriptionRevokeInput.safeParse(input);
      if (
        !q.success ||
        !auth.scopes.includes("preferences:write") ||
        signal.aborted
      )
        return null;
      const bound = bind(auth);
      if (!bound || !(await bound.readRestriction())) return null;
      const ok = await service.revoke(bound.accountId, q.data.id, {
        authorize: writeGuard(auth, signal),
      });
      return ok && !signal.aborted && (await bound.readRestriction())
        ? { revoked: true as const }
        : null;
    },
  };
}
