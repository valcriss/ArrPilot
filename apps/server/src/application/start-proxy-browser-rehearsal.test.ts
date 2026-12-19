import { expect, test, vi } from "vitest";
import { startProxyBrowserRehearsal } from "./start-proxy-browser-rehearsal.js";

type Options = Parameters<typeof startProxyBrowserRehearsal>[0];

function setup() {
  const sources = [
    { id: "sonarr-rehearsal", kind: "sonarr" },
    { id: "radarr-rehearsal", kind: "radarr" },
  ] as const;
  const store = {
    readAdministratorInstallation: vi.fn<
      Options["store"]["readAdministratorInstallation"]
    >(async () => ({
      state: "available",
      report: {
        database: "verified",
        administrator: "configured",
        secondFactor: "confirmed",
      },
    })),
    readArrReadScope: vi.fn<Options["store"]["readArrReadScope"]>(async () =>
      sources.map(({ id }) => id),
    ),
    readWebSession: vi.fn<Options["store"]["readWebSession"]>(async () => null),
  };
  const readLibrary = vi.fn<Options["readLibrary"]>(async () => ({
    sources: [],
  }));
  const options = {
    origin: "https://arrpilot.example.test:3008",
    accountId: "test-admin",
    accountEmail: "fixture@example.test",
    sources,
    store,
    login: {
      beginBrowser: vi.fn(async () => null),
      cancelBrowser: vi.fn(async () => {}),
      completeBrowser: vi.fn(async () => null),
    },
    page: {
      html: '<div id="root" data-packaged-preview></div>',
      assets: new Map(),
    },
    readLibrary,
  } satisfies Options;
  return { options, store, readLibrary, sources };
}

test.each([
  "https://example.com:3008",
  "https://arrpilot.example.test",
  "https://arrpilot.example.test:3008/?path=unused",
  "http://arrpilot.example.test:3008",
  "https://arrpilot.example.test:65536",
])(
  "refuses a non-fixture or non-canonical origin before touching storage: %s",
  async (origin) => {
    const { options, store } = setup();
    await expect(
      startProxyBrowserRehearsal({ ...options, origin }),
    ).rejects.toThrow();
    expect(store.readAdministratorInstallation).not.toHaveBeenCalled();
    expect(store.readArrReadScope).not.toHaveBeenCalled();
  },
);

test("refuses repeated or ambiguous source kinds before touching storage", async () => {
  const { options, store, sources } = setup();
  await expect(
    startProxyBrowserRehearsal({
      ...options,
      sources: [sources[0], { ...sources[1], kind: "sonarr" }],
    }),
  ).rejects.toThrow("Invalid private browser rehearsal configuration.");
  expect(store.readAdministratorInstallation).not.toHaveBeenCalled();
});

test("requires active enrolled administration and never probes sources as a precondition", async () => {
  const { options, store, readLibrary } = setup();
  store.readAdministratorInstallation.mockResolvedValue({ state: "forbidden" });
  await expect(startProxyBrowserRehearsal(options)).rejects.toThrow(
    "requires an enrolled administrator",
  );
  expect(store.readArrReadScope).not.toHaveBeenCalled();
  expect(readLibrary).not.toHaveBeenCalled();
});

test.each([
  { scope: null },
  { scope: ["sonarr-rehearsal"] },
  { scope: ["sonarr-rehearsal", "sonarr-rehearsal"] },
  { scope: ["sonarr-rehearsal", "radarr-rehearsal", "radarr-extra"] },
])(
  "requires exact distinct persisted approvals before binding: $scope",
  async ({ scope }) => {
    const { options, store, readLibrary } = setup();
    store.readArrReadScope.mockResolvedValue(scope);
    await expect(startProxyBrowserRehearsal(options)).rejects.toThrow(
      "requires two exact approved sources",
    );
    expect(readLibrary).not.toHaveBeenCalled();
  },
);

test("binds only on IPv4 loopback, rejects direct HTTP and releases its socket on abort", async () => {
  const { options, readLibrary } = setup();
  const controller = new AbortController();
  const runtime = await startProxyBrowserRehearsal({
    ...options,
    signal: controller.signal,
  });
  try {
    expect(runtime.endpoint).toBe("http://127.0.0.1:" + runtime.port);
    expect(runtime.releaseReady).toBe(false);
    expect((await fetch(runtime.endpoint + "/health/live")).status).toBe(403);
    expect(readLibrary).not.toHaveBeenCalled();
  } finally {
    controller.abort();
    await runtime.close();
  }
  await expect(fetch(runtime.endpoint + "/health/live")).rejects.toThrow();
});
