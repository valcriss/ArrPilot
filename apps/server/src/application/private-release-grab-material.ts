import { z } from "zod";
import type {
  ReleaseEvidenceFingerprints,
  ReleaseEvidenceContext,
  ReleaseEvidenceMaterial,
} from "./private-release-evidence-fingerprint.js";
import {
  isolatedReleaseTarget,
  type IsolatedReleaseTarget,
} from "./isolated-arr-release-projection.js";
import { duplicateEvidence } from "./private-arr-release-duplicate.js";

/** Only the fields consumed by the pinned v3 ReleaseController cache key.
 * A GUID is an opaque native value, sometimes containing a URL; it is never
 * interpreted as a destination or accepted from a Web/MCP request. No
 * override, quality, client selection or remapping fields can be serialized. */
export {
  nativeReleaseGrabPayload,
  type NativeReleaseGrabPayload,
} from "../network/release-grab-native-contract.js";
import {
  nativeReleaseGrabPayload,
  type NativeReleaseGrabPayload,
} from "../network/release-grab-native-contract.js";
const identity = z.strictObject({
  sourceId: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  operationId: z.uuidv4(),
  target: isolatedReleaseTarget,
});
export type NativeReleaseGrabIdentity = z.infer<typeof identity>;
type Capability = Readonly<NativeReleaseGrabIdentity>;
const transient = new WeakMap<
  Capability,
  { payload: NativeReleaseGrabPayload; evidence?: ReleaseEvidenceMaterial }
>();
const nativeEvidence = z.object({
  guid: z.string().min(1).max(8192),
  indexer: z.string().min(1).max(120),
  protocol: z.enum(["torrent", "usenet"]),
  infoHash: z
    .string()
    .regex(/^[A-Fa-f0-9]{40}$/u)
    .optional()
    .catch(undefined),
});

/** Internal one-shot ephemeral bridge. It is not a write authorization;
 * the trusted caller must hold separate grab-specific live permission and
 * the durable ledger admission before the transport consumes it.
 * Raw native identity is not retained in result views/preparations/receipts. */
export async function withTransientNativeReleaseGrab<T>(
  rawIdentity: NativeReleaseGrabIdentity,
  rawPayload: unknown,
  execute: (cap: Capability) => Promise<T>,
  rawEvidence?: unknown,
): Promise<T | null> {
  const i = identity.safeParse(rawIdentity),
    p = nativeReleaseGrabPayload.safeParse(rawPayload);
  if (!i.success || !p.success) return null;
  const cap = Object.freeze({
    ...i.data,
    target: Object.freeze({ ...i.data.target }),
  });
  const candidate = nativeEvidence.safeParse(rawEvidence);
  const evidence =
    candidate.success && candidate.data.guid === p.data.guid
      ? Object.freeze({
          guid: candidate.data.guid,
          indexer: candidate.data.indexer,
          protocol: candidate.data.protocol,
          ...(candidate.data.protocol === "torrent" && candidate.data.infoHash
            ? { infoHash: candidate.data.infoHash }
            : {}),
        })
      : undefined;
  transient.set(cap, {
    payload: Object.freeze(p.data),
    ...(evidence ? { evidence } : {}),
  });
  try {
    return await execute(cap);
  } finally {
    transient.delete(cap);
  }
}

/** The callback receives only a redacted identity object. Its payload can
 * be consumed once by the exact matching durable operation; a spread or
 * JSON round-trip cannot manufacture a valid capability. */
export function consumeTransientNativeReleaseGrab(
  cap: Capability,
  expected: NativeReleaseGrabIdentity,
): NativeReleaseGrabPayload | null {
  const material = transient.get(cap);
  if (!material) return null;
  // Misuse also consumes the one-shot capability, fail closed.
  transient.delete(cap);
  const x = identity.safeParse(expected);
  if (
    !x.success ||
    cap.sourceId !== x.data.sourceId ||
    cap.operationId !== x.data.operationId ||
    JSON.stringify(cap.target) !== JSON.stringify(x.data.target)
  )
    return null;
  return material.payload;
}

/** Derive only an opaque receipt fingerprint without exposing or consuming
 * the ephemeral release material; the verified transport still consumes it
 * once after admission. Copies and expired capabilities cannot be signed. */
export function fingerprintTransientNativeReleaseGrab(
  cap: Capability,
  scope: ReleaseEvidenceContext,
  signer: ReleaseEvidenceFingerprints,
) {
  const material = transient.get(cap);
  if (
    !material?.evidence ||
    scope.source !== cap.sourceId ||
    scope.operationId !== cap.operationId ||
    JSON.stringify(scope.target) !== JSON.stringify(cap.target)
  )
    return null;
  return signer.fingerprint(scope, material.evidence);
}

/** Initial deliberately conservative qualification: complete empty target-
 * filtered queue and history pages, freshly observed after the selected
 * release search. A no-match result with nonempty/incomplete/unavailable pages
 * is not a clear proof. Expanding this to comparable nonempty histories is
 * separate work; never infer absence of a duplicate from a first page. */
export function completeEmptyNativeDuplicateEvidence(
  raw: unknown,
  target: IsolatedReleaseTarget,
  after: number,
  now: number,
) {
  const check = duplicateEvidence.safeParse(raw);
  if (
    !check.success ||
    !Number.isSafeInteger(after) ||
    !Number.isSafeInteger(now) ||
    after <= 0 ||
    now < after ||
    now - after > 30000
  )
    return false;
  const e = check.data;
  if (
    e.nativeFilter !== (target.kind === "film" ? "movie" : "series") ||
    e.result !== "not-proven"
  )
    return false;
  return [e.queue, e.history].every(
    (p) =>
      p.state === "observed" &&
      p.totalRecords === 0 &&
      p.examined === 0 &&
      !p.more &&
      p.matches.length === 0 &&
      Date.parse(p.observedAt) >= after &&
      Date.parse(p.observedAt) <= now,
  );
}
