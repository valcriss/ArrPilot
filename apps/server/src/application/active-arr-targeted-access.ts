import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import { readWebSessionDigest } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
const draftId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const prepareTargetedAccessInput = z.strictObject({
  action: z.literal("targeted-access-prepare"),
  draftId,
  enable: z.boolean(),
});
export const confirmTargetedAccessInput = z.strictObject({
  action: z.literal("targeted-access-confirm"),
  draftId,
  enable: z.boolean(),
  proof: z.uuidv4(),
});
type Input =
  | z.infer<typeof prepareTargetedAccessInput>
  | z.infer<typeof confirmTargetedAccessInput>;
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readActiveArrBinding"
  | "readTargetedSearchAccess"
  | "changeTargetedSearchAccess"
>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
const ttl = 120000;
export function createActiveTargetedAccess(
  {
    store,
    approval,
    openEnvelope,
  }: {
    store: Store;
    approval: ReturnType<typeof parsePrivateArrApproval>;
    openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  },
  clock = () => performance.now(),
) {
  const prepared = new Map<
    string,
    {
      actor: string;
      scope: string;
      id: string;
      enable: boolean;
      revision: string;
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
    const keyDigest = Buffer.from(pin.keySha256, "hex");
    try {
      const now = clock();
      for (const [k, v] of prepared) if (now >= v.expires) prepared.delete(k);
      const access = await store.readTargetedSearchAccess(actor, input.draftId);
      const binding = await store.readActiveArrBinding(
        actor,
        input.draftId,
        pin.baseUrl,
        pin.address,
        keyDigest,
        openEnvelope,
      );
      if (
        !access ||
        !binding ||
        binding.id !== input.draftId ||
        binding.baseUrl !== pin.baseUrl ||
        binding.revision !== access.revision ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return denied;
      if (access.enabled === input.enable) return stale;
      if (input.action === "targeted-access-prepare") {
        if (prepared.size >= 128)
          prepared.delete(prepared.keys().next().value!);
        const proof = randomUUID();
        prepared.set(proof, {
          actor,
          scope,
          id: input.draftId,
          enable: input.enable,
          revision: access.revision,
          epoch: access.writeEpoch,
          expires: clock() + ttl,
        });
        return {
          state: "targeted-access-preview" as const,
          enable: input.enable,
          proof,
          expiresInMs: ttl,
          effect: input.enable
            ? ("allow-explicit-targeted-search-only" as const)
            : ("revoke-targeted-search-no-transfer-cancellation" as const),
        };
      }
      const proof = prepared.get(input.proof);
      if (
        !proof ||
        proof.actor !== actor ||
        proof.scope !== scope ||
        proof.id !== input.draftId ||
        proof.enable !== input.enable
      )
        return stale;
      prepared.delete(input.proof);
      if (
        clock() >= proof.expires ||
        proof.revision !== access.revision ||
        proof.epoch !== access.writeEpoch
      )
        return stale;
      const sessionDigest = readWebSessionDigest(sessionToken);
      if (!sessionDigest) return denied;
      try {
        if (permission.signal.aborted || !(await permission.stillSignedIn()))
          return denied;
        const changed = await store.changeTargetedSearchAccess(
          actor,
          {
            id: binding.id,
            revision: binding.revision,
            expectedEpoch: proof.epoch,
            enable: input.enable,
          },
          sessionDigest,
        );
        if (!changed) return stale;
        for (const [k, v] of prepared)
          if (v.actor === actor && v.id === input.draftId) prepared.delete(k);
        return {
          state: "targeted-access-changed" as const,
          enabled: input.enable,
        };
      } finally {
        sessionDigest.fill(0);
      }
    } catch {
      return denied;
    } finally {
      keyDigest.fill(0);
    }
  };
}
