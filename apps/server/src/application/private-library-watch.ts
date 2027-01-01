import { customPreferenceReadArgs } from "./custom-web-action-policy.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateWebCatalogue,
  createVerifiedPrivateSonarrMonitoringSampleReader,
} from "./verified-arr-status.js";
import {
  watchReadInput,
  watchReadOutput,
  watchWriteInput,
  watchSeriesInput,
  projectWatchSeries,
} from "./private-library-watch-projection.js";
import { z } from "zod";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runLibraryWatchStatus"
>;
type ReadOptions = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
type Guard = (
  actor: string,
  source: string,
  revision: string,
) => Uint8Array | null;
const unavailable = { state: "unavailable" } as const;
type Query = z.infer<typeof watchReadInput> | z.infer<typeof watchWriteInput>;
export function matchesWatchEntry(
  out: z.infer<typeof watchReadOutput>,
  q: Query,
) {
  if (out.state !== "visible" && out.state !== "saved") return true;
  const t = out.entry.target,
    request = q.target;
  if (
    t.kind !== request.kind ||
    t.canonicalId !== request.canonicalId ||
    ("seasonNumber" in t ? t.seasonNumber : null) !==
      ("seasonNumber" in request ? request.seasonNumber : null) ||
    ("episodeNumber" in t ? t.episodeNumber : null) !==
      ("episodeNumber" in request ? request.episodeNumber : null)
  )
    return false;
  return out.state === "visible"
    ? !("expectedVersion" in q)
    : "expectedVersion" in q &&
        out.canEdit &&
        out.entry.version === q.expectedVersion + 1 &&
        out.entry.status === q.status;
}
let seriesReadBusy = false;
export function createPrivateLibraryWatch(
  options: ReadOptions & { store: ReadOptions["store"] & Store },
) {
  const active = createPrivateRead(options);
  return {
    async read(actor: string, input: unknown, permission: Permission) {
      const q = watchReadInput.safeParse(input);
      if (!q.success) return unavailable;
      const observed = await active(
        actor,
        q.data.source,
        permission,
        async (_r, _i, permit, revision) =>
          (await permit.canContinue())
            ? options.store.runLibraryWatchStatus(
                actor,
                "read",
                {
                  ...q.data,
                  revision,
                },
                ...customPreferenceReadArgs(permission.customRead),
              )
            : null,
      );
      if (
        observed.state !== "available" ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return unavailable;
      const out = watchReadOutput.safeParse(observed.value);
      return out.success && matchesWatchEntry(out.data, q.data)
        ? out.data
        : unavailable;
    },
    async save(
      actor: string,
      input: unknown,
      permission: Permission,
      session?: string,
      guard?: Guard,
    ) {
      const q = watchWriteInput.safeParse(input);
      if (!q.success) return unavailable;
      const digest = session ? readWebSessionDigest(session) : null;
      if (!digest && !guard) return unavailable;
      try {
        const observed = await active(
          actor,
          q.data.source,
          permission,
          async (_r, _i, permit, revision) =>
            (await permit.canContinue()) ? { revision } : null,
        );
        if (
          observed.state !== "available" ||
          permission.signal.aborted ||
          !(await permission.stillSignedIn())
        )
          return unavailable;
        const { confirmedByUser: _, ...params } = q.data;
        void _;
        const out = watchReadOutput.safeParse(
          await options.store.runLibraryWatchStatus(
            actor,
            "save",
            { ...params, revision: observed.value.revision },
            digest ?? undefined,
            guard,
            ...(permission.customRead
              ? ([permission.customRead] as const)
              : []),
          ),
        );
        return out.success && matchesWatchEntry(out.data, q.data)
          ? out.data
          : unavailable;
      } finally {
        digest?.fill(0);
      }
    },
    async series(actor: string, input: unknown, permission: Permission) {
      const q = watchSeriesInput.safeParse(input);
      if (
        !q.success ||
        (q.data.episodeFilter?.seasonNumber === 0 && !q.data.includeSpecials) ||
        seriesReadBusy ||
        permission.signal.aborted
      )
        return null;
      seriesReadBusy = true;
      try {
        const observed = await active(
          actor,
          q.data.source,
          permission,
          async (read, target, permit, revision) => {
            if (target.kind !== "Sonarr") return null;
            const args = {
              source: q.data.source,
              revision,
              canonicalId: q.data.canonicalId,
            };
            const before = await options.store.runLibraryWatchStatus(
              actor,
              "read-series",
              args,
              ...customPreferenceReadArgs(permission.customRead),
            );
            if (
              before.state !== "series" ||
              before.canonicalId !== q.data.canonicalId ||
              !(await permit.canContinue())
            )
              return null;
            const status = await createVerifiedArrStatus(read)(target, permit);
            if (status.state !== "reachable" || !(await permit.canContinue()))
              return null;
            const catalogue = await createVerifiedPrivateWebCatalogue(
              read,
              true,
            )(target, permit);
            if (
              !catalogue ||
              !("kind" in catalogue) ||
              catalogue.kind !== "sonarr" ||
              !(await permit.canContinue())
            )
              return null;
            const matches = catalogue.library.series.filter(
              (e) => "canonicalId" in e && e.canonicalId === q.data.canonicalId,
            );
            if (matches.length !== 1) return null;
            const sample =
              await createVerifiedPrivateSonarrMonitoringSampleReader(read)(
                target,
                permit,
                matches[0]!.id,
                q.data.canonicalId,
              );
            if (
              !sample ||
              sample.seriesId !== matches[0]!.id ||
              sample.tvdbId !== q.data.canonicalId ||
              !(await permit.canContinue())
            )
              return null;
            const after = await options.store.runLibraryWatchStatus(
              actor,
              "read-series",
              args,
              ...customPreferenceReadArgs(permission.customRead),
            );
            if (
              after.state !== "series" ||
              after.canonicalId !== q.data.canonicalId ||
              JSON.stringify(after.entries) !==
                JSON.stringify(before.entries) ||
              !(await permit.canContinue())
            )
              return null;
            return projectWatchSeries(
              q.data,
              sample.episodes.map((e) => ({
                seasonNumber: e.seasonNumber,
                episodeNumber: e.episodeNumber,
                title: e.title,
                fileState:
                  e.hasFile === true
                    ? "reported"
                    : e.hasFile === false
                      ? "none"
                      : "unknown",
              })),
              after.entries,
              new Date().toISOString(),
            );
          },
        );
        return observed.state === "available" &&
          observed.value !== null &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn())
          ? observed.value
          : null;
      } finally {
        seriesReadBusy = false;
      }
    },
  };
}
