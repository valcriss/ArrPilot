import {
  nativeCommandAccess,
  matchesNativeReleaseGroupIntent,
  type NativeCommandAuthority,
  type NativeCommandStore,
} from "./native-command-access.js";
import { customCommandWebProof } from "./custom-web-action-policy.js";
import type { CustomSourceReadAuthorization } from "@arrpilot/database";
import { createCommandLedgerCoordinator } from "./command-ledger-coordinator.js";
import { createVerifiedReleaseGrabTransport } from "./verified-release-grab-transport.js";
import {
  fingerprintTransientNativeReleaseGrab,
  type NativeReleaseGrabIdentity,
} from "./private-release-grab-material.js";
import type { ReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { acquireStartupDatabase } from "@arrpilot/database";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runArrCommandLedger" | "readReleaseGrabAccess" | "readActiveReleaseGrabKey"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      | "readProductionNativeCommandBinding"
      | "readProductionNativeCommandKey"
      | "runProductionNativeCommandLedger"
    >
  > &
  NativeCommandStore;
type Cap = Readonly<{
  customRead?: CustomSourceReadAuthorization | undefined;
  actor: string;
  channel: "web" | "mcp";
  sessionDigest?: Uint8Array;
  productionAuthority?: NativeCommandAuthority;
  revision: string;
  activationId: string;
  writeEpoch: string;
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
  /** For MCP this must independently revalidate the dedicated release-grab
   * scope, exact source and current consent. Web uses its explicit MFA flow. */
  stillChannelAuthorized: () => Promise<boolean>;
}>;
const notSubmitted = { state: "not-submitted" } as const;

/** Dormant composition of verified exact ephemeral native selection with a
 * dedicated grant, current channel consent and the durable intent ledger.
 * Native qualification defaults to false. No HTTP/MCP endpoint calls this
 * service; the future caller must obtain an explicit source/target/grab
 * confirmation and a fresh duplicate proof on a qualified isolated binary. */
export function createActiveReleaseGrabExecution({
  store,
  approval,
  openEnvelope,
  connect,
  nativeQualified = () => false,
  fingerprints,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: NonNullable<
    Parameters<typeof createVerifiedReleaseGrabTransport>[0]["connect"]
  >;
  nativeQualified?: () => boolean;
  fingerprints?: ReleaseEvidenceFingerprints;
}) {
  return async function execute(
    cap: Cap,
    selection: Readonly<NativeReleaseGrabIdentity>,
    stillCurrent: () => boolean,
  ) {
    const native = cap.productionAuthority;
    const access = nativeCommandAccess(store, native),
      nativeBinding = access?.identity;
    try {
      if (
        !nativeQualified() ||
        !cap.actor ||
        !["web", "mcp"].includes(cap.channel) ||
        cap.signal.aborted ||
        (native !== undefined
          ? !nativeBinding ||
            nativeBinding.actor !== cap.actor ||
            nativeBinding.source !== selection.sourceId ||
            nativeBinding.operation !== "release-grab" ||
            nativeBinding.revision !== cap.revision ||
            nativeBinding.activationId !== cap.activationId ||
            nativeBinding.writeEpoch !== cap.writeEpoch ||
            cap.channel !== "mcp" ||
            cap.sessionDigest !== undefined ||
            cap.customRead ||
            !fingerprints ||
            !access?.hasBinding ||
            !access.hasKey ||
            !access.hasLedger ||
            !matchesNativeReleaseGroupIntent(
              access.releaseGroupContext,
              selection,
            )
          : !(cap.sessionDigest instanceof Uint8Array) ||
            cap.sessionDigest.length !== 32) ||
        !stillCurrent()
      )
        return notSubmitted;
    } catch {
      return notSubmitted;
    }
    const delegated = native
      ? undefined
      : customCommandWebProof(
          cap.customRead,
          cap.channel,
          "release-grab",
          cap.sessionDigest,
        );
    if (delegated === null) return notSubmitted;
    const custom = delegated
      ? Object.freeze({
          ...delegated,
          sourceId: selection.sourceId,
          expectedEpoch: cap.writeEpoch,
        })
      : undefined;
    const pin = approval.find(selection.sourceId);
    if (!pin) return notSubmitted;
    const token = cap.sessionDigest ? new Uint8Array(cap.sessionDigest) : null,
      keyDigest = Buffer.from(pin.keySha256, "hex");
    const authorized = async () => {
      if (
        !nativeQualified() ||
        cap.signal.aborted ||
        !stillCurrent() ||
        !(await cap.stillSignedIn()) ||
        !(await cap.stillChannelAuthorized())
      )
        return false;
      if (native && nativeBinding) {
        const grant = await access!.binding(
          cap.actor,
          selection.sourceId,
          pin.baseUrl,
          pin.address,
          keyDigest,
          "release-grab",
          openEnvelope,
        );
        return (
          !!grant &&
          grant.revision === cap.revision &&
          grant.activationId === cap.activationId &&
          grant.writeEpoch === cap.writeEpoch &&
          !cap.signal.aborted &&
          stillCurrent() &&
          (await cap.stillSignedIn()) &&
          (await cap.stillChannelAuthorized())
        );
      }
      const grant = await store.readReleaseGrabAccess(
        cap.actor,
        selection.sourceId,
        token!,
        ...(custom ? ([custom] as const) : []),
      );
      return (
        !!grant?.enabled &&
        grant.writeHeld === false &&
        grant.id === selection.sourceId &&
        grant.revision === cap.revision &&
        grant.activationId === cap.activationId &&
        grant.writeEpoch === cap.writeEpoch &&
        !cap.signal.aborted &&
        stillCurrent() &&
        (await cap.stillSignedIn()) &&
        (await cap.stillChannelAuthorized())
      );
    };
    let attempted = false;
    try {
      if (!(await authorized())) return notSubmitted;
      const fingerprint = fingerprints
        ? fingerprintTransientNativeReleaseGrab(
            selection,
            {
              actor: cap.actor,
              source: selection.sourceId,
              activationId: cap.activationId,
              operationId: selection.operationId,
              target: selection.target,
            },
            fingerprints,
          )
        : undefined;
      if (fingerprints && !fingerprint) return notSubmitted;
      const transport = createVerifiedReleaseGrabTransport({
        admit: approval.admit,
        ...(connect ? { connect } : {}),
        readKey: async (id, signal) =>
          id !== selection.sourceId || signal.aborted || !(await authorized())
            ? null
            : native && nativeBinding
              ? access!.key(
                  cap.actor,
                  id,
                  pin.baseUrl,
                  pin.address,
                  keyDigest,
                  "release-grab",
                  openEnvelope,
                  cap.revision,
                  cap.activationId,
                  cap.writeEpoch,
                )
              : store.readActiveReleaseGrabKey(
                  cap.actor,
                  id,
                  pin.baseUrl,
                  pin.address,
                  keyDigest,
                  openEnvelope,
                  cap.revision,
                  cap.activationId,
                  cap.writeEpoch,
                  token!,
                  ...(custom ? ([custom] as const) : []),
                ),
      })(
        {
          kind: selection.target.kind === "film" ? "Radarr" : "Sonarr",
          instanceId: selection.sourceId,
          storedBaseUrl: pin.baseUrl,
          addresses: [pin.address],
        },
        { signal: cap.signal, canContinue: authorized },
        selection,
      );
      const coordinator = createCommandLedgerCoordinator(
        store,
        authorized,
        transport,
        custom,
        native,
      );
      attempted = true;
      return await coordinator(cap.actor, {
        sourceId: selection.sourceId,
        operationId: selection.operationId,
        operation: "release-grab",
        channel: cap.channel,
        target: selection.target,
        ...(fingerprint
          ? { releaseEvidence: { activationId: cap.activationId, fingerprint } }
          : {}),
      });
    } catch {
      return attempted
        ? { state: "needs-reconciliation" as const }
        : notSubmitted;
    } finally {
      token?.fill(0);
      keyDigest.fill(0);
    }
  };
}
