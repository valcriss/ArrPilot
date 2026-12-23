import { createHash, randomUUID } from "node:crypto";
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
const source = movieMonitoringTarget.shape.source;
export const movieMonitoringInspectQuery = movieMonitoringTarget;
export const movieMonitoringPrepareQuery = movieMonitoringTarget.extend({
  monitored: z.boolean(),
});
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
>;
type Permission = Readonly<{
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;
type Connect = NonNullable<
  Parameters<typeof createVerifiedRadarrMovieMonitoringTransport>[0]["connect"]
>;
type Capability = Readonly<{
  actor: string;
  scope: string;
  channel: "web" | "mcp";
  sessionDigest: Uint8Array;
  permission: Permission;
}>;
const ttl = 120000,
  maxProofs = 128;
const denied = { state: "not-submitted" } as const;
const stamp = (digest: Uint8Array) =>
  createHash("sha256").update(digest).digest("hex");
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
  function sweep() {
    const now = clock();
    for (const [key, p] of prepared) if (now >= p.expires) prepared.delete(key);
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
      token: Uint8Array;
    }) => Promise<T>,
  ): Promise<T | typeof denied> {
    if (
      !nativeQualified() ||
      !cap.actor ||
      !cap.scope ||
      !(cap.sessionDigest instanceof Uint8Array) ||
      cap.sessionDigest.byteLength !== 32 ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const pin = approval.find(sourceId);
    if (!pin) return denied;
    const digest = Buffer.from(pin.keySha256, "hex"),
      token = new Uint8Array(cap.sessionDigest);
    try {
      const current = () =>
        store.readActiveMovieMonitoringBinding(
          cap.actor,
          sourceId,
          pin.baseUrl,
          pin.address,
          digest,
          token,
          openEnvelope,
        );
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
          : store.readActiveMovieMonitoringKey(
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
            );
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
      token.fill(0);
    }
  }

  async function inspect(cap: Capability, raw: unknown) {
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
    );
  }
  async function rememberReview(
    cap: Capability,
    evidence: MovieMonitoringEvidence,
    monitored: boolean,
    binding: { activationId: string; writeEpoch: string; revision: string },
    canContinue: () => Promise<boolean>,
    undo?: UndoBinding,
  ) {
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
      operationId: randomUUID(),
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
    if (prepared.size >= maxProofs)
      prepared.delete(prepared.keys().next().value!);
    prepared.set(intent.operationId, {
      actor: cap.actor,
      scope: cap.scope,
      channel: cap.channel,
      sessionStamp: stamp(cap.sessionDigest),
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
  async function prepare(cap: Capability, raw: unknown) {
    const q = movieMonitoringPrepareQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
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
        );
      },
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
  async function execute(cap: Capability, raw: unknown) {
    const q = movieMonitoringConfirmQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    const proof = prepared.get(q.data.proof);
    if (
      !proof ||
      proof.actor !== cap.actor ||
      proof.scope !== cap.scope ||
      proof.channel !== cap.channel ||
      proof.intent.source !== q.data.source ||
      !(cap.sessionDigest instanceof Uint8Array) ||
      proof.sessionStamp !== stamp(cap.sessionDigest)
    )
      return denied;
    prepared.delete(q.data.proof);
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
    );
  }
  async function readReceipt(cap: Capability, raw: unknown) {
    const q = movieMonitoringReceiptQuery.safeParse(raw);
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
      token.fill(0);
      digest.fill(0);
    }
  }
  async function reconcileReceipt(cap: Capability, raw: unknown) {
    const q = movieMonitoringReceiptQuery.safeParse(raw);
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
    const source = q.data.source,
      pin = approval.find(source);
    if (!pin) return denied;
    const token = new Uint8Array(cap.sessionDigest),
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
          );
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
          b.revision === i.revision &&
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
                i.revision,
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
      token.fill(0);
      digest.fill(0);
    }
  }
  return {
    inspect,
    prepare,
    prepareUndo,
    history,
    execute,
    readReceipt,
    reconcileReceipt,
    clearSource(sourceId: string) {
      for (const [id, p] of prepared)
        if (p.intent.source === sourceId) prepared.delete(id);
    },
  };
}
