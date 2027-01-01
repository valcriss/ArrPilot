import { customCommandWebProof } from "./custom-web-action-policy.js";
import type { CustomSourceReadAuthorization } from "@arrpilot/database";
import { privateCommandReceipt } from "./private-command-journal.js";
import { z } from "zod";
import type { ReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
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
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      "readActiveArrBinding"
    >
  >;
type Cap = Readonly<{
  customRead?: CustomSourceReadAuthorization | undefined;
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
  fingerprints,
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
  fingerprints?: ReleaseEvidenceFingerprints;
}) {
  const execute = createActiveReleaseGrabExecution({
    store,
    approval,
    openEnvelope,
    ...(connect ? { connect } : {}),
    nativeQualified,
    ...(fingerprints ? { fingerprints } : {}),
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
    const custom = customCommandWebProof(
      cap.customRead,
      cap.channel,
      "release-grab",
      cap.sessionDigest,
    );
    if (custom === null) return denied;
    const token = new Uint8Array(cap.sessionDigest);
    try {
      const authorized = async () =>
        nativeQualified() &&
        !cap.signal.aborted &&
        (await cap.stillSignedIn()) &&
        (await cap.stillChannelAuthorized(input.source)) &&
        !cap.signal.aborted;
      const pin = approval.find(input.source);
      if (!(await authorized()) || !pin) return denied;
      const snapshot = await store.readReleaseGrabAccess(
        cap.actor,
        input.source,
        token,
        ...(custom ? ([custom] as const) : []),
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
      const readRevision = async () => {
        if (!custom) return snapshot.revision;
        if (!store.readActiveArrBinding) return null;
        const digest = Buffer.from(pin.keySha256, "hex");
        try {
          return (
            (
              await store.readActiveArrBinding(
                cap.actor,
                input.source,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
                cap.customRead,
              )
            )?.revision ?? null
          );
        } finally {
          digest.fill(0);
        }
      };
      const initialReadRevision = await readRevision();
      if (!initialReadRevision) return denied;
      const authorize = async (revision: string) => {
        if (
          initialReadRevision !== revision ||
          !(await authorized()) ||
          (await readRevision()) !== initialReadRevision
        )
          return false;
        const now = await store.readReleaseGrabAccess(
          cap.actor,
          input.source,
          token,
          ...(custom ? ([custom] as const) : []),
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
          ...(cap.customRead ? { customRead: cap.customRead } : {}),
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
              revision: snapshot.revision,
              ...(cap.customRead ? { customRead: cap.customRead } : {}),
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

/** Public projection deliberately excludes raw ledger/transport details.
 * Only a validated receipt for this exact source/target/channel/op may
 * report an accepted acknowledgment. No result claims a transfer or file. */
export const releaseGrabOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-qualified") }),
  z.strictObject({
    state: z.literal("already-staged"),
    operationId: z.uuidv4(),
  }),
  z.strictObject({
    state: z.literal("staged"),
    operationId: z.uuidv4(),
    acknowledgment: z.enum([
      "accepted",
      "not-submitted",
      "cancelled-before-dispatch",
      "rejected",
      "needs-reconciliation",
    ]),
    transfer: z.literal("not-checked"),
    file: z.literal("not-checked"),
  }),
]);

export function projectReleaseGrabOutput(
  raw: unknown,
  request: z.infer<typeof releaseGrabConfirmInput>,
  channel: "mcp" | "web",
): z.infer<typeof releaseGrabOutput> | null {
  const shape = z
    .discriminatedUnion("state", [
      z.strictObject({ state: z.literal("not-qualified") }),
      z.strictObject({
        state: z.literal("already-staged"),
        operationId: z.uuidv4(),
      }),
      z.strictObject({
        state: z.literal("staged"),
        operationId: z.uuidv4(),
        outcome: z.unknown(),
      }),
    ])
    .safeParse(raw);
  if (!shape.success) return null;
  if (shape.data.state !== "staged") return shape.data;
  const { operationId, outcome } = shape.data;
  const checked = z
    .object({ state: z.string(), result: z.unknown().optional() })
    .safeParse(outcome);
  type Ack = Extract<
    z.infer<typeof releaseGrabOutput>,
    { state: "staged" }
  >["acknowledgment"];
  let acknowledgment: Ack = "needs-reconciliation";
  if (checked.success && checked.data.state === "not-submitted")
    acknowledgment = "not-submitted";
  else if (checked.success && checked.data.state === "journal-result") {
    const ledger = z
      .object({
        state: z.enum(["recorded", "replayed"]),
        receipt: privateCommandReceipt,
      })
      .safeParse(checked.data.result);
    if (ledger.success) {
      const r = ledger.data.receipt,
        t = request.target;
      const match =
        r.target.kind === "film"
          ? t.kind === "film" &&
            t.movieId === r.target.movieId &&
            (t.tmdbId === undefined || t.tmdbId === r.target.tmdbId)
          : t.kind === "episode" &&
            t.seriesId === r.target.seriesId &&
            t.seasonNumber === r.target.seasonNumber &&
            t.episodeNumber === r.target.episodeNumber &&
            (t.episodeId === undefined || t.episodeId === r.target.episodeId);
      if (
        r.operationId !== operationId ||
        r.sourceId !== request.source ||
        r.channel !== channel ||
        r.operation !== "release-grab" ||
        r.nativeCommandId !== null ||
        !match
      )
        return null;
      const latest = r.events.at(-1);
      const finalEvent =
        latest?.state === r.state && latest.reason === r.reason;
      if (
        r.state === "accepted" &&
        r.reason === "adapter-accepted" &&
        r.dispatchAdmittedAt !== null &&
        finalEvent
      )
        acknowledgment = "accepted";
      else if (
        r.state === "rejected" &&
        r.reason === "adapter-rejected" &&
        r.dispatchAdmittedAt !== null &&
        finalEvent
      )
        acknowledgment = "rejected";
      else if (
        r.state === "cancelled-before-dispatch" &&
        r.dispatchAdmittedAt === null &&
        finalEvent
      )
        acknowledgment = "cancelled-before-dispatch";
    }
  }
  return {
    state: "staged",
    operationId,
    acknowledgment,
    transfer: "not-checked",
    file: "not-checked",
  };
}
