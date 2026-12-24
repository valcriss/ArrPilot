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
export const statusSeasonMonitoringPolicyAccessInput = z.strictObject({
  action: z.literal("season-policy-access-status"),
  draftId,
});
export const prepareSeasonMonitoringPolicyAccessInput = z.strictObject({
  action: z.literal("season-policy-access-prepare"),
  draftId,
  enable: z.boolean(),
});
export const confirmSeasonMonitoringPolicyAccessInput = z.strictObject({
  action: z.literal("season-policy-access-confirm"),
  draftId,
  enable: z.boolean(),
  proof: z.uuidv4(),
});
type Input =
  | z.infer<typeof statusSeasonMonitoringPolicyAccessInput>
  | z.infer<typeof prepareSeasonMonitoringPolicyAccessInput>
  | z.infer<typeof confirmSeasonMonitoringPolicyAccessInput>;
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readActiveArrBinding" | "runArrSeasonMonitoringPolicyLedger"
>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
const ttl = 120000;
/** Source-level enabling is separate from consent and from per-season policy execution.
 * No native request is made; review is bound to the exact active revision,
 * activation, grant epoch, actor and origin Web session. */
export function createActiveSeasonMonitoringPolicyAccess(
  {
    store,
    approval,
    openEnvelope,
    nativeQualified = () => false,
  }: {
    store: Store;
    approval: ReturnType<typeof parsePrivateArrApproval>;
    openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
    /** Internal gate only; default is closed until native qualification. */
    nativeQualified?: () => boolean;
  },
  clock = () => performance.now(),
) {
  const prepared = new Map<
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
    input: Input,
    permission: Permission,
  ) => {
    const denied = { state: "denied" } as const,
      stale = { state: "stale" } as const;
    if (
      !scope ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return denied;
    const pin = approval.find(input.draftId);
    if (!pin) return denied;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return denied;
    const keyDigest = Buffer.from(pin.keySha256, "hex");
    try {
      const now = clock();
      for (const [id, p] of prepared) if (now >= p.expires) prepared.delete(id);
      const access = await store.runArrSeasonMonitoringPolicyLedger(
        actor,
        "access",
        { source: input.draftId },
        digest,
      );
      const binding = await store.readActiveArrBinding(
        actor,
        input.draftId,
        pin.baseUrl,
        pin.address,
        keyDigest,
        openEnvelope,
      );
      if (
        access.state !== "access" ||
        !binding ||
        binding.kind !== "sonarr" ||
        binding.id !== input.draftId ||
        binding.baseUrl !== pin.baseUrl ||
        binding.revision !== access.revision ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return denied;
      if (input.action === "season-policy-access-status")
        return {
          state: "season-policy-access-status" as const,
          enabled: access.enabled,
          writeHeld: access.writeHeld,
          nativeQualified: nativeQualified(),
        };
      if (
        access.enabled === input.enable ||
        (input.enable && (access.writeHeld || !nativeQualified()))
      )
        return stale;
      if (input.action === "season-policy-access-prepare") {
        if (prepared.size >= 128)
          prepared.delete(prepared.keys().next().value!);
        const proof = randomUUID();
        prepared.set(proof, {
          actor,
          scope,
          sessionStamp: createHash("sha256").update(digest).digest("hex"),
          id: input.draftId,
          enable: input.enable,
          revision: access.revision,
          activationId: access.activationId,
          epoch: access.writeEpoch,
          expires: clock() + ttl,
        });
        return {
          state: "season-policy-access-preview" as const,
          enable: input.enable,
          proof,
          expiresInMs: ttl,
          effect: input.enable
            ? ("allow-explicit-exact-season-policy-only" as const)
            : ("revoke-season-policy-no-native-change" as const),
        };
      }
      const proof = prepared.get(input.proof);
      if (
        !proof ||
        proof.actor !== actor ||
        proof.scope !== scope ||
        proof.sessionStamp !==
          createHash("sha256").update(digest).digest("hex") ||
        proof.id !== input.draftId ||
        proof.enable !== input.enable
      )
        return stale;
      prepared.delete(input.proof);
      if (
        clock() >= proof.expires ||
        proof.revision !== access.revision ||
        proof.activationId !== access.activationId ||
        proof.epoch !== access.writeEpoch
      )
        return stale;
      if (
        permission.signal.aborted ||
        !(await permission.stillSignedIn()) ||
        (input.enable && !nativeQualified())
      )
        return denied;
      const changed = await store.runArrSeasonMonitoringPolicyLedger(
        actor,
        input.enable ? "grant" : "revoke",
        {
          source: input.draftId,
          activationId: proof.activationId,
          revision: proof.revision,
          expectedEpoch: proof.epoch,
        },
        digest,
      );
      if (
        input.enable ? changed.state !== "granted" : changed.state !== "revoked"
      )
        return stale;
      for (const [id, p] of prepared)
        if (p.actor === actor && p.id === input.draftId) prepared.delete(id);
      return {
        state: "season-policy-access-changed" as const,
        enabled: input.enable,
      };
    } catch {
      return denied;
    } finally {
      keyDigest.fill(0);
      digest.fill(0);
    }
  };
}
