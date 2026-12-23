import { createHash } from "node:crypto";
import type {
  acquireStartupDatabase,
  ScheduledDraftTarget,
  SchedulerRunBinding,
} from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createVerifiedPrivateQualityAssessmentReader,
  createVerifiedPrivateWantedReader,
  createVerifiedPrivateQueueReader,
  createVerifiedArrStatus,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import {
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
import {
  attachPrivateWantedSelection,
  attachPrivateWantedTriage,
  wantedQueueCoverage,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "./private-arr-wanted.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readSchedulerRun"
  | "readActiveArrWriteBinding"
  | "readActiveArrWriteKey"
  | "runPersonalMediaPreference"
>;
export type ScheduledTargetObservation = Readonly<{
  state:
    | "eligible"
    | "achieved"
    | "skip"
    | "profile-changed"
    | "unavailable"
    | "invalid-evidence";
  targetKey: string;
  observedAtMs: number;
}>;
/** Source observations are independently read through verified TLS and the
 * current durable rule/run claim. No Web session or OAuth token is invented,
 * and no raw endpoint, profile digest or availability is trusted from clients. */
export function createScheduledSearchNativeObserver({
  approval,
  store,
  openEnvelope,
  connect,
}: {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
}) {
  return async (
    run: SchedulerRunBinding,
    claimId: string,
    target: ScheduledDraftTarget,
    outerSignal: AbortSignal,
  ): Promise<ScheduledTargetObservation> => {
    const result = (
      state: ScheduledTargetObservation["state"],
    ): ScheduledTargetObservation => ({
      state,
      targetKey: target.key,
      observedAtMs: Date.now(),
    });
    const d = run.draft,
      pin = approval.find(d.sourceId);
    if (!pin) return result("unavailable");
    const digest = Buffer.from(pin.keySha256, "hex"),
      signal = AbortSignal.any([outerSignal, AbortSignal.timeout(12000)]);
    try {
      const getBinding = () =>
        store.readActiveArrWriteBinding(
          d.creatorId,
          d.sourceId,
          pin.baseUrl,
          pin.address,
          digest,
          openEnvelope,
        );
      const initial = await getBinding();
      if (
        !initial ||
        initial.writeEpoch !== d.writeEpoch ||
        initial.id !== d.sourceId ||
        (target.target.kind === "film") !== (initial.kind === "radarr")
      )
        return result("invalid-evidence");
      const canContinue = async () => {
        if (signal.aborted) return false;
        const current = await store.readSchedulerRun(run.runId, claimId);
        if (
          !current ||
          current.ruleId !== run.ruleId ||
          current.draft.activationId !== d.activationId ||
          current.draft.writeEpoch !== d.writeEpoch ||
          current.draft.sourceId !== d.sourceId ||
          !current.draft.targets.some(
            (t) =>
              t.key === target.key &&
              t.profileRevision === target.profileRevision &&
              wantedTargetKey(t.target) === wantedTargetKey(target.target),
          )
        )
          return false;
        const b = await getBinding();
        return (
          b?.revision === initial.revision &&
          b.writeEpoch === initial.writeEpoch &&
          !signal.aborted
        );
      };
      if (!(await canContinue())) return result("invalid-evidence");
      const permit = { signal, canContinue };
      const read = {
        admit: approval.admit,
        connect: connect ?? createLocalVerifiedArrChannel(),
        readKey: async (id: string, readSignal: AbortSignal) =>
          id !== d.sourceId || readSignal.aborted || !(await canContinue())
            ? null
            : store.readActiveArrWriteKey(
                d.creatorId,
                id,
                pin.baseUrl,
                pin.address,
                digest,
                openEnvelope,
                initial.revision,
                initial.writeEpoch,
              ),
      };
      const input = {
        kind:
          initial.kind === "radarr" ? ("Radarr" as const) : ("Sonarr" as const),
        instanceId: d.sourceId,
        storedBaseUrl: initial.baseUrl,
        addresses: [pin.address],
      };
      const health = await createVerifiedArrStatus(read)(input, permit);
      if (health.state !== "reachable") return result("unavailable");
      const q = { source: d.sourceId, target: target.target };
      const p = privateQualityProfileOutput.safeParse(
        await createVerifiedPrivateQualityAssessmentReader(read)(
          input,
          permit,
          q,
        ),
      );
      if (
        !p.success ||
        p.data.state !== "observed" ||
        p.data.selected.state !== "observed" ||
        !p.data.assessment ||
        !matchesPrivateQualityProfile(p.data, q) ||
        !(await canContinue())
      )
        return result("unavailable");
      const profile = p.data.selected.profile,
        a = p.data.assessment,
        observed = Date.parse(p.data.observedAt);
      if (
        a.profileId !== profile.id ||
        a.source !== d.sourceId ||
        wantedTargetKey(a.target) !== wantedTargetKey(target.target) ||
        !Number.isFinite(observed) ||
        observed > Date.now() ||
        Date.now() - observed > 30000
      )
        return result("invalid-evidence");
      if (
        createHash("sha256").update(JSON.stringify(profile)).digest("hex") !==
        target.profileRevision
      )
        return result("profile-changed");
      if (d.mode === "missing") {
        if (a.file.state === "observed") return result("achieved");
        if (a.file.state !== "none") return result("invalid-evidence");
      } else {
        if (a.file.state !== "observed") return result("invalid-evidence");
        if (
          a.axes.configuredQualityCutoff === "met" &&
          (a.axes.configuredFormatTarget === "met" ||
            profile.cutoffFormatScore === null)
        )
          return result("achieved");
        if (
          !profile.upgradeAllowed ||
          (a.axes.configuredQualityCutoff !== "below" &&
            a.axes.configuredFormatTarget !== "below")
        )
          return result("invalid-evidence");
      }
      if (!a.monitored) return result("skip");
      // The exact item may move between native pages. Bounded search never
      // substitutes another row or treats absence outside its coverage as done.
      let wanted:
        | Extract<
            ReturnType<typeof privateWantedOutput.parse>,
            { state: "observed" }
          >
        | undefined;
      const mode = d.mode === "missing" ? "missing" : "cutoff";
      for (let page = 1; page <= 4; page++) {
        const query = {
          source: d.sourceId,
          mode,
          monitored: true,
          page,
        } as const;
        const raw = privateWantedOutput.safeParse(
          await createVerifiedPrivateWantedReader(read)(input, permit, query),
        );
        if (
          !raw.success ||
          raw.data.state !== "observed" ||
          !matchesPrivateWantedPage(raw.data, query) ||
          !(await canContinue())
        )
          return result("unavailable");
        const match = raw.data.rows.find(({ media: m }) =>
          target.target.kind === "film"
            ? m.kind === "movie" &&
              m.movieId === target.target.movieId &&
              m.tmdbId === target.target.tmdbId
            : m.kind === "episode" &&
              m.seriesId === target.target.seriesId &&
              m.episodeId === target.target.episodeId &&
              m.seasonNumber === target.target.seasonNumber &&
              m.episodeNumber === target.target.episodeNumber,
        );
        if (match) {
          wanted = raw.data;
          break;
        }
        if (raw.data.nextPage === null) break;
      }
      if (!wanted) return result("skip");
      let queueRaw: unknown;
      const queue = await createVerifiedPrivateQueueReader(read)(
        input,
        permit,
        1,
        undefined,
        undefined,
        (raw) => {
          queueRaw = raw;
        },
      );
      const triage = attachPrivateWantedTriage(wanted, queueRaw, queue);
      if (wantedQueueCoverage(triage, queueRaw) !== "complete-identities")
        return result("skip");
      const selected = attachPrivateWantedSelection(triage, [target.target]);
      const row =
        selected.state === "observed"
          ? selected.selectionPreview?.items[0]
          : null;
      if (
        row?.state !== "reviewed" ||
        wantedTargetKey(row.target) !== wantedTargetKey(target.target) ||
        row.eligibility !==
          (d.mode === "missing" ? "eligible-metadata" : "quality-upgrade") ||
        row.queueRelation !== "not-observed-first-page" ||
        row.declaredFile !== (d.mode === "missing" ? "absent" : "present")
      )
        return result("skip");
      const native = wanted.rows.find(({ media: m }) =>
        target.target.kind === "film"
          ? m.kind === "movie" &&
            m.movieId === target.target.movieId &&
            m.tmdbId === target.target.tmdbId
          : m.kind === "episode" &&
            m.episodeId === target.target.episodeId &&
            m.seriesId === target.target.seriesId,
      );
      if (!native || native.media.qualityProfileId !== profile.id)
        return result("invalid-evidence");
      if (native.lastSearchAt !== null) {
        const at = Date.parse(native.lastSearchAt),
          now = Date.now();
        if (!Number.isFinite(at) || at > now) return result("invalid-evidence");
        if (now - at < d.cooldownMs) return result("skip");
      }
      const pref = await store.runPersonalMediaPreference(d.creatorId, "page", {
        source: d.sourceId,
        revision: initial.revision,
        targets: [target.target],
      });
      if (
        pref.state !== "page" ||
        pref.entries.length !== 1 ||
        wantedTargetKey(pref.entries[0]!.target) !==
          wantedTargetKey(target.target) ||
        !(await canContinue())
      )
        return result("invalid-evidence");
      return result(
        pref.entries[0]!.effectiveExclusion === "none" ? "eligible" : "skip",
      );
    } catch {
      return result("unavailable");
    } finally {
      digest.fill(0);
    }
  };
}
