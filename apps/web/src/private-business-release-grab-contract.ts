import {
  parseReleaseReview,
  type ReleasePage,
  type ReleaseQuery,
  type ReleaseRow,
} from "./private-business-release-contract";
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const date = (v: unknown): v is string =>
  typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v));
const rank = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= 1 && v <= 120;
const exact = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a) === JSON.stringify(b);
export function releaseGrabQuery(page: ReleasePage): ReleaseQuery {
  return {
    source: page.source,
    target: page.target,
    sessionId: page.sessionId,
    page: page.page,
    pageSize: 10,
    filter: "compatible",
  };
}
export const grabCandidate = (r: ReleaseRow) =>
  r.decision === "approved" && r.scope !== "pack" && r.rejectionCount === 0;
export type GrabPreparation = {
  ref: string;
  rank: number;
  candidate: ReleaseRow;
  expiresAt: string;
  observedAt: string;
};
type PreparedResult =
  | { state: "prepared"; value: GrabPreparation }
  | { state: "blocked"; reason: string };
function parseNativePage(
  raw: Record<string, unknown>,
  q: ReleaseQuery,
  field: "preparation" | "confirmation",
) {
  const { [field]: native, ...page } = raw;
  const parsed = parseReleaseReview(page, q);
  if (!parsed || !("rows" in parsed) || !record(native)) return null;
  return { page: parsed, native };
}
export function parseReleaseGrabPreparation(
  raw: unknown,
  q: ReleaseQuery,
  expected: ReleaseRow,
): PreparedResult | null {
  if (!record(raw) || q.filter !== "compatible" || !grabCandidate(expected))
    return null;
  const parsed = parseNativePage(raw, q, "preparation");
  if (!parsed) return null;
  const { page, native: p } = parsed;
  if (p.rank !== expected.rank) return null;
  if (p.status !== "revalidated") {
    return [
      "rank-unavailable",
      "ineligible",
      "identity-unverified",
      "ambiguous",
      "missing",
      "changed",
      "rejected",
      "unavailable",
    ].includes(String(p.status))
      ? { state: "blocked", reason: String(p.status) }
      : null;
  }
  const current = page.rows.find((r) => r.rank === expected.rank);
  const rawCandidate = record(p.candidate) ? p.candidate : null;
  const rawVisible = Array.isArray(raw.rows)
    ? raw.rows.find((r) => record(r) && r.rank === expected.rank)
    : null;
  if (
    !current ||
    !exact(current, expected) ||
    !rawCandidate ||
    !exact(rawCandidate, rawVisible) ||
    !rank(p.currentRank) ||
    !uuid(p.preparationRef) ||
    !date(p.expiresAt) ||
    !date(p.observedAt) ||
    Date.parse(p.expiresAt) <= Date.parse(p.observedAt) ||
    p.duplicateCheck !== "not-proven" ||
    p.execution !== "not-authorized"
  )
    return null;
  return {
    state: "prepared",
    value: {
      ref: p.preparationRef,
      rank: expected.rank,
      candidate: current,
      expiresAt: p.expiresAt,
      observedAt: p.observedAt,
    },
  };
}
export type GrabConfirmation = { clear: boolean };
export function parseReleaseGrabConfirmation(
  raw: unknown,
  q: ReleaseQuery,
  prepared: GrabPreparation,
): GrabConfirmation | null {
  if (!record(raw) || q.filter !== "compatible") return null;
  const parsed = parseNativePage(raw, q, "confirmation");
  if (!parsed) return null;
  const { page, native: c } = parsed,
    current = page.rows.find((r) => r.rank === prepared.rank);
  const rawVisible = Array.isArray(raw.rows)
    ? raw.rows.find((r) => record(r) && r.rank === prepared.rank)
    : null;
  if (
    !current ||
    !exact(current, prepared.candidate) ||
    !exact(c.candidate, rawVisible) ||
    c.preparationRef !== prepared.ref ||
    c.rank !== prepared.rank ||
    !rank(c.currentRank) ||
    !uuid(c.receiptId) ||
    !date(c.preparedAt) ||
    c.preparedAt !== prepared.observedAt ||
    !date(c.confirmedAt) ||
    Date.parse(c.confirmedAt) < Date.parse(c.preparedAt) ||
    c.execution !== "not-authorized" ||
    c.command !== "not-sent" ||
    c.decision !== "earlier-observation" ||
    !record(c.duplicateEvidence)
  )
    return null;
  const e = c.duplicateEvidence;
  if (
    !["selection-recorded", "blocked-matching-evidence"].includes(
      String(c.status),
    ) ||
    e.scope !== "first-queue-and-history-pages" ||
    e.nativeFilter !== (q.target.kind === "film" ? "movie" : "series") ||
    !["matching-evidence", "not-proven"].includes(String(e.result))
  )
    return null;
  const empty = (v: unknown) =>
    record(v) &&
    v.state === "observed" &&
    v.totalRecords === 0 &&
    v.examined === 0 &&
    v.more === false &&
    Array.isArray(v.matches) &&
    v.matches.length === 0 &&
    date(v.observedAt);
  const clear =
    c.status === "selection-recorded" &&
    e.result === "not-proven" &&
    empty(e.queue) &&
    empty(e.history) &&
    (q.target.kind === "film" || e.historyFilter === "episode");
  return { clear };
}
export type GrabOutcome = {
  state:
    | "not-qualified"
    | "already-staged"
    | "accepted"
    | "not-submitted"
    | "cancelled-before-dispatch"
    | "rejected"
    | "needs-reconciliation";
  operationId: string | null;
};
export function parseReleaseGrabOutcome(raw: unknown): GrabOutcome | null {
  if (!record(raw)) return null;
  if (raw.state === "not-qualified" && Object.keys(raw).length === 1)
    return { state: "not-qualified", operationId: null };
  if (
    raw.state === "already-staged" &&
    uuid(raw.operationId) &&
    Object.keys(raw).length === 2
  )
    return { state: "already-staged", operationId: raw.operationId };
  if (
    raw.state !== "staged" ||
    !uuid(raw.operationId) ||
    raw.transfer !== "not-checked" ||
    raw.file !== "not-checked" ||
    ![
      "accepted",
      "not-submitted",
      "cancelled-before-dispatch",
      "rejected",
      "needs-reconciliation",
    ].includes(String(raw.acknowledgment))
  )
    return null;
  return {
    state: raw.acknowledgment as GrabOutcome["state"],
    operationId: raw.operationId,
  };
}
