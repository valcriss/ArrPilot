import { fixtureTitleSessionPreviewInput } from "./fixture-title-search-sessions.js";
import { z } from "zod";
import { maxFixtureEntries } from "./fixture-addition-batch.js";
import {
  fixtureTitlePreviewResult,
  fixtureTitleSelectedReport,
} from "./fixture-title-discovery-preview.js";

export const fixtureTitleBatchTimeoutMs = 52_000;
export const fixtureTitleBatchInput = z.strictObject({
  items: z.array(fixtureTitleSessionPreviewInput).min(1).max(maxFixtureEntries),
});

const ordinal = z.int().min(1).max(maxFixtureEntries);
const row = z.union([
  z.strictObject({
    ordinal,
    state: z.literal("preview"),
    report: fixtureTitleSelectedReport,
  }),
  z.strictObject({
    ordinal,
    state: z.enum([
      "duplicate",
      "not-visible",
      "unavailable",
      "changed",
      "conflict",
      "expired",
    ]),
  }),
]);
export const fixtureTitleBatchResult = z.strictObject({
  mode: z.literal("preview-only"),
  items: z.array(row).min(1).max(maxFixtureEntries),
});

export type FixtureTitleBatchChoice = z.infer<
  typeof fixtureTitleSessionPreviewInput
>;
type Choice = FixtureTitleBatchChoice;
type Batch = z.infer<typeof fixtureTitleBatchResult>;
type Row = z.infer<typeof row>;
type Provisional = {
  report: unknown;
  stillVisible: () => Promise<boolean>;
};

const sameSelection = (
  report: z.infer<typeof fixtureTitleSelectedReport>,
  choice: Choice,
) =>
  report.source === choice.source &&
  report.kind === choice.kind &&
  report.destination.source === choice.source &&
  report.destination.kind === choice.kind &&
  JSON.stringify(report.candidate) === JSON.stringify(choice.selected) &&
  (report.destination.profile.state !== "confirmed" ||
    JSON.stringify(report.destination.profile.value) ===
      JSON.stringify(choice.profile)) &&
  (report.destination.folder.state !== "confirmed" ||
    JSON.stringify(report.destination.folder.value) ===
      JSON.stringify(choice.folder));

/** Keep choices independent, but recheck each exact draft before exposing
 * earlier observations. Input-only duplicate rows disclose no source state. */
export function createFixtureTitleBatchPreview(
  prepare: (choice: Choice, signal: AbortSignal) => Promise<Provisional | null>,
) {
  return async (input: unknown, signal: AbortSignal): Promise<Batch | null> => {
    const parsed = fixtureTitleBatchInput.safeParse(input);
    if (!parsed.success || signal.aborted) return null;
    const { items } = parsed.data;
    const keys = items.map(({ source, kind, selected }) =>
      JSON.stringify([source, kind, selected.service, selected.id]),
    );
    const seen = new Set<string>();
    const repeated = new Set(
      keys.filter((key) => {
        const wasSeen = seen.has(key);
        seen.add(key);
        return wasSeen;
      }),
    );
    const provisional: Array<{
      row: Row;
      stillVisible?: () => Promise<boolean>;
    }> = [];
    // The local SQLite lease reads serially. Do not mix draft observations
    // or make a partial result look like a transaction.
    for (const [index, choice] of items.entries()) {
      if (signal.aborted) return null;
      const ordinal = index + 1;
      if (repeated.has(keys[index]!)) {
        provisional.push({ row: { ordinal, state: "duplicate" } });
        continue;
      }
      try {
        const value = await prepare(choice, signal);
        const report = fixtureTitlePreviewResult.safeParse(value?.report);
        if (
          !value ||
          !report.success ||
          report.data.source !== choice.source ||
          report.data.kind !== choice.kind
        ) {
          provisional.push({ row: { ordinal, state: "not-visible" } });
          continue;
        }
        const data = report.data;
        provisional.push({
          row:
            data.state === "selected"
              ? sameSelection(data, choice)
                ? { ordinal, state: "preview", report: data }
                : { ordinal, state: "not-visible" }
              : { ordinal, state: data.state },
          stillVisible: value.stillVisible,
        });
      } catch {
        provisional.push({ row: { ordinal, state: "not-visible" } });
      }
    }
    const result: Row[] = [];
    for (const { row, stillVisible } of provisional) {
      if (signal.aborted) return null;
      let visible = true;
      if (stillVisible) {
        try {
          visible = await stillVisible();
        } catch {
          visible = false;
        }
      }
      result.push(
        visible ? row : { ordinal: row.ordinal, state: "not-visible" },
      );
    }
    return signal.aborted ? null : { mode: "preview-only", items: result };
  };
}
