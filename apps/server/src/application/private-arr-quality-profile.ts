import { z } from "zod";
const positive = z.int().positive().max(2_147_483_647);
const qualityId = z.int().min(0).max(2_147_483_647);
const score = z.int().min(-2_147_483_648).max(2_147_483_647);
const safeLabel = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine(
    (value) =>
      !Array.from(value).some((ch) => {
        const code = ch.charCodeAt(0);
        return code < 32 || code === 127 || "<>\\".includes(ch);
      }) &&
      !/^(?:\/|[A-Za-z]:|[a-z][a-z0-9+.-]*:\/\/)/iu.test(value) &&
      !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(value),
  );
export const privateQualityProfileInput = z.strictObject({
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  profileId: positive.optional(),
});
export type PrivateQualityProfileInput = z.infer<
  typeof privateQualityProfileInput
>;
const summary = z.strictObject({
  id: positive,
  name: safeLabel,
  upgradeAllowed: z.boolean(),
  cutoffId: qualityId,
});
const quality = z.strictObject({
  id: qualityId,
  name: safeLabel,
  allowed: z.boolean(),
});
const rank = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("quality"), quality }),
  z.strictObject({
    kind: z.literal("group"),
    id: positive,
    name: safeLabel,
    allowed: z.boolean(),
    qualities: z.array(quality).min(1).max(80),
  }),
]);
const format = z.strictObject({ id: positive, name: safeLabel, score });
const cutoff = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("quality"),
    id: qualityId,
    name: safeLabel,
    allowed: z.boolean(),
  }),
  z.strictObject({
    kind: z.literal("group"),
    id: positive,
    name: safeLabel,
    allowed: z.boolean(),
  }),
  z.strictObject({ kind: z.literal("unknown"), id: qualityId }),
]);
const selectedProfile = summary.extend({
  cutoff,
  orderedItems: z.array(rank).max(80),
  formatScores: z.array(format).max(128).nullable(),
  minFormatScore: score.nullable(),
  cutoffFormatScore: score.nullable(),
  minUpgradeFormatScore: score.nullable(),
});
type SelectedProfile = z.infer<typeof selectedProfile>;
const selected = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-requested") }),
  z.strictObject({ state: z.literal("not-observed"), profileId: positive }),
  z.strictObject({
    state: z.literal("detail-unavailable"),
    profileId: positive,
  }),
  z.strictObject({ state: z.literal("observed"), profile: selectedProfile }),
]);
export const privateQualityProfileOutput = z
  .discriminatedUnion("state", [
    z.strictObject({ state: z.literal("unavailable") }),
    z.strictObject({
      state: z.literal("observed"),
      kind: z.enum(["sonarr", "radarr"]),
      observedAt: z.iso.datetime(),
      profiles: z.array(summary).max(64),
      selected,
      provenance: z.literal("source-native-profile-order"),
      compliance: z.literal("not-evaluated"),
    }),
  ])
  .refine((value) => {
    if (value.state === "unavailable") return true;
    if (new Set(value.profiles.map((p) => p.id)).size !== value.profiles.length)
      return false;
    const selection = value.selected;
    if (selection.state === "not-requested") return true;
    if (selection.state === "not-observed")
      return !value.profiles.some((p) => p.id === selection.profileId);
    if (selection.state === "detail-unavailable")
      return value.profiles.some((p) => p.id === selection.profileId);
    const p = selection.profile;
    const listed = value.profiles.find((row) => row.id === p.id);
    if (
      !listed ||
      listed.name !== p.name ||
      listed.cutoffId !== p.cutoffId ||
      listed.upgradeAllowed !== p.upgradeAllowed
    )
      return false;
    return (
      validItems(p.orderedItems) &&
      JSON.stringify(resolveCutoff(p.cutoffId, p.orderedItems)) ===
        JSON.stringify(p.cutoff) &&
      (p.formatScores === null ||
        new Set(p.formatScores.map((f) => f.id)).size === p.formatScores.length)
    );
  });
export type PrivateQualityProfileOutput = z.infer<
  typeof privateQualityProfileOutput
>;

const nativeSummary = z.object({
  id: positive,
  name: safeLabel,
  upgradeAllowed: z.boolean(),
  cutoff: qualityId,
});
const nativeQuality = z.object({ id: qualityId, name: safeLabel });
const nativeItem = z.object({
  id: qualityId.optional(),
  name: z.unknown().optional(),
  quality: nativeQuality.nullable().optional(),
  allowed: z.boolean(),
  items: z.array(z.unknown()).max(80),
});
const nativeFormat = z.object({ format: positive, name: safeLabel, score });
function qualityLeaf(raw: unknown) {
  const item = nativeItem.safeParse(raw);
  if (!item.success || !item.data.quality || item.data.items.length !== 0)
    return null;
  return { ...item.data.quality, allowed: item.data.allowed };
}
function validItems(items: z.infer<typeof rank>[]) {
  const ids = new Set<number>(),
    groups = new Set<number>();
  for (const item of items) {
    if (item.kind === "group") {
      if (groups.has(item.id) || ids.has(item.id)) return false;
      groups.add(item.id);
    }
    for (const q of item.kind === "group" ? item.qualities : [item.quality]) {
      if (ids.has(q.id) || groups.has(q.id)) return false;
      ids.add(q.id);
    }
  }
  return true;
}
function resolveCutoff(
  id: number,
  items: z.infer<typeof rank>[],
): z.infer<typeof cutoff> {
  const matching = items.filter((item) =>
    item.kind === "group" ? item.id === id : item.quality.id === id,
  );
  if (matching.length !== 1) return { kind: "unknown", id };
  const entry = matching[0]!;
  return entry.kind === "group"
    ? { kind: "group", id, name: entry.name, allowed: entry.allowed }
    : {
        kind: "quality",
        id,
        name: entry.quality.name,
        allowed: entry.quality.allowed,
      };
}
function projectDetail(
  raw: unknown,
  base: z.infer<typeof summary>,
): SelectedProfile | null {
  const detail = z
    .object({
      items: z.array(z.unknown()).max(80),
      formatItems: z.unknown().optional(),
      minFormatScore: score.nullable().catch(null),
      cutoffFormatScore: score.nullable().catch(null),
      minUpgradeFormatScore: score.nullable().catch(null),
    })
    .safeParse(raw);
  if (!detail.success) return null;
  const ordered: z.infer<typeof rank>[] = [];
  for (const rawItem of detail.data.items) {
    const item = nativeItem.safeParse(rawItem);
    if (!item.success) return null;
    const i = item.data;
    if (i.items.length === 0) {
      const leaf = qualityLeaf(rawItem);
      if (!leaf) return null;
      ordered.push({ kind: "quality", quality: leaf });
    } else {
      const name = safeLabel.safeParse(i.name);
      if (!i.id || !name.success || i.quality) return null;
      const qualities = i.items.map(qualityLeaf);
      if (qualities.some((q) => q === null)) return null;
      ordered.push({
        kind: "group",
        id: i.id,
        name: name.data,
        allowed: i.allowed,
        qualities: qualities.filter((q) => q !== null),
      });
    }
  }
  if (!validItems(ordered)) return null;
  const formats = z
    .array(nativeFormat)
    .max(128)
    .safeParse(detail.data.formatItems);
  const points =
    formats.success &&
    new Set(formats.data.map((f) => f.format)).size === formats.data.length
      ? formats.data.map((f) => ({
          id: f.format,
          name: f.name,
          score: f.score,
        }))
      : null;
  return {
    ...base,
    cutoff: resolveCutoff(base.cutoffId, ordered),
    orderedItems: ordered,
    formatScores: points,
    minFormatScore: detail.data.minFormatScore,
    cutoffFormatScore: detail.data.cutoffFormatScore,
    minUpgradeFormatScore: detail.data.minUpgradeFormatScore,
  };
}
export function matchesPrivateQualityProfile(
  value: PrivateQualityProfileOutput,
  request: PrivateQualityProfileInput,
) {
  if (value.state === "unavailable") return true;
  const s = value.selected;
  return request.profileId === undefined
    ? s.state === "not-requested"
    : s.state === "observed"
      ? s.profile.id === request.profileId
      : s.state !== "not-requested" && s.profileId === request.profileId;
}
/** Native profile order is descriptive only; no quality ranking or compliance is inferred. */
export function projectPrivateQualityProfiles(
  kind: "Sonarr" | "Radarr",
  request: PrivateQualityProfileInput,
  raw: unknown,
  now = new Date(),
): PrivateQualityProfileOutput {
  const unavailable = { state: "unavailable" } as const;
  if (
    !privateQualityProfileInput.safeParse(request).success ||
    !Array.isArray(raw) ||
    raw.length > 64
  )
    return unavailable;
  const profiles: z.infer<typeof summary>[] = [];
  let picked: z.infer<typeof selected> = { state: "not-requested" };
  for (const value of raw) {
    const n = nativeSummary.safeParse(value);
    if (!n.success || profiles.some((p) => p.id === n.data.id))
      return unavailable;
    const base = {
      id: n.data.id,
      name: n.data.name,
      upgradeAllowed: n.data.upgradeAllowed,
      cutoffId: n.data.cutoff,
    };
    profiles.push(base);
    if (base.id === request.profileId) {
      const detail = projectDetail(value, base);
      picked = detail
        ? { state: "observed", profile: detail }
        : { state: "detail-unavailable", profileId: base.id };
    }
  }
  if (request.profileId !== undefined && picked.state === "not-requested")
    picked = { state: "not-observed", profileId: request.profileId };
  const output = privateQualityProfileOutput.safeParse({
    state: "observed",
    kind: kind === "Sonarr" ? "sonarr" : "radarr",
    observedAt: now.toISOString(),
    profiles,
    selected: picked,
    provenance: "source-native-profile-order",
    compliance: "not-evaluated",
  });
  return output.success ? output.data : unavailable;
}
