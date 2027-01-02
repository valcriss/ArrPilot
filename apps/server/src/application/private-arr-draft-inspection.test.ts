import {
  createLocalWebLoginRoutes,
  localPrivateCalendarRehearsalPath,
} from "../http/local-web-login-routes.js";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPrivateAgendaSubscriptionRehearsal } from "./private-agenda-subscription-rehearsal.js";
import { DatabaseSync } from "node:sqlite";
import { createSqlitePrivateAgendaSubscriptionStore } from "../infrastructure/private-agenda-subscription-sqlite.js";
import { createSqliteFixtureRehearsalCatalogue } from "../infrastructure/fixture-rehearsal-catalogue-sqlite.js";
import { expect, test, vi } from "vitest";
import {
  createLocalMcpAdminConsentCatalogue,
  createLocalMcpGroupedCalendar,
  createLocalMcpPrivateArrAddition,
  createLocalMcpPrivateArrFixtureScope,
  createLocalMcpPrivateArrRead,
  createLocalMcpPrivateCataloguePage,
} from "./local-mcp-private-arr.js";
import { createPrivatePersonalMediaPreference } from "./private-personal-media-preference.js";
import { createPrivateArrDraftAddition } from "./private-arr-draft-addition.js";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";

const draftId = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const address = "192.168.10.11";
const identity = "sonarr.fixture.invalid";
const baseUrl = "https://" + identity + "/private/";
const key = "fictitious-key";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId, baseUrl, address, keySha256: "ab".repeat(32) }],
});

function fixture(
  kind: "sonarr" | "radarr" = "sonarr",
  draft = { draftId, baseUrl, identity, address },
) {
  const localApproval =
    draft.draftId === draftId
      ? approval
      : parsePrivateArrApproval({
          version: 1,
          sources: [
            {
              draftId: draft.draftId,
              baseUrl: draft.baseUrl,
              address: draft.address,
              keySha256: "ab".repeat(32),
            },
          ],
        });
  let revision = "a".repeat(64);
  let externalTitle = "Titre privé de recette";
  const issued: Buffer[] = [];
  const close = vi.fn();
  const binding = vi.fn(async () => ({
    kind,
    id: draft.draftId,
    baseUrl: draft.baseUrl,
    revision,
  }));
  const readKey = vi.fn(async () => {
    const material = Buffer.from(key);
    issued.push(material);
    return material;
  });
  const paths: string[] = [];
  const onRead = { callback: () => undefined as void };
  const calendar = { rows: [] as unknown[] };
  const queue = {
    page: 1,
    pageSize: 25,
    totalRecords: 0,
    records: [] as unknown[],
  };
  const history = {
    page: 1,
    pageSize: 25,
    totalRecords: 0,
    records: [] as unknown[],
  };
  const wanted = {
    page: 1,
    pageSize: 25,
    totalRecords: 0,
    records: [] as unknown[],
  };
  const profiles = { rows: [{ id: 5, name: "Profil privé" }] as unknown[] };
  const movies = { rows: [] as unknown[] };
  const releases = { rows: [] as unknown[] };
  const metadataLookup = { rows: [] as unknown[] };
  const episodeOverride = { value: null as unknown[] | null };
  const currentFile = { value: null as unknown };
  const selectedMedia = {
    value: {
      id: 8,
      tmdbId: 401,
      title: "Média fictif",
      hasFile: true,
      movieFileId: undefined as number | undefined,
      statistics: { episodeFileCount: 2 },
      path: "/not-for-display",
    },
  };

  const failure = {
    version: "7.0.3.10918",
    statusCode: 0,
    wrongProduct: false,
    malformedCatalogue: false,
    largeCatalogue: false,
    largeBody: false,
  };
  const connect = vi.fn(async () => ({
    peer: () => ({
      address: draft.address,
      port: 443,
      tls: {
        approved: true,
        authorized: true,
        identity: draft.identity,
        protocol: "TLSv1.3",
      },
    }),
    close,
    async exchange(
      input: {
        path: string;
        authority: string;
        headers: { "X-Api-Key": string };
      },
      maxBytes = 1024 * 1024,
    ) {
      // The real verified TLS channel rejects over-budget reads before sending
      // any HTTP request. Model that invariant here, not only in Docker CI.
      if (
        maxBytes > 1024 * 1024 ||
        maxBytes < 1 ||
        !Number.isSafeInteger(maxBytes)
      )
        throw new Error("fixture bounded read rejected");
      expect(input.authority).toBe(draft.identity);
      expect(input.headers["X-Api-Key"]).toBe(key);
      paths.push(input.path);
      onRead.callback();
      const path = input.path;
      const statusRead = path.endsWith("/status");
      const body = statusRead
        ? {
            appName: failure.wrongProduct
              ? "Unexpected private upstream fixture"
              : kind === "sonarr"
                ? "Sonarr"
                : "Radarr",
            version: failure.version,
          }
        : path.includes("/lookup?")
          ? metadataLookup.rows
          : /\/api\/v3\/(movie|series)\/\d+$/.test(path)
            ? selectedMedia.value
            : /\/api\/v3\/(moviefile|episodefile)\/\d+$/.test(path)
              ? currentFile.value
              : path.includes("/release?")
                ? releases.rows
                : path.includes("/wanted/")
                  ? wanted
                  : path.includes("/history?")
                    ? history
                    : path.includes("/queue?")
                      ? queue
                      : path.includes("/calendar?")
                        ? calendar.rows
                        : path.endsWith("/qualityprofile")
                          ? profiles.rows
                          : path.endsWith("/rootfolder")
                            ? [{ id: 6, path: "/test" }]
                            : kind === "sonarr"
                              ? path.endsWith("/episode?seriesId=8")
                                ? (episodeOverride.value ?? [
                                    {
                                      id: 91,
                                      seriesId: 8,
                                      seasonNumber: 1,
                                      episodeNumber: 1,
                                      hasFile: true,
                                      path: "/not-for-display",
                                    },
                                  ])
                                : [
                                    {
                                      id: 8,
                                      title: externalTitle,
                                      year: 2026,
                                      monitored: true,
                                      tvdbId: 401,
                                    },
                                  ]
                              : movies.rows;
      return {
        status: statusRead && failure.statusCode ? failure.statusCode : 200,
        contentType: "application/json",
        body:
          !statusRead && failure.malformedCatalogue
            ? Buffer.from("private upstream content")
            : !statusRead && failure.largeCatalogue
              ? Buffer.from(
                  JSON.stringify(
                    Array.from({ length: 513 }, (_, i) => ({
                      id: i + 1,
                      title: externalTitle,
                      year: 2026,
                      monitored: true,
                    })),
                  ),
                )
              : !statusRead && failure.largeBody
                ? Buffer.alloc(1024 * 1024 + 1)
                : Buffer.from(JSON.stringify(body)),
      };
    },
  }));
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: vi.fn(async () => true),
  };
  const options = {
    approval: localApproval,
    openEnvelope: () => null,
    connect,
    store: {
      readPrivateArrDraftBinding: binding,
      readApprovedArrDraftKey: readKey,
    },
  };
  return {
    inspect: createPrivateArrDraftInspection(options),
    review: createPrivateArrDraftAddition(options),
    options,
    permission,
    binding,
    readKey,
    connect,
    paths,
    issued,
    close,
    mutate: (nextRevision = "b".repeat(64)) => {
      revision = nextRevision;
      externalTitle = "À ne pas servir";
    },
    onRead,
    calendar,
    queue,
    history,
    wanted,
    profiles,
    movies,
    releases,
    metadataLookup,
    selectedMedia,
    episodeOverride,
    currentFile,
    failure,
  };
}

test("reads only the approved disabled draft on the verified peer", async () => {
  const f = fixture();
  expect(await f.inspect("admin", draftId, f.permission)).toMatchObject({
    state: "available",
    kind: "sonarr",
    version: "7.0.3.10918",
    library: { series: [{ id: 8, title: "Titre privé de recette" }] },
  });
  expect(f.paths).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/series",
  ]);
  expect(f.connect.mock.calls).toHaveLength(2);
  expect(f.issued).toHaveLength(2);
  expect(f.issued.every((copy) => copy.every((byte) => byte === 0))).toBe(true);
  expect(f.close).toHaveBeenCalledTimes(2);
  const radarr = fixture("radarr");
  expect(
    await radarr.inspect("admin", draftId, radarr.permission),
  ).toMatchObject({
    state: "available",
    kind: "radarr",
    library: { movies: [] },
  });
  expect(radarr.paths.at(-1)).toBe("/private/api/v3/movie");
});

test("approved Web reads return only fixed diagnostic codes; no extra requests", async () => {
  for (const [failure, reason, calls] of [
    [{ statusCode: 401 }, "credentials", 1],
    [{ statusCode: 503 }, "connection-unverified", 1],
    [{ wrongProduct: true }, "unexpected-service", 1],
    [{ malformedCatalogue: true }, "catalogue-unreadable", 2],
    [{ largeCatalogue: true }, "catalogue-too-large", 2],
    [{ largeBody: true }, "catalogue-too-large", 2],
  ] as const) {
    const f = fixture();
    Object.assign(f.failure, failure);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    expect(await inspect("admin", draftId, f.permission)).toEqual({
      state: "unavailable",
      reason,
    });
    expect(f.paths).toEqual(
      ["/private/api/v3/system/status", "/private/api/v3/series"].slice(
        0,
        calls,
      ),
    );
    expect(f.issued.every((copy) => copy.every((byte) => byte === 0))).toBe(
      true,
    );
  }
  const f = fixture();
  f.failure.statusCode = 401;
  expect(await f.inspect("admin", draftId, f.permission)).toEqual({
    state: "unavailable",
  });
  const denied = fixture();
  denied.failure.statusCode = 401;
  denied.onRead.callback = denied.mutate;
  expect(
    await createPrivateArrDraftInspection(denied.options, "private-web")(
      "admin",
      draftId,
      denied.permission,
    ),
  ).toEqual({ state: "draft-changed" });
});
test("checks local approval without dialing or fetching a source credential", async () => {
  const f = fixture();
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  expect(
    await inspect.checkApproval("admin", "unlisted", f.permission),
  ).toEqual({ state: "not-approved" });
  expect(f.binding).not.toHaveBeenCalled();
  expect(await inspect.checkApproval("admin", draftId, f.permission)).toEqual({
    state: "approval-matched",
  });
  f.binding.mockImplementationOnce(async () => null as never);
  expect(await inspect.checkApproval("admin", draftId, f.permission)).toEqual({
    state: "draft-changed",
  });
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
});
test("reviews only a fresh matching Web observation without reconnecting to Arr", async () => {
  const f = fixture();
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  const read = await inspect("admin", draftId, f.permission);
  expect(read.state).toBe("available");
  if (read.state !== "available" || !read.observation)
    throw Error("missing proof");
  const rows = [{ draftId, observation: read.observation }];
  f.connect.mockClear();
  f.readKey.mockClear();
  expect(await inspect.reviewObservations("admin", rows, f.permission)).toBe(
    true,
  );
  expect(await inspect.reviewObservations("other", rows, f.permission)).toBe(
    false,
  );
  expect(
    await inspect.reviewObservations("admin", [...rows, ...rows], f.permission),
  ).toBe(false);
  f.permission.stillSignedIn.mockResolvedValue(false);
  expect(await inspect.reviewObservations("admin", rows, f.permission)).toBe(
    false,
  );
  f.permission.stillSignedIn.mockResolvedValue(true);
  const old = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301_000);
  try {
    expect(await inspect.reviewObservations("admin", rows, f.permission)).toBe(
      false,
    );
  } finally {
    old.mockRestore();
  }
  f.mutate();
  expect(await inspect.reviewObservations("admin", rows, f.permission)).toBe(
    false,
  );
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
});

test("binds a private episode lookup to the observed Sonarr series, actor, draft revision and lifetime", async () => {
  const f = fixture();
  const permission = { ...f.permission, selectionScope: "test-session" };
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  const read = await inspect("admin", draftId, permission);
  if (read.state !== "available" || !read.episodeSelections)
    throw Error("missing selection");
  const selection = read.episodeSelections[8]!;
  expect(selection).toMatch(/^\d{13}\.[a-f0-9]{64}$/u);
  f.connect.mockClear();
  expect(
    await inspect.inspectSonarrEpisodes(
      "admin",
      draftId,
      9,
      selection,
      permission,
    ),
  ).toEqual({ state: "selection-invalid" });
  expect(
    await inspect.inspectSonarrEpisodes(
      "other",
      draftId,
      8,
      selection,
      permission,
    ),
  ).toEqual({ state: "selection-invalid" });
  expect(
    await inspect.inspectSonarrEpisodes(
      "admin",
      draftId,
      8,
      read.observation!,
      permission,
    ),
  ).toEqual({ state: "selection-invalid" });
  expect(
    await inspect.inspectSonarrEpisodes("admin", draftId, 8, selection, {
      ...permission,
      selectionScope: "another-session",
    }),
  ).toEqual({ state: "selection-invalid" });
  const old = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301_000);
  try {
    expect(
      await inspect.inspectSonarrEpisodes(
        "admin",
        draftId,
        8,
        selection,
        permission,
      ),
    ).toEqual({ state: "selection-invalid" });
  } finally {
    old.mockRestore();
  }
  expect(f.connect).not.toHaveBeenCalled();
  expect(
    await inspect.inspectSonarrEpisodes(
      "admin",
      draftId,
      8,
      selection,
      permission,
    ),
  ).toEqual({
    state: "available",
    observedAt: expect.any(Number),
    seasonCoverage: [
      {
        seasonNumber: 1,
        total: 1,
        reported: 1,
        noFileAired: 0,
        noFileFuture: 0,
        noFileDateUnknown: 0,
        unknown: 0,
      },
    ],
    episodes: [
      {
        seasonNumber: 1,
        episodeNumber: 1,
        title: null,
        monitored: null,
        hasFile: true,
        airDate: null,
        airDateUtc: null,
      },
    ],
  });
  expect(f.paths.at(-1)).toBe("/private/api/v3/episode?seriesId=8");
  expect(f.connect).toHaveBeenCalledTimes(1);
  f.mutate();
  expect(
    await inspect.inspectSonarrEpisodes(
      "admin",
      draftId,
      8,
      selection,
      permission,
    ),
  ).toEqual({ state: "selection-invalid" });
  expect(f.connect).toHaveBeenCalledTimes(1);
});

test("wrong approval, revoked session or changed draft never exposes a catalogue", async () => {
  const f = fixture();
  expect(await f.inspect("admin", "not-configured", f.permission)).toEqual({
    state: "not-approved",
  });
  expect(f.binding).not.toHaveBeenCalled();
  f.permission.stillSignedIn.mockResolvedValueOnce(false);
  expect(await f.inspect("admin", draftId, f.permission)).toEqual({
    state: "draft-changed",
  });
  expect(f.connect).not.toHaveBeenCalled();
  f.onRead.callback = f.mutate;
  expect(await f.inspect("admin", draftId, f.permission)).toEqual({
    state: "draft-changed",
  });
  expect(f.paths).toEqual(["/private/api/v3/system/status"]);
  expect(f.issued[0]?.every((byte) => byte === 0)).toBe(true);
});

test("an authorized transport deadline never reports a changed approval or returns late data", async () => {
  const actualTimeout = AbortSignal.timeout.bind(AbortSignal);
  for (const change of ["none", "revision", "session", "request"] as const) {
    const f = fixture();
    const localDeadline = new AbortController();
    const request = new AbortController();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms) =>
        ms === 6000 ? localDeadline.signal : actualTimeout(ms),
      );
    try {
      f.onRead.callback = () => {
        localDeadline.abort();
        if (change === "revision") f.mutate();
        if (change === "session")
          f.permission.stillSignedIn.mockResolvedValue(false);
        if (change === "request") request.abort();
      };
      expect(
        await f.inspect("admin", draftId, {
          ...f.permission,
          signal: request.signal,
        }),
      ).toEqual({
        state: change === "none" ? "unavailable" : "draft-changed",
      });
      expect(f.paths).toEqual(["/private/api/v3/system/status"]);
      expect(f.issued[0]?.every((byte) => byte === 0)).toBe(true);
    } finally {
      timeout.mockRestore();
    }
  }
});

const query = { source: draftId, kind: "sonarr" as const };
const selected = {
  ...query,
  profile: { id: 5, name: "Profil privé" },
  folder: { id: 6, path: "/test" },
};
test("rechecks private references and observes only the chosen provider identity", async () => {
  const f = fixture();
  expect(
    await f.review.references(
      "admin",
      { ...query, kind: "radarr" },
      f.permission,
    ),
  ).toBeNull();
  expect(
    await f.review.references("admin", { ...query, address }, f.permission),
  ).toBeNull();
  expect(f.paths).toEqual([]);
  expect(await f.review.references("admin", query, f.permission)).toMatchObject(
    {
      ...query,
      profiles: { state: "available", rows: [selected.profile] },
    },
  );
  expect(
    await f.review.destination(
      "admin",
      { ...selected, extra: true },
      f.permission,
    ),
  ).toBeNull();
  expect(
    await f.review.destination("admin", selected, f.permission),
  ).toMatchObject({
    ...query,
    state: "confirmed",
  });
  expect(
    await f.review.addition(
      "admin",
      { ...selected, candidate: { service: "tmdb", id: 401 } },
      f.permission,
    ),
  ).toBeNull();
  const copy = await f.review.addition(
    "admin",
    {
      ...selected,
      candidate: { service: "tvdb", id: 401 },
    },
    f.permission,
  );
  expect(copy).toMatchObject({
    registration: { state: "existing", nativeId: 8 },
    mode: "preview-only",
  });
  expect(f.paths).toEqual([
    "/private/api/v3/qualityprofile",
    "/private/api/v3/rootfolder",
    "/private/api/v3/qualityprofile",
    "/private/api/v3/rootfolder",
    "/private/api/v3/qualityprofile",
    "/private/api/v3/rootfolder",
    "/private/api/v3/series",
  ]);
  expect(f.issued.every((copy) => copy.every((byte) => byte === 0))).toBe(true);
});

test("discovers neither folder nor copy if the draft changes after the first reference", async () => {
  const f = fixture();
  f.onRead.callback = f.mutate;
  expect(
    await f.review.addition(
      "admin",
      {
        ...selected,
        candidate: { service: "tvdb", id: 401 },
      },
      f.permission,
    ),
  ).toBeNull();
  expect(f.paths).toEqual(["/private/api/v3/qualityprofile"]);
  expect(f.issued).toHaveLength(1);
  expect(f.issued[0]?.every((byte) => byte === 0)).toBe(true);
});

test("a private OAuth preview needs both its exact read consent and the current source right", async () => {
  const f = fixture();
  const auth = {
    token: "fixture-token",
    clientId: "fixture-client",
    scopes: ["library:read"],
    extra: { accountId: "observer", consentId: "fixture-consent" },
  };
  const readConsent = vi.fn(async () => ({
    id: "fixture-consent",
    clientId: "fixture-client",
    accountId: "observer",
    sources: [draftId],
  }));
  const revalidate = vi.fn(async () => auth as typeof auth | null);
  const binding = vi.fn(
    async () =>
      (await f.binding()) as Awaited<ReturnType<typeof f.binding>> | null,
  );
  const options = {
    ...f.options,
    store: {
      readFixtureGrantedDraftBinding: binding,
      readFixtureGrantedDraftKey: f.readKey,
    },
    oauth: { readConsent, revalidate },
  };
  const scope = createLocalMcpPrivateArrFixtureScope(options, [
    "absent",
    draftId,
  ]);
  expect(await scope("observer")).toEqual(new Set([draftId]));
  expect(() => createLocalMcpPrivateArrFixtureScope(options, [])).toThrow();
  expect(f.paths).toEqual([]);
  const review = createLocalMcpPrivateArrAddition(options);
  const read = createLocalMcpPrivateArrRead(options);
  const signal = f.permission.signal;
  const page = createLocalMcpPrivateCataloguePage(options);
  expect(await page(auth, { source: "invalid" }, signal)).toBeNull();
  expect(
    await page({ ...auth, scopes: [] }, { source: draftId }, signal),
  ).toBeNull();
  expect(f.paths).toEqual([]);
  expect(
    await review.options({ ...auth, scopes: [] }, query, signal),
  ).toBeNull();
  expect(
    await review.options(auth, { source: "invalid-id" }, signal),
  ).toBeNull();
  expect(await review.preview(auth, query, signal)).toBeNull();
  expect(
    await review.options(auth, { ...query, source: "different-id" }, signal),
  ).toBeNull();
  expect(f.paths).toEqual([]);
  expect(await read(auth, draftId, signal)).toMatchObject({
    state: "available",
    kind: "sonarr",
  });
  expect(await page(auth, { source: draftId }, signal)).toMatchObject({
    state: "observed",
    kind: "sonarr",
    rows: [{ title: "Titre privé de recette", files: "unknown" }],
  });
  expect(await review.options(auth, query, signal)).toMatchObject({
    source: draftId,
    state: "observed",
    candidates: [{ id: 401 }, { id: 402 }],
  });
  const choice = { ...selected, candidate: { service: "tvdb", id: 401 } };
  expect(await review.preview(auth, choice, signal)).toMatchObject({
    registration: { state: "existing" },
  });
  const lookup = { ...query, title: "titre privé" };
  expect(
    await review.catalogueSearch(auth, { source: "x" }, signal),
  ).toBeNull();
  expect(await review.cataloguePreview(auth, query, signal)).toBeNull();
  const found = await review.catalogueSearch(auth, lookup, signal);
  expect(found).toMatchObject({
    state: "observed",
    rows: [{ canonicalId: 401 }],
  });
  if (found?.state !== "observed") throw new Error("Missing observation");
  const checked = { ...selected, selected: found.rows[0] };
  expect(await review.cataloguePreview(auth, checked, signal)).toMatchObject({
    state: "present",
    destination: { state: "confirmed" },
    copy: { canonicalId: 401 },
  });
  expect(
    await review.catalogueSearch(auth, { ...lookup, kind: "radarr" }, signal),
  ).toMatchObject({ state: "unavailable" });
  const count = f.paths.length;
  binding.mockResolvedValue(null);
  expect(await scope("observer")).toEqual(new Set());
  expect(await review.preview(auth, choice, signal)).toBeNull();
  expect(await read(auth, draftId, signal)).toBeNull();
  expect(await review.catalogueSearch(auth, lookup, signal)).toBeNull();
  expect(await review.cataloguePreview(auth, checked, signal)).toBeNull();

  revalidate.mockResolvedValue(null);
  expect(await review.options(auth, query, signal)).toBeNull();
  expect(f.paths).toHaveLength(count);
});

const batchTitles = [
  { title: "Balises", tvdbId: 555, year: 2020, seasons: [{ seasonNumber: 1 }] },
  { title: "Balises", tvdbId: 556, year: 2021, seasons: [{ seasonNumber: 2 }] },
];
const batchChoice = (
  id: number,
  year: number,
  season: number,
  searchId = "15109fc1-0dd8-4451-b5af-6a83633d520e",
) => ({
  searchId,
  ...selected,
  query: { title: "balises" },
  selected: {
    service: "tvdb",
    id,
    title: "Balises",
    originalTitle: null,
    year,
    seasons: [season],
  },
});
const batchInput = {
  items: [batchChoice(555, 2020, 1), batchChoice(556, 2021, 2)],
};

test("a later fixture row cannot expose an earlier preview from a changed draft revision", async () => {
  const f = fixture();
  expect(f.review.batch).toBeUndefined();
  const lookup = vi.fn(async () => batchTitles);
  const review = createPrivateArrDraftAddition(f.options, lookup);
  const started = await review.discovery?.search(
    "admin",
    { source: draftId, kind: "sonarr", title: "balises" },
    f.permission,
  );
  if (started?.state !== "observed") throw new Error("Missing session");
  lookup
    .mockImplementationOnce(async () => batchTitles)
    .mockImplementationOnce(async () => {
      f.mutate();
      return batchTitles;
    });
  const bound = {
    items: batchInput.items.map((row) => ({
      ...row,
      searchId: started.searchId,
    })),
  };
  expect(await review.batch?.("admin", bound, f.permission)).toEqual({
    mode: "preview-only",
    items: [
      { ordinal: 1, state: "not-visible" },
      { ordinal: 2, state: "not-visible" },
    ],
  });
  expect(lookup).toHaveBeenCalledTimes(3);
  expect(f.paths).toEqual([
    "/private/api/v3/qualityprofile",
    "/private/api/v3/rootfolder",
    "/private/api/v3/series",
  ]);
  expect(
    await review.batch?.(
      "admin",
      { items: [{ ...batchInput.items[0]!, source: "other-source" }] },
      f.permission,
    ),
  ).toMatchObject({ items: [{ state: "not-visible" }] });
  expect(lookup).toHaveBeenCalledTimes(3);
});

test("MCP batch returns no detail after consent removal and does not attach without fixtures", async () => {
  const f = fixture();
  const auth = {
    token: "fixture-token",
    clientId: "fixture-client",
    scopes: ["library:read"],
    extra: { accountId: "observer", consentId: "fixture-consent" },
  };
  const options = {
    ...f.options,
    store: {
      readFixtureGrantedDraftBinding: f.binding,
      readFixtureGrantedDraftKey: f.readKey,
    },
    oauth: {
      revalidate: vi.fn(async () => auth as typeof auth | null),
      readConsent: vi.fn(async () => ({
        id: "fixture-consent",
        clientId: "fixture-client",
        accountId: "observer",
        sources: [draftId],
      })),
    },
  };
  expect(createLocalMcpPrivateArrAddition(options).discovery).toBeUndefined();
  const lookup = vi.fn(async () => batchTitles);
  const review = createLocalMcpPrivateArrAddition(options, lookup);
  const { signal } = f.permission;
  expect(await review.discovery?.batch(auth, { items: [] }, signal)).toBeNull();
  expect(
    await review.discovery?.batch({ ...auth, scopes: [] }, batchInput, signal),
  ).toBeNull();
  expect(lookup).not.toHaveBeenCalled();
  const started = await review.discovery?.search(
    auth,
    { source: draftId, kind: "sonarr", title: "balises" },
    signal,
  );
  if (started?.state !== "observed") throw new Error("Missing session");
  const bound = {
    items: batchInput.items.map((row) => ({
      ...row,
      searchId: started.searchId,
    })),
  };
  expect(await review.discovery?.batch(auth, bound, signal)).toMatchObject({
    items: [{ state: "preview" }, { state: "preview" }],
  });
  options.oauth.readConsent.mockResolvedValue({
    id: "fixture-consent",
    clientId: "fixture-client",
    accountId: "observer",
    sources: [],
  });
  expect(await review.discovery?.batch(auth, bound, signal)).toEqual({
    mode: "preview-only",
    items: [
      { ordinal: 1, state: "not-visible" },
      { ordinal: 2, state: "not-visible" },
    ],
  });
  expect(lookup).toHaveBeenCalledTimes(3);
  options.oauth.revalidate.mockRejectedValue(new Error("Revoked"));
  expect(await review.discovery?.batch(auth, bound, signal)).toBeNull();
});

test("prepares on a separately approved target and rechecks its binding in Web and MCP", async () => {
  const f = fixture();
  const target = "arr-fcfbfb77-37f3-4533-89e9-b7c996d1ddd2";
  const targetUrl = "https://" + identity + "/other-private/";
  const approvals = parsePrivateArrApproval({
    version: 1,
    sources: [
      { draftId, baseUrl, address, keySha256: "ab".repeat(32) },
      {
        draftId: target,
        baseUrl: targetUrl,
        address,
        keySha256: "ab".repeat(32),
      },
    ],
  });
  let targetRevision = "revision-a";
  let canSeeTarget = true;
  let targetKind = "sonarr" as "sonarr" | "radarr";
  const options = {
    ...f.options,
    approval: approvals,
    store: {
      readPrivateArrDraftBinding: async (_actor: unknown, id: unknown) => {
        if (id === draftId) return f.binding();
        if (id !== target || !canSeeTarget) return null;
        return {
          id,
          kind: targetKind,
          baseUrl: targetUrl,
          revision: targetRevision,
        };
      },
      readApprovedArrDraftKey: f.readKey,
    },
  };
  const lookup = vi.fn(async () => batchTitles);
  const review = createPrivateArrDraftAddition(options, lookup).discovery;
  if (!review) throw new Error("Missing test capability");
  const sourceInput = { source: draftId, kind: "sonarr", title: "balises" };
  const started = await review.search("admin", sourceInput, f.permission);
  if (started?.state !== "observed") throw new Error("Missing test selection");
  const raw = {
    source: draftId,
    kind: "sonarr",
    target,
    query: { title: "balises" },
    selected: started.candidates[0]!,
    searchId: started.searchId,
  };
  expect(await review.destination("admin", {}, f.permission)).toBeNull();
  expect(
    await review.destination(
      "admin",
      raw,
      f.permission,
      "admin",
      async () => false,
    ),
  ).toBeNull();
  expect(f.paths).toEqual([]);
  const compared = await review.presence(
    "admin",
    { ...raw, target: undefined, targets: [target] },
    f.permission,
  );
  expect(compared).toBeNull();
  const { target: omitTarget, ...anchor } = raw;
  expect(omitTarget).toBe(target);
  expect(
    await review.presence(
      "admin",
      { ...anchor, targets: [target] },
      f.permission,
    ),
  ).toMatchObject({
    items: [{ source: target, presence: { state: "not-observed" } }],
  });
  f.paths.length = 0;
  const seen = await review.destination("admin", raw, f.permission);
  if (seen?.state !== "references")
    throw new Error("Missing observed destination");
  expect(seen).toMatchObject({ target, references: { source: target } });
  expect(f.paths).toEqual([
    "/other-private/api/v3/series",
    "/other-private/api/v3/qualityprofile",
    "/other-private/api/v3/rootfolder",
  ]);
  const choice = {
    proof: seen.proof,
    profile: { id: 5, name: "Profil privé" },
    folder: { id: 6, path: "/test" },
  };
  expect(
    await review.destination("admin", { ...raw, choice }, f.permission),
  ).toMatchObject({
    state: "preview",
    destination: { state: "confirmed", source: target },
  });
  targetRevision = "revision-b";
  expect(
    await review.destination("admin", { ...raw, choice }, f.permission),
  ).toEqual({
    source: draftId,
    kind: "sonarr",
    state: "target-changed",
  });
  const calls = f.paths.length;
  targetKind = "radarr";
  expect(await review.destination("admin", raw, f.permission)).toBeNull();
  expect(f.paths).toHaveLength(calls);
  targetKind = "sonarr";
  f.onRead.callback = () => {
    canSeeTarget = false;
  };
  expect(await review.destination("admin", raw, f.permission)).toBeNull();
  f.onRead.callback = () => undefined;
  canSeeTarget = true;
  const auth = {
    token: "fixture-token",
    clientId: "fixture-client",
    scopes: ["library:read"],
    extra: { accountId: "observer", consentId: "fixture-consent" },
  };
  let sources = [draftId, target];
  const mcp = createLocalMcpPrivateArrAddition(
    {
      ...options,
      store: {
        readFixtureGrantedDraftBinding:
          options.store.readPrivateArrDraftBinding,
        readFixtureGrantedDraftKey: f.readKey,
      },
      oauth: {
        revalidate: async () => auth,
        readConsent: async () => ({
          id: "fixture-consent",
          clientId: "fixture-client",
          accountId: "observer",
          sources,
        }),
      },
    },
    lookup,
  ).discovery;
  if (!mcp) throw new Error("Missing MCP capability");
  const { signal } = f.permission;
  const searched = await mcp.search(auth, sourceInput, signal);
  if (searched?.state !== "observed") throw new Error("Missing MCP selection");
  const mcpRaw = { ...raw, searchId: searched.searchId };
  expect(await mcp.destination(auth, {}, signal)).toBeNull();
  expect(
    await mcp.destination({ ...auth, scopes: [] }, mcpRaw, signal),
  ).toBeNull();
  expect(await mcp.destination(auth, mcpRaw, signal)).toMatchObject({
    state: "references",
    target,
  });
  expect(
    await mcp.presence(
      auth,
      { ...anchor, searchId: searched.searchId, targets: [target] },
      signal,
    ),
  ).toMatchObject({
    items: [{ source: target, presence: { state: "not-observed" } }],
  });
  sources = [draftId];
  expect(await mcp.destination(auth, mcpRaw, signal)).toBeNull();
});

test("collection review rechecks the exact Radarr selection, catalogue and consent before answering", async () => {
  const f = fixture("radarr");
  const target = "arr-fcfbfb77-37f3-4533-89e9-b7c996d1ddd2";
  const targetUrl = "https://" + identity + "/other-private/";
  const approvals = parsePrivateArrApproval({
    version: 1,
    sources: [
      { draftId, baseUrl, address, keySha256: "ab".repeat(32) },
      {
        draftId: target,
        baseUrl: targetUrl,
        address,
        keySha256: "ab".repeat(32),
      },
    ],
  });
  const first = { tmdbId: 321, title: "Test Balises", status: "released" };
  const sequel = { tmdbId: 322, title: "Suite", status: "announced" };
  let metadata: unknown = {
    tmdbId: 41,
    title: "Saga démo",
    memberCount: 2,
    members: [first, sequel],
  };
  let rejectedLookup = false;
  const lookup = vi.fn(async () => {
    if (rejectedLookup) throw new Error("Lookup unavailable");
    return [{ ...first, collection: metadata }];
  });
  let revision = "demo-one";
  let kind: "sonarr" | "radarr" = "radarr";
  const options = {
    ...f.options,
    approval: approvals,
    store: {
      readPrivateArrDraftBinding: async (_actor: unknown, id: unknown) =>
        id === draftId
          ? f.binding()
          : id === target
            ? { id, kind, baseUrl: targetUrl, revision }
            : null,
      readApprovedArrDraftKey: f.readKey,
    },
  };
  const written: import("./fixture-rehearsal-catalogue.js").FixtureRehearsedFilm[] =
    [];
  let databaseAvailable = true;
  const store = {
    read: vi.fn(() => (databaseAvailable ? [...written] : null)),
    record: vi.fn((_scope, rows: typeof written) => {
      if (written.length) return "duplicate" as const;
      written.push(...rows);
      return "recorded" as const;
    }),
  };
  const web = createPrivateArrDraftAddition(options, lookup, store).discovery;
  if (!web) throw new Error("Missing test capability");
  const query = { title: "balises" };
  const source = { source: draftId, kind: "radarr" };
  const page = await web.search("admin", { ...source, ...query }, f.permission);
  if (page?.state !== "observed") throw new Error("Missing test search");
  const input = {
    ...source,
    target,
    query,
    selected: page.candidates[0]!,
    searchId: page.searchId,
  };
  expect(await web.movieCollection("admin", {}, f.permission)).toBeNull();
  expect(
    await web.movieCollection(
      "admin",
      { ...input, target: "unknown" },
      f.permission,
    ),
  ).toBeNull();
  expect(
    await web.movieCollection(
      "admin",
      { ...input, selected: { ...input.selected, id: 322 } },
      f.permission,
    ),
  ).toMatchObject({ state: "expired" });
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(f.paths).toEqual([]);
  const observed = await web.movieCollection("admin", input, f.permission);
  if (observed?.state !== "collection-observed")
    throw new Error("Missing collection");
  expect(observed.collection.members).toHaveLength(2);
  expect(f.paths).toEqual(["/other-private/api/v3/movie"]);
  const selection = { revision: observed.revision, ids: [322] };
  expect(
    await web.movieCollection("admin", { ...input, selection }, f.permission),
  ).toMatchObject({
    state: "selection-preview",
    selected: [{ tmdbId: 322, preparation: "future" }],
  });
  expect(
    await web.movieCollection(
      "admin",
      { ...input, selection: { ...selection, ids: [322, 322] } },
      f.permission,
    ),
  ).toBeNull();
  const prep = { stage: "references" };
  expect(
    await web.movieCollection(
      "admin",
      { ...input, preparation: prep },
      f.permission,
    ),
  ).toBeNull();
  const beforeBlocked = f.paths.length;
  expect(
    await web.movieCollection(
      "admin",
      { ...input, selection, preparation: prep },
      f.permission,
    ),
  ).toMatchObject({
    state: "selection-preview",
    selected: [{ tmdbId: 322, preparation: "future" }],
  });
  expect(f.paths.slice(beforeBlocked)).toEqual(["/other-private/api/v3/movie"]);
  const films = { ...selection, ids: [321, 322] };
  const batch = { ...input, selection: films };
  const beforeReferences = f.paths.length;
  const references = await web.movieCollection(
    "admin",
    { ...batch, preparation: prep },
    f.permission,
  );
  if (references?.state !== "destination-references")
    throw new Error("Missing destination references");
  expect(f.paths.slice(beforeReferences)).toEqual([
    "/other-private/api/v3/movie",
    "/other-private/api/v3/qualityprofile",
    "/other-private/api/v3/rootfolder",
  ]);
  const destination = {
    profile: { id: 5, name: "Profil privé" },
    folder: { id: 6, path: "/test" },
  };
  const checked = await web.movieCollection(
    "admin",
    {
      ...batch,
      preparation: { stage: "review", ...destination },
    },
    f.permission,
  );
  if (checked?.state !== "destination-review" || !checked.proof)
    throw new Error("Missing review proof");
  const simulate = {
    stage: "simulate",
    ...destination,
    proof: checked.proof,
    confirmed: true,
  };
  expect(
    await web.movieCollection(
      "admin",
      { ...batch, preparation: simulate },
      f.permission,
    ),
  ).toMatchObject({
    state: "collection-simulated",
    selected: [
      { tmdbId: 321, preparation: "simulated" },
      { tmdbId: 322, preparation: "future" },
    ],
  });
  const record = { ...batch, preparation: { ...simulate, stage: "record" } };
  expect(store.record).not.toHaveBeenCalled();
  expect(
    await web.movieCollection("admin", record, f.permission),
  ).toMatchObject({
    state: "collection-recorded",
    rehearsal: [
      { tmdbId: 321, profile: destination.profile, folder: destination.folder },
    ],
  });
  expect(
    await web.movieCollection("admin", record, f.permission),
  ).toMatchObject({
    state: "rehearsal-duplicate",
  });
  expect(await web.movieCollection("admin", input, f.permission)).toMatchObject(
    {
      state: "collection-observed",
      rehearsal: [{ tmdbId: 321 }],
    },
  );
  databaseAvailable = false;
  expect(await web.movieCollection("admin", input, f.permission)).toMatchObject(
    {
      state: "rehearsal-unavailable",
    },
  );
  databaseAvailable = true;
  expect(
    await web.movieCollection(
      "admin",
      record,
      f.permission,
      "admin",
      async () => false,
    ),
  ).toBeNull();
  const revBeforeReferences = revision;
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.endsWith("/qualityprofile"))
      revision = "changed-during-references";
  };
  expect(
    await web.movieCollection(
      "admin",
      { ...batch, preparation: simulate },
      f.permission,
    ),
  ).toBeNull();
  expect(f.paths.at(-1)).toMatch(/qualityprofile$/u);
  f.onRead.callback = () => undefined;
  revision = revBeforeReferences;
  kind = "sonarr";
  expect(await web.movieCollection("admin", input, f.permission)).toBeNull();
  kind = "radarr";
  rejectedLookup = true;
  expect(await web.movieCollection("admin", input, f.permission)).toMatchObject(
    { state: "unavailable" },
  );
  rejectedLookup = false;
  const previous = metadata;
  metadata = null;
  expect(await web.movieCollection("admin", input, f.permission)).toMatchObject(
    { state: "not-in-collection" },
  );
  metadata = previous;
  f.onRead.callback = () => {
    revision = "demo-two";
  };
  expect(await web.movieCollection("admin", input, f.permission)).toBeNull();
  f.onRead.callback = () => undefined;
  expect(
    await web.movieCollection("admin", { ...input, selection }, f.permission),
  ).toMatchObject({ state: "selection-stale" });
  const auth = {
    token: "fixture-token",
    clientId: "fixture-client",
    scopes: ["library:read"],
    extra: { accountId: "observer", consentId: "fixture-consent" },
  };
  let sources = [draftId, target];
  const mcp = createLocalMcpPrivateArrAddition(
    {
      ...options,
      store: {
        readFixtureGrantedDraftBinding:
          options.store.readPrivateArrDraftBinding,
        readFixtureGrantedDraftKey: f.readKey,
      },
      oauth: {
        revalidate: async () => auth,
        readConsent: async () => ({
          id: "fixture-consent",
          clientId: "fixture-client",
          accountId: "observer",
          sources,
        }),
      },
    },
    lookup,
  ).discovery;
  if (!mcp) throw new Error("Missing MCP capability");
  const { signal } = f.permission;
  const mcpPage = await mcp.search(auth, { ...source, ...query }, signal);
  if (mcpPage?.state !== "observed") throw new Error("Missing MCP search");
  const mcpInput = { ...input, searchId: mcpPage.searchId };
  expect(await mcp.movieCollection(auth, {}, signal)).toBeNull();
  expect(
    await mcp.movieCollection({ ...auth, scopes: [] }, mcpInput, signal),
  ).toBeNull();
  expect(await mcp.movieCollection(auth, mcpInput, signal)).toMatchObject({
    state: "collection-observed",
  });
  f.onRead.callback = () => {
    sources = [draftId];
  };
  expect(await mcp.movieCollection(auth, mcpInput, signal)).toBeNull();
  const prior = f.paths.length;
  expect(await mcp.movieCollection(auth, mcpInput, signal)).toBeNull();
  expect(f.paths).toHaveLength(prior);
});

test("binds series recording to the Web session and freezes the exact observed season numbers", async () => {
  const f = fixture();
  const catalog = new Map<
    string,
    import("./fixture-rehearsal-catalogue.js").FixtureRehearsedSeries[]
  >();
  const operations = new Map<
    string,
    import("./fixture-rehearsal-catalogue.js").FixtureRehearsedSeries
  >();
  let readable = true;
  let writable = true;
  let observed = [0, 1, 3, 5];
  const series = {
    read: vi.fn((namespace: string) =>
      readable ? (catalog.get(namespace) ?? []) : null,
    ),
    record: vi.fn(
      (
        namespace: string,
        rows: ReadonlyArray<
          import("./fixture-rehearsal-catalogue.js").FixtureRehearsedSeries
        >,
      ) => {
        if (!writable) return "unavailable" as const;
        if (catalog.has(namespace)) return "duplicate" as const;
        catalog.set(namespace, [...rows]);
        return "recorded" as const;
      },
    ),
  };
  const durable = {
    ...series,
    recordOnce(
      namespace: string,
      operation: string,
      row: import("./fixture-rehearsal-catalogue.js").FixtureRehearsedSeries,
    ) {
      const result = series.record(namespace, [row]);
      if (result === "recorded") operations.set(namespace + operation, row);
      return result;
    },
    replay(namespace: string, operation: string) {
      const row = operations.get(namespace + operation);
      return row
        ? { state: "recorded" as const, row }
        : { state: "absent" as const };
    },
  };
  const lookup = async () => [
    {
      tvdbId: 912,
      title: "Test Balises",
      seasons: observed.map((seasonNumber) => ({ seasonNumber })),
    },
  ];
  const web = createPrivateArrDraftAddition(f.options, lookup, {
    series: durable,
    read: () => [],
    record: () => "unavailable",
  });
  const permission = f.permission;
  const source = { source: draftId, kind: "sonarr" };
  const query = { title: "Balises" };
  const page = await web.discovery?.search(
    "admin",
    { ...source, ...query },
    permission,
  );
  if (page?.state !== "observed") throw new Error("Missing test search");
  const selection = {
    ...source,
    query,
    searchId: page.searchId,
    selected: page.candidates[0],
    intent: {
      kind: "sonarr",
      mode: "manual-later",
      seasons: { mode: "latest", count: 2, includeSpecials: false },
      futureSeasons: false,
    },
    profile: { id: 5, name: "Profil privé" },
    folder: { id: 6, path: "/test" },
  };
  const read = (actor = "admin") =>
    web.seriesRehearsalRead(actor, source, permission);
  const review = (input = selection) =>
    web.seriesRehearsal(
      "admin",
      { stage: "review", selection: input },
      permission,
      "session-1",
    );
  expect(
    await f.review.seriesRehearsalRead("admin", source, permission),
  ).toBeNull();
  expect(await web.seriesRehearsalRead("admin", {}, permission)).toBeNull();
  expect(await web.seriesRehearsal("admin", {}, permission, "")).toBeNull();
  expect(await read()).toMatchObject({ rows: [] });
  readable = false;
  expect(await read()).toBeNull();
  expect(await review()).toMatchObject({ state: "series-unavailable" });
  readable = true;
  expect(
    await review({
      ...selection,
      intent: {
        ...selection.intent,
        seasons: {
          ...selection.intent.seasons,
          count: 4,
        },
      },
    }),
  ).toMatchObject({ state: "series-not-ready" });
  const checked = await review();
  if (checked?.state !== "series-review")
    throw new Error("Missing review proof");
  expect(checked.row.seasons).toEqual([3, 5]);
  const command = {
    stage: "record",
    confirmed: true,
    selection,
    proof: checked.proof,
  };
  const place = (session = "session-1") =>
    web.seriesRehearsal("admin", command, permission, session);
  expect(await place("session-2")).toMatchObject({ state: "series-stale" });
  expect(series.record).not.toHaveBeenCalled();
  writable = false;
  expect(await place()).toMatchObject({ state: "series-unavailable" });
  writable = true;
  expect(await place()).toMatchObject({
    state: "series-recorded",
    row: checked.row,
  });
  expect(await place()).toMatchObject({
    state: "series-recorded",
    row: checked.row,
  });
  expect(await place("session-2")).toMatchObject({ state: "series-stale" });
  expect(
    await web.seriesRehearsal(
      "admin",
      {
        ...command,
        selection: {
          ...selection,
          intent: { ...selection.intent, futureSeasons: true },
        },
      },
      permission,
      "session-1",
    ),
  ).toMatchObject({ state: "series-stale" });
  expect(series.record).toHaveBeenCalledTimes(2);
  expect(await review()).toMatchObject({ state: "series-duplicate" });
  observed = [0, 1, 3, 5, 6];
  expect(await read()).toMatchObject({ rows: [{ seasons: [3, 5] }] });
  expect(await read("another-account")).toMatchObject({ rows: [] });
  f.mutate();
  expect(await read()).toMatchObject({ rows: [] });
  expect(await place()).toMatchObject({ state: "series-not-ready" });
  permission.stillSignedIn.mockResolvedValue(false);
  expect(await read()).toBeNull();
  expect(await place()).toBeNull();
});

test("confirms one exact Radarr film and recovers only its approved command", async () => {
  const f = fixture("radarr");
  const db = new DatabaseSync(":memory:");
  try {
    const catalogue = createSqliteFixtureRehearsalCatalogue(db);
    const lookup = async () => [{ title: "Balises", tmdbId: 912, year: 2026 }];
    const web = createPrivateArrDraftAddition(f.options, lookup, catalogue);
    const source = { source: draftId, kind: "radarr" };
    const query = { title: "Balises" };
    const page = await web.discovery?.search(
      "admin",
      { ...source, ...query },
      f.permission,
    );
    if (page?.state !== "observed") throw new Error("Missing test search");
    const selection = {
      ...source,
      query,
      searchId: page.searchId,
      selected: page.candidates[0],
      intent: { kind: "radarr", mode: "manual-later" },
      profile: { id: 5, name: "Profil privé" },
      folder: { id: 6, path: "/test" },
    };
    const send = (input: unknown, session = "web-session") =>
      web.filmRehearsal("admin", input, f.permission, session);
    const read = { stage: "read", source };
    const check = { stage: "review", selection };
    expect(web.filmReceiptAvailable).toBe(true);
    expect(await send({})).toBeNull();
    expect(await send(check, "")).toBeNull();
    expect(
      await f.review.filmRehearsal("admin", check, f.permission, "session"),
    ).toBeNull();
    expect(await send(read)).toMatchObject({ rows: [] });
    expect(
      await send({ ...check, selection: { ...selection, intent: undefined } }),
    ).toMatchObject({ state: "film-not-ready" });
    const checked = await send(check);
    if (checked?.state !== "film-review")
      throw new Error("Missing film review");
    expect(checked.row).toMatchObject({
      tmdbId: 912,
      collectionId: null,
      monitored: true,
      initialSearch: false,
    });
    const record = {
      stage: "record",
      confirmed: true,
      selection,
      proof: checked.proof,
    };
    expect(await send(record, "other-session")).toMatchObject({
      state: "film-stale",
    });
    expect(await send({ ...record, confirmed: false })).toBeNull();
    const recorded = await send(record);
    expect(recorded).toMatchObject({
      state: "film-recorded",
      row: checked.row,
    });
    expect(await send(record)).toEqual(recorded);
    expect(await send({ ...record, proof: "0".repeat(64) })).toMatchObject({
      state: "film-stale",
    });
    expect(await send(check)).toMatchObject({ state: "film-duplicate" });
    expect(await send(read)).toMatchObject({ rows: [checked.row] });
    f.mutate();
    expect(await send(read)).toMatchObject({ rows: [] });
    expect(await send(record)).toMatchObject({ state: "film-not-ready" });
    f.permission.stillSignedIn.mockResolvedValue(false);
    expect(await send(record)).toBeNull();
  } finally {
    db.close();
  }
});

test("fresh MCP catalogue pages share two permits, bound queued reads and revalidate before source access", async () => {
  const f = fixture();
  const resource = new URL("http://127.0.0.1:8081/mcp");
  const actors = ["admin-a", "admin-b", "admin-c", "admin-d", "admin-e"].map(
    (accountId, index) => ({
      token: `fictitious-token-${index}`,
      clientId: `fixture-client-${index}`,
      scopes: ["library:read"],
      expiresAt: Math.floor(Date.now() / 1000) + 60,
      resource,
      extra: { accountId, consentId: `fixture-grant-${index}` },
    }),
  );
  let resume!: () => void;
  const pause = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let entered = 0;
  const connect = vi.fn(async () => {
    entered++;
    if (entered <= 2) await pause;
    return f.connect();
  });
  const catalogue = createLocalMcpAdminConsentCatalogue(
    { ...f.options, connect },
    [draftId],
    async ({ token }) => actors.find((actor) => actor.token === token) ?? null,
  );
  for (const actor of actors)
    expect(
      await catalogue.consent.activate({
        id: actor.extra.consentId,
        clientId: actor.clientId,
        accountId: actor.extra.accountId,
        sources: [draftId],
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
  const [a, b, c, d, e] = actors;
  if (!a || !b || !c || !d || !e) throw Error("Missing synthetic actor");
  const query = { source: draftId };
  const pending = [
    catalogue.readPage(a, query, f.permission.signal),
    catalogue.readPage(b, query, f.permission.signal),
  ];
  const aborted = new AbortController();
  let queued: ReturnType<typeof catalogue.readPage>[];
  try {
    await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    // Same actor and another costly private-read tool cannot acquire a permit.
    expect(await catalogue.readPage(a, query, f.permission.signal)).toBeNull();
    expect(
      await catalogue.readPage.readQueue(c, query, f.permission.signal),
    ).toBeNull();
    queued = [
      catalogue.readPage(c, query, f.permission.signal),
      catalogue.readPage(d, query, aborted.signal),
      catalogue.readPage(e, query, f.permission.signal),
    ];
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(connect).toHaveBeenCalledTimes(2);
    // Queued actors can be revoked or disconnected without any upstream read.
    expect(
      catalogue.consent.revokeSource(
        c.extra.accountId,
        c.extra.consentId,
        draftId,
      ),
    ).toBe(true);
    aborted.abort();
    expect(await queued[1]).toBeNull();
    expect(connect).toHaveBeenCalledTimes(2);
  } finally {
    resume();
  }
  for (const response of await Promise.all(pending))
    expect(response).toMatchObject({
      state: "observed",
      kind: "sonarr",
      totalMatches: 1,
    });
  expect(await queued[0]).toBeNull();
  expect(await queued[2]).toMatchObject({
    state: "observed",
    kind: "sonarr",
    totalMatches: 1,
  });
  // Exactly three successful fresh observations: each reads status + series.
  expect(connect).toHaveBeenCalledTimes(6);
  const before = connect.mock.calls.length;
  expect(await catalogue.readPage(c, query, f.permission.signal)).toBeNull();
  expect(await catalogue.readPage(a, query, aborted.signal)).toBeNull();
  expect(connect).toHaveBeenCalledTimes(before);
  // Transport errors also release the permit for a later valid fresh read.
  connect.mockRejectedValueOnce(new Error("synthetic peer offline"));
  expect(await catalogue.readPage(a, query, f.permission.signal)).toMatchObject(
    { state: "unavailable" },
  );
  expect(await catalogue.readPage(a, query, f.permission.signal)).toMatchObject(
    { state: "observed" },
  );
});

test("the administrator catalogue requires independent consent and the approved draft revision", async () => {
  const f = fixture();
  const resource = new URL("http://127.0.0.1:8081/mcp");
  const auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource,
    extra: { accountId: "admin", consentId: "local-grant" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
  );
  expect(() =>
    createLocalMcpAdminConsentCatalogue(
      f.options,
      [draftId, draftId],
      async () => auth,
    ),
  ).toThrow();
  expect(() =>
    createLocalMcpAdminConsentCatalogue(
      f.options,
      ["not-approved"],
      async () => auth,
    ),
  ).toThrow();
  let webSessionActive = true;
  const grant = {
    id: "local-grant",
    clientId: "test-client",
    accountId: "admin",
    sources: [draftId],
    stillSignedIn: async () => webSessionActive,
  };
  const source = { source: draftId };
  const signal = f.permission.signal;
  expect(await catalogue.readPage(auth, source, signal)).toBeNull();
  expect(f.connect).not.toHaveBeenCalled();
  expect(await catalogue.consent.activate(grant)).toBe(true);
  expect(await catalogue.readPage(auth, source, signal)).toMatchObject({
    state: "observed",
    kind: "sonarr",
    totalMatches: 1,
  });
  expect(f.paths).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/series",
  ]);
  const choices = await catalogue.readPage(
    auth,
    { source: draftId, includeEpisodeRefs: true },
    signal,
  );
  if (choices?.state !== "observed" || !choices.rows[0]?.episodeRef)
    throw Error("Episode choice was not offered");
  const episodeQuery = {
    source: draftId,
    episodeRef: choices.rows[0].episodeRef,
    season: 1,
  };
  expect(
    await catalogue.readPage.readEpisodes(
      { ...auth, token: "different" },
      episodeQuery,
      signal,
    ),
  ).toBeNull();
  expect(
    await catalogue.readPage.readEpisodes(
      auth,
      { ...episodeQuery, seriesId: 8 },
      signal,
    ),
  ).toBeNull();
  expect(f.paths).toHaveLength(4);
  expect(
    await catalogue.readPage.readEpisodes(auth, episodeQuery, signal),
  ).toMatchObject({
    state: "observed",
    seasons: [1],
    totalMatches: 1,
    rows: [{ seasonNumber: 1, episodeNumber: 1, hasFile: true }],
  });
  expect(f.paths.at(-1)).toBe("/private/api/v3/episode?seriesId=8");
  webSessionActive = false;
  expect(await catalogue.readPage(auth, source, signal)).toBeNull();
  expect(
    await catalogue.readPage.readEpisodes(auth, episodeQuery, signal),
  ).toBeNull();
  expect(f.paths).toHaveLength(5);
  catalogue.consent.close();
});

test("reads only one fixed calendar path on the approved Sonarr draft", async () => {
  const f = fixture();
  f.calendar.rows = [
    {
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 2,
      title: "Retour",
      airDateUtc: "2027-01-02T18:00:00Z",
      monitored: true,
      hasFile: false,
      series: { id: 8, title: "Série fictive", monitored: true },
    },
  ];
  const request = { from: "2027-01-02", to: "2027-01-03" };
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  expect(
    await inspect.inspectSonarrCalendar(
      "admin",
      draftId,
      request,
      f.permission,
    ),
  ).toMatchObject({
    state: "available",
    rows: [
      { seriesTitle: "Série fictive", episodeTitle: "Retour", hasFile: false },
    ],
  });
  expect(f.paths).toEqual([
    "/private/api/v3/calendar?start=2027-01-02T00%3A00%3A00.000Z&end=2027-01-03T23%3A59%3A59.999Z&includeSeries=true&unmonitored=false",
  ]);
  f.onRead.callback = f.mutate;
  expect(
    await inspect.inspectSonarrCalendar(
      "admin",
      draftId,
      request,
      f.permission,
    ),
  ).toEqual({ state: "draft-changed" });
});

test("rejects unapproved, invalid, signed-out and non-Sonarr calendar reads without contacting Arr", async () => {
  const f = fixture();
  const request = { from: "2027-01-02", to: "2027-01-03" };
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  expect(
    await f.inspect.inspectSonarrCalendar(
      "admin",
      draftId,
      request,
      f.permission,
    ),
  ).toEqual({ state: "not-approved" });
  expect(
    await inspect.inspectSonarrCalendar(
      "admin",
      "unlisted",
      request,
      f.permission,
    ),
  ).toEqual({ state: "not-approved" });
  expect(
    await inspect.inspectSonarrCalendar(
      "admin",
      draftId,
      { ...request, url: "https://other.invalid" },
      f.permission,
    ),
  ).toEqual({ state: "window-invalid" });
  f.permission.stillSignedIn.mockResolvedValue(false);
  expect(
    await inspect.inspectSonarrCalendar(
      "admin",
      draftId,
      request,
      f.permission,
    ),
  ).toEqual({ state: "draft-changed" });
  expect(f.connect).not.toHaveBeenCalled();
  expect(f.readKey).not.toHaveBeenCalled();
  const r = fixture("radarr");
  expect(
    await createPrivateArrDraftInspection(
      r.options,
      "private-web",
    ).inspectSonarrCalendar("admin", draftId, request, r.permission),
  ).toEqual({ state: "not-sonarr" });
  expect(r.connect).not.toHaveBeenCalled();
  expect(r.readKey).not.toHaveBeenCalled();
});

test("explicit Sonarr calendar and quality metadata reuse is scoped, fresh by default and invalidated together", async () => {
  const {
    beginPrivateCatalogueMutation,
    invalidatePrivateCatalogueObservations,
  } = await import("./private-catalogue-observation-cache.js");
  invalidatePrivateCatalogueObservations();
  const f = fixture();
  f.profiles.rows = [
    {
      id: 7,
      name: "Synthetic quality",
      upgradeAllowed: true,
      cutoff: 1,
      items: [{ quality: { id: 1, name: "HD" }, allowed: true, items: [] }],
    },
  ];
  f.calendar.rows = [
    {
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 2,
      title: "Synthetic episode",
      airDateUtc: "2027-01-02T18:00:00Z",
      monitored: true,
      hasFile: false,
      series: { id: 8, title: "Synthetic series", monitored: true },
    },
  ];
  const auth = {
    token: "synthetic-meta-a",
    clientId: "metadata-sdk-a",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "metadata-a", consentId: "meta-grant-a" },
  };
  const other = {
    ...auth,
    token: "synthetic-meta-b",
    clientId: "metadata-sdk-b",
    extra: { accountId: "metadata-b", consentId: "meta-grant-b" },
  };
  let alive = true;
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async ({ token }) =>
      alive
        ? token === auth.token
          ? auth
          : token === other.token
            ? other
            : null
        : null,
  );
  const quality = catalogue.readPage.readQualityProfiles,
    calendar = catalogue.readPage.readSonarrCalendar,
    signal = f.permission.signal;
  const q = { source: draftId, reuseObservation: true },
    c = {
      source: draftId,
      window: { from: "2027-01-02", to: "2027-01-02" },
      reuseObservation: true,
    };
  const before = () => f.paths.length;
  try {
    expect(await quality(auth, q, signal)).toBeNull();
    expect(await calendar(auth, c, signal)).toBeNull();
    expect(before()).toBe(0);
    for (const a of [auth, other])
      expect(
        await catalogue.consent.activate({
          id: a.extra.consentId,
          accountId: a.extra.accountId,
          clientId: a.clientId,
          sources: [draftId],
          stillSignedIn: async () => alive,
        }),
      ).toBe(true);
    const first = await quality(auth, q, signal);
    expect(first).toMatchObject({
      state: "observed",
      profiles: [{ id: 7, name: "Synthetic quality" }],
      selected: { state: "not-requested" },
      observation: { reuse: "fresh", warning: "not-current-state-proof" },
    });
    const afterQuality = before();
    expect(afterQuality).toBeGreaterThan(0);
    expect(await quality(auth, q, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "cached" },
    });
    expect(before()).toBe(afterQuality);
    expect(await quality(auth, { ...q, profileId: 7 }, signal)).toMatchObject({
      state: "observed",
      selected: { state: "observed", profile: { id: 7 } },
      observation: { reuse: "fresh" },
    });
    const afterDetail = before();
    expect(await quality(auth, { ...q, profileId: 7 }, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "cached" },
    });
    expect(before()).toBe(afterDetail);
    expect(
      await quality(
        auth,
        {
          ...q,
          target: {
            kind: "episode",
            seriesId: 8,
            seasonNumber: 1,
            episodeNumber: 2,
          },
        },
        signal,
      ),
    ).toBeNull();
    expect(before()).toBe(afterDetail);
    expect(await quality(auth, { ...q, profileId: 999 }, signal)).toMatchObject(
      {
        state: "observed",
        selected: { state: "not-observed" },
        observation: { reuse: "fresh" },
      },
    );
    const afterMissing = before();
    expect(await quality(auth, { ...q, profileId: 999 }, signal)).toMatchObject(
      { state: "observed", observation: { reuse: "fresh" } },
    );
    expect(before()).toBeGreaterThan(afterMissing);
    const afterQualityScope = before();
    expect(await quality(other, q, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "fresh" },
    });
    expect(before()).toBeGreaterThan(afterQualityScope);
    const cal = await calendar(auth, c, signal);
    expect(cal).toMatchObject({
      state: "observed",
      totalMatches: 1,
      rows: [{ episodeNumber: 2 }],
      observation: { reuse: "fresh" },
    });
    const afterCalendar = before();
    expect(await calendar(auth, c, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "cached" },
    });
    expect(before()).toBe(afterCalendar);
    expect(await calendar(auth, { ...c, page: 2 }, signal)).toMatchObject({
      state: "observed",
      page: 2,
      rows: [],
      observation: { reuse: "fresh" },
    });
    expect(before()).toBeGreaterThan(afterCalendar);
    const afterWindow = before();
    expect(await calendar(other, c, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "fresh" },
    });
    expect(before()).toBeGreaterThan(afterWindow);
    f.calendar.rows = [];
    const fresh = await calendar(
      auth,
      { source: draftId, window: c.window },
      signal,
    );
    expect(fresh).toMatchObject({ state: "observed", rows: [] });
    expect(fresh).not.toHaveProperty("observation");
    const retained = await calendar(auth, c, signal);
    expect(retained).toMatchObject({
      state: "observed",
      rows: [{ episodeNumber: 2 }],
      observation: { reuse: "cached", warning: "not-current-state-proof" },
    });
    const finish = beginPrivateCatalogueMutation();
    const prior = before();
    try {
      expect(await quality(auth, q, signal)).toBeNull();
      expect(await calendar(auth, c, signal)).toBeNull();
      expect(before()).toBe(prior);
    } finally {
      finish();
    }
    expect(await quality(auth, q, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "fresh" },
    });
    expect(await calendar(auth, c, signal)).toMatchObject({
      state: "observed",
      rows: [],
      observation: { reuse: "fresh" },
    });
    expect(before()).toBeGreaterThan(prior);
    const current = before();
    expect(
      catalogue.consent.revokeSource(
        auth.extra.accountId,
        auth.extra.consentId,
        draftId,
      ),
    ).toBe(true);
    expect(await quality(auth, q, signal)).toBeNull();
    expect(await calendar(auth, c, signal)).toBeNull();
    expect(before()).toBe(current);
    f.mutate();
    expect(await calendar(other, c, signal)).toBeNull();
    expect(await quality(other, q, signal)).toBeNull();
    expect(before()).toBe(current);
    alive = false;
  } finally {
    catalogue.consent.close();
  }
});

test("the MCP Sonarr calendar pages only the explicitly consented source and does not retain rows", async () => {
  const f = fixture();
  f.calendar.rows = Array.from({ length: 21 }, (_, i) => ({
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: i + 1,
    airDateUtc: "2027-01-02T18:00:00Z",
    monitored: true,
    series: { id: 8, title: "Série fictive", monitored: true },
  }));
  const auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "local-grant" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
  );
  const input = {
    source: draftId,
    window: { from: "2027-01-02", to: "2027-01-02" },
  };
  const { signal } = f.permission;
  const read = catalogue.readPage.readSonarrCalendar;
  let active = true;
  try {
    expect(await read(auth, input, signal)).toBeNull();
    expect(f.paths).toEqual([]);
    expect(
      await catalogue.consent.activate({
        id: "local-grant",
        clientId: "test-client",
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => active,
      }),
    ).toBe(true);
    expect(await read(auth, { ...input, page: 2 }, signal)).toMatchObject({
      state: "observed",
      totalMatches: 21,
      page: 2,
      nextPage: null,
      rows: [{ episodeNumber: 21 }],
    });
    expect(f.paths).toHaveLength(1);
    expect(f.paths[0]).toContain("/private/api/v3/calendar?");
    f.calendar.rows = [];
    expect(await read(auth, input, signal)).toMatchObject({
      state: "observed",
      totalMatches: 0,
      rows: [],
    });
    f.failure.malformedCatalogue = true;
    expect(await read(auth, input, signal)).toEqual({ state: "unavailable" });
    active = false;
    expect(await read(auth, input, signal)).toBeNull();
    expect(f.paths).toHaveLength(3);
  } finally {
    catalogue.consent.close();
  }
});

// Disposable listener using the actual local Web router, with no startup wiring.
async function withAgendaFixtureHttp(
  render: (secret: string) => Promise<string | null>,
  useClient: (read: (secret: string) => Promise<Response>) => Promise<void>,
) {
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void routes(request, response),
  );
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await ready;
    const local = server.address();
    if (!local || typeof local === "string")
      throw new Error("Missing test listener");
    const options = {
      port: local.port,
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => {},
      },
      resolveSession: async () => null,
    };
    const url = `http://127.0.0.1:${local.port}${localPrivateCalendarRehearsalPath}`;
    const bearer = { authorization: `Bearer ${"a".repeat(43)}` };
    routes = createLocalWebLoginRoutes(options);
    expect((await fetch(url, { headers: bearer })).status).toBe(404);
    routes = createLocalWebLoginRoutes({
      ...options,
      privateCalendarRehearsal: { render },
    });
    expect((await fetch(url)).status).toBe(404);
    expect((await fetch(url, { method: "POST", headers: bearer })).status).toBe(
      404,
    );
    expect(
      (
        await fetch(url, {
          headers: { ...bearer, origin: "http://other.invalid" },
        })
      ).status,
    ).toBe(403);
    await useClient((secret) =>
      fetch(url, {
        headers: { authorization: `Bearer ${secret}` },
        redirect: "error",
      }),
    );
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
      server.closeAllConnections();
    });
  }
}

test("private mixed agenda rechecks the first draft after reading the second", async () => {
  const radarrId = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2";
  const radarrHost = "radarr.fixture.invalid";
  const radarrAddress = "192.168.10.12";
  const radarrUrl = "https://" + radarrHost + "/private/";
  const sonarr = fixture();
  const radarr = fixture("radarr", {
    draftId: radarrId,
    address: radarrAddress,
    identity: radarrHost,
    baseUrl: radarrUrl,
  });
  const shares = parsePrivateArrApproval({
    version: 1,
    sources: [
      { draftId, baseUrl, address, keySha256: "ab".repeat(32) },
      {
        draftId: radarrId,
        baseUrl: radarrUrl,
        address: radarrAddress,
        keySha256: "ab".repeat(32),
      },
    ],
  });
  // Startup database operations reject overlap rather than queuing it.
  let accountActive = true;
  let deniedSource: string | null = null;
  let bindingInFlight = false;
  let rejectedConcurrentBindings = 0;
  const inspect = createPrivateArrDraftInspection(
    {
      ...sonarr.options,
      approval: shares,
      store: {
        readPrivateArrDraftBinding: async (actor, id) => {
          if (!accountActive || actor !== "admin" || id === deniedSource)
            return null;
          if (bindingInFlight) {
            rejectedConcurrentBindings += 1;
            return null;
          }
          bindingInFlight = true;
          try {
            return await (id === draftId ? sonarr.binding() : radarr.binding());
          } finally {
            bindingInFlight = false;
          }
        },
        readApprovedArrDraftKey: async (_actor, id) =>
          id === draftId ? sonarr.readKey() : radarr.readKey(),
      },
      connect: async (target) =>
        target.address === address ? sonarr.connect() : radarr.connect(),
    },
    "private-web",
  );
  sonarr.calendar.rows = [
    {
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 2,
      title: "Retour",
      airDateUtc: "2027-01-02T18:00:00Z",
      monitored: true,
      series: { id: 8, title: "Série fictive", monitored: true },
    },
  ];
  radarr.movies.rows = [
    {
      id: 12,
      title: "Film fictif",
      year: 2027,
      monitored: true,
      hasFile: false,
      digitalRelease: "2027-01-02",
    },
  ];
  const sources = {
    sonarr: { id: draftId, permission: sonarr.permission },
    radarr: { id: radarrId, permission: radarr.permission },
  };
  const query = { window: { from: "2027-01-02", to: "2027-01-03" } };
  expect(
    await inspect.inspectMixedAgenda("admin", sources, query),
  ).toMatchObject({
    state: "observed",
    rows: [{ kind: "episode" }, { kind: "movie-release" }],
  });
  expect(rejectedConcurrentBindings).toBe(0);
  expect(sonarr.paths).toHaveLength(1);
  expect(radarr.paths).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie",
  ]);
  const exported = await inspect.exportMixedAgenda("admin", sources, query);
  expect(exported).toContain("DTSTART:20270102T180000Z");
  expect(exported).toContain("DTSTART;VALUE=DATE:20270102");
  expect(exported).not.toContain(draftId);
  expect(exported).not.toContain(radarrId);
  expect(sonarr.paths).toHaveLength(2);
  expect(radarr.paths).toHaveLength(4);
  const collected = await inspect.collectMixedAgendaSubscription(
    "admin",
    sources,
    "2027-01-02",
    90,
  );
  expect(collected?.map(({ event }) => event.kind)).toEqual([
    "episode",
    "movie-release",
  ]);
  expect(sonarr.paths.splice(2)).toHaveLength(3);
  expect(radarr.paths.splice(4)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie",
  ]);
  expect(rejectedConcurrentBindings).toBe(0);
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-calendar-reader-"));
  const file = join(directory, "fixture.sqlite");
  let connection = new DatabaseSync(file);
  const rehearsal = () =>
    createPrivateAgendaSubscriptionRehearsal({
      inspection: inspect,
      clock: () => Date.UTC(2027, 0, 2),
      store: createSqlitePrivateAgendaSubscriptionStore(connection),
    });
  const request = {
    sonarr: draftId,
    radarr: radarrId,
    horizon: 90,
    lifetimeDays: 2,
  };
  try {
    const before = rehearsal();
    expect(await before.issue("other", request)).toBeNull();
    expect(
      await before.issue("admin", {
        ...request,
        sonarr: radarrId,
        radarr: draftId,
      }),
    ).toBeNull();
    const issued = (await before.issue("admin", request))!;
    await withAgendaFixtureHttp(before.render, async (read) => {
      const feed = await read(issued.secret);
      expect(feed.status).toBe(200);
      expect(feed.headers.get("content-type")).toBe(
        "text/calendar; charset=utf-8",
      );
      expect(feed.headers.get("cache-control")).toBe("no-store");
      const ics = await feed.text();
      expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
      expect(ics).toContain("DTSTART:20270102T180000Z");
      expect(ics).toContain("DTSTART;VALUE=DATE:20270102");
      for (const hidden of [issued.secret, draftId, radarrId, key])
        expect(ics.includes(hidden)).toBe(false);
    });
    expect(sonarr.paths.splice(2)).toHaveLength(3);
    expect(radarr.paths.splice(4)).toHaveLength(2);
    connection.close();
    connection = new DatabaseSync(file);
    const after = rehearsal();
    await withAgendaFixtureHttp(after.render, async (read) => {
      const old = await read(issued.secret);
      expect(old.status).toBe(200);
      const oldText = await old.text();
      const replacement = (await after.rotate("admin", issued.id))!;
      const stale = await read(issued.secret);
      expect(stale.status).toBe(404);
      expect(stale.headers.get("cache-control")).toBe("no-store");
      expect(await stale.text()).toBe("");
      const fresh = await read(replacement.secret);
      expect(fresh.status).toBe(200);
      // The fake clock and source data are unchanged; event identifiers remain stable.
      expect(await fresh.text()).toBe(oldText);
      const sonarrReads = sonarr.paths.length;
      const radarrReads = radarr.paths.length;
      for (const id of [draftId, radarrId]) {
        deniedSource = id;
        const forbidden = await read(replacement.secret);
        expect(forbidden.status).toBe(404);
        expect(await forbidden.text()).toBe("");
        expect(await after.rotate("admin", issued.id)).toBeNull();
      }
      deniedSource = null;
      accountActive = false;
      const disabled = await read(replacement.secret);
      expect(disabled.status).toBe(404);
      expect(await disabled.text()).toBe("");
      expect(await after.list("admin")).toEqual([]);
      accountActive = true;
      expect(after.revoke("admin", issued.id)).toBe(true);
      const revoked = await read(replacement.secret);
      expect(revoked.status).toBe(404);
      expect(await revoked.text()).toBe("");
      expect(sonarr.paths).toHaveLength(sonarrReads);
      expect(radarr.paths).toHaveLength(radarrReads);
    });
    expect(sonarr.paths.splice(2)).toHaveLength(6);
    expect(radarr.paths.splice(4)).toHaveLength(4);
  } finally {
    connection.close();
    rmSync(directory, { recursive: true, force: true });
  }
  sonarr.onRead.callback = radarr.mutate;
  expect(
    await inspect.collectMixedAgendaSubscription(
      "admin",
      sources,
      "2027-01-02",
      90,
    ),
  ).toBeNull();
  expect(sonarr.paths.splice(2)).toHaveLength(1);
  expect(radarr.paths.splice(4)).toHaveLength(2);
  sonarr.onRead.callback = () => undefined;
  radarr.onRead.callback = sonarr.mutate;
  expect(
    await inspect.inspectMixedAgenda("admin", sources, query),
  ).toMatchObject({
    state: "partial",
    sources: { sonarr: "unavailable", radarr: "observed" },
    rows: [{ kind: "movie-release", title: "Film fictif" }],
  });
  expect(sonarr.paths).toHaveLength(3);
  expect(radarr.paths).toHaveLength(6);

  sonarr.permission.stillSignedIn.mockResolvedValue(false);
  radarr.permission.stillSignedIn.mockResolvedValue(false);
  expect(await inspect.exportMixedAgenda("admin", sources, query)).toBeNull();
  expect(
    await inspect.inspectMixedAgenda("admin", sources, query),
  ).toMatchObject({
    state: "unavailable",
    rows: [],
  });
  expect(sonarr.paths).toHaveLength(3);
  expect(radarr.paths).toHaveLength(6);

  const groupSources = [
    { id: draftId, kind: "sonarr" as const, permission: sonarr.permission },
    { id: radarrId, kind: "radarr" as const, permission: radarr.permission },
  ];
  const groupedQuery = {
    ...query,
    sources: groupSources.map((s) => ({ source: s.id, kind: s.kind })),
  };
  expect(
    await inspect.inspectGroupedAgenda("admin", groupSources, {
      ...groupedQuery,
      sources: [groupedQuery.sources[0]],
    }),
  ).toBeNull();
  expect(
    await inspect.inspectGroupedAgenda("admin", groupSources, groupedQuery),
  ).toMatchObject({ state: "unavailable", groups: [] });
  expect(sonarr.paths).toHaveLength(3);
  expect(radarr.paths).toHaveLength(6);
  sonarr.permission.stillSignedIn.mockResolvedValue(true);
  radarr.permission.stillSignedIn.mockResolvedValue(true);
  // A later source changes the earlier binding during native observation.
  radarr.onRead.callback = () => sonarr.mutate("c".repeat(64));
  expect(
    await inspect.inspectGroupedAgenda("admin", groupSources, groupedQuery),
  ).toMatchObject({
    state: "partial",
    sources: [{ events: null }, { events: 1 }],
    groups: [{ copies: [{ source: radarrId }] }],
  });
  radarr.onRead.callback = () => undefined;
  expect(
    await inspect.inspectGroupedAgenda("admin", groupSources, groupedQuery),
  ).toMatchObject({ state: "observed", totalCopies: 2, totalMatches: 2 });
  const wrongKinds = [
    { ...groupSources[0]!, kind: "radarr" as const },
    { ...groupSources[1]!, kind: "sonarr" as const },
  ];
  const before = sonarr.paths.length + radarr.paths.length;
  expect(
    await inspect.inspectGroupedAgenda("admin", wrongKinds, {
      ...groupedQuery,
      sources: wrongKinds.map((s) => ({ source: s.id, kind: s.kind })),
    }),
  ).toMatchObject({ state: "unavailable", groups: [] });
  expect(sonarr.paths.length + radarr.paths.length).toBe(before);
  expect(rejectedConcurrentBindings).toBe(0);
});

test("grouped MCP calendar requires every selected current consent before reading and fails closed on revocation", async () => {
  const f = fixture();
  const auth = {
    token: "mock",
    clientId: "group-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "group-grant" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
  );
  let live = true;
  const reader = createLocalMcpGroupedCalendar(f.options, {
    readConsent: catalogue.consent.read,
    revalidate: async () => (live ? auth : null),
  });
  const input = {
    sources: [{ source: draftId, kind: "sonarr" }],
    window: { from: "2027-01-02", to: "2027-01-03" },
  };
  try {
    expect(await reader(auth, input, f.permission.signal)).toBeNull();
    expect(f.paths).toEqual([]);
    expect(
      await catalogue.consent.activate({
        id: "group-grant",
        accountId: "admin",
        clientId: "group-client",
        sources: [draftId],
        stillSignedIn: async () => live,
      }),
    ).toBe(true);
    expect(
      await reader(
        auth,
        {
          ...input,
          sources: [
            ...input.sources,
            {
              source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2",
              kind: "radarr",
            },
          ],
        },
        f.permission.signal,
      ),
    ).toBeNull();
    expect(
      await reader({ ...auth, scopes: [] }, input, f.permission.signal),
    ).toBeNull();
    expect(await reader(auth, input, AbortSignal.abort())).toBeNull();
    expect(f.paths).toEqual([]);
    f.calendar.rows = [
      {
        seriesId: 8,
        seasonNumber: 1,
        episodeNumber: 2,
        title: "Retour",
        airDateUtc: "2027-01-02T18:00:00Z",
        monitored: true,
        series: { id: 8, title: "Série fictive", monitored: true, tvdbId: 401 },
      },
    ];
    expect(await reader(auth, input, f.permission.signal)).toMatchObject({
      state: "observed",
      totalMatches: 1,
      groups: [{ identity: "canonical" }],
    });
    expect(f.paths).toHaveLength(1);
    f.onRead.callback = () => {
      live = false;
    };
    expect(await reader(auth, input, f.permission.signal)).toBeNull();
  } finally {
    catalogue.consent.close();
  }
});

test("the mixed MCP catalogue does not contact the other choice or a wrong source type", async () => {
  const f = fixture();
  const other = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2";
  const auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "local-grant" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
  );
  const read = catalogue.readPage.readMixedCatalogue;
  const input = { sonarrSource: draftId, radarrSource: other };
  const signal = f.permission.signal;
  let active = true;
  try {
    expect(await read(auth, input, signal)).toBeNull();
    expect(f.paths).toEqual([]);
    expect(
      await catalogue.consent.activate({
        id: "local-grant",
        clientId: "test-client",
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => active,
      }),
    ).toBe(true);
    expect(
      await read(auth, { ...input, radarrSource: draftId }, signal),
    ).toBeNull();
    expect(await read(auth, input, AbortSignal.abort())).toBeNull();
    expect(
      await read(auth, { sonarrSource: other, radarrSource: draftId }, signal),
    ).toEqual({
      state: "unavailable",
      series: { state: "unavailable" },
      films: { state: "unavailable" },
    });
    expect(f.paths).toEqual([]);
    expect(await read(auth, input, signal)).toMatchObject({
      state: "partial",
      series: { state: "observed", totalMatches: 1 },
      films: { state: "unavailable" },
    });
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/series",
    ]);
    active = false;
    expect(await read(auth, input, signal)).toBeNull();
    expect(f.paths).toHaveLength(2);
  } finally {
    catalogue.consent.close();
  }
});

test("work view groups two consented Radarr copies but drops a changed observation", async () => {
  const other = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2";
  const host = "second.fixture.invalid";
  const addr = "192.168.10.12";
  const url = "https://" + host + "/private/";
  const first = fixture("radarr");
  const second = fixture("radarr", {
    draftId: other,
    identity: host,
    address: addr,
    baseUrl: url,
  });
  const shares = parsePrivateArrApproval({
    version: 1,
    sources: [
      { draftId, baseUrl, address, keySha256: "ab".repeat(32) },
      {
        draftId: other,
        baseUrl: url,
        address: addr,
        keySha256: "ab".repeat(32),
      },
    ],
  });
  const media = {
    id: 8,
    tmdbId: 401,
    title: "L’Étoile",
    year: 2026,
    monitored: true,
    hasFile: false,
    imdbId: "tt1234567",
  };
  first.movies.rows = [media];
  function withFile(id: number, resolution: number) {
    return {
      ...media,
      id,
      hasFile: true,
      movieFileId: id + 20,
      movieFile: {
        id: id + 20,
        movieId: id,
        path: "/synthetic-private-file",
        size: id === 8 ? 2684354560 : 5368709120,
        quality: { quality: { resolution } },
      },
    };
  }
  second.movies.rows = [withFile(9, 2160)];
  let auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "shared-grant" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    {
      ...first.options,
      approval: shares,
      store: {
        readPrivateArrDraftBinding: async (_actor, id) =>
          id === draftId ? first.binding() : second.binding(),
        readApprovedArrDraftKey: async (_actor, id) =>
          id === draftId ? first.readKey() : second.readKey(),
      },
      connect: async (target) =>
        target.address === address ? first.connect() : second.connect(),
    },
    [draftId, other],
    async () => auth,
  );
  const grant = {
    id: "shared-grant",
    clientId: auth.clientId,
    accountId: "admin",
    stillSignedIn: async () => true,
  };
  const read = catalogue.readPage.readWorkCatalogue;
  const input = {
    firstSource: draftId,
    secondSource: other,
    title: "etoile",
    includeResolution: true,
    includeFileSize: true,
    includeObservedAt: true,
    includeSourceLimits: true,
  };
  const signal = first.permission.signal;
  try {
    expect(
      await catalogue.consent.activate({ ...grant, sources: [draftId] }),
    ).toBe(true);
    expect(await read(auth, input, signal)).toMatchObject({
      state: "partial",
      sources: ["observed", "unavailable"],
      observedAt: [expect.stringMatching(/Z$/), null],
      totalCopies: 1,
    });
    expect(second.paths).toEqual([]);
    second.failure.largeCatalogue = true;
    expect(await read(auth, input, signal)).toMatchObject({
      state: "partial",
      sourceLimits: [null, null],
    });
    expect(second.paths).toEqual([]);
    second.failure.largeCatalogue = false;
    auth = { ...auth, extra: { ...auth.extra, consentId: "both-grant" } };
    expect(
      await catalogue.consent.activate({
        ...grant,
        id: "both-grant",
        sources: [draftId, other],
      }),
    ).toBe(true);
    first.movies.rows = [withFile(8, 1080)];
    const filtered = { ...input, copies: "multiple-sources" as const };
    const result = await read(auth, filtered, signal);
    expect(result).toMatchObject({
      state: "observed",
      totalGroups: 1,
      totalCopies: 2,
      rows: [
        {
          identity: { service: "tmdb", id: 401 },
          copies: [
            {
              sourceSlot: 1,
              files: "reported",
              reportedResolution: 1080,
              reportedFileBytes: 2684354560,
            },
            {
              sourceSlot: 2,
              files: "reported",
              reportedResolution: 2160,
              reportedFileBytes: 5368709120,
            },
          ],
        },
      ],
    });
    expect(JSON.stringify(result)).not.toContain("tt1234567");
    expect(JSON.stringify(result)).not.toContain("/synthetic-private-file");
    expect(JSON.stringify(result)).not.toContain(draftId);
    expect(second.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/movie",
    ]);
    expect(
      await read(auth, { ...filtered, resolution: 2160 }, signal),
    ).toMatchObject({
      state: "observed",
      totalGroups: 0,
      totalCopies: 0,
    });
    for (const limit of ["largeCatalogue", "largeBody"] as const) {
      second.failure[limit] = true;
      const limited = await read(
        auth,
        { ...input, includeWorkCounts: true },
        signal,
      );
      expect(limited).toMatchObject({
        state: "partial",
        sources: ["observed", "unavailable"],
        sourceLimits: [null, "catalogue-too-large"],
        totalCopies: 1,
        workCounts: { fileReported: 1 },
      });
      expect(
        await read(auth, { ...input, includeSourceLimits: false }, signal),
      ).not.toHaveProperty("sourceLimits");
      second.failure[limit] = false;
    }
    second.failure.largeBody = true;
    const before = second.paths.length;
    second.onRead.callback = () => {
      if (second.paths.at(-1)?.endsWith("/movie")) {
        expect(
          catalogue.consent.revokeSource("admin", "both-grant", other),
        ).toBe(true);
      }
    };
    expect(await read(auth, input, signal)).toMatchObject({
      state: "partial",
      sources: ["observed", "unavailable"],
      sourceLimits: [null, null],
      totalCopies: 1,
    });
    expect(second.paths.slice(before)).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/movie",
    ]);
    second.failure.largeBody = false;
    auth = { ...auth, extra: { ...auth.extra, consentId: "fresh-grant" } };
    expect(
      await catalogue.consent.activate({
        ...grant,
        id: "fresh-grant",
        sources: [draftId, other],
      }),
    ).toBe(true);
    second.movies.rows = [{ ...withFile(9, 2160), movieFileId: 99 }];
    second.onRead.callback = first.mutate;
    expect(await read(auth, input, signal)).toMatchObject({
      state: "partial",
      sources: ["unavailable", "observed"],
      observedAt: [null, expect.stringMatching(/Z$/)],
      totalGroups: 1,
      totalCopies: 1,
      rows: [
        {
          copies: [
            {
              sourceSlot: 2,
              files: "reported",
              reportedResolution: null,
              reportedFileBytes: null,
            },
          ],
        },
      ],
    });
  } finally {
    catalogue.consent.close();
  }
});

test("explicit private catalogue observation reuse is exact, revocable and invalidated by native mutations", async () => {
  const {
    beginPrivateCatalogueMutation,
    invalidatePrivateCatalogueObservations,
  } = await import("./private-catalogue-observation-cache.js");
  invalidatePrivateCatalogueObservations();
  const f = fixture("radarr");
  let active = true,
    movieRequests = 0,
    title = "First synthetic film",
    pause = false;
  let resume!: () => void, entered!: () => void;
  const holding = new Promise<void>((r) => {
    resume = r;
  });
  const started = new Promise<void>((r) => {
    entered = r;
  });
  const auth = {
    token: "unique-fixture-cache",
    clientId: "cache-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "cache-admin", consentId: "cache-grant" },
  };
  const second = {
    ...auth,
    token: "second-cache-token",
    clientId: "second-cache-client",
    extra: { accountId: "second-cache-admin", consentId: "second-cache-grant" },
  };
  const connect: import("./verified-arr-status.js").VerifiedArrConnect =
    async () => ({
      ...(await f.connect()),
      async exchangeMovieStream(request, signal, receive) {
        expect(request.path).toBe("/private/api/v3/movie");
        movieRequests++;
        if (pause) {
          entered();
          await holding;
        }
        signal.throwIfAborted();
        return receive(
          (async function* () {
            yield Buffer.from(
              JSON.stringify([
                {
                  id: 1,
                  title,
                  year: 2026,
                  tmdbId: 420,
                  monitored: true,
                  hasFile: true,
                },
              ]),
            );
          })(),
          "application/json",
        );
      },
    });
  const catalogue = createLocalMcpAdminConsentCatalogue(
    { ...f.options, connect },
    [draftId],
    async ({ token }) =>
      active
        ? token === auth.token
          ? auth
          : token === second.token
            ? second
            : null
        : null,
    true,
  );
  const signal = f.permission.signal,
    query = { source: draftId, extendedRadarr: true, reuseObservation: true };
  const read = catalogue.readPage;
  try {
    expect(await read(auth, query, signal)).toBeNull();
    expect(movieRequests).toBe(0);
    for (const a of [auth, second])
      expect(
        await catalogue.consent.activate({
          id: a.extra.consentId,
          accountId: a.extra.accountId,
          clientId: a.clientId,
          sources: [draftId],
          stillSignedIn: async () => active,
        }),
      ).toBe(true);
    const first = await read(auth, query, signal);
    expect(first).toMatchObject({
      state: "observed",
      rows: [{ title }],
      observation: { reuse: "fresh", warning: "not-current-state-proof" },
    });
    expect(movieRequests).toBe(1);
    const { privateSingleCataloguePageOutput } =
      await import("./local-mcp-private-catalogue-page.js");
    const parsedFirst = privateSingleCataloguePageOutput.parse(first);
    if (parsedFirst.state !== "observed" || !parsedFirst.observation)
      throw Error("Missing observation metadata");
    const hit = await read(auth, query, signal);
    expect(hit).toMatchObject({
      state: "observed",
      rows: [{ title }],
      observation: {
        reuse: "cached",
        observedAt: parsedFirst.observation.observedAt,
      },
    });
    expect(movieRequests).toBe(1);
    title = "New synthetic film";
    expect(
      await read(auth, { source: draftId, extendedRadarr: true }, signal),
    ).toMatchObject({ state: "observed", rows: [{ title }] });
    expect(movieRequests).toBe(2); // default always fresh
    expect(await read(second, query, signal)).toMatchObject({
      state: "observed",
      rows: [{ title }],
      observation: { reuse: "fresh" },
    });
    expect(movieRequests).toBe(3); // no cross actor/grant reuse
    expect(await read(auth, { ...query, year: 2026 }, signal)).toMatchObject({
      state: "observed",
      rows: [{ title }],
      observation: { reuse: "fresh" },
    });
    expect(movieRequests).toBe(4); // no cross query reuse
    const finish = beginPrivateCatalogueMutation();
    try {
      expect(await read(auth, query, signal)).toBeNull();
      expect(movieRequests).toBe(4);
    } finally {
      finish();
    }
    expect(await read(auth, query, signal)).toMatchObject({
      state: "observed",
      rows: [{ title }],
      observation: { reuse: "fresh" },
    });
    expect(movieRequests).toBe(5);
    invalidatePrivateCatalogueObservations();
    pause = true;
    const pending = read(auth, query, signal);
    await started;
    const joined = read(auth, query, signal);
    await new Promise<void>((r) => setTimeout(r, 0));
    expect(movieRequests).toBe(6);
    resume();
    expect(await pending).toMatchObject({
      state: "observed",
      observation: { reuse: "fresh" },
    });
    expect(await joined).toMatchObject({
      state: "observed",
      observation: { reuse: "coalesced" },
    });
    expect(movieRequests).toBe(6);
    expect(
      catalogue.consent.revokeSource(
        auth.extra.accountId,
        auth.extra.consentId,
        draftId,
      ),
    ).toBe(true);
    expect(await read(auth, query, signal)).toBeNull();
    expect(movieRequests).toBe(6);
    pause = false;
    expect(await read(second, query, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "fresh" },
    });
    expect(await read(second, query, signal)).toMatchObject({
      state: "observed",
      observation: { reuse: "cached" },
    });
    expect(movieRequests).toBe(7);
    f.mutate(); // Exact approved revision changed, so the existing grant cannot read its cached page.
    expect(await read(second, query, signal)).toBeNull();
    expect(movieRequests).toBe(7);
    active = false;
    expect(await read(second, query, signal)).toBeNull();
    expect(movieRequests).toBe(7);
  } finally {
    resume();
    catalogue.consent.close();
  }
});

test("the approved extended Radarr page filters the full bounded stream without publishing bulk rows or stale access", async () => {
  const f = fixture("radarr");
  let active = true;
  let revokeDuringRead = false;
  let movieRequests = 0;
  const auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "local-grant" },
  };
  const connect: import("./verified-arr-status.js").VerifiedArrConnect =
    async () => ({
      ...(await f.connect()),
      async exchangeMovieStream(request, signal, receive) {
        expect(request.path).toBe("/private/api/v3/movie");
        expect(request.headers["X-Api-Key"]).toBe(key);
        movieRequests++;
        return receive(
          (async function* () {
            yield Buffer.from("[");
            for (let i = 1; i <= 10_000; i++) {
              signal.throwIfAborted();
              if (revokeDuringRead && i === 501) active = false;
              yield Buffer.from(
                (i === 1 ? "" : ",") +
                  JSON.stringify({
                    id: i,
                    title: "Film " + String(i).padStart(5, "0"),
                    year: i % 2 ? 2026 : 2027,
                    monitored: true,
                    hasFile: true,
                    unprojected: "x".repeat(140),
                  }),
              );
            }
            yield Buffer.from("]");
          })(),
          "application/json",
        );
      },
    });
  const catalogue = createLocalMcpAdminConsentCatalogue(
    { ...f.options, connect },
    [draftId],
    async () => (active ? auth : null),
    true,
  );
  const { signal } = f.permission;
  const read = catalogue.readPage;
  const query = { source: draftId, extendedRadarr: true, page: 500 };
  expect(await read(auth, query, signal)).toBeNull();
  expect(movieRequests).toBe(0);
  expect(f.paths).toEqual([]);
  expect(
    await catalogue.consent.activate({
      id: "local-grant",
      accountId: "admin",
      clientId: "test-client",
      sources: [draftId],
      stillSignedIn: async () => active,
    }),
  ).toBe(true);
  expect(await read(auth, { source: draftId, page: 500 }, signal)).toBeNull();
  expect(movieRequests).toBe(0);
  const last = await read(auth, query, signal);
  expect(last).toMatchObject({
    state: "observed",
    kind: "radarr",
    totalMatches: 10_000,
    page: 500,
    nextPage: null,
  });
  expect(last?.state === "observed" && last.rows).toHaveLength(20);
  expect(last?.state === "observed" && last.rows.at(-1)?.title).toBe(
    "Film 10000",
  );
  const filtered = await read(
    auth,
    { ...query, year: 2027, page: 250 },
    signal,
  );
  expect(filtered).toMatchObject({
    state: "observed",
    totalMatches: 5000,
    page: 250,
    nextPage: null,
  });
  expect(
    filtered?.state === "observed" &&
      filtered.rows.every(({ year }) => year === 2027),
  ).toBe(true);
  revokeDuringRead = true;
  expect(await read(auth, query, signal)).toBeNull();
  expect(movieRequests).toBe(3);
  expect(f.paths).toEqual(Array(3).fill("/private/api/v3/system/status"));
});

test("queue reads are bound to an exact approved source and rechecked after transport", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    f.queue.totalRecords = 1;
    f.queue.records = [
      {
        id: 8,
        title: "Test",
        status: "downloading",
        size: 100,
        sizeleft: 80,
        protocol: "usenet",
        trackedDownloadStatus: "ok",
        quality: { quality: { resolution: 1080 } },
        estimatedCompletionTime: new Date(Date.now() + 60_000).toISOString(),
        downloadId: "private-token",
        outputPath: "/private/path",
        statusMessages: ["private-error"],
      },
    ];
    const query = { source: draftId, page: 1 };
    expect(
      await inspect.inspectQueue(
        "admin",
        { ...query, url: "https://invalid" },
        f.permission,
      ),
    ).toEqual({ state: "not-approved" });
    expect(f.paths).toEqual([]);
    const answer = await inspect.inspectQueue("admin", query, f.permission);
    expect(answer).toMatchObject({
      state: "observed",
      kind,
      totalRecords: 1,
      rows: [
        {
          state: "downloading",
          progress: 20,
          telemetry: {
            protocol: "usenet",
            reportedResolution: 1080,
            estimateProvenance: "native",
            nativeMessageReported: true,
          },
        },
      ],
      pageSummary: {
        scope: "current-page-entries-not-deduplicated",
        entries: 1,
        states: { downloading: 1 },
        sizeKnownEntries: 1,
        sizeBytes: 100,
        remainingKnownEntries: 1,
        remainingBytes: 80,
      },
    });
    for (const secret of ["private-token", "/private/path", "private-error"])
      expect(JSON.stringify(answer)).not.toContain(secret);
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/queue?page=1&pageSize=25",
    ]);
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/queue?")) f.mutate();
    };
    expect(
      await inspect.inspectQueue("admin", query, f.permission),
    ).not.toHaveProperty("rows");
  }
});

test("an independently approved queue pair drops a revoked first observation", async () => {
  const other = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2";
  const host = "second.fixture.invalid",
    addr = "192.168.10.12",
    url = "https://" + host + "/private/";
  const first = fixture("sonarr");
  const second = fixture("radarr", {
    draftId: other,
    identity: host,
    address: addr,
    baseUrl: url,
  });
  const shares = parsePrivateArrApproval({
    version: 1,
    sources: [
      { draftId, baseUrl, address, keySha256: "ab".repeat(32) },
      {
        draftId: other,
        baseUrl: url,
        address: addr,
        keySha256: "ab".repeat(32),
      },
    ],
  });
  first.queue.totalRecords = second.queue.totalRecords = 1;
  first.queue.records = [
    { id: 8, title: "Same", status: "queued", protocol: "torrent" },
  ];
  second.queue.records = [
    { id: 8, title: "Same", status: "downloading", protocol: "torrent" },
  ];
  let auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "first-only" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    {
      ...first.options,
      approval: shares,
      store: {
        readPrivateArrDraftBinding: async (_actor, id) =>
          id === draftId ? first.binding() : second.binding(),
        readApprovedArrDraftKey: async (_actor, id) =>
          id === draftId ? first.readKey() : second.readKey(),
      },
      connect: async (target) =>
        target.address === address ? first.connect() : second.connect(),
    },
    [draftId, other],
    async () => auth,
  );
  const grant = {
    id: "first-only",
    clientId: auth.clientId,
    accountId: "admin",
    stillSignedIn: async () => true,
  };
  const query = {
    firstSource: draftId,
    secondSource: other,
    filters: { protocol: "torrent" },
  };
  const signal = first.permission.signal;
  const read = catalogue.readPage.readQueuePair;
  try {
    expect(
      await catalogue.consent.activate({ ...grant, sources: [draftId] }),
    ).toBe(true);
    expect(await read(auth, query, signal)).toMatchObject({
      state: "partial",
      reportedEntries: 1,
      first: {
        state: "observed",
        kind: "sonarr",
        appliedFilters: { protocol: "torrent" },
      },
      second: { state: "unavailable" },
    });
    expect(second.paths).toEqual([]);
    auth = { ...auth, extra: { ...auth.extra, consentId: "both" } };
    expect(
      await catalogue.consent.activate({
        ...grant,
        id: "both",
        sources: [draftId, other],
      }),
    ).toBe(true);
    expect(await read(auth, query, signal)).toMatchObject({
      state: "observed",
      reportedEntries: 2,
    });
    second.onRead.callback = () => {
      if (second.paths.at(-1)?.includes("/queue?")) first.mutate();
    };
    expect(await read(auth, query, signal)).toMatchObject({
      state: "partial",
      reportedEntries: 1,
      first: { state: "unavailable" },
      second: { state: "observed", kind: "radarr" },
    });
    expect(catalogue.consent.revokeSource("admin", "both", draftId)).toBe(
      false,
    );
    expect(catalogue.consent.revokeSource("admin", "both", other)).toBe(true);
    expect(await read(auth, query, signal)).toBeNull();
  } finally {
    catalogue.consent.close();
  }
});

test("approved native history does not leak raw details and revalidates the draft", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    f.history.totalRecords = 2;
    f.history.records = [
      {
        id: 1,
        eventType: "downloadFolderImported",
        movieId: 2,
        movie: { id: 2, title: "Film" },
        seriesId: 8,
        episodeId: 9,
        series: { id: 8, title: "Série" },
        episode: { id: 9, title: "Épisode" },
        sourceTitle: "/private/source",
        downloadId: "secret-id",
        data: { path: "/private/path" },
        date: "2026-12-21T00:02:00Z",
      },
      {
        id: 2,
        eventType: "downloadFailed",
        movieId: 2,
        seriesId: 8,
        episodeId: 9,
        downloadId: "secret-id",
        date: "2026-12-21T00:01:00Z",
      },
    ];
    const query = { source: draftId, page: 1 };
    expect(
      await inspect.inspectHistory(
        "admin",
        { ...query, path: "/history/failed" },
        f.permission,
      ),
    ).toEqual({ state: "not-approved" });
    expect(f.paths).toEqual([]);
    const answer = await inspect.inspectHistory("admin", query, f.permission);
    expect(answer).toMatchObject({
      state: "observed",
      kind,
      totalRecords: 2,
      rows: [{ event: "import-recorded" }, { event: "failure-recorded" }],
      nativeEventGroups: {
        groups: [
          {
            eventIds: [1, 2],
            multipleReportedOutcomes: true,
            eventSpanSeconds: 60,
          },
        ],
      },
    });
    expect(JSON.stringify(answer)).not.toContain("secret-id");
    expect(JSON.stringify(answer)).not.toContain("/private/");
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
        (kind === "sonarr"
          ? "includeSeries=true&includeEpisode=true"
          : "includeMovie=true"),
    ]);
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/history?")) f.mutate();
    };
    expect(
      await inspect.inspectHistory("admin", query, f.permission),
    ).not.toHaveProperty("rows");
  }
});

test("media evidence checks exact resource, scope, native filtered pages and binding", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    const q = { source: draftId, kind, nativeId: 8 };
    f.queue.totalRecords = 1;
    f.queue.records = [
      {
        id: 3,
        seriesId: 8,
        movieId: 8,
        title: "Transfert fictif",
        status: "downloading",
        size: 100,
        sizeleft: 20,
        downloadId: "secret-id",
      },
    ];
    f.history.totalRecords = 1;
    f.history.records = [
      {
        id: 4,
        seriesId: 8,
        movieId: 8,
        episodeId: 9,
        eventType: "downloadFolderImported",
        sourceTitle: "/private/path",
        downloadId: "secret-id",
      },
    ];
    expect(
      await inspect.inspectMediaEvidence(
        "admin",
        { ...q, nativeId: 0 },
        f.permission,
      ),
    ).toBeNull();
    expect(
      await inspect.inspectMediaEvidence(
        "admin",
        { ...q, kind: kind === "radarr" ? "sonarr" : "radarr" },
        f.permission,
      ),
    ).toBeNull();
    expect(f.paths).toEqual([]);
    const answer = await inspect.inspectMediaEvidence("admin", q, f.permission);
    expect(answer).toMatchObject({
      state: "observed",
      media: {
        kind,
        nativeId: 8,
        title: "Média fictif",
        fileState: "reported",
        episodeFileCount: kind === "sonarr" ? 2 : null,
      },
      queue: { rows: [{ progress: 80 }] },
      history: { rows: [{ event: "import-recorded" }] },
      diskEvidence: "not-checked",
      transferCorrelation:
        kind === "radarr" ? "native-page-links" : "not-established",
      nativeTransferLinks: {
        links: kind === "radarr" ? [{ queueId: 3, eventId: 4 }] : [],
      },
    });
    expect(JSON.stringify(answer)).not.toMatch(
      /secret-id|private\/path|not-for-display/,
    );
    const filter = kind === "sonarr" ? "seriesIds=8" : "movieIds=8";
    expect(f.paths).toHaveLength(4);
    expect(f.paths).toEqual(
      expect.arrayContaining([
        "/private/api/v3/system/status",
        "/private/api/v3/" + (kind === "sonarr" ? "series" : "movie") + "/8",
        "/private/api/v3/queue?page=1&pageSize=25&" + filter,
        "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
          (kind === "sonarr"
            ? "includeSeries=true&includeEpisode=true"
            : "includeMovie=true") +
          "&" +
          filter,
      ]),
    );
    if (kind === "sonarr") {
      f.queue.records = [
        { id: 3, seriesId: 8, episodeId: 9, downloadId: "secret-id" },
      ];
      expect(
        await inspect.inspectMediaEvidence("admin", q, f.permission),
      ).toMatchObject({
        transferCorrelation: "native-page-links",
        nativeTransferLinks: { links: [{ queueId: 3, eventId: 4 }] },
      });
    }
    f.queue.records = [
      { id: 1, movieId: 99, seriesId: 99, title: "Wrong media" },
    ];
    f.history.totalRecords = 2;
    f.history.records.push({
      id: 5,
      seriesId: 8,
      movieId: 8,
      episodeId: 9,
      eventType: "downloadFailed",
      downloadId: "secret-id",
    });
    expect(
      await inspect.inspectMediaEvidence("admin", q, f.permission),
    ).toMatchObject({
      state: "partial",
      queue: { state: "unavailable" },
      history: {
        state: "observed",
        nativeEventGroups: {
          groups: [{ eventIds: [4, 5], multipleReportedOutcomes: true }],
        },
      },
      transferCorrelation: "not-established",
    });
    f.history.totalRecords = 1;
    f.history.records = [{ id: 1, movieId: 99, seriesId: 99 }];
    expect(
      await inspect.inspectMediaEvidence("admin", q, f.permission),
    ).toMatchObject({
      state: "partial",
      queue: { state: "unavailable" },
      history: { state: "unavailable" },
    });
    f.selectedMedia.value.id = 99;
    f.paths.length = 0;
    expect(
      await inspect.inspectMediaEvidence("admin", q, f.permission),
    ).toBeNull();
    expect(f.paths).toHaveLength(2);
    f.selectedMedia.value.id = 8;
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/history?")) f.mutate();
    };
    expect(
      await inspect.inspectMediaEvidence("admin", q, f.permission),
    ).toBeNull();
  }
});

test("MCP media evidence respects individual consent and revocation without another network read", async () => {
  const f = fixture("radarr");
  const auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "media-only" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
  );
  const query = { source: draftId, kind: "radarr", nativeId: 8 };
  f.queue.totalRecords = 1;
  f.queue.records = [{ id: 31, movieId: 8, downloadId: "private-transfer" }];
  f.history.totalRecords = 2;
  f.history.records = [
    {
      id: 41,
      movieId: 8,
      downloadId: "private-transfer",
      eventType: "grabbed",
    },
    {
      id: 42,
      movieId: 8,
      downloadId: "private-transfer",
      eventType: "downloadFailed",
    },
  ];
  try {
    expect(
      await catalogue.readPage.readMediaEvidence(
        auth,
        query,
        f.permission.signal,
      ),
    ).toBeNull();
    expect(f.paths).toEqual([]);
    expect(
      await catalogue.consent.activate({
        id: "media-only",
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    expect(
      await catalogue.readPage.readMediaEvidence(
        auth,
        query,
        f.permission.signal,
      ),
    ).toMatchObject({
      state: "observed",
      media: { nativeId: 8 },
      transferCorrelation: "native-page-links",
      nativeTransferLinks: {
        links: [
          { queueId: 31, eventId: 41 },
          { queueId: 31, eventId: 42 },
        ],
      },
      history: {
        nativeEventGroups: {
          groups: [
            {
              eventIds: [41, 42],
              evidence: ["grab-recorded", "failure-recorded"],
            },
          ],
        },
      },
    });
    expect(f.paths).toHaveLength(4);
    expect(
      await catalogue.readPage.readHistory(
        auth,
        { source: draftId },
        f.permission.signal,
      ),
    ).toMatchObject({
      state: "observed",
      nativeEventGroups: {
        groups: [
          {
            eventIds: [41, 42],
            evidence: ["grab-recorded", "failure-recorded"],
          },
        ],
      },
    });
    expect(f.paths).toHaveLength(6);
    expect(catalogue.consent.revokeSource("admin", "media-only", draftId)).toBe(
      true,
    );
    expect(
      await catalogue.readPage.readMediaEvidence(
        auth,
        query,
        f.permission.signal,
      ),
    ).toBeNull();
    expect(
      await catalogue.readPage.readHistory(
        auth,
        { source: draftId },
        f.permission.signal,
      ),
    ).toBeNull();
    expect(f.paths).toHaveLength(6);
  } finally {
    catalogue.consent.close();
  }
});

test("media evidence serializes every binding, session and key check on the single-operation startup lease", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    let active = false,
      overlaps = 0;
    async function lease<T>(operation: () => Promise<T>): Promise<T | null> {
      if (active) {
        overlaps++;
        return null;
      }
      active = true;
      try {
        await Promise.resolve();
        return await operation();
      } finally {
        active = false;
      }
    }
    const inspect = createPrivateArrDraftInspection(
      {
        ...f.options,
        store: {
          readPrivateArrDraftBinding: () => lease(() => f.binding()),
          readApprovedArrDraftKey: () => lease(() => f.readKey()),
        },
      },
      "private-web",
    );
    const result = await inspect.inspectMediaEvidence(
      "admin",
      { source: draftId, kind, nativeId: 8 },
      {
        signal: f.permission.signal,
        stillSignedIn: async () => Boolean(await lease(async () => true)),
      },
    );
    expect(result).toMatchObject({
      state: "observed",
      queue: { state: "observed", totalRecords: 0 },
      history: { state: "observed", totalRecords: 0 },
    });
    expect(overlaps).toBe(0);
    expect(f.paths).toHaveLength(4);
    expect(f.paths[2]).toContain("/queue?");
    expect(f.paths[3]).toContain("/history?");
    f.paths.length = 0;
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/queue?")) f.mutate();
    };
    expect(
      await inspect.inspectMediaEvidence(
        "admin",
        { source: draftId, kind, nativeId: 8 },
        f.permission,
      ),
    ).toBeNull();
    expect(f.paths).toHaveLength(3);
    expect(f.paths[2]).toContain("/queue?");
  }
});

test("native queue and history filters narrow the exact approved media before pagination and never return out-of-filter rows", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind),
      inspect = createPrivateArrDraftInspection(f.options, "private-web");
    const queueFilters = {
      nativeStatus: "downloading",
      protocol: "torrent",
    } as const;
    const historyFilters = { event: "ignored-recorded" } as const;
    f.queue.totalRecords = 1;
    f.queue.records = [
      {
        id: 1,
        movieId: 8,
        seriesId: 8,
        status: "downloading",
        protocol: "torrent",
      },
    ];
    f.history.totalRecords = 1;
    f.history.records = [
      { id: 2, movieId: 8, seriesId: 8, eventType: "downloadIgnored" },
    ];
    const nativeCode = kind === "sonarr" ? 7 : 9;
    const queryPath =
      "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
      (kind === "sonarr"
        ? "includeSeries=true&includeEpisode=true"
        : "includeMovie=true");
    expect(
      await inspect.inspectQueue(
        "admin",
        { source: draftId, filters: { nativeStatus: "bad&path=/" } },
        f.permission,
      ),
    ).toMatchObject({ state: "not-approved" });
    expect(f.paths).toEqual([]);
    expect(
      await inspect.inspectQueue(
        "admin",
        { source: draftId, filters: queueFilters },
        f.permission,
      ),
    ).toMatchObject({ state: "observed", appliedFilters: queueFilters });
    expect(f.paths.at(-1)).toBe(
      "/private/api/v3/queue?page=1&pageSize=25&status=downloading&protocol=torrent",
    );
    expect(
      await inspect.inspectHistory(
        "admin",
        { source: draftId, filters: historyFilters },
        f.permission,
      ),
    ).toMatchObject({ state: "observed", appliedFilters: historyFilters });
    expect(f.paths.at(-1)).toBe(queryPath + "&eventType=" + nativeCode);
    const mediaQuery = {
      source: draftId,
      kind,
      nativeId: 8,
      queueFilters,
      historyFilters,
    };
    expect(
      await inspect.inspectMediaEvidence("admin", mediaQuery, f.permission),
    ).toMatchObject({
      state: "observed",
      queue: { appliedFilters: queueFilters },
      history: { appliedFilters: historyFilters },
    });
    const idFilter = kind === "sonarr" ? "seriesIds=8" : "movieIds=8";
    expect(f.paths.slice(-2)).toEqual([
      "/private/api/v3/queue?page=1&pageSize=25&" +
        idFilter +
        "&status=downloading&protocol=torrent",
      queryPath + "&" + idFilter + "&eventType=" + nativeCode,
    ]);
    f.queue.records = [
      {
        id: 1,
        movieId: 8,
        seriesId: 8,
        status: "downloading",
        protocol: "usenet",
      },
    ];
    f.history.records = [
      { id: 2, movieId: 8, seriesId: 8, eventType: "downloadFailed" },
    ];
    expect(
      await inspect.inspectMediaEvidence("admin", mediaQuery, f.permission),
    ).toMatchObject({
      state: "partial",
      queue: { state: "unavailable" },
      history: { state: "unavailable" },
    });
  }
});

test("queue comparison is opt-in, exact binding/session/page, fresh on invalid proof and revoked access", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    const epoch = Date.parse("2026-12-22T00:00:00Z");
    vi.setSystemTime(epoch);
    let tick = 100;
    const f = fixture("radarr"),
      inspect = createPrivateArrDraftInspection(f.options, "private-web", {
        queueComparisonClock: () => tick,
      });
    const permission = { ...f.permission, selectionScope: "web-session-a" };
    const query = { source: draftId, page: 1, comparison: {} };
    f.queue.totalRecords = 1;
    f.queue.records = [
      {
        id: 31,
        movieId: 8,
        downloadId: "private-transfer",
        status: "downloading",
        trackedDownloadState: "downloading",
        trackedDownloadStatus: "ok",
        size: 100_000,
        sizeleft: 80_000,
        added: "2026-12-21T23:00:00Z",
      },
    ];
    const initial = await inspect.inspectQueue("admin", query, permission);
    expect(initial).toMatchObject({
      state: "observed",
      comparison: { state: "baseline-captured", rows: [] },
    });
    if (initial.state !== "observed" || !initial.comparison)
      throw Error("missing baseline");
    const baseline = initial.comparison.observationRef;
    expect(f.paths).toHaveLength(2);
    expect(JSON.stringify(initial)).not.toContain("private-transfer");
    tick += 7200_000;
    vi.setSystemTime(epoch + 7200_000);
    const compared = { ...query, comparison: { baseline } };
    const answer = await inspect.inspectQueue("admin", compared, permission);
    expect(answer).toMatchObject({
      state: "observed",
      comparison: {
        state: "compared",
        rows: [{ queueId: 31, state: "possible-stagnation", bytesMoved: 0 }],
      },
    });
    expect(f.paths).toHaveLength(4);
    expect(
      await inspect.inspectQueue("admin", compared, {
        ...permission,
        selectionScope: "web-session-b",
      }),
    ).toMatchObject({
      state: "observed",
      comparison: { state: "baseline-unavailable", rows: [] },
    });
    expect(
      await inspect.inspectQueue(
        "admin",
        { ...compared, filters: { nativeStatus: "downloading" } },
        permission,
      ),
    ).toMatchObject({
      state: "observed",
      comparison: { state: "baseline-unavailable", rows: [] },
    });
    expect(
      await inspect.inspectQueue(
        "admin",
        { source: draftId, page: 1 },
        permission,
      ),
    ).not.toHaveProperty("comparison");
    expect(
      await inspect.inspectQueue("admin", compared, f.permission),
    ).not.toHaveProperty("comparison");
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/queue?")) f.mutate();
    };
    expect(
      await inspect.inspectQueue("admin", compared, permission),
    ).not.toHaveProperty("comparison");
  } finally {
    vi.useRealTimers();
  }
});

test("MCP queue comparison remains bound to verified grant across refreshed token without an extra GET", async () => {
  vi.useFakeTimers({ toFake: ["Date", "performance"] });
  const f = fixture("radarr");
  let auth = {
    token: "mock-initial",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "queue-compare" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
  );
  try {
    f.queue.totalRecords = 1;
    f.queue.records = [
      {
        id: 31,
        movieId: 8,
        downloadId: "private-transfer",
        status: "downloading",
        trackedDownloadState: "downloading",
        trackedDownloadStatus: "ok",
        size: 100_000,
        sizeleft: 80_000,
        added: "2026-01-01T00:00:00Z",
      },
    ];
    const query = { source: draftId, comparison: {} };
    expect(
      await catalogue.readPage.readQueue(auth, query, f.permission.signal),
    ).toBeNull();
    expect(f.paths).toEqual([]);
    expect(
      await catalogue.consent.activate({
        id: "queue-compare",
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    const initial = await catalogue.readPage.readQueue(
      auth,
      query,
      f.permission.signal,
    );
    if (initial?.state !== "observed" || !initial.comparison)
      throw Error("missing MCP baseline");
    expect(initial.comparison.state).toBe("baseline-captured");
    const baseline = initial.comparison.observationRef;
    vi.advanceTimersByTime(120_000);
    auth = {
      ...auth,
      token: "mock-refreshed",
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    };
    const compared = { source: draftId, comparison: { baseline } };
    expect(
      await catalogue.readPage.readQueue(auth, compared, f.permission.signal),
    ).toMatchObject({
      state: "observed",
      comparison: {
        state: "compared",
        rows: [{ queueId: 31, state: "unchanged" }],
      },
    });
    expect(f.paths).toHaveLength(4);
    expect(
      catalogue.consent.revokeSource("admin", "queue-compare", draftId),
    ).toBe(true);
    expect(
      await catalogue.readPage.readQueue(auth, compared, f.permission.signal),
    ).toBeNull();
    expect(f.paths).toHaveLength(4);
    // New consent is not a continuation of the old observation scope.
    auth = {
      ...auth,
      token: "mock-new-consent",
      extra: { ...auth.extra, consentId: "new-queue-consent" },
    };
    expect(
      await catalogue.consent.activate({
        id: "new-queue-consent",
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    expect(
      await catalogue.readPage.readQueue(auth, compared, f.permission.signal),
    ).toMatchObject({
      state: "observed",
      comparison: { state: "baseline-unavailable", rows: [] },
    });
    expect(f.paths).toHaveLength(6);
    vi.advanceTimersByTime(7200_000);
    auth = {
      ...auth,
      token: "mock-expired-consent-refresh",
      expiresAt: Math.floor(Date.now() / 1000) + 60,
    };
    expect(
      await catalogue.readPage.readQueue(auth, compared, f.permission.signal),
    ).toBeNull();
    expect(f.paths).toHaveLength(6);
  } finally {
    catalogue.consent.close();
    vi.useRealTimers();
  }
});

test("private interactive release search is explicit and caches only within the still approved scope", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    const target =
      kind === "radarr"
        ? { kind: "film", movieId: 8, tmdbId: 401 }
        : {
            kind: "episode",
            seriesId: 8,
            seasonNumber: 1,
            episodeNumber: 1,
            episodeId: 91,
          };
    const request = { source: draftId, target };
    expect(
      await inspect.inspectReleases("admin", request, f.permission),
    ).toEqual({ status: "unavailable" });
    expect(f.paths).toEqual([]);
    const permission = { ...f.permission, selectionScope: "verified-session" };
    f.releases.rows = [
      {
        approved: true,
        rejected: false,
        temporarilyRejected: false,
        downloadAllowed: true,
        title: "Fixture 1080p",
        size: 125,
        customFormatScore: 4,
        ...(kind === "radarr"
          ? { mappedMovieId: 8, tmdbId: 401 }
          : {
              mappedSeriesId: 8,
              mappedSeasonNumber: 1,
              mappedEpisodeNumbers: [1],
              fullSeason: false,
            }),
      },
    ];
    f.releases.rows.push({
      ...(f.releases.rows[0] as object),
      title: "Fixture 720p",
      size: 65,
      customFormatScore: -3,
      rejected: true,
      rejections: ["Release is blocklisted"],
    });
    expect(
      await inspect.inspectReleases(
        "admin",
        { ...request, compareRanks: [1, 2] },
        permission,
      ),
    ).toEqual({ status: "unavailable" });
    expect(f.paths).toEqual([]);
    const page = await inspect.inspectReleases("admin", request, permission);
    expect(page).toMatchObject({
      status: "observed",
      compatible: 1,
      rows: [{ title: "Fixture 1080p" }],
      feedHealth: "unverified",
    });
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      kind === "radarr"
        ? "/private/api/v3/movie/8"
        : "/private/api/v3/episode?seriesId=8",
      kind === "radarr"
        ? "/private/api/v3/release?movieId=8"
        : "/private/api/v3/release?episodeId=91",
    ]);
    if (page.status !== "observed")
      throw new Error("Expected observed release page");
    expect(
      await inspect.inspectReleases(
        "admin",
        { ...request, sessionId: page.sessionId, filter: "all" },
        permission,
      ),
    ).toMatchObject({
      sessionId: page.sessionId,
      observedAt: page.observedAt,
      filter: "all",
    });
    expect(
      await inspect.inspectReleases(
        "admin",
        { ...request, sessionId: page.sessionId, compareRanks: [1, 2] },
        permission,
      ),
    ).toMatchObject({
      comparison: {
        status: "observed",
        first: { title: "Fixture 1080p" },
        second: {
          title: "Fixture 720p",
          decision: "rejected",
          knownRejections: ["Release is blocklisted"],
        },
        difference: { sizeBytes: -60, customFormatScore: -7, resolution: null },
      },
    });
    expect(f.paths).toHaveLength(3);
    expect(
      await inspect.inspectReleases(
        "admin",
        { ...request, sessionId: page.sessionId },
        { ...permission, selectionScope: "other" },
      ),
    ).toEqual({ status: "unavailable" });
    f.mutate();
    expect(
      await inspect.inspectReleases(
        "admin",
        { ...request, sessionId: page.sessionId },
        permission,
      ),
    ).toEqual({ status: "unavailable" });
    expect(f.paths).toHaveLength(3);
    expect(f.issued.every((copy) => copy.every((byte) => byte === 0))).toBe(
      true,
    );
  }
});

test("MCP interactive search retains only a verified grant-bound observation", async () => {
  const f = fixture("radarr");
  let auth = {
    token: "mock-initial",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "release-observation" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
  );
  const read = (input: unknown) =>
    catalogue.readPage.readReleases(auth, input, f.permission.signal);
  const query = { source: draftId, target: { kind: "film", movieId: 8 } };
  try {
    expect(await read(query)).toBeNull();
    expect(f.paths).toEqual([]);
    expect(
      await catalogue.consent.activate({
        id: auth.extra.consentId,
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    const page = await read(query);
    if (page?.status !== "empty") throw Error("Expected empty observation");
    expect(page.feedHealth).toBe("unverified");
    expect(f.paths).toHaveLength(3);
    const cached = { ...query, sessionId: page.sessionId, filter: "all" };
    auth = { ...auth, token: "mock-refreshed" };
    expect(await read(cached)).toMatchObject({
      status: "empty",
      observedAt: page.observedAt,
      sessionId: page.sessionId,
    });
    expect(f.paths).toHaveLength(3);
    expect(
      catalogue.consent.revokeSource("admin", auth.extra.consentId, draftId),
    ).toBe(true);
    expect(await read(cached)).toBeNull();
    auth = {
      ...auth,
      token: "mock-new",
      extra: { ...auth.extra, consentId: "release-observation-2" },
    };
    expect(
      await catalogue.consent.activate({
        id: auth.extra.consentId,
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    expect(await read(cached)).toEqual({ status: "unavailable" });
    expect(f.paths).toHaveLength(3);
  } finally {
    catalogue.consent.close();
  }
});

test("native search never follows a mismatched target or publishes after binding changes", async () => {
  const f = fixture("radarr");
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  const permission = { ...f.permission, selectionScope: "verified-session" };
  const query = {
    source: draftId,
    target: { kind: "film", movieId: 8, tmdbId: 401 },
  };
  expect(
    await inspect.inspectReleases(
      "admin",
      { ...query, target: { ...query.target, tmdbId: 402 } },
      permission,
    ),
  ).toEqual({ status: "unavailable" });
  expect(f.paths).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
  ]);
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/release?")) f.mutate();
  };
  expect(await inspect.inspectReleases("admin", query, permission)).toEqual({
    status: "unavailable",
  });
  expect(f.paths).toHaveLength(5);
  expect(f.issued.every((copy) => copy.every((byte) => byte === 0))).toBe(true);
});

test("matches the current native file with a second media pointer, never exposes stale or foreign data", async () => {
  const f = fixture("radarr"),
    inspect = createPrivateArrDraftInspection(f.options, "private-web"),
    permission = { ...f.permission, selectionScope: "session-current-file" };
  const request = {
    source: draftId,
    target: { kind: "film", movieId: 8, tmdbId: 401 },
  };
  f.releases.rows = [
    {
      approved: true,
      rejected: false,
      temporarilyRejected: false,
      downloadAllowed: true,
      title: "Fixture 1080p",
      mappedMovieId: 8,
      tmdbId: 401,
      size: 125,
      customFormatScore: 4,
      quality: { quality: { id: 5, name: "HDTV", resolution: 1080 } },
      languages: [{ id: 1, name: "English" }],
    },
  ];
  f.selectedMedia.value.movieFileId = 0;
  f.selectedMedia.value.hasFile = false;
  const page = await inspect.inspectReleases("admin", request, permission);
  if (page.status !== "observed") throw Error("Expected observed release page");
  const compare = { ...request, sessionId: page.sessionId, compareFileRank: 1 };
  const baseline = f.paths.length;
  expect(
    await inspect.inspectReleases(
      "admin",
      { ...request, compareFileRank: 1 },
      permission,
    ),
  ).toEqual({ status: "unavailable" });
  expect(
    await inspect.inspectReleases("admin", compare, {
      ...permission,
      selectionScope: "other",
    }),
  ).toEqual({ status: "unavailable" });
  expect(
    await inspect.inspectReleases(
      "admin",
      { ...compare, compareFileRank: 2 },
      permission,
    ),
  ).toMatchObject({ fileComparison: { status: "rank-unavailable", rank: 2 } });
  expect(f.paths).toHaveLength(baseline);
  expect(
    await inspect.inspectReleases("admin", compare, permission),
  ).toMatchObject({ fileComparison: { status: "no-file", rank: 1 } });
  expect(f.paths.slice(baseline)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
  ]);
  f.selectedMedia.value.movieFileId = 71;
  f.selectedMedia.value.hasFile = true;
  f.currentFile.value = {
    id: 71,
    movieId: 8,
    size: 65,
    quality: { quality: { id: 4, name: "720p", resolution: 720 } },
    customFormatScore: -3,
    languages: [{ id: 2, name: "French" }],
    mediaInfo: { resolution: "1280x720" },
    path: "/secret/file.mkv",
  };
  const before = f.paths.length;
  const compared = await inspect.inspectReleases("admin", compare, permission);
  expect(compared).toMatchObject({
    fileComparison: {
      status: "observed",
      rank: 1,
      file: { fileId: 71, sizeBytes: 65, mediaResolution: "1280x720" },
      difference: {
        sizeBytes: 60,
        customFormatScore: 7,
        resolution: 360,
        languagesOnlyInCandidate: ["English"],
        languagesOnlyInFile: ["French"],
      },
    },
  });
  expect(JSON.stringify(compared)).not.toContain("/secret/");
  expect(f.paths.slice(before)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
    "/private/api/v3/moviefile/71",
    "/private/api/v3/movie/8",
  ]);
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/moviefile/"))
      f.selectedMedia.value.movieFileId = 72;
  };
  expect(
    await inspect.inspectReleases("admin", compare, permission),
  ).toMatchObject({ fileComparison: { status: "changed", rank: 1 } });
  f.selectedMedia.value.movieFileId = 71;
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/moviefile/"))
      f.selectedMedia.value.movieFileId = undefined;
  };
  expect(
    await inspect.inspectReleases("admin", compare, permission),
  ).toMatchObject({ fileComparison: { status: "ambiguous", rank: 1 } });
  f.selectedMedia.value.movieFileId = 71;
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/moviefile/")) f.mutate();
  };
  expect(await inspect.inspectReleases("admin", compare, permission)).toEqual({
    status: "unavailable",
  });
});

test("refuses packs and shared episode files without equating their size to an episode", async () => {
  const f = fixture("sonarr"),
    inspect = createPrivateArrDraftInspection(f.options, "private-web"),
    permission = { ...f.permission, selectionScope: "episode-current-file" };
  const target = {
    kind: "episode",
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
    episodeId: 91,
  };
  const request = { source: draftId, target, filter: "all" };
  const release = {
    approved: true,
    rejected: false,
    temporarilyRejected: false,
    downloadAllowed: true,
    mappedSeriesId: 8,
    mappedSeasonNumber: 1,
    mappedEpisodeNumbers: [1],
    fullSeason: false,
    size: 125,
  };
  f.releases.rows = [
    release,
    { ...release, fullSeason: true, mappedEpisodeNumbers: [1, 2], size: 240 },
  ];
  f.episodeOverride.value = [
    {
      id: 91,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: true,
      episodeFileId: 71,
    },
    {
      id: 92,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: true,
      episodeFileId: 71,
    },
  ];
  const page = await inspect.inspectReleases("admin", request, permission);
  if (page.status !== "observed")
    throw Error("Expected observed episode releases");
  const before = f.paths.length;
  expect(
    await inspect.inspectReleases(
      "admin",
      { ...request, sessionId: page.sessionId, compareFileRank: 2 },
      permission,
    ),
  ).toMatchObject({ fileComparison: { status: "pack", rank: 2 } });
  expect(f.paths).toHaveLength(before);
  expect(
    await inspect.inspectReleases(
      "admin",
      { ...request, sessionId: page.sessionId, compareFileRank: 1 },
      permission,
    ),
  ).toMatchObject({ fileComparison: { status: "shared-file", rank: 1 } });
  expect(f.paths.slice(before)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/episode?seriesId=8",
  ]);
  f.episodeOverride.value = [
    {
      id: 91,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: true,
      episodeFileId: 71,
    },
  ];
  f.currentFile.value = { id: 71, seriesId: 9, seasonNumber: 1, size: 65 };
  expect(
    await inspect.inspectReleases(
      "admin",
      { ...request, sessionId: page.sessionId, compareFileRank: 1 },
      permission,
    ),
  ).toMatchObject({ fileComparison: { status: "ambiguous", rank: 1 } });
  f.currentFile.value = {
    id: 71,
    seriesId: 8,
    seasonNumber: 1,
    size: 65,
    mediaInfo: { resolution: "1920x1080" },
  };
  const result = await inspect.inspectReleases(
    "admin",
    { ...request, sessionId: page.sessionId, compareFileRank: 1 },
    permission,
  );
  expect(result).toMatchObject({
    fileComparison: {
      status: "observed",
      file: { fileId: 71, mediaResolution: "1920x1080" },
      difference: {
        sizeBytes: 60,
        customFormatScore: null,
        resolution: null,
        languagesOnlyInCandidate: null,
        languagesOnlyInFile: null,
      },
    },
  });
});

test("does not publish a file comparison after the release session expires during the native read", async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  try {
    const f = fixture("radarr"),
      inspect = createPrivateArrDraftInspection(f.options, "private-web"),
      permission = { ...f.permission, selectionScope: "short-observation" };
    const query = { source: draftId, target: { kind: "film", movieId: 8 } };
    f.selectedMedia.value.movieFileId = 71;
    f.currentFile.value = { id: 71, movieId: 8, size: 65 };
    f.releases.rows = [
      {
        approved: true,
        rejected: false,
        temporarilyRejected: false,
        downloadAllowed: true,
        mappedMovieId: 8,
        tmdbId: 401,
        size: 125,
      },
    ];
    const page = await inspect.inspectReleases("admin", query, permission);
    if (page.status !== "observed")
      throw Error("Expected observed release page");
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/moviefile/"))
        vi.advanceTimersByTime(15 * 60_000 + 1);
    };
    expect(
      await inspect.inspectReleases(
        "admin",
        { ...query, sessionId: page.sessionId, compareFileRank: 1 },
        permission,
      ),
    ).toEqual({ status: "unavailable" });
    expect(f.paths).toHaveLength(7);
  } finally {
    vi.useRealTimers();
  }
});

test("explicit preparation re-searches only the selected mapped identity with repeated exact target and current permission", async () => {
  const f = fixture("radarr"),
    inspect = createPrivateArrDraftInspection(f.options, "private-web");
  const permission = { ...f.permission, selectionScope: "prepare-session" };
  const request = {
    source: draftId,
    target: { kind: "film", movieId: 8, tmdbId: 401 },
    filter: "all",
  };
  const a = {
    approved: true,
    rejected: false,
    temporarilyRejected: false,
    downloadAllowed: true,
    rejections: [],
    mappedMovieId: 8,
    tmdbId: 401,
    guid: "https://private.invalid/a",
    indexerId: 5,
    title: "Same",
    size: 125,
  };
  const b = { ...a, guid: "https://private.invalid/b" };
  f.releases.rows = [a, b, { ...a, guid: "third", rejected: true }];
  const page = await inspect.inspectReleases("admin", request, permission);
  if (page.status !== "observed") throw Error("expected observation");
  const prepare = { ...request, sessionId: page.sessionId, prepareRank: 1 };
  const before = f.paths.length;
  expect(
    await inspect.inspectReleases(
      "admin",
      { ...prepare, prepareRank: 3 },
      permission,
    ),
  ).toMatchObject({ preparation: { status: "ineligible" } });
  expect(
    await inspect.inspectReleases("admin", prepare, {
      ...permission,
      selectionScope: "wrong",
    }),
  ).toEqual({ status: "unavailable" });
  expect(f.paths).toHaveLength(before);
  f.releases.rows = [b, a];
  expect(
    await inspect.inspectReleases("admin", prepare, permission),
  ).toMatchObject({
    preparation: {
      status: "revalidated",
      rank: 1,
      currentRank: 2,
      duplicateCheck: "not-proven",
      execution: "not-authorized",
    },
  });
  expect(f.paths.slice(before)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
    "/private/api/v3/release?movieId=8",
    "/private/api/v3/movie/8",
  ]);
  const beforeChange = f.paths.length;
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/release?")) f.mutate();
  };
  expect(await inspect.inspectReleases("admin", prepare, permission)).toEqual({
    status: "unavailable",
  });
  expect(f.paths.slice(beforeChange)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
    "/private/api/v3/release?movieId=8",
  ]);
});

test("preparation never publishes or performs a second target read after the viewing session expires mid-search", async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  try {
    const f = fixture("radarr"),
      inspect = createPrivateArrDraftInspection(f.options, "private-web");
    const permission = { ...f.permission, selectionScope: "short-preparation" };
    const query = { source: draftId, target: { kind: "film", movieId: 8 } };
    f.releases.rows = [
      {
        approved: true,
        rejected: false,
        temporarilyRejected: false,
        downloadAllowed: true,
        rejections: [],
        mappedMovieId: 8,
        tmdbId: 401,
        indexerId: 5,
        guid: "private",
        size: 125,
      },
    ];
    const page = await inspect.inspectReleases("admin", query, permission);
    if (page.status !== "observed")
      throw Error("Expected observed release page");
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/release?"))
        vi.advanceTimersByTime(15 * 60_000 + 1);
    };
    expect(
      await inspect.inspectReleases(
        "admin",
        { ...query, sessionId: page.sessionId, prepareRank: 1 },
        permission,
      ),
    ).toEqual({ status: "unavailable" });
    expect(f.paths).toHaveLength(6);
  } finally {
    vi.useRealTimers();
  }
});

test("explicit confirmation checks exact native transfer evidence, blocks matching reference and replays local receipt without reads", async () => {
  const f = fixture("radarr"),
    inspect = createPrivateArrDraftInspection(f.options, "private-web");
  const permission = { ...f.permission, selectionScope: "confirm-session" };
  const request = {
    source: draftId,
    target: { kind: "film", movieId: 8, tmdbId: 401 },
  };
  const guid = "https://private.invalid/release?token=private",
    hash = "aB".repeat(20);
  f.releases.rows = [
    {
      approved: true,
      rejected: false,
      temporarilyRejected: false,
      downloadAllowed: true,
      rejections: [],
      mappedMovieId: 8,
      tmdbId: 401,
      guid,
      indexerId: 5,
      indexer: "Fixture",
      protocol: "torrent",
      infoHash: hash,
      size: 125,
    },
  ];
  const initial = await inspect.inspectReleases("admin", request, permission);
  if (initial.status !== "observed") throw Error("initial");
  const prepare = { ...request, sessionId: initial.sessionId, prepareRank: 1 };
  const p = await inspect.inspectReleases("admin", prepare, permission);
  if (p.status !== "observed" || p.preparation?.status !== "revalidated")
    throw Error("prepare");
  const confirm = {
    ...request,
    sessionId: initial.sessionId,
    confirmPreparationRef: p.preparation.preparationRef,
  };
  const before = f.paths.length;
  expect(
    await inspect.inspectReleases("admin", confirm, {
      ...permission,
      selectionScope: "other",
    }),
  ).toEqual({ status: "unavailable" });
  expect(f.paths).toHaveLength(before);
  f.queue.totalRecords = 1;
  f.queue.records = [
    { id: 2, movieId: 8, downloadId: hash, protocol: "torrent" },
  ];
  f.history.totalRecords = 1;
  f.history.records = [
    {
      id: 3,
      movieId: 8,
      eventType: "grabbed",
      data: { Protocol: "2", Guid: guid, Indexer: "Fixture" },
    },
  ];
  const confirmed = await inspect.inspectReleases("admin", confirm, permission);
  expect(confirmed).toMatchObject({
    confirmation: {
      status: "blocked-matching-evidence",
      command: "not-sent",
      execution: "not-authorized",
      decision: "earlier-observation",
      duplicateEvidence: {
        queue: { matches: [{ rowId: 2, basis: "torrent-hash" }] },
        history: { matches: [{ rowId: 3, basis: "reported-reference" }] },
      },
    },
  });
  expect(f.paths.slice(before)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
    "/private/api/v3/queue?page=1&pageSize=25&movieIds=8",
    "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&movieIds=8",
    "/private/api/v3/movie/8",
  ]);
  expect(JSON.stringify(confirmed)).not.toMatch(
    /private\.invalid|token=private|indexerId|[a-f0-9]{64}/iu,
  );
  expect(await inspect.inspectReleases("admin", confirm, permission)).toEqual(
    confirmed,
  );
  expect(f.paths).toHaveLength(before + 5);
  f.mutate();
  expect(await inspect.inspectReleases("admin", confirm, permission)).toEqual({
    status: "unavailable",
  });
  expect(f.paths).toHaveLength(before + 5);
});

test("concurrent confirmation of one reference is admitted once, and expiry during its first page stops further reads", async () => {
  vi.useFakeTimers({ toFake: ["performance"] });
  let unblock: (() => void) | undefined;
  try {
    const f = fixture("radarr");
    function deferred() {
      let resolve!: () => void;
      const promise = new Promise<void>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    }
    const queueReached = deferred(),
      gate = deferred();
    unblock = gate.resolve;
    let hold = true;
    const inspect = createPrivateArrDraftInspection(
      {
        ...f.options,
        connect: async () => {
          const channel = await f.options.connect();
          return {
            ...channel,
            async exchange(input: Parameters<typeof channel.exchange>[0]) {
              if (hold && input.path.includes("/queue?")) {
                hold = false;
                queueReached.resolve();
                await gate.promise;
              }
              return channel.exchange(input);
            },
          };
        },
      },
      "private-web",
    );
    const permission = { ...f.permission, selectionScope: "short-confirm" };
    const query = { source: draftId, target: { kind: "film", movieId: 8 } };
    f.releases.rows = [
      {
        approved: true,
        rejected: false,
        temporarilyRejected: false,
        downloadAllowed: true,
        rejections: [],
        mappedMovieId: 8,
        tmdbId: 401,
        indexerId: 5,
        guid: "private",
        size: 125,
      },
    ];
    const page = await inspect.inspectReleases("admin", query, permission);
    if (page.status !== "observed") throw Error("page");
    const p = await inspect.inspectReleases(
      "admin",
      { ...query, sessionId: page.sessionId, prepareRank: 1 },
      permission,
    );
    if (p.status !== "observed" || p.preparation?.status !== "revalidated")
      throw Error("preparation");
    const c = {
      ...query,
      sessionId: page.sessionId,
      confirmPreparationRef: p.preparation.preparationRef,
    };
    const before = f.paths.length;
    const pending = inspect.inspectReleases("admin", c, permission);
    await queueReached.promise;
    expect(await inspect.inspectReleases("admin", c, permission)).toEqual({
      status: "busy",
    });
    // The first confirmation is still pending, not an outcome that can be replayed.
    vi.advanceTimersByTime(5 * 60_000 + 1);
    gate.resolve();
    expect(await pending).toEqual({ status: "unavailable" });
    expect(f.paths.slice(before)).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/movie/8",
      "/private/api/v3/queue?page=1&pageSize=25&movieIds=8",
    ]);
    expect(await inspect.inspectReleases("admin", c, permission)).toEqual({
      status: "unavailable",
    });
    expect(f.paths).toHaveLength(before + 3);
  } finally {
    unblock?.();
    vi.useRealTimers();
  }
});

test("MCP command journal is scoped by current consent and performs no Arr requests", async () => {
  const f = fixture("radarr");
  const auth = {
    token: "mock",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "journal-only" },
  };
  const journal = vi.fn(async () => ({
    state: "listed" as const,
    receipts: [],
    next: null,
  }));
  const query = {
    source: draftId,
    operationId: "12345678-1234-4234-8234-123456789abc",
  };
  const observe = vi.fn(async () => ({
    ...query,
    state: "unverified" as const,
    reason: "source-binding-unknown" as const,
    transfer: "not-checked" as const,
    file: "not-checked" as const,
  }));
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
    false,
    journal,
    observe,
  );
  try {
    expect(
      await catalogue.readPage.readCommandJournal(
        auth,
        { source: draftId },
        f.permission.signal,
      ),
    ).toBeNull();
    expect(journal).not.toHaveBeenCalled();
    expect(
      await catalogue.readPage.readCommandStatus(
        auth,
        query,
        f.permission.signal,
      ),
    ).toBeNull();
    expect(observe).not.toHaveBeenCalled();
    expect(
      await catalogue.consent.activate({
        id: "journal-only",
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    expect(
      await catalogue.readPage.readCommandJournal(
        auth,
        { source: draftId },
        f.permission.signal,
      ),
    ).toEqual({ state: "listed", receipts: [], next: null });
    expect(journal).toHaveBeenCalledTimes(1);
    expect(
      await catalogue.readPage.readCommandStatus(
        auth,
        query,
        f.permission.signal,
      ),
    ).toMatchObject({ state: "unverified", reason: "source-binding-unknown" });
    expect(observe).toHaveBeenCalledTimes(1);
    expect(
      catalogue.consent.revokeSource("admin", "journal-only", draftId),
    ).toBe(true);
    expect(
      await catalogue.readPage.readCommandJournal(
        auth,
        { source: draftId },
        f.permission.signal,
      ),
    ).toBeNull();
    expect(journal).toHaveBeenCalledTimes(1);
    expect(
      await catalogue.readPage.readCommandStatus(
        auth,
        query,
        f.permission.signal,
      ),
    ).toBeNull();
    expect(observe).toHaveBeenCalledTimes(1);
    expect(f.paths).toEqual([]);
  } finally {
    catalogue.consent.close();
  }
});

test("selected native transfer history re-reads the anchor and scopes exact paginated history, never exposing the transfer identifier", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    const media =
      kind === "sonarr" ? { seriesId: 8, episodeId: 9 } : { movieId: 8 };
    f.history.totalRecords = 2;
    f.history.records = [
      {
        id: 1,
        ...media,
        eventType: "grabbed",
        downloadId: "private-fixture-transfer",
      },
      {
        id: 2,
        ...media,
        eventType: "downloadFolderImported",
        downloadId: "private-fixture-transfer",
      },
    ];
    const relatedTo = { page: 1, eventId: 1 };
    const q = { source: draftId, page: 1, relatedTo };
    const result = await inspect.inspectHistory("admin", q, f.permission);
    expect(result).toMatchObject({
      state: "observed",
      kind,
      totalRecords: 2,
      fileEvidence: "not-checked",
      receiptCorrelation: "not-established",
      relatedHistory: {
        anchor: relatedTo,
        identity: "same-source-native-transfer-and-media",
        media,
      },
    });
    expect(JSON.stringify(result)).not.toContain("private-fixture-transfer");
    const base =
      "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&";
    const includes =
      kind === "sonarr"
        ? "includeSeries=true&includeEpisode=true"
        : "includeMovie=true";
    const scope =
      kind === "sonarr" ? "&seriesIds=8&episodeId=9" : "&movieIds=8";
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      base + includes,
      base + includes + scope + "&downloadId=private-fixture-transfer",
    ]);
    f.paths.length = 0;
    expect(
      await inspect.inspectHistory(
        "admin",
        { ...q, relatedTo: { ...relatedTo, eventId: 99 } },
        f.permission,
      ),
    ).not.toHaveProperty("rows");
    expect(f.paths).toEqual(["/private/api/v3/system/status", base + includes]);
    f.paths.length = 0;
    // Refuse ignored transfer filter rather than returning misleading pagination.
    f.history.records[1] = {
      id: 2,
      ...media,
      eventType: "downloadFolderImported",
      downloadId: "other-transfer",
    };
    expect(
      await inspect.inspectHistory("admin", q, f.permission),
    ).not.toHaveProperty("rows");
    expect(f.paths).toHaveLength(3);
    f.paths.length = 0;
    expect(
      await inspect.inspectHistory(
        "admin",
        { ...q, relatedTo: { ...relatedTo, downloadId: "injected" } },
        f.permission,
      ),
    ).toEqual({ state: "not-approved" });
    expect(f.paths).toHaveLength(0);
    // Revocation between anchor and scoped lookup must stop before second history GET.
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/history?")) f.mutate();
    };
    expect(
      await inspect.inspectHistory("admin", q, f.permission),
    ).not.toHaveProperty("rows");
    expect(f.paths).toHaveLength(2);
  }
});

test("queue selection reads the exact original native page and related history, not a title or a supplied download ID", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    const media =
      kind === "sonarr" ? { seriesId: 8, episodeId: 9 } : { movieId: 8 };
    const downloadId = "fixture-secret-transfer";
    const original = {
      id: 3,
      ...media,
      downloadId,
      title: "Fictional transfer",
      status: "downloading",
      protocol: "torrent",
    };
    f.queue.totalRecords = 1;
    f.queue.records = [original];
    f.history.totalRecords = 1;
    f.history.records = [
      { id: 12, ...media, downloadId, eventType: "grabbed" },
    ];
    const relatedTo = {
      page: 1,
      queueId: 3,
      filters: { nativeStatus: "downloading", protocol: "torrent" },
    };
    const q = { source: draftId, page: 1, relatedTo };
    const result = await inspect.inspectHistory("admin", q, f.permission);
    expect(result).toMatchObject({
      state: "observed",
      kind,
      totalRecords: 1,
      relatedHistory: {
        anchor: relatedTo,
        identity: "same-source-native-transfer-and-media",
        media,
      },
      fileEvidence: "not-checked",
      receiptCorrelation: "not-established",
    });
    expect(JSON.stringify(result)).not.toContain(downloadId);
    const historyPath =
      "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&" +
      (kind === "sonarr"
        ? "includeSeries=true&includeEpisode=true&seriesIds=8&episodeId=9"
        : "includeMovie=true&movieIds=8") +
      "&downloadId=" +
      downloadId;
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/queue?page=1&pageSize=25&status=downloading&protocol=torrent",
      historyPath,
    ]);
    f.paths.length = 0;
    f.history.totalRecords = 2;
    f.history.records = [
      { id: 12, ...media, downloadId, eventType: "downloadFailed" },
      { id: 13, ...media, downloadId, eventType: "downloadFolderImported" },
    ];
    const diagnosis = await inspect.inspectDownloadDiagnostics(
      "admin",
      { source: draftId, anchor: relatedTo },
      f.permission,
    );
    expect(diagnosis).toMatchObject({
      kind,
      history: "linked-page",
      anchor: relatedTo,
      findings: expect.arrayContaining([
        expect.objectContaining({
          code: "queue-state",
          queueState: "downloading",
        }),
        expect.objectContaining({
          code: "history-event-reported",
          event: "failure-recorded",
          count: 1,
        }),
        expect.objectContaining({
          code: "history-event-reported",
          event: "import-recorded",
          count: 1,
        }),
      ]),
    });
    expect(JSON.stringify(diagnosis)).not.toMatch(
      /fixture-secret-transfer|Fictional transfer|downloadId/,
    );
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/queue?page=1&pageSize=25&status=downloading&protocol=torrent",
      historyPath,
    ]);
    f.paths.length = 0;
    f.queue.records = [{ ...original, downloadId: undefined }];
    expect(
      await inspect.inspectDownloadDiagnostics(
        "admin",
        { source: draftId, anchor: relatedTo },
        f.permission,
      ),
    ).toMatchObject({
      history: "unavailable",
      evidenceState: "partial",
      findings: expect.arrayContaining([
        expect.objectContaining({
          code: "history-unavailable",
          certainty: "unknown",
        }),
      ]),
    });
    expect(f.paths).toHaveLength(2);
    f.queue.records = [{ ...original, id: 99 }];
    expect(
      await inspect.inspectDownloadDiagnostics(
        "admin",
        { source: draftId, anchor: relatedTo },
        f.permission,
      ),
    ).not.toHaveProperty("findings");
    f.queue.records = [original];
    f.history.totalRecords = 1;
    f.history.records = [
      { id: 12, ...media, downloadId, eventType: "grabbed" },
    ];
    // An ambiguous duplicate on the native page cannot be selected.
    f.paths.length = 0;
    f.queue.records = [original, { ...original, id: 4 }];
    f.queue.totalRecords = 2;
    expect(
      await inspect.inspectHistory("admin", q, f.permission),
    ).not.toHaveProperty("rows");
    expect(f.paths).toHaveLength(2);
    // Moved or missing selection, incomplete episode identity and filter violation all fail closed.
    for (const row of [
      { ...original, id: 99 },
      { ...original, downloadId: undefined },
      { ...original, status: "paused" },
    ]) {
      f.paths.length = 0;
      f.queue.totalRecords = 1;
      f.queue.records = [row];
      expect(
        await inspect.inspectHistory("admin", q, f.permission),
      ).not.toHaveProperty("rows");
      expect(f.paths).toHaveLength(2);
    }
    f.queue.records = [original];
    f.paths.length = 0;
    expect(
      await inspect.inspectHistory(
        "admin",
        { ...q, relatedTo: { ...relatedTo, eventId: 12 } },
        f.permission,
      ),
    ).toEqual({ state: "not-approved" });
    expect(f.paths).toHaveLength(0);
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/queue?")) f.mutate();
    };
    expect(
      await inspect.inspectHistory("admin", q, f.permission),
    ).not.toHaveProperty("rows");
    expect(f.paths).toHaveLength(2);
    f.paths.length = 0;
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/queue?"))
        f.permission.stillSignedIn.mockResolvedValue(false);
    };
    expect(
      await inspect.inspectDownloadDiagnostics(
        "admin",
        { source: draftId, anchor: relatedTo },
        f.permission,
      ),
    ).not.toHaveProperty("findings");
  }
});

test("approved wanted lists use only the native source, exact mode, monitoring filter and page; permission is revalidated", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind),
      inspect = createPrivateArrDraftInspection(f.options, "private-web");
    const row =
      kind === "radarr"
        ? {
            id: 8,
            title: "Fictional film",
            monitored: true,
            hasFile: false,
            isAvailable: true,
            tmdbId: 401,
          }
        : {
            id: 9,
            title: "Fictional episode",
            seriesId: 8,
            seasonNumber: 1,
            episodeNumber: 2,
            monitored: true,
            hasFile: false,
            series: { id: 8, title: "Fictional series", monitored: true },
          };
    f.wanted.totalRecords = 1;
    f.wanted.records = [row];
    const q = { source: draftId, mode: "missing", monitored: true, page: 1 };
    expect(await inspect.inspectWanted("admin", q, f.permission)).toMatchObject(
      { state: "observed", mode: "missing", kind, totalRecords: 1 },
    );
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/wanted/missing?page=1&pageSize=25&monitored=true" +
        (kind === "sonarr" ? "&includeSeries=true" : ""),
    ]);
    f.paths.length = 0;
    f.onRead.callback = () => {
      const path = f.paths.at(-1) ?? "";
      if (!path.includes("/wanted/")) return;
      if (path.includes("/missing?") && path.includes("monitored=true")) {
        f.wanted.records = [row];
        f.wanted.totalRecords = 1;
      } else if (
        path.includes("/cutoff?") &&
        path.includes("monitored=false")
      ) {
        f.wanted.records = [];
        f.wanted.totalRecords = 2;
      } else {
        f.wanted.records = [];
        f.wanted.totalRecords = 0;
      }
    };
    const totals = await inspect.inspectWanted(
      "admin",
      { ...q, sourceTotals: true },
      f.permission,
    );
    expect(totals).toMatchObject({
      state: "observed",
      transferEvidence: "not-checked",
      sourceSummary: {
        state: "partial",
        buckets: [
          { totalRecords: 1 },
          { totalRecords: 0 },
          { totalRecords: 0 },
          { totalRecords: null },
        ],
      },
    });
    const suffix = kind === "sonarr" ? "&includeSeries=true" : "";
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      ...["missing?", "missing?", "cutoff?", "cutoff?"].map(
        (p, i) =>
          "/private/api/v3/wanted/" +
          p +
          "page=1&pageSize=25&monitored=" +
          (i % 2 === 0) +
          suffix,
      ),
    ]);
    f.onRead.callback = () => undefined;
    f.wanted.records = [row];
    f.wanted.totalRecords = 1;
    f.paths.length = 0;
    f.queue.totalRecords = 1;
    f.queue.records = [
      {
        id: 21,
        ...(kind === "radarr" ? { movieId: 8 } : { seriesId: 8, episodeId: 9 }),
        status: "downloading",
        title: "Secret transfer title",
        downloadId: "no-exposure",
      },
    ];
    const triage = await inspect.inspectWanted(
      "admin",
      { ...q, triage: true },
      f.permission,
    );
    expect(triage).toMatchObject({
      state: "observed",
      transferEvidence: "first-queue-page-checked",
      triage: {
        queueRowsObserved: 1,
        rows: [{ queueRelation: "reported-exact" }],
      },
    });
    expect(JSON.stringify(triage)).not.toMatch(
      /Secret transfer title|no-exposure/u,
    );
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/wanted/missing?page=1&pageSize=25&monitored=true" +
        (kind === "sonarr" ? "&includeSeries=true" : ""),
      "/private/api/v3/queue?page=1&pageSize=25",
    ]);
    f.paths.length = 0;
    const target =
      kind === "radarr"
        ? { kind: "film", movieId: 8, tmdbId: 401 }
        : {
            kind: "episode",
            seriesId: 8,
            episodeId: 9,
            seasonNumber: 1,
            episodeNumber: 2,
          };
    const selected = await inspect.inspectWanted(
      "admin",
      { ...q, triage: true, selection: [target] },
      f.permission,
    );
    expect(selected).toMatchObject({
      state: "observed",
      selectionPreview: {
        execution: "not-authorized",
        items: [{ state: "reviewed", target, queueRelation: "reported-exact" }],
      },
    });
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/wanted/missing?page=1&pageSize=25&monitored=true" +
        (kind === "sonarr" ? "&includeSeries=true" : ""),
      "/private/api/v3/queue?page=1&pageSize=25",
    ]);
    const unavailableRaw = { ...f.queue };
    f.queue.records = [];
    f.paths.length = 0;
    expect(
      await inspect.inspectWanted(
        "admin",
        { ...q, triage: true },
        f.permission,
      ),
    ).toMatchObject({
      state: "observed",
      transferEvidence: "queue-page-unavailable",
      triage: { rows: [{ queueRelation: "unavailable" }] },
    });
    Object.assign(f.queue, unavailableRaw);
    f.paths.length = 0;
    f.wanted.records = [{ ...row, hasFile: true }];
    expect(
      await inspect.inspectWanted(
        "admin",
        { ...q, mode: "cutoff" },
        f.permission,
      ),
    ).toMatchObject({ state: "observed", mode: "cutoff" });
    f.paths.length = 0;
    expect(
      await inspect.inspectWanted(
        "admin",
        { ...q, mode: "command" },
        f.permission,
      ),
    ).toEqual({ state: "not-approved" });
    expect(f.paths).toHaveLength(0);
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("/wanted/")) f.mutate();
    };
    expect(
      await inspect.inspectWanted(
        "admin",
        { ...q, mode: "cutoff" },
        f.permission,
      ),
    ).not.toHaveProperty("rows");
  }
});

test("approved native profile detail is scoped to the source, safe and denied after binding change", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind),
      inspect = createPrivateArrDraftInspection(f.options, "private-web");
    f.profiles.rows = [
      {
        id: 7,
        name: "Example profile",
        cutoff: 5,
        upgradeAllowed: true,
        items: [
          {
            id: 0,
            quality: { id: 5, name: "Example quality" },
            allowed: true,
            items: [],
          },
        ],
        formatItems: [{ format: 4, name: "Example format", score: 10 }],
        minFormatScore: 0,
        cutoffFormatScore: 10,
        minUpgradeFormatScore: 1,
        path: "/private",
      },
    ];
    const q = { source: draftId, profileId: 7 };
    const v = await inspect.inspectQualityProfiles("admin", q, f.permission);
    expect(v).toMatchObject({
      state: "observed",
      kind,
      selected: {
        state: "observed",
        profile: {
          id: 7,
          cutoff: { kind: "quality", id: 5 },
          formatScores: [{ id: 4, score: 10 }],
        },
      },
    });
    expect(JSON.stringify(v)).not.toContain("/private");
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/qualityprofile",
    ]);
    f.paths.length = 0;
    expect(
      await inspect.inspectQualityProfiles(
        "admin",
        { ...q, path: "/private" },
        f.permission,
      ),
    ).toEqual({ state: "not-approved" });
    expect(f.paths).toHaveLength(0);
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.endsWith("/qualityprofile")) f.mutate();
    };
    expect(
      await inspect.inspectQualityProfiles("admin", q, f.permission),
    ).not.toHaveProperty("profiles");
  }
});

test("native assigned quality review reads only exact source/profile/file and refuses changed observations", async () => {
  for (const kind of ["radarr", "sonarr"] as const) {
    const f = fixture(kind);
    const inspect = createPrivateArrDraftInspection(f.options, "private-web");
    Object.assign(f.selectedMedia.value, {
      qualityProfileId: 7,
      monitored: false,
      movieFileId: 71,
      digitalRelease: "2099-01-03T00:00:00Z",
    });
    f.episodeOverride.value = [
      {
        id: 91,
        seriesId: 8,
        seasonNumber: 1,
        episodeNumber: 1,
        monitored: true,
        hasFile: true,
        episodeFileId: 71,
        airDateUtc: "2099-01-03T00:00:00Z",
      },
    ];
    const leaf = (id: number, allowed: boolean) => ({
      id: 0,
      quality: { id, name: "Quality " + id },
      allowed,
      items: [],
    });
    const profile = {
      id: 7,
      name: "Fixture",
      cutoff: 5,
      upgradeAllowed: true,
      items: [leaf(4, true), leaf(5, true)],
      minFormatScore: 0,
      cutoffFormatScore: 20,
      minUpgradeFormatScore: 1,
    };
    f.profiles.rows = [profile];
    f.currentFile.value = {
      id: 71,
      ...(kind === "radarr"
        ? { movieId: 8 }
        : { seriesId: 8, seasonNumber: 1 }),
      quality: { quality: { id: 4, name: "720p", resolution: 720 } },
      customFormatScore: 10,
      path: "/secret/file.mkv",
    };
    const target =
      kind === "radarr"
        ? { kind: "film", movieId: 8, tmdbId: 401 }
        : {
            kind: "episode",
            seriesId: 8,
            episodeId: 91,
            seasonNumber: 1,
            episodeNumber: 1,
          };
    const q = { source: draftId, target };
    const result = await inspect.inspectQualityProfiles(
      "admin",
      q,
      f.permission,
    );
    expect(result).toMatchObject({
      state: "observed",
      kind,
      compliance: "declared-file-axes",
      assessment: {
        target,
        source: draftId,
        profileId: 7,
        monitored: false,
        file: { state: "observed", file: { fileId: 71 } },
        axes: {
          qualityAllowed: "allowed",
          configuredQualityCutoff: "below",
          effectiveQualityCutoff: "below",
          minimumFormatScore: "met",
          configuredFormatTarget: "below",
          effectiveFormatTarget: "below",
        },
        diskEvidence: "not-checked",
        actionability: "not-established",
      },
    });
    expect(result).toMatchObject({
      diagnosis: {
        findings: expect.arrayContaining([
          expect.objectContaining({ code: "effective-monitoring-off" }),
          expect.objectContaining({
            code:
              kind === "radarr" ? "future-digital-day" : "future-air-instant",
          }),
          expect.objectContaining({ code: "quality-cutoff-effective-below" }),
        ]),
      },
    });
    expect(JSON.stringify(result)).not.toContain("/secret/");
    const mediaReads =
      kind === "radarr"
        ? ["/private/api/v3/movie/8"]
        : ["/private/api/v3/series/8", "/private/api/v3/episode?seriesId=8"];
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      ...mediaReads,
      "/private/api/v3/qualityprofile",
      kind === "radarr"
        ? "/private/api/v3/moviefile/71"
        : "/private/api/v3/episodefile/71",
      "/private/api/v3/qualityprofile",
      ...mediaReads,
    ]);
    f.paths.length = 0;
    expect(
      await inspect.inspectQualityProfiles(
        "admin",
        { ...q, profileId: 7 },
        f.permission,
      ),
    ).toEqual({ state: "not-approved" });
    expect(f.paths).toHaveLength(0);
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("file/"))
        f.profiles.rows = [{ ...profile, cutoff: 4 }];
    };
    expect(
      await inspect.inspectQualityProfiles("admin", q, f.permission),
    ).not.toHaveProperty("assessment");
    f.profiles.rows = [profile];
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("file/"))
        Object.assign(f.selectedMedia.value, { qualityProfileId: 8 });
    };
    expect(
      await inspect.inspectQualityProfiles("admin", q, f.permission),
    ).not.toHaveProperty("assessment");
    Object.assign(f.selectedMedia.value, { qualityProfileId: 7 });
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("file/")) {
        if (kind === "radarr")
          Object.assign(f.selectedMedia.value, {
            digitalRelease: "2099-01-04T00:00:00Z",
          });
        else
          f.episodeOverride.value = [
            {
              id: 91,
              seriesId: 8,
              seasonNumber: 1,
              episodeNumber: 1,
              monitored: true,
              hasFile: true,
              episodeFileId: 71,
              airDateUtc: "2099-01-04T00:00:00Z",
            },
          ];
      }
    };
    expect(
      await inspect.inspectQualityProfiles("admin", q, f.permission),
    ).not.toHaveProperty("diagnosis");
    f.onRead.callback = () => {
      if (f.paths.at(-1)?.includes("file/")) f.mutate();
    };
    expect(
      await inspect.inspectQualityProfiles("admin", q, f.permission),
    ).not.toHaveProperty("assessment");
  }
});

test("native quality review does not read a missing or shared file", async () => {
  const f = fixture("sonarr");
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  Object.assign(f.selectedMedia.value, {
    qualityProfileId: 7,
    monitored: true,
  });
  f.profiles.rows = [
    {
      id: 7,
      name: "Example",
      cutoff: 5,
      upgradeAllowed: true,
      items: [
        { id: 0, quality: { id: 5, name: "HD" }, allowed: true, items: [] },
      ],
    },
  ];
  const ep = {
    id: 91,
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
    monitored: true,
    hasFile: false,
    episodeFileId: 0,
  };
  f.episodeOverride.value = [ep];
  const q = {
    source: draftId,
    target: {
      kind: "episode",
      seriesId: 8,
      episodeId: 91,
      seasonNumber: 1,
      episodeNumber: 1,
    },
  };
  expect(
    await inspect.inspectQualityProfiles("admin", q, f.permission),
  ).toMatchObject({
    assessment: {
      file: { state: "none" },
      axes: { qualityAllowed: "unknown" },
    },
  });
  f.episodeOverride.value = [
    { ...ep, hasFile: true, episodeFileId: 71 },
    { ...ep, id: 92, episodeNumber: 2, hasFile: true, episodeFileId: 71 },
  ];
  expect(
    await inspect.inspectQualityProfiles("admin", q, f.permission),
  ).toMatchObject({
    assessment: {
      file: { state: "shared" },
      axes: { qualityAllowed: "unknown" },
    },
  });
  expect(
    f.paths.some((p) => p.includes("file/") || p.includes("/release")),
  ).toBe(false);
});

test("targeted search preparation and confirmation re-read exact source, never contact search or command paths", async () => {
  for (const kind of ["sonarr", "radarr"] as const) {
    const f = fixture(kind);
    const target =
      kind === "radarr"
        ? { kind: "film" as const, movieId: 8, tmdbId: 401 }
        : {
            kind: "episode" as const,
            seriesId: 8,
            episodeId: 9,
            seasonNumber: 1,
            episodeNumber: 2,
          };
    const row =
      kind === "radarr"
        ? {
            id: 8,
            title: "Test film",
            tmdbId: 401,
            monitored: true,
            hasFile: false,
            isAvailable: true,
            qualityProfileId: 7,
          }
        : {
            id: 9,
            title: "Episode",
            seriesId: 8,
            seasonNumber: 1,
            episodeNumber: 2,
            monitored: true,
            hasFile: false,
            airDateUtc: "2025-01-01T00:00:00Z",
            series: {
              id: 8,
              title: "Series",
              monitored: true,
              qualityProfileId: 7,
            },
          };
    f.wanted.totalRecords = 1;
    f.wanted.records = [row];
    f.queue.totalRecords = 0;
    f.queue.records = [];
    const lookup = vi.fn(async () => ({
      state: "preflight" as const,
      entries: [{ target, conflict: "none-observed" as const }],
    }));
    const inspect = createPrivateArrDraftInspection(
      {
        ...f.options,
        store: { ...f.options.store, runArrCommandLedger: lookup },
      },
      "private-web",
    );
    const q = {
      source: draftId,
      mode: "missing",
      monitored: true,
      page: 1,
      triage: true,
      selection: [target],
      targetedSearch: { stage: "prepare" },
    };
    const permission = { ...f.permission, selectionScope: "session" };
    expect(await inspect.inspectWanted("admin", q, f.permission)).toEqual({
      state: "not-approved",
    });
    expect(f.paths).toHaveLength(0);
    const p = await inspect.inspectWanted("admin", q, permission);
    expect(p).toMatchObject({
      state: "observed",
      targetedSearchPlan: {
        state: "prepared",
        nativeCommand: kind === "radarr" ? "MoviesSearch" : "EpisodeSearch",
        execution: "not-authorized",
      },
    });
    if (p.state !== "observed" || p.targetedSearchPlan?.state !== "prepared")
      throw Error("no plan");
    const c = {
      ...q,
      targetedSearch: {
        stage: "confirm",
        preparationRef: p.targetedSearchPlan.preparationRef,
      },
    };
    expect(
      await inspect.inspectWanted("admin", c, {
        ...permission,
        selectionScope: "other",
      }),
    ).toMatchObject({ targetedSearchPlan: { state: "expired" } });
    expect(await inspect.inspectWanted("admin", c, permission)).toMatchObject({
      targetedSearchPlan: {
        state: "confirmed-preview",
        execution: "not-authorized",
      },
    });
    expect(lookup).toHaveBeenCalledWith("admin", "preflight", {
      sourceId: draftId,
      targets: [target],
    });
    expect(
      f.paths.every((path) =>
        /system\/status|wanted\/missing|queue\?/.test(path),
      ),
    ).toBe(true);
    f.queue.records = [
      {
        id: 21,
        ...(kind === "radarr" ? { movieId: 8 } : { seriesId: 8, episodeId: 9 }),
        status: "downloading",
      },
    ];
    f.queue.totalRecords = 1;
    expect(await inspect.inspectWanted("admin", c, permission)).toMatchObject({
      targetedSearchPlan: {
        state: "changed",
        items: [{ reasons: expect.arrayContaining(["queue-link"]) }],
      },
    });
    f.mutate();
    expect(
      await inspect.inspectWanted("admin", c, permission),
    ).not.toHaveProperty("targetedSearchPlan.preparationRef");
  }
});

test("MCP targeted preparation consults effective exclusions only under separate preference consent", async () => {
  const f = fixture("radarr"),
    target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
  f.wanted.totalRecords = 1;
  f.wanted.records = [
    {
      id: 8,
      title: "Test",
      tmdbId: 401,
      monitored: true,
      hasFile: false,
      isAvailable: true,
      qualityProfileId: 7,
    },
  ];
  f.queue.totalRecords = 0;
  f.queue.records = [];
  const journal = vi.fn(async () => ({
    state: "preflight" as const,
    entries: [{ target, conflict: "none-observed" as const }],
  }));
  const prefs = vi.fn(async () => ({
    state: "page" as const,
    entries: [
      {
        target,
        priority: "normal" as const,
        exclusion: "ignored" as const,
        effectiveExclusion: "ignored" as const,
        expired: false,
      },
    ],
  }));
  let auth = {
    token: "library-only",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "targeted-plan-library" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    {
      ...f.options,
      store: {
        ...f.options.store,
        runArrCommandLedger: journal,
        runPersonalMediaPreference: prefs,
      },
    },
    [draftId],
    async () => auth,
  );
  const input = {
    source: draftId,
    mode: "missing",
    page: 1,
    monitored: true,
    triage: true,
    selection: [target],
    targetedSearch: { stage: "prepare" },
  };
  const read = () =>
    catalogue.readPage.readWanted(auth, input, f.permission.signal);
  try {
    expect(await read()).toBeNull();
    expect(f.paths).toHaveLength(0);
    const grant = {
      id: auth.extra.consentId,
      clientId: auth.clientId,
      accountId: "admin",
      sources: [draftId],
      stillSignedIn: async () => true,
    };
    expect(await catalogue.consent.activate(grant)).toBe(true);
    expect(await read()).toMatchObject({
      targetedSearchPlan: {
        state: "prepared",
        personalExclusions: "not-checked",
        items: [{ personalExclusion: "not-checked" }],
      },
    });
    expect(prefs).not.toHaveBeenCalled();
    const before = f.paths.length;
    auth = { ...auth, scopes: ["library:read", "preferences:read"] };
    expect(await read()).toBeNull();
    expect(f.paths).toHaveLength(before);
    expect(prefs).not.toHaveBeenCalled();
    auth = {
      ...auth,
      token: "separate-preferences",
      extra: { ...auth.extra, consentId: "targeted-plan-preferences" },
    };
    expect(
      await catalogue.consent.activate({
        ...grant,
        id: auth.extra.consentId,
        preferencesRead: true,
      }),
    ).toBe(true);
    expect(await read()).toMatchObject({
      targetedSearchPlan: {
        state: "blocked",
        personalExclusions: "owner-observed",
        items: [
          { personalExclusion: "ignored", reasons: ["personal-excluded"] },
        ],
      },
    });
    expect(prefs).toHaveBeenCalledTimes(1);
    expect(prefs).toHaveBeenCalledWith(
      "admin",
      "page",
      expect.objectContaining({ source: draftId, targets: [target] }),
    );
    const prior = f.paths.length;
    catalogue.consent.revokeSource("admin", auth.extra.consentId, draftId);
    expect(await read()).toBeNull();
    expect(f.paths).toHaveLength(prior);
  } finally {
    catalogue.consent.close();
  }
});

test("Sonarr MCP metadata lookup is denied without exact scoped consent and revalidates role and source before publishing", async () => {
  const f = fixture("sonarr");
  f.failure.version = "4.0.20.3014";
  f.metadataLookup.rows = [
    {
      id: 0,
      tvdbId: 420,
      title: "Série",
      year: 2025,
      status: "continuing",
      seriesType: "standard",
      seasons: [{ seasonNumber: 1 }],
    },
  ];
  let allowed = true;
  const auth = {
    token: "metadata-token",
    clientId: "test-client",
    scopes: ["library:read", "media:search"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "series-metadata-grant" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async (actor) => actor === "admin" && allowed,
  );
  const arg = { source: draftId, query: { mode: "tvdb", id: 420 } };
  const read = () =>
    catalogue.readPage.readSonarrLookup(auth, arg, f.permission.signal);
  try {
    expect(await catalogue.readMediaSearchScope("other")).toEqual(new Set());
    expect(await catalogue.readMediaSearchScope("admin")).toEqual(
      new Set([draftId]),
    );
    expect(
      await catalogue.readPage.readSonarrLookup(
        { ...auth, scopes: ["library:read"] },
        arg,
        f.permission.signal,
      ),
    ).toBeNull();
    expect(
      await catalogue.readPage.readSonarrLookup(
        { ...auth, scopes: ["library:read", "media:add", "media:search"] },
        arg,
        f.permission.signal,
      ),
    ).toBeNull();
    expect(
      await catalogue.readPage.readSonarrLookup(
        auth,
        { ...arg, query: { mode: "tvdb", id: 0 } },
        f.permission.signal,
      ),
    ).toBeNull();
    expect(await read()).toBeNull();
    expect(f.paths).toEqual([]);
    expect(
      await catalogue.consent.activate({
        id: auth.extra.consentId,
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        mediaSearch: true,
        sessionDigest: () => new Uint8Array(32).fill(5),
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    expect(await read()).toMatchObject({
      state: "observed",
      candidates: [{ tvdbId: 420, seasons: [1] }],
    });
    expect(f.paths).toEqual([
      "/private/api/v3/system/status",
      "/private/api/v3/series/lookup?term=tvdb%3A420",
    ]);
    allowed = false;
    expect(await read()).toBeNull();
    expect(f.paths).toHaveLength(2);
    allowed = true;
    f.onRead.callback = () => {
      allowed = false;
    };
    expect(await read()).toBeNull();
    expect(f.paths).toHaveLength(3);
  } finally {
    catalogue.consent.close();
  }
});

test("series MCP admission owns its exact source, binds the MFA digest and offers receipts only for the separate series scope", async () => {
  const f = fixture("sonarr");
  let allowed = true,
    granted = true;
  const auth = {
    token: "series-token",
    clientId: "test-client",
    scopes: ["library:read", "media:search", "series:add"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "series-addition-grant" },
  };
  const proof = "11111111-2222-4333-8444-555555555555",
    activationId = "22222222-2222-4222-8222-222222222222",
    writeEpoch = "33333333-3333-4333-8333-333333333333";
  const getBinding = vi.fn(
    async (
      owner: string,
      id: string,
      _url: string,
      _address: string,
      _key: Uint8Array,
      digest: Uint8Array,
    ) =>
      granted && owner === "admin" && id === draftId && digest[0] === 5
        ? {
            id,
            kind: "sonarr" as const,
            baseUrl,
            revision: "a".repeat(64),
            activationId,
            writeEpoch,
          }
        : null,
  );
  const receipt = {
    operationId: proof,
    source: draftId,
    tvdbId: 420,
    state: "accepted" as const,
    reason: "native-accepted",
    nativeSeriesId: 81,
    createdAtMs: 1000,
    updatedAtMs: 1001,
    monitoring: "series-reported-unmonitored" as const,
    episodes: "not-verified" as const,
    searchRequested: false as const,
    download: "not-verified" as const,
  };
  const ledger = vi.fn(async () => ({ state: "observed", receipt }));
  const store = {
    readActiveSeriesAdditionBinding: getBinding,
    readActiveSeriesAdditionKey: async () => null,
    readActiveArrBinding: async () => null,
    readActiveArrKey: async () => null,
    runArrSeriesAdditionLedger: ledger,
    listActiveArrSources: async () => [
      { id: draftId, kind: "sonarr", seriesAdditionEnabled: granted },
    ],
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async (actor) => actor === "admin" && allowed,
    undefined,
    undefined,
    store as never,
  );
  try {
    expect(await catalogue.readSeriesAdditionScope("other")).toEqual(new Set());
    expect(await catalogue.readSeriesAdditionScope("admin")).toEqual(
      new Set([draftId]),
    );
    allowed = false;
    expect(await catalogue.readSeriesAdditionScope("admin")).toEqual(new Set());
    allowed = true;
    granted = false;
    expect(await catalogue.readSeriesAdditionScope("admin")).toEqual(new Set());
    granted = true;
    const args = { source: draftId, operationId: proof },
      signal = f.permission.signal;
    expect(
      await catalogue.readPage.readSeriesAdditionReceipt(auth, args, signal),
    ).toBeNull();
    expect(
      await catalogue.readPage.readSeriesAdditionReceipt(
        { ...auth, scopes: ["library:read", "media:search", "media:add"] },
        args,
        signal,
      ),
    ).toBeNull();
    expect(ledger).not.toHaveBeenCalled();
    expect(
      await catalogue.consent.activate({
        id: auth.extra.consentId,
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        mediaSearch: true,
        seriesAdd: true,
        sessionDigest: () => new Uint8Array(32).fill(5),
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    expect(
      await catalogue.readPage.readSeriesAdditionReceipt(auth, args, signal),
    ).toMatchObject({
      state: "series-addition-receipt",
      receipt: { tvdbId: 420, nativeSeriesId: 81 },
    });
    expect(ledger).toHaveBeenCalledTimes(1);
    expect(
      await catalogue.readPage.readSeriesAdditionReceipt(
        auth,
        { ...args, operationId: "wrong" },
        signal,
      ),
    ).toBeNull();
    granted = false;
    expect(
      await catalogue.readPage.readSeriesAdditionReceipt(auth, args, signal),
    ).toBeNull();
    granted = true;
    expect(
      await catalogue.readPage.readSeriesAdditionReceipt(auth, args, signal),
    ).toBeNull();
    expect(ledger).toHaveBeenCalledTimes(1);
    expect(f.paths).toEqual([]);
  } finally {
    catalogue.consent.close();
  }
});
test("episode monitoring MCP consent admits the exact source and its own session, with actual review and one scoped PUT", async () => {
  const f = fixture("sonarr");
  f.failure.version = "4.0.20.3014";
  f.selectedMedia.value = {
    id: 8,
    tvdbId: 420,
    title: "Fixture",
    monitored: true,
    monitorNewItems: "none",
    qualityProfileId: 5,
    seriesType: "standard",
    seasonFolder: true,
    path: "/fixture/private",
    seasons: [{ seasonNumber: 1, monitored: false }],
    tags: [],
  } as never;
  const episodes = [
    {
      id: 91,
      tvdbId: 101,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 1,
      monitored: false,
      hasFile: false,
      episodeFileId: 0,
    },
  ];
  f.episodeOverride.value = episodes;
  let allowed = true,
    granted = true,
    epoch = "33333333-3333-4333-8333-333333333333";
  const activationId = "22222222-2222-4222-8222-222222222222",
    claimId = "11111111-2222-4333-8444-555555555555";
  const auth = {
    token: "monitor-token",
    clientId: "test-client",
    scopes: ["library:read", "series:monitor"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "monitor-grant" },
  };
  let saved:
    | {
        intent: import("./sonarr-episode-monitoring-contract.js").EpisodeMonitoringIntent;
        changedIds: number[];
        expectedObservationDigest: string;
      }
    | undefined;
  let state: import("@arrpilot/database").EpisodeMonitoringReceipt["state"] =
    "reserved";
  const receipt =
    (): import("@arrpilot/database").EpisodeMonitoringReceipt => ({
      operationId: saved!.intent.operationId,
      source: draftId,
      seriesId: 8,
      tvdbId: 420,
      operation: "add-only",
      targets: saved!.intent.targets,
      changedIds: saved!.changedIds,
      state,
      reason: state === "change-observed" ? "change-observed" : "confirmed",
      createdAtMs: 1000,
      updatedAtMs: 1001,
      searchRequested: false,
      seriesActivationRequested: false,
    });
  type Options = NonNullable<
    Parameters<typeof createLocalMcpAdminConsentCatalogue>[15]
  >;
  const getBinding = vi.fn<Options["readActiveEpisodeMonitoringBinding"]>(
    async (owner, id, _url, _address, _key, digest) =>
      granted && owner === "admin" && id === draftId && digest[0] === 5
        ? {
            id,
            kind: "sonarr",
            baseUrl,
            revision: "a".repeat(64),
            activationId,
            writeEpoch: epoch,
          }
        : null,
  );
  const ledger = vi.fn<Options["runArrEpisodeMonitoringLedger"]>(
    async (_actor, action, raw) => {
      if (action === "reserve") {
        saved = raw as typeof saved;
        state = "reserved";
        return { state: "reserved", receipt: receipt() };
      }
      if (action === "claim") {
        state = "dispatching";
        return { state: "claimed", claimId, receipt: receipt() };
      }
      if (action === "admit") return { state: "admitted" };
      if (action === "settle") {
        state = "reported";
        return { state: "recorded", receipt: receipt() };
      }
      if (action === "reconcile") {
        state = "change-observed";
        return { state: "recorded", receipt: receipt() };
      }
      if (action === "read") return { state: "observed", receipt: receipt() };
      return { state: "denied" };
    },
  );
  const store: Options = {
    readActiveEpisodeMonitoringBinding: getBinding,
    readActiveEpisodeMonitoringKey: async () => Buffer.from(key),
    readActiveArrBinding: async () => null,
    readActiveArrKey: async () => null,
    runArrEpisodeMonitoringLedger: ledger,
    listActiveArrSources: async () => [
      {
        id: draftId,
        kind: "sonarr",
        name: "Fixture",
        version: "4.0.20.3014",
        state: "active-read-only",
        ...(granted ? { episodeMonitoringEnabled: true as const } : {}),
      },
    ],
  };
  const dispatch = vi.fn<
    Awaited<
      ReturnType<
        NonNullable<Parameters<typeof createLocalMcpAdminConsentCatalogue>[16]>
      >
    >["dispatch"]
  >(async (q) => {
    expect(q.path).toBe("/private/api/v3/episode/monitor");
    expect(q.command).toEqual({ episodeIds: [91], monitored: true });
    episodes[0]!.monitored = true;
    return {
      status: 202,
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(episodes)),
    };
  });
  const catalogue = createLocalMcpAdminConsentCatalogue(
    f.options,
    [draftId],
    async () => auth,
    false,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    async (actor) => actor === "admin" && allowed,
    undefined,
    undefined,
    undefined,
    undefined,
    store,
    async () => ({
      peer: () => ({
        address,
        port: 443,
        tls: { authorized: true, identity, protocol: "TLSv1.3" },
      }),
      dispatch,
      close: () => {},
    }),
  );
  try {
    expect(await catalogue.readEpisodeMonitoringScope("other")).toEqual(
      new Set(),
    );
    expect(await catalogue.readEpisodeMonitoringScope("admin")).toEqual(
      new Set([draftId]),
    );
    allowed = false;
    expect(await catalogue.readEpisodeMonitoringScope("admin")).toEqual(
      new Set(),
    );
    allowed = true;
    granted = false;
    expect(await catalogue.readEpisodeMonitoringScope("admin")).toEqual(
      new Set(),
    );
    granted = true;
    const q = { source: draftId, seriesId: 8, tvdbId: 420 },
      signal = f.permission.signal;
    expect(
      await catalogue.readPage.inspectEpisodeMonitoring(auth, q, signal),
    ).toBeNull();
    expect(
      await catalogue.consent.activate({
        id: auth.extra.consentId,
        clientId: auth.clientId,
        accountId: "admin",
        sources: [draftId],
        seriesMonitor: true,
        sessionDigest: () => new Uint8Array(32).fill(5),
        stillSignedIn: async () => true,
      }),
    ).toBe(true);
    expect(
      await catalogue.readPage.inspectEpisodeMonitoring(
        { ...auth, scopes: ["library:read", "media:search", "series:add"] },
        q,
        signal,
      ),
    ).toBeNull();
    expect(
      await catalogue.readPage.inspectEpisodeMonitoring(auth, q, signal),
    ).toMatchObject({
      state: "episode-monitoring-inspection",
      episodes: [{ seasonNumber: 1, episodeNumber: 1, monitored: false }],
    });
    const p = await catalogue.readPage.prepareEpisodeMonitoring(
      auth,
      {
        ...q,
        operation: "add-only",
        includeSpecials: false,
        positions: [{ seasonNumber: 1, episodeNumber: 1 }],
      },
      signal,
    );
    if (p?.state !== "episode-monitoring-review") throw Error("review");
    expect(
      await catalogue.readPage.executeEpisodeMonitoring(
        auth,
        { source: draftId, proof: p.proof },
        signal,
      ),
    ).toMatchObject({ result: { receipt: { state: "change-observed" } } });
    expect(
      await catalogue.readPage.readEpisodeMonitoringReceipt(
        auth,
        { source: draftId, operationId: p.proof },
        signal,
      ),
    ).toMatchObject({ receipt: { state: "change-observed" } });
    expect(dispatch).toHaveBeenCalledOnce();
    epoch = "44444444-4444-4444-8444-444444444444";
    expect(
      await catalogue.readPage.readEpisodeMonitoringReceipt(
        auth,
        { source: draftId, operationId: p.proof },
        signal,
      ),
    ).toBeNull();
    epoch = "33333333-3333-4333-8333-333333333333";
    expect(
      await catalogue.readPage.readEpisodeMonitoringReceipt(
        auth,
        { source: draftId, operationId: p.proof },
        signal,
      ),
    ).toBeNull();
    expect(dispatch).toHaveBeenCalledOnce();
  } finally {
    catalogue.consent.close();
  }
});

test("monitoring overview brackets sampled episode GETs by exact parent identity and uses no write scope", async () => {
  const f = fixture();
  Object.assign(f.selectedMedia.value, {
    tvdbId: 401,
    monitored: true,
    monitorNewItems: "none",
  });
  f.episodeOverride.value = [
    {
      id: 91,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 1,
      monitored: false,
      hasFile: false,
      airDateUtc: "2020-01-01T00:00:00Z",
      path: "/private",
    },
    {
      id: 92,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 2,
      monitored: true,
      hasFile: true,
      path: "/private",
    },
  ];
  const target = {
    kind: "episode" as const,
    episodeId: 91,
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
  };
  const preferences = vi.fn(async () => ({
    state: "page" as const,
    entries: [
      {
        target,
        priority: "normal" as const,
        exclusion: "none" as const,
        effectiveExclusion: "none" as const,
        expired: false,
      },
    ],
  }));
  const inspect = createPrivateArrDraftInspection(
    {
      ...f.options,
      store: { ...f.options.store, runPersonalMediaPreference: preferences },
    },
    "private-web",
  );
  const q = {
    source: draftId,
    kind: "sonarr",
    seriesSamples: [{ seriesId: 8, tvdbId: 401 }],
    recommendations: true,
  };
  expect(
    await inspect.inspectMonitoringSummary("admin", q, f.permission),
  ).toMatchObject({
    state: "observed",
    copies: { total: 1, monitored: 1 },
    episodes: {
      coverage: "observed",
      verified: 1,
      totalObserved: 2,
      configured: { monitored: 1, unmonitored: 1 },
      effective: { monitored: 1, unmonitored: 1 },
      airedMissingUnmonitored: 1,
      futurePolicy: { none: 1, all: 0, unknown: 0 },
    },
    recommendations: { state: "preferences-not-authorized" },
  });
  expect(preferences).not.toHaveBeenCalled();
  expect(
    f.paths.filter(
      (p) => p.endsWith("/series/8") || p.endsWith("/episode?seriesId=8"),
    ),
  ).toEqual([
    "/private/api/v3/series/8",
    "/private/api/v3/episode?seriesId=8",
    "/private/api/v3/series/8",
  ]);
  const out = await inspect.inspectMonitoringSummary("admin", q, {
    ...f.permission,
    planPreferences: true,
  });
  expect(out).toMatchObject({
    recommendations: {
      state: "observed",
      effect: "advisory-only",
      candidates: [{ target, reason: "episode-aired-missing-unmonitored" }],
    },
  });
  expect(preferences).toHaveBeenCalledWith("admin", "page", {
    source: draftId,
    revision: "a".repeat(64),
    targets: [target],
  });
  expect(JSON.stringify(out)).not.toContain("/private");
  // Parent changes during read: do not infer missing, monitored or future facts.
  let changed = false;
  f.onRead.callback = () => {
    if (!changed && f.paths.at(-1)?.includes("/episode?")) {
      changed = true;
      Object.assign(f.selectedMedia.value, { monitored: false });
    }
  };
  expect(
    await inspect.inspectMonitoringSummary("admin", q, {
      ...f.permission,
      planPreferences: true,
    }),
  ).toMatchObject({
    episodes: { coverage: "unavailable", verified: 0, totalObserved: 0 },
    recommendations: { state: "unavailable" },
  });
  // Binding change during the read invalidates the response altogether.
  f.onRead.callback = () => f.mutate();
  expect(
    await inspect.inspectMonitoringSummary("admin", q, f.permission),
  ).toBeNull();
});

test("monitoring overview never converts an unverified or oversized catalogue to zero copies", async () => {
  const f = fixture("radarr");
  const inspect = createPrivateArrDraftInspection(f.options, "private-web");
  const q = { source: draftId, kind: "radarr" };
  f.failure.largeCatalogue = true;
  expect(
    await inspect.inspectMonitoringSummary("admin", q, f.permission),
  ).toMatchObject({ state: "unavailable", reason: "catalogue-too-large" });
  f.failure.largeCatalogue = false;
  f.failure.wrongProduct = true;
  expect(
    await inspect.inspectMonitoringSummary("admin", q, f.permission),
  ).toMatchObject({ state: "unavailable", reason: "catalogue-unverified" });
  f.failure.wrongProduct = false;
  expect(
    await inspect.inspectMonitoringSummary(
      "admin",
      { ...q, kind: "sonarr" },
      f.permission,
    ),
  ).toBeNull();
});

test("MCP monitoring summary independently revalidates source and preference consent without recommending ignored or deferred copies", async () => {
  const f = fixture("radarr");
  f.movies.rows = [
    {
      id: 8,
      tmdbId: 401,
      title: "Fixture A",
      year: 2025,
      monitored: false,
      hasFile: false,
    },
    {
      id: 9,
      tmdbId: 402,
      title: "Fixture B",
      year: 2025,
      monitored: false,
      hasFile: false,
    },
    {
      id: 10,
      tmdbId: 403,
      title: "Fixture C",
      year: 2025,
      monitored: false,
      hasFile: false,
    },
  ];
  const target = (id: number) => ({
    kind: "film" as const,
    movieId: id,
    tmdbId: 401 + id - 8,
  });
  const prefs = vi.fn(async () => ({
    state: "page" as const,
    entries: [
      {
        target: target(8),
        priority: "normal" as const,
        exclusion: "ignored" as const,
        effectiveExclusion: "ignored" as const,
        expired: false,
      },
      {
        target: target(9),
        priority: "normal" as const,
        exclusion: "deferred" as const,
        effectiveExclusion: "deferred" as const,
        expired: false,
      },
      {
        target: target(10),
        priority: "normal" as const,
        exclusion: "none" as const,
        effectiveExclusion: "none" as const,
        expired: false,
      },
    ],
  }));
  let auth = {
    token: "library-only",
    clientId: "test-client",
    scopes: ["library:read"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    resource: new URL("http://127.0.0.1:8081/mcp"),
    extra: { accountId: "admin", consentId: "monitoring-overview-library" },
  };
  const catalogue = createLocalMcpAdminConsentCatalogue(
    {
      ...f.options,
      store: { ...f.options.store, runPersonalMediaPreference: prefs },
    },
    [draftId],
    async () => auth,
  );
  const q = { source: draftId, kind: "radarr", recommendations: true };
  const read = () =>
    catalogue.readPage.readMonitoringSummary(auth, q, f.permission.signal);
  try {
    expect(await read()).toBeNull();
    expect(f.paths).toHaveLength(0);
    const grant = {
      id: auth.extra.consentId,
      clientId: auth.clientId,
      accountId: "admin",
      sources: [draftId],
      stillSignedIn: async () => true,
    };
    expect(await catalogue.consent.activate(grant)).toBe(true);
    expect(await read()).toMatchObject({
      copies: { total: 3, unmonitored: 3 },
      recommendations: { state: "preferences-not-authorized" },
    });
    expect(prefs).not.toHaveBeenCalled();
    auth = { ...auth, scopes: ["library:read", "preferences:read"] };
    expect(await read()).toBeNull();
    expect(prefs).not.toHaveBeenCalled();
    auth = {
      ...auth,
      token: "preferences",
      extra: { ...auth.extra, consentId: "monitoring-overview-preferences" },
    };
    expect(
      await catalogue.consent.activate({
        ...grant,
        id: auth.extra.consentId,
        preferencesRead: true,
      }),
    ).toBe(true);
    expect(await read()).toMatchObject({
      recommendations: {
        state: "observed",
        candidates: [
          { target: target(10), reason: "film-file-missing-unmonitored" },
        ],
      },
    });
    expect(prefs).toHaveBeenCalledTimes(1);
    const paths = f.paths.length;
    catalogue.consent.revokeSource("admin", auth.extra.consentId, draftId);
    expect(await read()).toBeNull();
    expect(f.paths).toHaveLength(paths);
  } finally {
    catalogue.consent.close();
  }
});

test("dormant grab staging uses a fresh verified exact selection, no file and complete duplicate evidence, keeps GUID transient and never resends", async () => {
  const f = fixture("radarr");
  const inspect = createPrivateArrDraftInspection(f.options, "private-web", {
    releaseGrabStaging: true,
  });
  const permission = { ...f.permission, selectionScope: "grab-stage-test" };
  const query = {
    source: draftId,
    target: { kind: "film", movieId: 8, tmdbId: 401 },
  };
  const raw = {
    approved: true,
    rejected: false,
    temporarilyRejected: false,
    downloadAllowed: true,
    rejections: [],
    mappedMovieId: 8,
    tmdbId: 401,
    indexerId: 5,
    indexer: "Fixture",
    guid: "https://private.invalid/release?token=fiction",
    protocol: "torrent",
    infoHash: "ab".repeat(20),
    size: 125,
  };
  f.releases.rows = [raw];
  f.selectedMedia.value.hasFile = false;
  f.selectedMedia.value.movieFileId = 0;
  const initial = await inspect.inspectReleases("admin", query, permission);
  if (initial.status !== "observed") throw Error("initial");
  const prepared = await inspect.inspectReleases(
    "admin",
    {
      ...query,
      sessionId: initial.sessionId,
      prepareRank: 1,
    },
    permission,
  );
  if (
    prepared.status !== "observed" ||
    prepared.preparation?.status !== "revalidated"
  )
    throw Error("preparation");
  const request = {
    ...query,
    sessionId: initial.sessionId,
    confirmPreparationRef: prepared.preparation.preparationRef,
  };
  const authority = {
    confirmedByUser: true,
    authorize: vi.fn(async () => true),
  };
  const execute = vi.fn(
    async (cap: unknown, current: () => boolean, revision: string) => {
      expect(current()).toBe(true);
      expect(revision).toBe("a".repeat(64));
      const { consumeTransientNativeReleaseGrab } =
        await import("./private-release-grab-material.js");
      const i = cap as Parameters<typeof consumeTransientNativeReleaseGrab>[0];
      expect(i.sourceId).toBe(draftId);
      expect(JSON.stringify(i)).not.toMatch(
        /private\.invalid|fiction|guid|indexerId|[a-f0-9]{64}/iu,
      );
      expect(consumeTransientNativeReleaseGrab(i, i)).toEqual({
        guid: raw.guid,
        indexerId: 5,
      });
      expect(consumeTransientNativeReleaseGrab(i, i)).toBeNull();
      return { state: "fixture-ack" };
    },
  );
  let before = f.paths.length;
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(f.paths).toHaveLength(before);
  const c = await inspect.inspectReleases("admin", request, permission);
  expect(c).toMatchObject({ confirmation: { status: "selection-recorded" } });
  before = f.paths.length;
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      { ...authority, confirmedByUser: false },
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      { ...permission, selectionScope: "other" },
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      { ...authority, authorize: async () => false },
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(f.paths).toHaveLength(before);
  expect(execute).not.toHaveBeenCalled();

  // An unrelated nonempty native page is insufficient to disprove duplicates.
  f.queue.totalRecords = 1;
  f.queue.records = [
    { id: 2, movieId: 8, protocol: "torrent", downloadId: "cd".repeat(20) },
  ];
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(execute).not.toHaveBeenCalled();
  f.queue.totalRecords = 0;
  f.queue.records = [];

  // A fresh raw result with a different native identity cannot replace the selection.
  f.releases.rows = [{ ...raw, guid: "different" }];
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(execute).not.toHaveBeenCalled();
  f.releases.rows = [raw];

  // If a file appeared during the final checks, do not stage.
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/history?")) {
      f.selectedMedia.value.hasFile = true;
      f.selectedMedia.value.movieFileId = 71;
    }
  };
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(execute).not.toHaveBeenCalled();
  f.onRead.callback = () => undefined;
  f.selectedMedia.value.hasFile = false;
  f.selectedMedia.value.movieFileId = 0;
  before = f.paths.length;
  const staged = await inspect.stageReleaseGrab(
    "admin",
    request,
    permission,
    authority,
    execute,
  );
  expect(staged).toMatchObject({
    state: "staged",
    outcome: { state: "fixture-ack" },
  });
  if (staged.state !== "staged") throw Error("staging");
  expect(execute).toHaveBeenCalledTimes(1);
  expect(f.paths.slice(before)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
    "/private/api/v3/movie/8",
    "/private/api/v3/release?movieId=8",
    "/private/api/v3/queue?page=1&pageSize=25&movieIds=8",
    "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeMovie=true&movieIds=8",
    "/private/api/v3/movie/8",
    "/private/api/v3/movie/8",
  ]);
  expect(JSON.stringify(staged)).not.toMatch(
    /private\.invalid|fiction|guid|indexerId/iu,
  );
  before = f.paths.length;
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "already-staged", operationId: staged.operationId });
  expect(f.paths).toHaveLength(before);
  expect(execute).toHaveBeenCalledTimes(1);
});

test("dormant grab bridge refuses default configuration and stops subsequent native reads after authority is withdrawn", async () => {
  const f = fixture("radarr");
  const query = {
    source: draftId,
    target: { kind: "film", movieId: 8, tmdbId: 401 },
  };
  const permission = { ...f.permission, selectionScope: "withdraw-stage-test" };
  let authorized = true;
  const authority = {
    confirmedByUser: true,
    authorize: async () => authorized,
  };
  const execute = vi.fn(async () => null);
  const disabled = createPrivateArrDraftInspection(f.options, "private-web");
  expect(
    await disabled.stageReleaseGrab(
      "admin",
      query,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(f.paths).toHaveLength(0);
  const inspect = createPrivateArrDraftInspection(f.options, "private-web", {
    releaseGrabStaging: true,
  });
  f.releases.rows = [
    {
      approved: true,
      rejected: false,
      temporarilyRejected: false,
      downloadAllowed: true,
      rejections: [],
      mappedMovieId: 8,
      tmdbId: 401,
      indexerId: 5,
      indexer: "Fixture",
      guid: "private",
      protocol: "torrent",
      infoHash: "ab".repeat(20),
      size: 125,
    },
  ];
  f.selectedMedia.value.hasFile = false;
  f.selectedMedia.value.movieFileId = 0;
  const initial = await inspect.inspectReleases("admin", query, permission);
  if (initial.status !== "observed") throw Error("initial");
  const prepared = await inspect.inspectReleases(
    "admin",
    { ...query, sessionId: initial.sessionId, prepareRank: 1 },
    permission,
  );
  if (
    prepared.status !== "observed" ||
    prepared.preparation?.status !== "revalidated"
  )
    throw Error("prepare");
  const request = {
    ...query,
    sessionId: initial.sessionId,
    confirmPreparationRef: prepared.preparation.preparationRef,
  };
  await inspect.inspectReleases("admin", request, permission);
  const before = f.paths.length;
  f.onRead.callback = () => {
    if (f.paths.at(-1)?.includes("/release?")) authorized = false;
  };
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(f.paths.slice(before)).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
    "/private/api/v3/movie/8",
    "/private/api/v3/release?movieId=8",
  ]);
  expect(execute).not.toHaveBeenCalled();
});

test("dormant workflow composes explicit source-bound consent, fresh GET, one durable admission and one isolated synthetic POST", async () => {
  const { createActiveReleaseGrabWorkflow } =
    await import("./active-release-grab-workflow.js");
  const f = fixture("radarr");
  const inspection = createPrivateArrDraftInspection(f.options, "private-web", {
    releaseGrabStaging: true,
  });
  const permission = { ...f.permission, selectionScope: "mcp-fixture-scope" };
  const target = { kind: "film" as const, movieId: 8, tmdbId: 401 },
    query = { source: draftId, target };
  const native = { guid: "private-fixture-guid", indexerId: 5 };
  f.releases.rows = [
    {
      ...native,
      approved: true,
      rejected: false,
      temporarilyRejected: false,
      downloadAllowed: true,
      rejections: [],
      mappedMovieId: 8,
      tmdbId: 401,
      indexer: "Fixture",
      protocol: "torrent",
      infoHash: "ab".repeat(20),
      size: 125,
    },
  ];
  f.selectedMedia.value.hasFile = false;
  f.selectedMedia.value.movieFileId = 0;
  const initial = await inspection.inspectReleases("admin", query, permission);
  if (initial.status !== "observed") throw Error("initial");
  const prepared = await inspection.inspectReleases(
    "admin",
    { ...query, sessionId: initial.sessionId, prepareRank: 1 },
    permission,
  );
  if (
    prepared.status !== "observed" ||
    prepared.preparation?.status !== "revalidated"
  )
    throw Error("prepare");
  await inspection.inspectReleases(
    "admin",
    {
      ...query,
      sessionId: initial.sessionId,
      confirmPreparationRef: prepared.preparation.preparationRef,
    },
    permission,
  );
  const grant = {
    id: draftId,
    revision: "a".repeat(64),
    activationId: "22222222-3333-4444-8555-666666666666",
    writeEpoch: "33333333-4444-4555-8666-777777777777",
    enabled: true,
    writeHeld: false,
  };
  type Receipt = import("@arrpilot/database").CommandReceipt;
  let receipt: Receipt | null = null;
  let admitted = false;
  const ledger = vi.fn(
    async (
      _actor: unknown,
      action: string,
      value: unknown,
    ): Promise<import("@arrpilot/database").CommandLedgerResult> => {
      if (action === "reserve") {
        const now = new Date().toISOString();
        const request = value as Pick<
          Receipt,
          "operationId" | "sourceId" | "target" | "operation" | "channel"
        >;
        receipt = {
          ...request,
          state: "reserved",
          reason: "confirmed-intent",
          createdAt: now,
          updatedAt: now,
          dispatchAdmittedAt: null,
          nativeCommandId: null,
          transfer: "not-checked",
          file: "not-checked",
          events: [],
        };
        return { state: "recorded", receipt };
      }
      if (!receipt) return { state: "unavailable" };
      if (action === "claim") {
        receipt = { ...receipt, state: "dispatching" };
        return { state: "claimed", receipt, claimId: "fixture-claim" };
      }
      if (action === "admit-dispatch") {
        admitted = true;
        return { state: "admitted" };
      }
      if (action === "settle") {
        expect(value).toMatchObject({ outcome: "accepted" });
        receipt = { ...receipt, state: "accepted", reason: "adapter-accepted" };
        return { state: "recorded", receipt };
      }
      return { state: "unavailable" };
    },
  );
  const dispatch = vi.fn(async (request: unknown) => {
    expect(admitted).toBe(true);
    expect(request).toMatchObject({
      authority: identity,
      path: "/private/api/v3/release",
      release: native,
    });
    return {
      status: 200,
      contentType: "application/json",
      body: Buffer.from(JSON.stringify(native)),
    };
  });
  const store = {
    readReleaseGrabAccess: vi.fn(async () => ({ ...grant })),
    readActiveReleaseGrabKey: vi.fn(async () => Buffer.from(key)),
    runArrCommandLedger: ledger,
  };
  const options = {
    store,
    inspection,
    approval,
    openEnvelope: () => null,
    connect: async () => ({
      peer: () => ({
        address,
        port: 443,
        tls: {
          approved: true,
          authorized: true,
          identity,
          protocol: "TLSv1.3",
        },
      }),
      dispatch,
      close: () => undefined,
    }),
  };
  const disabled = createActiveReleaseGrabWorkflow(options);
  const flow = createActiveReleaseGrabWorkflow({
    ...options,
    nativeQualified: () => true,
  });
  const cap = {
    actor: "admin",
    scope: permission.selectionScope,
    channel: "mcp" as const,
    sessionDigest: Buffer.alloc(32, 7),
    signal: permission.signal,
    stillSignedIn: permission.stillSignedIn,
    stillChannelAuthorized: vi.fn(async (source: string) => source === draftId),
  };
  const request = {
    ...query,
    sessionId: initial.sessionId,
    preparationRef: prepared.preparation.preparationRef,
    confirmed: true,
  };
  const before = f.paths.length;
  expect(await disabled(cap, request)).toEqual({ state: "not-qualified" });
  expect(await flow(cap, { ...request, confirmed: false })).toEqual({
    state: "not-qualified",
  });
  expect(await flow(cap, { ...request, guid: native.guid })).toEqual({
    state: "not-qualified",
  });
  expect(
    await flow({ ...cap, stillChannelAuthorized: async () => false }, request),
  ).toEqual({ state: "not-qualified" });
  expect(f.paths).toHaveLength(before);
  expect(ledger).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalled();
  const result = await flow(cap, request);
  expect(result).toMatchObject({
    state: "staged",
    outcome: {
      state: "journal-result",
      result: {
        state: "recorded",
        receipt: {
          operation: "release-grab",
          state: "accepted",
          channel: "mcp",
          file: "not-checked",
          transfer: "not-checked",
        },
      },
    },
  });
  expect(ledger.mock.calls.map((c) => c[1])).toEqual([
    "reserve",
    "claim",
    "admit-dispatch",
    "settle",
  ]);
  expect(JSON.stringify(ledger.mock.calls)).not.toContain(native.guid);
  expect(JSON.stringify(result)).not.toContain(native.guid);
  expect(dispatch).toHaveBeenCalledTimes(1);
  if (result.state !== "staged") throw Error("staging");
  const afterwards = f.paths.length;
  expect(await flow(cap, request)).toEqual({
    state: "already-staged",
    operationId: result.operationId,
  });
  expect(f.paths).toHaveLength(afterwards);
  expect(dispatch).toHaveBeenCalledTimes(1);
  grant.enabled = false;
  expect(await flow(cap, request)).toEqual({ state: "not-qualified" });
});

test("MCP grab workflow has no capability by default and an opt-in still needs exact live source consent plus an existing consultative receipt", async () => {
  const { createLocalMcpApprovedCataloguePage } =
    await import("./local-mcp-private-arr.js");
  const f = fixture("radarr");
  const auth = {
    token: "fixture-token",
    clientId: "sdk",
    scopes: ["library:read", "release:grab"],
    expiresAt: Math.floor(Date.now() / 1000) + 60,
    extra: { accountId: "admin", consentId: "grab-consent" },
  };
  let active = true;
  const oauth = {
    revalidate: async () => auth,
    readConsent: async () =>
      active
        ? {
            id: "grab-consent",
            accountId: "admin",
            clientId: "sdk",
            releaseGrab: true as const,
            sources: [draftId],
          }
        : null,
  };
  const signal = f.permission.signal,
    query = {
      source: draftId,
      target: { kind: "film" as const, movieId: 8, tmdbId: 401 },
      sessionId: "11111111-2222-4333-8444-555555555555",
      preparationRef: "22222222-3333-4444-8555-666666666666",
      confirmed: true,
    };
  const disabled = createLocalMcpApprovedCataloguePage({ ...f.options, oauth });
  expect(await disabled.executeReleaseGrab(auth, query, signal)).toBeNull();
  const digest = vi.fn(() => new Uint8Array(32).fill(7));
  const store = {
    readReleaseGrabAccess: vi.fn(async () => ({
      enabled: true,
      writeHeld: false,
      id: draftId,
      revision: "a".repeat(64),
      activationId: "33333333-4444-4555-8666-777777777777",
      writeEpoch: "44444444-5555-4666-8777-888888888888",
    })),
    readActiveReleaseGrabKey: vi.fn(async () => Buffer.from(key)),
    runArrCommandLedger: vi.fn(async () => ({ state: "unavailable" as const })),
    listActiveArrSources: vi.fn(async () => []),
  };
  const enabled = createLocalMcpApprovedCataloguePage({
    ...f.options,
    oauth,
    releaseGrab: { store, digest, available: () => true },
  });
  expect(
    await enabled.executeReleaseGrab(
      { ...auth, scopes: ["library:read"] },
      query,
      signal,
    ),
  ).toBeNull();
  expect(
    await enabled.executeReleaseGrab(
      auth,
      { ...query, confirmed: false },
      signal,
    ),
  ).toBeNull();
  active = false;
  expect(await enabled.executeReleaseGrab(auth, query, signal)).toBeNull();
  expect(digest).not.toHaveBeenCalled();
  active = true;
  expect(await enabled.executeReleaseGrab(auth, query, signal)).toEqual({
    state: "not-qualified",
  });
  expect(digest).toHaveBeenCalledTimes(1);
  expect(store.readActiveReleaseGrabKey).not.toHaveBeenCalled();
  expect(store.runArrCommandLedger).not.toHaveBeenCalled();
  expect(f.paths).toHaveLength(0);
});

test("qualified Sonarr grab reads exact episode history, refuses an ignored filter or any matching history and never relaxes the series queue", async () => {
  const f = fixture("sonarr"),
    inspect = createPrivateArrDraftInspection(f.options, "private-web", {
      releaseGrabStaging: true,
    });
  const permission = {
    ...f.permission,
    selectionScope: "episode-grab-history-test",
  };
  const target = {
    kind: "episode",
    seriesId: 8,
    seasonNumber: 1,
    episodeNumber: 1,
    episodeId: 91,
  };
  const query = { source: draftId, target };
  const raw = {
    approved: true,
    rejected: false,
    temporarilyRejected: false,
    downloadAllowed: true,
    rejections: [],
    mappedSeriesId: 8,
    mappedSeasonNumber: 1,
    mappedEpisodeNumbers: [1],
    mappedEpisodeInfo: [{ id: 91, seasonNumber: 1, episodeNumber: 1 }],
    fullSeason: false,
    indexerId: 19,
    indexer: "Fixture",
    guid: "synthetic-episode-history-unique",
    protocol: "torrent",
    infoHash: "7f".repeat(20),
    size: 125,
  };
  f.releases.rows = [raw];
  f.episodeOverride.value = [
    {
      id: 91,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 1,
      hasFile: false,
      episodeFileId: 0,
    },
    {
      id: 92,
      seriesId: 8,
      seasonNumber: 1,
      episodeNumber: 2,
      hasFile: false,
      episodeFileId: 0,
    },
  ];
  const historyPath =
    "/private/api/v3/history?page=1&pageSize=25&sortKey=date&sortDirection=descending&includeSeries=true&includeEpisode=true&seriesIds=8&episodeId=91";
  const queuePath = "/private/api/v3/queue?page=1&pageSize=25&seriesIds=8";
  const previous = {
    id: 1,
    seriesId: 8,
    episodeId: 92,
    eventType: "grabbed",
    date: "2026-12-01T10:00:00Z",
    downloadId: "7f".repeat(20),
    data: { protocol: "2", guid: raw.guid, indexer: raw.indexer },
  };
  async function prepare() {
    const page = await inspect.inspectReleases("admin", query, permission);
    if (page.status !== "observed") throw Error("page");
    const prep = await inspect.inspectReleases(
      "admin",
      { ...query, sessionId: page.sessionId, prepareRank: 1 },
      permission,
    );
    if (
      prep.status !== "observed" ||
      prep.preparation?.status !== "revalidated"
    )
      throw Error("prep");
    return {
      ...query,
      sessionId: page.sessionId,
      confirmPreparationRef: prep.preparation.preparationRef,
    };
  }
  // Simulate an upstream ignoring its explicit episode filter. The foreign
  // row cannot be treated as an empty episode-filtered history.
  const blockedRequest = await prepare();
  f.history.totalRecords = 1;
  f.history.records = [previous];
  const unverified = await inspect.inspectReleases(
    "admin",
    blockedRequest,
    permission,
  );
  expect(unverified).toMatchObject({
    confirmation: {
      status: "selection-recorded",
      duplicateEvidence: {
        nativeFilter: "series",
        historyFilter: "episode",
        history: { state: "unavailable" },
      },
    },
  });
  const authority = { confirmedByUser: true, authorize: async () => true };
  const execute = vi.fn(async () => ({ state: "fixture-only" }));
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      blockedRequest,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(execute).not.toHaveBeenCalled();
  // Native exact-target filtering now returns an empty page (other episode's
  // prior history was not returned). The series queue remains unfiltered by episode.
  f.history.totalRecords = 0;
  f.history.records = [];
  const request = await prepare();
  const receipt = await inspect.inspectReleases("admin", request, permission);
  expect(receipt).toMatchObject({
    confirmation: {
      status: "selection-recorded",
      duplicateEvidence: {
        nativeFilter: "series",
        historyFilter: "episode",
        queue: { state: "observed", totalRecords: 0 },
        history: { state: "observed", totalRecords: 0 },
      },
    },
  });
  expect(f.paths).toContain(historyPath);
  expect(f.paths).toContain(queuePath);
  f.history.totalRecords = 1;
  f.history.records = [{ ...previous, episodeId: 91 }];
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(execute).not.toHaveBeenCalled();
  f.history.totalRecords = 0;
  f.history.records = [];
  f.queue.totalRecords = 1;
  f.queue.records = [
    {
      id: 3,
      seriesId: 8,
      episodeId: 92,
      protocol: "torrent",
      downloadId: "00".repeat(20),
    },
  ];
  expect(
    await inspect.stageReleaseGrab(
      "admin",
      request,
      permission,
      authority,
      execute,
    ),
  ).toEqual({ state: "not-qualified" });
  expect(execute).not.toHaveBeenCalled();
  f.queue.totalRecords = 0;
  f.queue.records = [];
  const staged = await inspect.stageReleaseGrab(
    "admin",
    request,
    permission,
    authority,
    execute,
  );
  expect(staged).toMatchObject({
    state: "staged",
    outcome: { state: "fixture-only" },
  });
  expect(execute).toHaveBeenCalledTimes(1);
  expect(
    f.paths
      .filter((path) => path.includes("/history?"))
      .every((path) => path === historyPath),
  ).toBe(true);
});

test("production owner-local preference service resolves exact native identity without search or mutation and passes only the durable writer guard", async () => {
  const f = fixture("radarr");
  const target = { kind: "film" as const, movieId: 8, tmdbId: 401 };
  const preference = {
    priority: "high" as const,
    exclusion: "ignored" as const,
    untilMs: null,
    reason: "Fixture",
  };
  const run = vi.fn(async () => ({
    state: "saved" as const,
    canEdit: true,
    preference: {
      ...preference,
      version: 1,
      updatedAtMs: 10,
      effectiveExclusion: "ignored" as const,
      expired: false,
    },
  }));
  const service = createPrivatePersonalMediaPreference({
    ...f.options,
    store: { ...f.options.store, runPersonalMediaPreference: run },
  });
  const guard = vi.fn(() => true);
  const query = { source: draftId, target, expectedVersion: 0, preference };
  expect(
    await service.writeProductionOAuth(
      "owner",
      { ...query, target: { kind: "film", movieId: 8 } },
      f.permission,
      guard,
    ),
  ).toEqual({ state: "unavailable" });
  expect(f.paths).toEqual([]);
  expect(
    await service.writeProductionOAuth(
      "owner",
      { ...query, target: { ...target, tmdbId: 999 } },
      f.permission,
      guard,
    ),
  ).toEqual({ state: "unavailable" });
  expect(run).not.toHaveBeenCalled();
  f.paths.length = 0;
  expect(
    await service.writeProductionOAuth("owner", query, f.permission, guard),
  ).toMatchObject({
    state: "saved",
    source: draftId,
    target,
    preference: { version: 1 },
    canEdit: true,
  });
  expect(f.paths).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/movie/8",
  ]);
  expect(run).toHaveBeenLastCalledWith(
    "owner",
    "save",
    {
      source: draftId,
      revision: "a".repeat(64),
      target,
      expectedVersion: 0,
      preference,
    },
    undefined,
    undefined,
    undefined,
    guard,
  );
  f.permission.stillSignedIn.mockResolvedValue(false);
  expect(
    await service.writeProductionOAuth("owner", query, f.permission, guard),
  ).toEqual({ state: "unavailable" });
  expect(run).toHaveBeenCalledTimes(1);
});
