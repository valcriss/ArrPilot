import {
  nativeAdditionCredential,
  nativeAdditionCredentialStamp,
  copyNativeAdditionCredential,
  releaseNativeAdditionCredential,
  type NativeAdditionCredential,
  type ProductionNativeAdditionCapability,
} from "./native-addition-credential.js";
import { customNativeWebProof } from "./custom-web-action-policy.js";
import type { CustomSourceReadAuthorization } from "@arrpilot/database";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedSonarrSeriesAdditionEvidenceReader,
  createVerifiedSonarrSeriesRegistrationObservation,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createVerifiedSonarrSeriesAdditionTransport } from "./verified-sonarr-series-addition.js";
import {
  seriesAdditionIntent,
  bindSeriesAdditionEvidence,
  type SeriesAdditionIntent,
} from "./sonarr-addition-contract.js";
import {
  seriesAdditionSelection,
  privateSonarrSeriesPreparationInput,
} from "./private-sonarr-series-preparation.js";
import { createSeriesAdditionCoordinator } from "./series-addition-coordinator.js";
const source = privateSonarrSeriesPreparationInput.shape.source,
  id = z.int().positive().max(2147483647);
export const seriesAdditionPrepareQuery = z.strictObject({
  source,
  tvdbId: id,
  selection: seriesAdditionSelection,
});
export const seriesAdditionConfirmQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
});
export const seriesAdditionReceiptQuery = z.strictObject({
  source,
  operationId: z.uuidv4(),
});
export const prepareSeriesAdditionWebInput = z
  .strictObject({
    action: z.literal("series-addition-prepare"),
    draftId: source,
    query: seriesAdditionPrepareQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const executeSeriesAdditionWebInput = z
  .strictObject({
    action: z.literal("series-addition-confirm"),
    draftId: source,
    query: seriesAdditionConfirmQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const readSeriesAdditionReceiptWebInput = z
  .strictObject({
    action: z.literal("series-addition-receipt"),
    draftId: source,
    query: seriesAdditionReceiptQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const reconcileSeriesAdditionReceiptWebInput = z
  .strictObject({
    action: z.literal("series-addition-reconcile"),
    draftId: source,
    query: seriesAdditionReceiptQuery,
  })
  .refine((v) => v.draftId === v.query.source);
const displayRef = z.strictObject({ id, label: z.string().min(1).max(120) });
export const seriesAdditionReviewOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("series-addition-review"),
    source,
    tvdbId: id,
    proof: z.uuidv4(),
    expiresInMs: z.literal(120000),
    series: z.strictObject({
      title: z.string().min(1).max(200),
      year: z.int().min(1800).max(9999).nullable(),
    }),
    settings: z.strictObject({
      profile: displayRef,
      folder: displayRef,
      tags: z.array(displayRef).max(30),
      seriesType: seriesAdditionSelection.shape.seriesType,
      seasonFolder: z.boolean(),
      mode: z.literal("unmonitored"),
      monitored: z.literal(false),
      seasons: z
        .array(
          z.strictObject({
            seasonNumber: z.int().min(0).max(999),
            monitored: z.literal(false),
          }),
        )
        .max(128),
      futureSeasons: z.literal(false),
      searchRequested: z.literal(false),
    }),
    authorization: z.literal("confirmation-required"),
  }),
]);
export const seriesAdditionReceipt = z
  .strictObject({
    operationId: z.uuidv4(),
    source: source.nullable(),
    tvdbId: id,
    state: z.enum([
      "reserved",
      "dispatching",
      "accepted",
      "outcome-unknown",
      "registration-observed",
      "refused",
    ]),
    reason: z.enum([
      "confirmed",
      "claimed",
      "dispatch-admitted",
      "native-accepted",
      "transport-unknown",
      "restored-uncertain",
      "restart-uncertain",
      "authorization-changed",
      "registration-observed",
      "revoked-before-dispatch",
      "duplicate-before-dispatch",
      "preflight-refused",
    ]),
    nativeSeriesId: id.nullable(),
    createdAtMs: z.int().positive(),
    updatedAtMs: z.int().positive(),
    monitoring: z.enum(["series-reported-unmonitored", "not-verified"]),
    episodes: z.literal("not-verified"),
    searchRequested: z.literal(false),
    download: z.literal("not-verified"),
  })
  .refine(
    (r) =>
      r.updatedAtMs >= r.createdAtMs &&
      (r.state === "accepted" || r.state === "registration-observed") ===
        (r.nativeSeriesId !== null) &&
      (r.monitoring === "series-reported-unmonitored") ===
        (r.state === "accepted"),
  );
export const seriesAdditionExecutionOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({ state: z.literal("needs-reconciliation") }),
  z.strictObject({
    state: z.literal("journal-result"),
    result: z.union([
      z.strictObject({
        state: z.enum(["recorded", "replayed"]),
        receipt: seriesAdditionReceipt,
      }),
      z.strictObject({
        state: z.enum(["conflict", "invalid", "denied", "unavailable"]),
      }),
    ]),
  }),
]);
export const seriesAdditionReceiptOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("series-addition-receipt"),
    receipt: seriesAdditionReceipt,
  }),
]);
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readActiveArrBinding"
  | "readActiveArrKey"
  | "readActiveSeriesAdditionBinding"
  | "readActiveSeriesAdditionKey"
  | "runArrSeriesAdditionLedger"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      "readProductionSeriesAdditionBinding" | "readProductionSeriesAdditionKey"
    >
  >;
type Permission = Readonly<{
  customRead?: CustomSourceReadAuthorization | undefined;
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;
type Connect = NonNullable<
  Parameters<typeof createVerifiedSonarrSeriesAdditionTransport>[0]["connect"]
>;
export type SeriesAdditionCapability = Readonly<{
  actor: string;
  scope: string;
  channel: "web" | "mcp";
  sessionDigest: Uint8Array;
  permission: Permission;
}>;
type AnySeriesAdditionCapability =
  SeriesAdditionCapability | ProductionNativeAdditionCapability;
const ttl = 120000,
  maxProofs = 128;
const denied = { state: "not-submitted" } as const;

/** Web and MCP share this exact per-series execution preparation. It must be
 * reached only through a current MFA-bound source-specific addition grant and
 * explicit channel consent. Consultative metadata previews have no proof. */
export function createActiveSeriesAdditionExecution(
  {
    store,
    approval,
    openEnvelope,
    connect = createLocalVerifiedArrChannel(),
    seriesConnect,
    nativeQualified = () => false,
  }: {
    store: Store;
    approval: ReturnType<typeof parsePrivateArrApproval>;
    openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
    connect?: VerifiedArrConnect;
    seriesConnect?: Connect;
    /** Internal gate, not a configurable permission; default is closed. */
    nativeQualified?: () => boolean;
  },
  clock = () => performance.now(),
) {
  type Prepared = {
    actor: string;
    scope: string;
    channel: "web" | "mcp";
    sessionStamp: string;
    revision: string;
    intent: SeriesAdditionIntent;
    expires: number;
  };
  const prepared = new Map<string, Prepared>();
  // Group child proofs are intentionally inaccessible to singleton confirmation.
  const batchPrepared = new Map<string, Prepared>();
  function sweep() {
    const now = clock();
    for (const map of [prepared, batchPrepared])
      for (const [key, p] of map) if (now >= p.expires) map.delete(key);
  }
  async function withLive<T>(
    cap: AnySeriesAdditionCapability,
    sourceId: string,
    work: (ctx: {
      binding: NonNullable<
        Awaited<ReturnType<Store["readActiveSeriesAdditionBinding"]>>
      >;
      canContinue: () => Promise<boolean>;
      readEvidence: (
        intent: SeriesAdditionIntent,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrSeriesAdditionEvidenceReader>
      >;
      observeRegistration: (
        tvdbId: number,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrSeriesRegistrationObservation>
      >;
      send: (
        intent: SeriesAdditionIntent,
        evidence: unknown,
      ) => ReturnType<
        ReturnType<
          ReturnType<typeof createVerifiedSonarrSeriesAdditionTransport>
        >
      >;
      token: NativeAdditionCredential;
    }) => Promise<T>,
    childId?: string,
  ): Promise<T | typeof denied> {
    const credential = nativeAdditionCredential(cap, childId);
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
          "series:add",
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
      token = copyNativeAdditionCredential(credential);
    try {
      const current = () =>
        token instanceof Uint8Array
          ? store.readActiveSeriesAdditionBinding(
              cap.actor,
              sourceId,
              pin.baseUrl,
              pin.address,
              digest,
              token,
              openEnvelope,
              ...(customWrite ? ([customWrite] as const) : []),
            )
          : (store.readProductionSeriesAdditionBinding?.(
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
            ? store.readActiveSeriesAdditionKey(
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
            : (store.readProductionSeriesAdditionKey?.(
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
      const read = createVerifiedSonarrSeriesAdditionEvidenceReader({
        admit: approval.admit,
        connect,
        readKey,
      });
      const readEvidence = (intent: SeriesAdditionIntent) =>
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
      const send = createVerifiedSonarrSeriesAdditionTransport({
        admit: approval.admit,
        readKey,
        ...(seriesConnect ? { connect: seriesConnect } : {}),
      })(native, { signal: cap.permission.signal, canContinue });
      const observe = createVerifiedSonarrSeriesRegistrationObservation({
        admit: approval.admit,
        connect,
        readKey,
      });
      const observeRegistration = (tvdbId: number) =>
        observe(
          native,
          {
            signal: AbortSignal.any([
              cap.permission.signal,
              AbortSignal.timeout(10000),
            ]),
            canContinue,
          },
          tvdbId,
        );
      return await work({
        binding,
        canContinue,
        readEvidence,
        observeRegistration,
        send,
        token,
      });
    } catch {
      return denied;
    } finally {
      digest.fill(0);
      releaseNativeAdditionCredential(token);
    }
  }
  async function prepareInternal(
    cap: AnySeriesAdditionCapability,
    raw: unknown,
    childId?: string,
  ) {
    const request = seriesAdditionPrepareQuery.safeParse(raw);
    if (
      !request.success ||
      (childId !== undefined && !z.uuidv4().safeParse(childId).success)
    )
      return denied;
    sweep();
    if (
      childId !== undefined &&
      (batchPrepared.has(childId) || !nativeAdditionCredential(cap, childId))
    )
      return denied;
    const proofStamp = nativeAdditionCredentialStamp(
      nativeAdditionCredential(cap, childId),
    );
    if (!proofStamp) return denied;
    const { source, tvdbId, selection } = request.data;
    return withLive(
      cap,
      source,
      async ({ binding, canContinue, readEvidence, observeRegistration }) => {
        const operationId = childId ?? randomUUID();
        const draft: SeriesAdditionIntent = {
          operationId,
          source,
          activationId: binding.activationId,
          writeEpoch: binding.writeEpoch,
          revision: binding.revision,
          tvdbId,
          selection,
          evidenceDigest: "0".repeat(64),
          channel: cap.channel,
        };
        const evidence = await readEvidence(draft),
          bound = evidence && bindSeriesAdditionEvidence(draft, evidence);
        if (!bound) {
          if (childId !== undefined && (await canContinue())) {
            const existing = await observeRegistration(tvdbId);
            if (existing?.tvdbId === tvdbId && (await canContinue()))
              return {
                state: "series-addition-existing" as const,
                source,
                tvdbId,
                nativeSeriesId: existing.nativeSeriesId,
              };
          }
          return denied;
        }
        if (
          bound.qualification !== "unmonitored-only" ||
          !(await canContinue())
        )
          return denied;
        const intent = seriesAdditionIntent.parse({
          ...draft,
          evidenceDigest: bound.hash,
        });
        // This opaque proof authorizes no write until the separate confirmation.
        const map = childId === undefined ? prepared : batchPrepared;
        if (map.size >= maxProofs) {
          if (childId !== undefined) return denied;
          map.delete(map.keys().next().value!);
        }
        map.set(operationId, {
          actor: cap.actor,
          scope: cap.scope,
          channel: cap.channel,
          sessionStamp: proofStamp,
          revision: binding.revision,
          intent,
          expires: clock() + ttl,
        });
        const e = bound.evidence;
        return {
          state: "series-addition-review" as const,
          source,
          tvdbId,
          proof: operationId,
          expiresInMs: ttl,
          series: { title: e.title, year: e.year },
          settings: {
            profile: { id: e.profile.id, label: e.profile.label },
            folder: {
              id: e.folder.id,
              label:
                e.folder.path.split(/[\\/]/u).filter(Boolean).at(-1) ??
                "Folder",
            },
            tags: e.tags,
            seriesType: intent.selection.seriesType,
            seasonFolder: intent.selection.seasonFolder,
            mode: "unmonitored" as const,
            monitored: false as const,
            seasons: [...e.seasons]
              .sort((a, b) => a - b)
              .map((seasonNumber) => ({
                seasonNumber,
                monitored: false as const,
              })),
            futureSeasons: false as const,
            searchRequested: false as const,
          },
          authorization: "confirmation-required" as const,
        };
      },
      childId,
    );
  }
  async function prepare(cap: AnySeriesAdditionCapability, raw: unknown) {
    const result = await prepareInternal(cap, raw);
    return result.state === "series-addition-review" ? result : denied;
  }
  async function prepareBatchChild(
    cap: AnySeriesAdditionCapability,
    raw: unknown,
    childId: string,
  ) {
    return prepareInternal(cap, raw, childId);
  }
  async function executeInternal(
    cap: AnySeriesAdditionCapability,
    raw: unknown,
    batch = false,
  ) {
    const q = seriesAdditionConfirmQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    const childId = batch ? q.data.proof : undefined;
    const credential = nativeAdditionCredential(cap, childId);
    if (!credential) return denied;
    const proofStamp = nativeAdditionCredentialStamp(credential);
    const map = batch ? batchPrepared : prepared;
    const proof = map.get(q.data.proof);
    if (
      !proof ||
      proof.actor !== cap.actor ||
      proof.scope !== cap.scope ||
      proof.channel !== cap.channel ||
      proof.intent.source !== q.data.source ||
      !proofStamp ||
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
        const coordinator = createSeriesAdditionCoordinator(
          store,
          async (i) =>
            i.operationId === proof.intent.operationId &&
            i.evidenceDigest === proof.intent.evidenceDigest &&
            (await allowed()),
          allowed,
          readEvidence,
          async (i, e) =>
            (await allowed()) ? send(i, e) : { state: "unknown" },
        );
        return coordinator(cap.actor, token, proof.intent);
      },
      childId,
    );
  }
  async function observeBatchExisting(
    cap: AnySeriesAdditionCapability,
    raw: unknown,
    childId?: string,
  ) {
    const credential = nativeAdditionCredential(cap, childId);
    if (
      !credential ||
      (childId === undefined && !(credential instanceof Uint8Array))
    )
      return null;
    const query = seriesAdditionPrepareQuery.safeParse(raw);
    if (!query.success) return null;
    const result = await withLive(
      cap,
      query.data.source,
      async ({ observeRegistration, canContinue }) => {
        const observed = await observeRegistration(query.data.tvdbId);
        return observed?.tvdbId === query.data.tvdbId && (await canContinue())
          ? observed.nativeSeriesId
          : null;
      },
      childId,
    );
    return typeof result === "number" ? result : null;
  }
  const execute = (cap: AnySeriesAdditionCapability, raw: unknown) =>
    executeInternal(cap, raw);
  const executeBatchChild = (cap: AnySeriesAdditionCapability, raw: unknown) =>
    executeInternal(cap, raw, true);
  function discardBatchChildren(ids: readonly string[]) {
    for (const id of ids) batchPrepared.delete(id);
  }
  async function readReceipt(
    cap: AnySeriesAdditionCapability,
    raw: unknown,
    childId?: string,
  ) {
    const q = seriesAdditionReceiptQuery.safeParse(raw);
    const credential = nativeAdditionCredential(cap, childId);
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
    const digest = copyNativeAdditionCredential(credential);
    try {
      const result = await store.runArrSeriesAdditionLedger(
        cap.actor,
        "read",
        { operationId: q.data.operationId },
        digest,
      );
      return result.state === "observed" &&
        result.receipt.source === q.data.source &&
        (await cap.permission.stillSignedIn())
        ? { state: "series-addition-receipt" as const, receipt: result.receipt }
        : denied;
    } catch {
      return denied;
    } finally {
      releaseNativeAdditionCredential(digest);
    }
  }
  /** Explicit positive-only reconciliation under the original active source.
   * This path cannot obtain a write key or dispatch a native command. A
   * revoked addition grant does not itself revoke an administrator's read. */
  async function reconcileReceipt(
    cap: AnySeriesAdditionCapability,
    raw: unknown,
  ) {
    const q = seriesAdditionReceiptQuery.safeParse(raw);
    const credential = nativeAdditionCredential(cap);
    if (q.success && credential && !(credential instanceof Uint8Array)) {
      return withLive(
        cap,
        q.data.source,
        async ({ binding, canContinue, observeRegistration, token }) => {
          const source = q.data.source,
            operationId = q.data.operationId;
          const initial = await store.runArrSeriesAdditionLedger(
            cap.actor,
            "reconcile-check",
            { source, operationId },
            token,
          );
          if (
            initial.state !== "reconcile-ready" ||
            initial.revision !== binding.revision ||
            initial.activationId !== binding.activationId ||
            !(await canContinue())
          )
            return denied;
          const observed = await observeRegistration(initial.tvdbId);
          if (
            !observed ||
            observed.tvdbId !== initial.tvdbId ||
            !(await canContinue())
          )
            return denied;
          const result = await store.runArrSeriesAdditionLedger(
            cap.actor,
            "reconcile",
            { source, operationId, revision: initial.revision, ...observed },
            token,
          );
          return result.state === "recorded" &&
            result.receipt.state === "registration-observed" &&
            result.receipt.source === source &&
            result.receipt.operationId === operationId &&
            result.receipt.tvdbId === initial.tvdbId &&
            result.receipt.nativeSeriesId === observed.nativeSeriesId &&
            (await canContinue())
            ? {
                state: "series-addition-receipt" as const,
                receipt: result.receipt,
              }
            : denied;
        },
      );
    }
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
    const customProof = customNativeWebProof(
      cap.permission.customRead,
      cap.channel,
      cap.sessionDigest,
      "series:add",
    );
    if (customProof === null) return denied;
    const customRead = customProof ? cap.permission.customRead : undefined;
    const source = q.data.source,
      pin = approval.find(source);
    if (!pin) return denied;
    const token = new Uint8Array(cap.sessionDigest),
      digest = Buffer.from(pin.keySha256, "hex");
    try {
      const current = () =>
        store.runArrSeriesAdditionLedger(
          cap.actor,
          "reconcile-check",
          { source, operationId: q.data.operationId },
          token,
        );
      const initial = await current();
      if (initial.state !== "reconcile-ready") return denied;
      const binding = () =>
        store.readActiveArrBinding(
          cap.actor,
          source,
          pin.baseUrl,
          pin.address,
          digest,
          openEnvelope,
          ...(customRead ? ([customRead] as const) : []),
        );
      // The ledger stamp binds receipt authority; the source stamp binds
      // the independent, live read proof. Never use either to dispatch.
      const initialBinding = await binding();
      if (
        !initialBinding ||
        (!customRead && initialBinding.revision !== initial.revision)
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
          live.state === "reconcile-ready" &&
          live.tvdbId === initial.tvdbId &&
          live.activationId === initial.activationId &&
          live.revision === initial.revision &&
          b?.id === source &&
          b.kind === "sonarr" &&
          b.baseUrl === pin.baseUrl &&
          b.revision === initialBinding.revision &&
          !cap.permission.signal.aborted &&
          (await cap.permission.stillSignedIn())
        );
      };
      if (!(await readAllowed())) return denied;
      const read = createVerifiedSonarrSeriesRegistrationObservation({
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
            AbortSignal.timeout(10000),
          ]),
          canContinue: readAllowed,
        },
        initial.tvdbId,
      );
      if (!observed || !(await readAllowed())) return denied;
      const result = await store.runArrSeriesAdditionLedger(
        cap.actor,
        "reconcile",
        {
          source,
          operationId: q.data.operationId,
          revision: initial.revision,
          ...observed,
        },
        token,
      );
      return result.state === "recorded" &&
        result.receipt.state === "registration-observed" &&
        result.receipt.source === source &&
        result.receipt.operationId === q.data.operationId &&
        result.receipt.tvdbId === initial.tvdbId &&
        result.receipt.nativeSeriesId === observed.nativeSeriesId &&
        (await cap.permission.stillSignedIn())
        ? { state: "series-addition-receipt" as const, receipt: result.receipt }
        : denied;
    } catch {
      return denied;
    } finally {
      token.fill(0);
      digest.fill(0);
    }
  }
  return {
    prepare,
    execute,
    prepareBatchChild,
    executeBatchChild,
    discardBatchChildren,
    observeBatchExisting,
    readReceipt,
    reconcileReceipt,
    clearSource(sourceId: string) {
      for (const map of [prepared, batchPrepared])
        for (const [id, p] of map)
          if (p.intent.source === sourceId) map.delete(id);
    },
  };
}
