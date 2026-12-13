import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedArrFixtureCatalogue,
  createVerifiedArrStatus,
} from "./verified-arr-status.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readPrivateArrDraftBinding" | "readApprovedArrDraftKey"
>;

type Permission = Readonly<{
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;

/** Read-only, live inspection of an exact approved and still-disabled draft. */
export function createPrivateArrDraftInspection({
  approval,
  store,
  openEnvelope,
  connect = createLocalVerifiedArrChannel(),
}: {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: ReturnType<typeof createLocalVerifiedArrChannel>;
}) {
  return async (actor: string, draftId: string, permission: Permission) => {
    const selected = approval.find(draftId);
    if (selected === null) return { state: "not-approved" } as const;
    const signal = AbortSignal.any([
      permission.signal,
      AbortSignal.timeout(6000),
    ]);
    const digest = Buffer.from(selected.keySha256, "hex");
    try {
      const binding = () =>
        store.readPrivateArrDraftBinding(
          actor,
          draftId,
          selected.baseUrl,
          digest,
          openEnvelope,
        );
      const snapshot = await binding();
      if (snapshot === null) return { state: "draft-changed" } as const;
      const permit = {
        signal,
        async canContinue() {
          return (
            !signal.aborted &&
            (await permission.stillSignedIn()) &&
            (await binding())?.revision === snapshot.revision &&
            !signal.aborted
          );
        },
      };
      if (!(await permit.canContinue()))
        return { state: "draft-changed" } as const;
      const options = {
        admit: approval.admit,
        connect,
        readKey: (id: string, readSignal: AbortSignal) =>
          id !== draftId || readSignal.aborted
            ? Promise.resolve(null)
            : store.readApprovedArrDraftKey(
                actor,
                draftId,
                selected.baseUrl,
                digest,
                openEnvelope,
                snapshot.revision,
              ),
      };
      const input = {
        kind:
          snapshot.kind === "sonarr"
            ? ("Sonarr" as const)
            : ("Radarr" as const),
        instanceId: draftId,
        storedBaseUrl: snapshot.baseUrl,
        addresses: [selected.address],
      };
      const status = await createVerifiedArrStatus(options)(input, permit);
      if (!(await permit.canContinue()))
        return { state: "draft-changed" } as const;
      if (status.state !== "reachable")
        return { state: "unavailable" } as const;
      const catalogue = await createVerifiedArrFixtureCatalogue(options)(
        input,
        permit,
      );
      if (!(await permit.canContinue()))
        return { state: "draft-changed" } as const;
      if (catalogue === null) return { state: "unavailable" } as const;
      return {
        state: "available",
        version: status.version,
        ...catalogue,
      } as const;
    } catch {
      return { state: "unavailable" } as const;
    } finally {
      digest.fill(0);
    }
  };
}
