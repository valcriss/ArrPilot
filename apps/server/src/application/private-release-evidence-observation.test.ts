import { expect, test } from "vitest";
import { createReleaseEvidenceFingerprints } from "./private-release-evidence-fingerprint.js";
import { projectReleaseEvidenceObservation } from "./private-release-evidence-observation.js";
import { projectPrivateHistory } from "./private-arr-history.js";
const target = {
  kind: "episode" as const,
  seriesId: 8,
  episodeId: 91,
  seasonNumber: 1,
  episodeNumber: 1,
};
const context = {
  actor: "owner",
  source: "arr-11111111-2222-4333-8444-555555555555",
  activationId: "22222222-3333-4444-8555-666666666666",
  operationId: "33333333-4444-4555-8666-777777777777",
  target,
};
const fingerprints = createReleaseEvidenceFingerprints(Buffer.alloc(32, 7));
const stored = fingerprints.fingerprint(context, {
  protocol: "torrent",
  guid: "fiction-private-guid",
  indexer: "Fixture",
  infoHash: "ab".repeat(20),
})!;
const at = "2026-12-24T05:30:00Z",
  windowStart = "2026-12-24T05:28:00Z",
  now = new Date("2026-12-24T05:35:00Z");
const row = (id: number, patch: Record<string, unknown> = {}) => ({
  id,
  seriesId: 8,
  episodeId: 91,
  eventType: "grabbed",
  date: at,
  downloadId: "ab".repeat(20),
  data: { Protocol: "2", Guid: "fiction-private-guid", Indexer: "Fixture" },
  ...patch,
});
function evidence(records: unknown[], total = records.length) {
  const raw = { page: 1, pageSize: 25, totalRecords: total, records };
  return {
    fingerprints,
    stored,
    context,
    history: projectPrivateHistory("Sonarr", 1, raw, now, 8),
    raw,
    windowStart,
  };
}
test("reported release matches are time-bounded and exact target-only; no result proves receipt causality", () => {
  const inputs = evidence([
    row(1),
    row(2, { downloadId: undefined }),
    row(3, { downloadId: "cd".repeat(20) }),
    row(4, {
      downloadId: undefined,
      data: { Protocol: "2", Guid: "other", Indexer: "Fixture" },
    }),
    row(5, {
      downloadId: "cd".repeat(20),
      data: { Protocol: "2", Guid: "other", Indexer: "Fixture" },
    }),
    row(6, { data: {} }),
    row(7, { eventType: "downloadFolderImported" }),
    row(8, { date: "2026-12-24T05:20:00Z" }),
    row(9, { date: undefined }),
    row(10, { date: "2026-12-24T06:00:00Z" }),
  ]);
  const result = projectReleaseEvidenceObservation(inputs);
  expect(result).toEqual({
    state: "observed",
    basis: "reported-result-not-receipt-correlation",
    examinedGrabEvents: 6,
    torrentMatches: 1,
    referenceMatches: 1,
    conflicting: 1,
    unverifiable: 2,
    nonmatching: 1,
  });
  expect(JSON.stringify(result)).not.toContain("fiction-private-guid");
  expect(projectReleaseEvidenceObservation(evidence([]))).toMatchObject({
    state: "observed",
    examinedGrabEvents: 0,
  });
});
test("foreign target, malformed raw page, duplicate identities or changed key/scope fail closed", () => {
  const input = evidence([row(1)]);
  for (const v of [
    { ...input, raw: { records: [] } },
    { ...input, raw: { records: [row(1, { episodeId: 92 })] } },
    { ...input, raw: { records: [{ id: 2 }] } },
    {
      ...input,
      raw: { ...input.raw, records: [row(1, { eventType: "downloadFailed" })] },
    },
    {
      ...input,
      raw: {
        ...input.raw,
        records: [row(1, { date: "2026-12-24T05:34:00Z" })],
      },
    },
    { ...input, raw: { ...input.raw, totalRecords: 9 } },
    { ...input, history: { state: "unavailable" as const } },
    { ...input, windowStart: "wrong" },
    {
      ...input,
      fingerprints: createReleaseEvidenceFingerprints(Buffer.alloc(32, 8)),
    },
    { ...input, context: { ...context, actor: "other" } },
  ])
    expect(projectReleaseEvidenceObservation(v)).toEqual({
      state: "unavailable",
    });
  expect(
    projectReleaseEvidenceObservation(evidence([row(1, { episodeId: 92 })])),
  ).toEqual({ state: "unavailable" });
});

test("only a unique exact positive grab on a complete unambiguous page yields ephemeral transfer identity", () => {
  const transfers: unknown[] = [];
  const onUniqueTransfer = (t: unknown) => transfers.push(t);
  const known = row(1);
  const input = evidence([known]);
  const result = projectReleaseEvidenceObservation({
    ...input,
    onUniqueTransfer,
  });
  expect(result).toMatchObject({ state: "observed", torrentMatches: 1 });
  expect(transfers).toEqual([
    {
      eventId: 1,
      occurredAt: now.toISOString().replace("05:35", "05:30"),
      identity: {
        downloadId: "ab".repeat(20),
        media: { kind: "episode", seriesId: 8, episodeId: 91 },
      },
    },
  ]);
  expect(JSON.stringify(result)).not.toContain("ab".repeat(20));
  transfers.length = 0;
  for (const [rows, total] of [
    [[known, row(2)], 2],
    [[known, row(2, { date: "2026-12-24T05:10:00Z" })], 2],
    [[known, row(2, { date: undefined, downloadId: "other" })], 2],
    [[known, row(2, { data: {} })], 2],
    [[known, row(2, { downloadId: "cd".repeat(20) })], 2],
    [
      [
        known,
        ...Array.from({ length: 24 }, (_, i) =>
          row(i + 2, {
            eventType: "downloadFolderImported",
            downloadId: "other",
          }),
        ),
      ],
      26,
    ],
    [[row(1, { downloadId: undefined })], 1],
    [[row(1, { downloadId: "/not-a-native-id" })], 1],
  ] as [unknown[], number][])
    projectReleaseEvidenceObservation({
      ...evidence(rows, total),
      onUniqueTransfer,
    });
  expect(transfers).toEqual([]);
});
