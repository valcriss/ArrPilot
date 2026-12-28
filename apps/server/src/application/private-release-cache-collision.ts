import { createHmac, randomBytes } from "node:crypto";
import type { IsolatedReleaseTarget } from "./isolated-arr-release-projection.js";

// Native ReleaseController caches by GUID/indexer, not by media. This bounded
// process-local record is negative evidence only: a pair already observed
// against two targets in one binding is unsafe. It never certifies that a
// different Arr client has not changed the cache, or persists raw identities.
// Both pinned native controllers keep decisions in their cache for 30 min.
// The local negative evidence must last at least that long; renew on every
// observation, independently of the shorter 15-minute viewing session.
const horizon = 30 * 60_000;
type Entry = { target: string; ambiguous: boolean; expires: number };
type Binding = { entries: Map<string, Entry>; blockedUntil: number };
export function createNativeReleaseCollisionRegistry(
  clock: () => number = () => performance.now(),
  maxBindings = 16,
  maxPairs = 4096,
) {
  const secret = randomBytes(32);
  const bindings = new Map<string, Binding>();
  let untrackedUntil = 0;
  const hash = (domain: string, value: unknown) =>
    createHmac("sha256", secret)
      .update(JSON.stringify([domain, value]))
      .digest("hex");
  const bindingKey = (source: string, revision: string) =>
    hash("arrpilot-collision-binding-v1", [source, revision]);
  const targetKey = (target: IsolatedReleaseTarget) =>
    hash(
      "arrpilot-collision-target-v1",
      target.kind === "film"
        ? [target.kind, target.movieId, target.tmdbId]
        : [
            target.kind,
            target.seriesId,
            target.episodeId,
            target.seasonNumber,
            target.episodeNumber,
          ],
    );
  function prune(binding: Binding, now: number) {
    for (const [pair, entry] of binding.entries)
      if (entry.expires <= now) binding.entries.delete(pair);
  }
  return {
    observe(
      source: string,
      revision: string,
      target: IsolatedReleaseTarget,
      opaquePairKeys: Iterable<string>,
    ) {
      const now = clock(),
        scope = bindingKey(source, revision),
        media = targetKey(target);
      let binding = bindings.get(scope);
      if (!binding) {
        if (bindings.size >= maxBindings)
          for (const [key, existing] of bindings) {
            prune(existing, now);
            if (existing.entries.size === 0 && existing.blockedUntil <= now)
              bindings.delete(key);
          }
        if (untrackedUntil > now || bindings.size >= maxBindings) {
          untrackedUntil = now + horizon;
          return;
        }
        binding = { entries: new Map(), blockedUntil: 0 };
        bindings.set(scope, binding);
      }
      prune(binding, now);
      for (const opaquePair of opaquePairKeys) {
        const pair = hash("arrpilot-collision-pair-v1", [scope, opaquePair]);
        const existing = binding.entries.get(pair);
        if (!existing && binding.entries.size >= maxPairs) {
          // Do not evict live evidence to admit more writes. A saturated
          // binding has incomplete local evidence until its horizon expires.
          binding.blockedUntil = now + horizon;
          continue;
        }
        binding.entries.set(pair, {
          target: existing?.target ?? media,
          ambiguous:
            existing !== undefined &&
            (existing.ambiguous || existing.target !== media),
          expires: now + horizon,
        });
      }
    },
    permitsKnownPair(
      source: string,
      revision: string,
      target: IsolatedReleaseTarget,
      opaquePair: string | undefined,
    ) {
      if (opaquePair === undefined) return false;
      const scope = bindingKey(source, revision),
        binding = bindings.get(scope),
        now = clock();
      if (!binding || binding.blockedUntil > now) return false;
      const entry = binding.entries.get(
        hash("arrpilot-collision-pair-v1", [scope, opaquePair]),
      );
      return (
        entry !== undefined &&
        entry.expires > now &&
        !entry.ambiguous &&
        entry.target === targetKey(target)
      );
    },
  };
}
export type NativeReleaseCollisionRegistry = ReturnType<
  typeof createNativeReleaseCollisionRegistry
>;

// Shared across private Web and OAuth MCP inspection instances, without any
// readable state or per-actor information exposed through either channel.
export const nativeReleaseCollisionRegistry =
  createNativeReleaseCollisionRegistry();
