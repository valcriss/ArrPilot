export type PolicyMode = "series" | "future-seasons" | "season";
export type PolicyTarget = {
  source: string;
  seriesId: number;
  tvdbId: number;
  mode: PolicyMode;
  seasonNumber?: number;
};
export type PolicyChange =
  | { kind: "series"; monitored: boolean }
  | { kind: "future-seasons"; monitorNewItems: "all" | "none" }
  | { seasonNumber: number; monitored: boolean; includeSpecials: boolean };
export type PolicyFlags = {
  seriesMonitored: boolean;
  monitorNewItems: "all" | "none";
  configuredEpisodes: number;
  effectiveEpisodes: number;
  totalEpisodes: number;
  configuredSeasons?: number;
  seasonNumber?: number;
  seasonConfigured?: boolean;
  seasonEffective?: boolean;
};
export type PolicyReview = {
  proof: string;
  before: PolicyFlags;
  after: PolicyFlags;
  change: PolicyChange;
  undoOf?: string;
};
export type PolicyReceipt = {
  operationId: string;
  beforeEnabled: boolean;
  enabled: boolean;
  state:
    | "reserved"
    | "dispatching"
    | "reported"
    | "outcome-unknown"
    | "change-observed"
    | "refused";
  createdAtMs: number;
  updatedAtMs: number;
};
export const policyRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
export const policyUuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/iu.test(
    v,
  );
const number = (v: unknown, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 0 && v <= max;
export const policyPrefix = (t: PolicyTarget) =>
  t.mode === "season" ? "season-policy" : "series-policy";
export const policyIdentity = (t: PolicyTarget) => ({
  source: t.source,
  seriesId: t.seriesId,
  tvdbId: t.tvdbId,
});
function sameIdentity(raw: Record<string, unknown>, t: PolicyTarget) {
  return (
    raw.source === t.source &&
    raw.seriesId === t.seriesId &&
    raw.tvdbId === t.tvdbId
  );
}
export function parsePolicyFlags(
  raw: unknown,
  t: PolicyTarget,
): PolicyFlags | null {
  if (
    !policyRecord(raw) ||
    typeof raw.seriesMonitored !== "boolean" ||
    (raw.monitorNewItems !== "all" && raw.monitorNewItems !== "none") ||
    !number(raw.totalEpisodes, t.mode === "season" ? 1500 : 10000) ||
    !number(raw.configuredEpisodes, raw.totalEpisodes) ||
    !number(raw.effectiveEpisodes, raw.configuredEpisodes) ||
    raw.effectiveEpisodes !== (raw.seriesMonitored ? raw.configuredEpisodes : 0)
  )
    return null;
  const base: PolicyFlags = {
    seriesMonitored: raw.seriesMonitored,
    monitorNewItems: raw.monitorNewItems,
    configuredEpisodes: raw.configuredEpisodes,
    effectiveEpisodes: raw.effectiveEpisodes,
    totalEpisodes: raw.totalEpisodes,
  };
  if (t.mode === "season") {
    if (
      raw.seasonNumber !== t.seasonNumber ||
      !number(raw.seasonNumber, 999) ||
      typeof raw.seasonConfigured !== "boolean" ||
      raw.seasonEffective !== (raw.seriesMonitored && raw.seasonConfigured)
    )
      return null;
    return {
      ...base,
      seasonNumber: raw.seasonNumber,
      seasonConfigured: raw.seasonConfigured,
      seasonEffective: raw.seasonEffective as boolean,
    };
  }
  return number(raw.configuredSeasons, 1000)
    ? { ...base, configuredSeasons: raw.configuredSeasons }
    : null;
}
export function policyEnabled(flags: PolicyFlags, t: PolicyTarget) {
  return t.mode === "series"
    ? flags.seriesMonitored
    : t.mode === "future-seasons"
      ? flags.monitorNewItems === "all"
      : flags.seasonConfigured === true;
}
export function policyChange(
  t: PolicyTarget,
  enabled: boolean,
): PolicyChange | null {
  if (t.mode === "series") return { kind: "series", monitored: enabled };
  if (t.mode === "future-seasons")
    return {
      kind: "future-seasons",
      monitorNewItems: enabled ? "all" : "none",
    };
  return number(t.seasonNumber, 999)
    ? {
        seasonNumber: t.seasonNumber,
        monitored: enabled,
        includeSpecials: t.seasonNumber === 0,
      }
    : null;
}
export function parsePolicyInspection(raw: unknown, t: PolicyTarget) {
  return policyRecord(raw) &&
    raw.state === policyPrefix(t) + "-inspection" &&
    sameIdentity(raw, t) &&
    raw.searchRequested === false &&
    (t.mode !== "season" || raw.seasonNumber === t.seasonNumber)
    ? parsePolicyFlags(raw.flags, t)
    : null;
}
function sameChange(raw: unknown, expected: PolicyChange) {
  return (
    policyRecord(raw) &&
    Object.keys(raw).length === Object.keys(expected).length &&
    Object.entries(expected).every(([k, v]) => raw[k] === v)
  );
}
export function parsePolicyReview(
  raw: unknown,
  t: PolicyTarget,
  enabled: boolean,
  inspection?: PolicyFlags,
  undoOf?: string,
): PolicyReview | null {
  const expected = policyChange(t, enabled),
    prefix = policyPrefix(t);
  if (
    !expected ||
    !policyRecord(raw) ||
    raw.state !== prefix + (undoOf ? "-undo-review" : "-review") ||
    !sameIdentity(raw, t) ||
    !sameChange(raw.change, expected) ||
    !policyUuid(raw.proof) ||
    raw.expiresInMs !== 120000 ||
    raw.authorization !== "confirmation-required" ||
    raw.searchRequested !== false ||
    raw.fileMoveRequested !== false ||
    raw.episodeFlagsChanged !== false ||
    (t.mode === "season"
      ? raw.seriesFlagChanged !== false ||
        raw.futureSeasonPolicyChanged !== false
      : raw.seasonFlagsChanged !== false) ||
    (undoOf !== undefined &&
      (raw.undoOf !== undoOf || raw.downloadCancellation !== false))
  )
    return null;
  const before = parsePolicyFlags(raw.before, t),
    after = parsePolicyFlags(raw.after, t);
  if (
    !before ||
    !after ||
    (inspection && JSON.stringify(inspection) !== JSON.stringify(before)) ||
    policyEnabled(before, t) === enabled ||
    policyEnabled(after, t) !== enabled ||
    before.configuredEpisodes !== after.configuredEpisodes ||
    before.totalEpisodes !== after.totalEpisodes ||
    before.configuredSeasons !== after.configuredSeasons ||
    (t.mode !== "series" && before.seriesMonitored !== after.seriesMonitored) ||
    (t.mode !== "future-seasons" &&
      before.monitorNewItems !== after.monitorNewItems)
  )
    return null;
  return {
    proof: raw.proof,
    before,
    after,
    change: expected,
    ...(undoOf ? { undoOf } : {}),
  };
}
export function parsePolicyReceipt(
  raw: unknown,
  t: PolicyTarget,
  operationId?: string,
): PolicyReceipt | null {
  if (
    !policyRecord(raw) ||
    !sameIdentity(raw, t) ||
    !policyUuid(raw.operationId) ||
    (operationId !== undefined && raw.operationId !== operationId) ||
    raw.channel !== "web" ||
    typeof raw.beforeEnabled !== "boolean" ||
    typeof raw.enabled !== "boolean" ||
    raw.enabled === raw.beforeEnabled ||
    raw.searchRequested !== false ||
    raw.download !== "not-verified" ||
    (t.mode === "season"
      ? raw.seasonNumber !== t.seasonNumber
      : raw.policyKind !== t.mode) ||
    !number(raw.createdAtMs, Number.MAX_SAFE_INTEGER) ||
    !number(raw.updatedAtMs, Number.MAX_SAFE_INTEGER) ||
    raw.createdAtMs < 1 ||
    raw.updatedAtMs < raw.createdAtMs ||
    ![
      "reserved",
      "dispatching",
      "reported",
      "outcome-unknown",
      "change-observed",
      "refused",
    ].includes(String(raw.state))
  )
    return null;
  return {
    operationId: raw.operationId,
    beforeEnabled: raw.beforeEnabled,
    enabled: raw.enabled,
    state: raw.state as PolicyReceipt["state"],
    createdAtMs: raw.createdAtMs,
    updatedAtMs: raw.updatedAtMs,
  };
}
