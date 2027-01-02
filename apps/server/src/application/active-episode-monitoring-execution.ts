import {
  nativeMonitoringCredential,
  nativeMonitoringCredentialStamp,
  copyNativeMonitoringCredential,
  releaseNativeMonitoringCredential,
  type NativeMonitoringCredential,
  type ProductionNativeMonitoringCapability,
} from "./native-monitoring-credential.js";
import { customNativeWebProof } from "./custom-web-action-policy.js";
import type { CustomSourceReadAuthorization } from "@arrpilot/database";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedSonarrEpisodeMonitoringEvidenceReader,
  createVerifiedSonarrEpisodeModeEvidenceReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createVerifiedSonarrEpisodeMonitoringTransport } from "./verified-sonarr-episode-monitoring.js";
import {
  episodeMonitoringIntent,
  bindEpisodeMonitoringEvidence,
  matchesEpisodeMonitoringObservation,
  type EpisodeMonitoringIntent,
  type EpisodeMonitoringEvidence,
} from "./sonarr-episode-monitoring-contract.js";
import {
  sonarrEpisodeMode,
  prepareSonarrEpisodeModePlan,
  sonarrEpisodeModeIntent,
} from "./sonarr-episode-mode-plan.js";
import {
  executeReviewedSonarrEpisodeMode,
  sonarrModeChildId,
} from "./sonarr-episode-mode-execution.js";
import { createEpisodeMonitoringCoordinator } from "./episode-monitoring-coordinator.js";
import {
  episodeMonitoringInspectQuery,
  episodeMonitoringPrepareQuery,
} from "./monitoring-prepare-contract.js";
export {
  episodeMonitoringInspectQuery,
  episodeMonitoringPrepareQuery,
} from "./monitoring-prepare-contract.js";
const source = episodeMonitoringInspectQuery.shape.source;
export const episodeModeReviewQuery = episodeMonitoringInspectQuery.extend({
  strategy: z.enum(["additive", "replacement"]),
  includeSpecials: z.boolean(),
  mode: sonarrEpisodeMode,
});
export const episodeModeConfirmQuery = z.strictObject({
  source,
  reviewId: z.uuidv4(),
  planDigest: z.string().regex(/^[a-f0-9]{64}$/u),
  confirmedByUser: z.literal(true),
});
export const episodeMonitoringConfirmQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
});
export const episodeMonitoringReceiptQuery = z.strictObject({
  source,
  operationId: z.uuidv4(),
});
export const episodeMonitoringHistoryQuery = z.strictObject({
  source,
  limit: z.int().min(1).max(50),
  before: z
    .strictObject({ createdAtMs: z.int().positive(), operationId: z.uuidv4() })
    .nullable(),
});
export const episodeMonitoringUndoQuery = episodeMonitoringReceiptQuery;
type UndoBinding = Readonly<{
  originalOperationId: string;
  currentObservationDigest: string;
}>;

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readActiveArrBinding"
  | "readActiveArrKey"
  | "readActiveEpisodeMonitoringBinding"
  | "readActiveEpisodeMonitoringKey"
  | "runArrEpisodeMonitoringLedger"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      | "readProductionEpisodeMonitoringBinding"
      | "readProductionEpisodeMonitoringKey"
    >
  >;
type Permission = Readonly<{
  customRead?: CustomSourceReadAuthorization | undefined;
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;
type Connect = NonNullable<
  Parameters<
    typeof createVerifiedSonarrEpisodeMonitoringTransport
  >[0]["connect"]
>;
export type EpisodeMonitoringCapability = Readonly<{
  actor: string;
  scope: string;
  channel: "web" | "mcp";
  sessionDigest: Uint8Array;
  permission: Permission;
}>;
type Capability =
  EpisodeMonitoringCapability | ProductionNativeMonitoringCapability;
const ttl = 120000,
  maxProofs = 128;
const denied = { state: "not-submitted" } as const;
const stamp = (digest: Uint8Array) =>
  createHash("sha256").update(digest).digest("hex");
/** Web and MCP share this exact-episode monitoring review. It must be
 * reached only through a current MFA-bound source-specific episode monitoring grant and
 * explicit channel consent. Consultative metadata previews confer no monitoring proof. */
export function createActiveEpisodeMonitoringExecution(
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
    /** Internal gate, not a configurable permission; default is closed. */
    nativeQualified?: () => boolean;
  },
  clock = () => performance.now(),
) {
  const prepared = new Map<
    string,
    {
      actor: string;
      scope: string;
      channel: "web" | "mcp";
      sessionStamp: string;
      revision: string;
      intent: EpisodeMonitoringIntent;
      undo?: UndoBinding;
      expires: number;
    }
  >();
  const batchPrepared = new Map<
    string,
    NonNullable<ReturnType<typeof prepared.get>>
  >();
  const modePrepared = new Map<
    string,
    {
      actor: string;
      scope: string;
      channel: "web" | "mcp";
      sessionStamp: string;
      intent: z.infer<typeof sonarrEpisodeModeIntent>;
      childIds: readonly string[];
      expires: number;
    }
  >();
  function sweep() {
    const now = clock();
    for (const [key, p] of prepared) if (now >= p.expires) prepared.delete(key);
    for (const [key, p] of batchPrepared)
      if (now >= p.expires) batchPrepared.delete(key);
    for (const [key, p] of modePrepared)
      if (now >= p.expires) modePrepared.delete(key);
  }
  async function withLive<T>(
    cap: Capability,
    sourceId: string,
    work: (ctx: {
      binding: NonNullable<
        Awaited<ReturnType<Store["readActiveEpisodeMonitoringBinding"]>>
      >;
      canContinue: () => Promise<boolean>;
      readEvidence: (
        intent: unknown,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrEpisodeMonitoringEvidenceReader>
      >;
      readModeEvidence: (
        binding: unknown,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrEpisodeModeEvidenceReader>
      >;
      send: (
        intent: EpisodeMonitoringIntent,
        evidence: unknown,
      ) => ReturnType<
        ReturnType<
          ReturnType<typeof createVerifiedSonarrEpisodeMonitoringTransport>
        >
      >;
      makeModeChildSend: () => (
        intent: EpisodeMonitoringIntent,
        evidence: unknown,
      ) => ReturnType<
        ReturnType<
          ReturnType<typeof createVerifiedSonarrEpisodeMonitoringTransport>
        >
      >;
      token: NativeMonitoringCredential;
    }) => Promise<T>,
    childId?: string,
  ): Promise<T | typeof denied> {
    const credential = nativeMonitoringCredential(cap, childId);
    if (
      !nativeQualified() ||
      !cap.actor ||
      !cap.scope ||
      !credential ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const customWrite = !(credential instanceof Uint8Array)
      ? undefined
      : customNativeWebProof(
          cap.permission.customRead,
          cap.channel,
          credential,
          "series:monitor",
        );
    if (customWrite === null) return denied;
    const pin = approval.find(sourceId);
    if (
      !pin ||
      (!(credential instanceof Uint8Array) &&
        (!pin.baseUrl.startsWith("https://") || pin.allowPlainHttp === true))
    )
      return denied;
    const digest = Buffer.from(pin.keySha256, "hex"),
      token = copyNativeMonitoringCredential(credential);
    try {
      const current = () =>
        token instanceof Uint8Array
          ? store.readActiveEpisodeMonitoringBinding(
              cap.actor,
              sourceId,
              pin.baseUrl,
              pin.address,
              digest,
              token,
              openEnvelope,
              ...(customWrite ? ([customWrite] as const) : []),
            )
          : (store.readProductionEpisodeMonitoringBinding?.(
              cap.actor,
              sourceId,
              pin.baseUrl,
              pin.address,
              digest,
              token,
              openEnvelope,
            ) ?? Promise.resolve(null));
      const binding = await current();
      if (
        !binding ||
        binding.kind !== "sonarr" ||
        binding.id !== sourceId ||
        binding.baseUrl !== pin.baseUrl ||
        !(await cap.permission.stillSignedIn())
      )
        return denied;
      const canContinue = async () => {
        if (
          !nativeQualified() ||
          cap.permission.signal.aborted ||
          !(await cap.permission.stillSignedIn())
        )
          return false;
        const v = await current();
        return (
          v?.id === binding.id &&
          v.baseUrl === binding.baseUrl &&
          v.kind === binding.kind &&
          v.revision === binding.revision &&
          v.activationId === binding.activationId &&
          v.writeEpoch === binding.writeEpoch &&
          !cap.permission.signal.aborted &&
          (await cap.permission.stillSignedIn())
        );
      };
      const readKey = async (id: string, signal: AbortSignal) =>
        id !== binding.id || signal.aborted || !(await canContinue())
          ? null
          : token instanceof Uint8Array
            ? store.readActiveEpisodeMonitoringKey(
                cap.actor,
                id,
                pin.baseUrl,
                pin.address,
                digest,
                token,
                openEnvelope,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
                ...(customWrite ? ([customWrite] as const) : []),
              )
            : (store.readProductionEpisodeMonitoringKey?.(
                cap.actor,
                id,
                pin.baseUrl,
                pin.address,
                digest,
                token,
                openEnvelope,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
              ) ?? Promise.resolve(null));
      const native = {
        kind: "Sonarr" as const,
        instanceId: sourceId,
        storedBaseUrl: binding.baseUrl,
        addresses: [pin.address],
      };
      const read = createVerifiedSonarrEpisodeMonitoringEvidenceReader({
        admit: approval.admit,
        connect,
        readKey,
      });
      const readEvidence = (intent: unknown) =>
        read(
          native,
          {
            signal: AbortSignal.any([
              cap.permission.signal,
              AbortSignal.timeout(25000),
            ]),
            canContinue,
          },
          intent,
        );
      const modeRead = createVerifiedSonarrEpisodeModeEvidenceReader({
        admit: approval.admit,
        connect,
        readKey,
      });
      const readModeEvidence = (exact: unknown) =>
        modeRead(
          native,
          {
            signal: AbortSignal.any([
              cap.permission.signal,
              AbortSignal.timeout(25000),
            ]),
            canContinue,
          },
          exact,
        );
      const makeModeChildSend = () =>
        createVerifiedSonarrEpisodeMonitoringTransport({
          admit: approval.admit,
          readKey,
          ...(monitorConnect ? { connect: monitorConnect } : {}),
        })(native, { signal: cap.permission.signal, canContinue });
      const send = makeModeChildSend();
      return await work({
        binding,
        canContinue,
        readEvidence,
        readModeEvidence,
        send,
        makeModeChildSend,
        token,
      });
    } catch {
      return denied;
    } finally {
      digest.fill(0);
      releaseNativeMonitoringCredential(token);
    }
  }

  async function inspect(cap: Capability, raw: unknown, childId?: string) {
    const q = episodeMonitoringInspectQuery.safeParse(raw);
    if (!q.success) return denied;
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence }) => {
        const evidence = await readEvidence({
          ...q.data,
          activationId: binding.activationId,
          writeEpoch: binding.writeEpoch,
          revision: binding.revision,
        });
        if (!evidence || !(await canContinue())) return denied;
        return {
          state: "episode-monitoring-inspection" as const,
          ...q.data,
          seriesMonitored: evidence.series.monitored,
          episodes: [...evidence.episodes]
            .sort(
              (a, b) =>
                a.seasonNumber - b.seasonNumber ||
                a.episodeNumber - b.episodeNumber,
            )
            .map((e) => ({
              seasonNumber: e.seasonNumber,
              episodeNumber: e.episodeNumber,
              monitored: e.monitored,
              hasFile: e.hasFile,
            })),
          searchRequested: false as const,
        };
      },
      childId,
    );
  }
  // Mode review is owned by a single source, actor, session, and channel.
  // Native IDs and observation/decision fences stay in process; only the
  // public plan digest, exact changed positions, and opaque child IDs leave.
  async function prepareMode(cap: EpisodeMonitoringCapability, raw: unknown) {
    const q = episodeModeReviewQuery.safeParse(raw);
    if (!q.success || !(cap.sessionDigest instanceof Uint8Array)) return denied;
    sweep();
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readModeEvidence, token }) => {
        if (!(token instanceof Uint8Array)) return denied;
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
        const readFence = () =>
          store.runArrEpisodeMonitoringLedger(
            cap.actor,
            "mode-fence",
            exact,
            token,
          );
        if (!(await canContinue())) return denied;
        const before = await readFence();
        if (before.state !== "mode-fence") return denied;
        const evidence = await readModeEvidence(exact);
        const after = await readFence();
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
          channel: cap.channel,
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
        if (
          plan.state === "series-disabled" ||
          plan.state === "too-many-changes" ||
          plan.state === "already-configured"
        ) {
          return { ...identity, state: plan.state };
        }
        const intent = sonarrEpisodeModeIntent.parse({
          ...draft,
          planDigest: plan.planDigest,
        });
        if (modePrepared.size >= maxProofs)
          modePrepared.delete(modePrepared.keys().next().value!);
        const steps = plan.steps.map((s, index) => ({
          operation: s.operation,
          operationId: sonarrModeChildId(
            intent.operationId,
            intent.planDigest,
            index,
          )!,
          count: s.targets.length,
        }));
        modePrepared.set(intent.operationId, {
          actor: cap.actor,
          scope: cap.scope,
          channel: cap.channel,
          sessionStamp: stamp(cap.sessionDigest),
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
  async function executeMode(cap: EpisodeMonitoringCapability, raw: unknown) {
    const q = episodeModeConfirmQuery.safeParse(raw);
    if (
      !q.success ||
      !(cap.sessionDigest instanceof Uint8Array) ||
      cap.sessionDigest.byteLength !== 32
    )
      return denied;
    sweep();
    const p = modePrepared.get(q.data.reviewId);
    if (
      !p ||
      p.actor !== cap.actor ||
      p.scope !== cap.scope ||
      p.channel !== cap.channel ||
      p.sessionStamp !== stamp(cap.sessionDigest) ||
      p.intent.source !== q.data.source ||
      p.intent.planDigest !== q.data.planDigest
    )
      return denied;
    // Consume before any await. A restarted process cannot submit the next child.
    modePrepared.delete(q.data.reviewId);
    return withLive(
      cap,
      q.data.source,
      async ({
        binding,
        canContinue,
        readModeEvidence,
        makeModeChildSend,
        token,
      }) => {
        if (!(token instanceof Uint8Array)) return denied;
        const i = p.intent;
        const exact = {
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
        const used = new Set<string>();
        return executeReviewedSonarrEpisodeMode(
          store,
          cap.actor,
          token,
          i,
          allowed,
          () => readModeEvidence(exact),
          async () => {
            const f = await store.runArrEpisodeMonitoringLedger(
              cap.actor,
              "mode-fence",
              exact,
              token,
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
            used.add(child.operationId);
            // One fresh one-shot TLS transport per reviewed, durably admitted
            // child, not one reusable sender for the whole replacement.
            return makeModeChildSend()(child, evidence);
          },
        );
      },
    );
  }
  async function cancelMode(cap: EpisodeMonitoringCapability, raw: unknown) {
    const q = z
      .strictObject({
        source,
        reviewId: z.uuidv4(),
        planDigest: z.string().regex(/^[a-f0-9]{64}$/u),
      })
      .safeParse(raw);
    if (
      !q.success ||
      !(cap.sessionDigest instanceof Uint8Array) ||
      cap.sessionDigest.byteLength !== 32
    )
      return denied;
    sweep();
    const p = modePrepared.get(q.data.reviewId);
    if (
      !p ||
      p.actor !== cap.actor ||
      p.scope !== cap.scope ||
      p.channel !== cap.channel ||
      p.sessionStamp !== stamp(cap.sessionDigest) ||
      p.intent.source !== q.data.source ||
      p.intent.planDigest !== q.data.planDigest ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    modePrepared.delete(q.data.reviewId);
    return {
      state: "review-cancelled" as const,
      source: q.data.source,
      reviewId: q.data.reviewId,
    };
  }

  async function rememberReview(
    cap: Capability,
    exact: {
      source: string;
      activationId: string;
      writeEpoch: string;
      revision: string;
      seriesId: number;
      tvdbId: number;
    },
    evidence: EpisodeMonitoringEvidence,
    operation: EpisodeMonitoringIntent["operation"],
    selected: EpisodeMonitoringEvidence["episodes"],
    canContinue: () => Promise<boolean>,
    undo?: UndoBinding,
    batchChildId?: string,
  ) {
    const credential = nativeMonitoringCredential(cap, batchChildId);
    const proofStamp = nativeMonitoringCredentialStamp(credential);
    if (
      !proofStamp ||
      (!(credential instanceof Uint8Array) && selected.length !== 1)
    )
      return denied;
    const { source, seriesId, tvdbId } = exact;
    const targets = selected.map((e) => ({
      id: e.id,
      tvdbId: e.tvdbId,
      seasonNumber: e.seasonNumber,
      episodeNumber: e.episodeNumber,
    }));
    const includeSpecials = targets.some((t) => t.seasonNumber === 0);
    const draft = {
      ...exact,
      operationId: batchChildId ?? randomUUID(),
      channel: cap.channel,
      operation,
      includeSpecials,
      targets,
      evidenceDigest: "0".repeat(64),
    };
    const bound = bindEpisodeMonitoringEvidence(draft, evidence);
    if (
      !bound ||
      !(await canContinue()) ||
      (undo && bound.changed.length !== targets.length)
    )
      return denied;
    const intent = episodeMonitoringIntent.parse({
      ...draft,
      evidenceDigest: bound.hash,
    });
    if (!bound.changed.length)
      return {
        state: "already-configured" as const,
        source,
        seriesId,
        tvdbId,
        operation,
        ...(batchChildId ? { seriesMonitored: evidence.series.monitored } : {}),
      };
    const target = batchChildId ? batchPrepared : prepared;
    if (
      batchChildId &&
      (prepared.has(batchChildId) ||
        target.has(batchChildId) ||
        target.size >= 200)
    )
      return denied;
    if (!batchChildId && target.size >= maxProofs)
      target.delete(target.keys().next().value!);
    target.set(intent.operationId, {
      actor: cap.actor,
      scope: cap.scope,
      channel: cap.channel,
      sessionStamp: proofStamp,
      revision: exact.revision,
      intent,
      ...(undo ? { undo } : {}),
      expires: clock() + ttl,
    });
    return {
      state: "episode-monitoring-review" as const,
      source,
      seriesId,
      tvdbId,
      operation,
      proof: intent.operationId,
      expiresInMs: ttl,
      episodes: selected.map((e) => ({
        seasonNumber: e.seasonNumber,
        episodeNumber: e.episodeNumber,
        before: e.monitored,
        after: bound.monitored,
        hasFile: e.hasFile,
      })),
      includeSpecials,
      seriesActivationRequested: false as const,
      seasonFlagsChanged: false as const,
      futurePolicyChanged: false as const,
      searchRequested: false as const,
      authorization: "confirmation-required" as const,
      ...(batchChildId ? { seriesMonitored: evidence.series.monitored } : {}),
    };
  }
  async function prepare(cap: Capability, raw: unknown, batchChildId?: string) {
    const q = episodeMonitoringPrepareQuery.safeParse(raw);
    if (
      !q.success ||
      !nativeMonitoringCredential(cap, batchChildId) ||
      (!(nativeMonitoringCredential(cap, batchChildId) instanceof Uint8Array) &&
        q.data.positions.length !== 1)
    )
      return denied;
    sweep();
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence }) => {
        const { source, seriesId, tvdbId, operation, positions } = q.data;
        const exact = {
          source,
          seriesId,
          tvdbId,
          activationId: binding.activationId,
          writeEpoch: binding.writeEpoch,
          revision: binding.revision,
        };
        const evidence = await readEvidence(exact);
        if (!evidence || !(await canContinue())) return denied;
        const selected = positions.flatMap((p) =>
          evidence.episodes.filter(
            (e) =>
              e.seasonNumber === p.seasonNumber &&
              e.episodeNumber === p.episodeNumber,
          ),
        );
        if (selected.length !== positions.length) return denied;
        return rememberReview(
          cap,
          exact,
          evidence,
          operation,
          selected,
          canContinue,
          undefined,
          batchChildId,
        );
      },
      batchChildId,
    );
  }
  async function prepareUndo(cap: Capability, raw: unknown) {
    const q = episodeMonitoringUndoQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence, token }) => {
        const original = await store.runArrEpisodeMonitoringLedger(
          cap.actor,
          "undo-check",
          q.data,
          token,
        );
        if (
          original.state !== "undo-ready" ||
          original.receipt.source !== q.data.source ||
          original.receipt.operationId !== q.data.operationId ||
          original.receipt.state !== "change-observed"
        )
          return denied;
        const { seriesId, tvdbId } = original.receipt;
        const exact = {
          source: q.data.source,
          seriesId,
          tvdbId,
          activationId: binding.activationId,
          writeEpoch: binding.writeEpoch,
          revision: binding.revision,
        };
        const evidence = await readEvidence(exact);
        if (
          !evidence ||
          !matchesEpisodeMonitoringObservation(
            original.expectedObservationDigest,
            evidence,
          ) ||
          !(await canContinue())
        )
          return denied;
        const targets = original.receipt.targets.filter((t) =>
          original.receipt.changedIds.includes(t.id),
        );
        if (
          !targets.length ||
          targets.length !== original.receipt.changedIds.length
        )
          return denied;
        const selected = targets.flatMap((t) =>
          evidence.episodes.filter(
            (e) =>
              e.id === t.id &&
              e.tvdbId === t.tvdbId &&
              e.seasonNumber === t.seasonNumber &&
              e.episodeNumber === t.episodeNumber,
          ),
        );
        if (selected.length !== targets.length) return denied;
        const operation =
          original.receipt.operation === "add-only"
            ? "remove-only"
            : "add-only";
        const undo = {
          originalOperationId: q.data.operationId,
          currentObservationDigest: original.expectedObservationDigest,
        };
        const review = await rememberReview(
          cap,
          exact,
          evidence,
          operation,
          selected,
          canContinue,
          undo,
        );
        return review.state === "episode-monitoring-review"
          ? {
              ...review,
              state: "episode-monitoring-undo-review" as const,
              undoOf: q.data.operationId,
              downloadCancellation: false as const,
            }
          : denied;
      },
    );
  }
  async function history(cap: EpisodeMonitoringCapability, raw: unknown) {
    const q = episodeMonitoringHistoryQuery.safeParse(raw);
    if (
      !q.success ||
      !cap.actor ||
      !cap.scope ||
      !(cap.sessionDigest instanceof Uint8Array) ||
      cap.sessionDigest.byteLength !== 32 ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const pin = approval.find(q.data.source);
    if (!pin) return denied;
    const token = new Uint8Array(cap.sessionDigest),
      digest = Buffer.from(pin.keySha256, "hex");
    try {
      const binding = await store.readActiveArrBinding(
        cap.actor,
        q.data.source,
        pin.baseUrl,
        pin.address,
        digest,
        openEnvelope,
      );
      if (
        !binding ||
        binding.id !== q.data.source ||
        binding.kind !== "sonarr" ||
        binding.baseUrl !== pin.baseUrl ||
        !(await cap.permission.stillSignedIn())
      )
        return denied;
      const result = await store.runArrEpisodeMonitoringLedger(
        cap.actor,
        "history",
        q.data,
        token,
      );
      return result.state === "history" &&
        result.source === q.data.source &&
        result.entries.every(
          (e) => e.actor === cap.actor && e.receipt.source === q.data.source,
        ) &&
        !cap.permission.signal.aborted &&
        (await cap.permission.stillSignedIn())
        ? {
            state: "episode-monitoring-history" as const,
            source: result.source,
            entries: result.entries,
            next: result.next,
          }
        : denied;
    } catch {
      return denied;
    } finally {
      token.fill(0);
      digest.fill(0);
    }
  }
  async function execute(
    cap: Capability,
    raw: unknown,
    undoConfirmed = false,
    batchChild = false,
  ) {
    const q = episodeMonitoringConfirmQuery.safeParse(raw);
    if (!q.success) return denied;
    const childId = batchChild ? q.data.proof : undefined;
    const credential = nativeMonitoringCredential(cap, childId);
    const proofStamp = nativeMonitoringCredentialStamp(credential);
    if (!proofStamp) return denied;
    sweep();
    const target = batchChild ? batchPrepared : prepared;
    const proof = target.get(q.data.proof);
    if (
      !proof ||
      !!proof.undo !== undoConfirmed ||
      proof.actor !== cap.actor ||
      proof.scope !== cap.scope ||
      proof.channel !== cap.channel ||
      proof.intent.source !== q.data.source ||
      proof.sessionStamp !== proofStamp
    )
      return denied;
    target.delete(q.data.proof);
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence, send, token }) => {
        if (
          clock() >= proof.expires ||
          proof.revision !== binding.revision ||
          proof.intent.activationId !== binding.activationId ||
          proof.intent.writeEpoch !== binding.writeEpoch
        )
          return denied;
        const allowed = async () =>
          clock() < proof.expires && (await canContinue());
        const coordinator = createEpisodeMonitoringCoordinator(
          store,
          async (i) =>
            i.operationId === proof.intent.operationId &&
            i.evidenceDigest === proof.intent.evidenceDigest &&
            (await allowed()),
          allowed,
          readEvidence,
          async (i, e) =>
            (await allowed()) ? send(i, e) : { state: "unknown" },
          () => Date.now(),
          proof.undo,
        );
        return coordinator(cap.actor, token, proof.intent);
      },
      childId,
    );
  }
  async function readReceipt(cap: Capability, raw: unknown, childId?: string) {
    const credential = nativeMonitoringCredential(cap, childId);
    const q = episodeMonitoringReceiptQuery.safeParse(raw);
    if (
      !q.success ||
      (childId !== undefined && childId !== q.data.operationId) ||
      !cap.actor ||
      !cap.scope ||
      !credential ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const token = copyNativeMonitoringCredential(credential);
    try {
      const result = await store.runArrEpisodeMonitoringLedger(
        cap.actor,
        "read",
        { operationId: q.data.operationId },
        token,
      );
      return result.state === "observed" &&
        result.receipt.source === q.data.source &&
        (await cap.permission.stillSignedIn())
        ? {
            state: "episode-monitoring-receipt" as const,
            receipt: result.receipt,
          }
        : denied;
    } catch {
      return denied;
    } finally {
      releaseNativeMonitoringCredential(token);
    }
  }
  async function reconcileReceipt(cap: Capability, raw: unknown) {
    const credential = nativeMonitoringCredential(cap);
    const q = episodeMonitoringReceiptQuery.safeParse(raw);
    if (
      !q.success ||
      !cap.actor ||
      !cap.scope ||
      !credential ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const customProof =
      credential instanceof Uint8Array
        ? customNativeWebProof(
            cap.permission.customRead,
            cap.channel,
            credential,
            "series:monitor",
          )
        : undefined;
    if (customProof === null) return denied;
    const customRead = customProof ? cap.permission.customRead : undefined;
    const source = q.data.source,
      pin = approval.find(source);
    if (
      !pin ||
      (!(credential instanceof Uint8Array) &&
        (!pin.baseUrl.startsWith("https://") || pin.allowPlainHttp === true))
    )
      return denied;
    const token = copyNativeMonitoringCredential(credential),
      digest = Buffer.from(pin.keySha256, "hex");
    try {
      const current = () =>
        store.runArrEpisodeMonitoringLedger(
          cap.actor,
          "reconcile-check",
          { source, operationId: q.data.operationId },
          token,
        );
      const initial = await current();
      if (initial.state !== "observation-ready") return denied;
      const intent = episodeMonitoringIntent.safeParse(initial.intent);
      if (
        !intent.success ||
        intent.data.source !== source ||
        intent.data.operationId !== q.data.operationId
      )
        return denied;
      const i = intent.data,
        binding = () =>
          store.readActiveArrBinding(
            cap.actor,
            source,
            pin.baseUrl,
            pin.address,
            digest,
            openEnvelope,
            ...(customRead ? ([customRead] as const) : []),
          );
      const initialBinding = await binding();
      if (
        !initialBinding ||
        (!customRead && initialBinding.revision !== i.revision)
      )
        return denied;
      const readAllowed = async () => {
        if (
          cap.permission.signal.aborted ||
          !(await cap.permission.stillSignedIn())
        )
          return false;
        const live = await current(),
          b = await binding();
        return (
          live.state === "observation-ready" &&
          JSON.stringify(live.intent) === JSON.stringify(initial.intent) &&
          live.expectedObservationDigest ===
            initial.expectedObservationDigest &&
          b?.id === source &&
          b.kind === "sonarr" &&
          b.baseUrl === pin.baseUrl &&
          b.revision === initialBinding.revision &&
          !cap.permission.signal.aborted &&
          (await cap.permission.stillSignedIn())
        );
      };
      if (!(await readAllowed())) return denied;
      const read = createVerifiedSonarrEpisodeMonitoringEvidenceReader({
        admit: approval.admit,
        connect,
        readKey: async (id, signal) =>
          id === source && !signal.aborted && (await readAllowed())
            ? store.readActiveArrKey(
                cap.actor,
                source,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
                initialBinding.revision,
                ...(customRead ? ([customRead] as const) : []),
              )
            : null,
      });
      const observed = await read(
        {
          kind: "Sonarr",
          instanceId: source,
          storedBaseUrl: pin.baseUrl,
          addresses: [pin.address],
        },
        {
          signal: AbortSignal.any([
            cap.permission.signal,
            AbortSignal.timeout(25000),
          ]),
          canContinue: readAllowed,
        },
        i,
      );
      if (
        !matchesEpisodeMonitoringObservation(
          initial.expectedObservationDigest,
          observed,
        ) ||
        !(await readAllowed())
      )
        return denied;
      const result = await store.runArrEpisodeMonitoringLedger(
        cap.actor,
        "reconcile",
        {
          source,
          operationId: i.operationId,
          revision: i.revision,
          observationDigest: initial.expectedObservationDigest,
          observedAtMs: Date.now(),
        },
        token,
      );
      return result.state === "recorded" &&
        result.receipt.state === "change-observed" &&
        result.receipt.source === source &&
        result.receipt.operationId === i.operationId &&
        result.receipt.tvdbId === i.tvdbId &&
        result.receipt.seriesId === i.seriesId &&
        (await cap.permission.stillSignedIn())
        ? {
            state: "episode-monitoring-receipt" as const,
            receipt: result.receipt,
          }
        : denied;
    } catch {
      return denied;
    } finally {
      releaseNativeMonitoringCredential(token);
      digest.fill(0);
    }
  }
  return {
    inspect,
    prepareMode,
    executeMode,
    cancelMode,
    prepare: (cap: Capability, raw: unknown) => prepare(cap, raw),
    prepareBatchChild: (cap: Capability, raw: unknown, childId: string) =>
      z.uuidv4().safeParse(childId).success
        ? prepare(cap, raw, childId)
        : Promise.resolve(denied),
    executeBatchChild: (cap: Capability, raw: unknown) =>
      execute(cap, raw, false, true),
    async observeBatchConfigured(
      cap: Capability,
      raw: unknown,
      childId?: string,
    ) {
      const q = episodeMonitoringPrepareQuery.safeParse(raw);
      if (!q.success) return false;
      const credential = nativeMonitoringCredential(cap, childId);
      if (
        !credential ||
        (!(credential instanceof Uint8Array) && q.data.positions.length !== 1)
      )
        return false;
      const r = await inspect(
        cap,
        {
          source: q.data.source,
          seriesId: q.data.seriesId,
          tvdbId: q.data.tvdbId,
        },
        childId,
      );
      return (
        r.state === "episode-monitoring-inspection" &&
        (q.data.operation !== "add-only" || r.seriesMonitored) &&
        q.data.positions.every((p) =>
          r.episodes.some(
            (e) =>
              e.seasonNumber === p.seasonNumber &&
              e.episodeNumber === p.episodeNumber &&
              e.monitored === (q.data.operation === "add-only"),
          ),
        )
      );
    },
    discardBatchChildren(ids: readonly string[]) {
      for (const id of ids) batchPrepared.delete(id);
    },
    prepareUndo,
    history,
    execute: (cap: Capability, raw: unknown) => execute(cap, raw),
    executeUndo: (cap: Capability, raw: unknown) => execute(cap, raw, true),
    readReceipt,
    reconcileReceipt,
    clearSource(sourceId: string) {
      for (const [id, p] of prepared)
        if (p.intent.source === sourceId) prepared.delete(id);
      for (const [id, p] of batchPrepared)
        if (p.intent.source === sourceId) batchPrepared.delete(id);
      for (const [id, p] of modePrepared)
        if (p.intent.source === sourceId) modePrepared.delete(id);
    },
  };
}
