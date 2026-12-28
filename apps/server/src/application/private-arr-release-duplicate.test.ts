import { expect, test } from "vitest";
import {
  createPreparedDuplicateReader,
  releaseDuplicateKeys,
  duplicateEvidence,
} from "./private-arr-release-duplicate.js";
import { projectPrivateQueue } from "./private-arr-queue.js";
import { projectPrivateHistory } from "./private-arr-history.js";

const film = { kind: "film", movieId: 8, tmdbId: 401 } as const;
const episode = {
  kind: "episode",
  seriesId: 8,
  episodeId: 91,
  seasonNumber: 1,
  episodeNumber: 1,
} as const;
const digest = "aB".repeat(20),
  sensitive = "https://private.invalid/guid?token=hidden";
const candidate = {
  protocol: "torrent",
  infoHash: digest,
  guid: sensitive,
  indexer: "Fictional indexer",
};
const timestamp = new Date("2026-01-01T00:00:00Z");
function page(records: unknown[], total = records.length) {
  return { page: 1, pageSize: 25, totalRecords: total, records };
}
test("confirmed duplicate evidence uses matching torrent hashes and reported historical references, not titles or arbitrary Usenet IDs", () => {
  const keys = releaseDuplicateKeys(film, candidate),
    reader = createPreparedDuplicateReader(film, keys);
  const rawQueue = page([
    {
      id: 1,
      movieId: 8,
      downloadId: digest.toLowerCase(),
      protocol: "torrent",
    },
    { id: 2, movieId: 8, downloadId: digest, protocol: "usenet" },
    {
      id: 3,
      movieId: 8,
      downloadId: "other",
      protocol: "torrent",
      title: "Same title",
    },
  ]);
  const rawHistory = page([
    {
      id: 5,
      movieId: 8,
      eventType: "grabbed",
      downloadId: digest,
      data: { Protocol: "2", Guid: "foreign", Indexer: "Other" },
    },
    {
      id: 6,
      movieId: 8,
      eventType: "grabbed",
      downloadId: "unknown",
      data: { protocol: "2", guid: sensitive, indexer: "Fictional indexer" },
    },
    {
      id: 7,
      movieId: 8,
      eventType: "downloadFolderImported",
      downloadId: digest,
      data: { Protocol: "2", Guid: sensitive, Indexer: "Fictional indexer" },
    },
    {
      id: 8,
      movieId: 8,
      eventType: "grabbed",
      downloadId: digest,
      data: { Protocol: "1", Guid: sensitive, Indexer: "Fictional indexer" },
    },
    {
      id: 9,
      movieId: 8,
      eventType: "grabbed",
      data: {
        Protocol: "2",
        Guid: sensitive,
        guid: "conflict",
        Indexer: "Fictional indexer",
      },
    },
  ]);
  const q = projectPrivateQueue("Radarr", 1, rawQueue, timestamp, 8),
    h = projectPrivateHistory("Radarr", 1, rawHistory, timestamp, 8);
  reader.queue(rawQueue, q);
  reader.history(rawHistory, h);
  const result = reader.finish(q, h);
  expect(result).toMatchObject({
    result: "matching-evidence",
    queue: {
      state: "observed",
      examined: 3,
      matches: [{ rowId: 1, basis: "torrent-hash" }],
    },
    history: {
      state: "observed",
      examined: 5,
      matches: [
        { rowId: 5, basis: "torrent-hash" },
        { rowId: 6, basis: "reported-reference" },
      ],
    },
  });
  expect(JSON.stringify(result)).not.toMatch(
    /private\.invalid|hidden|guid|ab{10}|[a-f0-9]{64}/iu,
  );
  expect(
    duplicateEvidence.safeParse({ ...result, result: "not-proven" }).success,
  ).toBe(false);
});
test("Sonarr isolates the exact episode and treats nonmatching, unavailable and incomplete pages conservatively", () => {
  const reader = createPreparedDuplicateReader(
    episode,
    releaseDuplicateKeys(episode, { ...candidate, protocol: "usenet" }),
  );
  const queue = page([
    {
      id: 1,
      seriesId: 8,
      episodeId: 91,
      downloadId: digest,
      protocol: "usenet",
    },
  ]);
  const history = page([
    {
      id: 2,
      seriesId: 8,
      episodeId: 92,
      eventType: "grabbed",
      data: { Protocol: "1", Guid: sensitive, Indexer: "Fictional indexer" },
    },
    {
      id: 3,
      seriesId: 8,
      episodeId: 91,
      eventType: "grabbed",
      data: { Protocol: "1", Guid: sensitive, Indexer: "Different indexer" },
    },
    {
      id: 4,
      seriesId: 8,
      episodeId: 91,
      eventType: "grabbed",
      data: { Protocol: "1", Guid: sensitive, Indexer: "Fictional indexer" },
    },
  ]);
  const q = projectPrivateQueue("Sonarr", 1, queue, timestamp, 8),
    h = projectPrivateHistory("Sonarr", 1, history, timestamp, 8);
  reader.queue(queue, q);
  reader.history(history, h);
  expect(reader.finish(q, h)).toMatchObject({
    result: "matching-evidence",
    queue: { matches: [] },
    history: { matches: [{ rowId: 4, basis: "reported-reference" }] },
  });
  const noMatch = page(
    Array.from({ length: 25 }, (_, i) => ({
      id: i + 1,
      seriesId: 8,
      episodeId: 92,
      eventType: "grabbed",
    })),
    26,
  );
  const truncated = projectPrivateHistory("Sonarr", 1, noMatch, timestamp, 8);
  reader.history(noMatch, truncated);
  expect(reader.finish({ state: "unavailable" }, truncated)).toMatchObject({
    result: "not-proven",
    queue: { state: "unavailable" },
    history: {
      state: "observed",
      examined: 25,
      totalRecords: 26,
      more: true,
      matches: [],
    },
  });
});

test("the exact episode history marker is valid only for a Sonarr series binding, and does not imply a proven non-duplicate", () => {
  const raw = page([]);
  const q = projectPrivateQueue("Sonarr", 1, raw, timestamp, 8),
    h = projectPrivateHistory("Sonarr", 1, raw, timestamp, 8);
  const evidence = createPreparedDuplicateReader(
    episode,
    releaseDuplicateKeys(episode, candidate),
    true,
  ).finish(q, h);
  expect(evidence).toMatchObject({
    nativeFilter: "series",
    historyFilter: "episode",
    result: "not-proven",
  });
  expect(
    duplicateEvidence.safeParse({ ...evidence, nativeFilter: "movie" }).success,
  ).toBe(false);
  expect(
    duplicateEvidence.safeParse({ ...evidence, historyFilter: "unknown" })
      .success,
  ).toBe(false);
  const filmEvidence = createPreparedDuplicateReader(
    film,
    releaseDuplicateKeys(film, candidate),
    true,
  ).finish(
    projectPrivateQueue("Radarr", 1, raw, timestamp, 8),
    projectPrivateHistory("Radarr", 1, raw, timestamp, 8),
  );
  expect(filmEvidence.historyFilter).toBeUndefined();
});
