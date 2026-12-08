import { performance } from "node:perf_hooks";

const capacity = 5;
const windowMs = 30_000;

type Budget =
  { kind: "allowed" } | { kind: "limited"; retryAfterSeconds: number };

/**
 * One short, bounded budget for the dedicated setup listener, not for individual
 * IPs or accounts. Keep it separate from login or the normal application.
 */
export function createLocalBootstrapThrottle(
  readTime = () => performance.now(),
) {
  const starts: number[] = [];
  let previous = 0;
  return (): Budget => {
    const sample = readTime();
    if (!Number.isFinite(sample) || sample < 0) {
      return { kind: "limited", retryAfterSeconds: windowMs / 1000 };
    }
    const now = Math.max(previous, sample);
    previous = now;
    while (starts.length > 0 && now - starts[0]! >= windowMs) {
      starts.shift();
    }
    if (starts.length === capacity) {
      return {
        kind: "limited",
        retryAfterSeconds: Math.ceil((windowMs - (now - starts[0]!)) / 1000),
      };
    }
    starts.push(now);
    return { kind: "allowed" };
  };
}
