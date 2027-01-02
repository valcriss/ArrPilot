import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";

// Internal, not mounted: these contracts carry only opaque references from
// the group-specific exact release review, never a native GUID/indexer/key.
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
export const releaseGroupSelection = z.strictObject({
  target: isolatedReleaseTarget,
  sessionId: z.uuidv4(),
  preparationRef: z.uuidv4(),
  rank: z.int().min(1).max(120),
});
const selection = releaseGroupSelection;
export type ReleaseGroupSelection = z.infer<typeof selection>;
const targetKey = (t: ReleaseGroupSelection["target"]) =>
  t.kind === "film"
    ? ["film", t.movieId, t.tmdbId]
    : ["episode", t.seriesId, t.episodeId, t.seasonNumber, t.episodeNumber];
const selectionKey = (s: ReleaseGroupSelection) =>
  JSON.stringify([targetKey(s.target), s.sessionId, s.preparationRef, s.rank]);
const items = z
  .array(selection)
  .min(2)
  .max(10)
  .refine(
    (rows) =>
      rows.every((r) => r.target.kind === rows[0]!.target.kind) &&
      new Set(
        rows.map((r) =>
          r.target.kind === "film" ? r.target.movieId : r.target.episodeId,
        ),
      ).size === rows.length &&
      new Set(rows.map((r) => r.sessionId)).size === rows.length &&
      new Set(rows.map((r) => r.preparationRef)).size === rows.length,
  );
/** Stable public child identity derived solely from the already reviewed
 * opaque selection. The trusted staging layer must bind this exact ID before
 * exposing a native payload; group receipt lookup remains possible even if
 * the aggregate execute response is lost. */
export function releaseGroupChildId(
  groupRef: string,
  sourceId: string,
  position: number,
  raw: unknown,
) {
  const item = selection.safeParse(raw);
  if (
    !z.uuidv4().safeParse(groupRef).success ||
    !source.safeParse(sourceId).success ||
    !Number.isInteger(position) ||
    position < 1 ||
    position > 10 ||
    !item.success
  )
    return null;
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-native-release-group-child-v1",
        groupRef,
        sourceId,
        position,
        selectionKey(item.data),
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20)
  );
}
export const releaseGroupPrepareInput = z.strictObject({ source, items });
export const releaseGroupExecuteInput = releaseGroupPrepareInput.extend({
  groupRef: z.uuidv4(),
  planDigest: digest,
  confirmedByUser: z.literal(true),
});
export const releaseGroupCancelInput = z.strictObject({
  source,
  groupRef: z.uuidv4(),
  planDigest: digest,
});
const identitySchema = z.strictObject({
  actor: z.string().min(1).max(128),
  scope: z.string().min(1).max(256),
  source,
  revision: digest,
  activationId: z.uuidv4(),
  writeEpoch: z.uuidv4(),
});
export type ReleaseGroupPlanIdentity = z.infer<typeof identitySchema>;
// Only the internal exact compatibility/duplicate-evidence review may
// construct these observations. The raw client request never supplies them.
const verifiedSchema = z.strictObject({
  selection,
  expiresAt: z.iso.datetime(),
  evidenceDigest: digest,
  releaseIdentityDigest: digest,
});
export type VerifiedReleaseGroupSelection = z.infer<typeof verifiedSchema>;
type FrozenSelection = Readonly<
  Omit<ReleaseGroupSelection, "target"> & {
    target: Readonly<ReleaseGroupSelection["target"]>;
  }
>;
type FrozenVerified = Readonly<
  Omit<VerifiedReleaseGroupSelection, "selection"> & {
    selection: FrozenSelection;
  }
>;
const identityKey = (i: ReleaseGroupPlanIdentity) =>
  JSON.stringify([
    i.actor,
    i.scope,
    i.source,
    i.revision,
    i.activationId,
    i.writeEpoch,
  ]);
type Plan = Readonly<{
  key: string;
  groupRef: string;
  planDigest: string;
  expires: number;
  entries: readonly FrozenVerified[];
  childIds: readonly string[];
  state: "ready" | "consumed" | "cancelled";
}>;
const maxAgeMs = 15 * 60000;

/** Private bounded one-use group review. Preparation is never permission to
 * grab: the trusted caller must revalidate current OAuth/source/MFA and fresh
 * native compatibility plus duplicate evidence for every exact child.
 * An expired/cancelled/consumed reference is unavailable, not authorization
 * to recreate a previous selection. Durable child receipts are separate. */
export function createProductionReleaseGroupPlans(
  clock = Date.now,
  reference: () => string = randomUUID,
) {
  const plans = new Map<string, Plan>(),
    claimed = new Map<string, number>();
  const prune = (now: number) => {
    for (const [ref, p] of plans) if (p.expires <= now) plans.delete(ref);
    for (const [ref, expiry] of claimed) if (expiry <= now) claimed.delete(ref);
  };
  function current(identity: unknown, input: unknown, execute: boolean) {
    const i = identitySchema.safeParse(identity),
      execution = execute ? releaseGroupExecuteInput.safeParse(input) : null,
      q = execution ?? releaseGroupCancelInput.safeParse(input),
      now = clock();
    prune(now);
    if (!i.success || !q.success || i.data.source !== q.data.source)
      return null;
    const p = plans.get(q.data.groupRef);
    if (
      !p ||
      p.state !== "ready" ||
      p.key !== identityKey(i.data) ||
      p.planDigest !== q.data.planDigest
    )
      return null;
    if (
      execution &&
      (!execution.success ||
        execution.data.items.length !== p.entries.length ||
        execution.data.items.some(
          (s, n) => selectionKey(s) !== selectionKey(p.entries[n]!.selection),
        ))
    )
      return null;
    return p;
  }
  return {
    prepare(identity: unknown, raw: unknown, verified: unknown) {
      const i = identitySchema.safeParse(identity),
        q = releaseGroupPrepareInput.safeParse(raw),
        proof = z.array(verifiedSchema).min(2).max(10).safeParse(verified),
        now = clock();
      prune(now);
      if (
        !i.success ||
        !q.success ||
        !proof.success ||
        i.data.source !== q.data.source ||
        proof.data.length !== q.data.items.length ||
        plans.size >= 128 ||
        claimed.size + proof.data.length > 1280 ||
        new Set(proof.data.map((x) => x.releaseIdentityDigest)).size !==
          proof.data.length
      )
        return null;
      const expiries = proof.data.map((x) => Date.parse(x.expiresAt));
      if (
        proof.data.some(
          (x, n) =>
            selectionKey(x.selection) !== selectionKey(q.data.items[n]!) ||
            claimed.has(x.selection.preparationRef) ||
            !Number.isSafeInteger(expiries[n]) ||
            expiries[n]! <= now ||
            expiries[n]! - now > maxAgeMs,
        )
      )
        return null;
      const groupRef = reference();
      if (!z.uuidv4().safeParse(groupRef).success || plans.has(groupRef))
        return null;
      const key = identityKey(i.data),
        expires = Math.min(...expiries),
        entries = Object.freeze(
          proof.data.map((e) =>
            Object.freeze({
              ...e,
              selection: Object.freeze({
                ...e.selection,
                target: Object.freeze({ ...e.selection.target }),
              }),
            }),
          ),
        );
      const planDigest = createHash("sha256")
        .update(
          JSON.stringify([
            "arrpilot-production-release-group-plan-v1",
            key,
            groupRef,
            entries.map((e) => [
              selectionKey(e.selection),
              e.evidenceDigest,
              e.releaseIdentityDigest,
              e.expiresAt,
            ]),
          ]),
        )
        .digest("hex");
      const ids = entries.map((e, n) =>
        releaseGroupChildId(groupRef, i.data.source, n + 1, e.selection),
      );
      if (ids.some((id) => id === null)) return null;
      const childIds = Object.freeze(
        ids.filter((id): id is string => id !== null),
      );
      if (new Set(childIds).size !== entries.length) return null;
      for (const [n, e] of entries.entries())
        claimed.set(e.selection.preparationRef, expiries[n]!);
      const p: Plan = Object.freeze({
        key,
        groupRef,
        planDigest,
        expires,
        entries,
        childIds,
        state: "ready",
      });
      plans.set(groupRef, p);
      return Object.freeze({
        groupRef,
        planDigest,
        expiresAt: new Date(expires).toISOString(),
        items: Object.freeze(entries.map((e) => e.selection)),
        childIds: p.childIds,
      });
    },
    consume(identity: unknown, input: unknown) {
      const p = current(identity, input, true);
      if (!p) return null;
      plans.set(p.groupRef, Object.freeze({ ...p, state: "consumed" }));
      return Object.freeze({
        groupRef: p.groupRef,
        planDigest: p.planDigest,
        entries: p.entries,
        childIds: p.childIds,
      });
    },
    cancel(identity: unknown, input: unknown) {
      const p = current(identity, input, false);
      if (!p) return false;
      plans.set(p.groupRef, Object.freeze({ ...p, state: "cancelled" }));
      return true;
    },
  };
}
