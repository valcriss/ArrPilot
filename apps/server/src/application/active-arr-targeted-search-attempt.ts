import {
  productionNativeCommandBinding,
  type ProductionNativeCommandAuthority,
} from "@arrpilot/database";
import { z } from "zod";
import type {
  acquireStartupDatabase,
  CustomCommandWebProof,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createCommandLedgerCoordinator } from "./command-ledger-coordinator.js";
import { createVerifiedTargetedSearchTransport } from "./verified-targeted-search-command.js";
import { commandBatchLink } from "./private-command-journal.js";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readActiveArrWriteBinding" | "readActiveArrWriteKey" | "runArrCommandLedger"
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
  >;
type Connect = NonNullable<
  Parameters<typeof createVerifiedTargetedSearchTransport>[0]["connect"]
>;
const attempt = z
  .strictObject({
    sourceId: z
      .string()
      .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
    revision: z.string().regex(/^[0-9a-f]{64}$/u),
    writeEpoch: z.uuidv4(),
    operationId: z.uuidv4(),
    channel: z.enum(["web", "mcp"]),
    target: isolatedReleaseTarget,
    batch: commandBatchLink.optional(),
  })
  .refine((q) => !q.batch || q.batch.reference !== q.operationId);
type Authorization = Readonly<{
  customCommand?: CustomCommandWebProof;
  productionAuthority?: ProductionNativeCommandAuthority;
  signal: AbortSignal;
  /** Trusted caller revalidates the explicit execution confirmation, exact
   * session/grant, source write approval epoch, and fresh target eligibility.
   * A read-only preparation receipt alone is not such authorization. */
  stillAuthorized: () => Promise<boolean>;
  /** Fresh native target and preference check after atomic admission, before POST. */
  beforeDispatch: () => Promise<boolean>;
}>;
/** Internal composition: the caller must supply an already confirmed and
 * authorized single-target dispatch. This module is not installed into any
 * Web/MCP route, never raises a read-only grant, and accepts no URL, key, raw
 * command body or arbitrary native endpoint. Command admission remains
 * durable and duplicate-safe, including across actors. */
export function createActiveArrTargetedSearchAttempt({
  approval,
  store,
  openEnvelope,
  connect,
}: {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: Connect;
}) {
  const notSubmitted = { state: "not-submitted" } as const;
  return async (actor: string, raw: unknown, permission: Authorization) => {
    const q = attempt.safeParse(raw);
    if (!q.success || !actor || !permission || permission.signal.aborted)
      return notSubmitted;
    const native = permission.productionAuthority;
    const nativeBinding = productionNativeCommandBinding(native);
    if (
      native !== undefined &&
      (!nativeBinding ||
        nativeBinding.actor !== actor ||
        nativeBinding.operation !== "targeted-search" ||
        nativeBinding.source !== q.data.sourceId ||
        nativeBinding.revision !== q.data.revision ||
        nativeBinding.writeEpoch !== q.data.writeEpoch ||
        q.data.channel !== "mcp" ||
        q.data.batch ||
        permission.customCommand ||
        !store.readProductionNativeCommandBinding ||
        !store.readProductionNativeCommandKey ||
        !store.runProductionNativeCommandLedger)
    )
      return notSubmitted;
    const supplied = permission.customCommand;
    const custom = supplied
      ? Object.freeze({
          ...supplied,
          sourceId: q.data.sourceId,
          expectedEpoch: q.data.writeEpoch,
        })
      : undefined;
    if (
      custom &&
      (q.data.channel !== "web" ||
        custom.operation !== "targeted-search" ||
        (supplied?.sourceId !== undefined &&
          supplied.sourceId !== q.data.sourceId) ||
        (supplied?.expectedEpoch !== undefined &&
          supplied.expectedEpoch !== q.data.writeEpoch))
    )
      return notSubmitted;
    const pin = approval.find(q.data.sourceId);
    if (!pin) return notSubmitted;
    const digest = Buffer.from(pin.keySha256, "hex");
    let coordinatorEntered = false;
    try {
      const current = () =>
        native && nativeBinding
          ? store.readProductionNativeCommandBinding!(
              actor,
              q.data.sourceId,
              pin.baseUrl,
              pin.address,
              digest,
              native,
              "targeted-search",
              openEnvelope,
            )
          : store.readActiveArrWriteBinding(
              actor,
              q.data.sourceId,
              pin.baseUrl,
              pin.address,
              digest,
              openEnvelope,
              ...(custom ? ([custom] as const) : []),
            );
      const authorized = async () =>
        !permission.signal.aborted &&
        (await permission.stillAuthorized()) &&
        !permission.signal.aborted;
      if (!(await authorized())) return notSubmitted;
      const snapshot = await current();
      if (
        !snapshot ||
        snapshot.id !== q.data.sourceId ||
        snapshot.baseUrl !== pin.baseUrl ||
        snapshot.revision !== q.data.revision ||
        snapshot.writeEpoch !== q.data.writeEpoch ||
        (q.data.target.kind === "film") !== (snapshot.kind === "radarr") ||
        !(await authorized())
      )
        return notSubmitted;
      const canContinue = async () => {
        if (!(await authorized())) return false;
        const fresh = await current();
        return (
          fresh?.id === snapshot.id &&
          fresh.revision === snapshot.revision &&
          fresh.writeEpoch === snapshot.writeEpoch &&
          fresh.kind === snapshot.kind &&
          fresh.baseUrl === snapshot.baseUrl &&
          (await authorized())
        );
      };
      const nativeTransport = createVerifiedTargetedSearchTransport({
        admit: approval.admit,
        ...(connect ? { connect } : {}),
        readKey: async (id, signal) =>
          id !== snapshot.id || signal.aborted || !(await canContinue())
            ? null
            : native && nativeBinding
              ? store.readProductionNativeCommandKey!(
                  actor,
                  id,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  native,
                  "targeted-search",
                  openEnvelope,
                  nativeBinding.revision,
                  nativeBinding.activationId,
                  nativeBinding.writeEpoch,
                )
              : store.readActiveArrWriteKey(
                  actor,
                  id,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  openEnvelope,
                  snapshot.revision,
                  snapshot.writeEpoch,
                  ...(custom ? ([custom] as const) : []),
                ),
      })(
        {
          kind: snapshot.kind === "radarr" ? "Radarr" : "Sonarr",
          instanceId: snapshot.id,
          storedBaseUrl: snapshot.baseUrl,
          addresses: [pin.address],
        },
        { signal: permission.signal, canContinue },
      );
      const transport = async (
        intent: Parameters<typeof nativeTransport>[0],
      ) => {
        if (
          !(await canContinue()) ||
          !(await permission.beforeDispatch()) ||
          !(await canContinue())
        )
          return { status: "unknown" as const };
        return nativeTransport(intent);
      };
      // The exact validated target is captured by the durable coordinator.
      coordinatorEntered = true;
      return await createCommandLedgerCoordinator(
        store,
        canContinue,
        transport,
        custom,
        native,
      )(actor, {
        sourceId: q.data.sourceId,
        operationId: q.data.operationId,
        channel: q.data.channel,
        target: q.data.target,
        operation: "targeted-search",
        ...(q.data.batch ? { batch: q.data.batch } : {}),
      });
    } catch {
      return coordinatorEntered
        ? { state: "needs-reconciliation" as const }
        : notSubmitted;
    } finally {
      digest.fill(0);
    }
  };
}
