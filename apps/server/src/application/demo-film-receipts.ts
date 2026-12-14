import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  demoCandidateId,
  demoReleaseSessionPattern,
  demoSourceIdPattern,
} from "@arrpilot/core";
import {
  demoFilmReviewInput,
  type DemoFilmTarget,
} from "./demo-release-pages.js";

export const demoFilmPrepareInput = demoFilmReviewInput;
const token = z.string().regex(demoReleaseSessionPattern);
export const demoFilmConfirmInput = demoFilmPrepareInput.extend({
  confirmed: z.literal(true),
  confirmationRef: token,
  requestId: z.uuidv4(),
});
export const demoFilmReceiptInput = z.strictObject({ requestId: z.uuidv4() });
export type DemoFilmPrepareInput = z.infer<typeof demoFilmPrepareInput>;
export type DemoFilmConfirmInput = z.infer<typeof demoFilmConfirmInput>;
export type DemoFilmReceiptInput = z.infer<typeof demoFilmReceiptInput>;

const unavailable = { status: "unavailable" } as const;
const receipt = demoFilmReceiptInput.extend({
  status: z.literal("simulated"),
  mode: z.literal("fixture-only"),
  effect: z.literal("none"),
  receiptId: z.uuidv4(),
  source: z.string().regex(demoSourceIdPattern),
  filmId: z.int().positive(),
  tmdbId: z.int().positive(),
  candidateId: z.string().regex(demoCandidateId),
});
type Receipt = z.infer<typeof receipt>;
export const demoFilmReceiptSchema = z.discriminatedUnion("status", [
  receipt,
  z.strictObject({ status: z.literal("unavailable") }),
]);
type State =
  "unavailable" | "blocked" | "capacity" | "already-confirmed" | "conflict";
type Refusal = { status: State };
export type DemoFilmReceipt = Receipt | typeof unavailable;
export type DemoFilmPrepare =
  { status: "prepared"; confirmationRef: string } | Refusal;
export type DemoFilmConfirm = Receipt | Refusal;
export type DemoFilmProof = {
  target: DemoFilmTarget;
  fileId: number;
  digest: string;
};
type Verify = (
  selection: DemoFilmPrepareInput,
) => Promise<DemoFilmProof | null>;
type Authorize = (source: string) => Promise<boolean>;
type Plan = { owner: string; selected: string; proof: string; expires: number };
type Saved = {
  owner: string;
  target: string;
  command: string;
  expires: number;
  receipt: Receipt;
};
const planTtl = 120_000;
const receiptTtl = 600_000;
const digest = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");

function selectionKey(s: DemoFilmPrepareInput) {
  return digest([s.source, s.filmId, s.sessionId, s.reviewRef]);
}
function targetKey(p: DemoFilmProof) {
  const { source, filmId, tmdbId, candidateId } = p.target;
  return digest([source, filmId, tmdbId, candidateId, p.fileId]);
}
function proofKey(p: DemoFilmProof) {
  return digest([targetKey(p), p.digest]);
}

export function createDemoFilmReceipts(
  clock: () => number = () => performance.now(),
) {
  const plans = new Map<string, Plan>();
  const receipts = new Map<string, Saved>();

  function cleanup(now: number) {
    for (const [key, plan] of plans) if (now >= plan.expires) plans.delete(key);
    for (const [key, saved] of receipts)
      if (now >= saved.expires) receipts.delete(key);
  }

  const clockValid = (start: number, end: number) =>
    Number.isFinite(end) && end >= start;
  const prove = (verify: Verify, selection: DemoFilmPrepareInput) =>
    Promise.resolve()
      .then(() => verify(selection))
      .catch(() => null);
  const allow = (authorize: Authorize, source: string) =>
    Promise.resolve()
      .then(() => authorize(source))
      .catch(() => false);

  async function prepare(
    owner: string,
    raw: unknown,
    verify: Verify,
  ): Promise<DemoFilmPrepare> {
    const input = demoFilmPrepareInput.safeParse(raw);
    const start = clock();
    if (!input.success || !owner || !Number.isFinite(start)) return unavailable;
    const proof = await prove(verify, input.data);
    const now = clock();
    if (!clockValid(start, now)) return unavailable;
    if (!proof) return { status: "blocked" };
    cleanup(now);
    if (
      plans.size >= 64 ||
      [...plans.values()].filter((p) => p.owner === owner).length >= 8
    )
      return { status: "capacity" };
    const confirmationRef = randomBytes(24).toString("base64url");
    plans.set(digest(confirmationRef), {
      owner,
      selected: selectionKey(input.data),
      proof: proofKey(proof),
      expires: now + planTtl,
    });
    return { status: "prepared", confirmationRef };
  }

  async function authorizedReceipt(
    key: string,
    existing: Saved,
    start: number,
    authorize: Authorize,
  ): Promise<DemoFilmReceipt> {
    const permitted = await allow(authorize, existing.receipt.source);
    const now = clock();
    return permitted &&
      clockValid(start, now) &&
      now < existing.expires &&
      receipts.get(key) === existing
      ? existing.receipt
      : unavailable;
  }

  async function read(
    owner: string,
    raw: unknown,
    authorize: Authorize,
  ): Promise<DemoFilmReceipt> {
    const input = demoFilmReceiptInput.safeParse(raw);
    const now = clock();
    if (!input.success || !owner || !Number.isFinite(now)) return unavailable;
    cleanup(now);
    const key = digest([owner, input.data.requestId]);
    const entry = receipts.get(key);
    return entry ? authorizedReceipt(key, entry, now, authorize) : unavailable;
  }

  async function confirm(
    owner: string,
    raw: unknown,
    verify: Verify,
    authorize: Authorize,
  ): Promise<DemoFilmConfirm> {
    const input = demoFilmConfirmInput.safeParse(raw);
    const start = clock();
    if (!input.success || !owner || !Number.isFinite(start)) return unavailable;
    const { confirmationRef, requestId, source, filmId, sessionId, reviewRef } =
      input.data;
    const selected = { source, filmId, sessionId, reviewRef };
    const key = digest([owner, requestId]);
    const selection = selectionKey(selected);
    const command = digest([selection, confirmationRef]);
    async function replay(entry: Saved, now: number): Promise<DemoFilmConfirm> {
      const current = await authorizedReceipt(key, entry, now, authorize);
      if (current.status !== "simulated") return unavailable;
      return command === entry.command ? current : { status: "conflict" };
    }

    cleanup(start);
    const previous = receipts.get(key);
    if (previous) return replay(previous, start);
    const planKey = digest(confirmationRef);
    const plan = plans.get(planKey);
    if (!plan || plan.owner !== owner || plan.selected !== selection)
      return unavailable;
    if (!(await allow(authorize, selected.source))) {
      plans.delete(planKey);
      return unavailable;
    }
    const proof = await prove(verify, selected);
    const now = clock();
    if (!clockValid(start, now)) return unavailable;
    const winner = receipts.get(key);
    if (winner && now < winner.expires) return replay(winner, now);
    if (now >= plan.expires || plan !== plans.get(planKey)) return unavailable;
    if (!proof || plan.proof !== proofKey(proof)) {
      plans.delete(planKey);
      return { status: "blocked" };
    }
    cleanup(now);
    const target = targetKey(proof);
    const owned = [...receipts.values()].filter((r) => r.owner === owner);
    if (owned.some((r) => r.target === target))
      return { status: "already-confirmed" };
    if (receipts.size >= 64 || owned.length >= 8) return { status: "capacity" };
    // No await between the concurrent recheck and publication.
    const outcome: Receipt = {
      status: "simulated",
      mode: "fixture-only",
      effect: "none",
      requestId,
      receiptId: randomUUID(),
      ...proof.target,
    };
    plans.delete(planKey);
    receipts.set(key, {
      owner,
      target,
      command,
      receipt: outcome,
      expires: now + receiptTtl,
    });
    return outcome;
  }
  return { prepare, confirm, read };
}
