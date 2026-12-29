import {
  observeQualityGoalGroup,
  sameQualityGoalGroupTargets,
  readOwnedGoalList,
  matchesQualityGoalGroupReference,
} from "./private-quality-goal-group.js";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedArrStatus,
  createVerifiedPrivateQualityAssessmentReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import { projectPrivateQualityGoalProgress } from "./private-quality-goal-projection.js";

type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<
  Lease,
  | "runLibraryPersonalList"
  | "claimLibraryQualityGoalSchedule"
  | "preflightLibraryQualityGoalSchedule"
  | "finishLibraryQualityGoalSchedule"
  | "suspendLibraryQualityGoalSchedule"
  | "readLibraryQualityGoalScheduleKey"
>;
const unavailable = { state: "unavailable" } as const;
const disabled = { state: "disabled" } as const;

/** Internal consultative worker. No user session, no native write, no search.
 * Separate explicit local opt-in + claim-specific key lookup ensure that the
 * scheduler is never an ambient permission to access arbitrary sources. */
export function createQualityGoalScheduleWorker({
  store,
  approval,
  openEnvelope,
  connect = createLocalVerifiedArrChannel(),
  qualified = () => false,
}: {
  store: Store;
  approval: ReturnType<typeof parsePrivateArrApproval>;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  qualified?: () => boolean;
}) {
  let busy = false;
  return async (signal: AbortSignal = new AbortController().signal) => {
    if (signal.aborted || !qualified()) return disabled;
    if (busy) return { state: "busy" } as const;
    busy = true;
    try {
      const claimed = await store.claimLibraryQualityGoalSchedule();
      if (claimed.state !== "claimed") return claimed;
      const claim = claimed.claim,
        d = claimed.definition;
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(25_000)]);
      const canContinue = async () => {
        if (timeout.aborted || !qualified()) return false;
        const p = await store.preflightLibraryQualityGoalSchedule(claim);
        return (
          p.state === "authorized" &&
          p.actor === claimed.actor &&
          p.definition.id === d.id &&
          p.definition.version === d.version &&
          !timeout.aborted
        );
      };
      const sampleGroup = async () => {
        if (!d.group) return "matched" as const;
        const ref = d.group.reference,
          pin = approval.find(ref.source);
        if (!pin || !(await canContinue())) return "unavailable" as const;
        const digest = Buffer.from(pin.keySha256, "hex");
        try {
          const readKey = async (id: string, abort: AbortSignal) =>
            id === ref.source && !abort.aborted && (await canContinue())
              ? store.readLibraryQualityGoalScheduleKey(
                  claim,
                  id,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  openEnvelope,
                )
              : null;
          const preview = await observeQualityGoalGroup(
            { admit: approval.admit, connect, readKey },
            {
              kind: ref.kind.startsWith("sonarr-") ? "Sonarr" : "Radarr",
              instanceId: ref.source,
              storedBaseUrl: pin.baseUrl,
              addresses: [pin.address],
            },
            { signal: timeout, canContinue },
            ref,
            ref.kind === "radarr-personal-list" ||
              ref.kind === "sonarr-personal-list"
              ? () =>
                  readOwnedGoalList(
                    async (page) =>
                      (await canContinue())
                        ? store.runLibraryPersonalList(claimed.actor, "read", {
                            source: ref.source,
                            revision: d.targets[0]!.sourceRevision,
                            listId: ref.listId,
                            page,
                          })
                        : null,
                    ref.listId,
                    ref.kind === "sonarr-personal-list" ? "series" : "film",
                  )
              : undefined,
            true,
            ref.kind === "radarr-personal-list"
              ? d.targets.map((t) =>
                  t.target.kind === "film" ? t.target.tmdbId : 0,
                )
              : undefined,
          );
          if (preview.state === "unavailable" || !(await canContinue()))
            return "unavailable" as const;
          return preview.state === "observed" &&
            matchesQualityGoalGroupReference(ref, preview.reference) &&
            sameQualityGoalGroupTargets(preview.targets, d.targets)
            ? ("matched" as const)
            : ("changed" as const);
        } finally {
          digest.fill(0);
        }
      };
      const markGroupChange = () =>
        store.finishLibraryQualityGoalSchedule(claim, {
          progress: null,
          groupCheck: {
            state: "changed",
            definitionVersion: d.version,
            checkedAtMs: Date.now(),
          },
        });
      const before = await sampleGroup();
      if (before === "changed") return await markGroupChange();
      if (before === "unavailable")
        return await store.finishLibraryQualityGoalSchedule(claim, {
          progress: null,
        });
      const evidence: unknown[] = [];
      for (const entry of d.targets) {
        if (!(await canContinue())) return unavailable;
        const pin = approval.find(entry.source);
        if (!pin) return store.suspendLibraryQualityGoalSchedule(claim);
        const digest = Buffer.from(pin.keySha256, "hex");
        try {
          const readKey = async (id: string, abort: AbortSignal) =>
            id === entry.source && !abort.aborted && (await canContinue())
              ? store.readLibraryQualityGoalScheduleKey(
                  claim,
                  id,
                  pin.baseUrl,
                  pin.address,
                  digest,
                  openEnvelope,
                )
              : null;
          const read = { admit: approval.admit, connect, readKey };
          const permit = { signal: timeout, canContinue };
          const input = {
            kind:
              entry.target.kind === "film"
                ? ("Radarr" as const)
                : ("Sonarr" as const),
            instanceId: entry.source,
            storedBaseUrl: pin.baseUrl,
            addresses: [pin.address],
          };
          const status = await createVerifiedArrStatus(read)(input, permit);
          if (!(await canContinue())) return unavailable;
          if (status.state !== "reachable") {
            evidence.push({ state: "unavailable" });
            continue;
          }
          const sample = await createVerifiedPrivateQualityAssessmentReader(
            read,
          )(input, permit, { source: entry.source, target: entry.target });
          if (!(await canContinue())) return unavailable;
          evidence.push(sample);
        } finally {
          digest.fill(0);
        }
      }
      if (!(await canContinue())) return unavailable;
      const after = await sampleGroup();
      if (after === "changed") return await markGroupChange();
      if (after === "unavailable")
        return await store.finishLibraryQualityGoalSchedule(claim, {
          progress: null,
        });
      const now = Date.now();
      const result = projectPrivateQualityGoalProgress(
        {
          selection: { criterion: d.criterion, dueOn: d.dueOn },
          createdAt: new Date(d.createdAtMs).toISOString(),
          targets: d.targets.map(({ source, target, profileRevision }) => ({
            source,
            target,
            profileRevision,
          })),
        },
        evidence,
        now,
      );
      if (!result)
        return store.finishLibraryQualityGoalSchedule(claim, {
          progress: null,
        });
      return store.finishLibraryQualityGoalSchedule(claim, {
        ...(d.group
          ? {
              groupCheck: {
                state: "matched",
                definitionVersion: d.version,
                checkedAtMs: now,
              },
            }
          : {}),
        progress: {
          definitionVersion: d.version,
          evaluatedAtMs: now,
          total: result.total,
          met: result.met,
          notMet: result.notMet,
          unknown: result.unknown,
          profileChanged: result.profileChanged,
        },
      });
    } catch {
      return unavailable;
    } finally {
      busy = false;
    }
  };
}
