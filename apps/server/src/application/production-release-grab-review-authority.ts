import {
  isolatedReleaseTarget,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
import { z } from "zod";
type Authority = Readonly<{
  actor: string;
  scope: string;
  source: string;
  sessionId: string;
  target: IsolatedReleaseTarget;
  epoch: string;
  activationId: string;
}>;
const identity = (a: Authority) =>
  JSON.stringify([
    a.actor,
    a.scope,
    a.source,
    a.sessionId,
    a.target.kind === "film"
      ? ["film", a.target.movieId, a.target.tmdbId]
      : [
          "episode",
          a.target.seriesId,
          a.target.episodeId,
          a.target.seasonNumber,
          a.target.episodeNumber,
        ],
    a.epoch,
    a.activationId,
  ]);
const refSchema = z.uuidv4();
export function exactProductionReleaseGrabTarget(raw: unknown) {
  return isolatedReleaseTarget.safeParse(raw).success;
}
/** Production grant epochs are independent of the consultative cache. In
 * particular, revoking/regranting must never reactivate a cached selection. */
export function createProductionReleaseGrabReviewAuthority(clock = Date.now) {
  const refs = new Map<
    string,
    { key: string; rank: number; expires: number; confirmed: boolean }
  >();
  function prune(now: number) {
    for (const [ref, p] of refs) if (now >= p.expires) refs.delete(ref);
  }
  function match(a: Authority, ref: string) {
    const now = clock();
    prune(now);
    const p = refs.get(ref);
    return p && p.key === identity(a) ? p : null;
  }
  return {
    remember(a: Authority, ref: string, rank: number, expiresAt: string) {
      const now = clock(),
        expires = Date.parse(expiresAt);
      prune(now);
      if (
        !refSchema.safeParse(ref).success ||
        !Number.isSafeInteger(rank) ||
        rank < 1 ||
        rank > 120 ||
        !Number.isFinite(expires) ||
        expires <= now ||
        expires - now > 15 * 60000 ||
        !exactProductionReleaseGrabTarget(a.target)
      )
        return false;
      const key = identity(a);
      // One current reference per scope/target/rank; an older cached ref cannot be resurrected.
      for (const [old, p] of refs)
        if (p.key === key && p.rank === rank) refs.delete(old);
      if (refs.has(ref)) return false;
      if (refs.size >= 256) refs.delete(refs.keys().next().value!);
      refs.set(ref, { key, rank, expires, confirmed: false });
      return true;
    },
    admitsConfirmation(a: Authority, ref: string) {
      return match(a, ref) !== null;
    },
    confirm(
      a: Authority,
      ref: string,
      rank: number,
      emptyDuplicateEvidence: boolean,
    ) {
      const p = match(a, ref);
      if (!p || p.rank !== rank) return false;
      p.confirmed = emptyDuplicateEvidence;
      return true;
    },
    admitsExecution(a: Authority, ref: string) {
      return match(a, ref)?.confirmed === true;
    },
  };
}
