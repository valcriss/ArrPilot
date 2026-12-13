import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { maxFixtureEntries } from "./fixture-addition-batch.js";
import {
  fixtureTitleBatchInput,
  fixtureTitleBatchResult,
} from "./fixture-title-discovery-batch.js";

export const fixtureTitleBatchRehearsalInput = z.strictObject({
  requestId: z.uuidv4(),
  confirmed: z.literal(true),
  choice: fixtureTitleBatchInput,
  observed: fixtureTitleBatchResult,
});
const rowStates = z.enum([
  "simulated",
  "ready",
  "changed",
  "not-ready",
  "duplicate",
  "unavailable",
  "conflict",
  "expired",
  "not-visible",
]);
const result = z.strictObject({
  mode: z.literal("simulation-only"),
  items: z
    .array(
      z.strictObject({
        ordinal: z.int().min(1).max(maxFixtureEntries),
        state: rowStates,
      }),
    )
    .min(1)
    .max(maxFixtureEntries),
});
export const fixtureTitleBatchRehearsalResult = z.discriminatedUnion("state", [
  result.extend({
    state: z.literal("simulated"),
    receipt: z.uuidv4(),
    repeated: z.boolean(),
  }),
  result.extend({
    state: z.enum(["not-ready", "changed", "request-conflict", "capacity"]),
  }),
]);

type Input = z.infer<typeof fixtureTitleBatchInput>;
type Observation = z.infer<typeof fixtureTitleBatchResult>;
type Outcome = z.infer<typeof fixtureTitleBatchRehearsalResult>;
const mode = "simulation-only" as const;
const windowMs = 10 * 60 * 1000;
const maxReceipts = 64;
const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const sameOrder = (batch: Observation, count: number) =>
  batch.items.length === count &&
  batch.items.every((item, index) => item.ordinal === index + 1);

/** In-memory rehearsal only. No writer or background action exists. A
 * replay rechecks current evidence and cannot mint a replacement receipt. */
export function createFixtureTitleBatchRehearsal(
  clock = () => performance.now(),
) {
  const receipts = new Map<
    string,
    {
      expiresAt: number;
      fingerprint: string;
      evidence: string;
      receipt: string;
    }
  >();
  return async (
    scope: string,
    raw: unknown,
    recheck: (choice: Input) => Promise<Observation | null>,
    signal: AbortSignal,
  ): Promise<Outcome | null> => {
    const input = fixtureTitleBatchRehearsalInput.safeParse(raw);
    if (!input.success || !scope || scope.length > 512 || signal.aborted)
      return null;
    const { requestId, choice, observed } = input.data;
    const count = choice.items.length;
    if (!sameOrder(observed, count)) return null;
    let current: Observation | null;
    try {
      current = await recheck(choice);
    } catch {
      return null;
    }
    const checked = fixtureTitleBatchResult.safeParse(current);
    if (!checked.success || signal.aborted || !sameOrder(checked.data, count))
      return null;
    const at = clock();
    if (!Number.isFinite(at) || at < 0) return null;
    for (const [key, r] of receipts)
      if (r.expiresAt <= at) receipts.delete(key);
    const key = digest([scope, requestId]);
    const fingerprint = digest([choice, observed]);
    const evidence = digest(checked.data);
    const previous = receipts.get(key);
    const items = checked.data.items.map((row, i) => {
      const ordinal = row.ordinal;
      if (row.state !== "preview") return { ordinal, state: row.state };
      if (digest(row) !== digest(observed.items[i]!))
        return { ordinal, state: "changed" as const };
      const { registration, destination, intent } = row.report;
      return {
        ordinal,
        state:
          registration.state === "not-observed" &&
          destination.state === "confirmed" &&
          intent?.state === "described"
            ? ("ready" as const)
            : ("not-ready" as const),
      };
    });
    if (previous && previous.fingerprint !== fingerprint)
      return { mode, state: "request-conflict", items };
    if (previous && previous.evidence !== evidence)
      return { mode, state: "changed", items };
    if (!items.some(({ state }) => state === "ready"))
      return {
        mode,
        state: items.some(({ state }) => state === "changed")
          ? "changed"
          : "not-ready",
        items,
      };
    if (!previous && receipts.size >= maxReceipts)
      return { mode, state: "capacity", items };
    const receipt = previous?.receipt ?? randomUUID();
    if (!previous)
      receipts.set(key, {
        expiresAt: at + windowMs,
        fingerprint,
        evidence,
        receipt,
      });
    return {
      mode,
      state: "simulated",
      receipt,
      repeated: previous !== undefined,
      items: items.map((item) =>
        item.state === "ready" ? { ...item, state: "simulated" } : item,
      ),
    };
  };
}
