import { z } from "zod";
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
const transient = new WeakMap<Capability, NativeReleaseGrabPayload>();

/** Internal one-shot ephemeral bridge. It is not a write authorization;
 * the trusted caller must hold separate grab-specific live permission and
 * the durable ledger admission before the transport consumes it.
 * Raw native identity is not retained in result views/preparations/receipts. */
export async function withTransientNativeReleaseGrab<T>(
  rawIdentity: NativeReleaseGrabIdentity,
  rawPayload: unknown,
  execute: (cap: Capability) => Promise<T>,
): Promise<T | null> {
  const i = identity.safeParse(rawIdentity),
    p = nativeReleaseGrabPayload.safeParse(rawPayload);
  if (!i.success || !p.success) return null;
  const cap = Object.freeze({
    ...i.data,
    target: Object.freeze({ ...i.data.target }),
  });
  transient.set(cap, Object.freeze(p.data));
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
  const payload = transient.get(cap);
  if (!payload) return null;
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
  return payload;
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
