import { customPreferenceReadArgs } from "./custom-web-action-policy.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { z } from "zod";
import {
  createPrivateRead,
  createPrivateArrDraftInspection,
} from "./private-arr-draft-inspection.js";
import {
  buildWatchCalendarManifest,
  matchesPrivateWatchCalendarOutput,
  matchesWatchCalendarBatch,
  privateWatchCalendarInput,
  privateWatchCalendarOutput,
  projectPrivateWatchCalendar,
  watchCalendarBatchOutput,
  type WatchCalendarManifest,
} from "./private-watch-calendar.js";
import { privateGroupedCalendarInput } from "./private-grouped-calendar.js";
import type { watchEntry } from "./private-library-watch-projection.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runLibraryWatchStatus"
>;
type ReadOptions = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
type Entry = z.infer<typeof watchEntry>;
/** Read-only composition. Native observations are anchored to their existing
 * source revisions. User watch declarations are read in bounded SQLite
 * snapshots before and after projection; changes never become stale filters. */
export function createActiveWatchCalendar(
  options: ReadOptions & { store: ReadOptions["store"] & Store },
) {
  const readBinding = createPrivateRead(options);
  const inspect = createPrivateArrDraftInspection(options, "private-web", {
    streamRadarr: true,
  });
  let busy = 0;
  return async (actor: string, input: unknown, permission: Permission) => {
    const checked = privateWatchCalendarInput.safeParse(input);
    if (!checked.success || permission.signal.aborted || busy >= 2) return null;
    const q = checked.data,
      signal = AbortSignal.any([permission.signal, AbortSignal.timeout(26000)]);
    const permit = { ...permission, signal };
    const grouped = privateGroupedCalendarInput.parse({
      sources: q.sources,
      window: q.window,
      fileState: q.fileState,
      eventKind: q.eventKind,
      monitoring: q.monitoring,
      page: q.page,
    });
    busy++;
    try {
      const data = await inspect.readGroupedAgendaObservations(
        actor,
        q.sources.map((s) => ({
          id: s.source,
          kind: s.kind,
          permission: permit,
        })),
        grouped,
      );
      if (!data || signal.aborted || !(await permission.stillSignedIn()))
        return null;
      const manifests = new Map<string, WatchCalendarManifest>(),
        batches = new Map<string, Entry[]>();
      const readBatch = async (
        m: WatchCalendarManifest,
        expectedRevision: string,
      ) => {
        const value = await readBinding(
          actor,
          m.source,
          permit,
          async (_r, _i, p, revision) => {
            if (revision !== expectedRevision || !(await p.canContinue()))
              return null;
            const out = watchCalendarBatchOutput.safeParse(
              await options.store.runLibraryWatchStatus(
                actor,
                "read-batch",
                {
                  source: m.source,
                  revision,
                  targets: m.targets,
                },
                ...customPreferenceReadArgs(permit.customRead),
              ),
            );
            return out.success &&
              matchesWatchCalendarBatch(out.data.entries, m) &&
              (await p.canContinue())
              ? out.data.entries
              : null;
          },
        );
        return value.state === "available" ? value.value : null;
      };
      for (const s of data.observed) {
        if (s.observation.state !== "observed") continue;
        const manifest = buildWatchCalendarManifest(q, s),
          revision = data.revisions.get(s.source);
        if (!manifest || !revision) return null;
        const entries = await readBatch(manifest, revision);
        if (!entries) return null;
        manifests.set(s.source, manifest);
        batches.set(s.source, entries);
      }
      const result = privateWatchCalendarOutput.safeParse(
        projectPrivateWatchCalendar(q, data.observed, manifests, batches),
      );
      if (!result.success || !matchesPrivateWatchCalendarOutput(result.data, q))
        return null;
      for (const [source, manifest] of manifests) {
        const revision = data.revisions.get(source)!;
        const after = await readBatch(manifest, revision);
        if (
          !after ||
          JSON.stringify(after) !== JSON.stringify(batches.get(source))
        )
          return null;
      }
      // A revision can change while another source's declarations are read.
      for (const [source, revision] of data.revisions) {
        const current = await readBinding(
          actor,
          source,
          permit,
          async (_r, _i, _p, r) => (r === revision ? true : null),
        );
        if (current.state !== "available") return null;
      }
      return !signal.aborted && (await permission.stillSignedIn())
        ? result.data
        : null;
    } catch {
      return null;
    } finally {
      busy--;
    }
  };
}
