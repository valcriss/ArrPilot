import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedRadarrMovieAdditionEvidenceReader,
  createVerifiedRadarrMovieRegistrationObservation,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createVerifiedRadarrMovieAdditionTransport } from "./verified-radarr-movie-addition.js";
import {
  movieAdditionIntent,
  bindMovieAdditionEvidence,
  type MovieAdditionIntent,
} from "./radarr-addition-contract.js";
import {
  movieAdditionSelection,
  privateRadarrMoviePreparationInput,
} from "./private-radarr-movie-preparation.js";
import { createMovieAdditionCoordinator } from "./movie-addition-coordinator.js";
const source = privateRadarrMoviePreparationInput.shape.source,
  id = z.int().positive().max(2147483647);
export const movieAdditionPrepareQuery = z.strictObject({
  source,
  tmdbId: id,
  selection: movieAdditionSelection,
});
export const movieAdditionConfirmQuery = z.strictObject({
  source,
  proof: z.uuidv4(),
});
export const movieAdditionReceiptQuery = z.strictObject({
  source,
  operationId: z.uuidv4(),
});
export const prepareMovieAdditionWebInput = z
  .strictObject({
    action: z.literal("movie-addition-prepare"),
    draftId: source,
    query: movieAdditionPrepareQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const executeMovieAdditionWebInput = z
  .strictObject({
    action: z.literal("movie-addition-confirm"),
    draftId: source,
    query: movieAdditionConfirmQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const readMovieAdditionReceiptWebInput = z
  .strictObject({
    action: z.literal("movie-addition-receipt"),
    draftId: source,
    query: movieAdditionReceiptQuery,
  })
  .refine((v) => v.draftId === v.query.source);
export const reconcileMovieAdditionReceiptWebInput = z
  .strictObject({
    action: z.literal("movie-addition-reconcile"),
    draftId: source,
    query: movieAdditionReceiptQuery,
  })
  .refine((v) => v.draftId === v.query.source);
const displayRef = z.strictObject({ id, label: z.string().min(1).max(120) });
export const movieAdditionReviewOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({
    state: z.literal("movie-addition-review"),
    source,
    tmdbId: id,
    proof: z.uuidv4(),
    expiresInMs: z.literal(120000),
    movie: z.strictObject({
      title: z.string().min(1).max(200),
      year: z.int().min(1800).max(9999).nullable(),
    }),
    settings: z.strictObject({
      profile: displayRef,
      folder: displayRef,
      tags: z.array(displayRef).max(30),
      minimumAvailability: movieAdditionSelection.shape.minimumAvailability,
      mode: movieAdditionSelection.shape.mode,
      monitored: z.boolean(),
      searchRequested: z.boolean(),
    }),
    authorization: z.literal("confirmation-required"),
  }),
]);
const receipt = z
  .strictObject({
    operationId: z.uuidv4(),
    source: source.nullable(),
    tmdbId: id,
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
    nativeMovieId: id.nullable(),
    createdAtMs: z.int().positive(),
    updatedAtMs: z.int().positive(),
    searchRequested: z.boolean(),
    download: z.literal("not-verified"),
  })
  .refine(
    (r) =>
      r.updatedAtMs >= r.createdAtMs &&
      (r.state === "accepted" || r.state === "registration-observed") ===
        (r.nativeMovieId !== null) &&
      (!r.searchRequested || r.state === "accepted"),
  );
export const movieAdditionExecutionOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({ state: z.literal("needs-reconciliation") }),
  z.strictObject({
    state: z.literal("journal-result"),
    result: z.union([
      z.strictObject({ state: z.enum(["recorded", "replayed"]), receipt }),
      z.strictObject({
        state: z.enum(["conflict", "invalid", "denied", "unavailable"]),
      }),
    ]),
  }),
]);
export const movieAdditionReceiptOutput = z.discriminatedUnion("state", [
  z.strictObject({ state: z.literal("not-submitted") }),
  z.strictObject({ state: z.literal("movie-addition-receipt"), receipt }),
]);
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readActiveArrBinding"
  | "readActiveArrKey"
  | "readActiveMovieAdditionBinding"
  | "readActiveMovieAdditionKey"
  | "runArrMovieAdditionLedger"
>;
type Permission = Readonly<{
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;
type Connect = NonNullable<
  Parameters<typeof createVerifiedRadarrMovieAdditionTransport>[0]["connect"]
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
/** Web and MCP share this exact per-movie execution preparation. It must be
 * reached only through a current MFA-bound source-specific addition grant and
 * explicit channel consent. Consultative metadata previews have no proof. */
export function createActiveMovieAdditionExecution(
  {
    store,
    approval,
    openEnvelope,
    connect = createLocalVerifiedArrChannel(),
    movieConnect,
  }: {
    store: Store;
    approval: ReturnType<typeof parsePrivateArrApproval>;
    openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
    connect?: VerifiedArrConnect;
    movieConnect?: Connect;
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
      intent: MovieAdditionIntent;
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
        Awaited<ReturnType<Store["readActiveMovieAdditionBinding"]>>
      >;
      canContinue: () => Promise<boolean>;
      readEvidence: (
        intent: MovieAdditionIntent,
      ) => ReturnType<
        ReturnType<typeof createVerifiedRadarrMovieAdditionEvidenceReader>
      >;
      send: (
        intent: MovieAdditionIntent,
        evidence: unknown,
      ) => ReturnType<
        ReturnType<
          ReturnType<typeof createVerifiedRadarrMovieAdditionTransport>
        >
      >;
      token: Uint8Array;
    }) => Promise<T>,
  ): Promise<T | typeof denied> {
    if (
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
        store.readActiveMovieAdditionBinding(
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
          : store.readActiveMovieAdditionKey(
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
      const read = createVerifiedRadarrMovieAdditionEvidenceReader({
        admit: approval.admit,
        connect,
        readKey,
      });
      const readEvidence = (intent: MovieAdditionIntent) =>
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
      const send = createVerifiedRadarrMovieAdditionTransport({
        admit: approval.admit,
        readKey,
        ...(movieConnect ? { connect: movieConnect } : {}),
      })(native, { signal: cap.permission.signal, canContinue });
      return await work({ binding, canContinue, readEvidence, send, token });
    } catch {
      return denied;
    } finally {
      digest.fill(0);
      token.fill(0);
    }
  }
  async function prepare(cap: Capability, raw: unknown) {
    const request = movieAdditionPrepareQuery.safeParse(raw);
    if (!request.success) return denied;
    sweep();
    const { source, tmdbId, selection } = request.data;
    return withLive(
      cap,
      source,
      async ({ binding, canContinue, readEvidence }) => {
        const operationId = randomUUID();
        const draft: MovieAdditionIntent = {
          operationId,
          source,
          activationId: binding.activationId,
          writeEpoch: binding.writeEpoch,
          tmdbId,
          ...selection,
          evidenceDigest: "0".repeat(64),
          channel: cap.channel,
        };
        const evidence = await readEvidence(draft),
          bound = evidence && bindMovieAdditionEvidence(draft, evidence);
        if (!bound || !(await canContinue())) return denied;
        const intent = movieAdditionIntent.parse({
          ...draft,
          evidenceDigest: bound.hash,
        });
        // This opaque proof authorizes no write until the separate confirmation.
        if (prepared.size >= maxProofs)
          prepared.delete(prepared.keys().next().value!);
        prepared.set(operationId, {
          actor: cap.actor,
          scope: cap.scope,
          channel: cap.channel,
          sessionStamp: stamp(cap.sessionDigest),
          revision: binding.revision,
          intent,
          expires: clock() + ttl,
        });
        const e = bound.evidence;
        return {
          state: "movie-addition-review" as const,
          source,
          tmdbId,
          proof: operationId,
          expiresInMs: ttl,
          movie: { title: e.title, year: e.year },
          settings: {
            profile: { id: e.profile.id, label: e.profile.label },
            folder: {
              id: e.folder.id,
              label:
                e.folder.path.split(/[\\/]/u).filter(Boolean).at(-1) ??
                "Folder",
            },
            tags: e.tags,
            minimumAvailability: intent.minimumAvailability,
            mode: intent.mode,
            monitored: intent.mode !== "unmonitored",
            searchRequested: intent.mode === "automatic-search",
          },
          authorization: "confirmation-required" as const,
        };
      },
    );
  }
  async function execute(cap: Capability, raw: unknown) {
    const q = movieAdditionConfirmQuery.safeParse(raw);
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
        const coordinator = createMovieAdditionCoordinator(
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
    );
  }
  async function readReceipt(cap: Capability, raw: unknown) {
    const q = movieAdditionReceiptQuery.safeParse(raw);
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
    const digest = new Uint8Array(cap.sessionDigest);
    try {
      const result = await store.runArrMovieAdditionLedger(
        cap.actor,
        "read",
        { operationId: q.data.operationId },
        digest,
      );
      return result.state === "observed" &&
        result.receipt.source === q.data.source &&
        (await cap.permission.stillSignedIn())
        ? { state: "movie-addition-receipt" as const, receipt: result.receipt }
        : denied;
    } catch {
      return denied;
    } finally {
      digest.fill(0);
    }
  }
  /** Explicit positive-only reconciliation under the original active source.
   * This path cannot obtain a write key or dispatch a native command. A
   * revoked addition grant does not itself revoke an administrator's read. */
  async function reconcileReceipt(cap: Capability, raw: unknown) {
    const q = movieAdditionReceiptQuery.safeParse(raw);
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
        store.runArrMovieAdditionLedger(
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
          live.state === "reconcile-ready" &&
          live.tmdbId === initial.tmdbId &&
          live.activationId === initial.activationId &&
          live.revision === initial.revision &&
          b?.id === source &&
          b.kind === "radarr" &&
          b.baseUrl === pin.baseUrl &&
          b.revision === initial.revision &&
          !cap.permission.signal.aborted &&
          (await cap.permission.stillSignedIn())
        );
      };
      if (!(await readAllowed())) return denied;
      const read = createVerifiedRadarrMovieRegistrationObservation({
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
                initial.revision,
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
            AbortSignal.timeout(10000),
          ]),
          canContinue: readAllowed,
        },
        initial.tmdbId,
      );
      if (!observed || !(await readAllowed())) return denied;
      const result = await store.runArrMovieAdditionLedger(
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
        result.receipt.tmdbId === initial.tmdbId &&
        result.receipt.nativeMovieId === observed.nativeMovieId &&
        (await cap.permission.stillSignedIn())
        ? { state: "movie-addition-receipt" as const, receipt: result.receipt }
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
    readReceipt,
    reconcileReceipt,
    clearSource(sourceId: string) {
      for (const [id, p] of prepared)
        if (p.intent.source === sourceId) prepared.delete(id);
    },
  };
}
