import {
  parseWantedPreferenceSummaries,
  type PreferenceSummary,
} from "./private-business-wanted-preference-contract";
export type WantedTarget =
  | { kind: "film"; movieId: number; tmdbId: number }
  | {
      kind: "episode";
      seriesId: number;
      episodeId: number;
      seasonNumber: number;
      episodeNumber: number;
    };
export type WantedQuery = {
  source: string;
  mode: "missing" | "cutoff";
  monitored: boolean;
  page: number;
  triage: true;
  sourceTotals?: true;
  selection?: [WantedTarget];
  targetedSearch?:
    { stage: "prepare" } | { stage: "confirm"; preparationRef: string };
};
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const int = (v: unknown, min = 0, max = 2147483647): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const text = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 300 &&
  !Array.from(v).some(
    (ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
  );
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const equalTarget = (raw: unknown, t: WantedTarget): boolean =>
  record(raw) &&
  Object.keys(raw).length === Object.keys(t).length &&
  Object.entries(t).every(([k, v]) => raw[k] === v);
const eligibility = [
  "unmonitored",
  "quality-upgrade",
  "special",
  "future",
  "not-available",
  "unknown",
  "eligible-metadata",
] as const;
const queue = [
  "reported-exact",
  "reported-series-only",
  "not-observed-first-page",
  "unavailable",
] as const;
const reason = [
  "not-visible",
  "not-monitored",
  "not-missing",
  "not-eligible",
  "quality-profile-unknown",
  "queue-link",
  "queue-incomplete",
  "recent-native-search",
  "native-search-clock-conflict",
  "own-command-unresolved",
  "recent-local-search",
  "journal-unavailable",
  "personal-excluded",
  "personal-check-unavailable",
] as const;
type Reason = (typeof reason)[number];
type Row = {
  id: number;
  title: string;
  subtitle: string | null;
  target: WantedTarget | null;
  monitored: boolean;
  seriesMonitored: boolean | null;
  file: "absent" | "present";
  qualityProfileId: number | null;
  eligibility: (typeof eligibility)[number];
  queueRelation: (typeof queue)[number];
  airAt: string | null;
  lastSearchAt: string | null;
  preference: PreferenceSummary | null;
};
export type SearchPlan = {
  kind: "blocked" | "changed" | "expired" | "prepared" | "confirmed-preview";
  ref: string | null;
  expiresAt: string | null;
  reasons: Reason[];
  command: "MoviesSearch" | "EpisodeSearch";
  queueCoverage: string;
  personalExclusion: string;
};
export type WantedPage = {
  kind: "radarr" | "sonarr";
  page: number;
  nextPage: number | null;
  total: number;
  beyondPageLimit: boolean;
  observedAt: string;
  rows: Row[];
  queueTotal: number | null;
  queueObserved: number | null;
  plan: SearchPlan | null;
  sourceCounts:
    | {
        mode: WantedQuery["mode"];
        monitored: boolean;
        total: number | null;
        observedAt: string | null;
      }[]
    | null;
};
const instant = (v: unknown) =>
  typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v))
    ? v
    : null;
export function parseWantedPage(
  raw: unknown,
  q: WantedQuery,
  kind: "radarr" | "sonarr",
): WantedPage | null {
  if (
    !record(raw) ||
    raw.state !== "observed" ||
    raw.kind !== kind ||
    raw.mode !== q.mode ||
    raw.monitored !== q.monitored ||
    raw.page !== q.page ||
    !int(raw.totalRecords) ||
    !Array.isArray(raw.rows) ||
    !instant(raw.observedAt) ||
    raw.diskEvidence !== "not-checked" ||
    raw.actionability !== "not-established" ||
    !record(raw.triage) ||
    !Array.isArray(raw.triage.rows)
  )
    return null;
  const n = raw.totalRecords,
    expectedNext = q.page < 100 && q.page * 25 < n ? q.page + 1 : null;
  if (
    raw.nextPage !== expectedNext ||
    raw.beyondPageLimit !== n > 2500 ||
    raw.rows.length !== Math.min(25, Math.max(0, n - (q.page - 1) * 25)) ||
    raw.triage.rows.length !== raw.rows.length
  )
    return null;
  const rows: Row[] = [];
  for (const rawRow of raw.rows) {
    if (
      !record(rawRow) ||
      !record(rawRow.media) ||
      typeof rawRow.monitored !== "boolean" ||
      rawRow.monitored !== q.monitored ||
      rawRow.declaredFile !== (q.mode === "missing" ? "absent" : "present") ||
      rawRow.evidence !==
        (q.mode === "missing" ? "native-missing" : "native-cutoff-unmet")
    )
      return null;
    const m = rawRow.media;
    let id: number,
      target: WantedTarget | null,
      title: string,
      subtitle: string | null = null,
      seriesMonitored: boolean | null = null;
    if (kind === "radarr") {
      if (m.kind !== "movie" || !int(m.movieId, 1) || !text(m.title))
        return null;
      id = m.movieId;
      title = m.title;
      target = int(m.tmdbId, 1)
        ? { kind: "film", movieId: id, tmdbId: m.tmdbId }
        : null;
    } else {
      if (
        m.kind !== "episode" ||
        !int(m.episodeId, 1) ||
        !int(m.seriesId, 1) ||
        !int(m.seasonNumber, 0, 9999) ||
        !int(m.episodeNumber, 0, 9999) ||
        !text(m.seriesTitle) ||
        !text(m.episodeTitle) ||
        typeof m.seriesMonitored !== "boolean"
      )
        return null;
      id = m.episodeId;
      title = m.seriesTitle;
      subtitle =
        "S" + m.seasonNumber + " E" + m.episodeNumber + " · " + m.episodeTitle;
      seriesMonitored = m.seriesMonitored;
      target =
        m.episodeNumber > 0
          ? {
              kind: "episode",
              seriesId: m.seriesId,
              episodeId: id,
              seasonNumber: m.seasonNumber,
              episodeNumber: m.episodeNumber,
            }
          : null;
    }
    const tr = raw.triage.rows.filter((x) => record(x) && x.nativeId === id);
    if (
      rows.some((x) => x.id === id) ||
      tr.length !== 1 ||
      !eligibility.includes(
        tr[0].eligibility as (typeof eligibility)[number],
      ) ||
      !queue.includes(tr[0].queueRelation as (typeof queue)[number])
    )
      return null;
    rows.push({
      id,
      title,
      subtitle,
      target,
      monitored: rawRow.monitored,
      seriesMonitored,
      file: q.mode === "missing" ? "absent" : "present",
      qualityProfileId: int(m.qualityProfileId, 1) ? m.qualityProfileId : null,
      eligibility: tr[0].eligibility as (typeof eligibility)[number],
      queueRelation: tr[0].queueRelation as (typeof queue)[number],
      airAt: instant(m.airAt),
      lastSearchAt: instant(rawRow.lastSearchAt),
      preference: null,
    });
  }
  const preferenceRows = rows.filter((row) => row.target !== null);
  const preferenceSummaries = parseWantedPreferenceSummaries(
    raw.personalPreferences,
    preferenceRows.map((row) => row.target!),
  );
  if (preferenceSummaries)
    preferenceRows.forEach((row, i) => {
      row.preference = preferenceSummaries[i] ?? null;
    });
  let sourceCounts: WantedPage["sourceCounts"] = null;
  if (q.sourceTotals) {
    const summary = raw.sourceSummary;
    if (
      !record(summary) ||
      summary.scope !== "source-native-list-counts" ||
      !Array.isArray(summary.buckets) ||
      summary.buckets.length !== 4
    )
      return null;
    const keys = [
      ["missing", true],
      ["missing", false],
      ["cutoff", true],
      ["cutoff", false],
    ] as const;
    sourceCounts = [];
    for (const [i, [mode, monitored]] of keys.entries()) {
      const b: unknown = summary.buckets[i];
      if (!record(b) || b.mode !== mode || b.monitored !== monitored)
        return null;
      const total =
        b.totalRecords === null
          ? null
          : int(b.totalRecords)
            ? b.totalRecords
            : undefined;
      const observedAt = instant(b.observedAt);
      if (
        total === undefined ||
        (total === null ? b.observedAt !== null : observedAt === null) ||
        (q.mode === mode &&
          q.monitored === monitored &&
          (total !== n || observedAt !== raw.observedAt))
      )
        return null;
      sourceCounts.push({ mode, monitored, total, observedAt });
    }
    if (
      summary.state !==
      (sourceCounts.every((b) => b.total !== null) ? "observed" : "partial")
    )
      return null;
  } else if (Object.hasOwn(raw, "sourceSummary")) return null;
  let plan: SearchPlan | null = null;
  if (q.targetedSearch) {
    const p = raw.targetedSearchPlan,
      t = q.selection?.[0];
    if (
      !record(p) ||
      !t ||
      p.scope !== "explicit-targeted-search-review" ||
      p.operation !== "targeted-search" ||
      p.execution !== "not-authorized" ||
      p.nativeCommand !==
        (kind === "radarr" ? "MoviesSearch" : "EpisodeSearch") ||
      p.globalConflicts !== "not-checked" ||
      !Array.isArray(p.items) ||
      p.items.length !== 1 ||
      !record(p.items[0]) ||
      !equalTarget(p.items[0].target, t)
    )
      return null;
    const item = p.items[0];
    if (
      ![
        "blocked",
        "changed",
        "expired",
        "prepared",
        "confirmed-preview",
      ].includes(String(p.state)) ||
      !Array.isArray(item.reasons) ||
      item.reasons.length > 13 ||
      !item.reasons.every((x) => reason.includes(x))
    )
      return null;
    const ref = uuid(p.preparationRef) ? p.preparationRef : null,
      expiresAt = instant(p.expiresAt);
    if (p.state === "prepared" || p.state === "confirmed-preview") {
      if (
        !ref ||
        !expiresAt ||
        p.queueCoverage !== "complete-identities" ||
        p.personalExclusions !== "owner-observed" ||
        item.personalExclusion !== "none" ||
        item.localConflict !== "none-observed" ||
        item.reasons.length !== 0
      )
        return null;
      if (
        (p.state === "prepared" && q.targetedSearch.stage !== "prepare") ||
        (p.state === "confirmed-preview" &&
          (q.targetedSearch.stage !== "confirm" ||
            q.targetedSearch.preparationRef !== ref))
      )
        return null;
    }
    plan = {
      kind: p.state as SearchPlan["kind"],
      ref,
      expiresAt,
      reasons: item.reasons,
      command: kind === "radarr" ? "MoviesSearch" : "EpisodeSearch",
      queueCoverage: String(p.queueCoverage),
      personalExclusion: String(item.personalExclusion),
    };
  } else if (Object.hasOwn(raw, "targetedSearchPlan")) return null;
  return {
    kind,
    page: q.page,
    nextPage: expectedNext,
    total: n,
    beyondPageLimit: n > 2500,
    observedAt: raw.observedAt as string,
    rows,
    queueTotal: int(raw.triage.queueTotalRecords)
      ? raw.triage.queueTotalRecords
      : null,
    queueObserved: int(raw.triage.queueRowsObserved, 0, 25)
      ? raw.triage.queueRowsObserved
      : null,
    plan,
    sourceCounts,
  };
}
export function parseSearchReceipt(
  raw: unknown,
  source: string,
  t: WantedTarget,
  ref: string,
) {
  if (
    !record(raw) ||
    raw.state !== "journal-result" ||
    !record(raw.result) ||
    !record(raw.result.receipt)
  )
    return null;
  const r = raw.result.receipt;
  if (
    r.sourceId !== source ||
    r.operationId !== ref ||
    r.operation !== "targeted-search" ||
    r.channel !== "web" ||
    !equalTarget(r.target, t) ||
    ![
      "reserved",
      "dispatching",
      "accepted",
      "rejected",
      "outcome-unknown",
      "cancelled-before-dispatch",
    ].includes(String(r.state))
  )
    return null;
  return { state: String(r.state), operationId: ref };
}
