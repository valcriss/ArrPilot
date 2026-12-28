import { projectPrivateLibraryStatistics } from "../application/private-library-statistics.js";
import {
  createLocalFixtureConsentRequests,
  createLocalPrivateWebConsentRequests,
} from "../application/local-mcp-oauth-consent-requests.js";
import type { ArrDemoDefaults } from "@arrpilot/database";
import { once } from "node:events";
import { createServer } from "node:http";
import { Script } from "node:vm";
import { privateSourceSetupPage } from "./local-arr-draft-page.js";
import { expect, test, vi } from "vitest";
import { createLocalWebLoginRoutes } from "./local-web-login-routes.js";

const payload = "A".repeat(43);
const challenge = "wc1_" + payload;
const session = "ws1_" + payload;

test("the private setup page emits a valid script for the combined agenda", () => {
  const script = /<script>([\s\S]+)<\/script>/u.exec(
    privateSourceSetupPage,
  )?.[1];
  expect(script).toContain("/private-mixed-agenda");
  expect(() => new Script(script!)).not.toThrow();
});

test("fixture routes gate page and data, validate origin and promote credentials", async () => {
  const close = vi.fn(async () => {});
  const begin = vi.fn(async () => ({
    token: challenge,
    remainingSeconds: 100,
  }));
  const complete = vi.fn(async () => ({ token: session }));
  const identity = vi.fn(async (token: string) =>
    token === session ? { userId: "fixture" } : null,
  );
  const dataset = vi.fn(() => ({ series: [] }));
  const expectedActivation = {
    state: "preview",
    phase: "activated",
    observedMonitored: false,
    simulatedMonitored: true,
  } as const;
  const readActivation = vi.fn(async () => expectedActivation);

  const simulatedHistory = { asOf: "2026-12-12T12:00:00.000Z", events: [] };
  const readMonitoringHistory = vi.fn(async () => simulatedHistory);
  const readMonitoringUndo = vi.fn(
    async () => ({ state: "unavailable" }) as const,
  );

  const monitoringSimulations = {
    read: vi.fn(async () => simulatedHistory),
    record: vi.fn(async () => ({
      state: "recorded" as const,
      eventIds: ["mh-rehearsal"],
    })),
    undo: vi.fn(async () => ({ state: "unavailable" }) as const),
    undoBatch: vi.fn(async () => ({
      rows: [{ state: "unavailable" as const }],
    })),
  };
  let handle: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handle(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing test socket");
    const origin = "http://127.0.0.1:" + address.port;
    handle = createLocalWebLoginRoutes({
      port: address.port,
      login: {
        beginBrowser: begin,
        completeBrowser: complete,
        cancelBrowser: close,
      },
      resolveSession: identity,
      readSeries: dataset,
      readSeriesActivation: readActivation,
      readMonitoringHistory,
      readMonitoringUndo,
      monitoringSimulations,
      page: {
        html: "<h1>Fixture</h1>",
        assets: new Map([
          [
            "/assets/test.js",
            { contentType: "text/javascript", body: Buffer.from("export {};") },
          ],
        ]),
      },
    });
    const post = (path: string, value: unknown, headers: HeadersInit = {}) =>
      fetch(origin + "/api/v1/demo/login/" + path, {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(value),
      });
    const creds = {
      email: "fixture@example.test",
      password: "A fixture passphrase",
    };
    const pending = "arrpilot-dev-challenge=" + challenge;
    const authenticated = "arrpilot-dev-session=" + session;
    const protectedPath = "/api/v1/demo/series";
    expect((await fetch(origin + "/", { redirect: "manual" })).status).toBe(
      303,
    );
    const login = await fetch(origin + "/");
    expect(login.headers.get("content-security-policy")).toContain(
      "form-action 'none'",
    );
    expect(await login.text()).toContain("Connexion ArrPilot");
    expect(await (await fetch(origin + "/assets/test.js")).text()).toBe(
      "export {};",
    );
    expect(
      (await fetch(origin + protectedPath, { headers: { cookie: pending } }))
        .status,
    ).toBe(401);
    expect(dataset).not.toHaveBeenCalled();
    expect(
      (
        await fetch(origin + protectedPath, {
          headers: { "x-forwarded-for": "192.0.2.1" },
        })
      ).status,
    ).toBe(403);
    expect(
      (await post("password", creds, { origin: "http://other.example.test" }))
        .status,
    ).toBe(403);
    expect((await post("password", { ...creds, extra: true })).status).toBe(
      400,
    );
    expect(
      (await post("password", creds, { "content-type": "text/plain" })).status,
    ).toBe(415);
    expect(
      (await post("password", { ...creds, password: "x".repeat(4100) })).status,
    ).toBe(413);
    expect(begin).not.toHaveBeenCalled();
    const res = await post("password", creds, { cookie: pending });
    expect(res.status).toBe(204);
    expect(res.headers.getSetCookie()).toEqual([
      expect.stringContaining(pending),
    ]);
    expect(close).toHaveBeenCalledExactlyOnceWith(challenge);
    expect((await post("totp", { code: "123456" })).status).toBe(401);
    expect(
      (await post("totp", { code: "abc" }, { cookie: pending })).status,
    ).toBe(400);
    const promoted = await post(
      "totp",
      { code: "123456" },
      { cookie: pending },
    );
    expect(promoted.status).toBe(204);
    expect(promoted.headers.getSetCookie()).toEqual([
      expect.stringContaining("Max-Age=0"),
      expect.stringContaining(authenticated),
    ]);
    const result = await fetch(origin + protectedPath, {
      headers: { cookie: authenticated },
    });
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ series: [] });
    expect(dataset).toHaveBeenCalledTimes(1);
    expect(
      await (
        await fetch(origin + "/", { headers: { cookie: authenticated } })
      ).text(),
    ).toBe("<h1>Fixture</h1>");
    expect(
      (
        await fetch(origin + "/api/v1/demo/session", {
          headers: { cookie: authenticated },
        })
      ).status,
    ).toBe(204);
    const activation = {
      source: "sonarr-east",
      seriesId: 44,
      title: "Test",
      year: 2020,
      expectedMonitored: false,
      activatesOn: "2026-12-12",
      simulatedDay: "2026-12-12",
    };
    const activationUrl =
      origin + "/api/v1/demo/library/series-activation-preview";
    const preview = (value: unknown, headers: HeadersInit = {}) =>
      fetch(activationUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie: authenticated,
          ...headers,
        },
        body: JSON.stringify(value),
      });
    expect((await fetch(activationUrl)).status).toBe(404);
    expect((await preview(activation, { cookie: pending })).status).toBe(401);
    expect(
      (await preview(activation, { origin: "http://other.example.test" }))
        .status,
    ).toBe(403);
    expect(
      (await preview({ ...activation, expectedMonitored: true })).status,
    ).toBe(400);
    expect(
      (await preview({ ...activation, title: "x".repeat(2200) })).status,
    ).toBe(413);
    identity
      .mockResolvedValueOnce({ userId: "fixture" })
      .mockResolvedValueOnce(null);
    expect((await preview(activation)).status).toBe(401);
    expect(readActivation).not.toHaveBeenCalled();
    const projection = await preview(activation);
    expect(projection.status).toBe(200);
    expect(projection.headers.get("cache-control")).toBe("no-store");
    expect(await projection.json()).toEqual(expectedActivation);
    expect(readActivation).toHaveBeenCalledExactlyOnceWith(
      "fixture",
      activation,
    );
    expect(
      (await fetch(origin + "/api/v1/demo/library/series-pause-preview"))
        .status,
    ).toBe(404);
    const journalUrl = origin + "/api/v1/demo/library/monitoring-history";
    expect((await fetch(journalUrl)).status).toBe(401);
    expect((await fetch(journalUrl, { method: "POST" })).status).toBe(404);
    const journal = await fetch(journalUrl, {
      headers: { cookie: authenticated },
    });
    expect(journal.status).toBe(200);
    expect(await journal.json()).toEqual(simulatedHistory);
    expect(readMonitoringHistory).toHaveBeenCalledExactlyOnceWith("fixture");

    const undoUrl = origin + "/api/v1/demo/library/monitoring-undo-preview";
    const testUndo = (body: unknown) =>
      fetch(undoUrl, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie: authenticated,
        },
        body: JSON.stringify(body),
      });
    expect(
      (await testUndo({ eventId: "mh-test", source: "sonarr-east" })).status,
    ).toBe(400);
    expect((await testUndo({ eventId: "mh-" + "x".repeat(300) })).status).toBe(
      413,
    );
    expect(readMonitoringUndo).not.toHaveBeenCalled();
    const unavailableUndo = await testUndo({ eventId: "mh-test" });
    expect(unavailableUndo.status).toBe(200);
    expect(await unavailableUndo.json()).toEqual({ state: "unavailable" });
    expect(readMonitoringUndo).toHaveBeenCalledExactlyOnceWith("fixture", {
      eventId: "mh-test",
    });
    const simulation = origin + "/api/v1/demo/library/monitoring-simulations";
    const simulationUndo =
      origin + "/api/v1/demo/library/monitoring-simulation-undo-preview";
    const input = {
      items: [
        {
          kind: "series",
          source: "sonarr-east",
          seriesId: 7,
          title: "Test",
          year: 2020,
          expectedMonitored: false,
        },
      ],
      targetMonitored: true,
      confirmed: true,
    };
    const bridge = (url: string, value: unknown, from = origin) =>
      fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: from,
          cookie: authenticated,
        },
        body: JSON.stringify(value),
      });
    expect((await fetch(simulation)).status).toBe(401);
    expect(
      await (
        await fetch(simulation, { headers: { cookie: authenticated } })
      ).json(),
    ).toEqual(simulatedHistory);
    expect(monitoringSimulations.read).toHaveBeenCalledExactlyOnceWith(
      "fixture",
    );
    expect(
      (await bridge(simulation, input, "http://localhost:389")).status,
    ).toBe(403);
    expect(
      (await bridge(simulation, { ...input, confirmed: false })).status,
    ).toBe(400);
    expect(monitoringSimulations.record).not.toHaveBeenCalled();
    expect(await (await bridge(simulation, input)).json()).toEqual({
      state: "recorded",
      eventIds: ["mh-rehearsal"],
    });
    expect(monitoringSimulations.record).toHaveBeenCalledExactlyOnceWith(
      "fixture",
      "web",
      input,
    );
    expect(
      await (await bridge(simulationUndo, { eventId: "mh-rehearsal" })).json(),
    ).toEqual({ state: "unavailable" });
    expect(monitoringSimulations.undo).toHaveBeenCalledExactlyOnceWith(
      "fixture",
      "mh-rehearsal",
    );
    expect((await fetch(origin + "/not-mounted")).status).toBe(404);
  } finally {
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
});

test("local draft configuration requires a live admin and a same-session CSRF token", async () => {
  const alternate = "ws1_" + "B".repeat(42) + "A";
  const cookie = (token: string) => "arrpilot-dev-session=" + token;
  const draftId = "arr-12345678-0000-0000-0000-123456789abc";
  const draft = {
    id: draftId,
    name: "Recette",
    kind: "sonarr",
    state: "draft",
    hasApiKey: true,
    baseUrl: "https://example.invalid/fixture/",
    apiKeyEnvelope: "never-return-this",
  } as const;
  let applied: ArrDemoDefaults | undefined;
  const list = vi.fn(async (id: string) =>
    id === "admin"
      ? {
          items: [
            applied === undefined ? draft : { ...draft, demoDefaults: applied },
          ],
          truncated: false,
        }
      : null,
  );
  const create = vi.fn(async (_id: string, input: { name: string }) =>
    input.name === "Refusé" ? null : draft,
  );
  const storedDefaults = {
    provenance: "local-fixture",
    profile: { id: 11, name: "Séries" },
    folder: { id: 51, path: "/demo/series" },
  } as const;
  const saveDemoDefaults = vi.fn(
    async (_userId: string, value: { draftId: string }) =>
      value.draftId === draftId
        ? { ...storedDefaults, other: "not-for-browser" }
        : null,
  );
  let choicesPresent = true;
  let foldersPresent = true;
  let profileName = "Séries";
  let fixtureAvailable = true;
  const references = vi.fn(async () =>
    fixtureAvailable
      ? {
          profiles: choicesPresent
            ? [{ id: 11, name: profileName, hidden: true }]
            : [],
          folders: foldersPresent
            ? [{ id: 51, path: "/demo/series", hidden: true }]
            : [],
        }
      : null,
  );
  let startProbe!: () => void;
  let finishProbe!: () => void;
  const firstProbe = new Promise<void>((resolve) => {
    startProbe = resolve;
  });
  const heldProbe = new Promise<void>((resolve) => {
    finishProbe = resolve;
  });
  const probe = vi.fn(async (kind: "sonarr" | "radarr") => {
    if (kind === "sonarr") {
      startProbe();
      await heldProbe;
      return {
        state: "reachable",
        version: "4.0.0.1",
        private: "not-for-browser",
      };
    }
    return { state: "key-unavailable", version: "do-not-return" };
  });
  let active = true;
  let handle: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handle(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing test socket");
    const origin = "http://127.0.0.1:" + address.port;
    const options = {
      port: address.port,
      login: {
        beginBrowser: vi.fn(async () => null),
        completeBrowser: vi.fn(async () => null),
        cancelBrowser: vi.fn(async () => {}),
      },
      resolveSession: async (token: string) =>
        !active ? null : { userId: token === session ? "admin" : "observer" },
    };
    const screen = origin + "/configuration/instances";
    const api = origin + "/api/v1/demo/instance-drafts";
    const admin = { cookie: cookie(session) };
    const observer = { cookie: cookie(alternate) };
    const accessPath = origin + "/api/v1/demo/observer-access";
    const listAccess = vi.fn((actor: string) =>
      actor === "admin"
        ? [
            {
              id: "sonarr-east",
              label: "Sonarr Est",
              allowed: true,
              internal: "do-not-project",
            },
          ]
        : null,
    );
    const changeAccess = vi.fn(
      (
        actor: string,
        value: { sourceId: string; allow: boolean; expected: boolean },
      ) =>
        actor !== "admin"
          ? ("forbidden" as const)
          : value.sourceId === "sonarr-east"
            ? ("changed" as const)
            : ("conflict" as const),
    );
    const catalogUrl = origin + "/api/v1/demo/destination-settings?source=";
    let signalRead!: () => void;
    let releaseRead!: () => void;
    const readStarted = new Promise<void>((resolve) => {
      signalRead = resolve;
    });
    const readReleased = new Promise<void>((resolve) => {
      releaseRead = resolve;
    });
    let observerAllowed = true;
    const readFixtureDestinationReferences = vi.fn(async () => {
      signalRead();
      await readReleased;
      return {
        profiles: [
          { id: 11, name: "Profil fictif", ignored: "not-for-browser" },
        ],
        folders: [{ id: 31, path: "/demo/east" }],
      };
    });
    const fixtureHealth = {
      read: async (userId: string) => ({
        sources:
          userId === "observer" && !observerAllowed
            ? []
            : [
                {
                  id: "sonarr-east",
                  kind: "sonarr" as const,
                  state: "available" as const,
                  checkedAt: "2026-01-01T12:00:00.000Z",
                  changes: [],
                  diagnostic: "unobserved" as const,
                  itemCount: 0,
                },
              ],
      }),
      refresh: async () => false,
    };
    handle = createLocalWebLoginRoutes(options);
    expect(
      (await fetch(catalogUrl + "sonarr-east", { headers: admin })).status,
    ).toBe(404);
    expect((await fetch(accessPath, { headers: admin })).status).toBe(404);
    expect((await fetch(api, { headers: admin })).status).toBe(404);

    handle = createLocalWebLoginRoutes({
      ...options,
      drafts: { list, create, probe, references, saveDemoDefaults },
      fixtureObserverAccess: { list: listAccess, change: changeAccess },
      fixtureHealth,
      readFixtureDestinationReferences,
    });
    expect((await fetch(catalogUrl + "sonarr-east")).status).toBe(401);
    expect(
      (await fetch(catalogUrl + "sonarr-east&extra=1", { headers: admin }))
        .status,
    ).toBe(400);
    expect(
      (
        await fetch(catalogUrl + "sonarr-east", {
          headers: admin,
          method: "POST",
        })
      ).status,
    ).toBe(404);
    expect(
      (await fetch(catalogUrl + "sonarr-main", { headers: observer })).status,
    ).toBe(404);
    expect(readFixtureDestinationReferences).not.toHaveBeenCalled();
    const pendingCatalog = fetch(catalogUrl + "sonarr-east", {
      headers: observer,
    });
    await readStarted;
    observerAllowed = false;
    releaseRead();
    expect((await pendingCatalog).status).toBe(404);
    const catalog = await fetch(catalogUrl + "sonarr-east", { headers: admin });
    expect(catalog.status).toBe(200);
    expect(catalog.headers.get("cache-control")).toBe("no-store");
    expect(await catalog.json()).toStrictEqual({
      source: "sonarr-east",
      profiles: [{ id: 11, label: "Profil fictif" }],
      folders: [{ id: 31, label: "/demo/east" }],
    });
    expect(readFixtureDestinationReferences.mock.calls).toEqual([
      ["sonarr-east"],
      ["sonarr-east"],
    ]);
    expect((await fetch(api)).status).toBe(401);
    expect((await fetch(screen)).status).toBe(401);
    expect((await fetch(screen, { headers: observer })).status).toBe(403);
    expect((await fetch(api, { headers: observer })).status).toBe(403);
    const page = await fetch(screen, { headers: admin });
    expect(page.status).toBe(200);
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(page.headers.get("content-security-policy")).toContain(
      "form-action 'none'",
    );
    expect(await page.text()).toContain("Enregistrer le brouillon");

    const listed = await fetch(api, { headers: admin });
    expect(listed.status).toBe(200);
    const data = await listed.json();
    expect(data.items).toHaveLength(1);
    expect(data.probeAvailable).toBe(true);
    expect(data.items[0].baseUrl).toBe(draft.baseUrl);
    expect(JSON.stringify(data)).not.toContain(draft.apiKeyEnvelope);
    expect(data.csrf).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(data.fixtureObserverAccessAvailable).toBe(true);
    expect((await fetch(accessPath)).status).toBe(401);
    expect((await fetch(accessPath, { headers: observer })).status).toBe(403);
    const access = await fetch(accessPath, { headers: admin });
    expect(access.headers.get("cache-control")).toBe("no-store");
    expect(await access.json()).toStrictEqual({
      items: [{ id: "sonarr-east", label: "Sonarr Est", allowed: true }],
    });
    const setAccess = (body: unknown, csrf = data.csrf) =>
      fetch(accessPath, {
        method: "POST",
        headers: {
          ...admin,
          origin,
          "content-type": "application/json",
          "x-arrpilot-csrf": csrf,
        },
        body: JSON.stringify(body),
      });
    const withdraw = { sourceId: "sonarr-east", expected: true, allow: false };
    expect((await setAccess(withdraw, "A".repeat(43))).status).toBe(403);
    expect((await setAccess({ ...withdraw, allow: true })).status).toBe(400);
    expect((await setAccess({ ...withdraw, accountId: "admin" })).status).toBe(
      400,
    );
    expect(changeAccess).not.toHaveBeenCalled();
    expect(
      (await setAccess({ ...withdraw, sourceId: "outside-fixture" })).status,
    ).toBe(409);
    expect((await setAccess(withdraw)).status).toBe(204);
    expect(changeAccess).toHaveBeenLastCalledWith("admin", withdraw);
    const post = (body: unknown, headers: HeadersInit = {}) =>
      fetch(api, {
        method: "POST",
        headers: {
          ...admin,
          origin,
          "content-type": "application/json",
          "x-arrpilot-csrf": data.csrf,
          ...headers,
        },
        body: JSON.stringify(body),
      });
    const input = { kind: "sonarr", name: "Admin", apiKey: "fixture-only" };
    expect(
      (await post(input, { origin: "https://example.invalid" })).status,
    ).toBe(403);
    expect(
      (await post(input, { "x-arrpilot-csrf": "A".repeat(43) })).status,
    ).toBe(403);
    expect((await post(input, observer)).status).toBe(403);
    expect((await post({ ...input, enabled: true })).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
    const saved = await post(input);
    expect(saved.status).toBe(201);
    expect(saved.headers.get("cache-control")).toBe("no-store");
    expect(await saved.json()).toStrictEqual({
      id: draft.id,
      name: draft.name,
      kind: draft.kind,
      state: "draft",
      hasApiKey: true,
    });
    expect(create).toHaveBeenLastCalledWith("admin", input);
    expect((await post({ ...input, name: "Refusé" })).status).toBe(400);

    const testPath = api + "/test-connection";
    const probePost = (body: unknown, headers: HeadersInit = {}) =>
      fetch(testPath, {
        method: "POST",
        headers: {
          ...admin,
          origin,
          "content-type": "application/json",
          "x-arrpilot-csrf": data.csrf,
          ...headers,
        },
        body: JSON.stringify(body),
      });
    expect((await fetch(testPath, { headers: admin })).status).toBe(404);
    expect(
      (await probePost({ kind: "sonarr", address: "fixture" })).status,
    ).toBe(400);
    expect((await probePost({ kind: "sonarr" }, observer)).status).toBe(403);
    expect(probe).not.toHaveBeenCalled();
    const pendingProbe = probePost({ kind: "sonarr" });
    await firstProbe;
    try {
      expect((await probePost({ kind: "radarr" })).status).toBe(409);
    } finally {
      finishProbe();
    }
    const successfulProbe = await pendingProbe;
    expect(successfulProbe.headers.get("cache-control")).toBe("no-store");
    expect(await successfulProbe.json()).toStrictEqual({
      state: "reachable",
      version: "4.0.0.1",
      references: {
        profiles: [{ id: 11, name: "Séries" }],
        folders: [{ id: 51, path: "/demo/series" }],
      },
    });
    expect(await (await probePost({ kind: "radarr" })).json()).toStrictEqual({
      state: "unavailable",
    });
    expect(probe.mock.calls).toEqual([["sonarr"], ["radarr"]]);
    const selection = { kind: "sonarr", profileId: 11, folderId: 51 };
    const acceptedDefaults = await probePost(selection);
    expect(await acceptedDefaults.json()).toStrictEqual({
      state: "defaults-preview",
      profile: { id: 11, name: "Séries" },
      folder: { id: 51, path: "/demo/series" },
    });
    const incompatible = await probePost({
      ...selection,
      draftId: "arr-aaaaaaaa-0000-0000-0000-aaaaaaaaaaaa",
    });
    expect(incompatible.status).toBe(409);
    expect(await incompatible.json()).toStrictEqual({
      state: "draft-unavailable",
    });
    const savedDefaults = await probePost({ ...selection, draftId });
    expect(await savedDefaults.json()).toStrictEqual({
      state: "defaults-saved",
      ...storedDefaults,
    });
    expect(saveDemoDefaults).toHaveBeenLastCalledWith("admin", {
      draftId,
      kind: "sonarr",
      profileId: 11,
      profileName: "Séries",
      folderId: 51,
      folderPath: "/demo/series",
    });
    choicesPresent = false;
    const rejectedDefaults = await probePost(selection);
    expect(rejectedDefaults.status).toBe(409);
    expect(await rejectedDefaults.json()).toStrictEqual({
      state: "profile-unavailable",
    });
    expect(references.mock.calls).toHaveLength(5);

    const readiness = { action: "readiness", draftId };
    expect((await probePost(readiness, observer)).status).toBe(403);
    expect((await probePost({ ...readiness, kind: "radarr" })).status).toBe(
      400,
    );
    expect(
      (
        await probePost({
          ...readiness,
          draftId: "arr-aaaaaaaa-0000-0000-0000-aaaaaaaaaaaa",
        })
      ).status,
    ).toBe(409);
    const check = async (state: string) => {
      const result = await probePost(readiness);
      expect(result.status).toBe(200);
      expect(result.headers.get("cache-control")).toBe("no-store");
      expect(await result.json()).toStrictEqual({
        state,
        activationAvailable: false,
      });
    };
    references.mockClear();
    await check("incomplete");
    expect(references).not.toHaveBeenCalled();
    applied = storedDefaults;
    await check("profile-unavailable");
    foldersPresent = false;
    await check("reference-unavailable");
    choicesPresent = true;
    await check("folder-unavailable");
    const rejectedFolder = await probePost({ ...selection, draftId });
    expect(rejectedFolder.status).toBe(409);
    expect(await rejectedFolder.json()).toStrictEqual({
      state: "folder-unavailable",
    });
    foldersPresent = true;
    profileName = "Nouveau nom";
    await check("reference-changed");
    profileName = storedDefaults.profile.name;
    await check("fixture-verified");
    fixtureAvailable = false;
    await check("unavailable");
    const unavailableDefaults = await probePost({ ...selection, draftId });
    expect(unavailableDefaults.status).toBe(503);
    expect(await unavailableDefaults.json()).toStrictEqual({
      state: "unavailable",
    });
    expect(saveDemoDefaults).toHaveBeenCalledTimes(2);
    expect(
      (await (await fetch(api, { headers: admin })).json()).items[0]
        .demoDefaults,
    ).toStrictEqual(storedDefaults);

    active = false;
    expect((await fetch(api, { headers: admin })).status).toBe(401);
    expect((await post(input)).status).toBe(401);
    expect((await probePost({ kind: "sonarr" })).status).toBe(401);
    expect(create).toHaveBeenCalledTimes(2);
  } finally {
    await new Promise<void>((done, fail) =>
      server.close((error) => (error ? fail(error) : done())),
    );
  }
});

test("installation diagnostics are opt-in, read-only, strict, and recheck the session", async () => {
  const localLogin = {
    beginBrowser: vi.fn(async () => null),
    completeBrowser: vi.fn(async () => null),
    cancelBrowser: vi.fn(async () => {}),
  };
  const supported = {
    state: "available",
    report: {
      database: "verified",
      administrator: "configured",
      secondFactor: "confirmed",
    },
  } as const;
  const read = vi.fn(
    async (): Promise<
      typeof supported | { state: "forbidden" | "unavailable" }
    > => supported,
  );
  const identity = vi.fn(async (): Promise<{ userId: string } | null> => ({
    userId: "test-admin",
  }));
  let handle: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handle(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing test socket");
    const options = {
      port: address.port,
      login: localLogin,
      resolveSession: identity,
    };
    const endpoint =
      "http://127.0.0.1:" +
      address.port +
      "/api/v1/demo/installation-diagnostics";
    const headers = { cookie: "arrpilot-dev-session=" + session };
    const get = () => fetch(endpoint, { headers });
    handle = createLocalWebLoginRoutes(options);
    expect((await get()).status).toBe(404);

    handle = createLocalWebLoginRoutes({
      ...options,
      readInstallationDiagnostics: read,
    });
    expect((await fetch(endpoint)).status).toBe(401);
    expect((await fetch(endpoint, { method: "POST", headers })).status).toBe(
      404,
    );
    expect(read).not.toHaveBeenCalled();

    read.mockResolvedValueOnce({ state: "forbidden" });
    expect((await get()).status).toBe(403);
    read.mockResolvedValueOnce({ state: "unavailable" });
    expect((await get()).status).toBe(503);
    const unsafe = {
      ...supported,
      report: { ...supported.report, secret: "test-not-for-output" },
    };
    read.mockResolvedValueOnce(unsafe);
    const refused = await get();
    expect(refused.status).toBe(503);
    expect(await refused.text()).toBe("");

    identity
      .mockResolvedValueOnce({ userId: "test-admin" })
      .mockResolvedValueOnce(null);
    expect((await get()).status).toBe(401);
    const available = await get();
    expect(available.headers.get("cache-control")).toBe("no-store");
    expect(await available.json()).toEqual({
      ...supported.report,
      readiness: "not-assessed",
    });
    expect(read).toHaveBeenLastCalledWith("test-admin");
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test("the opt-in publication transport only accepts session-bound fixture actions", async () => {
  const credential = { cookie: "arrpilot-dev-session=" + session };
  const draftPath = "/api/v1/demo/instance-drafts";
  let active = true;
  const initial = {
    state: "available",
    generation: "initial",
    published: false,
    viewerAllowed: false,
  } as const;
  const inspect = vi.fn(async () => initial);
  const change = vi.fn(async () => ({ state: "stale" }) as const);
  let handle: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handle(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (address === null || typeof address === "string")
      throw new Error("Missing test socket");
    const origin = "http://127.0.0.1:" + address.port;
    const root = origin + draftPath;
    const publication = root + "/library-publication";
    const base: Parameters<typeof createLocalWebLoginRoutes>[0] = {
      port: address.port,
      login: {
        beginBrowser: vi.fn(),
        completeBrowser: vi.fn(),
        cancelBrowser: vi.fn(),
      },
      resolveSession: async (token) =>
        active && token === session ? { userId: "fixture" } : null,
      drafts: {
        list: async () => ({ items: [], truncated: false }),
        create: async () => null,
      },
      page: { html: "<h1>Fixture</h1>", assets: new Map() },
    };
    handle = createLocalWebLoginRoutes(base);
    expect((await fetch(publication, { headers: credential })).status).toBe(
      404,
    );
    handle = createLocalWebLoginRoutes({
      ...base,
      fixtureDraftPreview: {
        draftId: "fixture",
        validate: async () => ({ state: "not-validated" }),
        read: async () => ({ state: "not-validated" }),
      },
      fixtureDraftPublication: { inspect, change },
    });
    expect((await fetch(publication)).status).toBe(401);
    expect(
      (await fetch(publication, { method: "DELETE", headers: credential }))
        .status,
    ).toBe(404);
    const read = () => fetch(publication, { headers: credential });
    const details = await (await fetch(root, { headers: credential })).json();
    expect(details).toMatchObject({ fixtureDraftPublicationAvailable: true });
    const state = await read();
    expect(state.status).toBe(200);
    expect(state.headers.get("cache-control")).toContain("no-store");
    expect(await state.json()).toStrictEqual(initial);
    const post = (body: object, csrf?: string) =>
      fetch(publication, {
        method: "POST",
        headers: {
          ...credential,
          origin,
          "content-type": "application/json",
          ...(csrf ? { "x-arrpilot-csrf": csrf } : {}),
        },
        body: JSON.stringify(body),
      });
    const publish = { action: "publish", expectedGeneration: "initial" };
    expect((await post(publish)).status).toBe(403);
    expect(
      (await post({ ...publish, sourceId: "other" }, details.csrf)).status,
    ).toBe(400);
    expect(change).not.toHaveBeenCalled();
    const conflict = await post(publish, details.csrf);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toStrictEqual({ state: "stale" });
    expect(change).toHaveBeenCalledExactlyOnceWith(
      "fixture",
      "publish",
      "initial",
    );
    inspect.mockImplementationOnce(async () => {
      active = false;
      return initial;
    });
    expect((await read()).status).toBe(401);
    active = true;
    const draftId = "arr-12345678-1000-1000-1000-123456789abc";
    const choice = {
      source: "radarr-test",
      kind: "radarr" as const,
      profile: { id: 11, name: "HD" },
      folder: { id: 31, path: "/demo/radarr" },
    };
    const confirmed = {
      source: choice.source,
      kind: choice.kind,
      state: "confirmed" as const,
      profile: { state: "confirmed" as const, value: choice.profile },
      folder: { state: "confirmed" as const, value: choice.folder },
    };
    const member = {
      previewDestination: vi.fn(
        async (): Promise<typeof confirmed | null> => confirmed,
      ),
      draftId,
      validate: vi.fn(
        async () => ({ state: "validated", sourceId: "radarr-test" }) as const,
      ),
      read: vi.fn(async () => ({ state: "not-validated" }) as const),
      readReferences: vi.fn(async () => ({
        source: "radarr-test",
        kind: "radarr" as const,
        profiles: { state: "available" as const, rows: [] },
        folders: { state: "unavailable" as const },
      })),
      publication: { inspect, change },
    };
    expect(() =>
      createLocalWebLoginRoutes({
        ...base,
        fixtureDraftMembers: [member, member],
      }),
    ).toThrow("Invalid isolated fixture draft routes");
    handle = createLocalWebLoginRoutes({
      ...base,
      fixtureDraftMembers: [member],
    });
    expect(
      (await (await fetch(root, { headers: credential })).json())
        .fixtureDraftMemberIds,
    ).toEqual([draftId]);
    expect(
      (
        await fetch(root + "/" + draftId + "/library-preview", {
          headers: credential,
        })
      ).status,
    ).toBe(200);
    expect(member.read).toHaveBeenCalledExactlyOnceWith("fixture");
    expect(
      (await fetch(root + "/unknown/library-preview", { headers: credential }))
        .status,
    ).toBe(404);
    expect(
      (
        await fetch(root + "/" + draftId + "/library-publication", {
          headers: credential,
        })
      ).status,
    ).toBe(200);
    const ref = root + "/" + draftId + "/destination-references";
    expect((await fetch(ref)).status).toBe(401);
    expect(
      (await fetch(ref, { method: "POST", headers: credential })).status,
    ).toBe(404);
    const references = await fetch(ref, { headers: credential });
    expect(references.status).toBe(200);
    expect(await references.json()).toStrictEqual({
      source: "radarr-test",
      kind: "radarr",
      profiles: { state: "available", rows: [] },
      folders: { state: "unavailable" },
    });
    expect(member.readReferences).toHaveBeenCalledExactlyOnceWith("fixture");
    const destination = root + "/" + draftId + "/destination-preview";
    const { csrf: currentCsrf } = await (
      await fetch(root, { headers: credential })
    ).json();
    const check = (body: unknown, csrf = currentCsrf, requestOrigin = origin) =>
      fetch(destination, {
        method: "POST",
        headers: {
          ...credential,
          origin: requestOrigin,
          "content-type": "application/json",
          "x-arrpilot-csrf": csrf,
        },
        body: JSON.stringify(body),
      });
    expect((await fetch(destination, { headers: credential })).status).toBe(
      404,
    );
    expect((await fetch(destination, { method: "POST" })).status).toBe(401);
    expect((await check(choice, "wrong")).status).toBe(403);
    expect(
      (await check(choice, currentCsrf, "http://example.invalid")).status,
    ).toBe(403);
    expect((await check({ ...choice, unexpected: true })).status).toBe(400);
    expect(member.previewDestination).not.toHaveBeenCalled();
    const response = await check(choice);
    expect(response.status).toBe(200);
    expect(await response.json()).toStrictEqual(confirmed);
    expect(member.previewDestination).toHaveBeenCalledExactlyOnceWith(
      "fixture",
      choice,
    );
    member.previewDestination.mockResolvedValueOnce(null);
    expect((await check(choice)).status).toBe(404);
    member.previewDestination.mockImplementationOnce(async () => {
      active = false;
      return confirmed;
    });
    expect((await check(choice)).status).toBe(401);
    active = true;
    expect((await read()).status).toBe(404);
    const batch = root + "/addition-batch-preview";
    expect((await fetch(batch, { headers: credential })).status).toBe(404);
    const result = {
      mode: "preview-only" as const,
      items: [{ ordinal: 1, state: "unavailable" as const }],
    };
    const previewFixtureAdditionBatch = vi.fn(
      async (): Promise<typeof result | null> => result,
    );
    handle = createLocalWebLoginRoutes({
      ...base,
      previewFixtureAdditionBatch,
    });
    const detailsBatch = await (
      await fetch(root, { headers: credential })
    ).json();
    expect(detailsBatch.fixtureAdditionBatchAvailable).toBe(true);
    const payload = {
      items: [{ ...choice, candidate: { service: "tmdb", id: 401 } }],
    };
    const submit = (body: unknown, csrf = detailsBatch.csrf) =>
      fetch(batch, {
        method: "POST",
        headers: {
          ...credential,
          origin,
          "content-type": "application/json",
          "x-arrpilot-csrf": csrf,
        },
        body: JSON.stringify(body),
      });
    expect((await fetch(batch, { headers: credential })).status).toBe(404);
    expect((await fetch(batch, { method: "POST" })).status).toBe(401);
    expect((await submit(payload, "wrong")).status).toBe(403);
    expect((await submit({ items: [] })).status).toBe(400);
    expect(previewFixtureAdditionBatch).not.toHaveBeenCalled();
    const batchReport = await submit(payload);
    expect(batchReport.status).toBe(200);
    expect(await batchReport.json()).toStrictEqual(result);
    expect(previewFixtureAdditionBatch).toHaveBeenCalledExactlyOnceWith(
      "fixture",
      payload,
    );
    previewFixtureAdditionBatch.mockResolvedValueOnce(null);
    expect((await submit(payload)).status).toBe(404);
    previewFixtureAdditionBatch.mockImplementationOnce(async () => {
      active = false;
      return result;
    });
    expect((await submit(payload)).status).toBe(401);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test("the opt-in MCP check is private, bounded to one probe, and discards results after logout", async () => {
  let signedIn = true;
  let enabled = false;
  let fail = false;
  let start!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const report = {
    environment: "local_fixture",
    realHost: "not_tested",
    results: [],
  } as const;
  const run = vi.fn(async () => {
    if (fail) throw new Error("private diagnostic detail");
    start();
    await gate;
    return { ...report, results: [] };
  });
  const noop = vi.fn(async () => null);
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res));
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test socket");
    const makeRoutes = () =>
      createLocalWebLoginRoutes({
        port: address.port,
        login: {
          beginBrowser: noop,
          completeBrowser: noop,
          cancelBrowser: async () => {},
        },
        resolveSession: async (token) =>
          signedIn && token === session ? { userId: "owner" } : null,
        ...(enabled ? { checkMcpConnection: run } : {}),
      });
    routes = makeRoutes();
    const url =
      "http://127.0.0.1:" + address.port + "/api/v1/demo/mcp/connection-check";
    const headers = { cookie: "arrpilot-dev-session=" + session };
    expect((await fetch(url, { headers })).status).toBe(404);
    enabled = true;
    routes = makeRoutes();
    expect((await fetch(url, { headers, method: "POST" })).status).toBe(405);
    expect((await fetch(url)).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
    const pending = fetch(url, { headers });
    await started;
    expect((await fetch(url, { headers })).status).toBe(503);
    expect(run).toHaveBeenCalledTimes(1);
    signedIn = false;
    release();
    expect((await pending).status).toBe(401);
    expect((await fetch(url, { headers })).status).toBe(401);
    signedIn = true;
    const recovered = await fetch(url, { headers });
    expect(recovered.status).toBe(200);
    expect(recovered.headers.get("cache-control")).toContain("no-store");
    expect(await recovered.json()).toEqual(report);
    fail = true;
    const unavailable = await fetch(url, { headers });
    expect(unavailable.status).toBe(503);
    expect(await unavailable.text()).not.toContain("private diagnostic detail");
  } finally {
    release();
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
});

test("private draft read requires a live local admin and the exact CSRF-protected selection", async () => {
  const draftId = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
  let stillActive = true;
  let stillAdmin = true;
  let revokeOnRead = false;
  const target = {
    source: draftId,
    kind: "sonarr",
    candidate: { service: "tvdb", id: 401 },
  } as const;
  const destination = vi.fn(async () => ({
    ...target,
    mode: "read-only" as const,
    state: "blocked" as const,
    registration: { state: "existing" as const, nativeId: 1 },
  }));

  let unblockEpisodes: (() => void) | undefined;
  const episodes = vi.fn(async () => {
    await new Promise<void>((resolve) => {
      unblockEpisodes = resolve;
    });
    return {
      state: "available" as const,
      episodes: [],
      seasonCoverage: [],
      observedAt: 0,
    };
  });
  const approvalCheck = vi.fn(async () => ({
    state: "approval-matched" as const,
  }));
  const review = vi.fn(async () => true);
  const inspect = vi.fn(async () => {
    if (revokeOnRead) stillActive = false;
    return {
      state: "available" as const,
      kind: "sonarr" as const,
      version: "4.0.20.3014",
      library: {
        series: [{ id: 1, title: "Recette", year: 2026, monitored: true }],
      },
    };
  });
  const calendar = vi.fn(async () => ({
    state: "available" as const,
    rows: [],
    observedAt: 1797339815012,
  }));
  let revokeOnMoviePage = false;
  const queuePage = vi.fn(async () => ({
    state: "observed" as const,
    kind: "sonarr" as const,
    page: 1,
    totalRecords: 0,
    nextPage: null,
    beyondPageLimit: false,
    observedAt: "2026-01-01T12:00:00.000Z",
    rows: [],
  }));
  const queuePair = vi.fn(async () => ({
    state: "partial" as const,
    first: await queuePage(),
    second: { state: "unavailable" as const },
    reportedEntries: 0,
    observedSources: 1,
    identity: "per-source-not-deduplicated" as const,
  }));
  const historyPage = vi.fn(async () => ({
    state: "observed" as const,
    kind: "radarr" as const,
    page: 1,
    totalRecords: 0,
    nextPage: null,
    beyondPageLimit: false,
    observedAt: "2026-01-01T00:00:00.000Z",
    fileEvidence: "not-checked" as const,
    receiptCorrelation: "not-established" as const,
    rows: [],
  }));
  let statsEvidence: "valid" | "wrong-source" | undefined;
  const moviePage = vi.fn(async () => {
    if (revokeOnMoviePage) stillActive = false;
    return {
      state: "observed" as const,
      kind: "radarr" as const,
      page: 500,
      totalMatches: 10_000,
      nextPage: null,
      ...(statsEvidence
        ? {
            statistics: projectPrivateLibraryStatistics(
              "radarr",
              statsEvidence === "wrong-source"
                ? "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2"
                : draftId,
              Array.from({ length: 10000 }, () => ({
                year: 2026,
                monitored: true,
                files: "reported" as const,
                reportedFileBytes: 123,
              })),
              "2026-12-28T12:00:00.000Z",
            ),
          }
        : {}),
      rows: [
        {
          title: "Test",
          year: 2026,
          monitored: true,
          files: "reported" as const,
        },
      ],
    };
  });
  const evidence = vi.fn(async () => ({
    state: "partial" as const,
    source: draftId,
    media: {
      kind: "radarr" as const,
      nativeId: 8,
      title: "Média fictif",
      fileState: "reported" as const,
      episodeFileCount: null,
      observedAt: "2026-01-01T00:00:00Z",
    },
    queue: { state: "unavailable" as const },
    history: { state: "unavailable" as const },
    identity: "same-source-media-only" as const,
    transferCorrelation: "not-established" as const,
    diskEvidence: "not-checked" as const,
  }));
  const releaseSearch = vi.fn(async () => ({
    status: "empty" as const,
    source: draftId,
    target: { kind: "film" as const, movieId: 8, tmdbId: 401 },
    sessionId: "9a242fea-2770-4b79-9caf-503971b45ce0",
    observedAt: "2026-01-01T00:00:00Z",
    feedHealth: "unverified" as const,
    filter: "compatible" as const,
    page: 1,
    pageSize: 10,
    nextPage: null,
    total: 0,
    compatible: 0,
    rejected: 0,
    packs: 0,
    observedRows: 0,
    omitted: 0,
    truncated: false,
    nativeRows: 0,
    rows: [],
  }));
  let exportAvailable = true;
  let revokeOnExport = false;
  const exportAgenda = vi.fn(async () => {
    if (revokeOnExport) stillActive = false;
    return exportAvailable ? "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n" : null;
  });
  const agenda = vi.fn(async () => ({
    state: "partial" as const,
    sources: { sonarr: "observed" as const, radarr: "unavailable" as const },
    page: 1,
    totalMatches: 0,
    nextPage: null,
    rows: [],
  }));
  let handle: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handle(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const where = server.address();
    if (where === null || typeof where === "string")
      throw new Error("Missing test socket");
    const origin = "http://127.0.0.1:" + where.port;
    handle = createLocalWebLoginRoutes({
      port: where.port,
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => undefined,
      },
      resolveSession: async (token) =>
        token === session && stillActive ? { userId: "admin" } : null,
      drafts: {
        list: async () => (stillAdmin ? { items: [], truncated: false } : null),
        create: async () => null,
      },
      privateSourceSetup: true,
      previewPrivateDestination: destination,
      inspectPrivateDraft: Object.assign(inspect, {
        inspectRadarrPage: moviePage,
        inspectQueue: queuePage,
        inspectHistory: historyPage,
        inspectWanted: async () => ({ state: "unavailable" }) as const,
        inspectQualityProfiles: async () => ({ state: "unavailable" }) as const,
        inspectMediaEvidence: evidence,
        inspectReleases: releaseSearch,
        inspectQueuePair: queuePair,
        checkApproval: approvalCheck,
        reviewObservations: review,
        inspectSonarrEpisodes: episodes,
        inspectSonarrCalendar: calendar,
        inspectMixedAgenda: agenda,
        exportMixedAgenda: exportAgenda,
      }),
    });
    const drafts = "/api/v1/demo/instance-drafts";
    const path = drafts + "/private-read";
    const cookie = "arrpilot-dev-session=" + session;
    const send = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + path, {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    expect((await fetch(origin + path)).status).toBe(404);
    expect((await send({ draftId }, {})).status).toBe(401);
    expect((await send({ draftId }, { cookie })).status).toBe(403);
    const data = await (
      await fetch(origin + drafts, { headers: { cookie } })
    ).json();
    expect(data.privateReadAvailable).toBe(true);
    const authorized = { cookie, "x-arrpilot-csrf": data.csrf };
    const sendRelease = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-release-search", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    const releaseInput = {
      source: draftId,
      target: { kind: "film", movieId: 8 },
    };
    expect((await sendRelease(releaseInput, {})).status).toBe(401);
    expect((await sendRelease(releaseInput, { cookie })).status).toBe(403);
    expect(
      (
        await sendRelease(
          { ...releaseInput, url: "https://example.invalid" },
          authorized,
        )
      ).status,
    ).toBe(400);
    stillAdmin = false;
    expect((await sendRelease(releaseInput, authorized)).status).toBe(403);
    expect(releaseSearch).not.toHaveBeenCalled();
    stillAdmin = true;
    const searchResponse = await sendRelease(releaseInput, authorized);
    expect(searchResponse.status).toBe(200);
    expect(searchResponse.headers.get("cache-control")).toBe("no-store");
    expect(await searchResponse.json()).toMatchObject({
      status: "empty",
      feedHealth: "unverified",
    });
    expect(releaseSearch).toHaveBeenLastCalledWith(
      "admin",
      { ...releaseInput, filter: "compatible", page: 1, pageSize: 10 },
      expect.objectContaining({
        selectionScope: data.csrf,
        signal: expect.any(AbortSignal),
      }),
    );
    expect(
      (
        await sendRelease(
          { ...releaseInput, target: { kind: "film", movieId: 9 } },
          authorized,
        )
      ).status,
    ).toBe(404);
    const sendMoviePage = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-radarr-page", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    const movieInput = {
      source: draftId,
      page: 500,
      releaseWindow: {
        from: "2026-12-30",
        to: "2027-01-02",
        kind: "digitalOn",
      },
    };
    expect((await sendMoviePage(movieInput, {})).status).toBe(401);
    expect((await sendMoviePage(movieInput, { cookie })).status).toBe(403);
    expect(
      (
        await sendMoviePage(movieInput, {
          ...authorized,
          origin: "https://example.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      (await sendMoviePage({ ...movieInput, page: 501 }, authorized)).status,
    ).toBe(400);
    expect(
      (
        await sendMoviePage(
          { ...movieInput, url: "https://example.invalid" },
          authorized,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await sendMoviePage(
          {
            ...movieInput,
            releaseWindow: { from: "2026-12-30", to: "2026-12-29" },
          },
          authorized,
        )
      ).status,
    ).toBe(400);
    stillAdmin = false;
    expect((await sendMoviePage(movieInput, authorized)).status).toBe(403);
    expect(moviePage).not.toHaveBeenCalled();
    stillAdmin = true;
    const movies = await sendMoviePage(movieInput, authorized);
    expect(movies.status).toBe(200);
    expect(movies.headers.get("cache-control")).toBe("no-store");
    expect(await movies.json()).toMatchObject({
      state: "observed",
      kind: "radarr",
      totalMatches: 10_000,
      page: 500,
    });
    expect(moviePage).toHaveBeenLastCalledWith(
      "admin",
      movieInput,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    const statsInput = { ...movieInput, includeStatistics: true };
    expect((await sendMoviePage(statsInput, authorized)).status).toBe(404);
    statsEvidence = "valid";
    const statsResponse = await sendMoviePage(statsInput, authorized);
    expect(statsResponse.status).toBe(200);
    expect(await statsResponse.json()).toMatchObject({
      statistics: {
        source: draftId,
        titles: 10000,
        storage: { declaredBytes: "1230000" },
      },
    });
    expect((await sendMoviePage(movieInput, authorized)).status).toBe(404);
    statsEvidence = "wrong-source";
    expect((await sendMoviePage(statsInput, authorized)).status).toBe(404);
    statsEvidence = undefined;
    const sendQueue = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-queue", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    const queueInput = { source: draftId, page: 1 };
    expect((await sendQueue(queueInput, { cookie })).status).toBe(403);
    expect(
      (await sendQueue({ ...queueInput, page: 101 }, authorized)).status,
    ).toBe(400);
    expect(queuePage).not.toHaveBeenCalled();
    const queueResponse = await sendQueue(queueInput, authorized);
    expect(queueResponse.status).toBe(200);
    expect(queueResponse.headers.get("cache-control")).toBe("no-store");
    expect(await queueResponse.json()).toMatchObject({
      state: "observed",
      kind: "sonarr",
      totalRecords: 0,
    });
    const comparisonInput = {
      ...queueInput,
      comparison: { baseline: "a".repeat(8000) },
    };
    expect((await sendQueue(comparisonInput, { cookie })).status).toBe(403);
    const comparisonResponse = await sendQueue(comparisonInput, authorized);
    expect(comparisonResponse.status).toBe(200);
    expect(comparisonResponse.headers.get("cache-control")).toBe("no-store");
    expect(queuePage).toHaveBeenLastCalledWith(
      "admin",
      comparisonInput,
      expect.objectContaining({
        selectionScope: expect.any(String),
        signal: expect.any(AbortSignal),
      }),
    );
    expect(
      (
        await sendQueue(
          { ...queueInput, comparison: { baseline: "a".repeat(8193) } },
          authorized,
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await sendQueue(
          { ...queueInput, filters: { nativeStatus: "paused" } },
          authorized,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await sendQueue(
          { ...queueInput, filters: { protocol: "http" } },
          authorized,
        )
      ).status,
    ).toBe(400);
    const sendPair = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-queue-pair", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    const pairInput = {
      firstSource: draftId,
      secondSource: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2",
    };
    expect((await sendPair(pairInput, { cookie })).status).toBe(403);
    expect(
      (await sendPair({ ...pairInput, secondSource: draftId }, authorized))
        .status,
    ).toBe(400);
    expect(queuePair).not.toHaveBeenCalled();
    const pairResponse = await sendPair(pairInput, authorized);
    expect(pairResponse.status).toBe(200);
    expect(await pairResponse.json()).toMatchObject({
      state: "partial",
      reportedEntries: 0,
      observedSources: 1,
    });
    expect(
      (
        await sendPair(
          { ...pairInput, filters: { protocol: "torrent" } },
          authorized,
        )
      ).status,
    ).toBe(404);
    const sendHistory = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-history", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    expect((await sendHistory(queueInput, { cookie })).status).toBe(403);
    expect(
      (await sendHistory({ ...queueInput, downloadId: "x" }, authorized))
        .status,
    ).toBe(400);
    expect(historyPage).not.toHaveBeenCalled();
    const history = await sendHistory(queueInput, authorized);
    expect(history.status).toBe(200);
    expect(await history.json()).toMatchObject({
      state: "observed",
      kind: "radarr",
      fileEvidence: "not-checked",
    });
    expect(
      (
        await sendHistory(
          { ...queueInput, filters: { event: "ignored-recorded" } },
          authorized,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await sendHistory(
          { ...queueInput, filters: { event: "bogus" } },
          authorized,
        )
      ).status,
    ).toBe(400);
    const sendEvidence = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-media-evidence", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    const evidenceInput = { source: draftId, kind: "radarr", nativeId: 8 };
    expect((await sendEvidence(evidenceInput, { cookie })).status).toBe(403);
    expect(
      (await sendEvidence({ ...evidenceInput, nativeId: -1 }, authorized))
        .status,
    ).toBe(400);
    expect(evidence).not.toHaveBeenCalled();
    const evidenceResponse = await sendEvidence(evidenceInput, authorized);
    expect(evidenceResponse.status).toBe(200);
    expect(await evidenceResponse.json()).toMatchObject({
      state: "partial",
      media: { nativeId: 8 },
    });
    expect(
      (await sendEvidence({ ...evidenceInput, nativeId: 9 }, authorized))
        .status,
    ).toBe(404);
    expect(
      (
        await sendEvidence(
          {
            ...evidenceInput,
            source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2",
          },
          authorized,
        )
      ).status,
    ).toBe(404);
    revokeOnMoviePage = true;
    const removed = await sendMoviePage(movieInput, authorized);
    expect(removed.status).toBe(403);
    expect(await removed.text()).not.toContain("totalMatches");
    revokeOnMoviePage = false;
    stillActive = true;
    expect(
      (await send({ draftId, url: "https://another.invalid/" }, authorized))
        .status,
    ).toBe(400);
    stillAdmin = false;
    expect((await send({ draftId }, authorized)).status).toBe(403);
    expect(inspect).not.toHaveBeenCalled();
    stillAdmin = true;
    const response = await send({ draftId }, authorized);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      state: "available",
      kind: "sonarr",
    });
    expect(inspect).toHaveBeenLastCalledWith(
      "admin",
      draftId,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    const exportCheck = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-export-check", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    const selection = {
      sources: [{ draftId, observation: "1797339815012." + "a".repeat(64) }],
    };
    expect((await exportCheck(selection, {})).status).toBe(401);
    expect((await exportCheck(selection, { cookie })).status).toBe(403);
    expect(
      (await exportCheck({ ...selection, extra: true }, authorized)).status,
    ).toBe(400);
    expect(review).not.toHaveBeenCalled();
    expect((await exportCheck(selection, authorized)).status).toBe(204);
    expect(review).toHaveBeenLastCalledWith(
      "admin",
      selection.sources,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    review.mockResolvedValueOnce(false);
    expect((await exportCheck(selection, authorized)).status).toBe(409);
    expect(inspect).toHaveBeenCalledTimes(1);

    const checkInput = { draftId, checkApproval: true };
    expect((await send(checkInput, {})).status).toBe(401);
    expect((await send(checkInput, { cookie })).status).toBe(403);
    expect(
      (await send({ ...checkInput, checkApproval: false }, authorized)).status,
    ).toBe(400);
    expect(approvalCheck).not.toHaveBeenCalled();
    expect(await (await send(checkInput, authorized)).json()).toEqual({
      state: "approval-matched",
    });
    expect(approvalCheck).toHaveBeenCalledExactlyOnceWith(
      "admin",
      draftId,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(inspect).toHaveBeenCalledTimes(1);

    const previewDestination = (
      body: unknown,
      headers: Record<string, string>,
    ) =>
      fetch(origin + drafts + "/private-destination", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    expect((await previewDestination(target, {})).status).toBe(401);
    expect((await previewDestination(target, { cookie })).status).toBe(403);
    expect(
      (
        await previewDestination(
          { ...target, candidate: { service: "tmdb", id: 401 } },
          authorized,
        )
      ).status,
    ).toBe(400);
    stillAdmin = false;
    expect((await previewDestination(target, authorized)).status).toBe(403);
    stillAdmin = true;
    expect(destination).not.toHaveBeenCalled();
    const duplicate = await previewDestination(target, authorized);
    expect(duplicate.status).toBe(200);
    expect(await duplicate.json()).toMatchObject({
      state: "blocked",
      registration: { state: "existing", nativeId: 1 },
    });
    expect(destination).toHaveBeenCalledExactlyOnceWith(
      "admin",
      data.csrf,
      target,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    const calendarInput = {
      draftId,
      window: { from: "2027-01-02", to: "2027-01-03" },
    };
    const calendarRead = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-sonarr-calendar", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    expect((await calendarRead(calendarInput, {})).status).toBe(401);
    expect((await calendarRead(calendarInput, { cookie })).status).toBe(403);
    expect(
      (
        await calendarRead(
          { ...calendarInput, path: "/unexpected" },
          authorized,
        )
      ).status,
    ).toBe(400);
    stillAdmin = false;
    expect((await calendarRead(calendarInput, authorized)).status).toBe(403);
    expect(calendar).not.toHaveBeenCalled();
    stillAdmin = true;
    const observed = await calendarRead(calendarInput, authorized);
    expect(observed.status).toBe(200);
    expect(await observed.json()).toMatchObject({
      state: "available",
      rows: [],
    });
    expect(calendar).toHaveBeenCalledExactlyOnceWith(
      "admin",
      draftId,
      { ...calendarInput.window, includeUnmonitored: false },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );

    const agendaInput = {
      sonarrSource: draftId,
      radarrSource: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d2",
      window: calendarInput.window,
    };
    const agendaRead = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-mixed-agenda", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    expect((await agendaRead(agendaInput, {})).status).toBe(401);
    expect((await agendaRead(agendaInput, { cookie })).status).toBe(403);
    expect(
      (await agendaRead({ ...agendaInput, radarrSource: draftId }, authorized))
        .status,
    ).toBe(400);
    expect(agenda).not.toHaveBeenCalled();
    const mixed = await agendaRead(agendaInput, authorized);
    expect(mixed.status).toBe(200);
    expect(await mixed.json()).toMatchObject({
      state: "partial",
      sources: { sonarr: "observed", radarr: "unavailable" },
    });

    const calendarExport = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-mixed-agenda-export", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    expect((await calendarExport(agendaInput, {})).status).toBe(401);
    expect((await calendarExport(agendaInput, { cookie })).status).toBe(403);
    expect(
      (await calendarExport({ ...agendaInput, page: 2 }, authorized)).status,
    ).toBe(400);
    expect(exportAgenda).not.toHaveBeenCalled();
    const exported = await calendarExport(
      { ...agendaInput, fileState: "none" },
      authorized,
    );
    expect(exported.status).toBe(200);
    expect(exported.headers.get("content-disposition")).toBe(
      'attachment; filename="arrpilot-agenda.ics"',
    );
    expect(exported.headers.get("cache-control")).toBe("no-store");
    expect(await exported.text()).toContain("BEGIN:VCALENDAR");
    expect(exportAgenda).toHaveBeenLastCalledWith(
      "admin",
      expect.any(Object),
      expect.objectContaining({ fileState: "none" }),
    );
    exportAvailable = false;
    const partial = await calendarExport(agendaInput, authorized);
    expect(partial.status).toBe(409);
    expect(await partial.text()).toBe("");
    exportAvailable = true;
    revokeOnExport = true;
    expect((await calendarExport(agendaInput, authorized)).status).toBe(401);
    revokeOnExport = false;
    stillActive = true;

    const episodeInput = {
      draftId,
      seriesId: 1,
      selection: "1797339815012." + "b".repeat(64),
    };
    const episodeRead = (body: unknown, headers: Record<string, string>) =>
      fetch(origin + drafts + "/private-episodes", {
        method: "POST",
        headers: { "content-type": "application/json", origin, ...headers },
        body: JSON.stringify(body),
      });
    expect((await episodeRead(episodeInput, {})).status).toBe(401);
    expect((await episodeRead(episodeInput, { cookie })).status).toBe(403);
    expect(
      (await episodeRead({ ...episodeInput, path: "/unexpected" }, authorized))
        .status,
    ).toBe(400);
    expect((await episodeRead({ draftId }, authorized)).status).toBe(400);
    expect((await send(episodeInput, authorized)).status).toBe(400);
    stillAdmin = false;
    expect((await episodeRead(episodeInput, authorized)).status).toBe(403);
    stillAdmin = true;
    expect(episodes).not.toHaveBeenCalled();
    const inFlight = episodeRead(episodeInput, authorized);
    await vi.waitFor(() => expect(episodes).toHaveBeenCalledOnce());
    expect(episodes).toHaveBeenLastCalledWith(
      "admin",
      draftId,
      1,
      episodeInput.selection,
      expect.objectContaining({
        selectionScope: data.csrf,
        signal: expect.any(AbortSignal),
      }),
    );
    expect((await episodeRead(episodeInput, authorized)).status).toBe(429);
    unblockEpisodes?.();
    expect(await (await inFlight).json()).toEqual({
      state: "available",
      episodes: [],
      seasonCoverage: [],
      observedAt: 0,
    });
    const revoking = episodeRead(episodeInput, authorized);
    await vi.waitFor(() => expect(episodes).toHaveBeenCalledTimes(2));
    stillActive = false;
    unblockEpisodes?.();
    expect((await revoking).status).toBe(401);
    stillActive = true;

    revokeOnRead = true;
    expect((await send({ draftId }, authorized)).status).toBe(401);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test("film simulation Web routes enforce origin, exact inputs and a live session on every step", async () => {
  let active = true;
  let revoke = false;
  const prepare = vi.fn(
    async () =>
      ({ status: "prepared", confirmationRef: "c".repeat(32) }) as const,
  );
  const confirm = vi.fn(
    async (
      _user: string,
      _input: unknown,
      signedIn: () => Promise<boolean>,
    ) => {
      if (revoke) active = false;
      expect(await signedIn()).toBe(!revoke);
      return { status: "unavailable" } as const;
    },
  );
  const read = vi.fn(async () => ({ status: "unavailable" }) as const);
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void routes(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const where = server.address();
    if (where === null || typeof where === "string")
      throw Error("No local socket");
    const origin = "http://127.0.0.1:" + where.port;
    routes = createLocalWebLoginRoutes({
      port: where.port,
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => undefined,
      },
      resolveSession: async (token) =>
        active && token === session ? { userId: "owner" } : null,
      filmSimulation: { prepare, confirm, read },
    });
    const path = origin + "/api/v1/demo/film-release-";
    const selection = {
      source: "radarr-main",
      filmId: 38,
      sessionId: "a".repeat(32),
      reviewRef: "b".repeat(32),
    };
    const requestId = "9a7cb441-1795-486d-9ec6-f7d63aa14a79";
    const command = {
      ...selection,
      confirmed: true,
      requestId,
      confirmationRef: "c".repeat(32),
    };
    const cookie = "arrpilot-dev-session=" + session;
    const send = (route: string, value: unknown, headers: HeadersInit = {}) =>
      fetch(path + route, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie,
          ...headers,
        },
        body: JSON.stringify(value),
      });
    expect((await fetch(path + "prepare")).status).toBe(404);
    expect(
      (
        await send("prepare", selection, {
          origin: "http://other.example.test",
        })
      ).status,
    ).toBe(403);
    expect((await send("prepare", selection, { cookie: "" })).status).toBe(401);
    active = false;
    expect((await send("prepare", selection)).status).toBe(401);
    active = true;
    expect((await send("prepare", { ...selection, extra: true })).status).toBe(
      400,
    );
    expect(
      (await send("confirm", { ...command, confirmed: false })).status,
    ).toBe(400);
    expect((await send("receipt", command)).status).toBe(400);
    expect(prepare).not.toHaveBeenCalled();
    expect(confirm).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(await (await send("prepare", selection)).json()).toMatchObject({
      status: "prepared",
    });
    expect(await (await send("confirm", command)).json()).toEqual({
      status: "unavailable",
    });
    expect(await (await send("receipt", { requestId })).json()).toEqual({
      status: "unavailable",
    });
    expect(read).toHaveBeenCalledExactlyOnceWith(
      "owner",
      { requestId },
      expect.any(Function),
    );
    revoke = true;
    expect((await send("confirm", command)).status).toBe(401);
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test("individual film and episode consultation transport observes disconnects and keeps limits distinct", async () => {
  let active = true;
  let hold = false;
  const waiter = new AbortController();
  const stopped = new AbortController();
  let handler: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handler(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const where = server.address();
    if (where === null || typeof where === "string")
      throw Error("No local socket");
    const origin = "http://127.0.0.1:" + where.port;
    handler = createLocalWebLoginRoutes({
      port: where.port,
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => undefined,
      },
      resolveSession: async (token) =>
        active && token === session ? { userId: "owner" } : null,
      readReleasePage: async (_user, _input, context) => {
        expect(await context.stillSignedIn?.()).toBe(true);
        if (hold) {
          await new Promise<void>((resolve) => {
            context.signal.addEventListener(
              "abort",
              () => {
                stopped.abort();
                resolve();
              },
              { once: true },
            );
            waiter.abort();
          });
          return { status: "cancelled" };
        }
        return { status: "limited", reason: "source-limit" };
      },
      readEpisodeReleasePage: async () => ({ status: "timed-out" }),
      reviewEpisodeRelease: async () => {
        active = false;
        return { status: "limited", reason: "account-limit" };
      },
    });
    const body = { source: "radarr-main", filmId: 38 };
    const episode = {
      source: "sonarr-main",
      seriesId: 23,
      season: 1,
      episode: 2,
    };
    const send = (
      path: string,
      value: unknown,
      signal: AbortSignal = new AbortController().signal,
    ) =>
      fetch(origin + "/api/v1/demo/" + path, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin,
          cookie: "arrpilot-dev-session=" + session,
        },
        body: JSON.stringify(value),
        signal,
      });
    expect(await (await send("release-page", body)).json()).toEqual({
      status: "limited",
      reason: "source-limit",
    });
    expect(await (await send("episode-release-page", episode)).json()).toEqual({
      status: "timed-out",
    });
    expect(
      (
        await send("episode-release-review", {
          ...episode,
          sessionId: "a".repeat(32),
          candidateId: "candidate-1",
          reviewRef: "b".repeat(32),
        })
      ).status,
    ).toBe(401);
    active = true;
    hold = true;
    const stop = new AbortController();
    const waiting = once(waiter.signal, "abort");
    const cancellation = once(stopped.signal, "abort");
    const response = send("release-page", body, stop.signal).catch(() => null);
    await waiting;
    stop.abort();
    await cancellation;
    expect(await response).toBeNull();
  } finally {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  }
});

test.each(["native", "receipt"] as const)(
  "%s fixture history is opt-in and never returns evidence after losing the session",
  async (mode) => {
    let active = true;
    let revoke = false;
    const nativeObserved = {
      status: "observed" as const,
      evidence: ["import-recorded" as const],
      receiptCorrelation: "not-established" as const,
      fileEvidence: "not-checked" as const,
    };
    const receiptObserved = {
      status: "correlated" as const,
      grabRecorded: false,
      importRecorded: true,
      failureRecorded: false,
      fileEvidence: "not-checked" as const,
    };
    const read = vi.fn(async (...args: unknown[]) => {
      expect(args).toHaveLength(3);
      if (revoke) active = false;
      return mode === "native" ? nativeObserved : receiptObserved;
    });
    let routes: ReturnType<typeof createLocalWebLoginRoutes>;
    const server = createServer(
      (request, response) => void routes(request, response),
    );
    const listening = once(server, "listening");
    server.listen(0, "127.0.0.1");
    try {
      await listening;
      const where = server.address();
      if (where === null || typeof where === "string")
        throw Error("No local socket");
      const origin = "http://127.0.0.1:" + where.port;
      const route =
        origin + "/api/v1/demo/library/isolated-" + mode + "-history";
      const opts = {
        port: where.port,
        login: {
          beginBrowser: async () => null,
          completeBrowser: async () => null,
          cancelBrowser: async () => undefined,
        },
        resolveSession: async (token: string) =>
          active && token === session ? { userId: "owner" } : null,
      };
      const exact = {
        source: "radarr-main",
        ...(mode === "native"
          ? { target: { kind: "film", movieId: 21 } }
          : { receiptRef: "a".repeat(32) }),
      };
      const post = (body: unknown, headers: HeadersInit = {}) =>
        fetch(route, {
          method: "POST",
          headers: {
            origin,
            cookie: "arrpilot-dev-session=" + session,
            "content-type": "application/json",
            ...headers,
          },
          body: JSON.stringify(body),
        });
      routes = createLocalWebLoginRoutes(opts);
      expect((await post(exact)).status).toBe(404);
      routes = createLocalWebLoginRoutes({
        ...opts,
        ...(mode === "native"
          ? {
              readIsolatedNativeHistory: async (...args) => {
                await read(...args);
                return nativeObserved;
              },
            }
          : {
              readIsolatedReceiptHistory: async (...args) => {
                await read(...args);
                return receiptObserved;
              },
            }),
      });
      expect((await fetch(route)).status).toBe(404);
      expect(
        (await post(exact, { origin: "http://example.test" })).status,
      ).toBe(403);
      expect((await post(exact, { cookie: "" })).status).toBe(401);
      expect(
        (await post({ ...exact, receiptId: "not-a-history-target" })).status,
      ).toBe(400);
      expect(read).not.toHaveBeenCalled();
      const response = await post(exact);
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.json()).toEqual(
        mode === "native" ? nativeObserved : receiptObserved,
      );
      expect(read).toHaveBeenLastCalledWith(
        "owner",
        exact,
        expect.objectContaining({ signal: expect.anything() }),
      );
      revoke = true;
      const revoked = await post(exact);
      expect(revoked.status).toBe(401);
      expect(await revoked.text()).not.toMatch(
        /import-recorded|importRecorded/,
      );
    } finally {
      await new Promise<void>((done, reject) =>
        server.close((error) => (error ? reject(error) : done())),
      );
    }
  },
);

test("local MCP consent rejects CSRF reuse across session or fixture", async () => {
  const sources = ["arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1"];
  const readScope = async () => new Set(sources);
  const local = createLocalPrivateWebConsentRequests({ readScope });
  const fixtures = createLocalFixtureConsentRequests({ readScope });
  const providerRequest = "provider-verified";
  const request = {
    providerRequest,
    accountId: "owner",
    client: "Local SDK",
    sources,
  };
  const id = local.open(request);
  const fixtureId = fixtures.open(request);
  const otherSession = "ws1_" + Buffer.alloc(32, 1).toString("base64url");
  let active = true;
  let routes: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer((req, res) => void routes(req, res));
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test listener");
    const origin = "http://localhost:" + address.port;
    const path = "/api/v1/local-mcp/consent/" + id;
    const demo = "/api/v1/demo/mcp/oauth-consent/";
    const read = (suffix: string) =>
      fetch(origin + suffix, {
        headers: { Cookie: "arrpilot-dev-session=" + session },
      });
    routes = createLocalWebLoginRoutes({
      port: address.port,
      login: {
        beginBrowser: async () => null,
        completeBrowser: async () => null,
        cancelBrowser: async () => undefined,
      },
      resolveSession: async (token) =>
        (active && token === session) || token === otherSession
          ? { userId: "owner" }
          : null,
      oauthConsent: fixtures,
      privateMcpConsent: local,
    });
    expect(
      (await fetch("http://127.0.0.1:" + address.port + path)).status,
    ).toBe(403);
    expect((await read(demo + id)).status).toBe(404);
    expect((await read(path + "?bad=1")).status).toBe(404);
    const accepted = await read(path);
    expect(accepted.status).toBe(200);
    const { csrf } = (await accepted.json()) as { csrf: string };
    const fixturesResponse = await read(demo + fixtureId);
    const fixturesData = (await fixturesResponse.json()) as { csrf: string };
    const post = (body: object, key = csrf, cookie = session) =>
      fetch(origin + path, {
        method: "POST",
        headers: {
          Origin: origin,
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": key,
          Cookie: "arrpilot-dev-session=" + cookie,
        },
        body: JSON.stringify(body),
      });
    const approval = { kind: "approve", sources };
    expect((await post(approval, fixturesData.csrf)).status).toBe(403);
    expect((await post(approval, csrf, otherSession)).status).toBe(403);
    expect((await post({ ...approval, renew: true })).status).toBe(404);
    expect((await post({ kind: "approve" })).status).toBe(400);
    expect((await post(approval)).status).toBe(204);
    const decision = await local.take(providerRequest);
    if (decision?.kind !== "approve") throw new Error("Missing approval");
    expect(await decision.stillSignedIn()).toBe(true);
    active = false;
    expect(await decision.stillSignedIn()).toBe(false);
    expect(await local.take(providerRequest)).toBeNull();
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }
});

test("metrics are disabled by default and use distinct local bearer admission when enabled", async () => {
  let handle: ReturnType<typeof createLocalWebLoginRoutes>;
  const server = createServer(
    (request, response) => void handle(request, response),
  );
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  try {
    await listening;
    const address = server.address();
    if (!address || typeof address === "string")
      throw Error("missing fixture socket");
    const origin = "http://127.0.0.1:" + address.port;
    const base = {
      port: address.port,
      login: {
        beginBrowser: vi.fn(async () => null),
        completeBrowser: vi.fn(async () => null),
        cancelBrowser: vi.fn(async () => {}),
      },
      resolveSession: vi.fn(async () => null),
      readSeries: vi.fn(() => ({ series: [] })),
      page: { html: "<h1>fixture</h1>", assets: new Map() },
    } satisfies Parameters<typeof createLocalWebLoginRoutes>[0];
    handle = createLocalWebLoginRoutes(base);
    expect((await fetch(origin + "/metrics")).status).toBe(404);
    expect(await (await fetch(origin + "/health/live")).json()).toEqual({
      status: "ok",
    });
    expect((await fetch(origin + "/health/ready")).status).toBe(503);
    const read = vi
      .fn<() => Promise<string | null>>()
      .mockResolvedValue("arrpilot_fixture 1\n");
    const ready = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    handle = createLocalWebLoginRoutes({
      ...base,
      privateReadiness: ready,
      privateMetrics: {
        authorize: (raw) => raw.includes("Bearer fixture"),
        read,
      },
    });
    expect(
      (
        await fetch(origin + "/health/live", {
          headers: { "x-forwarded-for": "192.0.2.1" },
        })
      ).status,
    ).toBe(403);
    expect(await (await fetch(origin + "/health/ready")).json()).toEqual({
      status: "ok",
    });
    ready.mockRejectedValueOnce(Error("private fixture details"));
    const notReady = await fetch(origin + "/health/ready");
    expect(notReady.status).toBe(503);
    expect(await notReady.json()).toEqual({ status: "not_ready" });
    expect((await fetch(origin + "/metrics")).status).toBe(401);
    expect(
      (
        await fetch(origin + "/metrics", {
          headers: {
            "x-forwarded-for": "192.0.2.1",
            authorization: "Bearer fixture",
          },
        })
      ).status,
    ).toBe(403);
    expect(read).not.toHaveBeenCalled();
    const res = await fetch(origin + "/metrics", {
      headers: { authorization: "Bearer fixture" },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.text()).toBe("arrpilot_fixture 1\n");
    read.mockResolvedValueOnce(null);
    expect(
      (
        await fetch(origin + "/metrics", {
          headers: { authorization: "Bearer fixture" },
        })
      ).status,
    ).toBe(503);
  } finally {
    server.close();
    await once(server, "close");
  }
});
