import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readCommandMigrationReview" | "confirmEmptyCommandMigrationReview"
>;
export const readCommandGateInput = z.strictObject({
  action: z.literal("command-gate"),
});
export const prepareCommandGateInput = z.strictObject({
  action: z.literal("command-gate-prepare"),
});
export const confirmCommandGateInput = z.strictObject({
  action: z.literal("command-gate-confirm"),
  proof: z.uuidv4(),
});
type Input =
  | z.infer<typeof readCommandGateInput>
  | z.infer<typeof prepareCommandGateInput>
  | z.infer<typeof confirmCommandGateInput>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
const ttl = 120000;
/** Local, explicitly confirmed administrator-only review. Proofs never
 * authorize a native command or a source, and are not usable for restored
 * installations, outstanding or historical command receipts. */
export function createCommandMigrationReview(
  store: Store,
  clock = () => performance.now(),
) {
  const prepared = new Map<
    string,
    { actor: string; scope: string; session: string; expires: number }
  >();
  return async (
    actor: string,
    sessionToken: string,
    scope: string,
    input: Input,
    permission: Permission,
  ) => {
    const denied = { state: "denied" } as const;
    const stale = { state: "stale" } as const;
    if (
      !scope ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return denied;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return denied;
    try {
      const session = Buffer.from(digest).toString("hex"),
        now = clock();
      for (const [k, v] of prepared) if (now >= v.expires) prepared.delete(k);
      const current = await store.readCommandMigrationReview(actor, digest);
      if (
        !current ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return denied;
      if (input.action === "command-gate")
        return { state: "command-gate", review: current } as const;
      if (
        current.state !== "migration-review" ||
        !current.canConfirmEmptyMigration
      )
        return stale;
      if (input.action === "command-gate-prepare") {
        if (prepared.size >= 128)
          prepared.delete(prepared.keys().next().value!);
        const proof = randomUUID();
        prepared.set(proof, { actor, scope, session, expires: clock() + ttl });
        return {
          state: "command-gate-preview",
          proof,
          expiresInMs: ttl,
          effect: "release-empty-migration-hold-only",
        } as const;
      }
      const proof = prepared.get(input.proof);
      if (
        !proof ||
        proof.actor !== actor ||
        proof.scope !== scope ||
        proof.session !== session ||
        clock() >= proof.expires
      )
        return stale;
      prepared.delete(input.proof);
      if (permission.signal.aborted || !(await permission.stillSignedIn()))
        return denied;
      const changed = await store.confirmEmptyCommandMigrationReview(
        actor,
        digest,
      );
      const reviewed = await store.readCommandMigrationReview(actor, digest);
      if (
        !changed ||
        reviewed?.state !== "migration-reviewed" ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return stale;
      return { state: "command-gate-reviewed", review: reviewed } as const;
    } catch {
      return denied;
    } finally {
      digest.fill(0);
    }
  };
}
