import { randomUUID } from "node:crypto";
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
export const statusMovieAdditionAccessInput = z.strictObject({
  action: z.literal("movie-addition-access-status"),
  draftId,
});
export const prepareMovieAdditionAccessInput = z.strictObject({
  action: z.literal("movie-addition-access-prepare"),
  draftId,
  enable: z.boolean(),
});
export const confirmMovieAdditionAccessInput = z.strictObject({
  action: z.literal("movie-addition-access-confirm"),
  draftId,
  enable: z.boolean(),
  proof: z.uuidv4(),
});
type Input =
  | z.infer<typeof statusMovieAdditionAccessInput>
  | z.infer<typeof prepareMovieAdditionAccessInput>
  | z.infer<typeof confirmMovieAdditionAccessInput>;
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readActiveArrBinding" | "runArrMovieAdditionLedger"
>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
const ttl = 120000;
/** Source-level enabling is separate from consent and from per-movie execution.
 * No native request is made; review is bound to the exact active revision,
 * activation, grant epoch, actor and origin Web session. */
export function createActiveMovieAdditionAccess(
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
      const access = await store.runArrMovieAdditionLedger(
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
        binding.kind !== "radarr" ||
        binding.id !== input.draftId ||
        binding.baseUrl !== pin.baseUrl ||
        binding.revision !== access.revision ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return denied;
      if (input.action === "movie-addition-access-status")
        return {
          state: "movie-addition-access-status" as const,
          enabled: access.enabled,
          writeHeld: access.writeHeld,
        };
      if (access.enabled === input.enable || (input.enable && access.writeHeld))
        return stale;
      if (input.action === "movie-addition-access-prepare") {
        if (prepared.size >= 128)
          prepared.delete(prepared.keys().next().value!);
        const proof = randomUUID();
        prepared.set(proof, {
          actor,
          scope,
          id: input.draftId,
          enable: input.enable,
          revision: access.revision,
          activationId: access.activationId,
          epoch: access.writeEpoch,
          expires: clock() + ttl,
        });
        return {
          state: "movie-addition-access-preview" as const,
          enable: input.enable,
          proof,
          expiresInMs: ttl,
          effect: input.enable
            ? ("allow-explicit-movie-addition-only" as const)
            : ("revoke-movie-addition-no-native-removal" as const),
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
        proof.activationId !== access.activationId ||
        proof.epoch !== access.writeEpoch
      )
        return stale;
      if (permission.signal.aborted || !(await permission.stillSignedIn()))
        return denied;
      const changed = await store.runArrMovieAdditionLedger(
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
        state: "movie-addition-access-changed" as const,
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
