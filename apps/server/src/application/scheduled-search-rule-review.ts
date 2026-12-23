import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  acquireStartupDatabase,
  ScheduledRuleApprovalPreview,
} from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import {
  privateQualityProfileInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const prepareSchedulerRuleInput = z.strictObject({
  action: z.literal("scheduled-rule-prepare"),
  draftId: source,
  ruleId: z.uuidv4(),
});
export const confirmSchedulerRuleInput = z.strictObject({
  action: z.literal("scheduled-rule-confirm"),
  draftId: source,
  ruleId: z.uuidv4(),
  proof: z.uuidv4(),
});
export const listSchedulerRuleInput = z.strictObject({
  action: z.literal("scheduled-rule-list"),
  draftId: source,
});
export const cancelSchedulerRuleInput = z.strictObject({
  action: z.literal("scheduled-rule-cancel"),
  draftId: source,
  ruleId: z.uuidv4(),
});
export const listSchedulerMaintenanceInput = z.strictObject({
  action: z.literal("scheduled-maintenance-list"),
  draftId: source,
});
export const createSchedulerMaintenanceInput = z.strictObject({
  action: z.literal("scheduled-maintenance-create"),
  draftId: source,
  startsAtMs: z.int().positive(),
  durationMs: z.int().min(60000).max(86400000),
  repeatMs: z.union([z.literal(0), z.literal(86400000), z.literal(604800000)]),
  endsAtMs: z.int().positive(),
});
export const cancelSchedulerMaintenanceInput = z.strictObject({
  action: z.literal("scheduled-maintenance-cancel"),
  draftId: source,
  windowId: z.uuidv4(),
});
type Input =
  | z.infer<typeof prepareSchedulerRuleInput>
  | z.infer<typeof confirmSchedulerRuleInput>
  | z.infer<typeof listSchedulerRuleInput>
  | z.infer<typeof cancelSchedulerRuleInput>
  | z.infer<typeof listSchedulerMaintenanceInput>
  | z.infer<typeof createSchedulerMaintenanceInput>
  | z.infer<typeof cancelSchedulerMaintenanceInput>;
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  | "readSchedulerApproval"
  | "approveSchedulerRule"
  | "cancelSchedulerRule"
  | "listSchedulerRules"
  | "readScheduledSearchDraft"
  | "listSchedulerMaintenance"
  | "createSchedulerMaintenance"
  | "cancelSchedulerMaintenance"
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
/** A separate explicit, single-use, session-bound approval for the recurring
 * native effect. Draft confirmation is not accepted. The runtime declares
 * availability from trusted server lifecycle, not from client JSON. */
export function createSchedulerRuleReview(
  store: Store,
  observe: Observe,
  workerAvailable: () => boolean,
  clock = () => performance.now(),
  wallClock = Date.now,
) {
  const ttl = 120000;
  type Proof = {
    actor: string;
    scope: string;
    session: string;
    source: string;
    draftId: string;
    expires: number;
    preview: ScheduledRuleApprovalPreview;
  };
  const proofs = new Map<string, Proof>();
  async function inspect(
    actor: string,
    digest: Uint8Array,
    sourceId: string,
    id: string,
    p: Permission,
  ) {
    const signal = AbortSignal.any([p.signal, AbortSignal.timeout(18000)]);
    const valid = async () =>
      !signal.aborted && workerAvailable() && (await p.stillSignedIn());
    const first = await store.readSchedulerApproval(actor, id, digest);
    if (
      !first ||
      first.sourceId !== sourceId ||
      first.draftId !== id ||
      !(await valid())
    )
      return null;
    const stable = async () =>
      (await valid()) &&
      JSON.stringify(await store.readSchedulerApproval(actor, id, digest)) ===
        JSON.stringify(first);
    const draft = await store.readScheduledSearchDraft(actor, id, digest);
    if (!draft || draft.sourceId !== sourceId || !(await stable())) return null;
    const items = [];
    for (const entry of draft.targets) {
      if (!(await stable())) return null;
      const query = { source: sourceId, target: entry.target };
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
      const a = value.data.assessment,
        profile = value.data.selected.profile,
        observed = Date.parse(value.data.observedAt),
        now = wallClock();
      if (
        !Number.isFinite(observed) ||
        observed > now ||
        now - observed > 30000 ||
        a.source !== sourceId ||
        wantedTargetKey(a.target) !== wantedTargetKey(entry.target) ||
        a.profileId !== profile.id ||
        !a.monitored ||
        createHash("sha256").update(JSON.stringify(profile)).digest("hex") !==
          entry.profileRevision ||
        (draft.mode === "missing" && a.file.state !== "none") ||
        (draft.mode === "upgrade" &&
          (a.file.state !== "observed" ||
            !profile.upgradeAllowed ||
            (a.axes.configuredQualityCutoff !== "below" &&
              a.axes.configuredFormatTarget !== "below")))
      )
        return null;
      items.push({
        target: entry.target,
        priority: entry.priority,
        profileId: profile.id,
      });
    }
    return (await stable())
      ? {
          preview: first,
          items,
          mode: draft.mode,
          intervalMs: draft.intervalMs,
        }
      : null;
  }
  return async (
    actor: string,
    sessionToken: string,
    scope: string,
    input: Input,
    p: Permission,
  ) => {
    const denied = { state: "denied" } as const,
      stale = { state: "scheduled-rule-stale" } as const;
    if (!scope || p.signal.aborted || !(await p.stillSignedIn())) return denied;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return denied;
    try {
      const session = Buffer.from(digest).toString("hex");
      for (const [key, value] of proofs)
        if (clock() >= value.expires) proofs.delete(key);
      if (input.action === "scheduled-maintenance-list") {
        const windows = await store.listSchedulerMaintenance(
          actor,
          input.draftId,
          digest,
        );
        return windows && !p.signal.aborted && (await p.stillSignedIn())
          ? { state: "scheduled-maintenance-windows" as const, windows }
          : denied;
      }
      if (input.action === "scheduled-maintenance-create") {
        if (p.signal.aborted || !(await p.stillSignedIn())) return denied;
        const id = await store.createSchedulerMaintenance(
          actor,
          {
            sourceId: input.draftId,
            startsAtMs: input.startsAtMs,
            durationMs: input.durationMs,
            repeatMs: input.repeatMs,
            endsAtMs: input.endsAtMs,
          },
          digest,
        );
        return id
          ? { state: "scheduled-maintenance-created" as const, windowId: id }
          : denied;
      }
      if (input.action === "scheduled-maintenance-cancel") {
        if (p.signal.aborted || !(await p.stillSignedIn())) return denied;
        return (await store.cancelSchedulerMaintenance(
          actor,
          input.windowId,
          digest,
          input.draftId,
        ))
          ? {
              state: "scheduled-maintenance-cancelled" as const,
              windowId: input.windowId,
            }
          : denied;
      }
      if (input.action === "scheduled-rule-list") {
        const rules = await store.listSchedulerRules(
          actor,
          input.draftId,
          digest,
        );
        return rules && !p.signal.aborted && (await p.stillSignedIn())
          ? {
              state: "scheduled-rules" as const,
              available: workerAvailable(),
              rules,
            }
          : denied;
      }
      if (input.action === "scheduled-rule-cancel") {
        const rules = await store.listSchedulerRules(
          actor,
          input.draftId,
          digest,
        );
        return rules?.some((r) => r.ruleId === input.ruleId) &&
          !p.signal.aborted &&
          (await p.stillSignedIn()) &&
          (await store.cancelSchedulerRule(actor, input.ruleId, digest))
          ? { state: "scheduled-rule-cancelled" as const, ruleId: input.ruleId }
          : denied;
      }
      if (!workerAvailable()) return denied;
      if (input.action === "scheduled-rule-prepare") {
        const plan = await inspect(
          actor,
          digest,
          input.draftId,
          input.ruleId,
          p,
        );
        if (!plan) return denied;
        if (proofs.size >= 128) proofs.delete(proofs.keys().next().value!);
        const token = randomUUID();
        proofs.set(token, {
          actor,
          scope,
          session,
          source: input.draftId,
          draftId: input.ruleId,
          expires: clock() + ttl,
          preview: plan.preview,
        });
        // Only safe parameters returned, never configuration digest, native
        // binding or other owner's source.
        const { configurationDigest: _redacted, ...publicPreview } =
          plan.preview;
        void _redacted;
        return {
          state: "scheduled-rule-preview" as const,
          proof: token,
          expiresInMs: ttl,
          ...publicPreview,
          items: plan.items,
          mode: plan.mode,
          intervalMs: plan.intervalMs,
        };
      }
      const proof = proofs.get(input.proof);
      if (
        !proof ||
        proof.actor !== actor ||
        proof.scope !== scope ||
        proof.session !== session ||
        proof.source !== input.draftId ||
        proof.draftId !== input.ruleId ||
        clock() >= proof.expires
      )
        return stale;
      proofs.delete(input.proof);
      const plan = await inspect(actor, digest, proof.source, proof.draftId, p);
      if (
        !plan ||
        JSON.stringify(plan.preview) !== JSON.stringify(proof.preview) ||
        clock() >= proof.expires ||
        p.signal.aborted ||
        !workerAvailable() ||
        !(await p.stillSignedIn())
      )
        return stale;
      const rule = await store.approveSchedulerRule(
        actor,
        proof.draftId,
        proof.preview.configurationDigest,
        digest,
      );
      return rule ? { state: "scheduled-rule-enabled" as const, rule } : stale;
    } catch {
      return denied;
    } finally {
      digest.fill(0);
    }
  };
}
