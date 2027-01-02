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
export type NamedFilmReference =
  | { kind: "radarr-instance"; source: string }
  | {
      kind: "radarr-collection";
      source: string;
      collectionId: number;
      tmdbId: number;
    }
  | { kind: "radarr-personal-list"; source: string; listId: string };
export type NamedFilmGroup = {
  reference: NamedFilmReference;
  state: "reviewed" | "review-required";
  checkedAtMs: number;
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
  group?: NamedFilmGroup;
  recommendation:
    | "review-membership"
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
export function parseNamedFilmReference(
  raw: unknown,
  source: string,
): NamedFilmReference | null {
  if (!rec(raw) || raw.source !== source) return null;
  if (raw.kind === "radarr-instance" && exact(raw, ["kind", "source"]))
    return { kind: raw.kind, source };
  if (
    raw.kind === "radarr-collection" &&
    exact(raw, ["kind", "source", "collectionId", "tmdbId"]) &&
    int(raw.collectionId, 1, 2147483647) &&
    int(raw.tmdbId, 1, 2147483647)
  )
    return {
      kind: raw.kind,
      source,
      collectionId: raw.collectionId,
      tmdbId: raw.tmdbId,
    };
  if (
    raw.kind === "radarr-personal-list" &&
    exact(raw, ["kind", "source", "listId"]) &&
    typeof raw.listId === "string" &&
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(
      raw.listId,
    )
  )
    return { kind: raw.kind, source, listId: raw.listId };
  return null;
}
function parseNamedFilmGroup(
  raw: unknown,
  source: string,
): NamedFilmGroup | null {
  if (
    !rec(raw) ||
    !exact(raw, ["reference", "state", "checkedAtMs"]) ||
    (raw.state !== "reviewed" && raw.state !== "review-required") ||
    !int(raw.checkedAtMs, 1, Number.MAX_SAFE_INTEGER)
  )
    return null;
  const reference = parseNamedFilmReference(raw.reference, source);
  return reference
    ? { reference, state: raw.state, checkedAtMs: raw.checkedAtMs }
    : null;
}
export function parseNamedFilmPreview(
  raw: unknown,
  expected: NamedFilmReference,
): { reference: NamedFilmReference; targets: FilmTarget[] } | null {
  const r = envelope(raw);
  if (
    !r ||
    !exact(r, ["state", "reference", "targets", "knownCount"]) ||
    r.state !== "observed" ||
    !Array.isArray(r.targets) ||
    !int(r.knownCount, 1, 25) ||
    r.knownCount !== r.targets.length
  )
    return null;
  const reference = parseNamedFilmReference(r.reference, expected.source);
  if (!reference || JSON.stringify(reference) !== JSON.stringify(expected))
    return null;
  const targets: FilmTarget[] = [],
    native = new Set<number>(),
    canon = new Set<number>();
  for (const row of r.targets as unknown[]) {
    if (
      !rec(row) ||
      !exact(row, ["source", "target"]) ||
      row.source !== reference.source ||
      !rec(row.target) ||
      !exact(row.target, ["kind", "movieId", "tmdbId"]) ||
      row.target.kind !== "film" ||
      !int(row.target.movieId, 1, 2147483647) ||
      !int(row.target.tmdbId, 1, 2147483647) ||
      native.has(row.target.movieId) ||
      canon.has(row.target.tmdbId)
    )
      return null;
    native.add(row.target.movieId);
    canon.add(row.target.tmdbId);
    targets.push({
      source: reference.source,
      target: {
        kind: "film",
        movieId: row.target.movieId,
        tmdbId: row.target.tmdbId,
      },
    });
  }
  return { reference, targets };
}
export function parseGoal(
  raw: unknown,
  source: string,
  maxTargets = 1,
  allowNamedFilmReferences = false,
): Goal | null {
  const hasGroup = rec(raw) && Object.hasOwn(raw, "group");
  const group =
    hasGroup && rec(raw) && allowNamedFilmReferences
      ? parseNamedFilmGroup(raw.group, source)
      : null;
  if (
    (hasGroup && !group) ||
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
      ...(group ? ["group"] : []),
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
    raw.targets.length > (group ? 25 : maxTargets) ||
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
  const recommendation =
    group?.state === "review-required"
      ? "review-membership"
      : progress?.profileChanged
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
    ...(group ? { group } : {}),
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
  allowNamedFilmReferences = false,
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
  const goals = r.goals.map((g) =>
    parseGoal(g, source, maxTargets, allowNamedFilmReferences),
  );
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
  allowNamedFilmReferences = false,
): Goal | null {
  const r = envelope(raw);
  if (!r || !exact(r, ["state", "goal"]) || r.state !== "visible") return null;
  const g = parseGoal(r.goal, source, maxTargets, allowNamedFilmReferences);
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

/** Production named Sonarr goals are separate from exact film selections.
 * Do not interpret an incomplete membership sample as a goal denominator. */
export type SeriesGoalSingleReference = {
  kind: "sonarr-series";
  source: string;
  seriesId: number;
  tvdbId: number;
};
export type SeriesGoalAggregateRequest =
  | { kind: "sonarr-instance"; source: string }
  | { kind: "sonarr-personal-list"; source: string; listId: string };
export type SeriesGoalReference =
  | SeriesGoalSingleReference
  | (SeriesGoalAggregateRequest & {
      series: { seriesId: number; tvdbId: number }[];
    });
export type SeriesGoalTarget = {
  source: string;
  target: {
    kind: "episode";
    seriesId: number;
    episodeId: number;
    seasonNumber: number;
    episodeNumber: number;
  };
};
export type SeriesGoal = Omit<Goal, "targets" | "recommendation" | "group"> & {
  targets: SeriesGoalTarget[];
  recommendation: Goal["recommendation"] | "review-membership";
  group: {
    reference: SeriesGoalReference;
    state: "reviewed" | "review-required";
    checkedAtMs: number;
  };
};
function parseSeriesReference(
  raw: unknown,
  source: string,
): SeriesGoalReference | null {
  if (!rec(raw) || raw.source !== source) return null;
  if (raw.kind === "sonarr-series") {
    if (
      !exact(raw, ["kind", "source", "seriesId", "tvdbId"]) ||
      !int(raw.seriesId, 1, 2147483647) ||
      !int(raw.tvdbId, 1, 2147483647)
    )
      return null;
    return {
      kind: raw.kind,
      source,
      seriesId: raw.seriesId,
      tvdbId: raw.tvdbId,
    };
  }
  if (raw.kind !== "sonarr-instance" && raw.kind !== "sonarr-personal-list")
    return null;
  if (
    !exact(
      raw,
      raw.kind === "sonarr-instance"
        ? ["kind", "source", "series"]
        : ["kind", "source", "listId", "series"],
    ) ||
    (raw.kind === "sonarr-personal-list" && !id(raw.listId)) ||
    !Array.isArray(raw.series) ||
    raw.series.length < 1 ||
    raw.series.length > 25
  )
    return null;
  const series: { seriesId: number; tvdbId: number }[] = [],
    ids = new Set<number>();
  for (const entry of raw.series as unknown[]) {
    if (
      !rec(entry) ||
      !exact(entry, ["seriesId", "tvdbId"]) ||
      !int(entry.seriesId, 1, 2147483647) ||
      !int(entry.tvdbId, 1, 2147483647) ||
      ids.has(entry.tvdbId) ||
      (series.length > 0 &&
        series[series.length - 1]!.seriesId >= entry.seriesId)
    )
      return null;
    ids.add(entry.tvdbId);
    series.push({ seriesId: entry.seriesId, tvdbId: entry.tvdbId });
  }
  return raw.kind === "sonarr-instance"
    ? { kind: raw.kind, source, series }
    : { kind: raw.kind, source, listId: raw.listId as string, series };
}
function parseSeriesTargets(
  raw: unknown,
  ref: SeriesGoalReference,
): SeriesGoalTarget[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 25) return null;
  const seriesIds = new Set(
    ref.kind === "sonarr-series"
      ? [ref.seriesId]
      : ref.series.map((s) => s.seriesId),
  );
  const ids = new Set<number>(),
    positions = new Set<string>(),
    targets: SeriesGoalTarget[] = [];
  for (const row of raw as unknown[]) {
    if (
      !rec(row) ||
      !exact(row, ["source", "target"]) ||
      row.source !== ref.source ||
      !rec(row.target) ||
      !exact(row.target, [
        "kind",
        "seriesId",
        "episodeId",
        "seasonNumber",
        "episodeNumber",
      ]) ||
      row.target.kind !== "episode" ||
      !int(row.target.seriesId, 1, 2147483647) ||
      !seriesIds.has(row.target.seriesId) ||
      !int(row.target.episodeId, 1, 2147483647) ||
      !int(row.target.seasonNumber, 0, 2147483647) ||
      !int(row.target.episodeNumber, 1, 2147483647)
    )
      return null;
    const pos = `${row.target.seriesId}:${row.target.seasonNumber}:${row.target.episodeNumber}`;
    if (ids.has(row.target.episodeId) || positions.has(pos)) return null;
    ids.add(row.target.episodeId);
    positions.add(pos);
    targets.push({
      source: ref.source,
      target: {
        kind: "episode",
        seriesId: row.target.seriesId,
        episodeId: row.target.episodeId,
        seasonNumber: row.target.seasonNumber,
        episodeNumber: row.target.episodeNumber,
      },
    });
  }
  return targets;
}
export function parseSeriesGoalPreview(
  raw: unknown,
  expected: SeriesGoalReference | SeriesGoalAggregateRequest,
): { reference: SeriesGoalReference; targets: SeriesGoalTarget[] } | null {
  const r = envelope(raw);
  if (
    !r ||
    r.state !== "observed" ||
    !exact(r, ["state", "reference", "targets", "knownCount"])
  )
    return null;
  const reference = parseSeriesReference(r.reference, expected.source);
  if (
    !reference ||
    reference.kind !== expected.kind ||
    (expected.kind === "sonarr-series" &&
      (reference.kind !== "sonarr-series" ||
        reference.seriesId !== expected.seriesId ||
        reference.tvdbId !== expected.tvdbId)) ||
    (expected.kind === "sonarr-personal-list" &&
      (reference.kind !== "sonarr-personal-list" ||
        reference.listId !== expected.listId)) ||
    ("series" in expected &&
      (reference.kind === "sonarr-series" ||
        JSON.stringify(reference.series) !== JSON.stringify(expected.series)))
  )
    return null;
  const targets = parseSeriesTargets(r.targets, reference);
  return targets && r.knownCount === targets.length
    ? { reference, targets }
    : null;
}
export function parseSeriesGoal(
  raw: unknown,
  source: string,
  aggregate = false,
): SeriesGoal | null {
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
      "group",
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
    raw.basis !== "exact-selected-targets-native-declarations" ||
    raw.diskEvidence !== "not-checked" ||
    raw.actionability !== "not-established" ||
    !rec(raw.group) ||
    !exact(raw.group, ["reference", "state", "checkedAtMs"]) ||
    (raw.group.state !== "reviewed" && raw.group.state !== "review-required") ||
    !int(raw.group.checkedAtMs, 1, Number.MAX_SAFE_INTEGER)
  )
    return null;
  const reference = parseSeriesReference(raw.group.reference, source);
  if (!reference || (!aggregate && reference.kind !== "sonarr-series"))
    return null;
  const targets = parseSeriesTargets(raw.targets, reference);
  if (!targets) return null;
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
  const recommendation =
    raw.group.state === "review-required"
      ? "review-membership"
      : progress?.profileChanged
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
    targets,
    progress,
    recommendation,
    group: {
      reference,
      state: raw.group.state,
      checkedAtMs: raw.group.checkedAtMs,
    },
  };
}
export function parseSeriesGoalList(
  raw: unknown,
  source: string,
  page: number,
  aggregate = false,
): { page: number; total: number; goals: SeriesGoal[] } | null {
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
  const goals = r.goals.map((g) => parseSeriesGoal(g, source, aggregate));
  if (
    goals.some((g) => !g) ||
    new Set(goals.map((g) => g?.id)).size !== goals.length
  )
    return null;
  return { page, total: r.total, goals: goals as SeriesGoal[] };
}
export function parseSeriesGoalVisible(
  raw: unknown,
  source: string,
  goalId: string,
  version: number,
  aggregate = false,
): SeriesGoal | null {
  const r = envelope(raw);
  if (!r || !exact(r, ["state", "goal"]) || r.state !== "visible") return null;
  const g = parseSeriesGoal(r.goal, source, aggregate);
  return g && g.id === goalId && g.version === version ? g : null;
}

/** A bounded native collection catalogue is only a discovery surface. The
 * creation preview still independently verifies every exact registered film. */
export function parseNamedFilmCollections(
  raw: unknown,
  source: string,
):
  | {
      nativeId: number;
      tmdbId: number;
      title: string;
      knownMemberCount: number;
      registeredCount: number;
    }[]
  | null {
  // The trusted Web review route returns the result body directly.
  if (!rec(raw)) return null;
  const r = raw;
  if (
    !exact(r, [
      "state",
      "source",
      "observedAtMs",
      "version",
      "catalogueScope",
      "fileEvidence",
      "collections",
    ]) ||
    r.state !== "known" ||
    r.source !== source ||
    !int(r.observedAtMs, 1, Number.MAX_SAFE_INTEGER) ||
    r.version !== "7.0.3.10918" ||
    r.catalogueScope !== "known-by-this-radarr" ||
    r.fileEvidence !== "not-checked" ||
    !Array.isArray(r.collections) ||
    r.collections.length > 100
  )
    return null;
  const rows = [],
    native = new Set<number>(),
    canonical = new Set<number>();
  let total = 0;
  for (const row of r.collections as unknown[]) {
    if (
      !rec(row) ||
      !exact(row, [
        "nativeId",
        "tmdbId",
        "title",
        "monitored",
        "searchOnAdd",
        "knownMemberCount",
        "registeredCount",
        "notRegisteredCount",
        "excludedCount",
        "metadataCompleteness",
      ]) ||
      !int(row.nativeId, 1, 2147483647) ||
      !int(row.tmdbId, 1, 2147483647) ||
      typeof row.title !== "string" ||
      row.title.trim() !== row.title ||
      row.title.length < 1 ||
      row.title.length > 200 ||
      /[\p{C}\u2028\u2029]/u.test(row.title) ||
      typeof row.monitored !== "boolean" ||
      typeof row.searchOnAdd !== "boolean" ||
      !int(row.knownMemberCount, 0, 200) ||
      !int(row.registeredCount, 0, row.knownMemberCount) ||
      !int(row.notRegisteredCount, 0, row.knownMemberCount) ||
      row.registeredCount + row.notRegisteredCount !== row.knownMemberCount ||
      !int(row.excludedCount, 0, row.knownMemberCount) ||
      row.metadataCompleteness !== "not-established" ||
      native.has(row.nativeId) ||
      canonical.has(row.tmdbId)
    )
      return null;
    native.add(row.nativeId);
    canonical.add(row.tmdbId);
    total += row.knownMemberCount;
    rows.push({
      nativeId: row.nativeId,
      tmdbId: row.tmdbId,
      title: row.title,
      knownMemberCount: row.knownMemberCount,
      registeredCount: row.registeredCount,
    });
  }
  return total <= 2000 ? rows : null;
}
