import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  acquireStartupDatabase,
  ScheduledSearchDraftBinding,
} from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import {
  privateQualityProfileInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";
const day = 86_400_000,
  ttl = 120000;
const sourceId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const selection = z
  .array(
    z.strictObject({
      target: isolatedReleaseTarget,
      priority: z.int().min(0).max(100),
    }),
  )
  .min(1)
  .max(25)
  .refine(
    (rows) =>
      new Set(
        rows.map(({ target: t }) =>
          t.kind === "film" ? "film:" + t.movieId : "episode:" + t.episodeId,
        ),
      ).size === rows.length,
  );
export const prepareScheduledDraftInput = z
  .strictObject({
    action: z.literal("scheduled-draft-prepare"),
    draftId: sourceId,
    mode: z.enum(["missing", "upgrade"]),
    selection,
    intervalDays: z.int().min(1).max(365),
    perRun: z.int().min(1).max(10),
    perDay: z.int().min(1).max(50),
    cooldownDays: z.int().min(1).max(365),
  })
  .refine((v) => v.perDay >= v.perRun);
export const saveScheduledDraftInput = z.strictObject({
  action: z.literal("scheduled-draft-save"),
  draftId: sourceId,
  proof: z.uuidv4(),
});
export const listScheduledDraftInput = z.strictObject({
  action: z.literal("scheduled-draft-list"),
  draftId: sourceId,
});
export const readScheduledDraftInput = z.strictObject({
  action: z.literal("scheduled-draft-read"),
  draftId: sourceId,
  ruleId: z.uuidv4(),
});
export const cancelScheduledDraftInput = z.strictObject({
  action: z.literal("scheduled-draft-cancel"),
  draftId: sourceId,
  ruleId: z.uuidv4(),
});
type Input =
  | z.infer<typeof prepareScheduledDraftInput>
  | z.infer<typeof saveScheduledDraftInput>
  | z.infer<typeof listScheduledDraftInput>
  | z.infer<typeof readScheduledDraftInput>
  | z.infer<typeof cancelScheduledDraftInput>;
type Request = z.infer<typeof prepareScheduledDraftInput>;
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readScheduledSearchDraftBinding"
  | "createScheduledSearchDraft"
  | "readScheduledSearchDraft"
  | "listScheduledSearchDrafts"
  | "cancelScheduledSearchDraft"
>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
type Observe = (
  actor: string,
  query: z.infer<typeof privateQualityProfileInput>,
  permission: Permission,
) => Promise<unknown>;
type CurrentPin = (actor: string, id: string) => Promise<string | null>;
type TargetReview = Readonly<{
  target: z.infer<typeof isolatedReleaseTarget>;
  priority: number;
  profileRevision: string;
  profileId: number;
}>;
type Plan = Readonly<{
  binding: ScheduledSearchDraftBinding;
  targets: readonly TargetReview[];
  request: Request;
  nextRunMs: number;
}>;
function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
/** Draft review only. Never accept a profile digest from the browser, never
 * infer a native action authorization or reuse this proof for scheduling. */
export function createScheduledSearchDraftReview(
  store: Store,
  observe: Observe,
  currentPin: CurrentPin,
  clock = () => performance.now(),
  wallClock = Date.now,
) {
  const prepared = new Map<
    string,
    {
      actor: string;
      scope: string;
      session: string;
      expires: number;
      plan: Plan;
    }
  >();
  async function inspect(
    actor: string,
    digest: Uint8Array,
    request: Request,
    permission: Permission,
    nextRunMs: number,
  ): Promise<Plan | null> {
    const signal = AbortSignal.any([
      permission.signal,
      AbortSignal.timeout(18000),
    ]);
    const valid = async () =>
      !signal.aborted && (await permission.stillSignedIn());
    const binding = await store.readScheduledSearchDraftBinding(
      actor,
      request.draftId,
      digest,
    );
    if (
      !binding ||
      !(await valid()) ||
      (await currentPin(actor, request.draftId)) !== binding.revision
    )
      return null;
    const stable = async () =>
      (await valid()) &&
      same(
        await store.readScheduledSearchDraftBinding(
          actor,
          request.draftId,
          digest,
        ),
        binding,
      ) &&
      (await currentPin(actor, request.draftId)) === binding.revision;
    const targets: TargetReview[] = [];
    for (const entry of request.selection) {
      if (
        (binding.kind === "radarr") !== (entry.target.kind === "film") ||
        !(await stable())
      )
        return null;
      const query = { source: request.draftId, target: entry.target };
      const value = privateQualityProfileOutput.safeParse(
        await observe(actor, query, { signal, stillSignedIn: stable }),
      );
      if (
        !value.success ||
        !matchesPrivateQualityProfile(value.data, query) ||
        value.data.state !== "observed" ||
        value.data.selected.state !== "observed" ||
        !value.data.assessment ||
        !(await stable())
      )
        return null;
      const assessment = value.data.assessment,
        profile = value.data.selected.profile;
      const observedAt = Date.parse(value.data.observedAt),
        now = wallClock();
      if (
        !Number.isFinite(observedAt) ||
        observedAt > now ||
        now - observedAt > 300000 ||
        assessment.source !== request.draftId ||
        wantedTargetKey(assessment.target) !== wantedTargetKey(entry.target) ||
        assessment.profileId !== profile.id ||
        !assessment.monitored
      )
        return null;
      if (request.mode === "missing" && assessment.file.state !== "none")
        return null;
      if (
        request.mode === "upgrade" &&
        (assessment.file.state !== "observed" ||
          !profile.upgradeAllowed ||
          (assessment.axes.configuredQualityCutoff !== "below" &&
            assessment.axes.configuredFormatTarget !== "below"))
      )
        return null;
      // Exact normalized native definition, including ranking and format scores.
      const profileRevision = createHash("sha256")
        .update(JSON.stringify(profile))
        .digest("hex");
      targets.push({ ...entry, profileId: profile.id, profileRevision });
    }
    return (await stable()) ? { binding, request, targets, nextRunMs } : null;
  }
  return async (
    actor: string,
    sessionToken: string,
    scope: string,
    input: Input,
    permission: Permission,
  ) => {
    const denied = { state: "denied" } as const,
      stale = { state: "scheduled-draft-stale" } as const;
    if (
      !scope ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return denied;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return denied;
    try {
      const session = Buffer.from(digest).toString("hex");
      for (const [key, value] of prepared)
        if (clock() >= value.expires) prepared.delete(key);
      if (input.action === "scheduled-draft-list") {
        const rules = await store.listScheduledSearchDrafts(
          actor,
          input.draftId,
          digest,
        );
        return rules &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn())
          ? ({ state: "scheduled-drafts", rules } as const)
          : denied;
      }
      if (input.action === "scheduled-draft-read") {
        const draft = await store.readScheduledSearchDraft(
          actor,
          input.ruleId,
          digest,
        );
        if (
          !draft ||
          draft.sourceId !== input.draftId ||
          permission.signal.aborted ||
          !(await permission.stillSignedIn())
        )
          return denied;
        // Never leak native binding epochs or creator to Web output.
        return {
          state: "scheduled-draft",
          draft: {
            id: draft.id,
            status: draft.status,
            mode: draft.mode,
            nextRunMs: draft.nextRunMs,
            intervalMs: draft.intervalMs,
            perRun: draft.perRun,
            perDay: draft.perDay,
            cooldownMs: draft.cooldownMs,
            targets: draft.targets.map(({ target, priority }) => ({
              target,
              priority,
            })),
            execution: draft.execution,
          },
        } as const;
      }
      if (input.action === "scheduled-draft-cancel") {
        const own = await store.listScheduledSearchDrafts(
          actor,
          input.draftId,
          digest,
        );
        if (
          !own?.some((x) => x.id === input.ruleId) ||
          permission.signal.aborted ||
          !(await permission.stillSignedIn())
        )
          return denied;
        const changed = await store.cancelScheduledSearchDraft(
          actor,
          input.ruleId,
          digest,
        );
        return changed
          ? ({
              state: "scheduled-draft-cancelled",
              ruleId: input.ruleId,
              execution: "not-attempted",
            } as const)
          : denied;
      }
      if (input.action === "scheduled-draft-prepare") {
        const checked = prepareScheduledDraftInput.safeParse(input);
        if (!checked.success) return denied;
        const request = checked.data,
          nextRunMs = wallClock() + request.intervalDays * day;
        const plan = await inspect(
          actor,
          digest,
          request,
          permission,
          nextRunMs,
        );
        if (!plan) return denied;
        if (prepared.size >= 128)
          prepared.delete(prepared.keys().next().value!);
        const proof = randomUUID();
        prepared.set(proof, {
          actor,
          scope,
          session,
          expires: clock() + ttl,
          plan,
        });
        return {
          state: "scheduled-draft-preview",
          proof,
          expiresInMs: ttl,
          effect: "save-disabled-draft-only",
          nextRunMs,
          mode: request.mode,
          intervalDays: request.intervalDays,
          perRun: request.perRun,
          perDay: request.perDay,
          cooldownDays: request.cooldownDays,
          items: plan.targets.map(({ target, priority, profileId }) => ({
            target,
            priority,
            profileId,
          })),
          execution: "not-attempted",
        } as const;
      }
      const proof = prepared.get(input.proof);
      if (
        !proof ||
        proof.actor !== actor ||
        proof.scope !== scope ||
        proof.session !== session ||
        proof.plan.binding.sourceId !== input.draftId ||
        clock() >= proof.expires
      )
        return stale;
      prepared.delete(input.proof);
      const current = await inspect(
        actor,
        digest,
        proof.plan.request,
        permission,
        proof.plan.nextRunMs,
      );
      if (
        !current ||
        !same(current, proof.plan) ||
        clock() >= proof.expires ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return stale;
      const r = current.request,
        b = current.binding;
      const draft = await store.createScheduledSearchDraft(
        actor,
        {
          sourceId: b.sourceId,
          activationId: b.activationId,
          writeEpoch: b.writeEpoch,
          mode: r.mode,
          nextRunMs: current.nextRunMs,
          intervalMs: r.intervalDays * day,
          perRun: r.perRun,
          perDay: r.perDay,
          cooldownMs: r.cooldownDays * day,
          targets: current.targets.map(
            ({ target, profileRevision, priority }) => ({
              target,
              profileRevision,
              priority,
            }),
          ),
        },
        digest,
      );
      return draft
        ? ({
            state: "scheduled-draft-saved",
            ruleId: draft.id,
            status: "draft",
            execution: "not-attempted",
          } as const)
        : stale;
    } catch {
      return denied;
    } finally {
      digest.fill(0);
    }
  };
}
