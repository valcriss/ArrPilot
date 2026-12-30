import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import {
  privateSourceDiagnosticsInput,
  privateSourceDiagnosticsOutput,
  projectPrivateSourceDiagnostics,
} from "./private-source-diagnostics.js";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readSourceDiagnosticEvidenceGroup"
>;
const source = privateSourceDiagnosticsInput.shape.source,
  time = z.int().positive().max(8640000000000000);
export const privateSourceDiagnosticsGroupInput = z.strictObject({
  sources: z
    .array(source)
    .min(2)
    .max(8)
    .refine((v) => new Set(v).size === v.length),
});
const rank = z.enum(["information", "warning", "error", "critical"]);
const observed = z.strictObject({
  source,
  state: z.literal("observed"),
  result: privateSourceDiagnosticsOutput,
  highestSeverity: rank,
});
const unavailable = z.strictObject({ source, state: z.literal("unavailable") });
const entry = z.discriminatedUnion("state", [observed, unavailable]);
function highest(result: z.infer<typeof privateSourceDiagnosticsOutput>) {
  let r: z.infer<typeof rank> = "information";
  for (const finding of result.findings)
    if (rank.options.indexOf(finding.severity) > rank.options.indexOf(r))
      r = finding.severity;
  return r;
}
export const privateSourceDiagnosticsGroupOutput = z
  .strictObject({
    observedAtMs: time,
    sources: z.array(entry).min(2).max(8),
    observedSources: z.int().min(1).max(8),
    partialSources: z.int().min(0).max(8),
    unavailableSources: z.int().min(0).max(7),
    basis: z.enum([
      "two-selected-sources-same-stored-snapshot",
      "selected-sources-same-stored-snapshot",
    ]),
    limitations: z.tuple([
      z.literal("no-global-or-transfer-total"),
      z.literal("no-search-download-or-write"),
    ]),
  })
  .refine((v) => {
    const good = v.sources.filter((s) => s.state === "observed");
    return (
      new Set(v.sources.map((s) => s.source)).size === v.sources.length &&
      v.basis ===
        (v.sources.length === 2
          ? "two-selected-sources-same-stored-snapshot"
          : "selected-sources-same-stored-snapshot") &&
      good.length === v.observedSources &&
      v.unavailableSources === v.sources.length - good.length &&
      v.partialSources ===
        good.filter((s) => s.result.evidenceState === "partial").length &&
      good.every(
        (s) =>
          s.result.source === s.source &&
          s.result.observedAtMs === v.observedAtMs &&
          s.highestSeverity === highest(s.result),
      )
    );
  });
export function matchesSourceDiagnosticsGroup(
  result: z.infer<typeof privateSourceDiagnosticsGroupOutput>,
  input: z.infer<typeof privateSourceDiagnosticsGroupInput>,
) {
  return (
    result.sources.length === input.sources.length &&
    result.sources.every((x, i) => x.source === input.sources[i])
  );
}
export function createPrivateSourceDiagnosticsGroup(store: Store) {
  return async (
    actor: string,
    input: unknown,
    p: {
      signal: AbortSignal;
      stillSignedIn: () => Promise<boolean>;
      readRestriction?: () => Promise<ReadonlySet<string> | null>;
    },
  ) => {
    const q = privateSourceDiagnosticsGroupInput.safeParse(input);
    if (!q.success || p.signal.aborted) return null;
    try {
      if (!(await p.stillSignedIn()) || p.signal.aborted) return null;
      const before = p.readRestriction
        ? await p.readRestriction()
        : new Set(q.data.sources);
      const allowed = q.data.sources.filter((s) => before?.has(s));
      if (!allowed.length || p.signal.aborted) return null;
      const snapshot = await store.readSourceDiagnosticEvidenceGroup(
        actor,
        allowed,
      );
      if (
        !snapshot ||
        !time.safeParse(snapshot.observedAtMs).success ||
        Date.now() - snapshot.observedAtMs < 0 ||
        Date.now() - snapshot.observedAtMs > 10000 ||
        !Array.isArray(snapshot.items) ||
        snapshot.items.length > allowed.length ||
        new Set(snapshot.items.map((i) => i.source)).size !==
          snapshot.items.length ||
        snapshot.items.some((i) => !allowed.includes(i.source))
      )
        return null;
      if (p.signal.aborted || !(await p.stillSignedIn()) || p.signal.aborted)
        return null;
      const after = p.readRestriction
        ? await p.readRestriction()
        : new Set(q.data.sources);
      if (p.signal.aborted) return null;
      const sources = q.data.sources.map((s) => {
        const evidence = after?.has(s)
          ? snapshot.items.find((i) => i.source === s)?.evidence
          : null;
        const result = evidence
          ? projectPrivateSourceDiagnostics(
              { source: s },
              evidence,
              snapshot.observedAtMs,
            )
          : null;
        return result
          ? {
              source: s,
              state: "observed" as const,
              result,
              highestSeverity: highest(result),
            }
          : { source: s, state: "unavailable" as const };
      });
      const good = sources.filter((x) => x.state === "observed");
      const out = privateSourceDiagnosticsGroupOutput.safeParse({
        observedAtMs: snapshot.observedAtMs,
        sources,
        observedSources: good.length,
        partialSources: good.filter((s) => s.result.evidenceState === "partial")
          .length,
        unavailableSources: sources.length - good.length,
        basis:
          sources.length === 2
            ? "two-selected-sources-same-stored-snapshot"
            : "selected-sources-same-stored-snapshot",
        limitations: [
          "no-global-or-transfer-total",
          "no-search-download-or-write",
        ],
      });
      return out.success ? out.data : null;
    } catch {
      return null;
    }
  };
}
