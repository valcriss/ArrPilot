import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateMediaEvidenceReader,
  createVerifiedPrivateQueueReader,
  createVerifiedPrivateHistoryReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { createActiveArrHealthCollector } from "./active-arr-health-collector.js";
import type { WebhookHint, WebhookObservation } from "./arr-webhook-hints.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "listHealthCollectorSources"
  | "readHealthCollectorBinding"
  | "recordHealthObservation"
  | "readServiceUpdateDue"
  | "readActiveArrBinding"
  | "readActiveArrKey"
>;

/** Never interpret a webhook as a fact about a download. It only prompts
 * current source-scoped GETs under the existing pinned, read-only contract. */
export function createActiveArrWebhookReconciler(options: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  healthCollector?: ReturnType<typeof createActiveArrHealthCollector>;
}) {
  const { store, approval, openEnvelope, connect } = options;
  const health =
    options.healthCollector ?? createActiveArrHealthCollector(options);
  return async (
    hint: WebhookHint,
    signal: AbortSignal,
  ): Promise<WebhookObservation | null> => {
    const pin = approval.find(hint.sourceId);
    if (
      !pin?.webhook ||
      pin.webhook.activationId !== hint.activationId ||
      signal.aborted
    )
      return null;
    const digest = Buffer.from(pin.keySha256, "hex");
    try {
      const first = await store.readHealthCollectorBinding(hint.sourceId);
      if (
        !first ||
        first.sourceId !== hint.sourceId ||
        first.activationId !== hint.activationId ||
        first.version !== hint.version ||
        first.kind !== hint.kind ||
        signal.aborted
      )
        return null;
      const bind = () =>
        store.readActiveArrBinding(
          first.actorId,
          hint.sourceId,
          pin.baseUrl,
          pin.address,
          digest,
          openEnvelope,
        );
      const initial = await bind();
      if (
        !initial ||
        initial.id !== hint.sourceId ||
        initial.kind !== first.kind
      )
        return null;
      const guard = async () => {
        if (signal.aborted) return false;
        const fresh = await store.readHealthCollectorBinding(hint.sourceId);
        if (
          !fresh ||
          fresh.actorId !== first.actorId ||
          fresh.sourceId !== hint.sourceId ||
          fresh.activationId !== hint.activationId ||
          fresh.version !== hint.version ||
          fresh.kind !== hint.kind
        )
          return false;
        return (await bind())?.revision === initial.revision && !signal.aborted;
      };
      if (!(await guard())) return null;
      const result = {
        sourceId: hint.sourceId,
        activationId: hint.activationId,
        category: hint.category,
        api: "unverified",
        queue: "not-checked",
        history: "not-checked",
        targetFile: "not-checked",
        causal: "not-established",
      } satisfies Omit<WebhookObservation, "observedAt">;
      const snapshot: WebhookObservation = {
        ...result,
        observedAt: new Date().toISOString(),
      };
      if (hint.category === "health") {
        const state = await health.observePinnedSource(
          hint.sourceId,
          hint.activationId,
          signal,
        );
        if (!(await guard())) return null;
        return {
          ...snapshot,
          observedAt: new Date().toISOString(),
          api:
            state === "operational" || state === "degraded"
              ? "reachable"
              : "unverified",
        };
      }
      if (hint.nativeId === undefined) return null;
      const target = {
        kind:
          hint.kind === "sonarr" ? ("Sonarr" as const) : ("Radarr" as const),
        instanceId: hint.sourceId,
        storedBaseUrl: initial.baseUrl,
        addresses: [pin.address],
      };
      const readerOptions = {
        admit: approval.admit,
        connect: connect ?? createLocalVerifiedArrChannel(),
        readKey: async (id: string, keySignal: AbortSignal) =>
          id === hint.sourceId && !keySignal.aborted && (await guard())
            ? store.readActiveArrKey(
                first.actorId,
                hint.sourceId,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
                initial.revision,
              )
            : null,
      };
      const permit = { signal, canContinue: guard };
      const status = await createVerifiedArrStatus(readerOptions)(
        target,
        permit,
      );
      if (!(await guard())) return null;
      if (status.state !== "reachable" || status.version !== hint.version)
        return snapshot;
      const media = await createVerifiedPrivateMediaEvidenceReader(
        readerOptions,
      )(target, permit, hint.nativeId);
      if (!(await guard())) return null;
      // A deleted media or changed identity cannot establish an import or absence.
      if (!media)
        return { ...snapshot, api: "reachable", targetFile: "unverified" };
      const queue = await createVerifiedPrivateQueueReader(readerOptions)(
        target,
        permit,
        1,
        hint.nativeId,
      );
      if (!(await guard())) return null;
      const history = await createVerifiedPrivateHistoryReader(readerOptions)(
        target,
        permit,
        1,
        hint.nativeId,
      );
      if (!(await guard())) return null;
      const after = await createVerifiedPrivateMediaEvidenceReader(
        readerOptions,
      )(target, permit, hint.nativeId);
      if (!(await guard())) return null;
      if (
        !after ||
        after.kind !== media.kind ||
        after.nativeId !== media.nativeId
      )
        return { ...snapshot, api: "reachable", targetFile: "unverified" };
      const coverage = (value: typeof queue | typeof history) =>
        value.state === "observed"
          ? value.totalRecords <= 25
            ? ("complete-first-page" as const)
            : ("partial-first-page" as const)
          : ("unverified" as const);
      return {
        ...snapshot,
        observedAt: new Date().toISOString(),
        api: "reachable",
        queue: coverage(queue),
        history: coverage(history),
        targetFile:
          after.fileState === media.fileState && after.fileState !== "unknown"
            ? after.fileState
            : "unverified",
      };
    } catch {
      return null;
    } finally {
      digest.fill(0);
    }
  };
}
