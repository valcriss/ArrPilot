import {
  copyNativePolicyCredential,
  releaseNativePolicyCredential,
  isPolicyCredentialForChannel,
  type NativePolicyCredential,
} from "./native-policy-credential.js";
import {
  sonarrSeriesMonitoringPolicyIntent,
  expectedSonarrSeriesMonitoringPolicy,
  matchesSonarrSeriesMonitoringPolicyObservation,
  bindSonarrSeriesMonitoringPolicy,
  type SonarrSeriesMonitoringPolicyIntent,
} from "./sonarr-series-monitoring-policy-contract.js";
import type { EpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";

// Internal journal boundary. Implementation must atomically guard both policy
// and episode commands for either exact series identity, across all actors.
export type SeriesMonitoringPolicyReceipt = Readonly<{
  operationId: string;
  source: string | null;
  seriesId: number;
  tvdbId: number;
  channel: "web" | "mcp";
  policyKind: "series" | "future-seasons";
  beforeEnabled: boolean;
  enabled: boolean;
  state:
    | "reserved"
    | "dispatching"
    | "reported"
    | "outcome-unknown"
    | "change-observed"
    | "refused";
  reason: string;
  createdAtMs: number;
  updatedAtMs: number;
  searchRequested: false;
  download: "not-verified";
}>;
export type SeriesMonitoringPolicyJournalResult =
  | {
      state: "reserved" | "replayed" | "recorded" | "observed";
      receipt: SeriesMonitoringPolicyReceipt;
    }
  | {
      state: "claimed";
      claimId: string;
      receipt: SeriesMonitoringPolicyReceipt;
    }
  | {
      state:
        | "admitted"
        | "conflict"
        | "denied"
        | "invalid"
        | "unavailable"
        | "revoked";
    };
type Journal = {
  runArrSeriesMonitoringPolicyLedger(
    actor: string,
    action: "reserve" | "claim" | "admit" | "settle" | "reconcile",
    value: unknown,
    token: NativePolicyCredential,
  ): Promise<SeriesMonitoringPolicyJournalResult>;
};
type TransportResult =
  { state: "unknown" } | { state: "reported"; seriesId: number };
const notSubmitted = { state: "not-submitted" } as const,
  uncertain = { state: "needs-reconciliation" } as const;
/** Internal one-shot coordination. A trusted channel has separately reviewed
 * and confirmed this exact intent. Never retries a native PUT; a 202 only
 * moves the local receipt to reported, then an independent GET observation
 * may confirm the matching outcome (not its causal attribution). */
export function createSeriesMonitoringPolicyCoordinator(
  journal: Journal,
  verifyConfirmation: (
    intent: SonarrSeriesMonitoringPolicyIntent,
  ) => Promise<boolean>,
  stillAuthorized: (
    intent: SonarrSeriesMonitoringPolicyIntent,
  ) => Promise<boolean>,
  readEvidence: (
    intent: SonarrSeriesMonitoringPolicyIntent,
  ) => Promise<EpisodeMonitoringEvidence | null>,
  transport: (
    intent: SonarrSeriesMonitoringPolicyIntent,
    evidence: EpisodeMonitoringEvidence,
  ) => Promise<TransportResult>,
  now = () => Date.now(),
  undo?: Readonly<{
    originalOperationId: string;
    currentObservationDigest: string;
  }>,
) {
  return async (
    actor: string,
    credential: NativePolicyCredential,
    raw: unknown,
  ) => {
    const parsed = sonarrSeriesMonitoringPolicyIntent.safeParse(raw);
    if (
      !parsed.success ||
      !actor ||
      !isPolicyCredentialForChannel(credential, parsed.data.channel)
    )
      return notSubmitted;
    const intent = parsed.data,
      token = copyNativePolicyCredential(credential);
    const allowed = async () => {
      try {
        return await stillAuthorized(intent);
      } catch {
        return false;
      }
    };
    const call = async (
      action: Parameters<Journal["runArrSeriesMonitoringPolicyLedger"]>[1],
      value: unknown,
    ) => {
      try {
        return await journal.runArrSeriesMonitoringPolicyLedger(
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
      const expected = expectedSonarrSeriesMonitoringPolicy(intent, before);
      const reviewed = bindSonarrSeriesMonitoringPolicy(intent, before);
      if (
        !before ||
        !expected ||
        !reviewed ||
        (undo &&
          !matchesSonarrSeriesMonitoringPolicyObservation(
            undo.currentObservationDigest,
            before,
          ))
      )
        return notSubmitted;
      const plan = {
        intent,
        expectedObservationDigest: expected,
        beforeEnabled:
          intent.change.kind === "series"
            ? reviewed.before.seriesMonitored
            : reviewed.before.monitorNewItems === "all",
        ...(undo ? { undo } : {}),
      };
      const identity = (r: SeriesMonitoringPolicyReceipt) =>
        r.operationId === intent.operationId &&
        r.source === intent.source &&
        r.seriesId === intent.seriesId &&
        r.tvdbId === intent.tvdbId &&
        r.channel === intent.channel &&
        r.policyKind === intent.change.kind &&
        r.beforeEnabled === plan.beforeEnabled &&
        r.enabled ===
          (intent.change.kind === "series"
            ? intent.change.monitored
            : intent.change.monitorNewItems === "all") &&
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
        next = expectedSonarrSeriesMonitoringPolicy(intent, evidence);
      if (
        !evidence ||
        !next ||
        next !== plan.expectedObservationDigest ||
        (undo &&
          !matchesSonarrSeriesMonitoringPolicyObservation(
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
        result.seriesId !== intent.seriesId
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
        !matchesSonarrSeriesMonitoringPolicyObservation(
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
      releaseNativePolicyCredential(token);
    }
  };
}
