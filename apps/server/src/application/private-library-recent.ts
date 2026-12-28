import { z } from "zod";
import { createPrivateRead } from "./private-arr-draft-inspection.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateWebCatalogue,
  createVerifiedRadarrStreamProbe,
} from "./verified-arr-status.js";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const count = z.int().min(0).max(10_000);
const nativeId = z.int().positive().max(2147483647);
const page = z.int().min(1).max(500);
const days = z.int().min(1).max(90);
const instant = z.iso.datetime();
const kind = z.literal(["radarr", "sonarr"]);
const row = z.strictObject({
  nativeId,
  title: z.string().min(1).max(160),
  canonicalId: nativeId.nullable(),
  addedAt: instant,
});
export const privateRecentlyAddedInput = z.strictObject({
  source,
  days: days.default(7),
  page: page.default(1),
});
export const privateRecentlyAddedOutput = z
  .strictObject({
    source,
    kind,
    basis: z.literal("native-catalogue-registration-dates"),
    scope: z.literal("single-source-observed-copies"),
    observedAt: instant,
    since: instant,
    days,
    page,
    observedCopies: count,
    unknownDates: count,
    futureDates: count,
    olderDates: count,
    total: count,
    nextPage: page.nullable(),
    rows: z.array(row).max(20),
  })
  .refine(
    (v) =>
      Date.parse(v.observedAt) - Date.parse(v.since) === v.days * 86400000 &&
      v.observedCopies ===
        v.unknownDates + v.futureDates + v.olderDates + v.total &&
      v.rows.length ===
        Math.max(0, Math.min(20, v.total - (v.page - 1) * 20)) &&
      v.nextPage === (v.page * 20 < v.total ? v.page + 1 : null) &&
      new Set(v.rows.map((r) => r.nativeId)).size === v.rows.length &&
      v.rows.every(
        (r, i) =>
          r.addedAt >= v.since &&
          r.addedAt <= v.observedAt &&
          (i === 0 ||
            Date.parse(v.rows[i - 1]!.addedAt) > Date.parse(r.addedAt) ||
            (v.rows[i - 1]!.addedAt === r.addedAt &&
              v.rows[i - 1]!.nativeId < r.nativeId)),
      ),
  );
type Query = z.infer<typeof privateRecentlyAddedInput>;
type Output = z.infer<typeof privateRecentlyAddedOutput>;
type Native = {
  id: number;
  title: string;
  canonicalId?: number;
  nativeAddedAt?: string;
};
export function matchesRecentlyAdded(out: Output, q: Query) {
  return out.source === q.source && out.days === q.days && out.page === q.page;
}

export function projectRecentlyAdded(
  q: Query,
  sourceKind: z.infer<typeof kind>,
  native: readonly Native[],
  now: Date,
) {
  if (
    !Number.isFinite(now.getTime()) ||
    native.length > 10000 ||
    new Set(native.map((r) => r.id)).size !== native.length
  )
    return null;
  const observedAt = now.toISOString(),
    since = new Date(now.getTime() - q.days * 86400000).toISOString();
  let unknownDates = 0,
    futureDates = 0,
    olderDates = 0;
  const recent: z.infer<typeof row>[] = [];
  for (const r of native) {
    if (!nativeId.safeParse(r.id).success) return null;
    const valid = instant.safeParse(r.nativeAddedAt);
    const time = valid.success ? Date.parse(valid.data) : NaN;
    if (!Number.isFinite(time)) {
      unknownDates++;
      continue;
    }
    if (time > now.getTime()) {
      futureDates++;
      continue;
    }
    if (time < Date.parse(since)) {
      olderDates++;
      continue;
    }
    const candidate = row.safeParse({
      nativeId: r.id,
      title: r.title,
      canonicalId: nativeId.safeParse(r.canonicalId).success
        ? r.canonicalId
        : null,
      addedAt: new Date(time).toISOString(),
    });
    if (!candidate.success) return null;
    recent.push(candidate.data);
  }
  recent.sort(
    (a, b) =>
      Date.parse(b.addedAt) - Date.parse(a.addedAt) || a.nativeId - b.nativeId,
  );
  const out = privateRecentlyAddedOutput.safeParse({
    source: q.source,
    kind: sourceKind,
    basis: "native-catalogue-registration-dates",
    scope: "single-source-observed-copies",
    observedAt,
    since,
    days: q.days,
    page: q.page,
    observedCopies: native.length,
    unknownDates,
    futureDates,
    olderDates,
    total: recent.length,
    nextPage: q.page * 20 < recent.length ? q.page + 1 : null,
    rows: recent.slice((q.page - 1) * 20, q.page * 20),
  });
  return out.success ? out.data : null;
}

type Options = Parameters<typeof createPrivateRead>[0];
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
// Bound full-catalogue activity work across Web and MCP readers.
let recentlyAddedBusy = false;
export function createPrivateRecentlyAdded(options: Options) {
  const active = createPrivateRead(options);
  return async (actor: string, input: unknown, p: Permission) => {
    const checked = privateRecentlyAddedInput.safeParse(input);
    if (!checked.success || p.signal.aborted || recentlyAddedBusy) return null;
    recentlyAddedBusy = true;
    try {
      const q = checked.data;
      const result = await active(
        actor,
        q.source,
        p,
        async (read, target, permit) => {
          const status = await createVerifiedArrStatus(read)(target, permit);
          if (status.state !== "reachable" || !(await permit.canContinue()))
            return null;
          if (target.kind === "Radarr") {
            const stream = await createVerifiedRadarrStreamProbe(read, true)(
              target,
              permit,
            );
            return stream.state === "movies-streamed" &&
              (await permit.canContinue())
              ? projectRecentlyAdded(q, "radarr", stream.movies, new Date())
              : null;
          }
          const catalogue = await createVerifiedPrivateWebCatalogue(read, true)(
            target,
            permit,
          );
          return catalogue &&
            "kind" in catalogue &&
            catalogue.kind === "sonarr" &&
            (await permit.canContinue())
            ? projectRecentlyAdded(
                q,
                "sonarr",
                catalogue.library.series,
                new Date(),
              )
            : null;
        },
      );
      return result.state === "available" && !p.signal.aborted
        ? result.value
        : null;
    } finally {
      recentlyAddedBusy = false;
    }
  };
}
