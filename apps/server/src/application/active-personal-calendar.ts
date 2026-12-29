import {
  collectPersonalCalendarManifest,
  samePersonalCalendarManifest,
} from "./private-personal-calendar-manifest.js";
import {
  createPrivateRead,
  createPrivateArrDraftInspection,
} from "./private-arr-draft-inspection.js";
import { createPrivateLibraryLists } from "./private-library-lists.js";
import {
  matchesPrivatePersonalCalendar,
  privatePersonalCalendarInput,
  privatePersonalCalendarOutput,
} from "./private-personal-calendar.js";

type Options = Parameters<typeof createPrivateLibraryLists>[0];
type Permission = Parameters<
  ReturnType<typeof createPrivateLibraryLists>["read"]
>[2];

/** Exact selected visible personal list and two current source grants, bounded
 * manifest before and after the native read. No title matching, no cache and
 * no data from an unauthorized source or changed list. */
export function createActivePersonalCalendar(options: Options) {
  const lists = createPrivateLibraryLists(options);
  const inspection = createPrivateArrDraftInspection(options, "private-web", {
    streamRadarr: true,
  });
  const readBinding = createPrivateRead(options);
  let busy = 0;
  return async (actor: string, input: unknown, permission: Permission) => {
    const checked = privatePersonalCalendarInput.safeParse(input);
    if (!checked.success || permission.signal.aborted || busy >= 2) return null;
    const q = checked.data;
    const signal = AbortSignal.any([
      permission.signal,
      AbortSignal.timeout(20000),
    ]);
    const permit = { ...permission, signal };
    const pair = { sonarr: q.sonarrSource, radarr: q.radarrSource };
    const binding = async () => {
      if (signal.aborted || !(await permission.stillSignedIn())) return null;
      const sonarr = await readBinding(
        actor,
        pair.sonarr,
        permit,
        async (_, input, __, revision) =>
          input.kind === "Sonarr" ? revision : null,
      );
      if (sonarr.state !== "available") return null;
      const radarr = await readBinding(
        actor,
        pair.radarr,
        permit,
        async (_, input, __, revision) =>
          input.kind === "Radarr" ? revision : null,
      );
      return radarr.state === "available" && !signal.aborted
        ? ([sonarr.value, radarr.value] as const)
        : null;
    };
    let pinned: Awaited<ReturnType<typeof binding>> = null;
    const allowed = async () => {
      if (!pinned) return false;
      const now = await binding();
      return now !== null && now[0] === pinned[0] && now[1] === pinned[1];
    };
    busy++;
    try {
      pinned = await binding();
      if (!pinned) return null;
      const manifest = () =>
        collectPersonalCalendarManifest(
          q.sonarrSource,
          q.listId,
          (page) =>
            lists.read(
              actor,
              {
                source: q.sonarrSource,
                operation: { action: "read", listId: q.listId, page },
              },
              permit,
            ),
          signal,
        );
      const before = await manifest();
      if (!before || !(await allowed())) return null;
      const out = privatePersonalCalendarOutput.safeParse(
        await inspection.inspectPersonalMixedAgenda(
          actor,
          {
            sonarr: { id: q.sonarrSource, permission: permit },
            radarr: { id: q.radarrSource, permission: permit },
          },
          q,
          before,
        ),
      );
      if (
        !out.success ||
        !matchesPrivatePersonalCalendar(out.data, q) ||
        !(await allowed())
      )
        return null;
      const after = await manifest();
      return after &&
        samePersonalCalendarManifest(before, after) &&
        (await allowed())
        ? out.data
        : null;
    } catch {
      return null;
    } finally {
      busy--;
    }
  };
}
