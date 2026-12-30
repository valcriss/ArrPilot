import { z } from "zod";
const positive = z.int().positive().max(2147483647);
const qualityId = z.int().min(0).max(2147483647);
const score = z.int().min(-2147483648).max(2147483647);
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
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
const query = z.strictObject({ source, profileId: positive.optional() });
type Query = z.infer<typeof query>;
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
const selected = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-requested") }),
  z.strictObject({ state: z.literal("not-observed"), profileId: positive }),
  z.strictObject({
    state: z.literal("detail-unavailable"),
    profileId: positive,
  }),
  z.strictObject({ state: z.literal("observed"), profile: selectedProfile }),
]);
const result = z.strictObject({
  state: z.literal("observed"),
  kind: z.enum(["sonarr", "radarr"]),
  observedAt: z.iso.datetime(),
  profiles: z.array(summary).max(64),
  selected,
  provenance: z.literal("source-native-profile-order"),
  compliance: z.literal("not-evaluated"),
});
type Result = z.infer<typeof result>;
export type QualityProfileDetail = z.infer<typeof selectedProfile>;
export const qualitySelectionMeta = "arrpilot/qualitySelection";
function validDetail(p: QualityProfileDetail) {
  const ids = new Set<number>(),
    groups = new Set<number>();
  for (const item of p.orderedItems) {
    if (item.kind === "group") {
      if (groups.has(item.id) || ids.has(item.id)) return false;
      groups.add(item.id);
    }
    for (const q of item.kind === "group" ? item.qualities : [item.quality]) {
      if (ids.has(q.id) || groups.has(q.id)) return false;
      ids.add(q.id);
    }
  }
  const matching = p.orderedItems.filter(
    (item) =>
      (item.kind === "group" ? item.id : item.quality.id) === p.cutoffId,
  );
  const entry = matching.length === 1 ? matching[0] : undefined;
  const expected =
    entry?.kind === "group"
      ? {
          kind: "group",
          id: entry.id,
          name: entry.name,
          allowed: entry.allowed,
        }
      : entry?.kind === "quality"
        ? {
            kind: "quality",
            id: entry.quality.id,
            name: entry.quality.name,
            allowed: entry.quality.allowed,
          }
        : { kind: "unknown", id: p.cutoffId };
  return (
    JSON.stringify(expected) === JSON.stringify(p.cutoff) &&
    (p.formatScores === null ||
      new Set(p.formatScores.map((f) => f.id)).size === p.formatScores.length)
  );
}
function matches(d: Result, q: Query) {
  if (new Set(d.profiles.map((p) => p.id)).size !== d.profiles.length)
    return false;
  const s = d.selected;
  if (q.profileId === undefined) return s.state === "not-requested";
  if (s.state === "not-requested") return false;
  const listed = d.profiles.find((p) => p.id === q.profileId);
  if (s.state === "not-observed")
    return s.profileId === q.profileId && listed === undefined;
  if (s.state === "detail-unavailable")
    return s.profileId === q.profileId && listed !== undefined;
  const p = s.profile;
  return (
    !!listed &&
    p.id === q.profileId &&
    p.name === listed.name &&
    p.cutoffId === listed.cutoffId &&
    p.upgradeAllowed === listed.upgradeAllowed &&
    validDetail(p)
  );
}
export type QualityState = {
  selection: Query | null;
  data: Result | null;
  status: "awaiting" | "loading" | "ready" | "unavailable";
  version: number;
};
export const emptyQualityState = (): QualityState => ({
  selection: null,
  data: null,
  status: "awaiting",
  version: 0,
});
export function selectQuality(state: QualityState, raw: unknown): QualityState {
  const q = query.safeParse(raw);
  return {
    selection: q.success ? q.data : null,
    data: null,
    status: q.success ? "loading" : "unavailable",
    version: state.version + 1,
  };
}
export function rejectQuality(
  state: QualityState,
  version = state.version,
): QualityState {
  return version === state.version
    ? { ...state, data: null, status: "unavailable" }
    : state;
}
export function acceptQuality(
  state: QualityState,
  raw: unknown,
  version = state.version,
): QualityState {
  if (version !== state.version) return state;
  if (
    !state.selection ||
    !raw ||
    typeof raw !== "object" ||
    !("structuredContent" in raw) ||
    !("_meta" in raw) ||
    !raw._meta ||
    typeof raw._meta !== "object" ||
    !(qualitySelectionMeta in raw._meta) ||
    ("isError" in raw && raw.isError !== false && raw.isError !== undefined)
  )
    return rejectQuality(state);
  const selected = query.safeParse(raw._meta[qualitySelectionMeta]),
    data = result.safeParse(raw.structuredContent);
  return selected.success &&
    selected.data.source === state.selection.source &&
    selected.data.profileId === state.selection.profileId &&
    data.success &&
    matches(data.data, state.selection)
    ? { ...state, data: data.data, status: "ready" }
    : rejectQuality(state);
}
export type QualityAction =
  "refresh" | "back" | { kind: "select"; profileId: number };
export function nextQualitySelection(
  state: QualityState,
  action: QualityAction,
): Query | null {
  const q = state.selection;
  if (!q || state.status === "loading" || state.status === "awaiting")
    return null;
  if (action === "refresh") return { ...q };
  if (action === "back")
    return q.profileId === undefined ? null : { source: q.source };
  if (
    action.kind !== "select" ||
    state.status !== "ready" ||
    !state.data?.profiles.some((p) => p.id === action.profileId)
  )
    return null;
  return { source: q.source, profileId: action.profileId };
}
