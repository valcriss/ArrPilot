import { describe, expect, it } from "vitest";
import { correlateNativeRequestHistory } from "./isolated-arr-history.js";

const source = "isolated-source";
const request = {
  source,
  target: { kind: "episode" as const, seriesId: 7, episodeId: 10 },
  downloadId: "attempt-A",
};
const row = (id: number, eventType: string, downloadId?: string) => ({
  id,
  seriesId: 7,
  episodeId: 10,
  eventType,
  downloadId,
});
const observation = (records: ReturnType<typeof row>[]) => ({
  source,
  payload: { page: 1, pageSize: 25, totalRecords: records.length, records },
});

describe("native history correlation with an accepted request", () => {
  it("does not attribute old imports or unlinked events to this request", () => {
    const result = correlateNativeRequestHistory(
      request,
      observation([
        row(1, "downloadFolderImported", "attempt-B"),
        row(2, "grabbed"),
        row(3, "downloadFailed", "attempt-a"),
      ]),
    );
    expect(result).toEqual({
      status: "not-observed",
      grabRecorded: false,
      importRecorded: false,
      failureRecorded: false,
      fileEvidence: "not-checked",
    });
  });
  it("preserves conflicting exact events without claiming a transfer or a file", () => {
    expect(
      correlateNativeRequestHistory(
        request,
        observation([
          row(1, "grabbed", "attempt-A"),
          row(2, "downloadFolderImported", "attempt-A"),
          row(3, "downloadFailed", "attempt-A"),
        ]),
      ),
    ).toEqual({
      status: "correlated",
      grabRecorded: true,
      importRecorded: true,
      failureRecorded: true,
      fileEvidence: "not-checked",
    });
  });
  it("does not infer an import from a grab", () => {
    expect(
      correlateNativeRequestHistory(
        request,
        observation([row(1, "grabbed", "attempt-A")]),
      ),
    ).toMatchObject({ status: "correlated", importRecorded: false });
  });
  it("rejects foreign source, target or incomplete evidence", () => {
    const exact = observation([row(1, "downloadFolderImported", "attempt-A")]);
    for (const observed of [
      { ...exact, source: "other-source" },
      observation([
        { ...row(1, "grabbed", "attempt-A"), episodeId: 11 } as ReturnType<
          typeof row
        >,
      ]),
      { ...exact, payload: { ...exact.payload, totalRecords: 2 } },
    ]) {
      expect(correlateNativeRequestHistory(request, observed)).toMatchObject({
        status: "unverified",
        importRecorded: false,
      });
    }
  });
  it("applies the same correlation to an exact film", () => {
    const r = correlateNativeRequestHistory(
      { ...request, target: { kind: "film", movieId: 8 } },
      {
        source,
        payload: {
          page: 1,
          pageSize: 25,
          totalRecords: 1,
          records: [
            {
              id: 1,
              movieId: 8,
              eventType: "downloadFolderImported",
              downloadId: "attempt-A",
            },
          ],
        },
      },
    );
    expect(r).toMatchObject({
      status: "correlated",
      grabRecorded: false,
      importRecorded: true,
      fileEvidence: "not-checked",
    });
  });
});
