import { expect, test, vi } from "vitest";
import { demoHistoryWindow } from "./demo-episode-history.js";
import {
  projectDemoFilmFollowup,
  readDemoFilmFollowup,
} from "./demo-film-followup.js";

const target = {
  source: "radarr-main",
  filmId: 21,
  tmdbId: 42,
  candidateId: "candidate-1",
  receiptId: "10203040-5060-4080-90a0-010203040506",
};
const receipt = {
  ...target,
  requestId: "10203040-5060-4080-90a0-010203040505",
  status: "simulated",
  mode: "fixture-only",
  effect: "none",
} as const;
const event = {
  ...target,
  id: 1,
  kind: "imported",
  at: demoHistoryWindow.from,
};
const witness = { status: "checked", record: { ...target, fileId: 77 } };
const evidence = (records: unknown[], file: unknown) => ({
  source: target.source,
  timeline: {
    ...demoHistoryWindow,
    page: 1,
    pageSize: 24,
    totalRecords: records.length,
    records,
  },
  file,
});

test("an import is not a verified file and does not infer previous milestones", () => {
  expect(
    projectDemoFilmFollowup(target, evidence([event], null)),
  ).toMatchObject({
    timeline: "observed",
    milestones: ["imported"],
    file: "unknown",
  });
  expect(projectDemoFilmFollowup(target, evidence([], witness))).toMatchObject({
    timeline: "observed",
    milestones: [],
    file: "verified",
  });
});

test("a recycled film ID or conflicting outcome cannot masquerade as success", () => {
  const different = { ...event, tmdbId: 43 };
  expect(
    projectDemoFilmFollowup(
      target,
      evidence([different], {
        status: "checked",
        record: { ...witness.record, tmdbId: 43 },
      }),
    ),
  ).toMatchObject({ timeline: "unknown", milestones: [], file: "unknown" });
  expect(
    projectDemoFilmFollowup(
      target,
      evidence([event, { ...event, id: 2, kind: "failed" }], witness),
    ),
  ).toMatchObject({ timeline: "conflict", milestones: [], file: "unknown" });
});

test("reads exact evidence only between two successful receipt authorizations", async () => {
  const unavailable = { status: "unavailable" } as const;
  const observe = vi.fn(async () => evidence([event], witness));
  expect(await readDemoFilmFollowup(async () => unavailable, observe)).toEqual(
    unavailable,
  );
  expect(observe).not.toHaveBeenCalled();
  const revoked = vi
    .fn()
    .mockResolvedValueOnce(receipt)
    .mockResolvedValueOnce(unavailable);
  expect(await readDemoFilmFollowup(revoked, observe)).toEqual(unavailable);
  expect(observe).toHaveBeenLastCalledWith(target);
  expect(
    await readDemoFilmFollowup(async () => receipt, observe),
  ).toMatchObject({
    status: "followup",
    effect: "none",
    observation: { file: "verified", milestones: ["imported"] },
  });
});

test("foreign receipts and incomplete timelines do not establish this request's progress", () => {
  const otherReceipt = {
    ...target,
    receiptId: "10203040-5060-4080-90a0-010203040599",
  };
  expect(
    projectDemoFilmFollowup(
      target,
      evidence([{ ...event, ...otherReceipt }], {
        status: "checked",
        record: { ...otherReceipt, fileId: 77 },
      }),
    ),
  ).toMatchObject({
    timeline: "observed",
    milestones: [],
    file: "not-observed",
  });
  const partial = evidence([event], witness);
  partial.timeline.totalRecords++;
  expect(projectDemoFilmFollowup(target, partial)).toMatchObject({
    timeline: "unknown",
    milestones: [],
    file: "verified",
  });
});
