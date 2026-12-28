import type { RuleCutoffTargetSummary } from "./monitoring-rule-cutoff.js";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedPersistentMonitoringRuleReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import {
  monitoringRuleDraft,
  prepareMonitoringRule,
  monitoringRuleOperationId,
  type ReviewedMonitoringRule,
} from "./monitoring-rule-contract.js";
import type { MovieMonitoringCapability } from "./active-movie-monitoring-execution.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "runMonitoringAutomation"
  | "readActiveMovieMonitoringBinding"
  | "readActiveMovieMonitoringKey"
  | "readActiveSeriesMonitoringPolicyBinding"
  | "readActiveSeriesMonitoringPolicyKey"
>;
const source = monitoringRuleDraft.shape.source;
export const monitoringRulePrepareQuery = z.strictObject({
  source,
  target: monitoringRuleDraft.shape.target,
  startAtMs: monitoringRuleDraft.shape.startAtMs,
  desiredMonitored: z.boolean(),
  finalPolicy: monitoringRuleDraft.shape.finalPolicy,
  replacesRuleId: z.uuidv4().optional(),
});
const targetKind = z.enum(["radarr-movie", "sonarr-series"]);
const proofQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
  confirmedByUser: z.literal(true),
  targetKind: targetKind.optional(),
  ruleId: z.uuidv4().optional(),
  replacesRuleId: z.uuidv4().optional(),
});
const discardQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
  targetKind: targetKind.optional(),
  ruleId: z.uuidv4().optional(),
  replacesRuleId: z.uuidv4().optional(),
});
export const monitoringRuleConfirmQuery = proofQuery.extend({
  targetKind,
  ruleId: z.uuidv4(),
});
export const monitoringRuleDiscardQuery = discardQuery.extend({
  targetKind,
  ruleId: z.uuidv4(),
});
export const monitoringRuleListQuery = z.strictObject({
  source,
  targetKind,
  limit: z.int().min(1).max(50),
  before: z
    .strictObject({ approvedAtMs: z.int().positive(), ruleId: z.uuidv4() })
    .nullable(),
});
export const monitoringRuleReadQuery = z.strictObject({
  source,
  targetKind,
  ruleId: z.uuidv4(),
});
export const monitoringRuleManageQuery = monitoringRuleReadQuery.extend({
  confirmedByUser: z.literal(true),
});
const ttl = 120000;
const denied = { state: "not-submitted" } as const;
const stale = { state: "stale-review" } as const;
const stamp = (digest: Uint8Array) =>
  createHash("sha256").update(digest).digest("hex");

/** Internal only: no route may offer unattended execution until the durable
 * worker and native proof are qualified. No transport mutation is available
 * in this service. The caller must enforce exact channel consent separately. */
export function createActiveMonitoringRuleReview({
  store,
  approval,
  openEnvelope,
  connect = createLocalVerifiedArrChannel(),
  nativeQualified = () => false,
  qualityCutoffQualified = () => false,
  now = () => Date.now(),
  monotonic = () => performance.now(),
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  nativeQualified?: () => boolean;
  qualityCutoffQualified?: () => boolean;
  now?: () => number;
  monotonic?: () => number;
}) {
  type Cap = MovieMonitoringCapability;
  type Query = z.infer<typeof monitoringRulePrepareQuery>;
  type Revision = {
    ruleId: string;
    updatedAtMs: number;
    status: "scheduled" | "suspended";
    startAtMs: number;
    desiredMonitored: boolean;
    finalPolicy: Query["finalPolicy"];
  };
  type Review = {
    actor: string;
    scope: string;
    channel: Cap["channel"];
    stamp: string;
    rule: ReviewedMonitoringRule;
    qualityTarget: RuleCutoffTargetSummary | null;
    replaces: Revision | null;
    expires: number;
  };
  const prepared = new Map<string, Review>();
  const sweep = () => {
    for (const [id, r] of prepared)
      if (monotonic() >= r.expires) prepared.delete(id);
  };
  const signedIn = async (cap: Cap) =>
    !!cap.actor &&
    !!cap.scope &&
    ["web", "mcp"].includes(cap.channel) &&
    cap.sessionDigest instanceof Uint8Array &&
    cap.sessionDigest.length === 32 &&
    !cap.permission.signal.aborted &&
    (await cap.permission.stillSignedIn());
  const eligible = async (cap: Cap) =>
    nativeQualified() && (await signedIn(cap));
  const matches = (
    cap: Cap,
    r: Review,
    q: {
      source: string;
      targetKind?: string | undefined;
      ruleId?: string | undefined;
      replacesRuleId?: string | undefined;
    },
  ) =>
    r.actor === cap.actor &&
    r.scope === cap.scope &&
    r.channel === cap.channel &&
    r.rule.source === q.source &&
    (!q.targetKind || r.rule.target.kind === q.targetKind) &&
    (!q.ruleId || r.rule.ruleId === q.ruleId) &&
    r.replaces?.ruleId === q.replacesRuleId &&
    r.stamp === stamp(cap.sessionDigest);

  async function observe<T>(
    cap: Cap,
    q: Query,
    ruleId: string,
    reviewedAtMs: number,
    work: (
      rule: ReviewedMonitoringRule,
      token: Uint8Array,
      qualityTarget: RuleCutoffTargetSummary | null,
    ) => Promise<T>,
  ) {
    if (!(await eligible(cap))) return denied;
    const pin = approval.find(q.source);
    if (!pin) return denied;
    const token = new Uint8Array(cap.sessionDigest),
      keyDigest = Buffer.from(pin.keySha256, "hex");
    try {
      const movie = q.target.kind === "radarr-movie";
      const cutoff =
        q.finalPolicy.kind === "condition" &&
        q.finalPolicy.condition.kind.endsWith("-cutoff");
      // Keep scheduler qualification independent of the exact-read proof.
      if (cutoff && !qualityCutoffQualified()) return denied;
      const readBinding = movie
        ? store.readActiveMovieMonitoringBinding.bind(store)
        : store.readActiveSeriesMonitoringPolicyBinding.bind(store);
      const readNativeKey = movie
        ? store.readActiveMovieMonitoringKey.bind(store)
        : store.readActiveSeriesMonitoringPolicyKey.bind(store);
      const binding = await readBinding(
        cap.actor,
        q.source,
        pin.baseUrl,
        pin.address,
        keyDigest,
        token,
        openEnvelope,
      );
      if (
        !binding ||
        binding.id !== q.source ||
        binding.baseUrl !== pin.baseUrl ||
        binding.kind !== (movie ? "radarr" : "sonarr")
      )
        return denied;
      const live = {
        source: q.source,
        activationId: binding.activationId,
        writeEpoch: binding.writeEpoch,
        revision: binding.revision,
      };
      const draft = monitoringRuleDraft.safeParse({
        ruleId,
        creatorId: cap.actor,
        channel: cap.channel,
        ...live,
        target: q.target,
        reviewedAtMs,
        startAtMs: q.startAtMs,
        desiredMonitored: q.desiredMonitored,
        finalPolicy: q.finalPolicy,
      });
      if (!draft.success) return denied;
      const request = { ...live, target: q.target };
      const first = await store.runMonitoringAutomation(
        cap.actor,
        "review-authority",
        request,
        token,
      );
      if (first.state !== "review-authorized") return denied;
      const canContinue = async () => {
        if (!(await eligible(cap))) return false;
        const actual = await readBinding(
          cap.actor,
          q.source,
          pin.baseUrl,
          pin.address,
          keyDigest,
          token,
          openEnvelope,
        );
        if (
          !actual ||
          actual.id !== binding.id ||
          actual.baseUrl !== binding.baseUrl ||
          actual.kind !== binding.kind ||
          actual.activationId !== binding.activationId ||
          actual.writeEpoch !== binding.writeEpoch ||
          actual.revision !== binding.revision
        )
          return false;
        const after = await store.runMonitoringAutomation(
          cap.actor,
          "review-authority",
          request,
          token,
        );
        return (
          after.state === "review-authorized" &&
          after.decisionFence === first.decisionFence &&
          (await eligible(cap))
        );
      };
      const readKey = async (id: string, signal: AbortSignal) =>
        id !== q.source || signal.aborted || !(await canContinue())
          ? null
          : readNativeKey(
              cap.actor,
              id,
              pin.baseUrl,
              pin.address,
              keyDigest,
              token,
              openEnvelope,
              binding.revision,
              binding.activationId,
              binding.writeEpoch,
            );
      const opts = { admit: approval.admit, connect, readKey };
      const native = {
        instanceId: q.source,
        storedBaseUrl: pin.baseUrl,
        addresses: [pin.address],
      };
      const permit = {
        signal: AbortSignal.any([
          cap.permission.signal,
          AbortSignal.timeout(25000),
        ]),
        canContinue,
      };
      const { observation, qualityTarget } =
        await createVerifiedPersistentMonitoringRuleReader(opts)(
          { ...native, kind: movie ? "Radarr" : "Sonarr" },
          permit,
          draft.data,
          first.decisionFence,
        );
      if (
        !observation ||
        (cutoff && (!qualityTarget || !qualityCutoffQualified())) ||
        !(await canContinue())
      )
        return denied;
      const result = prepareMonitoringRule(draft.data, observation);
      return result.state === "review-required"
        ? await work(result.rule, token, qualityTarget)
        : result;
    } catch {
      return denied;
    } finally {
      token.fill(0);
      keyDigest.fill(0);
    }
  }

  async function revision(
    cap: Cap,
    q: Query,
    oldId: string,
  ): Promise<Revision | null> {
    const previous = await existing(
      cap,
      {
        source: q.source,
        targetKind: q.target.kind,
        ruleId: oldId,
      },
      "read",
    );
    if (
      previous.state !== "rule-recorded" ||
      previous.supersededBy ||
      previous.runsTruncated ||
      previous.runs.length ||
      JSON.stringify(previous.target) !== JSON.stringify(q.target) ||
      (previous.status === "scheduled"
        ? previous.startAtMs <= now()
        : previous.status !== "suspended" ||
          previous.reason !== "operator-pause")
    )
      return null;
    if (previous.status !== "scheduled" && previous.status !== "suspended")
      return null;
    const finalPolicy = monitoringRuleDraft.shape.finalPolicy.safeParse(
      previous.finalPolicy,
    );
    if (!finalPolicy.success) return null;
    return {
      ruleId: previous.ruleId,
      updatedAtMs: previous.updatedAtMs,
      status: previous.status,
      startAtMs: previous.startAtMs,
      desiredMonitored: previous.desiredMonitored,
      finalPolicy: finalPolicy.data,
    };
  }

  async function prepare(cap: Cap, raw: unknown) {
    sweep();
    const q = monitoringRulePrepareQuery.safeParse(raw);
    if (!q.success) return denied;
    const replaces = q.data.replacesRuleId
      ? await revision(cap, q.data, q.data.replacesRuleId)
      : null;
    if (q.data.replacesRuleId && !replaces) return stale;
    const reviewedAt = now();
    return observe(
      cap,
      q.data,
      randomUUID(),
      reviewedAt,
      async (rule, _token, qualityTarget) => {
        if (
          !(await eligible(cap)) ||
          now() - reviewedAt >= ttl ||
          now() < reviewedAt
        )
          return denied;
        if (prepared.size >= 128)
          prepared.delete(prepared.keys().next().value!);
        const proof = randomUUID();
        prepared.set(proof, {
          actor: cap.actor,
          scope: cap.scope,
          channel: cap.channel,
          stamp: stamp(cap.sessionDigest),
          rule,
          qualityTarget,
          replaces,
          expires: monotonic() + ttl,
        });
        return {
          state: "monitoring-rule-preview" as const,
          proof,
          ruleId: rule.ruleId,
          target: rule.target,
          source: rule.source,
          startAtMs: rule.startAtMs,
          before: rule.initialMonitored,
          after: rule.desiredMonitored,
          finalPolicy: rule.finalPolicy,
          ...(qualityTarget ? { qualityTarget } : {}),
          ...(replaces ? { replaces } : {}),
          expiresInMs: ttl,
          explicitConfirmationRequired: true as const,
          searchRequested: false as const,
          startOperationId: monitoringRuleOperationId(rule, "start"),
          restoreOperationId:
            rule.finalPolicy.kind === "none"
              ? null
              : monitoringRuleOperationId(rule, "restore"),
        };
      },
    );
  }
  async function confirm(cap: Cap, raw: unknown) {
    sweep();
    const q = proofQuery.safeParse(raw);
    if (!q.success || !(await eligible(cap))) return denied;
    const review = prepared.get(q.data.proof);
    if (!review || !matches(cap, review, q.data)) return stale;
    prepared.delete(q.data.proof);
    const r = review.rule;
    if (
      now() < r.reviewedAtMs ||
      now() - r.reviewedAtMs >= ttl ||
      (r.finalPolicy.kind === "at" && r.finalPolicy.atMs <= now())
    )
      return stale;
    return observe(
      cap,
      {
        source: r.source,
        target: r.target,
        startAtMs: r.startAtMs,
        desiredMonitored: r.desiredMonitored,
        finalPolicy: r.finalPolicy,
      },
      r.ruleId,
      r.reviewedAtMs,
      async (fresh, token, qualityTarget) => {
        if (
          fresh.reviewDigest !== r.reviewDigest ||
          JSON.stringify(review.qualityTarget) !==
            JSON.stringify(qualityTarget) ||
          monotonic() >= review.expires ||
          !(await eligible(cap))
        )
          return stale;
        if (review.replaces) {
          const { ruleId, updatedAtMs, status } = review.replaces;
          return store.runMonitoringAutomation(
            cap.actor,
            "replace",
            {
              rule: fresh,
              previous: { ruleId, updatedAtMs, status },
              confirmedByUser: true,
            },
            token,
          );
        }
        return store.runMonitoringAutomation(
          cap.actor,
          "register",
          { rule: fresh, confirmedByUser: true },
          token,
        );
      },
    );
  }
  async function discard(cap: Cap, raw: unknown) {
    sweep();
    const q = discardQuery.safeParse(raw);
    if (!q.success || !(await signedIn(cap))) return denied;
    const r = prepared.get(q.data.proof);
    if (!r || !matches(cap, r, q.data)) return stale;
    prepared.delete(q.data.proof);
    return { state: "discarded" } as const;
  }
  function clearSource(source: string) {
    for (const [id, r] of prepared)
      if (r.rule.source === source) prepared.delete(id);
  }
  async function list(cap: Cap, raw: unknown) {
    const q = monitoringRuleListQuery.safeParse(raw);
    if (!q.success || !(await signedIn(cap))) return denied;
    const token = new Uint8Array(cap.sessionDigest);
    try {
      const r = await store.runMonitoringAutomation(
        cap.actor,
        "list",
        q.data,
        token,
      );
      if (
        r.state !== "rule-list" ||
        r.source !== q.data.source ||
        r.targetKind !== q.data.targetKind ||
        !(await signedIn(cap))
      )
        return denied;
      return {
        ...r,
        automationAvailable: nativeQualified(),
        qualityCutoffAvailable: nativeQualified() && qualityCutoffQualified(),
      };
    } catch {
      return denied;
    } finally {
      token.fill(0);
    }
  }
  async function existing(
    cap: Cap,
    raw: unknown,
    action: "read" | "pause" | "cancel",
  ) {
    const q = (
      action === "read" ? monitoringRuleReadQuery : monitoringRuleManageQuery
    ).safeParse(raw);
    if (!q.success || !(await signedIn(cap))) return denied;
    const token = new Uint8Array(cap.sessionDigest);
    try {
      const r = await store.runMonitoringAutomation(
        cap.actor,
        "read",
        { ruleId: q.data.ruleId },
        token,
      );
      const target = monitoringRuleDraft.shape.target.safeParse(
        r.state === "rule-recorded" ? r.target : null,
      );
      if (
        r.state !== "rule-recorded" ||
        !target.success ||
        r.source !== q.data.source ||
        target.data.kind !== q.data.targetKind ||
        !(await signedIn(cap))
      )
        return denied;
      if (action === "read") return r;
      const changed = await store.runMonitoringAutomation(
        cap.actor,
        action,
        { ruleId: q.data.ruleId },
        token,
      );
      return changed.state === "rule-recorded" &&
        changed.ruleId === q.data.ruleId &&
        changed.source === q.data.source
        ? changed
        : denied;
    } catch {
      return denied;
    } finally {
      token.fill(0);
    }
  }
  return {
    prepare,
    confirm,
    discard,
    clearSource,
    list,
    read: (cap: Cap, raw: unknown) => existing(cap, raw, "read"),
    pause: (cap: Cap, raw: unknown) => existing(cap, raw, "pause"),
    cancel: (cap: Cap, raw: unknown) => existing(cap, raw, "cancel"),
  };
}
