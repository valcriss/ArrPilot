import {
  createHmac,
  createSecretKey,
  hkdfSync,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";

// Internal receipt evidence only. A dedicated derived key separates this
// purpose from encryption and other application HMACs. A generation marker
// detects rotations even where the installation's human-facing key ID is
// retained. A missing/wrong generation never means no duplicate or no match.
const hex = z.string().regex(/^[0-9a-f]{64}$/u);
export const releaseEvidenceFingerprint = z
  .strictObject({
    version: z.literal(1),
    generation: hex,
    scope: hex,
    reference: hex.optional(),
    torrent: hex.optional(),
  })
  .refine(
    (value) => value.reference !== undefined || value.torrent !== undefined,
  );
export type ReleaseEvidenceFingerprint = z.infer<
  typeof releaseEvidenceFingerprint
>;
const context = z.strictObject({
  actor: z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u),
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  activationId: z.uuidv4(),
  operationId: z.uuidv4(),
  target: isolatedReleaseTarget,
});
export type ReleaseEvidenceContext = z.infer<typeof context>;
const material = z
  .strictObject({
    protocol: z.enum(["torrent", "usenet"]),
    guid: z
      .string()
      .min(1)
      .max(8192)
      .refine((v) => v.trim().length > 0)
      .optional(),
    indexer: z
      .string()
      .min(1)
      .max(120)
      .refine((v) => v.trim().length > 0)
      .optional(),
    infoHash: z
      .string()
      .regex(/^[A-Fa-f0-9]{40}$/u)
      .optional(),
  })
  .refine(
    (v) =>
      (v.guid === undefined) === (v.indexer === undefined) &&
      (v.infoHash === undefined || v.protocol === "torrent") &&
      (v.guid !== undefined || v.infoHash !== undefined),
  );
export type ReleaseEvidenceMaterial = z.infer<typeof material>;
export type ReleaseEvidenceComparison =
  | { state: "match"; basis: "torrent-hash" | "reported-reference" }
  | { state: "no-match" | "unavailable" | "conflicting" };
const same = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));

/** No raw material, key, fingerprint or generation is ever public. Callers
 * persist only the bounded projection and verify current owner/activation.
 * Sign and compare remain in the trusted local installation process. */
export function createReleaseEvidenceFingerprints(installationKey: Buffer) {
  if (!Buffer.isBuffer(installationKey) || installationKey.length !== 32)
    throw new TypeError("Invalid installation evidence key");
  const derived = Buffer.from(
    hkdfSync(
      "sha256",
      installationKey,
      Buffer.from("arrpilot-release-evidence-key-v1"),
      Buffer.from("receipt-fingerprint"),
      32,
    ),
  );
  const key = createSecretKey(derived);
  derived.fill(0);
  const h = (input: unknown) =>
    createHmac("sha256", key).update(JSON.stringify(input)).digest("hex");
  const generation = h(["arrpilot-release-evidence-generation-v1"]);
  function scopeOf(rawContext: unknown) {
    const c = context.safeParse(rawContext);
    if (!c.success) return null;
    const t = c.data.target;
    return [
      c.data.actor,
      c.data.source,
      c.data.activationId,
      c.data.operationId,
      t.kind === "film"
        ? [t.kind, t.movieId, t.tmdbId]
        : [t.kind, t.seriesId, t.episodeId, t.seasonNumber, t.episodeNumber],
    ];
  }
  function canCompare(rawStored: unknown, rawContext: unknown) {
    const p = releaseEvidenceFingerprint.safeParse(rawStored),
      scope = scopeOf(rawContext);
    return (
      p.success &&
      scope !== null &&
      same(p.data.generation, generation) &&
      same(p.data.scope, h(["arrpilot-release-evidence-scope-v1", scope]))
    );
  }
  function fingerprint(
    rawContext: unknown,
    rawMaterial: unknown,
  ): ReleaseEvidenceFingerprint | null {
    const scope = scopeOf(rawContext),
      m = material.safeParse(rawMaterial);
    if (scope === null || !m.success) return null;
    const r = m.data;
    return {
      version: 1,
      generation,
      scope: h(["arrpilot-release-evidence-scope-v1", scope]),
      ...(r.guid && r.indexer
        ? {
            reference: h([
              "arrpilot-release-evidence-reference-v1",
              scope,
              r.protocol,
              r.guid,
              r.indexer,
            ]),
          }
        : {}),
      ...(r.infoHash
        ? {
            torrent: h([
              "arrpilot-release-evidence-torrent-v1",
              scope,
              r.infoHash.toUpperCase(),
            ]),
          }
        : {}),
    };
  }
  function compare(
    rawStored: unknown,
    rawContext: unknown,
    rawMaterial: unknown,
  ): ReleaseEvidenceComparison {
    const p = releaseEvidenceFingerprint.safeParse(rawStored);
    if (!p.success || !same(p.data.generation, generation))
      return { state: "unavailable" };
    const actual = fingerprint(rawContext, rawMaterial);
    if (!actual || !same(p.data.scope, actual.scope))
      return { state: "unavailable" };
    const stored = p.data;
    const reference =
      stored.reference && actual.reference
        ? same(stored.reference, actual.reference)
        : undefined;
    const torrent =
      stored.torrent && actual.torrent
        ? same(stored.torrent, actual.torrent)
        : undefined;
    // Same torrent hash is strong content identity even if different indexer
    // references; same reported reference with conflicting hash is ambiguous.
    if (torrent === true) return { state: "match", basis: "torrent-hash" };
    if (reference === true && torrent === false)
      return { state: "conflicting" };
    if (reference === true)
      return { state: "match", basis: "reported-reference" };
    if (
      (stored.reference && reference === undefined) ||
      (stored.torrent && torrent === undefined)
    )
      return { state: "unavailable" };
    return { state: "no-match" };
  }
  return Object.freeze({ fingerprint, compare, canCompare });
}

export type ReleaseEvidenceFingerprints = ReturnType<
  typeof createReleaseEvidenceFingerprints
>;
