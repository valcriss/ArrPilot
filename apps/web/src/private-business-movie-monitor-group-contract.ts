export type MovieGroupItem = {
  source: string;
  nativeMovieId: number;
  tmdbId: number;
  monitored: boolean;
};
export type MovieGroupPlan = { items: MovieGroupItem[] };
export type MovieGroupReference = { batchRef: string; planDigest: string };
export type MovieGroupReviewEntry = MovieGroupItem & {
  outcome: "ready" | "already-configured" | "refused" | "not-attempted";
  before?: boolean;
  after?: boolean;
};
export type MovieGroupReview = MovieGroupReference & {
  entries: MovieGroupReviewEntry[];
  confirmable: boolean;
};
export type MovieGroupOutcome = MovieGroupItem & {
  operationId: string;
  outcome: string;
};
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/iu.test(v);
const digest = (v: unknown): v is string =>
  typeof v === "string" && /^[a-f0-9]{64}$/u.test(v);
const identity = (
  r: unknown,
  i: MovieGroupItem,
): r is Record<string, unknown> =>
  record(r) &&
  r.source === i.source &&
  r.nativeMovieId === i.nativeMovieId &&
  r.tmdbId === i.tmdbId &&
  r.monitored === i.monitored;
const reference = (r: Record<string, unknown>, ref: MovieGroupReference) =>
  r.batchRef === ref.batchRef && r.planDigest === ref.planDigest;
export function parseMovieGroupReview(
  raw: unknown,
  plan: MovieGroupPlan,
): MovieGroupReview | null {
  if (
    !record(raw) ||
    raw.state !== "batch-review" ||
    !uuid(raw.batchRef) ||
    !digest(raw.planDigest) ||
    raw.authorization !== "confirmation-required" ||
    raw.searchRequested !== false ||
    typeof raw.confirmable !== "boolean" ||
    typeof raw.expiresInMs !== "number" ||
    !Number.isInteger(raw.expiresInMs) ||
    raw.expiresInMs < 0 ||
    raw.expiresInMs > 120000 ||
    raw.confirmable !== raw.expiresInMs > 0 ||
    !Array.isArray(raw.entries) ||
    raw.entries.length !== plan.items.length ||
    plan.items.length < 2 ||
    plan.items.length > 10
  )
    return null;
  const entries: MovieGroupReviewEntry[] = [];
  for (const [index, i] of plan.items.entries()) {
    const r = raw.entries[index];
    if (!identity(r, i)) return null;
    const outcome = r.outcome;
    if (outcome === "ready") {
      if (
        typeof r.before !== "boolean" ||
        r.after !== i.monitored ||
        r.before === r.after ||
        r.futureAutomaticSearchPossible !== i.monitored ||
        !(typeof r.hasFile === "boolean" || r.hasFile === null)
      )
        return null;
      entries.push({ ...i, outcome, before: r.before, after: i.monitored });
    } else if (
      outcome === "already-configured" ||
      outcome === "refused" ||
      outcome === "not-attempted"
    )
      entries.push({ ...i, outcome });
    else return null;
  }
  if (raw.confirmable !== entries.some((e) => e.outcome === "ready"))
    return null;
  return {
    batchRef: raw.batchRef,
    planDigest: raw.planDigest,
    confirmable: raw.confirmable,
    entries,
  };
}
export function parseMovieGroupOutcome(
  raw: unknown,
  plan: MovieGroupPlan,
  ref: MovieGroupReference,
): MovieGroupOutcome[] | null {
  if (
    !record(raw) ||
    raw.state !== "batch-result" ||
    !reference(raw, ref) ||
    raw.transfer !== "not-verified" ||
    !Array.isArray(raw.entries) ||
    raw.entries.length !== plan.items.length
  )
    return null;
  const outcomes: MovieGroupOutcome[] = [];
  let halt = false;
  for (const [index, i] of plan.items.entries()) {
    const r = raw.entries[index];
    if (
      !identity(r, i) ||
      !uuid(r.operationId) ||
      outcomes.some((e) => e.operationId === r.operationId) ||
      r.searchRequested !== false ||
      r.download !== "not-verified" ||
      ![
        "already-configured",
        "change-observed",
        "reported",
        "refused",
        "error-before-dispatch",
        "outcome-unknown",
        "not-attempted",
      ].includes(String(r.outcome)) ||
      (halt && r.outcome !== "not-attempted")
    )
      return null;
    outcomes.push({
      ...i,
      operationId: r.operationId,
      outcome: String(r.outcome),
    });
    if (
      ["reported", "outcome-unknown", "not-attempted"].includes(
        String(r.outcome),
      )
    )
      halt = true;
  }
  return outcomes;
}
export function parseMovieGroupReceipts(
  raw: unknown,
  plan: MovieGroupPlan,
  ref: MovieGroupReference,
  known: MovieGroupOutcome[] | null,
): MovieGroupOutcome[] | null {
  if (
    !record(raw) ||
    raw.state !== "batch-receipts" ||
    !reference(raw, ref) ||
    raw.absence !== "not-established" ||
    !Array.isArray(raw.entries) ||
    raw.entries.length !== plan.items.length
  )
    return null;
  const result: MovieGroupOutcome[] = [];
  for (const [index, i] of plan.items.entries()) {
    const r = raw.entries[index];
    if (
      !identity(r, i) ||
      !uuid(r.operationId) ||
      result.some((e) => e.operationId === r.operationId) ||
      (known && known[index]?.operationId !== r.operationId)
    )
      return null;
    if (r.state === "not-visible")
      result.push({ ...i, operationId: r.operationId, outcome: "not-visible" });
    else if (
      r.state === "visible" &&
      identity(r.receipt, i) &&
      r.receipt.operationId === r.operationId &&
      r.receipt.searchRequested === false &&
      r.receipt.download === "not-verified" &&
      [
        "reserved",
        "dispatching",
        "reported",
        "outcome-unknown",
        "change-observed",
        "refused",
      ].includes(String(r.receipt.state))
    )
      result.push({
        ...i,
        operationId: r.operationId,
        outcome: String(r.receipt.state),
      });
    else return null;
  }
  return result;
}
