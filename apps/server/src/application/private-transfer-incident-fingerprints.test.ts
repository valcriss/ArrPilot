import { expect, test } from "vitest";
import { createTransferIncidentFingerprints } from "./private-transfer-incident-fingerprints.js";
import { projectPrivateQueue } from "./private-arr-queue.js";
const now = new Date("2026-12-28T08:00:00Z");
const base = {
  id: 1,
  movieId: 8,
  downloadId: "PRIVATE-TRANSFER",
  status: "completed",
  trackedDownloadState: "importBlocked",
  trackedDownloadStatus: "error",
  protocol: "torrent",
  added: "2026-12-28T07:00:00Z",
  size: 100,
  sizeleft: 0,
  statusMessages: [],
};
const scope = ["source", "activation", "actor", "version", "revision"];
const raw = (records: unknown[], total = records.length) => ({
  page: 1,
  pageSize: 25,
  totalRecords: total,
  records,
});
function read(
  rows: unknown[],
  secret = Buffer.alloc(32, 7),
  context = scope,
  total = rows.length,
) {
  const value = raw(rows, total);
  return createTransferIncidentFingerprints(secret)(
    "radarr",
    value,
    projectPrivateQueue("Radarr", 1, value, now),
    context,
    new Map(),
  );
}
test("durable transfer condition keys are exact, installation and activation scoped, not queue IDs or titles", () => {
  const a = read([base])!;
  expect(a.rows).toHaveLength(1);
  expect(a.rows[0]?.state).toBe("blocked");
  expect(read([{ ...base, id: 2, title: "another title" }])).toEqual(a);
  expect(read([base], Buffer.alloc(32, 7))).toEqual(a);
  expect(read([base], Buffer.alloc(32, 8))).not.toEqual(a);
  expect(
    read([base], Buffer.alloc(32, 7), [
      ...scope.slice(0, 1),
      "new-activation",
      ...scope.slice(2),
    ]),
  ).not.toEqual(a);
  for (const changed of [
    { ...base, movieId: 9 },
    { ...base, added: "2026-12-28T07:01:00Z" },
    { ...base, downloadId: "different" },
  ])
    expect(read([changed])?.rows[0]?.key).not.toBe(a.rows[0]?.key);
  expect(read([base, { ...base, id: 2 }])?.rows).toEqual([]);
  expect(read([{ ...base, downloadId: undefined }])?.rows).toEqual([]);
  expect(read([{ ...base, added: undefined }])?.rows).toEqual([]);
  expect(
    read(
      Array.from({ length: 25 }, (_, i) => ({
        ...base,
        id: i + 1,
        movieId: i + 1,
      })),
      Buffer.alloc(32, 7),
      scope,
      26,
    ),
  ).toBeUndefined();
  expect(JSON.stringify(a)).not.toContain("PRIVATE");
});
test("Sonarr transfer requires exact episode, maps only eligible stagnation key and hides all raw identities", () => {
  const row = {
    ...base,
    movieId: undefined,
    seriesId: 8,
    episodeId: 3,
    status: "downloading",
    trackedDownloadState: "downloading",
    trackedDownloadStatus: "ok",
    sizeleft: 50,
  };
  const capture = (r: unknown) => {
    const v = raw([r]);
    return createTransferIncidentFingerprints(Buffer.alloc(32, 7))(
      "sonarr",
      v,
      projectPrivateQueue("Sonarr", 1, v, now),
      scope,
      new Map([[1, "a".repeat(64)]]),
    );
  };
  expect(capture(row)?.rows[0]).toMatchObject({
    state: "downloading",
    stagnationKey: "a".repeat(64),
  });
  expect(capture({ ...row, episodeId: undefined })?.rows).toEqual([]);
  expect(capture({ ...row, episodeId: 4 })?.rows[0]?.key).not.toBe(
    capture(row)?.rows[0]?.key,
  );
});
