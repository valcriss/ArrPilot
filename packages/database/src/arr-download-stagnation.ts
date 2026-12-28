import type { DatabaseSync } from "node:sqlite";
import type {
  DownloadStagnationInput,
  DownloadStagnationSummary,
} from "./arr-download-types.js";
const gap = 90000;
const keyPattern = /^[a-f0-9]{64}$/u;
const int = (
  v: unknown,
  min: number,
  max = Number.MAX_SAFE_INTEGER,
): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;
function keys(v: unknown, names: string[]): v is Record<string, unknown> {
  return (
    !!v &&
    typeof v === "object" &&
    Object.keys(v).length === names.length &&
    names.every((k) => Object.hasOwn(v, k))
  );
}
function candidate(v: unknown) {
  return (
    keys(v, ["key", "size", "remaining"]) &&
    typeof v.key === "string" &&
    keyPattern.test(v.key) &&
    int(v.size, 1) &&
    int(v.remaining, 1, v.size)
  );
}
export function validStagnationInput(v: unknown): v is DownloadStagnationInput {
  return (
    keys(v, ["thresholdMinutes", "candidates"]) &&
    int(v.thresholdMinutes, 1, 1440) &&
    Array.isArray(v.candidates) &&
    v.candidates.length <= 25 &&
    v.candidates.every(candidate) &&
    new Set(v.candidates.map((c) => c.key)).size === v.candidates.length
  );
}
export function validStagnationSummary(
  v: unknown,
  active: number,
): v is DownloadStagnationSummary {
  return (
    keys(v, ["thresholdMinutes", "eligible", "possible"]) &&
    int(v.thresholdMinutes, 1, 1440) &&
    int(v.eligible, 0, active) &&
    int(v.possible, 0, v.eligible)
  );
}
type Row = DownloadStagnationInput["candidates"][number] & { since: number };
function previousRows(json: unknown, at: number): Row[] {
  try {
    const rows: unknown = JSON.parse(String(json));
    if (
      !Array.isArray(rows) ||
      rows.length > 25 ||
      !rows.every(
        (r) =>
          keys(r, ["key", "size", "remaining", "since"]) &&
          candidate({ key: r.key, size: r.size, remaining: r.remaining }) &&
          int(r.since, 1, at),
      ) ||
      new Set(rows.map((r) => r.key)).size !== rows.length
    )
      return [];
    return rows as Row[];
  } catch {
    return [];
  }
}
/** Called inside the same immediate transaction as the aggregate insert. A missing,
 * partial, maintenance or old sample cannot extend the prior evidence interval. */
export function advanceStagnation(
  db: DatabaseSync,
  source: string,
  activation: string,
  at: number,
  raw: unknown,
):
  | {
      summary: DownloadStagnationSummary;
      possibleKeys: ReadonlySet<string>;
      progressedKeys: ReadonlySet<string>;
    }
  | undefined {
  const previous = db
    .prepare(
      "SELECT activation_id,observed_at_ms,threshold_minutes,rows_json FROM arr_download_stagnation WHERE instance_id=?",
    )
    .get(source);
  db.prepare("DELETE FROM arr_download_stagnation WHERE instance_id=?").run(
    source,
  );
  if (!validStagnationInput(raw)) return undefined;
  const elapsed = at - Number(previous?.observed_at_ms);
  const prior =
    previous?.activation_id === activation &&
    previous.threshold_minutes === raw.thresholdMinutes &&
    elapsed > 0 &&
    elapsed <= gap
      ? previousRows(previous.rows_json, Number(previous.observed_at_ms))
      : [];
  const indexed = new Map(prior.map((r) => [r.key, r]));
  const rows = raw.candidates.map((r) => {
    const old = indexed.get(r.key);
    return {
      key: r.key,
      size: r.size,
      remaining: r.remaining,
      since:
        old && old.size === r.size && old.remaining === r.remaining
          ? old.since
          : at,
    };
  });
  db.prepare(
    "INSERT INTO arr_download_stagnation(instance_id,activation_id,observed_at_ms,threshold_minutes,rows_json) VALUES(?,?,?,?,?)",
  ).run(source, activation, at, raw.thresholdMinutes, JSON.stringify(rows));
  const possibleKeys = new Set(
    rows
      .filter((r) => at - r.since >= raw.thresholdMinutes * 60000)
      .map((r) => r.key),
  );
  const progressedKeys = new Set(
    rows
      .filter((r) => {
        const old = indexed.get(r.key);
        return old && old.size === r.size && r.remaining < old.remaining;
      })
      .map((r) => r.key),
  );
  return {
    summary: {
      thresholdMinutes: raw.thresholdMinutes,
      eligible: rows.length,
      possible: possibleKeys.size,
    },
    possibleKeys,
    progressedKeys,
  };
}
