import { expect, test } from "vitest";
import {
  acceptQueue,
  emptyQueueState,
  nextQueueSelection,
  queueSelectionMeta,
  rejectQueue,
  selectQueue,
} from "./queue-model";
const source = "arr-00000000-0000-0000-0000-000000000001";
const foreign = "arr-00000000-0000-0000-0000-000000000002";
const q = { source, page: 1, filters: { protocol: "torrent" } };
const row = {
  queueId: 1,
  label: "<script>fixture</script>",
  state: "downloading",
  progress: 10,
  sizeBytes: 100,
  remainingBytes: 90,
  telemetry: {
    nativeStatus: "downloading",
    nativeTrackedState: "downloading",
    attention: "ok",
    nativeMessageReported: false,
    protocol: "torrent",
    reportedResolution: 1080,
    addedAt: null,
    estimatedCompletionAt: "2026-12-30T10:00:00Z",
    estimateProvenance: "native",
  },
};
const out = {
  state: "observed",
  kind: "radarr",
  page: 1,
  totalRecords: 26,
  nextPage: 2,
  beyondPageLimit: false,
  observedAt: "2026-12-30T08:00:00Z",
  rows: [row],
  appliedFilters: q.filters,
};
const response = (data: unknown = out, selection: unknown = q) => ({
  structuredContent: data,
  _meta: { [queueSelectionMeta]: selection },
});
test("source-bound queue page preserves exact filters and never asks for comparisons or writes", () => {
  const state = selectQueue(emptyQueueState(), q);
  const ready = acceptQueue(state, response());
  expect(ready.status).toBe("ready");
  expect(ready.data?.rows[0]?.label).toBe(row.label);
  expect(nextQueueSelection(ready, "next")).toEqual({ ...q, page: 2 });
  expect(nextQueueSelection(ready, "previous")).toBeNull();
  const next = selectQueue(ready, nextQueueSelection(ready, "next"));
  expect(next.data).toBeNull();
  expect(acceptQueue(next, response(), ready.version)).toBe(next);
  expect(nextQueueSelection(rejectQueue(next), "refresh")).toEqual({
    ...q,
    page: 2,
  });
});
test("rejects foreign/missing selection metadata, changed filters, invalid pages and errors", () => {
  const state = selectQueue(emptyQueueState(), q);
  for (const bad of [
    response(out, { ...q, source: foreign }),
    response(out, { ...q, page: 2 }),
    response(out, { ...q, filters: {} }),
    { structuredContent: out },
    { ...response(), isError: true },
    response({ ...out, nextPage: 7 }),
    response({ ...out, appliedFilters: { protocol: "usenet" } }),
    response({
      ...out,
      rows: [{ ...row, telemetry: { ...row.telemetry, protocol: "usenet" } }],
    }),
    response({ ...out, rows: [{ ...row, state: "paused" }] }),
    response({
      ...out,
      rows: [
        {
          ...row,
          telemetry: {
            ...row.telemetry,
            estimatedCompletionAt: "2026-12-30T07:00:00Z",
          },
        },
      ],
    }),
    response({ state: "unavailable" }),
    response({ ...out, comparison: {} }),
  ]) {
    const rejected = acceptQueue(state, bad);
    expect(rejected.status).toBe("unavailable");
    expect(rejected.data).toBeNull();
  }
  for (const bad of [
    { ...q, source: "foreign" },
    { ...q, comparison: {} },
    { ...q, page: 101 },
    { ...q, filters: {} },
  ])
    expect(selectQueue(emptyQueueState(), bad).selection).toBeNull();
});
test("a genuinely empty page is different from unavailable and a stale page cannot navigate", () => {
  const s = selectQueue(emptyQueueState(), { source });
  const result = acceptQueue(
    s,
    response(
      {
        state: "observed",
        kind: "sonarr",
        page: 1,
        totalRecords: 0,
        nextPage: null,
        beyondPageLimit: false,
        observedAt: out.observedAt,
        rows: [],
      },
      { source, page: 1 },
    ),
  );
  expect(result.status).toBe("ready");
  expect(result.data?.rows).toEqual([]);
  expect(nextQueueSelection(result, "next")).toBeNull();
  expect(nextQueueSelection(rejectQueue(result), "next")).toBeNull();
});
