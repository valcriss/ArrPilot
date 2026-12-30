import { expect, test } from "vitest";
import {
  acceptDiagnostics,
  emptyDiagnosticsState,
  nextDiagnosticsSelection,
  rejectDiagnostics,
  selectDiagnostics,
} from "./diagnostics-model";
const source = "arr-00000000-0000-0000-0000-000000000001",
  other = "arr-00000000-0000-0000-0000-000000000002",
  foreign = "arr-00000000-0000-0000-0000-000000000003",
  observedAtMs = 1798540000000;
const q = { sources: [source, other] };
const finding = {
  code: "possible-stagnation",
  severity: "warning",
  certainty: "possible",
  evidence: "queue",
  observedAtMs: observedAtMs - 1000,
  count: 2,
  thresholdMinutes: 120,
  recommendation: "check-arr-queue",
};
const result = {
  source,
  observedAtMs,
  evidenceState: "partial",
  findings: [finding],
  basis: "stored-observations-only",
  limitations: [
    "no-direct-indexer-or-client-query",
    "no-disk-or-causal-proof",
    "no-search-download-or-write",
  ],
};
const first = { source, state: "observed", result, highestSeverity: "warning" };
const valid = {
  observedAtMs,
  sources: [first, { source: other, state: "unavailable" }],
  observedSources: 1,
  partialSources: 1,
  unavailableSources: 1,
  basis: "two-selected-sources-same-stored-snapshot",
  limitations: ["no-global-or-transfer-total", "no-search-download-or-write"],
};
const select = () => selectDiagnostics(emptyDiagnosticsState(), q);
const accept = (raw: unknown) =>
  acceptDiagnostics(select(), { structuredContent: raw });
test("exact partial pair remains distinct, with possible rather than proven findings", () => {
  const ready = accept(valid);
  expect(ready.status).toBe("ready");
  expect(ready.data).toEqual(valid);
  expect(nextDiagnosticsSelection(ready, "refresh")).toEqual(q);
  const reading = selectDiagnostics(ready, q);
  expect(reading.data).toBeNull();
  expect(nextDiagnosticsSelection(reading, "refresh")).toBeNull();
  expect(
    acceptDiagnostics(reading, { structuredContent: valid }, ready.version),
  ).toBe(reading);
  expect(rejectDiagnostics(reading, ready.version)).toBe(reading);
  const denied = acceptDiagnostics(reading, {
    isError: true,
    structuredContent: valid,
  });
  expect(denied.data).toBeNull();
  expect(denied.status).toBe("unavailable");
  expect(nextDiagnosticsSelection(denied, "refresh")).toEqual(q);
});
test("strict input, exact ordered IDs, counts, severity, times and closed finding values are checked", () => {
  for (const raw of [
    { sources: [source, source] },
    { sources: [source] },
    { ...q, action: "search" },
    {
      sources: Array.from(
        { length: 9 },
        (_, i) => "arr-00000000-0000-0000-0000-" + String(i).padStart(12, "0"),
      ),
    },
  ]) {
    const s = selectDiagnostics(emptyDiagnosticsState(), raw);
    expect(s.selection).toBeNull();
    expect(s.status).toBe("unavailable");
  }
  for (const raw of [
    { ...valid, sources: [first, { source: foreign, state: "unavailable" }] },
    { ...valid, sources: [{ source: other, state: "unavailable" }, first] },
    {
      ...valid,
      sources: [
        { ...first, result: { ...result, source: foreign } },
        { source: other, state: "unavailable" },
      ],
    },
    { ...valid, observedSources: 2 },
    { ...valid, partialSources: 0 },
    { ...valid, unavailableSources: 0 },
    {
      ...valid,
      sources: [
        { ...first, highestSeverity: "information" },
        { source: other, state: "unavailable" },
      ],
    },
    {
      ...valid,
      sources: [
        { ...first, result: { ...result, observedAtMs: observedAtMs + 1 } },
        { source: other, state: "unavailable" },
      ],
    },
    {
      ...valid,
      sources: [
        {
          ...first,
          result: {
            ...result,
            findings: [{ ...finding, observedAtMs: observedAtMs + 1 }],
          },
        },
        { source: other, state: "unavailable" },
      ],
    },
    {
      ...valid,
      sources: [
        {
          ...first,
          result: { ...result, findings: [{ ...finding, code: "<script>" }] },
        },
        { source: other, state: "unavailable" },
      ],
    },
    {
      ...valid,
      sources: [
        {
          ...first,
          result: { ...result, findings: [{ ...finding, count: -1 }] },
        },
        { source: other, state: "unavailable" },
      ],
    },
    {
      ...valid,
      sources: [
        {
          ...first,
          result: { ...result, findings: [{ ...finding, token: "secret" }] },
        },
        { source: other, state: "unavailable" },
      ],
    },
    { ...valid, limitations: [] },
  ])
    expect(accept(raw).status).toBe("unavailable");
});
test("no observed sources or non-structured host outputs cannot impersonate a successful result", () => {
  expect(
    accept({
      ...valid,
      sources: [
        { source, state: "unavailable" },
        { source: other, state: "unavailable" },
      ],
      observedSources: 0,
      unavailableSources: 2,
    }).status,
  ).toBe("unavailable");
  expect(
    acceptDiagnostics(select(), {
      content: [{ type: "text", text: JSON.stringify(valid) }],
    }).status,
  ).toBe("unavailable");
  expect(acceptDiagnostics(select(), null).status).toBe("unavailable");
});

test("expanded source group remains exact, bounded, and clears partial or reordered results", () => {
  const sources = [source, other, foreign];
  const selection = selectDiagnostics(emptyDiagnosticsState(), { sources });
  const expanded = {
    ...valid,
    sources: [...valid.sources, { source: foreign, state: "unavailable" }],
    unavailableSources: 2,
    basis: "selected-sources-same-stored-snapshot",
  };
  const state = acceptDiagnostics(selection, { structuredContent: expanded });
  expect(state.status).toBe("ready");
  expect(nextDiagnosticsSelection(state, "refresh")).toEqual({ sources });
  for (const raw of [
    valid,
    { ...expanded, basis: valid.basis },
    {
      ...expanded,
      sources: [...expanded.sources.slice(0, 2), expanded.sources[1]],
    },
    {
      ...expanded,
      sources: [expanded.sources[2], ...expanded.sources.slice(0, 2)],
    },
    { ...expanded, unavailableSources: 1 },
  ])
    expect(
      acceptDiagnostics(selection, { structuredContent: raw }).status,
    ).toBe("unavailable");
});
