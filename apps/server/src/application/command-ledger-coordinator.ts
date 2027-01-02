import {
  nativeCommandAccess,
  matchesNativeBatchIntent,
  matchesNativeReleaseGroupIntent,
  type NativeCommandAuthority,
  type NativeCommandStore,
} from "./native-command-access.js";
import type {
  acquireStartupDatabase,
  CommandReceipt,
  CommandTarget,
  CommandLedgerResult,
  CommandBatchLink,
  CustomCommandWebProof,
} from "@arrpilot/database";
import type { ReleaseEvidenceFingerprint } from "./private-release-evidence-fingerprint.js";

type Journal = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runArrCommandLedger"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      "runProductionNativeCommandLedger"
    >
  > &
  NativeCommandStore;
type Intent = Readonly<{
  sourceId: string;
  operationId: string;
  operation: "release-grab" | "targeted-search";
  channel: "web" | "mcp";
  target: CommandTarget;
  batch?: CommandBatchLink;
  releaseEvidence?: Readonly<{
    activationId: string;
    fingerprint: ReleaseEvidenceFingerprint;
  }>;
}>;
type TransportResult =
  | { status: "accepted"; nativeCommandId?: number }
  | { status: "rejected" }
  | { status: "unknown" };
type Outcome =
  | {
      state: "not-submitted" | "needs-reconciliation";
      receipt?: CommandReceipt;
    }
  | { state: "journal-result"; result: CommandLedgerResult };

/** Internal protocol proof only. No live Arr adapter or HTTP/MCP route is
 * installed by this module. The trusted caller must validate the exact
 * prepared selection, fresh compatibility/duplicate checks, source binding,
 * caller consent and channel write scope before supplying an adapter. */
export function createCommandLedgerCoordinator(
  journal: Journal,
  stillAuthorized: () => Promise<boolean>,
  transport: (intent: Intent) => Promise<TransportResult>,
  custom?: CustomCommandWebProof,
  native?: NativeCommandAuthority,
) {
  const access = nativeCommandAccess(journal, native);
  async function allowed() {
    try {
      return await stillAuthorized();
    } catch {
      return false;
    }
  }
  async function call(
    actor: string,
    action: Parameters<Journal["runArrCommandLedger"]>[1],
    candidate: unknown,
  ): Promise<CommandLedgerResult> {
    try {
      if (native !== undefined)
        return access
          ? await access.ledger(actor, action, candidate)
          : { state: "unavailable" };
      return await journal.runArrCommandLedger(
        actor,
        action,
        candidate,
        ...(custom ? ([custom] as const) : []),
      );
    } catch {
      return { state: "unavailable" };
    }
  }
  function sameTarget(a: CommandTarget, b: CommandTarget) {
    return a.kind === "film"
      ? b.kind === "film" && a.movieId === b.movieId && a.tmdbId === b.tmdbId
      : b.kind === "episode" &&
          a.seriesId === b.seriesId &&
          a.episodeId === b.episodeId &&
          a.seasonNumber === b.seasonNumber &&
          a.episodeNumber === b.episodeNumber;
  }
  function sameIntent(receipt: CommandReceipt, intent: Intent) {
    return (
      receipt.operationId === intent.operationId &&
      receipt.sourceId === intent.sourceId &&
      receipt.operation === intent.operation &&
      receipt.channel === intent.channel &&
      sameTarget(receipt.target, intent.target) &&
      JSON.stringify(receipt.batch ?? null) ===
        JSON.stringify(intent.batch ?? null)
    );
  }
  return async function attempt(
    actor: string,
    intent: Intent,
  ): Promise<Outcome> {
    const requested: Intent = Object.freeze({
      ...intent,
      target: Object.freeze({ ...intent.target }),
      ...(intent.batch ? { batch: Object.freeze({ ...intent.batch }) } : {}),
      ...(intent.releaseEvidence
        ? {
            releaseEvidence: Object.freeze({
              activationId: intent.releaseEvidence.activationId,
              fingerprint: Object.freeze({
                ...intent.releaseEvidence.fingerprint,
              }),
            }),
          }
        : {}),
    });
    const nativeBinding = access?.identity;
    if (
      (native !== undefined &&
        (!nativeBinding ||
          custom ||
          !access.hasLedger ||
          requested.channel !== "mcp" ||
          !matchesNativeBatchIntent(access.context, requested) ||
          !matchesNativeReleaseGroupIntent(
            access.releaseGroupContext,
            requested,
          ) ||
          nativeBinding.actor !== actor ||
          nativeBinding.source !== requested.sourceId ||
          nativeBinding.operation !== requested.operation)) ||
      (custom &&
        (requested.channel !== "web" ||
          requested.operation !== custom.operation)) ||
      !(await allowed())
    )
      return { state: "not-submitted" };
    const reserved = await call(actor, "reserve", requested);
    // A replay, even of a merely reserved row, is never a new dispatch.
    if (reserved.state !== "recorded")
      return { state: "journal-result", result: reserved };
    if (
      reserved.receipt.state !== "reserved" ||
      (requested.releaseEvidence !== undefined &&
        reserved.releaseEvidenceRecorded !== true) ||
      !sameIntent(reserved.receipt, requested)
    )
      return { state: "needs-reconciliation" };
    const identity = {
      sourceId: reserved.receipt.sourceId,
      operationId: reserved.receipt.operationId,
    };
    if (!(await allowed())) {
      const result = await call(actor, "cancel", identity);
      return { state: "journal-result", result };
    }
    const claim = await call(actor, "claim", identity);
    if (claim.state !== "claimed")
      return { state: "journal-result", result: claim };
    if (
      claim.receipt.state !== "dispatching" ||
      !sameIntent(claim.receipt, requested)
    )
      return { state: "needs-reconciliation" };
    const proof = { ...identity, claimId: claim.claimId };
    async function uncertain() {
      const result = await call(actor, "settle", {
        ...proof,
        outcome: "outcome-unknown",
      });
      return result.state === "recorded" || result.state === "replayed"
        ? ({ state: "journal-result", result } as const)
        : ({ state: "needs-reconciliation" } as const);
    }
    if (!(await allowed())) return uncertain();
    const admission = await call(actor, "admit-dispatch", proof);
    if (admission.state !== "admitted") return uncertain();
    if (!(await allowed())) return uncertain();
    // Only the canonical intent freshly read from the durable receipt can
    // reach the injected adapter; an input mutated after reserve is ignored.
    let result: TransportResult;
    try {
      result = await transport(
        Object.freeze({
          ...identity,
          operation: claim.receipt.operation,
          channel: requested.channel,
          target: Object.freeze({ ...claim.receipt.target }),
        }),
      );
    } catch {
      return uncertain();
    }
    if (!(await allowed())) return uncertain();
    if (result?.status === "accepted") {
      const nativeId = result.nativeCommandId;
      if (claim.receipt.operation === "targeted-search") {
        if (
          typeof nativeId !== "number" ||
          !Number.isSafeInteger(nativeId) ||
          nativeId < 1 ||
          nativeId > 2147483647
        )
          return uncertain();
      } else if (nativeId !== undefined) return uncertain();
      const settled = await call(actor, "settle", {
        ...proof,
        outcome: "accepted",
        ...(nativeId === undefined ? {} : { nativeCommandId: nativeId }),
      });
      return settled.state === "recorded" || settled.state === "replayed"
        ? { state: "journal-result", result: settled }
        : { state: "needs-reconciliation" };
    }
    if (result?.status === "rejected") {
      const settled = await call(actor, "settle", {
        ...proof,
        outcome: "rejected",
      });
      return settled.state === "recorded" || settled.state === "replayed"
        ? { state: "journal-result", result: settled }
        : { state: "needs-reconciliation" };
    }
    return uncertain();
  };
}
