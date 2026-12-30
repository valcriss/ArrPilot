import { expect, test } from "vitest";
import {
  createPrivateLookupPages,
  validLookupObservationPage,
  matchesLookupPage,
  validLookupPageRequest,
} from "./private-lookup-pagination.js";
const input = {
  source: "source-1",
  query: { mode: "title", title: "Fixture" },
};
const result = {
  state: "observed" as const,
  source: input.source,
  matching: 37,
  conflicting: 2,
  truncated: false,
  candidates: Array.from({ length: 35 }, (_, i) => ({
    id: i + 1,
    title: `Fixture ${i + 1}`,
  })),
};
const owner = ["actor", "scope", "revision"] as const;
test("bounded pages retain order, totals, exact source and reason for omitted candidates", () => {
  const cache = createPrivateLookupPages<
    { id: number; title: string },
    typeof result & {
      pagination?: {
        sessionId: string;
        page: number;
        pageSize: number;
        total: number;
        nextPage: number | null;
      };
    }
  >();
  const first = cache.save(input, ...owner, result)!;
  expect(first.pagination).toMatchObject({
    page: 1,
    pageSize: 10,
    total: 35,
    nextPage: 2,
  });
  expect(first.candidates.map((c) => c.id)).toEqual(
    Array.from({ length: 10 }, (_, i) => i + 1),
  );
  expect(validLookupObservationPage(first)).toBe(true);
  expect(matchesLookupPage(first, input)).toBe(true);
  const q = {
    ...input,
    sessionId: first.pagination!.sessionId,
    page: 4,
    pageSize: 10,
  };
  const last = cache.read(q, ...owner)!;
  expect(last.candidates.map((c) => c.id)).toEqual([31, 32, 33, 34, 35]);
  expect(last.pagination?.nextPage).toBeNull();
  expect(validLookupObservationPage(last)).toBe(true);
  expect(matchesLookupPage(last, q)).toBe(true);
  expect(cache.read({ ...q, page: 5 }, ...owner)).toBeNull();
  expect(cache.read({ ...q, pageSize: 11 }, ...owner)).toBeNull();
  // Caller mutations cannot affect a cached observation.
  first.candidates[0]!.title = "Changed";
  expect(cache.read({ ...q, page: 1 }, ...owner)?.candidates[0]?.title).toBe(
    "Fixture 1",
  );
});
test("session belongs to actor, scope, revision, source and exact query; expiry and clock rollback fail closed", () => {
  let now = 1000;
  const cache = createPrivateLookupPages(() => now);
  const first = cache.save(input, ...owner, result)!;
  const q = {
    ...input,
    sessionId: first.pagination!.sessionId,
    page: 2,
    pageSize: 10,
  };
  expect(cache.read(q, "other", owner[1], owner[2])).toBeNull();
  expect(cache.read(q, owner[0], "other", owner[2])).toBeNull();
  expect(cache.read(q, owner[0], owner[1], "other")).toBeNull();
  expect(cache.read({ ...q, source: "foreign" }, ...owner)).toBeNull();
  expect(
    cache.read({ ...q, query: { mode: "title", title: "Other" } }, ...owner),
  ).toBeNull();
  expect(cache.read({ ...q, sessionId: undefined }, ...owner)).toBeNull();
  expect(cache.save(q, ...owner, result)).toBeNull();
  now += 30 * 60_000 - 1;
  expect(cache.read(q, ...owner)).not.toBeNull();
  now++;
  expect(cache.read(q, ...owner)).toBeNull();
  const second = cache.save(input, ...owner, result)!;
  now--;
  expect(
    cache.read({ ...q, sessionId: second.pagination!.sessionId }, ...owner),
  ).toBeNull();
});
test("invalid/incomplete initial observation, unsupported page, unknown totals, and mismatched response rejected", () => {
  const cache = createPrivateLookupPages();
  expect(cache.save({ ...input, page: 2 }, ...owner, result)).toBeNull();
  expect(validLookupPageRequest({ ...input, page: 2 })).toBe(false);
  expect(validLookupPageRequest({ ...input, sessionId: "id" })).toBe(false);
  expect(
    cache.save(input, ...owner, { ...result, truncated: true }),
  ).toBeNull();
  expect(cache.save(input, ...owner, { ...result, matching: 36 })).toBeNull();
  expect(
    cache.save(input, ...owner, { ...result, source: "foreign" }),
  ).toBeNull();
  const empty = cache.save(input, ...owner, {
    ...result,
    matching: 0,
    conflicting: 0,
    candidates: [],
  })!;
  expect(empty.pagination).toMatchObject({ page: 1, total: 0, nextPage: null });
  expect(
    cache.read(
      { ...input, sessionId: empty.pagination!.sessionId, page: 2 },
      ...owner,
    ),
  ).toBeNull();
  expect(
    matchesLookupPage(
      { state: "unavailable", source: input.source },
      { ...input, sessionId: empty.pagination!.sessionId, page: 1 },
    ),
  ).toBe(false);
  expect(
    validLookupObservationPage({
      ...empty,
      pagination: { ...empty.pagination!, total: 1 },
    }),
  ).toBe(false);
});
test("capacity evicts oldest actor session and oldest global session, no automatic requery", () => {
  const cache = createPrivateLookupPages();
  const old = cache.save(input, ...owner, result)!;
  for (let i = 0; i < 4; i++) cache.save(input, ...owner, result);
  expect(
    cache.read(
      { ...input, sessionId: old.pagination!.sessionId, page: 1 },
      ...owner,
    ),
  ).toBeNull();
  const distinct = cache.save(input, "first", "scope", "rev", result)!;
  for (let i = 0; i < 32; i++)
    cache.save(input, `actor-${i}`, "scope", "rev", result);
  expect(
    cache.read(
      { ...input, sessionId: distinct.pagination!.sessionId, page: 1 },
      "first",
      "scope",
      "rev",
    ),
  ).toBeNull();
});
