import { createHash } from "node:crypto";
import { z } from "zod";

// Internal contract for an already registered, globally monitored series.
// Never activate a series, change season/future flags, search, or touch files.
// A native 202 is only an acknowledgement; an independent fresh complete
// observation is needed to verify that the exact change was observed.
const id = z.int().positive().max(2147483647);
const revision = z.string().regex(/^[a-f0-9]{64}$/u);
const binding = {
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  activationId: z.uuidv4(),
  writeEpoch: z.uuidv4(),
  revision,
};
const identity = {
  id,
  tvdbId: id.nullable(),
  seasonNumber: z.int().min(0).max(999),
  episodeNumber: z.int().min(0).max(999999),
};
const target = z.strictObject(identity);
const episode = z
  .strictObject({
    ...identity,
    monitored: z.boolean(),
    hasFile: z.boolean(),
    episodeFileId: id.nullable(),
  })
  .refine((v) => v.hasFile === (v.episodeFileId !== null));
const position = (v: z.infer<typeof target>) =>
  v.seasonNumber + ":" + v.episodeNumber;
function uniqueEpisodes(v: readonly z.infer<typeof target>[]) {
  return (
    new Set(v.map((x) => x.id)).size === v.length &&
    new Set(v.map(position)).size === v.length
  );
}
const season = z.strictObject({
  seasonNumber: identity.seasonNumber,
  monitored: z.boolean(),
});
const series = z.strictObject({
  id,
  tvdbId: id,
  monitored: z.boolean(),
  monitorNewItems: z.enum(["all", "none"]),
  qualityProfileId: id,
  seriesType: z.enum(["standard", "anime", "daily"]),
  seasonFolder: z.boolean(),
  pathDigest: revision,
  seasons: z
    .array(season)
    .min(1)
    .max(128)
    .refine((v) => new Set(v.map((x) => x.seasonNumber)).size === v.length),
  tags: z
    .array(id)
    .max(128)
    .refine((v) => new Set(v).size === v.length),
});
const snapshot = z
  .strictObject({
    ...binding,
    series,
    episodes: z.array(episode).min(1).max(1500).refine(uniqueEpisodes),
  })
  .refine((v) =>
    v.episodes.every((e) =>
      v.series.seasons.some((s) => s.seasonNumber === e.seasonNumber),
    ),
  );
export const episodeMonitoringIntent = z
  .strictObject({
    ...binding,
    operationId: z.uuidv4(),
    channel: z.enum(["web", "mcp"]),
    seriesId: id,
    tvdbId: id,
    operation: z.enum(["add-only", "remove-only"]),
    includeSpecials: z.boolean(),
    targets: z.array(target).min(1).max(100).refine(uniqueEpisodes),
    evidenceDigest: revision,
  })
  .refine(
    (v) => v.includeSpecials === v.targets.some((x) => x.seasonNumber === 0),
  );
export const episodeMonitoringReadBinding = z.strictObject({
  ...binding,
  seriesId: id,
  tvdbId: id,
});
export type EpisodeMonitoringIntent = z.infer<typeof episodeMonitoringIntent>;
export type EpisodeMonitoringEvidence = z.infer<typeof snapshot>;
const nativeEpisode = z.object({
  ...identity,
  tvdbId: z
    .int()
    .min(0)
    .max(2147483647)
    .transform((v) => v || null),
  seriesId: id,
  monitored: z.boolean(),
  hasFile: z.boolean(),
  episodeFileId: z
    .int()
    .min(0)
    .max(2147483647)
    .transform((v) => v || null),
});
const nativeSeries = z.object({
  id,
  tvdbId: id,
  monitored: z.boolean(),
  monitorNewItems: series.shape.monitorNewItems,
  qualityProfileId: id,
  seriesType: series.shape.seriesType,
  seasonFolder: z.boolean(),
  path: z
    .string()
    .min(1)
    .max(4096)
    .refine((v) => !/\p{C}/u.test(v)),
  seasons: z.array(z.object(season.shape)).min(1).max(128),
  tags: series.shape.tags,
});
const hash = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
function canonical(v: z.infer<typeof snapshot>) {
  return {
    ...v,
    series: {
      ...v.series,
      seasons: [...v.series.seasons].sort(
        (a, b) => a.seasonNumber - b.seasonNumber,
      ),
      tags: [...v.series.tags].sort((a, b) => a - b),
    },
    episodes: [...v.episodes].sort((a, b) => a.id - b.id),
  };
}
/** Strict canonical full-series observation shared by independent monitoring capabilities. */
export function parseEpisodeMonitoringEvidence(raw: unknown) {
  const parsed = snapshot.safeParse(raw);
  return parsed.success ? canonical(parsed.data) : null;
}
export function projectEpisodeMonitoringEvidence(
  rawBinding: unknown,
  rawSeries: unknown,
  rawEpisodes: unknown,
) {
  const b = z.strictObject(binding).safeParse(rawBinding),
    s = nativeSeries.safeParse(rawSeries),
    e = z.array(nativeEpisode).min(1).max(1500).safeParse(rawEpisodes);
  if (
    !b.success ||
    !s.success ||
    !e.success ||
    e.data.some((x) => x.seriesId !== s.data.id)
  )
    return null;
  const { path, ...values } = s.data;
  const parsed = snapshot.safeParse({
    ...b.data,
    series: { ...values, pathDigest: hash(path) },
    episodes: e.data.map((row) => ({
      id: row.id,
      tvdbId: row.tvdbId,
      seasonNumber: row.seasonNumber,
      episodeNumber: row.episodeNumber,
      monitored: row.monitored,
      hasFile: row.hasFile,
      episodeFileId: row.episodeFileId,
    })),
  });
  return parsed.success ? canonical(parsed.data) : null;
}
function sameTarget(a: z.infer<typeof target>, b: z.infer<typeof target>) {
  return (
    a.id === b.id &&
    a.tvdbId === b.tvdbId &&
    a.seasonNumber === b.seasonNumber &&
    a.episodeNumber === b.episodeNumber
  );
}
export function bindEpisodeMonitoringEvidence(
  rawIntent: unknown,
  rawEvidence: unknown,
) {
  const i = episodeMonitoringIntent.safeParse(rawIntent),
    e = snapshot.safeParse(rawEvidence);
  if (!i.success || !e.success) return null;
  const v = canonical(e.data),
    q = i.data;
  if (
    q.source !== v.source ||
    q.activationId !== v.activationId ||
    q.writeEpoch !== v.writeEpoch ||
    q.revision !== v.revision ||
    q.seriesId !== v.series.id ||
    q.tvdbId !== v.series.tvdbId ||
    (q.operation === "add-only" && !v.series.monitored)
  )
    return null;
  const wanted = [...q.targets].sort((a, b) => a.id - b.id);
  if (wanted.some((t) => !v.episodes.some((x) => sameTarget(t, x))))
    return null;
  const monitored = q.operation === "add-only";
  const changed = v.episodes.filter(
    (x) => wanted.some((t) => sameTarget(x, t)) && x.monitored !== monitored,
  );
  return {
    hash: hash([
      q.operationId,
      q.channel,
      q.operation,
      q.includeSpecials,
      wanted,
      v,
    ]),
    evidence: v,
    changed,
    monitored,
  };
}
export const nativeEpisodeMonitoringPayload = z.strictObject({
  episodeIds: z
    .array(id)
    .min(1)
    .max(100)
    .refine((v) => new Set(v).size === v.length),
  monitored: z.boolean(),
});
export function buildNativeEpisodeMonitoring(
  intent: unknown,
  evidence: unknown,
) {
  const i = episodeMonitoringIntent.safeParse(intent),
    b = bindEpisodeMonitoringEvidence(intent, evidence);
  if (!i.success || !b || b.hash !== i.data.evidenceDigest) return null;
  if (!b.changed.length) return { state: "no-change" } as const;
  return {
    state: "ready",
    payload: nativeEpisodeMonitoringPayload.parse({
      episodeIds: b.changed.map((x) => x.id),
      monitored: b.monitored,
    }),
  } as const;
}
export function projectNativeEpisodeMonitoringAcceptance(
  intent: unknown,
  evidence: unknown,
  status: number,
  raw: unknown,
) {
  const command = buildNativeEpisodeMonitoring(intent, evidence),
    b = bindEpisodeMonitoringEvidence(intent, evidence),
    reply = z.array(nativeEpisode).min(1).max(100).safeParse(raw);
  if (
    status !== 202 ||
    command?.state !== "ready" ||
    !b ||
    !reply.success ||
    !uniqueEpisodes(reply.data) ||
    reply.data.length !== b.changed.length ||
    !reply.data.every(
      (r) =>
        r.seriesId === b.evidence.series.id &&
        r.monitored === b.monitored &&
        b.changed.some(
          (x) =>
            sameTarget(x, r) &&
            x.hasFile === r.hasFile &&
            x.episodeFileId === r.episodeFileId,
        ),
    )
  )
    return { state: "unknown" } as const;
  return { state: "reported", episodeIds: command.payload.episodeIds } as const;
}
/** Only this compact commitment needs to be persisted for later GET-only
 * reconciliation. No raw library snapshot, title, path, key or file list is
 * stored. An observed matching digest does not demonstrate causal execution. */
export function expectedEpisodeMonitoringObservation(
  intent: unknown,
  before: unknown,
) {
  const command = buildNativeEpisodeMonitoring(intent, before),
    b = bindEpisodeMonitoringEvidence(intent, before);
  if (command?.state !== "ready" || !b) return null;
  const expected = {
    ...b.evidence,
    episodes: b.evidence.episodes.map((x) =>
      command.payload.episodeIds.includes(x.id)
        ? { ...x, monitored: command.payload.monitored }
        : x,
    ),
  };
  return {
    observationDigest: hash(expected),
    episodeIds: command.payload.episodeIds,
  };
}
export function matchesEpisodeMonitoringObservation(
  expectedDigest: unknown,
  observed: unknown,
) {
  const digest = revision.safeParse(expectedDigest),
    next = snapshot.safeParse(observed);
  return (
    digest.success && next.success && digest.data === hash(canonical(next.data))
  );
}
export function verifyEpisodeMonitoringObservation(
  intent: unknown,
  before: unknown,
  after: unknown,
) {
  const expected = expectedEpisodeMonitoringObservation(intent, before);
  if (
    !expected ||
    !matchesEpisodeMonitoringObservation(expected.observationDigest, after)
  )
    return { state: "unknown" } as const;
  return { state: "change-observed", episodeIds: expected.episodeIds } as const;
}
