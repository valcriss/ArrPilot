import {
  isAdditionCredentialForChannel,
  copyNativeAdditionCredential,
  releaseNativeAdditionCredential,
  type NativeAdditionCredential,
} from "./native-addition-credential.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import {
  buildNativeSeriesAddition,
  seriesAdditionIntent,
  type SeriesAdditionEvidence,
  type SeriesAdditionIntent,
} from "./sonarr-addition-contract.js";
type Journal = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runArrSeriesAdditionLedger"
>;
type TransportResult =
  | { state: "unknown" }
  | {
      state: "accepted";
      nativeSeriesId: number;
      tvdbId: number;
      monitoring: "series-reported-unmonitored";
      episodes: "not-verified";
      searchRequested: false;
      download: "not-verified";
    };
/** Internal one-shot coordinator. A trusted caller must validate explicit
 * confirmation of the exact intent against active OAuth/Web session and
 * current source-specific grant. The prepare tool can never call it itself. */
export function createSeriesAdditionCoordinator(
  journal: Journal,
  verifyConfirmation: (intent: SeriesAdditionIntent) => Promise<boolean>,
  stillAuthorized: (intent: SeriesAdditionIntent) => Promise<boolean>,
  preflight: (
    intent: SeriesAdditionIntent,
  ) => Promise<SeriesAdditionEvidence | null>,
  transport: (
    intent: SeriesAdditionIntent,
    evidence: SeriesAdditionEvidence,
  ) => Promise<TransportResult>,
) {
  return async (
    actor: string,
    sessionDigest: NativeAdditionCredential,
    raw: unknown,
  ) => {
    const parsed = seriesAdditionIntent.safeParse(raw);
    if (
      !parsed.success ||
      !actor ||
      !isAdditionCredentialForChannel(sessionDigest, parsed.data.channel)
    )
      return { state: "not-submitted" as const };
    const intent = parsed.data,
      token = copyNativeAdditionCredential(sessionDigest);
    const allowed = async () => {
      try {
        return await stillAuthorized(intent);
      } catch {
        return false;
      }
    };
    const fresh = async () => {
      try {
        if (!(await allowed())) return null;
        const e = await preflight(intent);
        return e && buildNativeSeriesAddition(intent, e) && (await allowed())
          ? e
          : null;
      } catch {
        return null;
      }
    };
    const call = async (
      action: Parameters<Journal["runArrSeriesAdditionLedger"]>[1],
      value: unknown,
    ) => {
      try {
        return await journal.runArrSeriesAdditionLedger(
          actor,
          action,
          value,
          token,
        );
      } catch {
        return { state: "unavailable" as const };
      }
    };
    try {
      if (
        !(await verifyConfirmation(intent)) ||
        !(await allowed()) ||
        !(await fresh())
      )
        return { state: "not-submitted" as const };
      const reserved = await call("reserve", intent);
      if (reserved.state !== "reserved")
        return { state: "journal-result" as const, result: reserved };
      if (
        reserved.receipt.operationId !== intent.operationId ||
        reserved.receipt.source !== intent.source ||
        reserved.receipt.tvdbId !== intent.tvdbId ||
        reserved.receipt.state !== "reserved"
      )
        return { state: "needs-reconciliation" as const };
      const claim = await call("claim", intent);
      if (
        claim.state !== "claimed" ||
        claim.receipt.operationId !== intent.operationId ||
        claim.receipt.source !== intent.source ||
        claim.receipt.tvdbId !== intent.tvdbId ||
        claim.receipt.state !== "dispatching"
      )
        return { state: "needs-reconciliation" as const };
      const bound = { intent, claimId: claim.claimId };
      const settle = async (
        state: "accepted" | "unknown" | "refused",
        nativeSeriesId: number | null,
      ) => {
        const r = await call("settle", {
          ...bound,
          outcome: { state, nativeSeriesId },
        });
        return r.state === "recorded"
          ? { state: "journal-result" as const, result: r }
          : { state: "needs-reconciliation" as const };
      };
      // Duplicate and settings evidence must be re-read after reserve/claim.
      const evidence = await fresh();
      if (!evidence) return settle("refused", null);
      if ((await call("admit", bound)).state !== "admitted")
        return settle("unknown", null);
      if (!(await allowed())) return settle("unknown", null);
      let result: TransportResult;
      try {
        result = await transport(intent, evidence);
      } catch {
        return settle("unknown", null);
      }
      if (
        !(await allowed()) ||
        result.state !== "accepted" ||
        result.tvdbId !== intent.tvdbId ||
        !Number.isSafeInteger(result.nativeSeriesId) ||
        result.nativeSeriesId < 1 ||
        result.nativeSeriesId > 2147483647 ||
        result.searchRequested !== false ||
        result.monitoring !== "series-reported-unmonitored" ||
        result.episodes !== "not-verified" ||
        result.download !== "not-verified"
      )
        return settle("unknown", null);
      return settle("accepted", result.nativeSeriesId);
    } catch {
      return { state: "needs-reconciliation" as const };
    } finally {
      releaseNativeAdditionCredential(token);
    }
  };
}
