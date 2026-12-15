import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  demoReleaseSessionPattern,
  maxDemoEpisodeReleaseBatch,
} from "@arrpilot/core";
import { z } from "zod";
import { demoEpisodeReleaseBatchRequest } from "./demo-episode-release-batch.js";
import {
  demoEpisodeBatchMemberFollowupObservation,
  unknownDemoEpisodeBatchMemberFollowup,
  type DemoEpisodeFollowupBinding,
} from "./demo-episode-followup.js";

const choices = demoEpisodeReleaseBatchRequest.shape.choices.min(2);
const token = z.string().regex(demoReleaseSessionPattern);
const requestId = z.uuidv4();
const count = z.int().min(2).max(maxDemoEpisodeReleaseBatch);

export const demoEpisodeBatchPrepareRequest = z.strictObject({ choices });
export const demoEpisodeBatchConfirmRequest =
  demoEpisodeBatchPrepareRequest.extend({
    confirmationRef: token,
    requestId,
    confirmed: z.literal(true),
  });
export const demoEpisodeBatchReceiptRequest = z.strictObject({ requestId });

const unavailable = { status: "unavailable" } as const;
const unavailableSchema = z.strictObject({ status: z.literal("unavailable") });
const receipt = z.strictObject({
  status: z.literal("simulated"),
  mode: z.literal("fixture-only"),
  effect: z.literal("none"),
  requestId,
  receiptId: z.uuidv4(),
  count,
});
export const demoEpisodeBatchReceiptResult = z.discriminatedUnion("status", [
  receipt,
  unavailableSchema,
]);
const member = choices.element
  .pick({
    source: true,
    seriesId: true,
    season: true,
    episode: true,
    candidateId: true,
  })
  .extend({
    tvdbId: z.int().positive(),
    nativeEpisodeId: z.int().positive(),
  });
type Member = z.infer<typeof member>;
const membersSchema = z.array(member).min(2).max(maxDemoEpisodeReleaseBatch);
const exactProof = z.strictObject({
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/u),
  members: membersSchema,
});
export const demoEpisodeBatchFollowupResult = z.discriminatedUnion("status", [
  unavailableSchema,
  receipt.extend({
    status: z.literal("followup"),
    rows: z
      .array(
        z.strictObject({
          index: z
            .int()
            .min(0)
            .max(maxDemoEpisodeReleaseBatch - 1),
          observation: demoEpisodeBatchMemberFollowupObservation,
        }),
      )
      .min(2)
      .max(maxDemoEpisodeReleaseBatch),
  }),
]);
export type DemoEpisodeBatchFollowupResult = z.infer<
  typeof demoEpisodeBatchFollowupResult
>;
type Observe = (
  member: DemoEpisodeFollowupBinding & Pick<Member, "season" | "episode">,
  index: number,
) => Promise<z.infer<typeof demoEpisodeBatchMemberFollowupObservation> | null>;

export type DemoEpisodeBatchReceiptResult = z.infer<
  typeof demoEpisodeBatchReceiptResult
>;
export type DemoEpisodeBatchReceiptRequest = z.infer<
  typeof demoEpisodeBatchReceiptRequest
>;
export type DemoEpisodeBatchPrepareResult =
  | { status: "prepared"; confirmationRef: string; count: number }
  | { status: "blocked" | "unavailable" | "capacity" };
export type DemoEpisodeBatchConfirmResult =
  | z.infer<typeof receipt>
  | {
      status:
        | "blocked"
        | "unavailable"
        | "expired"
        | "conflict"
        | "already-confirmed"
        | "capacity";
    };

type Selection = z.infer<typeof demoEpisodeBatchPrepareRequest>;
type Prove = (
  selection: Selection,
) => Promise<string | z.infer<typeof exactProof> | null>;
type Authorize = (sources: readonly string[]) => Promise<boolean>;
type Plan = {
  owner: string;
  selection: string;
  proof: string;
  expires: number;
};
type Saved = {
  owner: string;
  selection: string;
  command: string;
  sources: readonly string[];
  members?: readonly Member[];
  expires: number;
  outcome: z.infer<typeof receipt>;
};

const confirmationTtl = 2 * 60_000;
const receiptTtl = 10 * 60_000;
const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
const sameTime = (start: number, end: number) =>
  Number.isFinite(end) && end >= start;

export function createDemoEpisodeBatchReceipts(clock: () => number) {
  const plans = new Map<string, Plan>();
  const receipts = new Map<string, Saved>();

  function cleanup(now: number) {
    for (const [id, row] of plans) if (now >= row.expires) plans.delete(id);
    for (const [id, row] of receipts)
      if (now >= row.expires) receipts.delete(id);
  }

  async function verified(prove: Prove, selection: Selection) {
    const raw = await Promise.resolve()
      .then(() => prove(selection))
      .catch(() => null);
    if (typeof raw === "string")
      return { fingerprint: digest(["legacy", raw]) };
    const exact = exactProof.safeParse(raw);
    if (
      !exact.success ||
      exact.data.members.length !== selection.choices.length
    )
      return null;
    const native = new Set<string>();
    for (const [index, m] of exact.data.members.entries()) {
      const expected = selection.choices[index];
      const key = JSON.stringify([m.source, m.nativeEpisodeId]);
      if (
        !expected ||
        m.source !== expected.source ||
        m.seriesId !== expected.seriesId ||
        m.season !== expected.season ||
        m.episode !== expected.episode ||
        m.candidateId !== expected.candidateId ||
        native.has(key)
      )
        return null;
      native.add(key);
    }
    return {
      fingerprint: digest(["exact", exact.data]),
      members: exact.data.members,
    };
  }

  async function prepare(
    owner: string,
    raw: unknown,
    prove: Prove,
  ): Promise<DemoEpisodeBatchPrepareResult> {
    const input = demoEpisodeBatchPrepareRequest.safeParse(raw);
    const started = clock();
    if (!input.success || !owner || !Number.isFinite(started))
      return unavailable;
    const proof = await verified(prove, input.data);
    const now = clock();
    if (!sameTime(started, now)) return unavailable;
    if (proof === null) return { status: "blocked" };
    cleanup(now);
    if (
      plans.size >= 64 ||
      [...plans.values()].filter((row) => row.owner === owner).length >= 8
    )
      return { status: "capacity" };
    const confirmationRef = randomBytes(24).toString("base64url");
    plans.set(digest(confirmationRef), {
      owner,
      selection: digest(input.data.choices),
      proof: proof.fingerprint,
      expires: now + confirmationTtl,
    });
    return {
      status: "prepared",
      confirmationRef,
      count: input.data.choices.length,
    };
  }

  const permitted = (authorize: Authorize, sources: readonly string[]) =>
    Promise.resolve()
      .then(() => authorize(sources))
      .catch(() => false);

  async function readAuthorized(
    key: string,
    existing: Saved,
    started: number,
    authorize: Authorize,
  ): Promise<DemoEpisodeBatchReceiptResult> {
    const allowed = await permitted(authorize, existing.sources);
    const finished = clock();
    return allowed &&
      sameTime(started, finished) &&
      finished < existing.expires &&
      receipts.get(key) === existing
      ? existing.outcome
      : unavailable;
  }

  async function read(
    owner: string,
    raw: unknown,
    authorize: Authorize,
  ): Promise<DemoEpisodeBatchReceiptResult> {
    const input = demoEpisodeBatchReceiptRequest.safeParse(raw);
    const now = clock();
    if (!input.success || !owner || !Number.isFinite(now)) return unavailable;
    cleanup(now);
    const key = digest([owner, input.data.requestId]);
    const entry = receipts.get(key);
    return entry ? readAuthorized(key, entry, now, authorize) : unavailable;
  }

  async function confirm(
    owner: string,
    raw: unknown,
    prove: Prove,
    authorize: Authorize,
  ): Promise<DemoEpisodeBatchConfirmResult> {
    const input = demoEpisodeBatchConfirmRequest.safeParse(raw);
    const started = clock();
    if (!input.success || !owner || !Number.isFinite(started))
      return unavailable;
    const { choices, requestId, confirmationRef } = input.data;
    const key = digest([owner, requestId]);
    const selection = digest(choices);
    const command = digest([selection, confirmationRef]);
    const replay = async (
      entry: Saved,
      now: number,
    ): Promise<DemoEpisodeBatchConfirmResult> => {
      const current = await readAuthorized(key, entry, now, authorize);
      if (current.status !== "simulated") return unavailable;
      return entry.command === command ? current : { status: "conflict" };
    };
    cleanup(started);
    const existing = receipts.get(key);
    if (existing) return replay(existing, started);
    const planKey = digest(confirmationRef);
    const plan = plans.get(planKey);
    if (!plan || plan.owner !== owner || plan.selection !== selection)
      return unavailable;
    const sources = [...new Set(choices.map(({ source }) => source))];
    if (!(await permitted(authorize, sources))) {
      plans.delete(planKey);
      return unavailable;
    }
    const proof = await verified(prove, { choices });
    const now = clock();
    if (!sameTime(started, now)) return unavailable;
    const winner = receipts.get(key);
    if (winner && now < winner.expires) return replay(winner, now);
    if (now >= plan.expires) return { status: "expired" };
    if (proof === null || plan.proof !== proof.fingerprint) {
      plans.delete(planKey);
      return { status: "blocked" };
    }
    cleanup(now);
    // No await from this second lookup through insertion: one outcome per exact
    // prepared group, even after re-preparation or concurrent requests.
    const owned = [...receipts.values()].filter((row) => row.owner === owner);
    if (owned.some((row) => row.selection === selection))
      return { status: "already-confirmed" };
    if (plans.get(planKey) !== plan) return unavailable;
    if (receipts.size >= 64 || owned.length >= 8) return { status: "capacity" };
    const outcome = {
      status: "simulated",
      mode: "fixture-only",
      effect: "none",
      requestId,
      receiptId: randomUUID(),
      count: choices.length,
    } as const;
    plans.delete(planKey);
    receipts.set(key, {
      owner,
      selection,
      command,
      sources,
      ...(proof.members ? { members: proof.members } : {}),
      expires: now + receiptTtl,
      outcome,
    });
    return outcome;
  }

  async function followup(
    owner: string,
    raw: unknown,
    authorize: Authorize,
    observe: Observe,
  ): Promise<DemoEpisodeBatchFollowupResult> {
    const input = demoEpisodeBatchReceiptRequest.safeParse(raw);
    const started = clock();
    if (!input.success || !owner || !Number.isFinite(started))
      return unavailable;
    cleanup(started);
    const key = digest([owner, input.data.requestId]);
    const entry = receipts.get(key);
    if (
      !entry?.members ||
      (await readAuthorized(key, entry, started, authorize)).status !==
        "simulated"
    )
      return unavailable;

    const rows = [];
    // Bound the total work and never read a later source after loss of scope.
    for (const [index, item] of entry.members.entries()) {
      const now = clock();
      if (
        !sameTime(started, now) ||
        now >= entry.expires ||
        (await readAuthorized(key, entry, started, authorize)).status !==
          "simulated"
      )
        return unavailable;
      const observed = await Promise.resolve()
        .then(() =>
          observe({ ...item, receiptId: entry.outcome.receiptId }, index),
        )
        .catch(() => null);
      const proof =
        demoEpisodeBatchMemberFollowupObservation.safeParse(observed);
      rows.push({
        index,
        observation: proof.success
          ? proof.data
          : unknownDemoEpisodeBatchMemberFollowup,
      });
    }
    if (
      (await readAuthorized(key, entry, started, authorize)).status !==
      "simulated"
    )
      return unavailable;
    return { ...entry.outcome, status: "followup", rows };
  }

  return { prepare, confirm, read, followup };
}
