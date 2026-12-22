import { expect, test } from "vitest";
import { projectPrivateQueue } from "./private-arr-queue.js";
import { projectPrivateHistory } from "./private-arr-history.js";
import {
  createPrivateTransferLinker,
  validPrivateTransferLinks,
} from "./private-arr-transfer-links.js";
import {
  privateMediaEvidenceOutput,
  projectPrivateMediaEvidence,
} from "./private-arr-media-evidence.js";
const page = (records: unknown[]) => ({
  page: 1,
  pageSize: 25,
  totalRecords: records.length,
  records,
});
const at = new Date("2026-12-22T00:00:00Z");
const movie = { movieId: 8, downloadId: "PRIVATE-Transfer_1" };
const series = { seriesId: 8, episodeId: 9, downloadId: "PRIVATE-Transfer_1" };
function observe(kind: "Sonarr" | "Radarr", q: unknown[], h: unknown[]) {
  const rawQueue = page(q),
    rawHistory = page(h);
  const queue = projectPrivateQueue(kind, 1, rawQueue, at, 8),
    history = projectPrivateHistory(kind, 1, rawHistory, at, 8);
  const linker = createPrivateTransferLinker(kind, 8);
  linker.queue(rawQueue, queue);
  linker.history(rawHistory, history);
  return { queue, history, links: linker.finish(queue, history) };
}
test.each([
  ["Radarr", movie],
  ["Sonarr", series],
] as const)(
  "exact %s native queue/history links do not disclose the identifier",
  (kind, identity) => {
    const { queue, history, links } = observe(
      kind,
      [{ id: 1, ...identity, status: "downloading" }],
      [
        { id: 2, ...identity, eventType: "grabbed" },
        { id: 3, ...identity, eventType: "downloadFolderImported" },
        { id: 4, ...identity, eventType: "downloadFailed" },
        { id: 5, ...identity, eventType: "downloadIgnored" },
        { id: 6, ...identity, eventType: "movieFileDeleted" },
        {
          id: 7,
          ...identity,
          downloadId: "private-transfer_1",
          eventType: "grabbed",
        },
        {
          id: 8,
          ...identity,
          downloadId: null,
          eventType: "grabbed",
          sourceTitle: "SAME",
        },
      ],
    );
    expect(links).toEqual({
      scope: "current-queue-and-history-pages",
      linkableQueueEntries: 1,
      linkableHistoryEvents: 5,
      ambiguousQueueEntries: 0,
      links: [
        { queueId: 1, eventId: 2 },
        { queueId: 1, eventId: 3 },
        { queueId: 1, eventId: 4 },
        { queueId: 1, eventId: 5 },
      ],
    });
    expect(JSON.stringify({ queue, history, links })).not.toMatch(
      /PRIVATE-Transfer|private-transfer_1|SAME/,
    );
    expect(validPrivateTransferLinks(links!, queue, history)).toBe(true);
    const media = projectPrivateMediaEvidence(
      kind,
      8,
      { id: 8, title: "Test", hasFile: false },
      at,
    )!;
    const output = {
      source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
      state: "observed",
      media,
      queue,
      history,
      identity: "same-source-media-only",
      transferCorrelation: "native-page-links",
      nativeTransferLinks: links,
      diskEvidence: "not-checked",
    };
    expect(privateMediaEvidenceOutput.safeParse(output).success).toBe(true);
    for (const falseProof of [
      { ...links, links: [{ queueId: 99, eventId: 2 }] },
      { ...links, links: [{ queueId: 1, eventId: 99 }] },
      { ...links, links: [{ queueId: 1, eventId: 6 }] },
      {
        ...links,
        links: [
          { queueId: 1, eventId: 2 },
          { queueId: 1, eventId: 2 },
        ],
      },
      { ...links, linkableHistoryEvents: 0 },
      { ...links, linkableQueueEntries: 0 },
      { ...links, ambiguousQueueEntries: 1 },
      { ...links, links: [] },
      { ...links, downloadId: "secret" },
    ])
      expect(
        privateMediaEvidenceOutput.safeParse({
          ...output,
          nativeTransferLinks: falseProof,
        }).success,
      ).toBe(false);
    expect(
      privateMediaEvidenceOutput.safeParse({
        ...output,
        transferCorrelation: "not-established",
      }).success,
    ).toBe(false);
    expect(
      privateMediaEvidenceOutput.safeParse({
        ...output,
        state: "partial",
        queue: { state: "unavailable" },
      }).success,
    ).toBe(false);
  },
);
test("same-title, different episode, missing identity, invalid value and ambiguous queue never link", () => {
  const { links } = observe(
    "Sonarr",
    [
      { id: 1, ...series, title: "SAME" },
      { id: 2, ...series, title: "SAME" },
      { id: 3, ...series, episodeId: 10, title: "SAME" },
      { id: 4, ...series, episodeId: null },
      { id: 5, ...series, downloadId: "/private/path" },
      { id: 6, ...series, episodeId: 11, downloadId: "other" },
    ],
    [
      { id: 11, ...series, eventType: "grabbed" },
      { id: 12, ...series, episodeId: 10, eventType: "grabbed" },
      { id: 13, ...series, episodeId: 12, eventType: "grabbed" },
      { id: 14, ...series, episodeId: null, eventType: "grabbed" },
      {
        id: 15,
        ...series,
        episodeId: 11,
        eventType: "grabbed",
        sourceTitle: "SAME",
      },
    ],
  );
  expect(links).toEqual({
    scope: "current-queue-and-history-pages",
    linkableQueueEntries: 4,
    linkableHistoryEvents: 4,
    ambiguousQueueEntries: 2,
    links: [{ queueId: 3, eventId: 12 }],
  });
});
test("unavailable page yields no links; empty pages and mismatched native media never establish absence", () => {
  expect(
    observe(
      "Radarr",
      [{ id: 1, movieId: 99, downloadId: movie.downloadId }],
      [{ id: 2, ...movie, eventType: "grabbed" }],
    ).links,
  ).toBeUndefined();
  expect(
    observe(
      "Sonarr",
      [{ id: 1, ...series }],
      [
        {
          id: 2,
          seriesId: 99,
          episodeId: 9,
          downloadId: series.downloadId,
          eventType: "grabbed",
        },
      ],
    ).links,
  ).toBeUndefined();
  expect(observe("Radarr", [], []).links).toMatchObject({
    linkableQueueEntries: 0,
    linkableHistoryEvents: 0,
    links: [],
  });
});
