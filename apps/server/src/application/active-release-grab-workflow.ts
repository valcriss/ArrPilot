import { z } from "zod";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import type { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { isolatedReleaseLookup } from "./isolated-arr-release-projection.js";
import { createActiveReleaseGrabExecution } from "./active-release-grab-execution.js";

const sourceId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const releaseGrabConfirmInput = z.strictObject({
  source: sourceId,
  target: isolatedReleaseLookup,
  sessionId: z.uuidv4(),
  preparationRef: z.uuidv4(),
  confirmed: z.literal(true),
});
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readReleaseGrabAccess" | "readActiveReleaseGrabKey" | "runArrCommandLedger"
>;
type Cap = Readonly<{
  actor: string;
  scope: string;
  channel: "web" | "mcp";
  sessionDigest: Uint8Array;
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
  /** Must independently verify this exact source and current dedicated
   * channel consent; a regular release-search or targeted-search grant is not sufficient. */
  stillChannelAuthorized: (source: string) => Promise<boolean>;
}>;

/** Internal composition only (not registered as a tool or route). Uses the
 * same inspection session that produced the consultative selection receipt.
 * The pinned native qualification remains off until independently proved. */
export function createActiveReleaseGrabWorkflow({
  store,
  inspection,
  approval,
  openEnvelope,
  connect,
  nativeQualified = () => false,
}: {
  store: Store;
  inspection: Pick<
    ReturnType<typeof createPrivateArrDraftInspection>,
    "stageReleaseGrab"
  >;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: NonNullable<
    Parameters<typeof createActiveReleaseGrabExecution>[0]["connect"]
  >;
  nativeQualified?: () => boolean;
}) {
  const execute = createActiveReleaseGrabExecution({
    store,
    approval,
    openEnvelope,
    ...(connect ? { connect } : {}),
    nativeQualified,
  });
  return async (cap: Cap, request: unknown) => {
    const denied = { state: "not-qualified" } as const;
    const parsed = releaseGrabConfirmInput.safeParse(request);
    if (
      !parsed.success ||
      !cap.actor ||
      !cap.scope ||
      (cap.channel !== "web" && cap.channel !== "mcp") ||
      !(cap.sessionDigest instanceof Uint8Array) ||
      cap.sessionDigest.length !== 32 ||
      cap.signal.aborted
    )
      return denied;
    const input = parsed.data;
    const token = new Uint8Array(cap.sessionDigest);
    try {
      const authorized = async () =>
        nativeQualified() &&
        !cap.signal.aborted &&
        (await cap.stillSignedIn()) &&
        (await cap.stillChannelAuthorized(input.source)) &&
        !cap.signal.aborted;
      if (!(await authorized()) || !approval.find(input.source)) return denied;
      const snapshot = await store.readReleaseGrabAccess(
        cap.actor,
        input.source,
        token,
      );
      if (
        !snapshot?.enabled ||
        snapshot.writeHeld ||
        !snapshot.writeEpoch ||
        snapshot.id !== input.source ||
        !(await authorized())
      )
        return denied;
      const epoch = snapshot.writeEpoch;
      const authorize = async (revision: string) => {
        if (snapshot.revision !== revision || !(await authorized()))
          return false;
        const now = await store.readReleaseGrabAccess(
          cap.actor,
          input.source,
          token,
        );
        return (
          now?.enabled === true &&
          !now.writeHeld &&
          now.id === snapshot.id &&
          now.revision === snapshot.revision &&
          now.activationId === snapshot.activationId &&
          now.writeEpoch === epoch &&
          (await authorized())
        );
      };
      return await inspection.stageReleaseGrab(
        cap.actor,
        {
          source: input.source,
          target: input.target,
          sessionId: input.sessionId,
          confirmPreparationRef: input.preparationRef,
        },
        {
          selectionScope: cap.scope,
          signal: cap.signal,
          stillSignedIn: cap.stillSignedIn,
        },
        { confirmedByUser: true, authorize },
        async (selection, stillCurrent, revision) => {
          if (
            selection.sourceId !== input.source ||
            !(await authorize(revision)) ||
            !stillCurrent()
          )
            return { state: "not-submitted" as const };
          return execute(
            {
              actor: cap.actor,
              channel: cap.channel,
              sessionDigest: token,
              revision,
              activationId: snapshot.activationId,
              writeEpoch: epoch,
              signal: cap.signal,
              stillSignedIn: cap.stillSignedIn,
              stillChannelAuthorized: () =>
                cap.stillChannelAuthorized(input.source),
            },
            selection,
            stillCurrent,
          );
        },
      );
    } catch {
      return denied;
    } finally {
      token.fill(0);
    }
  };
}
