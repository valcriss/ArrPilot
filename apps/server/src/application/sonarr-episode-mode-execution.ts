import {
  productionNativeEpisodeModeContext,
  type ProductionNativeEpisodeModeAuthority,
} from "@arrpilot/database";
import { createHash } from "node:crypto";
import { z } from "zod";
import {
  createEpisodeMonitoringCoordinator,
  type EpisodeModeStepBinding,
} from "./episode-monitoring-coordinator.js";
import {
  bindEpisodeMonitoringEvidence,
  episodeMonitoringIntent,
} from "./sonarr-episode-monitoring-contract.js";
import {
  confirmSonarrEpisodeModePlan,
  matchesEpisodeModeStepEvidence,
  parseSonarrEpisodeModeEvidence,
  sonarrEpisodeModeIntent,
} from "./sonarr-episode-mode-plan.js";

type Coordinator = Parameters<typeof createEpisodeMonitoringCoordinator>;
const denied = { state: "not-submitted" } as const;
const digest = z.string().regex(/^[a-f0-9]{64}$/u);

export function sonarrModeChildId(
  reviewId: unknown,
  planDigest: unknown,
  index: number,
) {
  const ref = z.uuidv4().safeParse(reviewId),
    d = digest.safeParse(planDigest);
  if (!ref.success || !d.success || (index !== 0 && index !== 1)) return null;
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-sonarr-mode-child-v1",
        ref.data,
        d.data,
        index,
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Internal orchestration only. The caller must consume a one-use, actor,
 * source, session and channel-bound confirmation before invoking this seam.
 * No external route calls it. Children use the ordinary durable journal with
 * an immutable cross-ledger mode decision fence. Never retry a child, never
 * infer completion from an absent receipt, and never describe this as atomic.
 */
export async function executeReviewedSonarrEpisodeMode(
  journal: Coordinator[0],
  actor: string,
  token: Uint8Array | ProductionNativeEpisodeModeAuthority,
  rawIntent: unknown,
  stillAuthorized: () => Promise<boolean>,
  readModeEvidence: () => Promise<unknown>,
  readInitialFence: () => Promise<string | null>,
  transport: Coordinator[4],
  now = () => Date.now(),
  mintModeChild?: (
    plan: unknown,
    mode: ReturnType<typeof sonarrEpisodeModeIntent.parse>,
  ) => Promise<ProductionNativeEpisodeModeAuthority | null>,
) {
  const input = sonarrEpisodeModeIntent.safeParse(rawIntent);
  const review = productionNativeEpisodeModeContext(token);
  if (
    !input.success ||
    !actor ||
    (review
      ? review.stage !== "review" ||
        !mintModeChild ||
        input.data.channel !== "mcp" ||
        input.data.seriesId !== review.seriesId ||
        input.data.tvdbId !== review.tvdbId
      : !(token instanceof Uint8Array) ||
        token.byteLength !== 32 ||
        mintModeChild !== undefined)
  )
    return denied;
  const mode = input.data;
  const allowed = async () => {
    try {
      return await stillAuthorized();
    } catch {
      return false;
    }
  };
  const fresh = async () => {
    try {
      return (await allowed())
        ? parseSonarrEpisodeModeEvidence(await readModeEvidence())
        : null;
    } catch {
      return null;
    }
  };
  try {
    if (!(await allowed()) || (await readInitialFence()) !== mode.decisionFence)
      return denied;
    const initial = await fresh(),
      plan = confirmSonarrEpisodeModePlan(mode, initial);
    if (
      !plan ||
      !initial ||
      !(await allowed()) ||
      (await readInitialFence()) !== mode.decisionFence
    )
      return denied;
    const steps = plan.steps.map((s, index) => ({
      ...s,
      operationId: sonarrModeChildId(mode.operationId, mode.planDigest, index)!,
    }));
    const outcomes = steps.map((s) => ({
      operationId: s.operationId,
      operation: s.operation,
      outcome: "not-attempted" as
        | "not-attempted"
        | "needs-reconciliation"
        | "not-submitted"
        | "change-observed",
    }));
    let finalObservation:
      "matched" | "changed-or-unavailable" | "not-complete" = "not-complete";
    // The full reference just read (or the immediately preceding independent
    // post-child read) may seed reservation; the coordinator still performs a
    // new exact read before native admission and another after dispatch.
    let nextEvidence = initial;
    for (let index = 0; index < steps.length; index++) {
      const current = steps[index]!,
        out = outcomes[index]!;
      const evidence = nextEvidence;
      if (
        !evidence ||
        !(await allowed()) ||
        !matchesEpisodeModeStepEvidence(current.beforeModeDigest, evidence)
      )
        break;
      const childDraft = {
        source: mode.source,
        activationId: mode.activationId,
        writeEpoch: mode.writeEpoch,
        revision: mode.revision,
        seriesId: mode.seriesId,
        tvdbId: mode.tvdbId,
        channel: mode.channel,
        operationId: current.operationId,
        operation: current.operation,
        includeSpecials: current.targets.some((x) => x.seasonNumber === 0),
        targets: current.targets,
        evidenceDigest: "0".repeat(64),
      };
      const bound = bindEpisodeMonitoringEvidence(
        childDraft,
        evidence.snapshot,
      );
      if (!bound || bound.changed.length !== current.targets.length) break;
      const child = episodeMonitoringIntent.parse({
        ...childDraft,
        evidenceDigest: bound.hash,
      });
      const fence: EpisodeModeStepBinding = {
        reviewId: mode.operationId,
        step: index === 0 ? 1 : 2,
        decisionDigest: mode.decisionFence,
        beforeObservationDigest: current.beforeDigest,
        priorOperationId: index === 0 ? null : steps[index - 1]!.operationId,
      };
      let initialForReservation: typeof evidence | null = evidence;
      const childEvidence = async () => {
        const observed = initialForReservation ?? (await fresh());
        initialForReservation = null;
        return observed &&
          (matchesEpisodeModeStepEvidence(current.beforeModeDigest, observed) ||
            matchesEpisodeModeStepEvidence(current.afterModeDigest, observed))
          ? observed.snapshot
          : null;
      };
      out.outcome = "needs-reconciliation";
      const result = await createEpisodeMonitoringCoordinator(
        journal,
        async (i) =>
          i.operationId === child.operationId &&
          i.evidenceDigest === child.evidenceDigest &&
          (await allowed()),
        allowed,
        childEvidence,
        transport,
        now,
        undefined,
        fence,
        mintModeChild ? (plan) => mintModeChild(plan, mode) : undefined,
      )(actor, token, child);
      if (
        result.state === "not-submitted" ||
        (result.state === "journal-result" &&
          (result.result.state === "denied" ||
            result.result.state === "invalid" ||
            result.result.state === "conflict" ||
            (result.result.state === "recorded" &&
              result.result.receipt.state === "refused")))
      ) {
        out.outcome = "not-submitted";
        break;
      }
      if (
        result.state !== "journal-result" ||
        result.result.state !== "recorded" ||
        result.result.receipt.state !== "change-observed"
      )
        break;
      out.outcome = "change-observed";
      // Independent complete UTC-date evidence is necessary even after a
      // confirmed durable receipt. No second command after a changed context.
      const post = await fresh();
      if (
        !post ||
        !matchesEpisodeModeStepEvidence(current.afterModeDigest, post) ||
        !(await allowed())
      ) {
        finalObservation = "changed-or-unavailable";
        break;
      }
      nextEvidence = post;
      if (index === steps.length - 1) finalObservation = "matched";
    }
    return {
      state: "mode-execution" as const,
      source: mode.source,
      seriesId: mode.seriesId,
      tvdbId: mode.tvdbId,
      reviewId: mode.operationId,
      planDigest: mode.planDigest,
      finalObservation,
      atomic: false as const,
      searchRequested: false as const,
      steps: outcomes,
    };
  } catch {
    return {
      state: "needs-reconciliation" as const,
      source: mode.source,
      reviewId: mode.operationId,
      planDigest: mode.planDigest,
    };
  }
}
