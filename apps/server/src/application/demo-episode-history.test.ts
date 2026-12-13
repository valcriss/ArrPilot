import { describe, expect, it } from "vitest";
import {
  demoHistoryWindow,
  projectDemoEpisodeHistory,
} from "./demo-episode-history.js";

const target = {
  source: "sonarr-main",
  tvdbId: 900023,
  seriesId: 23,
  nativeEpisodeId: 2300102,
  candidateId: "candidate-1",
};
const row = { ...target, id: 1, at: demoHistoryWindow.from, event: "failed" };
const envelope = {
  ...demoHistoryWindow,
  source: target.source,
  page: 1,
  pageSize: 25,
  totalRecords: 1,
  records: [row],
};

describe("bounded synthetic episode history", () => {
  it.each(["requested", "imported", "failed"])(
    "reports exact %s evidence",
    (event) => {
      expect(
        projectDemoEpisodeHistory(target, {
          ...envelope,
          records: [{ ...row, event }],
        }),
      ).toBe(event);
    },
  );

  it("does not mistake another episode, series, TVDb ID or result for the chosen one", () => {
    const records = [
      { ...row, id: 1, nativeEpisodeId: 2300103, event: "requested" },
      { ...row, id: 2, seriesId: 21, event: "imported" },
      { ...row, id: 3, tvdbId: 900092, event: "requested" },
      { ...row, id: 4, candidateId: "candidate-2", event: "imported" },
    ];
    expect(
      projectDemoEpisodeHistory(target, {
        ...envelope,
        records,
        totalRecords: records.length,
      }),
    ).toBe("no-match");
    expect(
      projectDemoEpisodeHistory(target, {
        ...envelope,
        records: [],
        totalRecords: 0,
      }),
    ).toBe("no-match");
  });

  it("cannot use a failed event to erase separate evidence of a request or import", () => {
    const records = [row, { ...row, id: 2, event: "requested" }];
    expect(
      projectDemoEpisodeHistory(target, {
        ...envelope,
        records,
        totalRecords: 2,
      }),
    ).toBe("requested");
    expect(
      projectDemoEpisodeHistory(target, {
        ...envelope,
        records: [...records, { ...row, id: 3, event: "imported" }],
        totalRecords: 3,
      }),
    ).toBe("imported");
  });

  it.each([
    null,
    { ...envelope, page: 2 },
    { ...envelope, pageSize: 24 },
    { ...envelope, totalRecords: 2 },
    { ...envelope, totalRecords: 26 },
    { ...envelope, source: "sonarr-east" },
    { ...envelope, before: "2026-12-13T04:00:00.000Z" },
    { ...envelope, records: [row, row], totalRecords: 2 },
    { ...envelope, records: [{ ...row, event: "unknown" }] },
    { ...envelope, records: [{ ...row, source: "sonarr-east" }] },
    { ...envelope, records: [{ ...row, nativeEpisodeId: 0 }] },
    { ...envelope, records: [{ ...row, candidateId: null }] },
    { ...envelope, records: [{ ...row, at: "2026-12-12T23:59:59.999Z" }] },
    { ...envelope, records: [{ ...row, at: demoHistoryWindow.before }] },
  ])("rejects incomplete or unbound evidence (case %#)", (input) => {
    expect(projectDemoEpisodeHistory(target, input)).toBeNull();
  });

  it("refuses an unidentified selection", () => {
    expect(
      projectDemoEpisodeHistory({ ...target, seriesId: 0 }, envelope),
    ).toBeNull();
  });
});
