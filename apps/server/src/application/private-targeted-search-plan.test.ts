import { expect, test } from "vitest";
import { createTargetedSearchPlans } from "./private-targeted-search-plan.js";
import {
  attachPrivateWantedSelection,
  attachPrivateWantedTriage,
  matchesPrivateWantedPage,
  privateWantedInput,
  privateWantedOutput,
  projectPrivateWanted,
  wantedQueueCoverage,
  type PrivateWantedOutput,
} from "./private-arr-wanted.js";
import { projectPrivateQueue } from "./private-arr-queue.js";

const source = "arr-12345678-1234-1234-1234-123456789abc";
const at = new Date("2026-12-23T09:00:00Z");
const target = { kind: "film" as const, movieId: 1, tmdbId: 401 };
const other = { kind: "film" as const, movieId: 2, tmdbId: 402 };
const movie = {
  id: 1,
  tmdbId: 401,
  title: "Test",
  monitored: true,
  hasFile: false,
  isAvailable: true,
  qualityProfileId: 7,
};
const page = (records: unknown[], total = records.length) => ({
  page: 1,
  pageSize: 25,
  totalRecords: total,
  records,
});
const prepare = { stage: "prepare" as const };
const context = { actor: "alice", source, revision: "a", scope: "session-a" };
const q = privateWantedInput.parse({
  source,
  mode: "missing",
  triage: true,
  selection: [target],
  targetedSearch: prepare,
});
function capture(
  rows: unknown[] = [movie],
  queue: unknown = page([]),
  query = q,
) {
  const wanted = projectPrivateWanted("Radarr", query, page(rows), at);
  const output = attachPrivateWantedSelection(
    attachPrivateWantedTriage(
      wanted,
      queue,
      projectPrivateQueue("Radarr", 1, queue, at),
    ),
    query.selection!,
  );
  if (output.state !== "observed") throw Error("fixture");
  return { output, coverage: wantedQueueCoverage(output, queue) };
}
function preparedRef(
  p: ReturnType<ReturnType<typeof createTargetedSearchPlans>>,
) {
  if (!p || p.state !== "prepared") throw Error("not prepared");
  return { stage: "confirm" as const, preparationRef: p.preparationRef };
}
function attach(wanted: PrivateWantedOutput, plan: unknown) {
  return privateWantedOutput.safeParse({ ...wanted, targetedSearchPlan: plan });
}
test("a bounded targeted search proposal is a review only, requires explicit scope and re-observed exact identity", () => {
  const { output, coverage } = capture(),
    review = createTargetedSearchPlans();
  const p = review(context, output, coverage, ["none-observed"], prepare);
  expect(p).toMatchObject({
    nativeCommand: "MoviesSearch",
    state: "prepared",
    queueCoverage: "complete-identities",
    execution: "not-authorized",
    globalConflicts: "not-checked",
    personalExclusions: "not-checked",
    items: [
      {
        target,
        qualityProfileId: 7,
        lastSearchAt: null,
        localConflict: "none-observed",
        reasons: [],
      },
    ],
  });
  const result = attach(output, p);
  expect(result.success && matchesPrivateWantedPage(result.data, q)).toBe(true);
  const confirm = preparedRef(p);
  expect(
    review(
      { ...context, scope: "" },
      output,
      coverage,
      ["none-observed"],
      prepare,
    ),
  ).toBeNull();
  for (const mismatch of [
    { scope: "other" },
    { actor: "bob" },
    { source: "other" },
    { revision: "b" },
  ]) {
    expect(
      review(
        { ...context, ...mismatch },
        output,
        coverage,
        ["none-observed"],
        confirm,
      ),
    ).toMatchObject({ state: "expired" });
  }
  const done = review(context, output, coverage, ["none-observed"], confirm);
  expect(done).toMatchObject({
    state: "confirmed-preview",
    execution: "not-authorized",
    preparationRef: confirm.preparationRef,
  });
  expect(review(context, output, coverage, ["none-observed"], confirm)).toEqual(
    done,
  );
  const checked = attach(output, done);
  expect(
    checked.success &&
      matchesPrivateWantedPage(checked.data, { ...q, targetedSearch: confirm }),
  ).toBe(true);
  expect(
    checked.success &&
      matchesPrivateWantedPage(checked.data, {
        ...q,
        targetedSearch: {
          ...confirm,
          preparationRef: "11111111-1111-4111-8111-111111111111",
        },
      }),
  ).toBe(false);
  expect(attach(output, { ...p, execution: "authorized" }).success).toBe(false);
  expect(attach(output, { ...p, nativeCommand: "EpisodeSearch" }).success).toBe(
    false,
  );
});
test("queue coverage and native constraints conservatively block explicit plans", () => {
  const review = createTargetedSearchPlans();
  const cases: {
    rows: unknown[];
    queue: unknown;
    expected: string;
    query?: typeof q;
  }[] = [
    {
      rows: [{ ...movie, tmdbId: 999 }],
      queue: page([]),
      expected: "not-visible",
    },
    {
      rows: [{ ...movie, isAvailable: false }],
      queue: page([]),
      expected: "not-eligible",
    },
    {
      rows: [{ ...movie, qualityProfileId: undefined }],
      queue: page([]),
      expected: "quality-profile-unknown",
    },
    {
      rows: [{ ...movie, lastSearchTime: "2026-12-23T08:30:00Z" }],
      queue: page([]),
      expected: "recent-native-search",
    },
    {
      rows: [{ ...movie, lastSearchTime: "2026-12-24T08:30:00Z" }],
      queue: page([]),
      expected: "native-search-clock-conflict",
    },
    {
      rows: [movie],
      queue: page([{ id: 88, movieId: 1, status: "queued" }]),
      expected: "queue-link",
    },
    {
      rows: [movie],
      queue: page([{ id: 88, status: "queued" }]),
      expected: "queue-incomplete",
    },
    {
      rows: [movie],
      queue: page([{ id: 88, movieId: 2, episodeId: "bad", status: "queued" }]),
      expected: "queue-incomplete",
    },
    {
      rows: [movie],
      queue: page(
        Array.from({ length: 25 }, (_, i) => ({
          id: i + 1,
          movieId: i + 10,
          status: "queued",
        })),
        26,
      ),
      expected: "queue-incomplete",
    },
    { rows: [movie], queue: { bad: true }, expected: "queue-incomplete" },
    {
      rows: [{ ...movie, hasFile: true }],
      queue: page([]),
      query: { ...q, mode: "cutoff" },
      expected: "not-missing",
    },
    {
      rows: [{ ...movie, monitored: false }],
      queue: page([]),
      query: { ...q, monitored: false },
      expected: "not-monitored",
    },
  ];
  for (const c of cases) {
    const { output, coverage } = capture(c.rows, c.queue, c.query ?? q);
    const p = review(context, output, coverage, ["none-observed"], prepare);
    expect(p).toMatchObject({
      state: "blocked",
      items: [{ reasons: expect.arrayContaining([c.expected]) }],
    });
    expect(attach(output, p).success).toBe(true);
    expect(p).not.toHaveProperty("preparationRef");
  }
  const { output, coverage } = capture();
  for (const [conflict, reason] of [
    ["own-unresolved", "own-command-unresolved"],
    ["own-recent", "recent-local-search"],
    ["unavailable", "journal-unavailable"],
  ] as const) {
    expect(
      review(context, output, coverage, [conflict], prepare),
    ).toMatchObject({ state: "blocked", items: [{ reasons: [reason] }] });
  }
});
test("stale, moved, changed profile, changed queue and newly unresolved journal never confirm", () => {
  let time = 0;
  const review = createTargetedSearchPlans(
    () => time,
    () => at.getTime(),
  );
  const original = capture();
  for (const current of [
    capture([{ ...movie, tmdbId: 999 }]),
    capture([{ ...movie, qualityProfileId: 8 }]),
    capture([movie], page([{ id: 99, movieId: 2, status: "queued" }])),
    capture([{ ...movie, lastSearchTime: "2026-12-01T10:00:00Z" }]),
  ]) {
    const ref = preparedRef(
      review(
        context,
        original.output,
        original.coverage,
        ["none-observed"],
        prepare,
      ),
    );
    expect(
      review(context, current.output, current.coverage, ["none-observed"], ref),
    ).toMatchObject({ state: "changed" });
    expect(
      review(
        context,
        original.output,
        original.coverage,
        ["none-observed"],
        ref,
      ),
    ).toMatchObject({ state: "expired" });
  }
  const ref = preparedRef(
    review(
      context,
      original.output,
      original.coverage,
      ["none-observed"],
      prepare,
    ),
  );
  expect(
    review(
      context,
      original.output,
      original.coverage,
      ["own-unresolved"],
      ref,
    ),
  ).toMatchObject({ state: "changed" });
  const timed = preparedRef(
    review(
      context,
      original.output,
      original.coverage,
      ["none-observed"],
      prepare,
    ),
  );
  time = 300000;
  expect(
    review(
      context,
      original.output,
      original.coverage,
      ["none-observed"],
      timed,
    ),
  ).toMatchObject({ state: "expired" });
});
test("exact batch order, duplicate native IDs and missing triage cannot be substituted", () => {
  const query = { ...q, selection: [target, other] },
    two = capture([movie, { ...movie, id: 2, tmdbId: 402 }], page([]), query);
  const flipped = capture([movie, { ...movie, id: 2, tmdbId: 402 }], page([]), {
    ...query,
    selection: [other, target],
  });
  const review = createTargetedSearchPlans();
  const ref = preparedRef(
    review(
      context,
      two.output,
      two.coverage,
      ["none-observed", "none-observed"],
      prepare,
    ),
  );
  expect(
    review(
      context,
      flipped.output,
      flipped.coverage,
      ["none-observed", "none-observed"],
      ref,
    ),
  ).toMatchObject({ state: "changed" });
  for (const payload of [
    { ...q, selection: undefined },
    { ...q, triage: undefined },
    { ...q, sourceTotals: true },
    { ...q, selection: [target, { ...target, tmdbId: 99 }] },
    { ...q, targetedSearch: { stage: "dispatch" } },
  ])
    expect(privateWantedInput.safeParse(payload).success).toBe(false);
});

test("effective personal exclusions and unavailable authorized reads block, and changes invalidate the review", () => {
  const review = createTargetedSearchPlans(),
    { output, coverage } = capture();
  for (const [exclusion, reason] of [
    ["ignored", "personal-excluded"],
    ["deferred", "personal-excluded"],
    ["unavailable", "personal-check-unavailable"],
  ] as const) {
    const plan = review(context, output, coverage, ["none-observed"], prepare, [
      exclusion,
    ]);
    expect(plan).toMatchObject({
      state: "blocked",
      items: [{ personalExclusion: exclusion, reasons: [reason] }],
    });
    expect(attach(output, plan).success).toBe(true);
  }
  const ref = preparedRef(
    review(context, output, coverage, ["none-observed"], prepare, ["none"]),
  );
  expect(
    review(context, output, coverage, ["none-observed"], ref, ["ignored"]),
  ).toMatchObject({ state: "changed" });
  const moved = capture([{ ...movie, tmdbId: 999 }]);
  expect(
    attach(
      moved.output,
      review(
        context,
        moved.output,
        moved.coverage,
        ["none-observed"],
        prepare,
        ["ignored"],
      ),
    ).success,
  ).toBe(false);
});
