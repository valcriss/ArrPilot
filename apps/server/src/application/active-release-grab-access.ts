import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import {
  readWebSessionDigest,
  type createSecretEnvelope,
} from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";

const draftId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const releaseGrabAccessInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("release-grab-access-status"), draftId }),
  z.strictObject({
    action: z.literal("release-grab-access-prepare"),
    draftId,
    enable: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("release-grab-access-confirm"),
    draftId,
    enable: z.boolean(),
    proof: z.uuidv4(),
  }),
]);
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readActiveArrBinding" | "readReleaseGrabAccess" | "changeReleaseGrabAccess"
>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
const ttl = 120000;

/** Dormant owner-only source grant review. This is not a per-release approval:
 * it never requests a release and cannot authorize a different operation.
 * Enabling is unavailable until the pinned native contract is qualified;
 * status and revocation remain available even if qualification is withdrawn. */
export function createActiveReleaseGrabAccess(
  {
    store,
    approval,
    openEnvelope,
    nativeQualified = () => false,
  }: {
    store: Store;
    approval: ReturnType<typeof parsePrivateArrApproval>;
    openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
    nativeQualified?: () => boolean;
  },
  clock = () => performance.now(),
) {
  const proofs = new Map<
    string,
    {
      actor: string;
      scope: string;
      sessionStamp: string;
      id: string;
      enable: boolean;
      revision: string;
      activationId: string;
      epoch: string | null;
      expires: number;
    }
  >();
  return async (
    actor: string,
    sessionToken: string,
    scope: string,
    request: unknown,
    permission: Permission,
  ) => {
    const denied = { state: "denied" } as const,
      stale = { state: "stale" } as const;
    const parsed = releaseGrabAccessInput.safeParse(request);
    if (
      !parsed.success ||
      !scope ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return denied;
    const input = parsed.data;
    const pin = approval.find(input.draftId);
    if (!pin) return denied;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return denied;
    const sessionStamp = createHash("sha256")
      .update("release-grab-access-v1")
      .update(digest)
      .digest("hex");
    const pinDigest = Buffer.from(pin.keySha256, "hex");
    try {
      const current = async () => {
        if (permission.signal.aborted || !(await permission.stillSignedIn()))
          return null;
        const access = await store.readReleaseGrabAccess(
          actor,
          input.draftId,
          digest,
        );
        const binding = await store.readActiveArrBinding(
          actor,
          input.draftId,
          pin.baseUrl,
          pin.address,
          pinDigest,
          openEnvelope,
        );
        if (
          !access ||
          !binding ||
          binding.id !== input.draftId ||
          access.id !== binding.id ||
          binding.baseUrl !== pin.baseUrl ||
          binding.revision !== access.revision ||
          permission.signal.aborted ||
          !(await permission.stillSignedIn())
        )
          return null;
        return access;
      };
      for (const [k, p] of proofs) if (clock() >= p.expires) proofs.delete(k);
      const access = await current();
      if (!access) return denied;
      if (input.action === "release-grab-access-status")
        return {
          state: "release-grab-access-status" as const,
          enabled: access.enabled,
          writeHeld: access.writeHeld,
          qualified: nativeQualified(),
        };
      if (
        access.enabled === input.enable ||
        (input.enable && (!nativeQualified() || access.writeHeld))
      )
        return stale;
      if (input.action === "release-grab-access-prepare") {
        if (proofs.size >= 128) {
          const first = proofs.keys().next().value;
          if (first) proofs.delete(first);
        }
        const proof = randomUUID();
        proofs.set(proof, {
          actor,
          scope,
          sessionStamp,
          id: input.draftId,
          enable: input.enable,
          revision: access.revision,
          activationId: access.activationId,
          epoch: access.writeEpoch,
          expires: clock() + ttl,
        });
        return {
          state: "release-grab-access-preview" as const,
          enable: input.enable,
          proof,
          expiresInMs: ttl,
          effect: input.enable
            ? ("allow-explicit-release-grab-only" as const)
            : ("revoke-release-grab-no-transfer-cancellation" as const),
        };
      }
      const prior = proofs.get(input.proof);
      if (
        !prior ||
        prior.actor !== actor ||
        prior.scope !== scope ||
        prior.sessionStamp !== sessionStamp ||
        prior.id !== input.draftId ||
        prior.enable !== input.enable
      )
        return stale;
      proofs.delete(input.proof);
      if (
        clock() >= prior.expires ||
        prior.revision !== access.revision ||
        prior.activationId !== access.activationId ||
        prior.epoch !== access.writeEpoch ||
        (input.enable && (!nativeQualified() || access.writeHeld))
      )
        return stale;
      if (
        permission.signal.aborted ||
        !(await permission.stillSignedIn()) ||
        (input.enable && !nativeQualified())
      )
        return denied;
      const changed = await store.changeReleaseGrabAccess(
        actor,
        {
          id: input.draftId,
          revision: prior.revision,
          expectedEpoch: prior.epoch,
          enable: input.enable,
        },
        digest,
      );
      if (!changed) return stale;
      for (const [k, p] of proofs)
        if (p.actor === actor && p.id === input.draftId) proofs.delete(k);
      return {
        state: "release-grab-access-changed" as const,
        enabled: input.enable,
      };
    } catch {
      return denied;
    } finally {
      digest.fill(0);
      pinDigest.fill(0);
    }
  };
}
