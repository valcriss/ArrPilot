import { z } from "zod";
import {
  fixtureAdditionChoiceSchema,
  fixtureAdditionPreviewSchema,
} from "./fixture-addition-preview.js";

export const maxFixtureEntries = 8;
export const fixtureAdditionBatchChoice = z.strictObject({
  items: z.array(fixtureAdditionChoiceSchema).min(1).max(maxFixtureEntries),
});

const ordinal = z.number().int().min(1).max(maxFixtureEntries);
const fixtureAdditionBatchRow = z.union([
  z.strictObject({
    ordinal,
    state: z.literal("preview"),
    report: fixtureAdditionPreviewSchema,
  }),
  z.strictObject({ ordinal, state: z.enum(["duplicate", "unavailable"]) }),
]);
export const fixtureAdditionBatchResult = z.strictObject({
  mode: z.literal("preview-only"),
  items: z.array(fixtureAdditionBatchRow).min(1).max(maxFixtureEntries),
});

type Choice = z.infer<typeof fixtureAdditionChoiceSchema>;
type Preview = z.infer<typeof fixtureAdditionPreviewSchema>;
type Row = z.infer<typeof fixtureAdditionBatchRow>;

/** Each preparation is independent. Readers must return a final projection
 * that hides evidence if its source was withdrawn anywhere in this batch. */
export function createFixtureAdditionBatchPreview(
  prepare: (
    subject: string,
    choice: Choice,
  ) => Promise<(() => Preview | null) | null>,
  revalidate?: (subject: string, choice: Choice) => Promise<boolean>,
) {
  return async (
    subject: string,
    input: unknown,
  ): Promise<z.infer<typeof fixtureAdditionBatchResult> | null> => {
    const parsed = fixtureAdditionBatchChoice.safeParse(input);
    if (!parsed.success) return null;
    const items = parsed.data.items;
    const keys = items.map(({ source, kind, candidate }) =>
      [source, kind, candidate.service, candidate.id].join(":"),
    );
    const repeated = new Set(
      keys.filter((key, index) => keys.indexOf(key) !== index),
    );
    const finalize: (() => Row)[] = [];
    const rechecks: (() => Promise<void>)[] = [];
    // The local account lease does not admit concurrent read transactions.
    for (const [index, choice] of items.entries()) {
      const ordinal = index + 1;
      const key = keys[index]!;
      if (repeated.has(key)) {
        finalize.push(() => ({ ordinal, state: "duplicate" }));
        continue;
      }
      let provisional: (() => Preview | null) | null;
      try {
        provisional = await prepare(subject, choice);
      } catch {
        provisional = null;
      }
      if (provisional && revalidate)
        rechecks.push(async () => {
          try {
            if (!(await revalidate(subject, choice))) provisional = null;
          } catch {
            provisional = null;
          }
        });
      finalize.push(() => {
        let checked;
        try {
          checked = fixtureAdditionPreviewSchema.safeParse(provisional?.());
        } catch {
          checked = null;
        }
        // Never repeat unverified catalogue details, even if a reader returned them.
        const result = checked?.success ? checked.data : null;
        return result?.destination.source === choice.source &&
          result.destination.kind === choice.kind &&
          result.candidate.service === choice.candidate.service &&
          result.candidate.id === choice.candidate.id
          ? { ordinal, state: "preview", report: result }
          : { ordinal, state: "unavailable" };
      });
    }
    for (const recheck of rechecks) await recheck();
    return {
      mode: "preview-only",
      items: finalize.map((resolve) => resolve()),
    };
  };
}
