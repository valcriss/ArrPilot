import type { WantedTarget } from "./private-business-wanted-contract";
export type Priority = "low" | "normal" | "high";
export type Exclusion = "none" | "ignored" | "deferred";
export type PreferenceSummary = {
  priority: Priority;
  exclusion: Exclusion;
  effectiveExclusion: Exclusion;
  expired: boolean;
};
export type PersonalPreference = PreferenceSummary & {
  version: number;
  untilMs: number | null;
  reason: string | null;
  updatedAtMs: number | null;
};
export type PreferenceFields = Pick<
  PersonalPreference,
  "priority" | "exclusion" | "untilMs" | "reason"
>;
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const number = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const priority = (v: unknown): v is Priority =>
  typeof v === "string" && ["low", "normal", "high"].includes(v);
const exclusion = (v: unknown): v is Exclusion =>
  typeof v === "string" && ["none", "ignored", "deferred"].includes(v);
export function sameWantedTarget(raw: unknown, target: WantedTarget): boolean {
  return (
    record(raw) &&
    Object.keys(raw).length === Object.keys(target).length &&
    Object.entries(target).every(([k, v]) => raw[k] === v)
  );
}
function summary(raw: unknown): PreferenceSummary | null {
  if (
    !record(raw) ||
    !priority(raw.priority) ||
    !exclusion(raw.exclusion) ||
    !exclusion(raw.effectiveExclusion) ||
    typeof raw.expired !== "boolean" ||
    (raw.expired
      ? raw.exclusion !== "deferred" || raw.effectiveExclusion !== "none"
      : raw.effectiveExclusion !== raw.exclusion)
  )
    return null;
  return {
    priority: raw.priority,
    exclusion: raw.exclusion,
    effectiveExclusion: raw.effectiveExclusion,
    expired: raw.expired,
  };
}
export function parseWantedPreferenceSummaries(
  raw: unknown,
  targets: readonly WantedTarget[],
): PreferenceSummary[] | null {
  if (
    !record(raw) ||
    raw.state !== "observed" ||
    !Array.isArray(raw.entries) ||
    raw.entries.length !== targets.length
  )
    return null;
  const rows: PreferenceSummary[] = [];
  for (const [i, t] of targets.entries()) {
    const entry: unknown = raw.entries[i];
    if (!record(entry) || !sameWantedTarget(entry.target, t)) return null;
    const value = summary(entry);
    if (!value) return null;
    rows.push(value);
  }
  return rows;
}
export function validPreferenceFields(
  raw: unknown,
  now = Date.now(),
): raw is PreferenceFields {
  if (
    !record(raw) ||
    !priority(raw.priority) ||
    !exclusion(raw.exclusion) ||
    (raw.reason !== null &&
      (typeof raw.reason !== "string" ||
        raw.reason.length < 1 ||
        raw.reason.length > 160 ||
        raw.reason.trim() !== raw.reason ||
        Array.from(raw.reason).some(
          (ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
        ))) ||
    (raw.exclusion === "deferred"
      ? !number(raw.untilMs, 1, 8640000000000000) || raw.untilMs <= now
      : raw.untilMs !== null)
  )
    return false;
  return true;
}
export function parsePersonalWantedPreference(
  raw: unknown,
  source: string,
  target: WantedTarget,
  expectedVersion?: number,
  expectedFields?: PreferenceFields,
) {
  if (
    !record(raw) ||
    raw.state !== (expectedVersion === undefined ? "visible" : "saved") ||
    raw.source !== source ||
    !sameWantedTarget(raw.target, target) ||
    raw.effect !== "personal-local-only" ||
    typeof raw.canEdit !== "boolean" ||
    !record(raw.preference)
  )
    return null;
  const v = raw.preference,
    s = summary(v),
    version = v.version,
    updatedAtMs = v.updatedAtMs;
  if (
    !s ||
    !number(version, 0, 2147483647) ||
    (version === 0) !== (updatedAtMs === null) ||
    (updatedAtMs !== null && !number(updatedAtMs, 1, 8640000000000000)) ||
    (version === 0 &&
      (v.priority !== "normal" ||
        v.exclusion !== "none" ||
        v.reason !== null)) ||
    !validPreferenceFields(
      v,
      typeof updatedAtMs === "number" ? updatedAtMs : 0,
    ) ||
    (expectedVersion !== undefined &&
      (version !== expectedVersion + 1 || !raw.canEdit)) ||
    (expectedFields !== undefined &&
      (v.priority !== expectedFields.priority ||
        v.exclusion !== expectedFields.exclusion ||
        v.untilMs !== expectedFields.untilMs ||
        v.reason !== expectedFields.reason))
  )
    return null;
  return {
    canEdit: raw.canEdit,
    preference: {
      ...s,
      version,
      untilMs: v.untilMs,
      reason: v.reason,
      updatedAtMs,
    },
  };
}
