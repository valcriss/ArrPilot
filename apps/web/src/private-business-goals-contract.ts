export const criteria = [
  "declared-file",
  "configured-quality-cutoff",
  "configured-quality-and-format-target",
] as const;
export type Criterion = (typeof criteria)[number];
export type FilmTarget = {
  source: string;
  target: { kind: "film"; movieId: number; tmdbId: number };
};
export type GoalProgress = {
  evaluatedAt: string;
  total: number;
  met: number;
  notMet: number;
  unknown: number;
  profileChanged: number;
};
export type Goal = {
  id: string;
  status: "active" | "paused";
  canEdit: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  criterion: Criterion;
  dueOn: string | null;
  targets: [FilmTarget, ...FilmTarget[]];
  progress: GoalProgress | null;
  recommendation:
    | "review-profile"
    | "paused"
    | "evaluate"
    | "verify-unknown"
    | "inspect-unmet"
    | "observed-met";
};
export type GoalList = {
  state: "listed";
  page: number;
  total: number;
  canEdit: boolean;
  goals: Goal[];
};
const rec = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const exact = (v: Record<string, unknown>, keys: string[]) =>
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k));
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const id = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/u.test(v);
const timestamp = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;
export const due = (v: unknown): v is string | null =>
  v === null ||
  (typeof v === "string" &&
    /^\d{4}-\d{2}-\d{2}$/u.test(v) &&
    Number.isFinite(Date.parse(v)) &&
    new Date(v).toISOString().slice(0, 10) === v);
export function parseGoal(
  raw: unknown,
  source: string,
  maxTargets = 1,
): Goal | null {
  if (
    !rec(raw) ||
    !exact(raw, [
      "id",
      "status",
      "canEdit",
      "version",
      "createdAt",
      "updatedAt",
      "criterion",
      "dueOn",
      "targets",
      "progress",
      "recommendation",
      "basis",
      "diskEvidence",
      "actionability",
    ]) ||
    !id(raw.id) ||
    (raw.status !== "active" && raw.status !== "paused") ||
    typeof raw.canEdit !== "boolean" ||
    !int(raw.version, 1, 2147483647) ||
    !timestamp(raw.createdAt) ||
    !timestamp(raw.updatedAt) ||
    raw.updatedAt < raw.createdAt ||
    !criteria.includes(raw.criterion as Criterion) ||
    !due(raw.dueOn) ||
    !Array.isArray(raw.targets) ||
    !int(maxTargets, 1, 10) ||
    raw.targets.length < 1 ||
    raw.targets.length > maxTargets ||
    raw.basis !== "exact-selected-targets-native-declarations" ||
    raw.diskEvidence !== "not-checked" ||
    raw.actionability !== "not-established"
  )
    return null;
  const targets: FilmTarget[] = [],
    nativeIds = new Set<number>(),
    canonicalIds = new Set<number>();
  for (const row of raw.targets as unknown[]) {
    if (
      !rec(row) ||
      !exact(row, ["source", "target"]) ||
      row.source !== source ||
      !rec(row.target) ||
      !exact(row.target, ["kind", "movieId", "tmdbId"]) ||
      row.target.kind !== "film" ||
      !int(row.target.movieId, 1, 2147483647) ||
      !int(row.target.tmdbId, 1, 2147483647) ||
      nativeIds.has(row.target.movieId) ||
      canonicalIds.has(row.target.tmdbId)
    )
      return null;
    nativeIds.add(row.target.movieId);
    canonicalIds.add(row.target.tmdbId);
    targets.push({
      source,
      target: {
        kind: "film",
        movieId: row.target.movieId,
        tmdbId: row.target.tmdbId,
      },
    });
  }
  let progress: GoalProgress | null = null;
  if (raw.progress !== null) {
    const p = raw.progress;
    if (
      !rec(p) ||
      !exact(p, [
        "evaluatedAt",
        "total",
        "met",
        "notMet",
        "unknown",
        "profileChanged",
      ]) ||
      !timestamp(p.evaluatedAt) ||
      p.evaluatedAt < raw.createdAt ||
      p.total !== targets.length ||
      !int(p.met, 0, targets.length) ||
      !int(p.notMet, 0, targets.length) ||
      !int(p.unknown, 0, targets.length) ||
      !int(p.profileChanged, 0, targets.length) ||
      p.met + p.notMet + p.unknown + p.profileChanged !== targets.length
    )
      return null;
    progress = {
      evaluatedAt: p.evaluatedAt,
      total: targets.length,
      met: p.met,
      notMet: p.notMet,
      unknown: p.unknown,
      profileChanged: p.profileChanged,
    };
  }
  const recommendation = progress?.profileChanged
    ? "review-profile"
    : raw.status === "paused"
      ? "paused"
      : !progress
        ? "evaluate"
        : progress.unknown
          ? "verify-unknown"
          : progress.notMet
            ? "inspect-unmet"
            : "observed-met";
  if (raw.recommendation !== recommendation) return null;
  return {
    id: raw.id,
    status: raw.status,
    canEdit: raw.canEdit,
    version: raw.version,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    criterion: raw.criterion as Criterion,
    dueOn: raw.dueOn,
    targets: targets as [FilmTarget, ...FilmTarget[]],
    progress,
    recommendation,
  };
}
function envelope(raw: unknown) {
  return rec(raw) &&
    exact(raw, ["state", "result"]) &&
    raw.state === "quality-goal" &&
    rec(raw.result)
    ? raw.result
    : null;
}
export function parseGoalList(
  raw: unknown,
  source: string,
  page: number,
  maxTargets = 1,
): GoalList | null {
  const r = envelope(raw);
  if (
    !r ||
    !exact(r, ["state", "page", "total", "canEdit", "goals"]) ||
    r.state !== "listed" ||
    r.page !== page ||
    !int(r.total, 0, 100) ||
    typeof r.canEdit !== "boolean" ||
    !Array.isArray(r.goals) ||
    r.goals.length !== Math.min(20, Math.max(0, r.total - (page - 1) * 20))
  )
    return null;
  const goals = r.goals.map((g) => parseGoal(g, source, maxTargets));
  if (
    goals.some((g) => !g) ||
    new Set(goals.map((g) => g?.id)).size !== goals.length
  )
    return null;
  return {
    state: "listed",
    page,
    total: r.total,
    canEdit: r.canEdit,
    goals: goals as Goal[],
  };
}
export function parseGoalVisible(
  raw: unknown,
  source: string,
  goalId: string,
  version?: number,
  maxTargets = 1,
): Goal | null {
  const r = envelope(raw);
  if (!r || !exact(r, ["state", "goal"]) || r.state !== "visible") return null;
  const g = parseGoal(r.goal, source, maxTargets);
  return g &&
    g.id === goalId &&
    (version === undefined || g.version === version)
    ? g
    : null;
}
export function parseGoalCreated(raw: unknown): string | null {
  const r = envelope(raw);
  return r &&
    exact(r, ["state", "goalId", "version"]) &&
    r.state === "created" &&
    id(r.goalId) &&
    r.version === 1
    ? r.goalId
    : null;
}
export function parseGoalManage(
  raw: unknown,
  goalId: string,
  version: number,
  action: "pause" | "resume" | "delete",
) {
  const r = envelope(raw);
  return (
    !!r &&
    exact(r, ["state", "id", "version"]) &&
    r.id === goalId &&
    r.state === (action === "delete" ? "deleted" : "updated") &&
    r.version === (action === "delete" ? version : version + 1)
  );
}

export type GoalScheduleView = {
  version: number;
  definitionVersion: number;
  intervalDays: 1 | 7;
  status: "enabled" | "disabled" | "suspended";
  reason: string;
  nextDueAtMs: number | null;
};
export function parseGoalSchedule(
  raw: unknown,
  goalId: string,
  expected: "schedule" | "configured",
  definitionVersion: number,
): { runnerAvailable: boolean; schedule: GoalScheduleView | null } | null {
  if (
    !rec(raw) ||
    !exact(raw, ["state", "result"]) ||
    raw.state !== "quality-goal" ||
    !rec(raw.result)
  )
    return null;
  const r = raw.result;
  if (
    !exact(r, ["state", "goalId", "runnerAvailable", "schedule"]) ||
    r.state !== expected ||
    r.goalId !== goalId ||
    typeof r.runnerAvailable !== "boolean"
  )
    return null;
  if (r.schedule === null)
    return expected === "schedule"
      ? { runnerAvailable: r.runnerAvailable, schedule: null }
      : null;
  const s = r.schedule;
  if (
    !rec(s) ||
    !exact(s, [
      "version",
      "definitionVersion",
      "intervalDays",
      "status",
      "reason",
      "nextDueAtMs",
    ]) ||
    !int(s.version, 1, 2147483647) ||
    !int(s.definitionVersion, 1, 2147483647) ||
    s.definitionVersion > definitionVersion ||
    (expected === "configured" && s.definitionVersion !== definitionVersion) ||
    (s.intervalDays !== 1 && s.intervalDays !== 7) ||
    !["enabled", "disabled", "suspended"].includes(String(s.status)) ||
    ![
      "configured",
      "disabled",
      "authority-changed",
      "goal-changed",
      "profile-changed",
      "restored",
      "interrupted",
    ].includes(String(s.reason)) ||
    (s.status === "enabled"
      ? !int(s.nextDueAtMs, 1, 8640000000000000)
      : s.nextDueAtMs !== null)
  )
    return null;
  return {
    runnerAvailable: r.runnerAvailable,
    schedule: {
      version: s.version,
      definitionVersion: s.definitionVersion,
      intervalDays: s.intervalDays,
      status: s.status as GoalScheduleView["status"],
      reason: String(s.reason),
      nextDueAtMs: s.nextDueAtMs as number | null,
    },
  };
}
export function parseGoalNoticePreference(
  raw: unknown,
  goalId: string,
): { mode: "none" | "internal"; version: number } | null {
  if (
    !rec(raw) ||
    raw.state !== "quality-goal" ||
    !rec(raw.result) ||
    raw.result.state !== "preference" ||
    raw.result.goalId !== goalId ||
    !rec(raw.result.preference) ||
    !int(raw.result.preference.version, 0, 2147483647) ||
    (raw.result.preference.mode !== "none" &&
      raw.result.preference.mode !== "internal")
  )
    return null;
  return {
    mode: raw.result.preference.mode,
    version: raw.result.preference.version,
  };
}
export type GoalNoticeRow = {
  id: string;
  goalId: string;
  definitionVersion: number;
  code: "goal-met" | "profile-changed" | "group-changed";
  observedAtMs: number;
  readAtMs: number | null;
};
export function parseGoalNotices(
  raw: unknown,
  page: number,
): { total: number; unread: number; notices: GoalNoticeRow[] } | null {
  if (!rec(raw) || raw.state !== "quality-goal" || !rec(raw.result))
    return null;
  const r = raw.result;
  if (
    r.state !== "notices" ||
    r.page !== page ||
    !int(r.total, 0, 500) ||
    !int(r.unread, 0, 500) ||
    !Array.isArray(r.notices) ||
    r.notices.length !== Math.min(20, Math.max(0, r.total - (page - 1) * 20))
  )
    return null;
  const notices: GoalNoticeRow[] = [];
  for (const n of r.notices) {
    if (
      !rec(n) ||
      !id(n.id) ||
      !id(n.goalId) ||
      !int(n.definitionVersion, 1, 2147483647) ||
      !["goal-met", "profile-changed", "group-changed"].includes(
        String(n.code),
      ) ||
      !int(n.observedAtMs, 1, 8640000000000000) ||
      (n.readAtMs !== null &&
        !int(n.readAtMs, n.observedAtMs, 8640000000000000)) ||
      notices.some((x) => x.id === n.id)
    )
      return null;
    notices.push({
      id: n.id,
      goalId: n.goalId,
      definitionVersion: n.definitionVersion,
      code: n.code as GoalNoticeRow["code"],
      observedAtMs: n.observedAtMs,
      readAtMs: n.readAtMs as number | null,
    });
  }
  return { total: r.total, unread: r.unread, notices };
}
