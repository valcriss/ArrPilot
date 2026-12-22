import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { z } from "zod";
import { collectNativeTransferKeys } from "./private-arr-native-transfer-identity.js";
type QueueRow = Readonly<{
  queueId: number;
  state: string;
  sizeBytes: number | null;
  remainingBytes: number | null;
  telemetry?:
    | {
        addedAt: string | null;
        nativeStatus: string | null;
        attention: string | null;
        nativeTrackedState: string | null;
      }
    | undefined;
}>;
type Queue = Readonly<{ observedAt: string; rows: readonly QueueRow[] }>;
const id = z.int().positive().max(2_147_483_647);
const bytes = z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const seconds = bytes;
export const queueComparisonThresholdSeconds = 2 * 60 * 60;
export const maxQueueObservationRefLength = 8192;
const observationRef = z
  .string()
  .max(maxQueueObservationRefLength)
  .regex(/^qobs1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{22}$/u);
export const privateQueueComparisonInput = z.strictObject({
  baseline: z.string().min(1).max(maxQueueObservationRefLength).optional(),
});
const rowComparison = z.strictObject({
  queueId: id,
  state: z.enum([
    "identity-unknown",
    "identity-ambiguous",
    "not-observed-in-baseline",
    "attempt-uncertain",
    "not-active",
    "size-inconsistent",
    "counter-reset",
    "progress-observed",
    "unchanged",
    "possible-stagnation",
  ]),
  bytesMoved: bytes.nullable(),
  averageBytesPerSecond: bytes.nullable(),
  estimatedRemainingSeconds: seconds.nullable(),
});
type RowComparison = z.infer<typeof rowComparison>;
const comparison = z.strictObject({
  scope: z.literal("two-observed-queue-pages"),
  state: z.enum(["baseline-captured", "baseline-unavailable", "compared"]),
  observationRef,
  baselineObservedAt: z.iso.datetime().nullable(),
  intervalMilliseconds: seconds.nullable(),
  stagnationThresholdSeconds: z.literal(queueComparisonThresholdSeconds),
  rows: z.array(rowComparison).max(25),
});
export const privateQueueComparison = comparison;
type Comparison = z.infer<typeof comparison>;
const sampleRow = z.strictObject({
  queueId: id,
  key: z
    .string()
    .regex(/^[a-f0-9]{64}$/u)
    .nullable(),
  addedAt: z.iso.datetime().nullable(),
  active: z.boolean(),
  size: bytes.nullable(),
  remaining: bytes.nullable(),
});
const sample = z.strictObject({
  tick: z.number().finite().nonnegative(),
  observedAt: z.iso.datetime(),
  rows: z.array(sampleRow).max(25),
});
type Sample = z.infer<typeof sample>;
type SampleRow = z.infer<typeof sampleRow>;
const unknown = (
  queueId: number,
  state: RowComparison["state"],
): RowComparison => ({
  queueId,
  state,
  bytesMoved: null,
  averageBytesPerSecond: null,
  estimatedRemainingSeconds: null,
});
function ambiguousKeys(rows: readonly SampleRow[]) {
  const seen = new Set<string>(),
    ambiguous = new Set<string>();
  for (const row of rows)
    if (row.key !== null) {
      if (seen.has(row.key)) ambiguous.add(row.key);
      seen.add(row.key);
    }
  return ambiguous;
}
function activeQueueRow(row: QueueRow) {
  return (
    row.state === "downloading" &&
    row.telemetry?.nativeStatus === "downloading" &&
    row.telemetry.attention === "ok" &&
    row.telemetry.nativeTrackedState === "downloading"
  );
}
function comparableQueueRow(row: QueueRow) {
  return (
    activeQueueRow(row) &&
    row.telemetry?.addedAt != null &&
    row.sizeBytes !== null &&
    row.sizeBytes > 0 &&
    row.remainingBytes !== null &&
    row.remainingBytes > 0 &&
    row.remainingBytes <= row.sizeBytes
  );
}
function coherent(row: SampleRow) {
  return (
    row.size !== null &&
    row.size > 0 &&
    row.remaining !== null &&
    row.remaining > 0 &&
    row.remaining <= row.size
  );
}
function estimate(
  delta: number,
  elapsedMilliseconds: number,
  remaining: number,
) {
  const rate = (BigInt(delta) * 1000n) / BigInt(elapsedMilliseconds);
  const numerator = BigInt(remaining) * BigInt(elapsedMilliseconds);
  const denominator = BigInt(delta) * 1000n;
  const duration = (numerator + denominator - 1n) / denominator;
  return {
    averageBytesPerSecond:
      rate > 0n && rate <= BigInt(Number.MAX_SAFE_INTEGER)
        ? Number(rate)
        : null,
    estimatedRemainingSeconds:
      duration <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(duration) : null,
  };
}
function compareRows(
  previous: Sample,
  current: Sample,
  intervalMilliseconds: number,
): RowComparison[] {
  const ambiguous = new Set([
    ...ambiguousKeys(previous.rows),
    ...ambiguousKeys(current.rows),
  ]);
  const prior = new Map(
    previous.rows
      .filter((row) => row.key !== null)
      .map((row) => [row.key, row]),
  );
  return current.rows.map((row) => {
    const { queueId, key } = row;
    if (key === null) return unknown(queueId, "identity-unknown");
    if (ambiguous.has(key)) return unknown(queueId, "identity-ambiguous");
    const before = prior.get(key);
    if (!before) return unknown(queueId, "not-observed-in-baseline");
    if (
      row.addedAt === null ||
      before.addedAt === null ||
      row.addedAt !== before.addedAt
    )
      return unknown(queueId, "attempt-uncertain");
    if (!row.active || !before.active) return unknown(queueId, "not-active");
    if (!coherent(row) || !coherent(before) || row.size !== before.size)
      return unknown(queueId, "size-inconsistent");
    const delta = before.remaining! - row.remaining!;
    if (delta < 0) return unknown(queueId, "counter-reset");
    if (delta === 0)
      return {
        ...unknown(
          queueId,
          intervalMilliseconds >= queueComparisonThresholdSeconds * 1000
            ? "possible-stagnation"
            : "unchanged",
        ),
        bytesMoved: 0,
      };
    return {
      queueId,
      state: "progress-observed",
      bytesMoved: delta,
      ...estimate(delta, intervalMilliseconds, row.remaining!),
    };
  });
}
const encode = (value: Buffer) => value.toString("base64url");
function decode(value: string) {
  const buf = Buffer.from(value, "base64url");
  if (encode(buf) !== value) throw Error("Invalid observation");
  return buf;
}

/** A voluntarily held observation reference, not an authorization. All
 * native identity fingerprints and metrics remain encrypted inside it.
 * No sample is persisted server-side, and no refresh cadence is introduced.
 * The scope binds the exact actor, approved revision, source and read query. */
export function createQueueComparison(
  clock: () => number = () => performance.now(),
) {
  const key = randomBytes(32),
    identityKey = randomBytes(32);
  function seal(value: Sample, scope: string) {
    const nonce = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(Buffer.from(scope));
    const encrypted = Buffer.concat([
      cipher.update(JSON.stringify(value), "utf8"),
      cipher.final(),
    ]);
    return observationRef.parse(
      `qobs1.${encode(nonce)}.${encode(encrypted)}.${encode(cipher.getAuthTag())}`,
    );
  }
  function open(ref: string, scope: string): Sample | null {
    try {
      const valid = observationRef.parse(ref);
      const parts = valid.split(".");
      const nonce = decode(parts[1]!),
        encrypted = decode(parts[2]!),
        tag = decode(parts[3]!);
      if (nonce.length !== 12 || tag.length !== 16) return null;
      const decipher = createDecipheriv("aes-256-gcm", key, nonce);
      decipher.setAAD(Buffer.from(scope));
      decipher.setAuthTag(tag);
      return sample.parse(
        JSON.parse(
          Buffer.concat([
            decipher.update(encrypted),
            decipher.final(),
          ]).toString("utf8"),
        ),
      );
    } catch {
      return null;
    }
  }
  return {
    capture(kind: "Sonarr" | "Radarr", raw: unknown, queue: Queue): Sample {
      const keys = collectNativeTransferKeys(
        kind,
        raw,
        new Set(queue.rows.map((row) => row.queueId)),
        identityKey,
      );
      return sample.parse({
        tick: clock(),
        observedAt: queue.observedAt,
        rows: queue.rows.map((row) => ({
          queueId: row.queueId,
          key: keys.get(row.queueId) ?? null,
          addedAt: row.telemetry?.addedAt ?? null,
          active: activeQueueRow(row),
          size: row.sizeBytes,
          remaining: row.remainingBytes,
        })),
      });
    },
    compare(current: Sample, scope: string, baseline?: string): Comparison {
      const ref = seal(current, scope);
      const common = {
        scope: "two-observed-queue-pages" as const,
        observationRef: ref,
        stagnationThresholdSeconds: queueComparisonThresholdSeconds,
      };
      const previous = baseline === undefined ? null : open(baseline, scope);
      const interval =
        previous === null ? NaN : Math.floor(current.tick - previous.tick);
      if (
        previous === null ||
        !Number.isSafeInteger(interval) ||
        interval < 1000 ||
        Date.parse(current.observedAt) <= Date.parse(previous.observedAt)
      )
        return {
          ...common,
          state:
            baseline === undefined
              ? "baseline-captured"
              : "baseline-unavailable",
          baselineObservedAt: null,
          intervalMilliseconds: null,
          rows: [],
        };
      return {
        ...common,
        state: "compared",
        baselineObservedAt: previous.observedAt,
        intervalMilliseconds: interval,
        rows: compareRows(previous, current, interval),
      };
    },
  };
}

/** Only validate values that can be derived from the current visible page;
 * native identity and the baseline are authenticated inside the reference. */
export function validQueueComparison(value: Comparison, queue: Queue) {
  if (value.state !== "compared")
    return (
      value.rows.length === 0 &&
      value.baselineObservedAt === null &&
      value.intervalMilliseconds === null
    );
  if (
    value.baselineObservedAt === null ||
    value.intervalMilliseconds === null ||
    value.intervalMilliseconds < 1000 ||
    Date.parse(value.baselineObservedAt) >= Date.parse(queue.observedAt) ||
    value.rows.length !== queue.rows.length
  )
    return false;
  const byId = new Map(queue.rows.map((row) => [row.queueId, row])),
    seen = new Set<number>();
  if (byId.size !== queue.rows.length) return false;
  for (const row of value.rows) {
    const current = byId.get(row.queueId);
    if (!current || seen.has(row.queueId)) return false;
    seen.add(row.queueId);
    if (row.state === "progress-observed") {
      if (
        row.bytesMoved === null ||
        row.bytesMoved <= 0 ||
        !comparableQueueRow(current) ||
        current.sizeBytes === null ||
        current.remainingBytes === null ||
        row.bytesMoved > current.sizeBytes - current.remainingBytes
      )
        return false;
      const expected = estimate(
        row.bytesMoved,
        value.intervalMilliseconds,
        current.remainingBytes,
      );
      if (
        row.averageBytesPerSecond !== expected.averageBytesPerSecond ||
        row.estimatedRemainingSeconds !== expected.estimatedRemainingSeconds
      )
        return false;
    } else if (
      row.state === "unchanged" ||
      row.state === "possible-stagnation"
    ) {
      if (
        row.bytesMoved !== 0 ||
        !comparableQueueRow(current) ||
        current.remainingBytes === null ||
        current.remainingBytes <= 0 ||
        (row.state === "possible-stagnation") !==
          value.intervalMilliseconds >=
            queueComparisonThresholdSeconds * 1000 ||
        row.averageBytesPerSecond !== null ||
        row.estimatedRemainingSeconds !== null
      )
        return false;
    } else if (
      row.bytesMoved !== null ||
      row.averageBytesPerSecond !== null ||
      row.estimatedRemainingSeconds !== null
    )
      return false;
  }
  return true;
}
