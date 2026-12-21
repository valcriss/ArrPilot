import { createPrivateAgendaSubscriptionService } from "./private-agenda-subscription-service.js";
import type { PrivateAgendaSubscriptionStore } from "./private-agenda-subscription-store.js";
import type { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { serializePrivateMixedAgendaIcs } from "./private-mixed-agenda-ics.js";

type Inspection = Pick<
  ReturnType<typeof createPrivateArrDraftInspection>,
  "collectMixedAgendaSubscription" | "checkMixedAgendaSubscriptionAccess"
>;
type Permission = Parameters<
  Inspection["collectMixedAgendaSubscription"]
>[1]["sonarr"]["permission"];

/** Local rehearsal only. The subscription identifies its owner, but access
 * comes from the current database-backed bindings, never from a browser session. */
export function createPrivateAgendaSubscriptionRehearsal({
  inspection,
  clock,
  store,
}: Readonly<{
  inspection: Inspection;
  clock?: () => number;
  store?: PrivateAgendaSubscriptionStore;
}>) {
  return createPrivateAgendaSubscriptionService({
    ...(clock ? { clock } : {}),
    ...(store ? { store } : {}),
    ownerAllowed: (owner, pair) =>
      inspection.checkMixedAgendaSubscriptionAccess(
        owner,
        pair,
        AbortSignal.timeout(6000),
      ),
    readCalendar: async (owner, selection, signal, asOf) => {
      if (signal.aborted) return null;
      const permission: Permission = {
        signal,
        stillSignedIn: async () => !signal.aborted,
      };
      const entries = await inspection.collectMixedAgendaSubscription(
        owner,
        {
          sonarr: { id: selection.sonarr, permission },
          radarr: { id: selection.radarr, permission },
        },
        asOf.toISOString().slice(0, 10),
        selection.horizon,
        { includeUnmonitored: selection.includeUnmonitored },
      );
      return entries === null || signal.aborted
        ? null
        : serializePrivateMixedAgendaIcs(entries, selection, asOf);
    },
  });
}
