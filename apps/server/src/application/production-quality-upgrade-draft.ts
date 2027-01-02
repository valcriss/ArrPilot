import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type {
  acquireStartupDatabase,
  ProductionUpgradeDraftAuthority,
} from "@arrpilot/database";
import { isolatedReleaseTarget } from "./isolated-arr-release-projection.js";
import {
  privateQualityProfileInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "./private-arr-quality-profile.js";
import { wantedTargetKey } from "./private-targeted-search-plan.js";
const day = 86_400_000,
  ttl = 120_000;
const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const digest = z.string().regex(/^[0-9a-f]{64}$/u);
const film = isolatedReleaseTarget.options[1];
export const productionUpgradeDraftPrepareInput = z.strictObject({
  source,
  target: film,
  priority: z.int().min(0).max(100),
  intervalDays: z.int().min(1).max(365),
  cooldownDays: z.int().min(1).max(365),
});
export const productionUpgradeDraftSaveInput = z.strictObject({
  source,
  proof: z.uuidv4(),
  planDigest: digest,
  confirmedByUser: z.literal(true),
});
export const productionUpgradeDraftListInput = z.strictObject({ source });
export const productionUpgradeDraftReadInput = z.strictObject({
  source,
  ruleId: z.uuidv4(),
});
const view = z.strictObject({
  source,
  target: film,
  priority: z.int().min(0).max(100),
  intervalDays: z.int().min(1).max(365),
  cooldownDays: z.int().min(1).max(365),
  nextRunMs: z.int().positive(),
  profileId: z.int().positive(),
  perRun: z.literal(1),
  perDay: z.literal(1),
  mode: z.literal("upgrade"),
  execution: z.literal("not-attempted"),
});
export const productionUpgradeDraftPreviewOutput = view.extend({
  state: z.literal("preview"),
  proof: z.uuidv4(),
  planDigest: digest,
  expiresInMs: z.literal(ttl),
  effect: z.literal("save-disabled-draft-only"),
});
export const productionUpgradeDraftSavedOutput = z.strictObject({
  state: z.literal("saved"),
  ruleId: z.uuidv4(),
  status: z.literal("draft"),
  execution: z.literal("not-attempted"),
});
export const productionUpgradeDraftListedOutput = z.strictObject({
  state: z.literal("listed"),
  source,
  rules: z
    .array(
      z.strictObject({
        id: z.uuidv4(),
        createdAtMs: z.int().positive(),
        visibility: z.literal("current"),
      }),
    )
    .max(20),
});
export const productionUpgradeDraftReadOutput = z.strictObject({
  state: z.literal("draft"),
  ruleId: z.uuidv4(),
  source,
  target: film,
  priority: z.int().min(0).max(100),
  mode: z.literal("upgrade"),
  nextRunMs: z.int().positive(),
  intervalDays: z.int().min(1).max(365),
  cooldownDays: z.int().min(1).max(365),
  perRun: z.literal(1),
  perDay: z.literal(1),
  execution: z.literal("not-attempted"),
});
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<
  Lease,
  | "readProductionQualityUpgradeDraftBinding"
  | "createProductionQualityUpgradeDraft"
  | "readProductionQualityUpgradeDraft"
  | "listProductionQualityUpgradeDrafts"
>;
type Permission = {
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
};
type Principal = Readonly<{ actor: string; client: string; consent: string }>;
type Prepare = z.infer<typeof productionUpgradeDraftPrepareInput>;
type Observe = (
  actor: string,
  query: z.infer<typeof privateQualityProfileInput>,
  p: Permission,
) => Promise<unknown>;
type Binding = NonNullable<
  Awaited<ReturnType<Store["readProductionQualityUpgradeDraftBinding"]>>
>;
type Plan = {
  request: Prepare;
  binding: Binding;
  profileId: number;
  profileRevision: string;
  nextRunMs: number;
};
function hash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}
/** Owner-local disabled draft review. Never constructs scheduler approval or
 * native command credentials. The ephemeral proof is scoped to the exact
 * OAuth client/consent, and native profile evidence is re-read on save. */
export function createProductionQualityUpgradeDraftReview(
  store: Store,
  observe: Observe,
  currentPin: (actor: string, source: string) => Promise<string | null>,
  clock = () => performance.now(),
  wall = Date.now,
) {
  const prepared = new Map<
    string,
    { principal: Principal; plan: Plan; planDigest: string; expires: number }
  >();
  const valid = async (p: Permission) =>
    !p.signal.aborted && (await p.stillSignedIn()) && !p.signal.aborted;
  const prune = () => {
    for (const [id, p] of prepared)
      if (clock() >= p.expires) prepared.delete(id);
  };
  async function inspect(
    principal: Principal,
    request: Prepare,
    p: Permission,
    authority: ProductionUpgradeDraftAuthority,
    nextRunMs: number,
  ): Promise<Plan | null> {
    const signal = AbortSignal.any([p.signal, AbortSignal.timeout(18_000)]);
    const permission = { ...p, signal };
    const b = await store.readProductionQualityUpgradeDraftBinding(
      principal.actor,
      request.source,
      authority,
    );
    if (
      !b ||
      b.kind !== "radarr" ||
      !(await valid(permission)) ||
      (await currentPin(principal.actor, request.source)) !== b.revision
    )
      return null;
    const stable = async () =>
      (await valid(permission)) &&
      same(
        await store.readProductionQualityUpgradeDraftBinding(
          principal.actor,
          request.source,
          authority,
        ),
        b,
      ) &&
      (await currentPin(principal.actor, request.source)) === b.revision;
    const query = { source: request.source, target: request.target };
    const parsed = privateQualityProfileOutput.safeParse(
      await observe(principal.actor, query, { signal, stillSignedIn: stable }),
    );
    if (
      !parsed.success ||
      !matchesPrivateQualityProfile(parsed.data, query) ||
      parsed.data.state !== "observed" ||
      parsed.data.selected.state !== "observed" ||
      !parsed.data.assessment ||
      !(await stable())
    )
      return null;
    const a = parsed.data.assessment,
      profile = parsed.data.selected.profile,
      observedAt = Date.parse(parsed.data.observedAt),
      now = wall();
    if (
      !Number.isFinite(observedAt) ||
      observedAt > now ||
      now - observedAt > 300000 ||
      a.source !== request.source ||
      wantedTargetKey(a.target) !== wantedTargetKey(request.target) ||
      a.profileId !== profile.id ||
      !a.monitored ||
      a.file.state !== "observed" ||
      !profile.upgradeAllowed ||
      (a.axes.configuredQualityCutoff !== "below" &&
        a.axes.configuredFormatTarget !== "below") ||
      !(await stable())
    )
      return null;
    return {
      request,
      binding: b,
      profileId: profile.id,
      profileRevision: hash(profile),
      nextRunMs,
    };
  }
  return {
    async prepare(
      principal: Principal,
      raw: unknown,
      p: Permission,
      authority: ProductionUpgradeDraftAuthority,
    ) {
      const q = productionUpgradeDraftPrepareInput.safeParse(raw);
      if (!q.success || !(await valid(p))) return null;
      prune();
      const plan = await inspect(
        principal,
        q.data,
        p,
        authority,
        wall() + q.data.intervalDays * day,
      );
      if (!plan || !(await valid(p))) return null;
      if (prepared.size >= 128) return null;
      const proof = randomUUID(),
        planDigest = hash([principal, plan]);
      const result = productionUpgradeDraftPreviewOutput.safeParse({
        ...q.data,
        proof,
        planDigest,
        expiresInMs: ttl,
        effect: "save-disabled-draft-only",
        nextRunMs: plan.nextRunMs,
        profileId: plan.profileId,
        state: "preview",
        perRun: 1,
        perDay: 1,
        mode: "upgrade",
        execution: "not-attempted",
      });
      if (!result.success) return null;
      prepared.set(proof, {
        principal,
        plan,
        planDigest,
        expires: clock() + ttl,
      });
      return result.data;
    },
    async save(
      principal: Principal,
      raw: unknown,
      p: Permission,
      authority: ProductionUpgradeDraftAuthority,
    ) {
      const q = productionUpgradeDraftSaveInput.safeParse(raw);
      if (!q.success || !(await valid(p))) return null;
      prune();
      const proof = prepared.get(q.data.proof);
      if (
        !proof ||
        !same(proof.principal, principal) ||
        proof.plan.request.source !== q.data.source ||
        proof.planDigest !== q.data.planDigest ||
        clock() >= proof.expires
      )
        return null;
      prepared.delete(q.data.proof); // one-shot, including uncertain responses
      const current = await inspect(
        principal,
        proof.plan.request,
        p,
        authority,
        proof.plan.nextRunMs,
      );
      if (
        !current ||
        !same(proof.plan, current) ||
        clock() >= proof.expires ||
        !(await valid(p))
      )
        return null;
      const r = current.request,
        b = current.binding;
      const draft = await store.createProductionQualityUpgradeDraft(
        principal.actor,
        {
          sourceId: r.source,
          activationId: b.activationId,
          writeEpoch: b.writeEpoch,
          mode: "upgrade",
          nextRunMs: current.nextRunMs,
          intervalMs: r.intervalDays * day,
          cooldownMs: r.cooldownDays * day,
          perRun: 1,
          perDay: 1,
          targets: [
            {
              target: r.target,
              priority: r.priority,
              profileRevision: current.profileRevision,
            },
          ],
        },
        authority,
      );
      if (!draft || !(await valid(p))) return null;
      const result = productionUpgradeDraftSavedOutput.safeParse({
        state: "saved",
        ruleId: draft.id,
        status: draft.status,
        execution: draft.execution,
      });
      return result.success ? result.data : null;
    },
    async list(
      principal: Principal,
      raw: unknown,
      p: Permission,
      authority: ProductionUpgradeDraftAuthority,
    ) {
      const q = productionUpgradeDraftListInput.safeParse(raw);
      if (!q.success || !(await valid(p))) return null;
      const list = await store.listProductionQualityUpgradeDrafts(
        principal.actor,
        q.data.source,
        authority,
      );
      if (!list || !(await valid(p))) return null;
      const result = productionUpgradeDraftListedOutput.safeParse({
        state: "listed",
        source: q.data.source,
        rules: list,
      });
      return result.success ? result.data : null;
    },
    async read(
      principal: Principal,
      raw: unknown,
      p: Permission,
      authority: ProductionUpgradeDraftAuthority,
    ) {
      const q = productionUpgradeDraftReadInput.safeParse(raw);
      if (!q.success || !(await valid(p))) return null;
      const d = await store.readProductionQualityUpgradeDraft(
        principal.actor,
        q.data.source,
        q.data.ruleId,
        authority,
      );
      if (
        !d ||
        d.targets.length !== 1 ||
        d.sourceId !== q.data.source ||
        !(await valid(p))
      )
        return null;
      const item = d.targets[0]!;
      const result = productionUpgradeDraftReadOutput.safeParse({
        state: "draft",
        ruleId: d.id,
        source: d.sourceId,
        target: item.target,
        priority: item.priority,
        mode: d.mode,
        nextRunMs: d.nextRunMs,
        intervalDays: d.intervalMs / day,
        cooldownDays: d.cooldownMs / day,
        perRun: d.perRun,
        perDay: d.perDay,
        execution: d.execution,
      });
      return result.success ? result.data : null;
    },
    close() {
      prepared.clear();
    },
  };
}
