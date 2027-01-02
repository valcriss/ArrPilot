import {
  copyNativeMonitoringCredential,
  releaseNativeMonitoringCredential,
  isMonitoringCredentialForChannel,
  type NativeMonitoringCredential,
} from "./native-monitoring-credential.js";
import {
  isProductionNativeEpisodeModeAuthority,
  productionNativeEpisodeModeContext,
  nativeEpisodeModePlanHash,
  type ProductionNativeEpisodeModeAuthority,
} from "@arrpilot/database";
import type {
  acquireStartupDatabase,
  EpisodeMonitoringReceipt,
} from "@arrpilot/database";
import {
  episodeMonitoringIntent,
  expectedEpisodeMonitoringObservation,
  matchesEpisodeMonitoringObservation,
  type EpisodeMonitoringIntent,
  type EpisodeMonitoringEvidence,
} from "./sonarr-episode-monitoring-contract.js";
type Journal = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runArrEpisodeMonitoringLedger"
>;
type TransportResult =
  { state: "unknown" } | { state: "reported"; episodeIds: readonly number[] };
const notSubmitted = { state: "not-submitted" } as const,
  uncertain = { state: "needs-reconciliation" } as const;
const sameIds = (a: readonly number[], b: readonly number[]) =>
  a.length === b.length && a.every((id, i) => id === b[i]);
export type EpisodeModeStepBinding = Readonly<{
  reviewId: string;
  step: 1 | 2;
  decisionDigest: string;
  beforeObservationDigest: string;
  priorOperationId: string | null;
}>;
/** Internal one-shot coordination. A trusted channel has separately reviewed
 * and confirmed this exact intent. Never retries a native PUT; a 202 only
 * moves the local receipt to reported, then an independent GET observation
 * may confirm the matching outcome (not its causal attribution). */
export function createEpisodeMonitoringCoordinator(
  journal: Journal,
  verifyConfirmation: (intent: EpisodeMonitoringIntent) => Promise<boolean>,
  stillAuthorized: (intent: EpisodeMonitoringIntent) => Promise<boolean>,
  readEvidence: (
    intent: EpisodeMonitoringIntent,
  ) => Promise<EpisodeMonitoringEvidence | null>,
  transport: (
    intent: EpisodeMonitoringIntent,
    evidence: EpisodeMonitoringEvidence,
  ) => Promise<TransportResult>,
  now = () => Date.now(),
  undo?: Readonly<{
    originalOperationId: string;
    currentObservationDigest: string;
  }>,
  modeStep?: EpisodeModeStepBinding,
  mintModeChild?: (
    plan: unknown,
  ) => Promise<ProductionNativeEpisodeModeAuthority | null>,
) {
  return async (
    actor: string,
    credential:
      NativeMonitoringCredential | ProductionNativeEpisodeModeAuthority,
    raw: unknown,
  ) => {
    const parsed = episodeMonitoringIntent.safeParse(raw);
    const mode = productionNativeEpisodeModeContext(credential);
    if (
      !parsed.success ||
      !actor ||
      (mode
        ? mode.stage !== "review" ||
          !modeStep ||
          !mintModeChild ||
          parsed.data.channel !== "mcp" ||
          parsed.data.seriesId !== mode.seriesId ||
          parsed.data.tvdbId !== mode.tvdbId
        : !isMonitoringCredentialForChannel(credential, parsed.data.channel) ||
          (modeStep && !(credential instanceof Uint8Array)) ||
          mintModeChild !== undefined)
    )
      return notSubmitted;
    const intent = parsed.data;
    let token:
      NativeMonitoringCredential | ProductionNativeEpisodeModeAuthority =
      isProductionNativeEpisodeModeAuthority(credential)
        ? credential
        : copyNativeMonitoringCredential(credential);

    const allowed = async () => {
      try {
        return await stillAuthorized(intent);
      } catch {
        return false;
      }
    };
    const call = async (
      action: Parameters<Journal["runArrEpisodeMonitoringLedger"]>[1],
      value: unknown,
    ) => {
      try {
        return await journal.runArrEpisodeMonitoringLedger(
          actor,
          action,
          value,
          token,
        );
      } catch {
        return { state: "unavailable" as const };
      }
    };
    const readFresh = async () => {
      try {
        if (!(await allowed())) return null;
        const evidence = await readEvidence(intent);
        if (!evidence || !(await allowed())) return null;
        return evidence;
      } catch {
        return null;
      }
    };
    try {
      if (
        (undo && modeStep) ||
        !(await verifyConfirmation(intent)) ||
        !(await allowed())
      )
        return notSubmitted;
      const before = await readFresh();
      const expected = expectedEpisodeMonitoringObservation(intent, before);
      if (
        !before ||
        !expected ||
        (modeStep &&
          (!matchesEpisodeMonitoringObservation(
            modeStep.beforeObservationDigest,
            before,
          ) ||
            expected.episodeIds.length !== intent.targets.length)) ||
        (undo &&
          !matchesEpisodeMonitoringObservation(
            undo.currentObservationDigest,
            before,
          ))
      )
        return notSubmitted;
      const plan = {
        intent,
        expectedObservationDigest: expected.observationDigest,
        changedIds: expected.episodeIds,
        ...(undo ? { undo } : {}),
        ...(modeStep ? { modeStep } : {}),
      };
      if (mode) {
        const modeChild = await mintModeChild!(plan);
        const childContext = productionNativeEpisodeModeContext(modeChild),
          hash = nativeEpisodeModePlanHash(plan);
        if (
          !modeChild ||
          childContext?.stage !== "child" ||
          !hash ||
          childContext.planHash !== hash ||
          childContext.seriesId !== intent.seriesId ||
          childContext.tvdbId !== intent.tvdbId ||
          childContext.childId !== intent.operationId ||
          childContext.reviewId !== modeStep?.reviewId ||
          childContext.step !== modeStep?.step ||
          !(await allowed())
        )
          return notSubmitted;
        token = modeChild;
      }
      const identity = (r: EpisodeMonitoringReceipt) => {
        const targets = [...intent.targets].sort((a, b) => a.id - b.id);
        return (
          r.operationId === intent.operationId &&
          r.source === intent.source &&
          r.seriesId === intent.seriesId &&
          r.tvdbId === intent.tvdbId &&
          r.operation === intent.operation &&
          sameIds(r.changedIds, plan.changedIds) &&
          r.targets.length === targets.length &&
          r.targets.every((t, i) => {
            const x = targets[i];
            return (
              x &&
              t.id === x.id &&
              t.tvdbId === x.tvdbId &&
              t.seasonNumber === x.seasonNumber &&
              t.episodeNumber === x.episodeNumber
            );
          }) &&
          r.searchRequested === false &&
          r.seriesActivationRequested === false
        );
      };
      const reserved = await call("reserve", plan);
      if (reserved.state === "replayed")
        return identity(reserved.receipt)
          ? { state: "journal-result" as const, result: reserved }
          : uncertain;
      if (reserved.state !== "reserved")
        return ["conflict", "denied", "invalid", "unavailable"].includes(
          reserved.state,
        )
          ? { state: "journal-result" as const, result: reserved }
          : uncertain;
      if (!identity(reserved.receipt) || reserved.receipt.state !== "reserved")
        return uncertain;
      const claim = await call("claim", plan);
      if (
        claim.state !== "claimed" ||
        !identity(claim.receipt) ||
        claim.receipt.state !== "dispatching"
      )
        return uncertain;
      const bound = { plan, claimId: claim.claimId };
      const settle = async (outcome: "reported" | "unknown" | "refused") => {
        const r = await call("settle", { ...bound, outcome });
        return r.state === "recorded" && identity(r.receipt)
          ? { state: "journal-result" as const, result: r }
          : uncertain;
      };
      const evidence = await readFresh(),
        next = expectedEpisodeMonitoringObservation(intent, evidence);
      if (
        !evidence ||
        !next ||
        next.observationDigest !== plan.expectedObservationDigest ||
        !sameIds(next.episodeIds, plan.changedIds) ||
        (modeStep &&
          !matchesEpisodeMonitoringObservation(
            modeStep.beforeObservationDigest,
            evidence,
          )) ||
        (undo &&
          !matchesEpisodeMonitoringObservation(
            undo.currentObservationDigest,
            evidence,
          ))
      )
        return settle("refused");
      if ((await call("admit", bound)).state !== "admitted")
        return settle("unknown");
      if (!(await allowed())) return settle("unknown");
      let result: TransportResult;
      try {
        result = await transport(intent, evidence);
      } catch {
        return settle("unknown");
      }
      if (
        !(await allowed()) ||
        result.state !== "reported" ||
        !sameIds(result.episodeIds, plan.changedIds)
      )
        return settle("unknown");
      const reported = await settle("reported");
      if (
        reported.state !== "journal-result" ||
        reported.result.receipt.state !== "reported"
      )
        return reported;
      // Do not consider the command complete from the native response alone.
      // An absent or changed observation leaves a durable reported receipt,
      // blocking a potentially overlapping action until explicit reconciliation.
      const observed = await readFresh();
      if (
        !matchesEpisodeMonitoringObservation(
          plan.expectedObservationDigest,
          observed,
        )
      )
        return reported;
      const verified = await call("reconcile", {
        source: intent.source,
        operationId: intent.operationId,
        revision: intent.revision,
        observationDigest: plan.expectedObservationDigest,
        observedAtMs: now(),
      });
      return verified.state === "recorded" &&
        identity(verified.receipt) &&
        verified.receipt.state === "change-observed"
        ? { state: "journal-result" as const, result: verified }
        : reported;
    } catch {
      return uncertain;
    } finally {
      if (!isProductionNativeEpisodeModeAuthority(token))
        releaseNativeMonitoringCredential(token);
    }
  };
}
