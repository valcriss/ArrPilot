export type ReleaseTarget =
  | { kind: "film"; movieId: number; tmdbId: number }
  | {
      kind: "episode";
      seriesId: number;
      seasonNumber: number;
      episodeNumber: number;
      episodeId?: number;
    };
export type ReleaseFilter = "compatible" | "all" | "rejected" | "pack";
export type ReleaseQuery = {
  source: string;
  target: ReleaseTarget;
  page: number;
  pageSize: 10;
  filter: ReleaseFilter;
  sessionId?: string;
  compareFileRank?: number;
};
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const integer = (
  v: unknown,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
const bounded = (v: unknown): v is string =>
  typeof v === "string" &&
  v.length > 0 &&
  v.length <= 300 &&
  !Array.from(v).some(
    (ch) =>
      ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 || "<>/\\".includes(ch),
  ) &&
  !/(?:api[ _-]?key|password|token)\s*[:=]/iu.test(v);
const optionalText = (v: unknown) => (v == null ? null : bounded(v) ? v : null);
const optionalNumber = (v: unknown, min = 0) => (integer(v, min) ? v : null);
const words = (v: unknown) =>
  Array.isArray(v) && v.length <= 32 && v.every(bounded)
    ? (v as string[])
    : null;
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
export type ReleaseRow = {
  rank: number;
  scope: "film" | "episode" | "pack";
  decision: "approved" | "rejected" | "temporary" | "unverified";
  title: string | null;
  indexer: string | null;
  protocol: string | null;
  quality: string | null;
  qualitySource: string | null;
  publishedAt: string | null;
  resolution: number | null;
  size: number | null;
  score: number | null;
  languages: string[] | null;
  formats: string[] | null;
  reasons: string[] | null;
  rejectionCount: number | null;
  age: number | null;
  group: string | null;
  episodes: number[] | null;
  fullSeason: boolean | null;
};
function row(raw: unknown, target: ReleaseTarget): ReleaseRow | null {
  if (
    !record(raw) ||
    !integer(raw.rank, 1, 120) ||
    !["film", "episode", "pack"].includes(String(raw.scope)) ||
    !["approved", "rejected", "temporary", "unverified"].includes(
      String(raw.decision),
    )
  )
    return null;
  let episodes: number[] | null = null;
  if (target.kind === "film") {
    if (
      raw.scope !== "film" ||
      raw.mappedEpisodeNumbers !== null ||
      raw.fullSeason !== null
    )
      return null;
  } else {
    if (
      raw.scope === "film" ||
      !Array.isArray(raw.mappedEpisodeNumbers) ||
      raw.mappedEpisodeNumbers.length > 120 ||
      !raw.mappedEpisodeNumbers.every((n) => integer(n, 1, 2147483647)) ||
      !raw.mappedEpisodeNumbers.includes(target.episodeNumber) ||
      new Set(raw.mappedEpisodeNumbers).size !==
        raw.mappedEpisodeNumbers.length ||
      typeof raw.fullSeason !== "boolean"
    )
      return null;
    episodes = raw.mappedEpisodeNumbers as number[];
    if (
      raw.scope !== (raw.fullSeason || episodes.length > 1 ? "pack" : "episode")
    )
      return null;
  }
  return {
    rank: raw.rank,
    scope: raw.scope as ReleaseRow["scope"],
    decision: raw.decision as ReleaseRow["decision"],
    title: optionalText(raw.title),
    indexer: optionalText(raw.indexer),
    protocol:
      raw.protocol === "torrent" || raw.protocol === "usenet"
        ? raw.protocol
        : null,
    quality: optionalText(raw.qualityName),
    qualitySource: optionalText(raw.qualitySource),
    publishedAt:
      typeof raw.publishedAt === "string" &&
      raw.publishedAt.length <= 40 &&
      Number.isFinite(Date.parse(raw.publishedAt))
        ? raw.publishedAt
        : null,
    resolution: optionalNumber(raw.reportedResolution),
    size: optionalNumber(raw.sizeBytes),
    score: optionalNumber(raw.customFormatScore, -2147483648),
    languages: words(raw.languageNames),
    formats: words(raw.customFormatNames),
    reasons: words(raw.knownRejections),
    rejectionCount: optionalNumber(raw.rejectionCount),
    age: optionalNumber(raw.ageDays),
    group: optionalText(raw.releaseGroup),
    episodes,
    fullSeason: typeof raw.fullSeason === "boolean" ? raw.fullSeason : null,
  };
}
export type ReleaseFileReview = {
  status: string;
  rank: number;
  quality: string | null;
  size: number | null;
  resolution: number | null;
  actualResolution: string | null;
  score: number | null;
  languages: string[] | null;
};
export type ReleasePage = {
  status: "empty" | "observed" | "partial";
  source: string;
  target: ReleaseTarget;
  sessionId: string;
  observedAt: string;
  filter: ReleaseFilter;
  page: number;
  nextPage: number | null;
  total: number;
  compatible: number;
  rejected: number;
  packs: number;
  rows: ReleaseRow[];
  file: ReleaseFileReview | null;
};
export type ReleaseState = { status: "unavailable" | "busy" } | ReleasePage;
export function parseReleaseReview(
  raw: unknown,
  q: ReleaseQuery,
): ReleaseState | null {
  if (!record(raw)) return null;
  const r = raw,
    t = r.target;
  if (r.status === "busy" || r.status === "unavailable")
    return Object.keys(r).length === 1 ? { status: r.status } : null;
  if (r.status !== "observed" && r.status !== "empty" && r.status !== "partial")
    return null;
  if (
    r.source !== q.source ||
    r.filter !== q.filter ||
    r.page !== q.page ||
    r.pageSize !== q.pageSize ||
    !uuid(r.sessionId) ||
    (q.sessionId !== undefined && r.sessionId !== q.sessionId) ||
    !record(t) ||
    t.kind !== q.target.kind ||
    typeof r.observedAt !== "string" ||
    !Number.isFinite(Date.parse(r.observedAt)) ||
    r.feedHealth !== "unverified" ||
    Object.hasOwn(r, "preparation") ||
    Object.hasOwn(r, "confirmation") ||
    Object.hasOwn(r, "comparison")
  )
    return null;
  let target: ReleaseTarget;
  if (q.target.kind === "film") {
    if (t.movieId !== q.target.movieId || t.tmdbId !== q.target.tmdbId)
      return null;
    target = q.target;
  } else {
    if (
      t.seriesId !== q.target.seriesId ||
      t.seasonNumber !== q.target.seasonNumber ||
      t.episodeNumber !== q.target.episodeNumber ||
      !integer(t.episodeId, 1, 2147483647) ||
      (q.target.episodeId !== undefined && t.episodeId !== q.target.episodeId)
    )
      return null;
    target = { ...q.target, episodeId: t.episodeId };
  }
  const metrics = [
    r.total,
    r.compatible,
    r.rejected,
    r.packs,
    r.observedRows,
    r.omitted,
    r.nativeRows,
  ];
  if (!metrics.every((v, i) => integer(v, 0, i === 6 ? 1048576 : 120)))
    return null;
  const [total, compatible, rejected, packs, observed, omitted, native] =
    metrics as [number, number, number, number, number, number, number];
  const wantedTotal =
    q.filter === "compatible"
      ? compatible
      : q.filter === "rejected"
        ? rejected
        : q.filter === "pack"
          ? packs
          : observed;
  const processed = Math.min(native, 120);
  if (
    total !== wantedTotal ||
    observed + omitted !== processed ||
    compatible + rejected > observed ||
    compatible + packs > observed ||
    r.truncated !== native > 120 ||
    r.status !==
      (native === 0
        ? "empty"
        : omitted > 0 || native > 120
          ? "partial"
          : "observed") ||
    r.nextPage !== (q.page * q.pageSize < total ? q.page + 1 : null) ||
    !Array.isArray(r.rows) ||
    r.rows.length !==
      Math.min(q.pageSize, Math.max(0, total - (q.page - 1) * q.pageSize))
  )
    return null;
  const rows: ReleaseRow[] = [];
  for (const entry of r.rows) {
    const value = row(entry, target);
    if (
      !value ||
      value.rank > processed ||
      (rows.at(-1)?.rank ?? 0) >= value.rank ||
      (q.filter === "compatible" &&
        (value.scope === "pack" || value.decision !== "approved")) ||
      (q.filter === "rejected" &&
        value.decision !== "rejected" &&
        value.decision !== "temporary") ||
      (q.filter === "pack" && value.scope !== "pack")
    )
      return null;
    rows.push(value);
  }
  let file: ReleaseFileReview | null = null;
  if (q.compareFileRank !== undefined) {
    const f = r.fileComparison;
    if (
      !record(f) ||
      f.rank !== q.compareFileRank ||
      ![
        "rank-unavailable",
        "pack",
        "shared-file",
        "no-file",
        "ambiguous",
        "changed",
        "unavailable",
        "observed",
      ].includes(String(f.status))
    )
      return null;
    const candidate =
      f.status === "rank-unavailable" ? null : row(f.candidate, target);
    if (
      f.status !== "rank-unavailable" &&
      (!candidate || candidate.rank !== q.compareFileRank)
    )
      return null;
    const existing = f.status === "observed" && record(f.file) ? f.file : null;
    if (f.status === "observed" && !existing) return null;
    file = {
      status: String(f.status),
      rank: q.compareFileRank,
      quality: optionalText(existing?.qualityName),
      size: optionalNumber(existing?.sizeBytes),
      resolution: optionalNumber(existing?.reportedResolution),
      actualResolution:
        typeof existing?.mediaResolution === "string" &&
        /^[1-9][0-9]{1,4}x[1-9][0-9]{1,4}$/u.test(existing.mediaResolution)
          ? existing.mediaResolution
          : null,
      score: optionalNumber(existing?.customFormatScore, -2147483648),
      languages: words(existing?.languageNames),
    };
  } else if (Object.hasOwn(r, "fileComparison")) return null;
  return {
    status: r.status,
    source: q.source,
    target,
    sessionId: r.sessionId,
    observedAt: r.observedAt,
    filter: q.filter,
    page: q.page,
    nextPage: r.nextPage as number | null,
    total,
    compatible,
    rejected,
    packs,
    rows,
    file,
  };
}
