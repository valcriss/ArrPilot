import { createPrivateAgendaSubscriptionService } from "./private-agenda-subscription-service.js";
import type { PrivateAgendaSubscriptionStore } from "./private-agenda-subscription-store.js";
import type { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { serializePrivateMixedAgendaIcs } from "./private-mixed-agenda-ics.js";

type Collect = ReturnType<
  typeof createPrivateArrDraftInspection
>["collectMixedAgendaSubscription"];
type Permission = Parameters<Collect>[1]["sonarr"]["permission"];
type Pair = Readonly<{ sonarr: string; radarr: string }>;

/** Testable private composition only. Callers must resolve a live,
 * account-bound permission for the exact pair; no route uses this factory. */
export function createPrivateAgendaSubscriptionRehearsal({
  collect,
  resolvePermission,
  clock,
  store,
}: Readonly<{
  collect: Collect;
  resolvePermission: (owner: string, pair: Pair) => Promise<Permission | null>;
  clock?: () => number;
  store?: PrivateAgendaSubscriptionStore;
}>) {
  async function permit(owner: string, { sonarr, radarr }: Pair) {
    const permission = await resolvePermission(owner, { sonarr, radarr });
    if (
      !permission ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn()) ||
      permission.signal.aborted
    )
      return null;
    return permission;
  }

  return createPrivateAgendaSubscriptionService({
    ...(clock ? { clock } : {}),
    ...(store ? { store } : {}),
    ownerAllowed: async (owner, pair) => (await permit(owner, pair)) !== null,
    readCalendar: async (owner, selection, lifecycle, asOf) => {
      const current = await permit(owner, selection);
      if (!current || lifecycle.aborted) return null;
      const signal = AbortSignal.any([current.signal, lifecycle]);
      const permission: Permission = {
        signal,
        stillSignedIn: async () =>
          !signal.aborted && (await current.stillSignedIn()) && !signal.aborted,
      };
      const entries = await collect(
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
