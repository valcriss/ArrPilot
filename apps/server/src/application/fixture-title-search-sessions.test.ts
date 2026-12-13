import { expect, test } from "vitest";
import {
  createFixtureTitleSearchSessions,
  fixtureTitlePagedResult,
} from "./fixture-title-search-sessions.js";
import {
  projectFixtureTitleCandidates,
  revalidateFixtureTitle,
} from "./fixture-title-discovery.js";

const source = "sonarr-test";
const kind = "sonarr" as const;
const target = { source, kind };
const query = { ...target, title: "Test" };
const fixture = Array.from({ length: 42 }, (_, i) => ({
  tvdbId: i + 1,
  title: "Test",
  year: 2000,
  seasons: [{ seasonNumber: 1 }],
}));
const projected = projectFixtureTitleCandidates(
  { kind, title: "Test" },
  fixture,
);
if (projected?.state !== "observed") throw new Error("Missing observation");
const data = {
  query,
  candidates: projected.candidates,
  conflicting: projected.conflicting,
  pageSize: 10,
};

test("page selection uses only previously displayed rows and preserves one exact observation", () => {
  const sessions = createFixtureTitleSearchSessions(() => 0);
  const started = fixtureTitlePagedResult.parse(
    sessions.start("owner", "revision-a", data),
  );
  if (started.state !== "observed") throw new Error("Missing session");
  const { searchId } = started;
  expect(started).toMatchObject({ page: 1, pages: 5, total: 42 });
  expect(started.candidates).toHaveLength(10);
  const candidate = data.candidates[40]!;
  expect(
    sessions.canSelect("owner", "revision-a", searchId, query, candidate),
  ).toBe(false);
  expect(
    sessions.page("owner", "revision-a", { ...target, searchId, page: 6 }),
  ).toMatchObject({ state: "no-page" });
  expect(
    sessions.page("owner", "revision-a", { ...target, searchId, page: 5 }),
  ).toMatchObject({
    state: "observed",
    page: 5,
    candidates: [{ id: 41 }, { id: 42 }],
  });
  expect(
    sessions.canSelect("owner", "revision-a", searchId, query, candidate),
  ).toBe(true);
  expect(
    sessions.canSelect("owner", "revision-a", searchId, query, {
      ...candidate,
      year: 2001,
    }),
  ).toBe(false);
  expect(
    sessions.canSelect(
      "owner",
      "revision-a",
      searchId,
      { ...query, title: "Other" },
      candidate,
    ),
  ).toBe(false);
  expect(
    revalidateFixtureTitle({ kind, title: "Test" }, candidate, fixture, true),
  ).toMatchObject({ state: "selected" });
});

test("expiry, changed revision and cross-scope reads never reveal cached titles", () => {
  let at = 0;
  const sessions = createFixtureTitleSearchSessions(() => at);
  const started = sessions.start("owner", "first", data);
  if (started?.state !== "observed") throw new Error("Missing session");
  const request = { ...target, searchId: started.searchId, page: 1 };
  expect(sessions.page("other", "first", request)).toEqual({
    ...target,
    state: "expired",
  });
  expect(
    sessions.page("owner", "first", { ...request, source: "other-source" }),
  ).toEqual({ ...target, source: "other-source", state: "expired" });
  expect(sessions.page("owner", "first", request)).toMatchObject({
    state: "observed",
  });
  at = 30 * 60 * 1000;
  expect(sessions.page("owner", "first", request)).toEqual({
    ...target,
    state: "expired",
  });
  const changed = sessions.start("owner", "first", data);
  if (changed?.state !== "observed") throw new Error("Missing session");
  expect(
    sessions.page("owner", "second", {
      ...request,
      searchId: changed.searchId,
    }),
  ).toEqual({ ...target, state: "expired" });
  expect(
    sessions.page("owner", "first", { ...request, searchId: changed.searchId }),
  ).toEqual({ ...target, state: "expired" });
});

test("rejects foreign identities and oversized pages; expired sessions free capacity", () => {
  let at = 0;
  const sessions = createFixtureTitleSearchSessions(() => at);
  expect(sessions.start("owner", "r", { ...data, pageSize: 31 })).toBeNull();
  expect(
    sessions.start("owner", "r", {
      ...data,
      candidates: [{ ...data.candidates[0], service: "tmdb" }],
    }),
  ).toBeNull();
  for (let i = 0; i < 64; i++)
    expect(
      sessions.start("owner", "r", { ...data, pageSize: 30 }),
    ).toMatchObject({ state: "observed", pageSize: 30 });
  expect(sessions.start("owner", "r", data)).toMatchObject({
    state: "capacity",
  });
  at = 1800000;
  expect(
    sessions.start("owner", "r", { ...data, candidates: [] }),
  ).toMatchObject({ state: "observed", pages: 1, total: 0 });
});

test("exact native IDs distinguish providers and never fall back to text", () => {
  expect(
    projectFixtureTitleCandidates({ kind, title: "TVDB:41" }, fixture),
  ).toMatchObject({ candidates: [{ id: 41 }] });
  expect(
    projectFixtureTitleCandidates(
      { kind, title: "tvdb:41", year: 2001 },
      fixture,
    ),
  ).toMatchObject({ candidates: [] });
  expect(
    projectFixtureTitleCandidates({ kind, title: "tmdb:41" }, fixture),
  ).toBeNull();
  expect(
    projectFixtureTitleCandidates({ kind, title: "tvdb:0" }, fixture),
  ).toBeNull();
  expect(
    projectFixtureTitleCandidates({ kind, title: "tvdb:41abc" }, fixture),
  ).toBeNull();
});
