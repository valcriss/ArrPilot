import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedRadarrMovieMonitoringEvidenceReader,
  createVerifiedSonarrEpisodeMonitoringEvidenceReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createVerifiedRadarrMovieMonitoringTransport } from "./verified-radarr-movie-monitoring.js";
import { createVerifiedSonarrSeriesMonitoringPolicyTransport } from "./verified-sonarr-series-monitoring-policy.js";
import {
  bindMovieMonitoringEvidence,
  expectedMovieMonitoringObservation,
  movieMonitoringIntent,
  movieMonitoringObservationDigest,
} from "./radarr-movie-monitoring-contract.js";
import {
  bindSonarrSeriesMonitoringPolicy,
  expectedSonarrSeriesMonitoringPolicy,
  matchesSonarrSeriesMonitoringPolicyObservation,
  sonarrSeriesMonitoringPolicyIntent,
} from "./sonarr-series-monitoring-policy-contract.js";
import {
  parseReviewedMonitoringRule,
  projectMovieRuleObservation,
  projectSeriesRuleObservation,
  evaluateMonitoringRule,
  type ReviewedMonitoringRule,
} from "./monitoring-rule-contract.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runMonitoringAutomationWorker" | "readMonitoringAutomationWorkerKey"
>;
type MovieConnect = NonNullable<
  Parameters<typeof createVerifiedRadarrMovieMonitoringTransport>[0]["connect"]
>;
type SeriesConnect = NonNullable<
  Parameters<
    typeof createVerifiedSonarrSeriesMonitoringPolicyTransport
  >[0]["connect"]
>;
type Decision = ReturnType<typeof evaluateMonitoringRule>;
type Ready = Extract<Decision, { state: "ready" }>;
const unavailable = { state: "unavailable" } as const;
const disabled = { state: "disabled" } as const;

/** Internal bounded single-cycle worker, not a Web/MCP tool. Its authority
 * is the current durable claim; it never creates or reuses a user session.
 * Qualification defaults closed. Native execution is always one-shot and
 * the only success is independently observed state in the shared ledger. */
export function createMonitoringAutomationWorker({
  store,
  approval,
  openEnvelope,
  connect = createLocalVerifiedArrChannel(),
  movieConnect,
  seriesConnect,
  nativeQualified = () => false,
  now = () => Date.now(),
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  movieConnect?: MovieConnect;
  seriesConnect?: SeriesConnect;
  nativeQualified?: () => boolean;
  now?: () => number;
}) {
  let busy = false;
  async function cycle(signal: AbortSignal = new AbortController().signal) {
    if (!nativeQualified() || signal.aborted) return disabled;
    if (busy) return { state: "busy" } as const;
    busy = true;
    const run = async (
      action: Parameters<Store["runMonitoringAutomationWorker"]>[0],
      value: unknown,
    ) => {
      try {
        return await store.runMonitoringAutomationWorker(action, value);
      } catch {
        return unavailable;
      }
    };
    try {
      const claimed = await run("claim-due", {});
      if (claimed.state !== "claimed") return claimed;
      const claim = { runId: claimed.runId, claimId: claimed.claimId };
      const call = (
        action: Parameters<Store["runMonitoringAutomationWorker"]>[0],
        value: Record<string, unknown> = {},
      ) => run(action, { ...claim, ...value });
      const rule = parseReviewedMonitoringRule(claimed.rule);
      if (!rule) return call("suspend", { reason: "invalid-rule" });
      const pin = approval.find(rule.source);
      if (!pin) return call("suspend", { reason: "source-changed" });
      if (
        rule.finalPolicy.kind === "condition" &&
        rule.finalPolicy.condition.kind.endsWith("-cutoff")
      )
        return call("suspend", { reason: "invalid-rule" });
      const keyDigest = Buffer.from(pin.keySha256, "hex");
      let reserved = false,
        admitted = false,
        reported = false;
      try {
        const preflight = async () => {
          if (signal.aborted || !nativeQualified())
            return "unavailable" as const;
          const r = await call("preflight");
          return r.state === "authorized" ||
            r.state === "maintenance" ||
            r.state === "unavailable" ||
            r.state === "revoked"
            ? r.state
            : ("source-changed" as const);
        };
        const canContinue = async () =>
          !signal.aborted && (await preflight()) === "authorized";
        const permit = { signal, canContinue };
        const readKey = async (id: string, abort: AbortSignal) =>
          id !== rule.source || abort.aborted || !(await canContinue())
            ? null
            : store.readMonitoringAutomationWorkerKey(
                claim,
                pin.baseUrl,
                pin.address,
                keyDigest,
                openEnvelope,
              );
        const options = { admit: approval.admit, connect, readKey };
        const native = {
          instanceId: rule.source,
          storedBaseUrl: pin.baseUrl,
          addresses: [pin.address],
        };
        const binding = {
          source: rule.source,
          activationId: rule.activationId,
          writeEpoch: rule.writeEpoch,
          revision: rule.revision,
        };
        const readEvidence = async () => {
          const p = {
            signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
            canContinue,
          };
          if (rule.target.kind === "radarr-movie") {
            const evidence =
              await createVerifiedRadarrMovieMonitoringEvidenceReader(options)(
                { ...native, kind: "Radarr" },
                p,
                {
                  source: rule.source,
                  nativeMovieId: rule.target.nativeMovieId,
                  tmdbId: rule.target.tmdbId,
                },
              );
            return {
              evidence,
              observation: projectMovieRuleObservation(
                ruleDraft(rule),
                binding,
                evidence,
                rule.decisionFence,
              ),
            };
          }
          const evidence =
            await createVerifiedSonarrEpisodeMonitoringEvidenceReader(options)(
              { ...native, kind: "Sonarr" },
              p,
              {
                ...binding,
                seriesId: rule.target.seriesId,
                tvdbId: rule.target.tvdbId,
              },
            );
          return {
            evidence,
            observation: projectSeriesRuleObservation(
              ruleDraft(rule),
              evidence,
              rule.decisionFence,
            ),
          };
        };
        const authority = await preflight();
        const first =
          authority === "authorized"
            ? await readEvidence()
            : { evidence: null, observation: null };
        const decide = async (o: unknown) =>
          evaluateMonitoringRule(
            rule,
            claimed.phase,
            o,
            now(),
            await preflight(),
          );
        const decision = await decide(first.observation);
        if (decision.state === "defer")
          return call("defer", {
            reason: decision.reason,
            nextCheckMs: decision.nextCheckMs,
          });
        if (decision.state === "suspend")
          return call("suspend", { reason: decision.reason });
        if (!first.observation)
          return call("suspend", { reason: "preflight-refused" });
        function plan(current: typeof first, d: Ready) {
          const base = {
            ...binding,
            operationId: d.operationId,
            channel: rule!.channel,
            evidenceDigest: "0".repeat(64),
          };
          if (rule!.target.kind === "radarr-movie") {
            const draft = {
              ...base,
              nativeMovieId: rule!.target.nativeMovieId,
              tmdbId: rule!.target.tmdbId,
              monitored: d.after,
            };
            const bound = bindMovieMonitoringEvidence(draft, current.evidence);
            if (!bound || bound.evidence.monitored !== d.before) return null;
            const intent = movieMonitoringIntent.parse({
              ...draft,
              evidenceDigest: bound.hash,
            });
            const expected = expectedMovieMonitoringObservation(
              intent,
              current.evidence,
            );
            if (!expected) return null;
            return {
              evidenceDigest: bound.hash,
              expectedObservationDigest: expected.observationDigest,
              send: () =>
                createVerifiedRadarrMovieMonitoringTransport({
                  admit: approval.admit,
                  readKey,
                  ...(movieConnect ? { connect: movieConnect } : {}),
                })({ ...native, kind: "Radarr" }, permit)(
                  intent,
                  current.evidence,
                ),
              observed: (raw: unknown) =>
                movieMonitoringObservationDigest(raw) ===
                expected.observationDigest,
            };
          }
          const draft = {
            ...base,
            seriesId: rule!.target.seriesId,
            tvdbId: rule!.target.tvdbId,
            change: { kind: "series" as const, monitored: d.after },
          };
          const bound = bindSonarrSeriesMonitoringPolicy(
            draft,
            current.evidence,
          );
          if (
            !bound ||
            bound.before.seriesMonitored !== d.before ||
            !bound.changed
          )
            return null;
          const intent = sonarrSeriesMonitoringPolicyIntent.parse({
            ...draft,
            evidenceDigest: bound.evidenceDigest,
          });
          const expected = expectedSonarrSeriesMonitoringPolicy(
            intent,
            current.evidence,
          );
          if (!expected) return null;
          return {
            evidenceDigest: bound.evidenceDigest,
            expectedObservationDigest: expected,
            send: () =>
              createVerifiedSonarrSeriesMonitoringPolicyTransport({
                admit: approval.admit,
                readKey,
                ...(seriesConnect ? { connect: seriesConnect } : {}),
              })({ ...native, kind: "Sonarr" }, permit)(
                intent,
                current.evidence,
              ),
            observed: (raw: unknown) =>
              matchesSonarrSeriesMonitoringPolicyObservation(expected, raw),
          };
        }
        const original = plan(first, decision);
        if (!original) return call("suspend", { reason: "preflight-refused" });
        const evidenceArgs = (
          p: NonNullable<ReturnType<typeof plan>>,
          observation: unknown,
        ) => ({
          observation,
          evidenceDigest: p.evidenceDigest,
          expectedObservationDigest: p.expectedObservationDigest,
        });
        const made = await call(
          "reserve",
          evidenceArgs(original, first.observation),
        );
        if (made.state !== "reserved") {
          if (made.state === "deferred") return made;
          // If reservation outcome was lost, suspending is denied by the
          // linked child. The expired claim is quarantined, never replayed.
          return call("suspend", { reason: "preflight-refused" });
        }
        reserved = true;
        if (made.operationId !== decision.operationId)
          return call("settle", { outcome: "refused" });
        // An independent second read occurs after reservation, before durable
        // admission. Current evidence must match the complete original plan.
        const second = await readEvidence(),
          secondDecision = await decide(second.observation);
        const fresh =
          secondDecision.state === "ready" &&
          secondDecision.operationId === decision.operationId
            ? plan(second, secondDecision)
            : null;
        if (
          !fresh ||
          fresh.evidenceDigest !== original.evidenceDigest ||
          fresh.expectedObservationDigest !==
            original.expectedObservationDigest ||
          !(await canContinue())
        )
          return call("settle", { outcome: "refused" });
        const admission = await call(
          "admit",
          evidenceArgs(fresh, second.observation),
        );
        if (admission.state !== "admitted")
          return call("settle", { outcome: "refused" });
        admitted = true;
        const reply = await fresh.send();
        const outcome = await call("settle", {
          outcome:
            reply.state === "reported" || reply.state === "accepted"
              ? "reported"
              : "unknown",
        });
        if (outcome.state !== "reported") return outcome;
        reported = true;
        const after = await readEvidence();
        // Observation is never inferred from the native acknowledgement.
        if (
          !after.evidence ||
          !fresh.observed(after.evidence) ||
          !(await canContinue())
        )
          return call("observe", {
            observationDigest: null,
            observedAtMs: null,
          });
        return call("observe", {
          observationDigest: fresh.expectedObservationDigest,
          observedAtMs: now(),
        });
      } catch {
        if (reported)
          return call("observe", {
            observationDigest: null,
            observedAtMs: null,
          });
        if (reserved)
          return call("settle", { outcome: admitted ? "unknown" : "refused" });
        return call("suspend", { reason: "preflight-refused" });
      } finally {
        keyDigest.fill(0);
      }
    } finally {
      busy = false;
    }
  }
  return { cycle };
}
/** Strip scheduler-only approval fields; the observation contract deliberately
 * accepts a strict draft schema and never trusts extra durable fields. */
function ruleDraft(rule: ReviewedMonitoringRule) {
  const {
    initialMonitored: _,
    contextDigest: __,
    decisionFence: ___,
    reviewDigest: ____,
    ...draft
  } = rule;
  void _;
  void __;
  void ___;
  void ____;
  return draft;
}
