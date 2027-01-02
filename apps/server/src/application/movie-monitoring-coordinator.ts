import {
  copyNativeMonitoringCredential,
  releaseNativeMonitoringCredential,
  isMonitoringCredentialForChannel,
  type NativeMonitoringCredential,
} from "./native-monitoring-credential.js";
import type {
  acquireStartupDatabase,
  MovieMonitoringReceipt,
} from "@arrpilot/database";
import {
  movieMonitoringIntent,
  expectedMovieMonitoringObservation,
  matchesMovieMonitoringDigest,
  type MovieMonitoringIntent,
  type MovieMonitoringEvidence,
} from "./radarr-movie-monitoring-contract.js";
type Journal = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runArrMovieMonitoringLedger"
>;
type TransportResult =
  | { state: "unknown" }
  | {
      state: "accepted";
      nativeMovieId: number;
      tmdbId: number;
      monitored: boolean;
    };
const notSubmitted = { state: "not-submitted" } as const,
  uncertain = { state: "needs-reconciliation" } as const;
/** Internal one-shot coordination. A trusted channel has separately reviewed
 * and confirmed this exact intent. Never retries a native PUT; a 200 only
 * moves the local receipt to reported, then an independent GET observation
 * may confirm the matching outcome (not its causal attribution). */
export function createMovieMonitoringCoordinator(
  journal: Journal,
  verifyConfirmation: (intent: MovieMonitoringIntent) => Promise<boolean>,
  stillAuthorized: (intent: MovieMonitoringIntent) => Promise<boolean>,
  readEvidence: (
    intent: MovieMonitoringIntent,
  ) => Promise<MovieMonitoringEvidence | null>,
  transport: (
    intent: MovieMonitoringIntent,
    evidence: MovieMonitoringEvidence,
  ) => Promise<TransportResult>,
  now = () => Date.now(),
  undo?: Readonly<{
    originalOperationId: string;
    currentObservationDigest: string;
  }>,
) {
  return async (
    actor: string,
    credential: NativeMonitoringCredential,
    raw: unknown,
  ) => {
    const parsed = movieMonitoringIntent.safeParse(raw);
    if (
      !parsed.success ||
      !actor ||
      !isMonitoringCredentialForChannel(credential, parsed.data.channel)
    )
      return notSubmitted;
    const intent = parsed.data,
      token = copyNativeMonitoringCredential(credential);
    const allowed = async () => {
      try {
        return await stillAuthorized(intent);
      } catch {
        return false;
      }
    };
    const call = async (
      action: Parameters<Journal["runArrMovieMonitoringLedger"]>[1],
      value: unknown,
    ) => {
      try {
        return await journal.runArrMovieMonitoringLedger(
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
      if (!(await verifyConfirmation(intent)) || !(await allowed()))
        return notSubmitted;
      const before = await readFresh();
      const expected = expectedMovieMonitoringObservation(intent, before);
      if (
        !before ||
        !expected ||
        (undo &&
          !matchesMovieMonitoringDigest(undo.currentObservationDigest, before))
      )
        return notSubmitted;
      const plan = {
        intent,
        expectedObservationDigest: expected.observationDigest,
        beforeMonitored: expected.beforeMonitored,
        ...(undo ? { undo } : {}),
      };
      const identity = (r: MovieMonitoringReceipt) =>
        r.operationId === intent.operationId &&
        r.source === intent.source &&
        r.nativeMovieId === intent.nativeMovieId &&
        r.tmdbId === intent.tmdbId &&
        r.channel === intent.channel &&
        r.beforeMonitored === plan.beforeMonitored &&
        r.monitored === intent.monitored &&
        r.searchRequested === false &&
        r.download === "not-verified";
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
        next = expectedMovieMonitoringObservation(intent, evidence);
      if (
        !evidence ||
        !next ||
        next.observationDigest !== plan.expectedObservationDigest ||
        next.beforeMonitored !== plan.beforeMonitored ||
        (undo &&
          !matchesMovieMonitoringDigest(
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
        result.state !== "accepted" ||
        result.nativeMovieId !== intent.nativeMovieId ||
        result.tmdbId !== intent.tmdbId ||
        result.monitored !== intent.monitored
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
        !matchesMovieMonitoringDigest(plan.expectedObservationDigest, observed)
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
      releaseNativeMonitoringCredential(token);
    }
  };
}
