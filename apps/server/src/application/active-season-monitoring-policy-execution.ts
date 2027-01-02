import {
  nativePolicyCredential,
  nativePolicyCredentialStamp,
  copyNativePolicyCredential,
  releaseNativePolicyCredential,
  type NativePolicyCredential,
  type ProductionNativePolicyCapability,
} from "./native-policy-credential.js";
import { customNativeWebProof } from "./custom-web-action-policy.js";
import type { CustomSourceReadAuthorization } from "@arrpilot/database";
import { randomUUID } from "node:crypto";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedSonarrEpisodeMonitoringEvidenceReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createVerifiedSonarrSeasonMonitoringPolicyTransport } from "./verified-sonarr-season-monitoring-policy.js";
import {
  sonarrSeasonMonitoringPolicyIntent,
  bindSonarrSeasonMonitoringPolicy,
  matchesSonarrSeasonMonitoringPolicyObservation,
  summarizeSonarrSeasonMonitoringPolicy,
  type SonarrSeasonMonitoringPolicyIntent,
} from "./sonarr-season-monitoring-policy-contract.js";
import type { EpisodeMonitoringEvidence } from "./sonarr-episode-monitoring-contract.js";
import { createSeasonMonitoringPolicyCoordinator } from "./season-monitoring-policy-coordinator.js";
import {
  seasonMonitoringPolicyInspectQuery,
  seasonMonitoringPolicyPrepareQuery,
  seasonMonitoringPolicyConfirmQuery,
  seasonMonitoringPolicyReceiptQuery,
  seasonMonitoringPolicyHistoryQuery,
  seasonMonitoringPolicyUndoQuery,
} from "./sonarr-policy-queries.js";
export {
  seasonMonitoringPolicyInspectQuery,
  seasonMonitoringPolicyPrepareQuery,
  seasonMonitoringPolicyConfirmQuery,
  seasonMonitoringPolicyReceiptQuery,
  seasonMonitoringPolicyHistoryQuery,
  seasonMonitoringPolicyUndoQuery,
} from "./sonarr-policy-queries.js";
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
  | "readActiveSeasonMonitoringPolicyBinding"
  | "readActiveSeasonMonitoringPolicyKey"
  | "runArrSeasonMonitoringPolicyLedger"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      | "readProductionSeasonMonitoringPolicyBinding"
      | "readProductionSeasonMonitoringPolicyKey"
    >
  >;
type Permission = Readonly<{
  customRead?: CustomSourceReadAuthorization | undefined;
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;
type Connect = NonNullable<
  Parameters<
    typeof createVerifiedSonarrSeasonMonitoringPolicyTransport
  >[0]["connect"]
>;
export type SeasonMonitoringPolicyCapability = Readonly<{
  actor: string;
  scope: string;
  channel: "web" | "mcp";
  sessionDigest: Uint8Array;
  permission: Permission;
  productionAuthority?: never;
}>;
type Capability =
  SeasonMonitoringPolicyCapability | ProductionNativePolicyCapability;
const ttl = 120000,
  maxProofs = 128;
const denied = { state: "not-submitted" } as const;
/** Web and MCP share this exact season policy review. It must be
 * reached only through a current MFA-bound source-specific season policy grant and
 * explicit channel consent. Consultative metadata previews confer no monitoring proof. */
export function createActiveSeasonMonitoringPolicyExecution(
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
      intent: SonarrSeasonMonitoringPolicyIntent;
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
        Awaited<ReturnType<Store["readActiveSeasonMonitoringPolicyBinding"]>>
      >;
      canContinue: () => Promise<boolean>;
      readEvidence: (
        intent: unknown,
      ) => ReturnType<
        ReturnType<typeof createVerifiedSonarrEpisodeMonitoringEvidenceReader>
      >;
      send: (
        intent: SonarrSeasonMonitoringPolicyIntent,
        evidence: unknown,
      ) => ReturnType<
        ReturnType<
          ReturnType<typeof createVerifiedSonarrSeasonMonitoringPolicyTransport>
        >
      >;
      token: NativePolicyCredential;
    }) => Promise<T>,
  ): Promise<T | typeof denied> {
    const credential = nativePolicyCredential(cap);
    if (
      !nativeQualified() ||
      !cap.actor ||
      !cap.scope ||
      !credential ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const customWrite =
      credential instanceof Uint8Array
        ? customNativeWebProof(
            cap.permission.customRead,
            cap.channel,
            credential,
            "season:policy",
          )
        : undefined;
    if (customWrite === null) return denied;
    const pin = approval.find(sourceId);
    if (
      !pin ||
      (!(credential instanceof Uint8Array) &&
        (!pin.baseUrl.startsWith("https://") || pin.allowPlainHttp === true))
    )
      return denied;
    const digest = Buffer.from(pin.keySha256, "hex"),
      token = copyNativePolicyCredential(credential);
    try {
      const current = () =>
        token instanceof Uint8Array
          ? store.readActiveSeasonMonitoringPolicyBinding(
              cap.actor,
              sourceId,
              pin.baseUrl,
              pin.address,
              digest,
              token,
              openEnvelope,
              ...(customWrite ? ([customWrite] as const) : []),
            )
          : (store.readProductionSeasonMonitoringPolicyBinding?.(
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
            ? store.readActiveSeasonMonitoringPolicyKey(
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
            : (store.readProductionSeasonMonitoringPolicyKey?.(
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
      const readEvidence = (raw: unknown) => {
        const i = sonarrSeasonMonitoringPolicyIntent.safeParse(raw);
        const exact = i.success
          ? {
              source: i.data.source,
              activationId: i.data.activationId,
              writeEpoch: i.data.writeEpoch,
              revision: i.data.revision,
              seriesId: i.data.seriesId,
              tvdbId: i.data.tvdbId,
            }
          : raw;
        return read(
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
      };
      const send = createVerifiedSonarrSeasonMonitoringPolicyTransport({
        admit: approval.admit,
        readKey,
        ...(monitorConnect ? { connect: monitorConnect } : {}),
      })(native, { signal: cap.permission.signal, canContinue });
      return await work({ binding, canContinue, readEvidence, send, token });
    } catch {
      return denied;
    } finally {
      digest.fill(0);
      releaseNativePolicyCredential(token);
    }
  }

  async function inspect(cap: Capability, raw: unknown) {
    const q = seasonMonitoringPolicyInspectQuery.safeParse(raw);
    if (!q.success) return denied;
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence }) => {
        const evidence = await readEvidence({
          source: q.data.source,
          seriesId: q.data.seriesId,
          tvdbId: q.data.tvdbId,
          activationId: binding.activationId,
          writeEpoch: binding.writeEpoch,
          revision: binding.revision,
        });
        if (!evidence || !(await canContinue())) return denied;
        const flags = summarizeSonarrSeasonMonitoringPolicy(
          evidence,
          q.data.seasonNumber,
        );
        if (!flags) return denied;
        return {
          state: "season-policy-inspection" as const,
          ...q.data,
          flags,
          searchRequested: false as const,
        };
      },
    );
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
    change: SonarrSeasonMonitoringPolicyIntent["change"],
    canContinue: () => Promise<boolean>,
    undo?: UndoBinding,
  ) {
    const proofStamp = nativePolicyCredentialStamp(nativePolicyCredential(cap));
    if (!proofStamp) return denied;
    const { source, seriesId, tvdbId } = exact;
    const draft = {
      ...exact,
      operationId: randomUUID(),
      channel: cap.channel,
      change,
      evidenceDigest: "0".repeat(64),
    };
    const bound = bindSonarrSeasonMonitoringPolicy(draft, evidence);
    if (!bound || !(await canContinue())) return denied;
    if (!bound.changed)
      return {
        state: "already-configured" as const,
        source,
        seriesId,
        tvdbId,
        change,
        flags: bound.before,
      };
    const intent = sonarrSeasonMonitoringPolicyIntent.parse({
      ...draft,
      evidenceDigest: bound.evidenceDigest,
    });
    if (prepared.size >= maxProofs)
      prepared.delete(prepared.keys().next().value!);
    prepared.set(intent.operationId, {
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
      state: "season-policy-review" as const,
      source,
      seriesId,
      tvdbId,
      change,
      proof: intent.operationId,
      expiresInMs: ttl,
      before: bound.before,
      after: bound.after,
      searchRequested: false as const,
      fileMoveRequested: false as const,
      episodeFlagsChanged: false as const,
      seriesFlagChanged: false as const,
      futureSeasonPolicyChanged: false as const,
      authorization: "confirmation-required" as const,
    };
  }
  async function prepare(cap: Capability, raw: unknown) {
    const q = seasonMonitoringPolicyPrepareQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence }) => {
        const { source, seriesId, tvdbId, change } = q.data;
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
        return rememberReview(cap, exact, evidence, change, canContinue);
      },
    );
  }
  async function prepareUndo(cap: Capability, raw: unknown) {
    const q = seasonMonitoringPolicyUndoQuery.safeParse(raw);
    if (!q.success) return denied;
    sweep();
    return withLive(
      cap,
      q.data.source,
      async ({ binding, canContinue, readEvidence, token }) => {
        const original = await store.runArrSeasonMonitoringPolicyLedger(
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
        const { seriesId, tvdbId, seasonNumber, beforeEnabled } =
          original.receipt;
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
          !matchesSonarrSeasonMonitoringPolicyObservation(
            original.expectedObservationDigest,
            evidence,
          ) ||
          !(await canContinue())
        )
          return denied;
        const change: SonarrSeasonMonitoringPolicyIntent["change"] = {
          seasonNumber,
          monitored: beforeEnabled,
          includeSpecials: seasonNumber === 0,
        };
        const undo = {
          originalOperationId: q.data.operationId,
          currentObservationDigest: original.expectedObservationDigest,
        };
        const review = await rememberReview(
          cap,
          exact,
          evidence,
          change,
          canContinue,
          undo,
        );
        return review.state === "season-policy-review"
          ? {
              ...review,
              state: "season-policy-undo-review" as const,
              undoOf: q.data.operationId,
              downloadCancellation: false as const,
            }
          : denied;
      },
    );
  }
  async function history(cap: SeasonMonitoringPolicyCapability, raw: unknown) {
    const q = seasonMonitoringPolicyHistoryQuery.safeParse(raw);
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
      const result = await store.runArrSeasonMonitoringPolicyLedger(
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
            state: "season-policy-history" as const,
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
  async function execute(cap: Capability, raw: unknown, undoConfirmed = false) {
    const q = seasonMonitoringPolicyConfirmQuery.safeParse(raw);
    if (!q.success) return denied;
    const proofStamp = nativePolicyCredentialStamp(nativePolicyCredential(cap));
    if (!proofStamp) return denied;
    sweep();
    const proof = prepared.get(q.data.proof);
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
        const coordinator = createSeasonMonitoringPolicyCoordinator(
          {
            runArrSeasonMonitoringPolicyLedger: async (...args) => {
              const result = await store.runArrSeasonMonitoringPolicyLedger(
                ...args,
              );
              if (
                result.state === "access" ||
                result.state === "granted" ||
                result.state === "history" ||
                result.state === "undo-ready" ||
                result.state === "observation-ready"
              )
                return { state: "invalid" };
              return result;
            },
          },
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
    const q = seasonMonitoringPolicyReceiptQuery.safeParse(raw);
    const credential = nativePolicyCredential(cap);
    if (
      !q.success ||
      !cap.actor ||
      !cap.scope ||
      !credential ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const pin = approval.find(q.data.source);
    if (
      !(credential instanceof Uint8Array) &&
      (!nativeQualified() ||
        !pin ||
        !pin.baseUrl.startsWith("https://") ||
        pin.allowPlainHttp === true)
    )
      return denied;
    const token = copyNativePolicyCredential(credential);
    try {
      const result = await store.runArrSeasonMonitoringPolicyLedger(
        cap.actor,
        "read",
        { operationId: q.data.operationId },
        token,
      );
      return result.state === "observed" &&
        result.receipt.source === q.data.source &&
        (await cap.permission.stillSignedIn())
        ? {
            state: "season-policy-receipt" as const,
            receipt: result.receipt,
          }
        : denied;
    } catch {
      return denied;
    } finally {
      releaseNativePolicyCredential(token);
    }
  }
  async function reconcileReceipt(cap: Capability, raw: unknown) {
    const q = seasonMonitoringPolicyReceiptQuery.safeParse(raw);
    const credential = nativePolicyCredential(cap);
    if (
      !q.success ||
      !cap.actor ||
      !cap.scope ||
      !credential ||
      cap.permission.signal.aborted ||
      !(await cap.permission.stillSignedIn())
    )
      return denied;
    const source = q.data.source,
      pin = approval.find(source);
    if (
      !pin ||
      (!(credential instanceof Uint8Array) &&
        (!nativeQualified() ||
          !pin.baseUrl.startsWith("https://") ||
          pin.allowPlainHttp === true))
    )
      return denied;
    const token = copyNativePolicyCredential(credential),
      digest = Buffer.from(pin.keySha256, "hex");
    try {
      const current = () =>
        store.runArrSeasonMonitoringPolicyLedger(
          cap.actor,
          "reconcile-check",
          { source, operationId: q.data.operationId },
          token,
        );
      const initial = await current();
      if (initial.state !== "observation-ready") return denied;
      const intent = sonarrSeasonMonitoringPolicyIntent.safeParse(
        initial.intent,
      );
      if (
        !intent.success ||
        intent.data.source !== source ||
        intent.data.operationId !== q.data.operationId
      )
        return denied;
      const i = intent.data,
        binding = () =>
          token instanceof Uint8Array
            ? store.readActiveArrBinding(
                cap.actor,
                source,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
              )
            : (store.readProductionSeasonMonitoringPolicyBinding?.(
                cap.actor,
                source,
                pin.baseUrl,
                pin.address,
                digest,
                token,
                openEnvelope,
              ) ?? Promise.resolve(null));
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
          b.revision === i.revision &&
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
            ? token instanceof Uint8Array
              ? store.readActiveArrKey(
                  cap.actor,
                  source,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  openEnvelope,
                  i.revision,
                )
              : (store.readProductionSeasonMonitoringPolicyKey?.(
                  cap.actor,
                  source,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  token,
                  openEnvelope,
                  i.revision,
                  i.activationId,
                  i.writeEpoch,
                ) ?? Promise.resolve(null))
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
        {
          source: i.source,
          activationId: i.activationId,
          writeEpoch: i.writeEpoch,
          revision: i.revision,
          seriesId: i.seriesId,
          tvdbId: i.tvdbId,
        },
      );
      if (
        !matchesSonarrSeasonMonitoringPolicyObservation(
          initial.expectedObservationDigest,
          observed,
        ) ||
        !(await readAllowed())
      )
        return denied;
      const result = await store.runArrSeasonMonitoringPolicyLedger(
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
        result.receipt.seasonNumber === i.change.seasonNumber &&
        result.receipt.enabled === i.change.monitored &&
        (await cap.permission.stillSignedIn())
        ? {
            state: "season-policy-receipt" as const,
            receipt: result.receipt,
          }
        : denied;
    } catch {
      return denied;
    } finally {
      releaseNativePolicyCredential(token);
      digest.fill(0);
    }
  }
  return {
    inspect,
    prepare,
    prepareUndo,
    history,
    execute: (cap: Capability, raw: unknown) => execute(cap, raw),
    executeUndo: (cap: Capability, raw: unknown) => execute(cap, raw, true),
    readReceipt,
    reconcileReceipt,
    clearSource(sourceId: string) {
      for (const [id, p] of prepared)
        if (p.intent.source === sourceId) prepared.delete(id);
    },
  };
}
