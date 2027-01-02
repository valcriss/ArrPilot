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
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedRadarrMovieMonitoringEvidenceReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createVerifiedRadarrMovieMonitoringTransport } from "./verified-radarr-movie-monitoring.js";
import {
  movieMonitoringIntent,
  movieMonitoringTarget,
  bindMovieMonitoringEvidence,
  matchesMovieMonitoringDigest,
  type MovieMonitoringIntent,
  type MovieMonitoringEvidence,
} from "./radarr-movie-monitoring-contract.js";
import { createMovieMonitoringCoordinator } from "./movie-monitoring-coordinator.js";
import { movieMonitoringPrepareQuery } from "./monitoring-prepare-contract.js";
export { movieMonitoringPrepareQuery } from "./monitoring-prepare-contract.js";
const source = movieMonitoringTarget.shape.source;
export const movieMonitoringInspectQuery = movieMonitoringTarget;
export const movieMonitoringConfirmQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
});
export const movieMonitoringReceiptQuery = z.strictObject({
  source,
  operationId: z.uuidv4(),
});
export const movieMonitoringHistoryQuery = z.strictObject({
  source,
  limit: z.int().min(1).max(50),
  before: z
    .strictObject({ createdAtMs: z.int().positive(), operationId: z.uuidv4() })
    .nullable(),
});
export const movieMonitoringUndoQuery = movieMonitoringReceiptQuery;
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
  | "readActiveMovieMonitoringBinding"
  | "readActiveMovieMonitoringKey"
  | "runArrMovieMonitoringLedger"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      | "readProductionMovieMonitoringBinding"
      | "readProductionMovieMonitoringKey"
    >
  >;
type Permission = Readonly<{
  customRead?: CustomSourceReadAuthorization | undefined;
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;
type Connect = NonNullable<
  Parameters<typeof createVerifiedRadarrMovieMonitoringTransport>[0]["connect"]
>;
export type MovieMonitoringCapability = Readonly<{
  actor: string;
  scope: string;
  channel: "web" | "mcp";
  sessionDigest: Uint8Array;
  permission: Permission;
}>;
type Capability =
  MovieMonitoringCapability | ProductionNativeMonitoringCapability;
const ttl = 120000,
  maxProofs = 128;
const denied = { state: "not-submitted" } as const;

/** Web and MCP share this exact-movie monitoring review. It must be
 * reached only through a current MFA-bound source-specific movie monitoring grant and
 * explicit channel consent. Consultative metadata previews confer no monitoring proof. */
export function createActiveMovieMonitoringExecution(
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
      intent: MovieMonitoringIntent;
      undo?: UndoBinding;
      expires: number;
    }
  >();
  // Child reviews must never be directly executable through the singleton route.
  const batchPrepared = new Map<
    string,
    NonNullable<ReturnType<typeof prepared.get>>
  >();
  function sweep() {
    const now = clock();
    for (const map of [prepared, batchPrepared])
      for (const [key, p] of map) if (now >= p.expires) map.delete(key);
  }
  async function withLive<T>(
    cap: Capability,
    sourceId: string,
    work: (ctx: {
      binding: NonNullable<
        Awaited<ReturnType<Store["readActiveMovieMonitoringBinding"]>>
      >;
      canContinue: () => Promise<boolean>;
      readEvidence: (
        intent: unknown,
      ) => ReturnType<
        ReturnType<typeof createVerifiedRadarrMovieMonitoringEvidenceReader>
      >;
      send: (
        intent: MovieMonitoringIntent,
        evidence: unknown,
      ) => ReturnType<
        ReturnType<
          ReturnType<typeof createVerifiedRadarrMovieMonitoringTransport>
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
          "movie:monitor",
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
          ? store.readActiveMovieMonitoringBinding(
              cap.actor,
              sourceId,
              pin.baseUrl,
              pin.address,
              digest,
              token,
              openEnvelope,
              ...(customWrite ? ([customWrite] as const) : []),
            )
          : (store.readProductionMovieMonitoringBinding?.(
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
        binding.kind !== "radarr" ||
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
            ? store.readActiveMovieMonitoringKey(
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
            : (store.readProductionMovieMonitoringKey?.(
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
        kind: "Radarr" as const,
        instanceId: sourceId,
        storedBaseUrl: binding.baseUrl,
        addresses: [pin.address],
      };
      const read = createVerifiedRadarrMovieMonitoringEvidenceReader({
        admit: approval.admit,
        connect,
        readKey,
      });
      const readEvidence = (raw: unknown) => {
        const input = z
          .object({
            source,
            tmdbId: movieMonitoringTarget.shape.tmdbId,
            nativeMovieId: movieMonitoringTarget.shape.nativeMovieId,
          })
          .safeParse(raw);
        if (!input.success) return Promise.resolve(null);
        return read(
          native,
          {
            signal: AbortSignal.any([
              cap.permission.signal,
              AbortSignal.timeout(25000),
            ]),
            canContinue,
          },
          input.data,
        );
      };
      const send = createVerifiedRadarrMovieMonitoringTransport({
        admit: approval.admit,
        readKey,
        ...(monitorConnect ? { connect: monitorConnect } : {}),
      })(native, { signal: cap.permission.signal, canContinue });
      return await work({ binding, canContinue, readEvidence, send, token });
    } catch {
      return denied;
    } finally {
      digest.fill(0);
      releaseNativeMonitoringCredential(token);
    }
  }

  async function inspect(cap: Capability, raw: unknown, childId?: string) {
    const q = movieMonitoringInspectQuery.safeParse(raw);
    if (!q.success) return denied;
    return withLive(
      cap,
      q.data.source,
      async ({ canContinue, readEvidence }) => {
        const evidence = await readEvidence(q.data);
        if (!evidence || !(await canContinue())) return denied;
        return {
          state: "movie-monitoring-inspection" as const,
          ...q.data,
          title: evidence.title,
          year: evidence.year,
          monitored: evidence.monitored,
          effectiveMonitored: evidence.monitored,
          hasFile: evidence.hasFile,
          searchRequested: false as const,
        };
      },
      childId,
    );
  }
  async function rememberReview(
    cap: Capability,
    evidence: MovieMonitoringEvidence,
    monitored: boolean,
    binding: { activationId: string; writeEpoch: string; revision: string },
    canContinue: () => Promise<boolean>,
    undo?: UndoBinding,
    childId?: string,
  ) {
    const proofStamp = nativeMonitoringCredentialStamp(
      nativeMonitoringCredential(cap, childId),
    );
    if (!proofStamp) return denied;
    const { source, tmdbId, nativeMovieId } = evidence;
    const exact = { source, tmdbId, nativeMovieId };
    if (evidence.monitored === monitored)
      return undo
        ? denied
        : { state: "already-configured" as const, ...exact, monitored };
    const draft = {
      ...exact,
      activationId: binding.activationId,
      writeEpoch: binding.writeEpoch,
      revision: binding.revision,
      operationId: childId ?? randomUUID(),
      channel: cap.channel,
      monitored,
      evidenceDigest: "0".repeat(64),
    };
    const bound = bindMovieMonitoringEvidence(draft, evidence);
    if (!bound || !(await canContinue())) return denied;
    const intent = movieMonitoringIntent.parse({
      ...draft,
      evidenceDigest: bound.hash,
    });
    const map = childId === undefined ? prepared : batchPrepared;
    if (childId !== undefined && (undo || map.has(childId) || map.size >= 200))
      return denied;
    if (childId === undefined && map.size >= maxProofs)
      map.delete(map.keys().next().value!);
    map.set(intent.operationId, {
      actor: cap.actor,
      scope: cap.scope,
      channel: cap.channel,
      sessionStamp: proofStamp,
      revision: binding.revision,
      intent,
      ...(undo ? { undo } : {}),
      expires: clock() + ttl,
    });
    return {
      state: "movie-monitoring-review" as const,
      ...exact,
      title: evidence.title,
      year: evidence.year,
      proof: intent.operationId,
      expiresInMs: ttl,
      before: evidence.monitored,
      after: monitored,
      hasFile: evidence.hasFile,
      futureAutomaticSearchPossible: monitored,
      searchRequested: false as const,
      otherSettingsChanged: false as const,
      authorization: "confirmation-required" as const,
    };
  }
  async function prepareInternal(
    cap: Capability,
    raw: unknown,
    childId?: string,
  ) {
    const q = movieMonitoringPrepareQuery.safeParse(raw);
    if (
      !q.success ||
      (childId !== undefined &&
        (!z.uuidv4().safeParse(childId).success ||
          !nativeMonitoringCredential(cap, childId)))
    )
      return denied;
    sweep();
    if (childId !== undefined && batchPrepared.has(childId)) return denied;
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence }) => {
        const evidence = await readEvidence(q.data);
        if (!evidence || !(await canContinue())) return denied;
        return rememberReview(
          cap,
          evidence,
          q.data.monitored,
          binding,
          canContinue,
          undefined,
          childId,
        );
      },
      childId,
    );
  }
  /** An undo review is a new, explicit inverse command, not a rollback of
   * files/downloads or a replay. Durable eligibility is rechecked at reserve
   * and admission; the original observation must match again at execution. */
  async function prepareUndo(cap: Capability, raw: unknown) {
    const q = movieMonitoringUndoQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence, token }) => {
        const original = await store.runArrMovieMonitoringLedger(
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
        const before = await readEvidence({
          source: q.data.source,
          tmdbId: original.receipt.tmdbId,
          nativeMovieId: original.receipt.nativeMovieId,
        });
        if (
          !before ||
          !matchesMovieMonitoringDigest(
            original.expectedObservationDigest,
            before,
          ) ||
          before.monitored !== original.receipt.monitored ||
          !(await canContinue())
        )
          return denied;
        const undo = {
          originalOperationId: q.data.operationId,
          currentObservationDigest: original.expectedObservationDigest,
        };
        const review = await rememberReview(
          cap,
          before,
          original.receipt.beforeMonitored,
          binding,
          canContinue,
          undo,
        );
        return review.state === "movie-monitoring-review"
          ? {
              ...review,
              state: "movie-monitoring-undo-review" as const,
              undoOf: q.data.operationId,
              downloadCancellation: false as const,
            }
          : denied;
      },
    );
  }
  async function history(cap: Capability, raw: unknown) {
    const q = movieMonitoringHistoryQuery.safeParse(raw);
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
        binding.kind !== "radarr" ||
        binding.baseUrl !== pin.baseUrl ||
        !(await cap.permission.stillSignedIn())
      )
        return denied;
      const result = await store.runArrMovieMonitoringLedger(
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
            state: "movie-monitoring-history" as const,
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
  async function executeInternal(
    cap: Capability,
    raw: unknown,
    batch = false,
    undoConfirmed?: boolean,
  ) {
    const q = movieMonitoringConfirmQuery.safeParse(raw);
    if (!q.success) return denied;
    const childId = batch ? q.data.proof : undefined;
    const credential = nativeMonitoringCredential(cap, childId);
    const proofStamp = nativeMonitoringCredentialStamp(credential);
    if (!proofStamp) return denied;
    sweep();
    const map = batch ? batchPrepared : prepared;
    const proof = map.get(q.data.proof);
    if (
      !proof ||
      (undoConfirmed !== undefined && !!proof.undo !== undoConfirmed) ||
      proof.actor !== cap.actor ||
      proof.scope !== cap.scope ||
      proof.channel !== cap.channel ||
      proof.intent.source !== q.data.source ||
      proof.sessionStamp !== proofStamp
    )
      return denied;
    map.delete(q.data.proof);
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
        const coordinator = createMovieMonitoringCoordinator(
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
    const q = movieMonitoringReceiptQuery.safeParse(raw);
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
    const pin = approval.find(q.data.source);
    if (
      !pin ||
      (!(credential instanceof Uint8Array) &&
        (!pin.baseUrl.startsWith("https://") || pin.allowPlainHttp === true))
    )
      return denied;
    const token = copyNativeMonitoringCredential(credential),
      digest = Buffer.from(pin.keySha256, "hex");
    try {
      const binding = await store.readActiveArrBinding(
        cap.actor,
        q.data.source,
        pin.baseUrl,
        pin.address,
        digest,
        openEnvelope,
        ...(cap.permission.customRead
          ? ([cap.permission.customRead] as const)
          : []),
      );
      if (
        !binding ||
        binding.id !== q.data.source ||
        binding.kind !== "radarr" ||
        binding.baseUrl !== pin.baseUrl ||
        !(await cap.permission.stillSignedIn())
      )
        return denied;
      const result = await store.runArrMovieMonitoringLedger(
        cap.actor,
        "read",
        { operationId: q.data.operationId },
        token,
      );
      return result.state === "observed" &&
        result.receipt.source === q.data.source &&
        (await cap.permission.stillSignedIn())
        ? {
            state: "movie-monitoring-receipt" as const,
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
  async function reconcileReceipt(cap: Capability, raw: unknown) {
    const credential = nativeMonitoringCredential(cap);
    const q = movieMonitoringReceiptQuery.safeParse(raw);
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
            "movie:monitor",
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
        store.runArrMovieMonitoringLedger(
          cap.actor,
          "reconcile-check",
          { source, operationId: q.data.operationId },
          token,
        );
      const initial = await current();
      if (initial.state !== "observation-ready") return denied;
      const intent = movieMonitoringIntent.safeParse(initial.intent);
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
          b.kind === "radarr" &&
          b.baseUrl === pin.baseUrl &&
          b.revision === initialBinding.revision &&
          !cap.permission.signal.aborted &&
          (await cap.permission.stillSignedIn())
        );
      };
      if (!(await readAllowed())) return denied;
      const read = createVerifiedRadarrMovieMonitoringEvidenceReader({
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
          kind: "Radarr",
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
        { source, tmdbId: i.tmdbId, nativeMovieId: i.nativeMovieId },
      );
      if (
        !matchesMovieMonitoringDigest(
          initial.expectedObservationDigest,
          observed,
        ) ||
        !(await readAllowed())
      )
        return denied;
      const result = await store.runArrMovieMonitoringLedger(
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
        result.receipt.tmdbId === i.tmdbId &&
        result.receipt.nativeMovieId === i.nativeMovieId &&
        result.receipt.monitored === i.monitored &&
        (await cap.permission.stillSignedIn())
        ? {
            state: "movie-monitoring-receipt" as const,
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
    prepare: (cap: Capability, raw: unknown) => prepareInternal(cap, raw),
    prepareBatchChild: (cap: Capability, raw: unknown, childId: string) =>
      prepareInternal(cap, raw, childId),
    prepareUndo,
    history,
    execute: (cap: Capability, raw: unknown) =>
      executeInternal(
        cap,
        raw,
        false,
        nativeMonitoringCredential(cap) instanceof Uint8Array
          ? undefined
          : false,
      ),
    executeUndo: (cap: Capability, raw: unknown) =>
      executeInternal(cap, raw, false, true),
    executeBatchChild: (cap: Capability, raw: unknown) =>
      executeInternal(cap, raw, true),
    discardBatchChildren(ids: readonly string[]) {
      for (const id of ids) batchPrepared.delete(id);
    },
    async observeBatchConfigured(
      cap: Capability,
      raw: unknown,
      childId?: string,
    ) {
      const q = movieMonitoringPrepareQuery.safeParse(raw);
      if (!q.success) return false;
      const { monitored, ...identity } = q.data;
      const result = await inspect(cap, identity, childId);
      return (
        result.state === "movie-monitoring-inspection" &&
        result.monitored === monitored
      );
    },
    readReceipt,
    reconcileReceipt,
    clearSource(sourceId: string) {
      for (const map of [prepared, batchPrepared])
        for (const [id, p] of map)
          if (p.intent.source === sourceId) map.delete(id);
    },
  };
}
