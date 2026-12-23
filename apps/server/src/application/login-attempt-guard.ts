import { createHmac, randomBytes } from "node:crypto";
import { performance } from "node:perf_hooks";
import { canonicalIp } from "../network/canonical-ip.js";
import { normalizeAccountEmail } from "./account-email.js";

type Bucket = { failures: number[]; pending: number };
type Options = Readonly<{
  maxFailures?: number;
  windowMs?: number;
  maxParallel?: number;
  maxBuckets?: number;
  now?: () => number;
  onLimit?: () => void | Promise<void>;
}>;

function bounded(value: number, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError("Invalid login guard limit");
  }
  return value;
}

/** Volatile, process-local admission for the password factor. The caller must
 * provide a trusted peer address, never an unvalidated forwarding header. */
export function createLoginAttemptGuard(options: Options = {}) {
  const maxFailures = bounded(options.maxFailures ?? 5, 1, 25);
  const windowMs = bounded(options.windowMs ?? 900_000, 1, 3_600_000);
  const maxParallel = bounded(options.maxParallel ?? 2, 1, 4);
  const maxBuckets = bounded(options.maxBuckets ?? 4_096, 2, 16_384);
  const now = options.now ?? (() => performance.now());
  const secret = randomBytes(32);
  const buckets = new Map<string, Bucket>();
  let highWater = 0;
  let active = 0;
  let nextSweep = 0;

  const time = (): number => {
    const value = now();
    if (!Number.isFinite(value) || value < 0)
      throw new RangeError("Invalid login guard clock");
    highWater = Math.max(value, highWater);
    return highWater;
  };
  const key = (scope: "ip" | "identity", value: string) =>
    createHmac("sha256", secret)
      .update(scope)
      .update("\0")
      .update(value)
      .digest("base64url");
  const prune = (bucket: Bucket, at: number) => {
    while (
      bucket.failures[0] !== undefined &&
      bucket.failures[0] <= at - windowMs
    ) {
      bucket.failures.shift();
    }
  };

  function sweep(at: number) {
    if (at < nextSweep) return;
    nextSweep = at + Math.min(windowMs, 1_000);
    for (const [id, bucket] of buckets) {
      prune(bucket, at);
      if (bucket.pending === 0 && bucket.failures.length === 0)
        buckets.delete(id);
    }
  }

  return async function run<T extends object>(
    input: Readonly<{ peerIp: string; email: unknown }>,
    verify: () => Promise<T | null>,
  ): Promise<T | null> {
    if (active >= maxParallel) return null;
    const ip = canonicalIp(input.peerIp);
    if (ip === null) return null;
    const at = time();
    sweep(at);
    const identity = normalizeAccountEmail(input.email);
    const ids = [key("ip", ip)];
    if (identity) ids.push(key("identity", identity.key));
    const existing = ids.map((id) => buckets.get(id));
    for (const bucket of existing) {
      if (!bucket) continue;
      prune(bucket, at);
      if (bucket.failures.length + bucket.pending >= maxFailures) return null;
    }
    const missing = existing.filter((bucket) => !bucket).length;
    if (buckets.size + missing > maxBuckets) {
      // Active reservations and penalties are never evicted to admit new keys.
      return null;
    }
    const reserved = ids.map((id) => {
      const bucket = buckets.get(id) ?? { failures: [], pending: 0 };
      bucket.pending += 1;
      buckets.set(id, bucket);
      return { id, bucket };
    });
    active += 1;
    let result: T | null = null;
    let finishedAt = at;
    try {
      const candidate = await verify().catch(() => null);
      finishedAt = time();
      result = candidate;
      return result;
    } catch {
      // Includes a synchronous verifier error. If the clock failed, retain its high-water mark.
      try {
        finishedAt = time();
      } catch {
        finishedAt = highWater;
      }
      return null;
    } finally {
      active -= 1;
      let reachedLimit = false;
      for (const { id, bucket } of reserved) {
        bucket.pending -= 1;
        if (result === null) {
          // A verifier exception still consumes the attempt.
          bucket.failures.push(Math.max(finishedAt, highWater));
          if (bucket.failures.length === maxFailures) reachedLimit = true;
        }
        if (bucket.pending === 0 && bucket.failures.length === 0)
          buckets.delete(id);
      }
      // A limiter threshold was actually reached by failed verifications,
      // not merely parallel reservations. No identity leaves this guard.
      if (reachedLimit && options.onLimit)
        try {
          await options.onLimit();
        } catch {
          /* telemetry must not change the generic denial */
        }
    }
  };
}
