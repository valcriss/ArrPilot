import { expect, test } from "vitest";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import {
  createVerifiedPersistentMonitoringRuleReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";
import {
  bindRuleCutoffProfile,
  classifyRuleCutoff,
} from "./monitoring-rule-cutoff.js";
import { projectPrivateQualityProfiles } from "./private-arr-quality-profile.js";
import { projectCurrentFile } from "./private-arr-current-file.js";
import {
  prepareMonitoringRule,
  evaluateMonitoringRule,
  monitoringRuleOperationId,
  nextMonitoringRulePhase,
} from "./monitoring-rule-contract.js";
const source = "arr-11111111-2222-4333-8444-555555555555",
  activationId = "11111111-2222-4333-8444-555555555555",
  writeEpoch = "66666666-7777-4888-8999-aaaaaaaaaaaa",
  revision = "a".repeat(64),
  fence = "b".repeat(64),
  now = Date.parse("2026-12-24T00:00:00Z");
const leaf = (id: number, allowed = true) => ({
  id: 0,
  name: null,
  quality: { id, name: `Quality ${id}` },
  allowed,
  items: [],
});
const profile = {
  id: 2,
  name: "Fixture cutoff",
  cutoff: 1001,
  upgradeAllowed: false,
  items: [
    leaf(19),
    {
      id: 1001,
      name: "1080p group",
      allowed: true,
      quality: null,
      items: [leaf(3), leaf(7, false)],
    },
    leaf(42, false),
  ],
  minFormatScore: 0,
  cutoffFormatScore: 500,
  minUpgradeFormatScore: 3,
  formatItems: [{ id: 0, format: 12, name: "Example format", score: -5 }],
};
const media = { kind: "film" as const, movieId: 81, tmdbId: 420 };
const nativeFile = (id: number, qualityId: number) => ({
  id,
  movieId: 81,
  size: 100,
  quality: {
    quality: {
      id: qualityId,
      name: "Fixture quality",
      source: "Fixture",
      resolution: 1080,
    },
  },
  customFormatScore: 0,
  customFormats: [],
  languages: [],
  mediaInfo: null,
});
test("configured native group order is not numerical ID, resolution, effective cutoff or custom-format target", () => {
  const value = projectPrivateQualityProfiles(
    "Radarr",
    { source, profileId: 2 },
    [profile],
  );
  const p = bindRuleCutoffProfile(value, "radarr", 2);
  if (!p) throw Error("profile");
  const file = (q: number) => projectCurrentFile(media, 99, nativeFile(99, q));
  const pointer = { state: "present" as const, fileId: 99 };
  expect(p.resolved).toBe(true);
  expect(classifyRuleCutoff(p, pointer, file(19))).toBe("not-met");
  expect(classifyRuleCutoff(p, pointer, file(3))).toBe("met"); // custom format 0 < 500 intentionally separate
  expect(classifyRuleCutoff(p, pointer, file(7))).toBe("met"); // native group shares the parent rank and allowed flag
  expect(classifyRuleCutoff(p, pointer, file(42))).toBe("not-met");
  expect(classifyRuleCutoff(p, pointer, file(111))).toBe("unknown");
  expect(classifyRuleCutoff(p, pointer, null)).toBe("unknown");
  expect(classifyRuleCutoff(p, { ...pointer, fileId: 100 }, file(3))).toBe(
    "unknown",
  );
  expect(classifyRuleCutoff(p, { state: "none" }, null)).toBe("not-met");
  expect(classifyRuleCutoff(p, { state: "none" }, file(3))).toBe("unknown");
  expect(classifyRuleCutoff(p, { state: "shared" }, null)).toBe("unknown");
  expect(bindRuleCutoffProfile(value, "sonarr", 2)).toBeNull();
  expect(bindRuleCutoffProfile(value, "radarr", 8)).toBeNull();
  expect(
    bindRuleCutoffProfile({ state: "unavailable" }, "radarr", 2),
  ).toBeNull();
  const changed = bindRuleCutoffProfile(
    projectPrivateQualityProfiles("Radarr", { source, profileId: 2 }, [
      { ...profile, cutoffFormatScore: 600 },
    ]),
    "radarr",
    2,
  );
  expect(changed?.profileRevision).not.toBe(p.profileRevision);
  const invalid = bindRuleCutoffProfile(
    projectPrivateQualityProfiles("Radarr", { source, profileId: 2 }, [
      { ...profile, cutoff: 17 },
    ]),
    "radarr",
    2,
  );
  expect(invalid?.resolved).toBe(false);
  if (invalid)
    expect(classifyRuleCutoff(invalid, pointer, file(3))).toBe("unknown");
});
const binding = { source, activationId, writeEpoch, revision };
function fixture(kind: "radarr" | "sonarr") {
  const host = kind + ".lan",
    baseUrl = "https://" + host + ":9443/arr/",
    address = "10.8.4.2";
  const approval = parsePrivateArrApproval({
    version: 1,
    sources: [
      { draftId: source, baseUrl, address, keySha256: "ab".repeat(32) },
    ],
  });
  const movie = {
    id: 81,
    tmdbId: 420,
    title: "Fixture",
    year: 2020,
    monitored: false,
    qualityProfileId: 2,
    minimumAvailability: "released",
    path: "/fixture/movie",
    rootFolderPath: "/fixture",
    tags: [],
    hasFile: true,
    movieFileId: 99,
  };
  const series = {
    id: 81,
    tvdbId: 420,
    monitored: false,
    monitorNewItems: "none",
    qualityProfileId: 2,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/private",
    seasons: [
      { seasonNumber: 0, monitored: false },
      { seasonNumber: 1, monitored: true },
    ],
    tags: [7],
  };
  const episodes = [
    {
      id: 12,
      tvdbId: 501,
      seriesId: 81,
      seasonNumber: 0,
      episodeNumber: 1,
      monitored: false,
      hasFile: false,
      episodeFileId: 0,
    },
    {
      id: 13,
      tvdbId: 502,
      seriesId: 81,
      seasonNumber: 1,
      episodeNumber: 1,
      monitored: true,
      hasFile: true,
      episodeFileId: 99,
    },
    {
      id: 14,
      tvdbId: 503,
      seriesId: 81,
      seasonNumber: 1,
      episodeNumber: 2,
      monitored: true,
      hasFile: true,
      episodeFileId: 100,
    },
  ];
  const draft = {
    ruleId: "bbbbbbbb-cccc-4ddd-8eee-ffffffffffff",
    creatorId: "owner",
    channel: "web",
    ...binding,
    target:
      kind === "radarr"
        ? { kind: "radarr-movie", nativeMovieId: 81, tmdbId: 420 }
        : { kind: "sonarr-series", seriesId: 81, tvdbId: 420 },
    reviewedAtMs: now,
    startAtMs: now + 60000,
    desiredMonitored: true,
    finalPolicy: {
      kind: "condition",
      condition:
        kind === "radarr"
          ? { kind: "movie-profile-cutoff" }
          : {
              kind: "episode-profile-cutoff",
              positions: [
                { seasonNumber: 1, episodeNumber: 1 },
                { seasonNumber: 1, episodeNumber: 2 },
              ],
              includeSpecials: false,
            },
      pollMs: 900000,
    },
  };
  const files = new Map([
    [99, 19],
    [100, 3],
  ]);
  const changes = {
    profile: false,
    media: false,
    invalidProfile: false,
    wrongFile: false,
    wrongVersion: false,
    unreadable: false,
  };
  let profileReads = 0,
    mediaReads = 0;
  const paths: string[] = [];
  const response = (body: unknown, status = 200) => ({
    status,
    contentType: "application/json",
    body: Buffer.from(JSON.stringify(body)),
  });
  const connect: VerifiedArrConnect = async () => ({
    peer: () => ({
      address,
      port: 9443,
      tls: { authorized: true, identity: host, protocol: "TLSv1.3" },
    }),
    close() {},
    exchange: async (q) => {
      paths.push(q.path);
      if (q.path.endsWith("/system/status"))
        return response({
          appName: kind === "radarr" ? "Radarr" : "Sonarr",
          version: changes.wrongVersion
            ? "999.0.0.0"
            : kind === "radarr"
              ? "7.0.3.10918"
              : "4.0.20.3014",
        });
      if (q.path.endsWith("/qualityprofile")) {
        profileReads++;
        return response([
          {
            ...profile,
            cutoff: changes.invalidProfile ? 88 : profile.cutoff,
            cutoffFormatScore:
              changes.profile && profileReads % 2 === 0 ? 999 : 500,
          },
        ]);
      }
      if (q.path.endsWith("/movie?tmdbId=420")) {
        mediaReads++;
        return response([
          {
            ...movie,
            movieFileId:
              changes.media && mediaReads % 2 === 0 ? 100 : movie.movieFileId,
          },
        ]);
      }
      if (q.path.endsWith("/series/81")) return response(series);
      if (q.path.endsWith("/episode?seriesId=81")) {
        mediaReads++;
        return response(
          episodes.map((e) =>
            changes.media && mediaReads % 2 === 0 && e.id === 13
              ? { ...e, episodeFileId: 101 }
              : e,
          ),
        );
      }
      const match = /(?:moviefile|episodefile)\/([0-9]+)$/.exec(q.path);
      if (match) {
        const id = Number(match[1]);
        if (changes.unreadable) return response({}, 404);
        const file = nativeFile(
          changes.wrongFile ? id + 1 : id,
          files.get(id) ?? 3,
        );
        return response(
          kind === "radarr"
            ? file
            : { ...file, movieId: undefined, seriesId: 81, seasonNumber: 1 },
        );
      }
      throw Error("Unexpected route " + q.path);
    },
  });
  const reader = createVerifiedPersistentMonitoringRuleReader({
    admit: approval.admit,
    connect,
    readKey: async () => Buffer.from("fictional-key"),
  });
  const input = {
    kind: kind === "radarr" ? ("Radarr" as const) : ("Sonarr" as const),
    instanceId: source,
    storedBaseUrl: baseUrl,
    addresses: [address],
  };
  const read = (raw: unknown = draft, canContinue = async () => true) =>
    reader(
      input,
      { signal: new AbortController().signal, canContinue },
      raw,
      fence,
    );
  return { draft, read, paths, movie, series, episodes, files, changes };
}
test("exact movie pointer and profile stable on two reads; missing, below, met and ambiguous distinct", async () => {
  const f = fixture("radarr");
  const a = await f.read();
  expect(a.observation?.condition).toBe("not-satisfied");
  expect(a.qualityTarget).toMatchObject({
    profileId: 2,
    cutoffId: 1001,
    basis: "configured-quality-order",
    customFormatsEvaluated: false,
  });
  expect(f.paths.filter((p) => p.endsWith("/qualityprofile"))).toHaveLength(2);
  expect(f.paths.filter((p) => p.endsWith("/movie?tmdbId=420"))).toHaveLength(
    2,
  );
  f.files.set(99, 3);
  const b = await f.read();
  expect(b.observation?.condition).toBe("satisfied");
  expect(b.observation?.contextDigest).toBe(a.observation?.contextDigest);
  f.movie.hasFile = false;
  f.movie.movieFileId = 0;
  const c = await f.read();
  expect(c.observation?.condition).toBe("not-satisfied");
  expect(c.observation?.contextDigest).toBe(a.observation?.contextDigest);
  f.movie.hasFile = true; // inconsistent pointer, never assume quality or absence
  expect((await f.read()).observation?.condition).toBe("unknown");
  f.movie.movieFileId = 99;
  f.changes.wrongFile = true;
  expect((await f.read()).observation?.condition).toBe("unknown");
  f.changes.wrongFile = false;
  f.changes.unreadable = true;
  expect((await f.read()).observation?.condition).toBe("unknown");
});
test("a profile changed during review, pointer changed, version mismatch or lost source permission fails closed", async () => {
  for (const key of ["profile", "media", "wrongVersion"] as const) {
    const f = fixture("radarr");
    f.changes[key] = true;
    expect((await f.read()).observation).toBeNull();
  }
  const f = fixture("radarr");
  f.changes.invalidProfile = true;
  const invalid = await f.read();
  expect(invalid.observation?.condition).toBe("unknown");
  expect(invalid.qualityTarget).toBeNull();
  expect(
    (
      await f.read({
        ...f.draft,
        source: "arr-66666666-7777-4888-8999-aaaaaaaaaaaa",
      })
    ).observation,
  ).toBeNull();
  expect((await f.read(f.draft, async () => false)).observation).toBeNull();
});
test("Sonarr checks only exact unique selected file IDs, no shared file assumption and no implicit specials", async () => {
  const f = fixture("sonarr");
  const a = await f.read();
  expect(a.observation?.condition).toBe("not-satisfied");
  expect(f.paths.filter((x) => x.includes("/episodefile/"))).toEqual([
    "/arr/api/v3/episodefile/99",
    "/arr/api/v3/episodefile/100",
  ]);
  f.files.set(99, 3);
  const b = await f.read();
  expect(b.observation?.condition).toBe("satisfied");
  expect(b.observation?.contextDigest).toBe(a.observation?.contextDigest);
  f.episodes[2]!.episodeFileId = 99;
  expect((await f.read()).observation?.condition).toBe("unknown");
  f.episodes[2]!.episodeFileId = 0;
  f.episodes[2]!.hasFile = false;
  expect((await f.read()).observation?.condition).toBe("not-satisfied");
  f.changes.media = true;
  expect((await f.read()).observation).toBeNull();
  f.changes.media = false;
  f.episodes.pop();
  expect((await f.read()).observation).toBeNull();
});
test("qualified cutoff proof can transition from not met to met without changing review context or reissuing the start", async () => {
  const f = fixture("radarr"),
    a = await f.read();
  const prepared = prepareMonitoringRule(f.draft, a.observation);
  if (prepared.state !== "review-required") throw Error("review");
  const start = evaluateMonitoringRule(
    prepared.rule,
    { phase: "start", nextCheckMs: f.draft.startAtMs },
    a.observation,
    f.draft.startAtMs,
    "authorized",
  );
  expect(start.state).toBe("ready");
  const next = nextMonitoringRulePhase(
    prepared.rule,
    f.draft.startAtMs,
    monitoringRuleOperationId(prepared.rule, "start"),
  );
  if (next?.state !== "waiting-restore") throw Error("phase");
  const { state: _, ...phase } = next;
  void _;
  f.movie.monitored = true;
  f.files.set(99, 3);
  const b = await f.read();
  expect(
    evaluateMonitoringRule(
      prepared.rule,
      phase,
      b.observation,
      phase.nextCheckMs,
      "authorized",
    ),
  ).toMatchObject({ state: "ready", phase: "restore" });
  f.changes.invalidProfile = true;
  const c = await f.read();
  expect(
    evaluateMonitoringRule(
      prepared.rule,
      phase,
      c.observation,
      phase.nextCheckMs,
      "authorized",
    ),
  ).toEqual({ state: "suspend", reason: "conflicting-context" });
});
