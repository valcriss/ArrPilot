export type MonitorIdentity = {
  source: string;
  nativeId: number;
  canonicalId: number;
  kind: "film" | "series";
};
export type Position = { seasonNumber: number; episodeNumber: number };
export type Episode = {
  position: Position;
  monitored: boolean;
  hasFile: boolean;
};
export type Inspection =
  | { kind: "film"; monitored: boolean; hasFile: boolean | null }
  | { kind: "series"; seriesMonitored: boolean; episodes: Episode[] };
export type MonitorReview = {
  proof: string;
  before: boolean;
  after: boolean;
  position: Position | null;
  hasFile: boolean | null;
  episodes?: readonly Episode[];
};
export type MonitorReceipt = {
  state:
    | "reserved"
    | "dispatching"
    | "reported"
    | "outcome-unknown"
    | "change-observed"
    | "refused";
  operationId: string;
  after: boolean;
};
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
export function monitorQuery(i: MonitorIdentity) {
  return i.kind === "film"
    ? { source: i.source, nativeMovieId: i.nativeId, tmdbId: i.canonicalId }
    : { source: i.source, seriesId: i.nativeId, tvdbId: i.canonicalId };
}
function matches(r: Record<string, unknown>, i: MonitorIdentity) {
  return Object.entries(monitorQuery(i)).every(([k, v]) => r[k] === v);
}
function position(r: Record<string, unknown>): Position | null {
  return int(r.seasonNumber, 0, 999) && int(r.episodeNumber, 0, 999999)
    ? { seasonNumber: r.seasonNumber, episodeNumber: r.episodeNumber }
    : null;
}
function samePosition(r: Record<string, unknown>, p: Position) {
  return (
    r.seasonNumber === p.seasonNumber && r.episodeNumber === p.episodeNumber
  );
}
export function parseMonitorInspection(
  raw: unknown,
  i: MonitorIdentity,
): Inspection | null {
  if (!record(raw) || !matches(raw, i) || raw.searchRequested !== false)
    return null;
  if (i.kind === "film")
    return raw.state === "movie-monitoring-inspection" &&
      typeof raw.monitored === "boolean" &&
      raw.effectiveMonitored === raw.monitored &&
      (typeof raw.hasFile === "boolean" || raw.hasFile === null)
      ? { kind: "film", monitored: raw.monitored, hasFile: raw.hasFile }
      : null;
  if (
    raw.state !== "episode-monitoring-inspection" ||
    typeof raw.seriesMonitored !== "boolean" ||
    !Array.isArray(raw.episodes) ||
    raw.episodes.length > 1500
  )
    return null;
  const episodes: Episode[] = [];
  for (const entry of raw.episodes) {
    if (
      !record(entry) ||
      typeof entry.monitored !== "boolean" ||
      typeof entry.hasFile !== "boolean"
    )
      return null;
    const p = position(entry);
    if (!p || episodes.some((e) => samePosition(entry, e.position)))
      return null;
    episodes.push({
      position: p,
      monitored: entry.monitored,
      hasFile: entry.hasFile,
    });
  }
  return { kind: "series", seriesMonitored: raw.seriesMonitored, episodes };
}
export function parseMonitorReview(
  raw: unknown,
  i: MonitorIdentity,
  expectedBefore: boolean,
  desired: boolean,
  p: Position | null,
): MonitorReview | null {
  if (
    !record(raw) ||
    !matches(raw, i) ||
    !uuid(raw.proof) ||
    raw.expiresInMs !== 120000 ||
    raw.authorization !== "confirmation-required" ||
    raw.searchRequested !== false ||
    expectedBefore === desired
  )
    return null;
  if (i.kind === "film") {
    return p === null &&
      raw.state === "movie-monitoring-review" &&
      raw.before === expectedBefore &&
      raw.after === desired &&
      raw.futureAutomaticSearchPossible === desired &&
      raw.otherSettingsChanged === false &&
      (typeof raw.hasFile === "boolean" || raw.hasFile === null)
      ? {
          proof: raw.proof,
          before: expectedBefore,
          after: desired,
          position: null,
          hasFile: raw.hasFile,
        }
      : null;
  }
  if (
    !p ||
    raw.state !== "episode-monitoring-review" ||
    raw.operation !== (desired ? "add-only" : "remove-only") ||
    raw.includeSpecials !== (p.seasonNumber === 0) ||
    raw.seriesActivationRequested !== false ||
    raw.seasonFlagsChanged !== false ||
    raw.futurePolicyChanged !== false ||
    !Array.isArray(raw.episodes) ||
    raw.episodes.length !== 1
  )
    return null;
  const e = raw.episodes[0];
  return record(e) &&
    samePosition(e, p) &&
    e.before === expectedBefore &&
    e.after === desired &&
    typeof e.hasFile === "boolean"
    ? {
        proof: raw.proof,
        before: expectedBefore,
        after: desired,
        position: p,
        hasFile: e.hasFile,
      }
    : null;
}
/** Exact explicit group from the inspected series, no unlisted positions. */
export function parseGroupEpisodeReview(
  raw: unknown,
  i: MonitorIdentity,
  expected: readonly Episode[],
  desired: boolean,
): MonitorReview | null {
  if (
    !record(raw) ||
    i.kind !== "series" ||
    !matches(raw, i) ||
    !uuid(raw.proof) ||
    raw.expiresInMs !== 120000 ||
    raw.authorization !== "confirmation-required" ||
    raw.searchRequested !== false ||
    raw.state !== "episode-monitoring-review" ||
    raw.operation !== (desired ? "add-only" : "remove-only") ||
    expected.length < 2 ||
    expected.length > 10 ||
    new Set(
      expected.map(
        (e) => e.position.seasonNumber + ":" + e.position.episodeNumber,
      ),
    ).size !== expected.length ||
    !expected.some((e) => e.monitored !== desired) ||
    raw.includeSpecials !==
      expected.some((e) => e.position.seasonNumber === 0) ||
    raw.seriesActivationRequested !== false ||
    raw.seasonFlagsChanged !== false ||
    raw.futurePolicyChanged !== false ||
    !Array.isArray(raw.episodes) ||
    raw.episodes.length !== expected.length
  )
    return null;
  const rows = raw.episodes;
  if (
    !expected.every((e) => {
      const matches = rows.filter(
        (r) => record(r) && samePosition(r, e.position),
      );
      return (
        matches.length === 1 &&
        matches[0].before === e.monitored &&
        matches[0].after === desired &&
        matches[0].hasFile === e.hasFile
      );
    })
  )
    return null;
  return {
    proof: raw.proof,
    before: !desired,
    after: desired,
    position: null,
    hasFile: null,
    episodes: expected,
  };
}

export function parseMonitorReceipt(
  raw: unknown,
  i: MonitorIdentity,
  review: MonitorReview,
): MonitorReceipt | null {
  if (!record(raw)) return null;
  const prefix = i.kind === "film" ? "movie" : "episode";
  const r =
    raw.state === "journal-result" &&
    record(raw.result) &&
    ["recorded", "replayed"].includes(String(raw.result.state))
      ? raw.result.receipt
      : raw.state === prefix + "-monitoring-receipt"
        ? raw.receipt
        : null;
  if (
    !record(r) ||
    !matches(r, i) ||
    r.operationId !== review.proof ||
    r.searchRequested !== false ||
    ![
      "reserved",
      "dispatching",
      "reported",
      "outcome-unknown",
      "change-observed",
      "refused",
    ].includes(String(r.state))
  )
    return null;
  if (i.kind === "film") {
    if (
      r.beforeMonitored !== review.before ||
      r.monitored !== review.after ||
      r.download !== "not-verified"
    )
      return null;
  } else {
    const p = review.position;
    if (review.episodes) {
      const expected = review.episodes;
      if (
        p ||
        expected.length < 2 ||
        expected.length > 10 ||
        r.seriesActivationRequested !== false ||
        r.operation !== (review.after ? "add-only" : "remove-only") ||
        !Array.isArray(r.targets) ||
        r.targets.length !== expected.length ||
        !Array.isArray(r.changedIds) ||
        r.changedIds.length !==
          expected.filter((e) => e.monitored !== review.after).length
      )
        return null;
      const targets = r.targets,
        changed = r.changedIds;
      const ids = new Set<number>();
      for (const e of expected) {
        const match = targets.filter(
          (t) => record(t) && samePosition(t, e.position),
        );
        if (
          match.length !== 1 ||
          !int(match[0].id, 1, 2147483647) ||
          ids.has(match[0].id) ||
          changed.includes(match[0].id) !== (e.monitored !== review.after)
        )
          return null;
        ids.add(match[0].id);
      }
    } else if (
      !p ||
      r.seriesActivationRequested !== false ||
      r.operation !== (review.after ? "add-only" : "remove-only") ||
      !Array.isArray(r.targets) ||
      r.targets.length !== 1 ||
      !record(r.targets[0]) ||
      !samePosition(r.targets[0], p) ||
      !int(r.targets[0].id, 1, 2147483647) ||
      !Array.isArray(r.changedIds) ||
      r.changedIds.length !== 1 ||
      r.changedIds[0] !== r.targets[0].id
    )
      return null;
  }
  return {
    state: r.state as MonitorReceipt["state"],
    operationId: review.proof,
    after: review.after,
  };
}
