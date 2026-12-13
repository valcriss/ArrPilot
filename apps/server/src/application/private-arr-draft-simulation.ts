import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import {
  fixtureAdditionChoiceSchema,
  fixtureAdditionPreviewSchema,
} from "./fixture-addition-preview.js";

export const privateAdditionSimulationRequest = z.strictObject({
  requestId: z.uuidv4(),
  confirmed: z.literal(true),
  choice: fixtureAdditionChoiceSchema,
  observed: fixtureAdditionPreviewSchema,
});
export const privateAdditionSimulationResult = z.discriminatedUnion("state", [
  z.strictObject({
    mode: z.literal("simulation-only"),
    state: z.literal("simulated"),
    receipt: z.uuidv4(),
    repeated: z.boolean(),
  }),
  z.strictObject({
    mode: z.literal("simulation-only"),
    state: z.enum(["changed", "not-ready", "request-conflict", "capacity"]),
  }),
]);

type Preview = z.infer<typeof fixtureAdditionPreviewSchema>;
type Choice = z.infer<typeof fixtureAdditionChoiceSchema>;
type Outcome = z.infer<typeof privateAdditionSimulationResult>;

const mode = "simulation-only" as const;
const windowMs = 10 * 60 * 1000;
const maxReceipts = 64;

function ready(preview: Preview) {
  return (
    preview.destination.state === "confirmed" &&
    preview.registration.state === "not-observed" &&
    preview.intent?.state === "described"
  );
}

function digest(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** Memory-only rehearsal receipts. No adapter write callback exists. Even
 * repeat requests recheck the currently authorized observations before the
 * previous receipt is disclosed. Previewing alone never enters this store. */
export function createPrivateAdditionSimulation(
  clock = () => performance.now(),
) {
  const receipts = new Map<
    string,
    {
      expiresAt: number;
      fingerprint: string;
      receipt: string;
    }
  >();
  return async (
    scope: string,
    raw: unknown,
    recheck: (choice: Choice) => Promise<Preview | null>,
  ): Promise<Outcome | null> => {
    const input = privateAdditionSimulationRequest.safeParse(raw);
    if (!input.success || !scope || scope.length > 512) return null;
    const { requestId, choice, observed } = input.data;
    let current: Preview | null;
    try {
      current = await recheck(choice);
    } catch {
      return null;
    }
    const reviewed = fixtureAdditionPreviewSchema.safeParse(current);
    if (!reviewed.success) return null;
    const currentPreview = reviewed.data;
    const at = clock();
    if (!Number.isFinite(at) || at < 0) return null;
    for (const [key, current] of receipts) {
      if (current.expiresAt <= at) receipts.delete(key);
    }
    const key = digest([scope, requestId]);
    const fingerprint = digest([choice, observed]);
    const existing = receipts.get(key);
    if (existing && existing.fingerprint !== fingerprint)
      return { mode, state: "request-conflict" };
    if (digest(currentPreview) !== digest(observed))
      return { mode, state: "changed" };
    if (!ready(currentPreview)) return { mode, state: "not-ready" };
    if (existing)
      return {
        mode,
        state: "simulated",
        receipt: existing.receipt,
        repeated: true,
      };
    if (receipts.size >= maxReceipts) return { mode, state: "capacity" };
    const receipt = randomUUID();
    receipts.set(key, { receipt, fingerprint, expiresAt: at + windowMs });
    return { mode, state: "simulated", receipt, repeated: false };
  };
}
