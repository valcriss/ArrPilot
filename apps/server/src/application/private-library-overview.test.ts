import { createPrivateLibrarySearch } from "./private-library-search.js";
import { createPrivateMediaVersions } from "./private-library-versions.js";
import { expect, vi, test } from "vitest";
import {
  createPrivateLibraryOverview,
  privateLibraryOverviewInput,
  privateLibraryOverviewOutput,
  projectLibraryOverview,
  matchesLibraryOverview,
} from "./private-library-overview.js";
import { projectPrivateLibraryStatistics } from "./private-library-statistics.js";
const mocks = vi.hoisted(() => ({
  withActive: vi.fn(),
  status: vi.fn(),
  catalogue: vi.fn(),
  stream: vi.fn(),
  profiles: vi.fn(),
}));
vi.mock("./private-arr-draft-inspection.js", () => ({
  createPrivateRead: () => mocks.withActive,
}));
vi.mock("./verified-arr-status.js", () => ({
  createVerifiedArrStatus: () => mocks.status,
  createVerifiedPrivateWebCatalogue: () => mocks.catalogue,
  createVerifiedRadarrStreamProbe: () => mocks.stream,
  createVerifiedPrivateQualityProfileReader: () => mocks.profiles,
}));
const one = "arr-00000000-0000-0000-0000-000000000001",
  two = "arr-00000000-0000-0000-0000-000000000002",
  now = "2026-12-28T15:00:00.000Z";
const q = privateLibraryOverviewInput.parse({ sources: [one, two] });
function row(
  canonicalId: number | null,
  title: string,
  fileState: "reported" | "none" | "unknown",
  monitored = true,
) {
  return {
    canonicalId,
    title,
    fileState,
    monitored,
    resolution: fileState === "reported" ? (1080 as const) : null,
  };
}
function data(
  source: string,
  kind: "radarr" | "sonarr",
  rows: ReturnType<typeof row>[],
) {
  return {
    source,
    kind,
    observedAt: now,
    rows,
    statistics: projectPrivateLibraryStatistics(
      kind,
      source,
      rows.map((r) => ({
        year: 2026,
        monitored: r.monitored,
        files: r.fileState,
        ...(r.resolution
          ? { reportedResolution: r.resolution, reportedFileBytes: 100 }
          : {}),
      })),
      now,
    ),
  };
}
test("distinct external identity namespaces and source copies; unavailable and missing identity never become a global total", () => {
  const a = data(one, "radarr", [
    row(1, "A", "reported"),
    row(1, "A HD", "none"),
    row(null, "Unknown", "none"),
  ]);
  const b = data(two, "radarr", [
    row(1, "A 4K", "reported"),
    row(2, "B", "none", false),
  ]);
  const r = projectLibraryOverview(q, [a, b], now);
  expect(r).toMatchObject({
    observedCopies: 5,
    knownIdentityCopies: 4,
    unknownIdentityCopies: 1,
    knownDistinctWorks: 2,
    multiSourceDuplicateWorks: 1,
    multiSourceDuplicateCopies: 3,
    partial: false,
    physicalStorageTotal: null,
    total: 2,
    rows: [
      { canonicalId: 1, copyCount: 3, sourceCount: 2 },
      { canonicalId: 2, copyCount: 1 },
    ],
  });
  expect(matchesLibraryOverview(r!, q)).toBe(true);
  expect(
    projectLibraryOverview({ ...q, duplicatesOnly: true }, [a, b], now),
  ).toMatchObject({ total: 1, rows: [{ canonicalId: 1 }] });
  expect(
    projectLibraryOverview(
      q,
      [a, data(two, "sonarr", [row(1, "Series A", "unknown")])],
      now,
    ),
  ).toMatchObject({
    knownDistinctWorks: 2,
    multiSourceDuplicateWorks: 0,
    rows: [
      { kind: "film", canonicalId: 1 },
      { kind: "series", canonicalId: 1 },
    ],
  });
  expect(projectLibraryOverview(q, [a, null], now)).toMatchObject({
    partial: true,
    observedSources: 1,
    observedCopies: 3,
    knownDistinctWorks: 1,
    sources: [{ state: "observed" }, { state: "unavailable" }],
  });
  expect(projectLibraryOverview(q, [null, null], now)).toBeNull();
  expect(projectLibraryOverview(q, [b, a], now)).toBeNull();
  expect(
    privateLibraryOverviewOutput.safeParse({
      ...r,
      physicalStorageTotal: "100",
    }).success,
  ).toBe(false);
  expect(
    privateLibraryOverviewInput.safeParse({ sources: [one, one] }).success,
  ).toBe(false);
});
test("bounded group admission and final revision revalidation; never return stale or unauthorized data", async () => {
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
    readRestriction: async () => new Set([one, two]),
  };
  const revisions = new Map([
    [one, "a"],
    [two, "b"],
  ]);
  mocks.withActive.mockReset().mockImplementation(async (_a, id, _p, fn) => {
    const revision = revisions.get(id);
    if (!revision) return { state: "draft-changed" };
    const value = await fn(
      {},
      { kind: id === one ? "Radarr" : "Sonarr" },
      { canContinue: async () => true },
      revision,
    );
    return value === null
      ? { state: "unavailable" }
      : { state: "available", value };
  });
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.stream.mockReset().mockResolvedValue({
    state: "movies-streamed",
    movies: [
      {
        title: "Film",
        year: 2020,
        canonicalId: 42,
        monitored: true,
        hasFile: true,
        reportedFileBytes: 10,
      },
    ],
  });
  mocks.catalogue.mockReset().mockResolvedValue({
    kind: "sonarr",
    library: {
      series: [
        {
          title: "Series",
          year: 2021,
          canonicalId: 42,
          monitored: false,
          reportedEpisodeFiles: 0,
        },
      ],
    },
  });
  const service = createPrivateLibraryOverview(
    {} as Parameters<typeof createPrivateLibraryOverview>[0],
  );
  expect(await service("member", q, p)).toMatchObject({
    observedSources: 2,
    knownDistinctWorks: 2,
    multiSourceDuplicateWorks: 0,
  });
  expect(mocks.withActive).toHaveBeenCalledTimes(6);
  const before = mocks.withActive.mock.calls.length;
  expect(
    await service("member", q, {
      ...p,
      readRestriction: async () => new Set([one]),
    }),
  ).toBeNull();
  expect(mocks.withActive).toHaveBeenCalledTimes(before);
  mocks.catalogue.mockResolvedValueOnce(null);
  expect(await service("member", q, p)).toMatchObject({
    partial: true,
    observedSources: 1,
    sources: [{ state: "observed" }, { state: "unavailable" }],
  });
  mocks.catalogue.mockImplementationOnce(async () => {
    revisions.set(one, "changed");
    return { kind: "sonarr", library: { series: [] } };
  });
  expect(await service("member", q, p)).toBeNull();
  revisions.set(one, "a");
  let restrictionReads = 0;
  expect(
    await service("member", q, {
      ...p,
      readRestriction: async () =>
        new Set(++restrictionReads === 1 ? [one, two] : [one]),
    }),
  ).toBeNull();
});

test("version comparison uses the same full-group authorization and final revision gate; no foreign paths or inferred bytes", async () => {
  const revisions = new Map([
    [one, "a"],
    [two, "b"],
  ]);
  mocks.withActive.mockReset().mockImplementation(async (_a, id, _p, fn) => {
    const revision = revisions.get(id);
    if (!revision) return { state: "draft-changed" };
    const value = await fn(
      {},
      { kind: id === one ? "Radarr" : "Sonarr" },
      { canContinue: async () => true },
      revision,
    );
    return value === null
      ? { state: "unavailable" }
      : { state: "available", value };
  });
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.stream.mockReset().mockResolvedValue({
    state: "movies-streamed",
    movies: [
      {
        id: 7,
        title: "Exact film",
        year: 2026,
        canonicalId: 42,
        monitored: true,
        hasFile: true,
        reportedResolution: 2160,
        reportedFileBytes: 123,
        nativeAddedAt: now,
        path: "/secret",
      },
    ],
  });
  mocks.catalogue.mockReset().mockResolvedValue({
    kind: "sonarr",
    library: {
      series: [
        {
          id: 7,
          title: "Different namespace",
          year: 2026,
          canonicalId: 42,
          monitored: false,
          reportedEpisodeFiles: 0,
          reportedSeriesBytes: 0,
          path: "/secret",
        },
      ],
    },
  });
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
    readRestriction: async () => new Set([one, two]),
  };
  const read = createPrivateMediaVersions(
    {} as Parameters<typeof createPrivateMediaVersions>[0],
  );
  const input = { sources: [one, two], kind: "film", canonicalId: 42 };
  const film = await read("actor", input, p);
  expect(film).toMatchObject({
    total: 1,
    sources: [
      { state: "observed", matchingCopies: 1 },
      { state: "not-applicable" },
    ],
    rows: [{ source: one, nativeId: 7, resolution: 2160, declaredBytes: 123 }],
  });
  expect(JSON.stringify(film)).not.toContain("/secret");
  const series = await read("actor", { ...input, kind: "series" }, p);
  expect(series).toMatchObject({
    total: 1,
    rows: [
      {
        source: two,
        nativeId: 7,
        declaredBytes: 0,
        declaredEpisodeFiles: 0,
        resolution: null,
      },
    ],
  });
  const before = mocks.withActive.mock.calls.length;
  expect(
    await read("actor", input, {
      ...p,
      readRestriction: async () => new Set([one]),
    }),
  ).toBeNull();
  expect(mocks.withActive).toHaveBeenCalledTimes(before);
  mocks.catalogue.mockImplementationOnce(async () => {
    revisions.set(one, "changed");
    return { kind: "sonarr", library: { series: [] } };
  });
  expect(await read("actor", input, p)).toBeNull();
});

test("configured cutoff requires unchanged native profiles around catalogue and the assigned source-local profile", async () => {
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
    readRestriction: async () => new Set([one]),
  };
  mocks.withActive.mockReset().mockImplementation(async (_a, _s, _p, fn) => {
    const value = await fn(
      {},
      { kind: "Radarr" },
      { canContinue: async () => true },
      "rev",
    );
    return value === null
      ? { state: "unavailable" }
      : { state: "available", value };
  });
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.stream.mockReset().mockResolvedValue({
    state: "movies-streamed",
    movies: [
      {
        id: 7,
        title: "Exact film",
        year: 2026,
        canonicalId: 42,
        monitored: true,
        hasFile: true,
        qualityProfileId: 9,
      },
      {
        id: 8,
        title: "Unassigned",
        year: 2026,
        canonicalId: 43,
        monitored: true,
        hasFile: false,
      },
    ],
  });
  const profiles = {
    state: "observed",
    kind: "radarr",
    profiles: [{ id: 9, name: "HD", upgradeAllowed: true, cutoffId: 4 }],
  };
  mocks.profiles.mockReset().mockResolvedValue(profiles);
  const read = createPrivateLibrarySearch(
    {} as Parameters<typeof createPrivateLibrarySearch>[0],
  );
  const query = { sources: [one], filters: { configuredCutoffId: 4 } };
  expect(await read("actor", query, p)).toMatchObject({
    total: 1,
    partial: true,
    rows: [{ nativeId: 7, qualityProfileId: 9, configuredCutoffId: 4 }],
    sources: [{ matched: 1, unknownFilter: 1 }],
  });
  expect(mocks.profiles).toHaveBeenCalledTimes(2);
  mocks.profiles.mockResolvedValueOnce(profiles).mockResolvedValueOnce({
    ...profiles,
    profiles: [{ ...profiles.profiles[0], cutoffId: 5 }],
  });
  expect(await read("actor", query, p)).toMatchObject({
    total: 0,
    partial: true,
    sources: [{ unknownFilter: 2 }],
  });
  const count = mocks.profiles.mock.calls.length;
  expect(await read("actor", { sources: [one] }, p)).toMatchObject({
    total: 2,
    rows: [{ configuredCutoffId: null }, { configuredCutoffId: null }],
  });
  expect(mocks.profiles).toHaveBeenCalledTimes(count);
  expect(
    await read(
      "actor",
      { sources: [one, two], filters: { configuredCutoffId: 4 } },
      p,
    ),
  ).toBeNull();
  expect(mocks.profiles).toHaveBeenCalledTimes(count);
});

test("catalogue continuation is bound to the exact source stamp and rejects a replaced authority before native observation", async () => {
  let stamp = "initial-role-and-grant-revision";
  mocks.withActive.mockReset().mockImplementation(async (_a, _s, _p, fn) => {
    const value = await fn(
      {},
      { kind: "Radarr" },
      { canContinue: async () => true },
      stamp,
    );
    return value === null
      ? { state: "unavailable" }
      : { state: "available", value };
  });
  mocks.status.mockReset().mockResolvedValue({ state: "reachable" });
  mocks.stream.mockReset().mockResolvedValue({
    state: "movies-streamed",
    movies: [
      {
        id: 7,
        title: "First",
        year: 2026,
        canonicalId: 42,
        monitored: true,
        hasFile: true,
      },
      {
        id: 8,
        title: "Second",
        year: 2026,
        canonicalId: 43,
        monitored: true,
        hasFile: false,
      },
    ],
  });
  const p = {
    signal: new AbortController().signal,
    stillSignedIn: async () => true,
    readRestriction: async () => new Set([one]),
    customRead: {
      sessionDigest: Buffer.alloc(32, 1),
      roleKey: "custom:reader",
      roleRevision: 1,
      assignmentRevision: 1,
      permissions: ["library:read", "quality:read"] as const,
    },
  };
  const read = createPrivateLibrarySearch(
    {} as Parameters<typeof createPrivateLibrarySearch>[0],
  );
  const query = { sources: [one], pageSize: 1 };
  const first = await read("actor", query, p);
  expect(first).toMatchObject({ total: 2, rows: [{ nativeId: 7 }] });
  if (!first?.nextCursor) throw Error("fixture cursor not issued");
  const continuation = { ...query, cursor: first.nextCursor };
  expect(await read("actor", continuation, p)).toMatchObject({
    offset: 1,
    rows: [{ nativeId: 8 }],
  });
  const calls = mocks.status.mock.calls.length;
  stamp = "renamed-or-regranted-source-authority";
  expect(await read("actor", continuation, p)).toBeNull();
  expect(mocks.status.mock.calls.length).toBe(calls);
  stamp = "initial-role-and-grant-revision";
  expect(
    await read("actor", continuation, {
      ...p,
      customRead: { ...p.customRead, sessionDigest: Buffer.alloc(32, 2) },
    }),
  ).toBeNull();
  expect(mocks.status.mock.calls.length).toBe(calls);
});
