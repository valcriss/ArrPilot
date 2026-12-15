import { expect, test, vi } from "vitest";
import {
  createIsolatedReleasePages,
  isolatedReleasePageRequest,
} from "./isolated-arr-release-pages.js";
import type { IsolatedReleaseTarget } from "./isolated-arr-release-projection.js";

const target = {
  kind: "episode",
  episodeId: 7,
  seriesId: 4,
  seasonNumber: 1,
  episodeNumber: 3,
} satisfies IsolatedReleaseTarget;
const input = isolatedReleasePageRequest.parse({
  source: "sonarr-main",
  target,
});
const evidence = {
  qualityId: null,
  customFormatScore: null,
  sizeBytes: null,
  rejectionCount: null,
};

function fixture() {
  let now = 0;
  let latest = target.episodeId;
  let authorized = true;
  const resolve = vi.fn(async () => ({ ...target, episodeId: latest }));
  const observe = vi.fn(async () => ({
    status: "partial" as const,
    rows: [
      {
        ...evidence,
        rank: 1,
        scope: "episode" as const,
        decision: "approved" as const,
      },
      {
        ...evidence,
        rank: 3,
        scope: "pack" as const,
        decision: "approved" as const,
      },
      {
        ...evidence,
        rank: 4,
        scope: "episode" as const,
        decision: "temporary" as const,
      },
      {
        ...evidence,
        rank: 5,
        scope: "episode" as const,
        decision: "rejected" as const,
      },
    ],
    omitted: 1,
  }));
  return {
    read: createIsolatedReleasePages(() => now),
    access: {
      userId: "owner",
      credential: "web:one",
      scopeRevision: 1,
      allowed: async () => authorized,
    },
    fixture: { resolve, observe },
    advance: () => {
      now += 900_000;
    },
    replace: () => {
      latest++;
    },
    revoke: () => {
      authorized = false;
    },
  };
}

test("filters and pages one native-ordered partial observation without a second search", async () => {
  const x = fixture();
  const first = await x.read({ ...input, pageSize: 1 }, x.access, x.fixture);
  expect(first).toMatchObject({
    status: "partial",
    total: 4,
    omitted: 1,
    rows: [{ rank: 1 }],
  });
  if (first.status === "unavailable") throw new Error("Missing session");
  const read = (filter: typeof input.filter, page = 1) =>
    x.read(
      { ...input, sessionId: first.sessionId, page, pageSize: 1, filter },
      x.access,
      x.fixture,
    );
  expect(await read("all", 2)).toMatchObject({ rows: [{ rank: 3 }] });
  expect(await read("compatible")).toMatchObject({
    total: 1,
    rows: [{ rank: 1 }],
  });
  expect(await read("rejected", 2)).toMatchObject({
    total: 2,
    rows: [{ rank: 5 }],
  });
  expect(await read("pack")).toMatchObject({ rows: [{ rank: 3 }] });
  expect(await read("pack", 4)).toMatchObject({ status: "partial", rows: [] });
  expect(x.fixture.observe).toHaveBeenCalledTimes(1);
});

test("rejects foreign tickets and stale bindings without disclosing rows", async () => {
  const x = fixture();
  const first = await x.read(input, x.access, x.fixture);
  if (first.status === "unavailable") throw new Error("Missing session");
  const next = { ...input, sessionId: first.sessionId };
  const failed = { status: "unavailable" };
  expect(
    await x.read(next, { ...x.access, userId: "other" }, x.fixture),
  ).toEqual(failed);
  expect(
    await x.read(next, { ...x.access, credential: "web:two" }, x.fixture),
  ).toEqual(failed);
  expect(
    await x.read(next, { ...x.access, scopeRevision: 2 }, x.fixture),
  ).toEqual(failed);
  expect(
    await x.read({ ...next, source: "radarr-main" }, x.access, x.fixture),
  ).toEqual(failed);
  expect(x.fixture.resolve).toHaveBeenCalledTimes(1);
  x.replace();
  expect(await x.read(next, x.access, x.fixture)).toEqual(failed);
  x.revoke();
  expect(await x.read(next, x.access, x.fixture)).toEqual(failed);
  expect(x.fixture.observe).toHaveBeenCalledTimes(1);
});

test("limits retained snapshots per user and never extends expiration on read", async () => {
  const x = fixture();
  const opened = await x.read(input, x.access, x.fixture);
  if (opened.status === "unavailable") throw new Error("Missing session");
  for (let i = 0; i < 6; i++) await x.read(input, x.access, x.fixture);
  const old = { ...input, sessionId: opened.sessionId };
  expect(await x.read(old, x.access, x.fixture)).toEqual({
    status: "unavailable",
  });
  const fresh = await x.read(input, x.access, x.fixture);
  if (fresh.status === "unavailable") throw new Error("Missing session");
  const next = { ...input, sessionId: fresh.sessionId };
  expect(await x.read(next, x.access, x.fixture)).toEqual(fresh);
  x.advance();
  expect(await x.read(next, x.access, x.fixture)).toEqual({
    status: "unavailable",
  });
});

test("an empty observation does not attest that the upstream feed is healthy", async () => {
  const x = fixture();
  const result = await x.read(input, x.access, {
    resolve: x.fixture.resolve,
    observe: async () => ({ status: "empty", rows: [], omitted: 0 }),
  });
  expect(result).toMatchObject({
    status: "empty",
    feedHealth: "unverified",
    total: 0,
    rows: [],
  });
});
