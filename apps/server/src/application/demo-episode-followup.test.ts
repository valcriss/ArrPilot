import { describe, expect, it } from "vitest";
import {
  projectDemoEpisodeFollowup,
  unknownDemoEpisodeFollowup,
} from "./demo-episode-followup.js";
import { demoHistoryWindow } from "./demo-episode-history.js";

const target = {
  source: "sonarr-main",
  tvdbId: 900023,
  seriesId: 23,
  nativeEpisodeId: 2300102,
  candidateId: "candidate-1",
  receiptId: "10203040-5060-4080-90a0-010203040506",
};
const file = { status: "checked", record: { ...target, fileId: 1 } };
const noFile = { status: "checked", record: null };
const row = { ...target, id: 1, kind: "accepted", at: demoHistoryWindow.from };
const evidence = (records: unknown[], f: unknown = noFile) => ({
  source: target.source,
  timeline: {
    ...demoHistoryWindow,
    page: 1,
    pageSize: 24,
    totalRecords: records.length,
    records,
  },
  file: f,
});

describe("episode followup observes rather than infers milestones", () => {
  it.each([
    "accepted",
    "queued",
    "transferring",
    "transfer-completed",
    "imported",
    "failed",
  ])("only reports the %s milestone when only it is observed", (kind) => {
    expect(
      projectDemoEpisodeFollowup(target, evidence([{ ...row, kind }])),
    ).toEqual({
      ...demoHistoryWindow,
      timeline: "observed",
      milestones: [kind],
      file: "not-observed",
    });
  });

  it("reports an independent file even with no events or an unavailable timeline", () => {
    expect(
      projectDemoEpisodeFollowup(target, evidence([], file)),
    ).toMatchObject({
      timeline: "observed",
      milestones: [],
      file: "verified",
    });
    expect(
      projectDemoEpisodeFollowup(target, { source: target.source, file }),
    ).toMatchObject({
      timeline: "unknown",
      milestones: [],
      file: "verified",
    });
  });

  it.each([
    { tvdbId: 2 },
    { seriesId: 2 },
    { nativeEpisodeId: 2 },
    { candidateId: "candidate-2" },
    { receiptId: "10203040-5060-4080-90a0-999999999999" },
  ])("ignores another exact binding (%#)", (other) => {
    const data = evidence([{ ...row, ...other }], {
      status: "checked",
      record: { ...file.record, ...other },
    });
    expect(projectDemoEpisodeFollowup(target, data)).toMatchObject({
      timeline: "observed",
      milestones: [],
      file: "not-observed",
    });
  });

  it("rejects foreign source data instead of treating it as absence", () => {
    const data = evidence([{ ...row, source: "sonarr-east" }], {
      status: "checked",
      record: { ...file.record, source: "sonarr-east" },
    });
    expect(projectDemoEpisodeFollowup(target, data)).toEqual(
      unknownDemoEpisodeFollowup,
    );
    expect(
      projectDemoEpisodeFollowup(target, { ...data, source: "sonarr-east" }),
    ).toEqual(unknownDemoEpisodeFollowup);
  });

  it.each([
    { page: 2 },
    { totalRecords: 2 },
    { totalRecords: 25 },
    { totalRecords: 2, records: [row, row] },
    { records: [{ ...row, kind: "mystery" }] },
    { records: [{ ...row, at: "2026-12-12T23:59:59.999Z" }] },
    { records: [{ ...row, at: demoHistoryWindow.before }] },
  ])("does not claim absence on an unusable timeline (%#)", (bad) => {
    const data = evidence([row], { status: "not-checked" });
    Object.assign(data.timeline, bad);
    expect(projectDemoEpisodeFollowup(target, data)).toEqual(
      unknownDemoEpisodeFollowup,
    );
  });

  it("signals conflicts instead of selecting the most optimistic terminal proof", () => {
    const failure = { ...row, kind: "failed" };
    const imported = evidence([failure, { ...row, id: 2, kind: "imported" }]);
    for (const data of [imported, evidence([failure], file)])
      expect(projectDemoEpisodeFollowup(target, data)).toEqual({
        ...unknownDemoEpisodeFollowup,
        timeline: "conflict",
      });
  });

  it("keeps all direct observations distinct and does not rely on input ordering", () => {
    const data = evidence([{ ...row, id: 2, kind: "queued" }, row], {
      status: "not-checked",
    });
    expect(projectDemoEpisodeFollowup(target, data)).toMatchObject({
      timeline: "observed",
      milestones: ["accepted", "queued"],
      file: "unknown",
    });
  });

  it("cannot use malformed bindings, payloads or file proofs", () => {
    for (const invalid of [null, [], {}, 22, { source: target.source }])
      expect(projectDemoEpisodeFollowup(target, invalid)).toEqual(
        unknownDemoEpisodeFollowup,
      );
    expect(
      projectDemoEpisodeFollowup(
        { ...target, nativeEpisodeId: 0 },
        evidence([row], file),
      ),
    ).toEqual(unknownDemoEpisodeFollowup);
    expect(
      projectDemoEpisodeFollowup(
        target,
        evidence([], {
          status: "checked",
          record: { ...file.record, fileId: 0 },
        }),
      ),
    ).toMatchObject({
      timeline: "observed",
      milestones: [],
      file: "unknown",
    });
  });
});
