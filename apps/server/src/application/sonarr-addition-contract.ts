import { createHash } from "node:crypto";
import { z } from "zod";
import {
  resolveSonarrSeasonPlan,
  seriesAdditionSelection,
} from "./private-sonarr-series-preparation.js";
// Sonarr v4.0.20.3014: RestController.Created(id) returns a 201 with the
// native SeriesResource. AddSeriesService disables the whole series when
// AddOptions.Monitor=None. RefreshEpisodeService can mark an episode whose
// season metadata is missing as monitored. Until the isolated native
// monitoring contract is qualified, only an explicitly unmonitored series
// may be constructed, with no search and no future-season monitoring.
const id = z.int().positive().max(2147483647),
  uuid = z.uuidv4(),
  digest = z.string().regex(/^[0-9a-f]{64}$/u);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const title = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((v) => !/\p{C}/u.test(v));
const label = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .refine(
    (v) =>
      !/[\p{C}<>\\/]/u.test(v) &&
      !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v),
  );
const rootPath = z
  .string()
  .min(1)
  .max(256)
  .refine(
    (v) =>
      !/[\p{C}]/u.test(v) &&
      !/(?:^|[\\/])\.\.(?:[\\/]|$)/u.test(v) &&
      /^(?:[A-Za-z]:[\\/]|\/|\\\\[^\\]+\\[^\\]+)/u.test(v),
  );
const seasonNumber = z.int().min(0).max(999);
const knownSeasons = z
  .array(seasonNumber)
  .min(1)
  .max(128)
  .refine((v) => new Set(v).size === v.length);
const tagIds = z
  .array(id)
  .max(30)
  .refine((v) => new Set(v).size === v.length);
export const seriesAdditionIntent = z.strictObject({
  operationId: uuid,
  source,
  activationId: uuid,
  writeEpoch: uuid,
  revision: digest,
  tvdbId: id,
  selection: seriesAdditionSelection,
  evidenceDigest: digest,
  channel: z.enum(["web", "mcp"]),
});
export type SeriesAdditionIntent = z.infer<typeof seriesAdditionIntent>;
const evidenceSchema = z.strictObject({
  source,
  activationId: uuid,
  writeEpoch: uuid,
  revision: digest,
  tvdbId: id,
  title,
  year: z.int().min(1800).max(9999).nullable(),
  seasons: knownSeasons,
  reportedSeriesType: z.enum(["standard", "anime", "daily"]).nullable(),
  profile: z.strictObject({ id, label, nativeDigest: digest }),
  folder: z.strictObject({ id, path: rootPath }),
  tags: z
    .array(z.strictObject({ id, label }))
    .max(30)
    .refine((v) => new Set(v.map((x) => x.id)).size === v.length),
  registration: z.literal("not-observed"),
});
export type SeriesAdditionEvidence = z.infer<typeof evidenceSchema>;
/** Resolve exact fresh evidence; bind even a blocked monitored plan so the
 * consultation can explain the limitation without synthesizing a write. */
export function bindSeriesAdditionEvidence(intent: unknown, evidence: unknown) {
  const q = seriesAdditionIntent.safeParse(intent),
    e = evidenceSchema.safeParse(evidence);
  if (!q.success || !e.success) return null;
  const i = q.data,
    v = e.data,
    s = i.selection;
  if (
    v.source !== i.source ||
    v.activationId !== i.activationId ||
    v.writeEpoch !== i.writeEpoch ||
    v.revision !== i.revision ||
    v.tvdbId !== i.tvdbId ||
    v.profile.id !== s.profileId ||
    v.folder.id !== s.folderId ||
    v.tags.length !== s.tagIds.length ||
    !v.tags.every((t) => s.tagIds.includes(t.id))
  )
    return null;
  const resolved = resolveSonarrSeasonPlan(v.seasons, s);
  if (resolved.state !== "planned") return null;
  const p = resolved.plan;
  const hash = createHash("sha256")
    .update(
      JSON.stringify([
        i.source,
        i.activationId,
        i.writeEpoch,
        i.revision,
        i.tvdbId,
        v.title,
        v.year,
        [...v.seasons].sort((a, b) => a - b),
        v.reportedSeriesType,
        v.profile.id,
        v.profile.label,
        v.profile.nativeDigest,
        v.folder.id,
        v.folder.path,
        [...v.tags].sort((a, b) => a.id - b.id).map((t) => [t.id, t.label]),
        s.seriesType,
        s.seasonFolder,
        s.mode,
        p.selectedSeasons,
        p.seasonFlags,
        p.monitorNewItems,
        p.nativeMonitor,
        p.monitored,
        p.searchForMissingEpisodes,
        p.searchForCutoffUnmetEpisodes,
      ]),
    )
    .digest("hex");
  return {
    hash,
    evidence: v,
    plan: p,
    qualification: p.monitored
      ? ("monitoring-not-qualified" as const)
      : ("unmonitored-only" as const),
  };
}
const flags = z
  .array(z.strictObject({ seasonNumber, monitored: z.literal(false) }))
  .min(1)
  .max(128)
  .refine((v) => new Set(v.map((x) => x.seasonNumber)).size === v.length);
// No unrestricted payload can enter the privileged native channel.
export const nativeSeriesAdditionPayload = z.strictObject({
  tvdbId: id,
  title,
  qualityProfileId: id,
  rootFolderPath: rootPath,
  seriesType: z.enum(["standard", "anime", "daily"]),
  seasonFolder: z.boolean(),
  monitored: z.literal(false),
  monitorNewItems: z.literal("none"),
  seasons: flags,
  tags: tagIds,
  addOptions: z.strictObject({
    monitor: z.literal("none"),
    searchForMissingEpisodes: z.literal(false),
    searchForCutoffUnmetEpisodes: z.literal(false),
  }),
});
export type NativeSeriesAddition = z.infer<typeof nativeSeriesAdditionPayload>;
export function buildNativeSeriesAddition(
  intent: unknown,
  evidence: unknown,
): NativeSeriesAddition | null {
  const q = seriesAdditionIntent.safeParse(intent),
    b = bindSeriesAdditionEvidence(intent, evidence);
  if (
    !q.success ||
    !b ||
    b.hash !== q.data.evidenceDigest ||
    b.qualification !== "unmonitored-only"
  )
    return null;
  const { selection: s, tvdbId } = q.data,
    v = b.evidence;
  return nativeSeriesAdditionPayload.parse({
    tvdbId,
    title: v.title,
    qualityProfileId: s.profileId,
    rootFolderPath: v.folder.path,
    seriesType: s.seriesType,
    seasonFolder: s.seasonFolder,
    monitored: false,
    monitorNewItems: "none",
    seasons: [...v.seasons]
      .sort((a, b) => a - b)
      .map((seasonNumber) => ({ seasonNumber, monitored: false })),
    tags: [...s.tagIds].sort((a, b) => a - b),
    addOptions: {
      monitor: "none",
      searchForMissingEpisodes: false,
      searchForCutoffUnmetEpisodes: false,
    },
  });
}
// Native response can include many other provider fields; only these exact
// registration properties matter. No raw fields or URLs are returned.
const response = z.object({
  id,
  tvdbId: id,
  title,
  qualityProfileId: id,
  rootFolderPath: rootPath,
  seriesType: nativeSeriesAdditionPayload.shape.seriesType,
  seasonFolder: z.boolean(),
  monitored: z.literal(false),
  monitorNewItems: z.literal("none"),
  seasons: z
    .array(z.object({ seasonNumber, monitored: z.literal(false) }))
    .min(1)
    .max(128)
    .refine((v) => new Set(v.map((x) => x.seasonNumber)).size === v.length),
  tags: tagIds,
});
const unknown = { state: "unknown" as const };
export function projectNativeSeriesAdditionAcceptance(
  payload: unknown,
  status: number,
  raw: unknown,
) {
  const p = nativeSeriesAdditionPayload.safeParse(payload),
    r = response.safeParse(raw);
  if (status !== 201 || !p.success || !r.success) return unknown;
  const v = p.data,
    o = r.data;
  if (
    o.tvdbId !== v.tvdbId ||
    o.title !== v.title ||
    o.qualityProfileId !== v.qualityProfileId ||
    o.rootFolderPath !== v.rootFolderPath ||
    o.seriesType !== v.seriesType ||
    o.seasonFolder !== v.seasonFolder ||
    o.seasons.length !== v.seasons.length ||
    !o.seasons.every((s) =>
      v.seasons.some((x) => x.seasonNumber === s.seasonNumber),
    ) ||
    o.tags.length !== v.tags.length ||
    !o.tags.every((t) => v.tags.includes(t))
  )
    return unknown;
  return {
    state: "accepted" as const,
    nativeSeriesId: o.id,
    tvdbId: o.tvdbId,
    monitoring: "series-reported-unmonitored" as const,
    episodes: "not-verified" as const,
    searchRequested: false as const,
    download: "not-verified" as const,
  };
}
