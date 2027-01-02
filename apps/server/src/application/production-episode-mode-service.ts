import {
  isProductionNativeEpisodeModeAuthority,
  nativeEpisodeModePlanHash,
  productionNativeEpisodeModeContext,
  productionNativeEpisodeModeStamp,
  type acquireStartupDatabase,
  type NativeEpisodeModeContext,
  type ProductionNativeEpisodeModeAuthority,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import { randomUUID } from "node:crypto";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedSonarrEpisodeModeEvidenceReader,
  createVerifiedSonarrEpisodeMonitoringEvidenceReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createVerifiedSonarrEpisodeMonitoringTransport } from "./verified-sonarr-episode-monitoring.js";
import {
  prepareSonarrEpisodeModePlan,
  sonarrEpisodeModeIntent,
} from "./sonarr-episode-mode-plan.js";
import {
  episodeMonitoringIntent,
  matchesEpisodeMonitoringObservation,
  type EpisodeMonitoringIntent,
} from "./sonarr-episode-monitoring-contract.js";
import {
  executeReviewedSonarrEpisodeMode,
  sonarrModeChildId,
} from "./sonarr-episode-mode-execution.js";
import {
  episodeModeReviewQuery,
  productionEpisodeModeConfirmQuery,
  productionEpisodeModeCancelQuery,
  productionEpisodeModeReceiptQuery,
} from "./sonarr-episode-mode-queries.js";
import { z } from "zod";

type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<
  Lease,
  | "readProductionEpisodeModeBinding"
  | "readProductionEpisodeModeKey"
  | "runArrEpisodeMonitoringLedger"
>;
type Authority = ProductionNativeEpisodeModeAuthority;
export type ProductionEpisodeModeCapability = Readonly<{
  actor: string;
  scope: string;
  authority: Authority;
  signal: AbortSignal;
  stillAuthorized: () => Promise<boolean>;
  mintChild: (context: NativeEpisodeModeContext) => Promise<Authority | null>;
}>;
type Connect = NonNullable<
  Parameters<
    typeof createVerifiedSonarrEpisodeMonitoringTransport
  >[0]["connect"]
>;
const denied = { state: "not-submitted" } as const;
const ttl = 120000,
  maxProofs = 128;
const childId = (reviewId: string, planDigest: string, step: 1 | 2) =>
  sonarrModeChildId(reviewId, planDigest, step - 1);
const sameTarget = (
  authority: Authority,
  q: { seriesId: number; tvdbId: number },
) => {
  const c = productionNativeEpisodeModeContext(authority);
  return !!c && c.seriesId === q.seriesId && c.tvdbId === q.tvdbId;
};

/** Production-only mode orchestration. The opaque review authority may read
 * evidence and the decision fence but cannot reserve or dispatch a child.
 * The coordinator mints a child authority only from its freshly validated
 * complete exact plan immediately before the durable reservation. */
export function createProductionEpisodeModeService(
  {
    store,
    approval,
    openEnvelope,
    connect = createLocalVerifiedArrChannel(),
    monitorConnect,
    nativeQualified = () => false,
  }: {
    store: Store;
    approval: ReturnType<typeof parsePrivateArrApproval>;
    openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
    connect?: VerifiedArrConnect;
    monitorConnect?: Connect;
    nativeQualified?: () => boolean;
  },
  clock = () => performance.now(),
) {
  const prepared = new Map<
    string,
    {
      actor: string;
      scope: string;
      stamp: string;
      intent: z.infer<typeof sonarrEpisodeModeIntent>;
      childIds: readonly string[];
      expires: number;
    }
  >();
  function sweep() {
    const now = clock();
    for (const [id, p] of prepared) if (now >= p.expires) prepared.delete(id);
  }
  const still = async (cap: ProductionEpisodeModeCapability) =>
    nativeQualified() && !cap.signal.aborted && (await cap.stillAuthorized());
  async function withLive<T>(
    cap: ProductionEpisodeModeCapability,
    source: string,
    work: (ctx: {
      binding: NonNullable<
        Awaited<ReturnType<Store["readProductionEpisodeModeBinding"]>>
      >;
      canContinue: () => Promise<boolean>;
      readModeEvidence: (
        exact: unknown,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrEpisodeModeEvidenceReader>
      >;
      readEvidence: (
        exact: unknown,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrEpisodeMonitoringEvidenceReader>
      >;
      makeSend: (
        child: Authority,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrEpisodeMonitoringTransport>
      >;
    }) => Promise<T>,
  ): Promise<T | typeof denied> {
    if (
      !isProductionNativeEpisodeModeAuthority(cap.authority) ||
      !cap.actor ||
      !cap.scope ||
      !(await still(cap))
    )
      return denied;
    const pin = approval.find(source);
    if (
      !pin ||
      !pin.baseUrl.startsWith("https://") ||
      pin.allowPlainHttp === true
    )
      return denied;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const current = (authority = cap.authority) =>
        store.readProductionEpisodeModeBinding(
          cap.actor,
          source,
          pin.baseUrl,
          pin.address,
          digest,
          authority,
          openEnvelope,
        );
      const binding = await current();
      if (
        !binding ||
        binding.kind !== "sonarr" ||
        binding.id !== source ||
        binding.baseUrl !== pin.baseUrl ||
        !(await still(cap))
      )
        return denied;
      const canContinue = async () => {
        if (!(await still(cap))) return false;
        const b = await current();
        return (
          b?.id === binding.id &&
          b.kind === binding.kind &&
          b.baseUrl === binding.baseUrl &&
          b.revision === binding.revision &&
          b.activationId === binding.activationId &&
          b.writeEpoch === binding.writeEpoch &&
          (await still(cap))
        );
      };
      const readKey = async (id: string, signal: AbortSignal) =>
        id === source && !signal.aborted && (await canContinue())
          ? store.readProductionEpisodeModeKey(
              cap.actor,
              source,
              pin.baseUrl,
              pin.address,
              digest,
              cap.authority,
              openEnvelope,
              binding.revision,
              binding.activationId,
              binding.writeEpoch,
            )
          : null;
      const native = {
        kind: "Sonarr" as const,
        instanceId: source,
        storedBaseUrl: binding.baseUrl,
        addresses: [pin.address],
      };
      const readOptions = { admit: approval.admit, connect, readKey };
      const modeRead =
        createVerifiedSonarrEpisodeModeEvidenceReader(readOptions);
      const episodeRead =
        createVerifiedSonarrEpisodeMonitoringEvidenceReader(readOptions);
      const permit = () => ({
        signal: AbortSignal.any([cap.signal, AbortSignal.timeout(25000)]),
        canContinue,
      });
      const makeSend = (child: Authority) => {
        const childContext = productionNativeEpisodeModeContext(child);
        const childAllowed = async () => {
          if (childContext?.stage !== "child" || !(await canContinue()))
            return false;
          const b = await current(child);
          return (
            b?.id === binding.id &&
            b.kind === binding.kind &&
            b.baseUrl === binding.baseUrl &&
            b.revision === binding.revision &&
            b.activationId === binding.activationId &&
            b.writeEpoch === binding.writeEpoch &&
            (await still(cap))
          );
        };
        const childKey = async (id: string, signal: AbortSignal) =>
          id === source && !signal.aborted && (await childAllowed())
            ? store.readProductionEpisodeModeKey(
                cap.actor,
                source,
                pin.baseUrl,
                pin.address,
                digest,
                child,
                openEnvelope,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
              )
            : null;
        return createVerifiedSonarrEpisodeMonitoringTransport({
          admit: approval.admit,
          readKey: childKey,
          ...(monitorConnect ? { connect: monitorConnect } : {}),
        })(native, { signal: cap.signal, canContinue: childAllowed });
      };
      return await work({
        binding,
        canContinue,
        readModeEvidence: (q) => modeRead(native, permit(), q),
        readEvidence: (q) => episodeRead(native, permit(), q),
        makeSend,
      });
    } catch {
      return denied;
    } finally {
      digest.fill(0);
    }
  }
  async function prepare(cap: ProductionEpisodeModeCapability, raw: unknown) {
    const q = episodeModeReviewQuery.safeParse(raw),
      context = productionNativeEpisodeModeContext(cap.authority),
      stamp = productionNativeEpisodeModeStamp(cap.authority);
    if (
      !q.success ||
      context?.stage !== "review" ||
      !stamp ||
      !sameTarget(cap.authority, q.data)
    )
      return denied;
    sweep();
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readModeEvidence }) => {
        const { source, seriesId, tvdbId, strategy, mode, includeSpecials } =
          q.data;
        const exact = {
          source,
          seriesId,
          tvdbId,
          activationId: binding.activationId,
          writeEpoch: binding.writeEpoch,
          revision: binding.revision,
        };
        const fence = () =>
          store.runArrEpisodeMonitoringLedger(
            cap.actor,
            "mode-fence",
            exact,
            cap.authority,
          );
        if (!(await canContinue())) return denied;
        const before = await fence();
        if (before.state !== "mode-fence") return denied;
        const evidence = await readModeEvidence(exact),
          after = await fence();
        if (
          !evidence ||
          after.state !== "mode-fence" ||
          after.digest !== before.digest ||
          !(await canContinue())
        )
          return denied;
        const draft = {
          ...exact,
          operationId: randomUUID(),
          channel: "mcp" as const,
          strategy,
          includeSpecials,
          mode,
          asOfMs: Date.now(),
          decisionFence: before.digest,
          planDigest: "0".repeat(64),
        };
        const plan = prepareSonarrEpisodeModePlan(draft, evidence);
        if (plan.state === "not-verifiable") return denied;
        const identity = {
          ...q.data,
          asOfMs: draft.asOfMs,
          summary: plan.summary,
        };
        if (plan.state !== "ready") return { ...identity, state: plan.state };
        const intent = sonarrEpisodeModeIntent.parse({
          ...draft,
          planDigest: plan.planDigest,
        });
        const steps = plan.steps.map((s, i) => ({
          operation: s.operation,
          operationId: sonarrModeChildId(
            intent.operationId,
            intent.planDigest,
            i,
          )!,
          count: s.targets.length,
        }));
        if (prepared.size >= maxProofs)
          prepared.delete(prepared.keys().next().value!);
        prepared.set(intent.operationId, {
          actor: cap.actor,
          scope: cap.scope,
          stamp,
          intent,
          childIds: steps.map((s) => s.operationId),
          expires: clock() + ttl,
        });
        return {
          ...identity,
          state: "episode-mode-review" as const,
          reviewId: intent.operationId,
          planDigest: intent.planDigest,
          expiresInMs: ttl,
          changes: [...plan.changes],
          steps,
          authorization: "confirmation-required" as const,
          atomic: false as const,
          searchRequested: false as const,
          seriesActivationRequested: false as const,
          seasonFlagsChanged: false as const,
          futurePolicyChanged: false as const,
          fileMoveRequested: false as const,
          downloadCancellation: false as const,
        };
      },
    );
  }
  function exactReview(
    cap: ProductionEpisodeModeCapability,
    q: z.infer<typeof productionEpisodeModeCancelQuery>,
  ) {
    const context = productionNativeEpisodeModeContext(cap.authority),
      stamp = productionNativeEpisodeModeStamp(cap.authority),
      p = prepared.get(q.reviewId);
    return context?.stage === "review" &&
      !!stamp &&
      sameTarget(cap.authority, q) &&
      p &&
      p.actor === cap.actor &&
      p.scope === cap.scope &&
      p.stamp === stamp &&
      p.intent.source === q.source &&
      p.intent.seriesId === q.seriesId &&
      p.intent.tvdbId === q.tvdbId &&
      p.intent.planDigest === q.planDigest &&
      p.expires > clock()
      ? p
      : null;
  }
  async function execute(cap: ProductionEpisodeModeCapability, raw: unknown) {
    const q = productionEpisodeModeConfirmQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    const p = exactReview(cap, q.data);
    if (!p) return denied;
    prepared.delete(q.data.reviewId);
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readModeEvidence, makeSend }) => {
        const i = p.intent,
          exact = {
            source: i.source,
            seriesId: i.seriesId,
            tvdbId: i.tvdbId,
            activationId: i.activationId,
            writeEpoch: i.writeEpoch,
            revision: i.revision,
          };
        if (
          binding.revision !== i.revision ||
          binding.activationId !== i.activationId ||
          binding.writeEpoch !== i.writeEpoch ||
          clock() >= p.expires
        )
          return denied;
        const allowed = async () =>
          clock() < p.expires && (await canContinue());
        const used = new Set<string>(),
          childAuthorities = new Map<string, Authority>();
        return executeReviewedSonarrEpisodeMode(
          store,
          cap.actor,
          cap.authority,
          i,
          allowed,
          () => readModeEvidence(exact),
          async () => {
            const f = await store.runArrEpisodeMonitoringLedger(
              cap.actor,
              "mode-fence",
              exact,
              cap.authority,
            );
            return f.state === "mode-fence" ? f.digest : null;
          },
          async (child, evidence) => {
            if (
              !p.childIds.includes(child.operationId) ||
              used.has(child.operationId) ||
              !(await allowed())
            )
              return { state: "unknown" as const };
            const authority = childAuthorities.get(child.operationId);
            if (!authority) return { state: "unknown" as const };
            used.add(child.operationId);
            return makeSend(authority)(child, evidence);
          },
          () => Date.now(),
          async (rawPlan, mode) => {
            if (
              !(await allowed()) ||
              mode.operationId !== i.operationId ||
              mode.planDigest !== i.planDigest ||
              !rawPlan ||
              typeof rawPlan !== "object"
            )
              return null;
            const plan = rawPlan as {
              intent?: EpisodeMonitoringIntent;
              modeStep?: { step: 1 | 2; reviewId: string };
            };
            const child = plan.intent,
              m = plan.modeStep,
              hash = nativeEpisodeModePlanHash(rawPlan);
            if (
              !child ||
              !m ||
              !hash ||
              m.reviewId !== mode.operationId ||
              p.childIds[m.step - 1] !== child.operationId ||
              child.seriesId !== mode.seriesId ||
              child.tvdbId !== mode.tvdbId
            )
              return null;
            const authority = await cap.mintChild({
              stage: "child",
              seriesId: mode.seriesId,
              tvdbId: mode.tvdbId,
              reviewId: mode.operationId,
              planDigest: mode.planDigest,
              step: m.step,
              childId: child.operationId,
              planHash: hash,
            });
            if (authority) childAuthorities.set(child.operationId, authority);
            return authority;
          },
        );
      },
    );
  }
  async function cancel(cap: ProductionEpisodeModeCapability, raw: unknown) {
    const q = productionEpisodeModeCancelQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    const p = exactReview(cap, q.data);
    if (!p || !(await still(cap)) || exactReview(cap, q.data) !== p)
      return denied;
    // Compare and remove synchronously, so cancellation cannot acknowledge
    // a review already consumed by a simultaneous confirmation.
    prepared.delete(q.data.reviewId);
    return {
      state: "review-cancelled" as const,
      source: q.data.source,
      reviewId: q.data.reviewId,
    };
  }
  function receiptContext(
    cap: ProductionEpisodeModeCapability,
    q: z.infer<typeof productionEpisodeModeReceiptQuery>,
  ) {
    const c = productionNativeEpisodeModeContext(cap.authority),
      id = childId(q.reviewId, q.planDigest, q.step);
    return c?.stage === "receipt" &&
      sameTarget(cap.authority, q) &&
      !!id &&
      c.childId === id &&
      c.step === q.step &&
      c.reviewId === q.reviewId &&
      c.planDigest === q.planDigest
      ? id
      : null;
  }
  async function receipt(
    cap: ProductionEpisodeModeCapability,
    raw: unknown,
    reconcile = false,
  ) {
    const q = productionEpisodeModeReceiptQuery.safeParse(raw);
    if (!q.success) return denied;
    const id = receiptContext(cap, q.data);
    if (!id) return denied;
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence }) => {
        const query = { source: q.data.source, operationId: id };
        const matches = (r: {
          operationId: string;
          source: string | null;
          seriesId: number;
          tvdbId: number;
        }) =>
          r.operationId === id &&
          r.source === q.data.source &&
          r.seriesId === q.data.seriesId &&
          r.tvdbId === q.data.tvdbId;
        if (!reconcile) {
          const r = await store.runArrEpisodeMonitoringLedger(
            cap.actor,
            "read",
            { operationId: id },
            cap.authority,
          );
          return r.state === "observed" &&
            matches(r.receipt) &&
            (await canContinue())
            ? {
                state: "episode-mode-receipt" as const,
                ...q.data,
                channel: "mcp" as const,
                receipt: r.receipt,
              }
            : denied;
        }
        const current = () =>
          store.runArrEpisodeMonitoringLedger(
            cap.actor,
            "reconcile-check",
            query,
            cap.authority,
          );
        const initial = await current();
        if (initial.state !== "observation-ready") return denied;
        const parsed = episodeMonitoringIntent.safeParse(initial.intent);
        if (
          !parsed.success ||
          parsed.data.channel !== "mcp" ||
          !matches({
            operationId: parsed.data.operationId,
            source: parsed.data.source,
            seriesId: parsed.data.seriesId,
            tvdbId: parsed.data.tvdbId,
          }) ||
          parsed.data.revision !== binding.revision ||
          parsed.data.activationId !== binding.activationId ||
          parsed.data.writeEpoch !== binding.writeEpoch
        )
          return denied;
        const observed = await readEvidence(parsed.data),
          fresh = await current();
        if (
          !matchesEpisodeMonitoringObservation(
            initial.expectedObservationDigest,
            observed,
          ) ||
          fresh.state !== "observation-ready" ||
          fresh.expectedObservationDigest !==
            initial.expectedObservationDigest ||
          JSON.stringify(fresh.intent) !== JSON.stringify(initial.intent) ||
          !(await canContinue())
        )
          return denied;
        const r = await store.runArrEpisodeMonitoringLedger(
          cap.actor,
          "reconcile",
          {
            ...query,
            revision: binding.revision,
            observationDigest: initial.expectedObservationDigest,
            observedAtMs: Date.now(),
          },
          cap.authority,
        );
        return r.state === "recorded" &&
          r.receipt.state === "change-observed" &&
          matches(r.receipt) &&
          (await canContinue())
          ? {
              state: "episode-mode-receipt" as const,
              ...q.data,
              channel: "mcp" as const,
              receipt: r.receipt,
            }
          : denied;
      },
    );
  }
  return {
    prepare,
    execute,
    cancel,
    receipt,
    reconcile: (cap: ProductionEpisodeModeCapability, raw: unknown) =>
      receipt(cap, raw, true),
  };
}
