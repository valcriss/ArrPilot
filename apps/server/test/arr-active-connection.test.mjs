/** Real loopback TLS, verified SQLite and the local HTTP entry point. */
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { acquireStartupDatabase } from "@arrpilot/database";
import { localPreviewFixture } from "./local-preview-fixture.mjs";
import { startArrHttpsDraftFixture } from "./arr-https-draft-fixture.mjs";
import { loadExternalSecretEnvelope } from "../dist/infrastructure/external-encryption-key.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import {
  createActiveArrConnections,
  activeArrBindingStore,
} from "../dist/application/active-arr-connection.js";
import { createLocalMcpAdminConsentCatalogue } from "../dist/application/local-mcp-private-arr.js";
import { createLocalWebLoginRoutes } from "../dist/http/local-web-login-routes.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";

test("local Web activation and current grant bind real TLS reads and separate MCP scope", async (t) => {
  const cleanup = [];
  t.after(async () => {
    for (const work of cleanup.reverse()) await work();
  });
  const f = await localPreviewFixture({ after: (fn) => cleanup.push(fn) });
  const vault = await loadExternalSecretEnvelope(f.env, "installation-v1", {
    privateFile: true,
  });
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  cleanup.push(() => lease.release());
  const fixtures = new Map();
  for (const kind of ["sonarr", "radarr"]) {
    const fixture = await startArrHttpsDraftFixture(kind);
    cleanup.push(fixture.close);
    const draft = await lease.createArrDraft(
      f.adminId,
      { kind, name: kind, baseUrl: fixture.baseUrl, apiKey: fixture.apiKey },
      vault,
    );
    assert.ok(draft);
    fixtures.set(draft.id, {
      fixture,
      draft,
      transport: fixture.bind(draft.id).fixtureTransport,
    });
  }
  const ids = [...fixtures.keys()];
  const approval = {
    find(id) {
      const f = fixtures.get(id);
      return f
        ? {
            draftId: id,
            baseUrl: f.fixture.baseUrl,
            address: "127.0.0.1",
            keySha256: f.fixture.bind(id).digest.toString("hex"),
          }
        : null;
    },
    admit(id, url, addresses) {
      return fixtures.get(id)?.transport.admit(id, url, addresses) ?? null;
    },
  };
  const connect = createLocalVerifiedArrChannel(
    [...fixtures.values()].map(({ fixture }) => fixture.ca).join("\n"),
  );
  const options = { approval, store: lease, openEnvelope: vault.open, connect };
  const activation = createActiveArrConnections(options);
  let routes;
  const server = createServer((req, res) => void routes(req, res));
  const listening = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await listening;
  cleanup.push(
    () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  );
  const { port } = server.address(),
    origin = "http://127.0.0.1:" + port;
  routes = createLocalWebLoginRoutes({
    port,
    privateSourceSetup: true,
    activeConnections: activation,
    login: {
      beginBrowser: async () => null,
      completeBrowser: async () => null,
      cancelBrowser: async () => undefined,
    },
    resolveSession: (token) => resolveWebSession(token, lease.readWebSession),
    drafts: { list: lease.listArrDrafts, create: async () => null },
  });
  const cookie = "arrpilot-dev-session=" + f.previous;
  const list = await (
    await globalThis.fetch(origin + "/api/v1/demo/instance-drafts", {
      headers: { cookie },
    })
  ).json();
  assert.equal(list.activeConnectionsAvailable, true);
  const path = origin + "/api/v1/local/active-arr-connections";
  const send = (input, headers = { cookie, "x-arrpilot-csrf": list.csrf }) =>
    globalThis.fetch(path, {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify(input),
    });
  assert.equal((await send({ action: "list" }, {})).status, 401);
  assert.equal((await send({ action: "list" }, { cookie })).status, 403);
  assert.equal(
    (await send({ action: "list", url: "https://invalid.invalid" })).status,
    400,
  );
  const run = async (input) => {
    const response = await send(input);
    assert.equal(response.status, 200);
    const raw = await response.text();
    for (const { fixture } of fixtures.values())
      assert.ok(!raw.includes(fixture.apiKey));
    return JSON.parse(raw);
  };
  const initialLayout = await run({ action: "dashboard-layout-read" });
  assert.equal(initialLayout.state, "dashboard-layout");
  assert.equal(initialLayout.result.layout.version, 0);
  const widgets = initialLayout.result.layout.widgets.map((v) => ({ ...v }));
  [widgets[0], widgets[1]] = [widgets[1], widgets[0]];
  widgets[0].visible = false;
  const changedLayout = await run({
    action: "dashboard-layout-save",
    expectedVersion: 0,
    widgets,
  });
  assert.equal(changedLayout.result.state, "saved");
  assert.equal(changedLayout.result.layout.version, 1);
  assert.deepEqual(
    (await run({ action: "list" })).dashboardLayout,
    changedLayout.result.layout,
  );
  assert.equal(
    (await run({ action: "dashboard-layout-reset", expectedVersion: 0 })).result
      .state,
    "conflict",
  );
  assert.equal(
    (
      await send({
        action: "dashboard-layout-save",
        expectedVersion: 1,
        widgets,
        actor: "foreign",
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await send(
        { action: "dashboard-layout-reset", expectedVersion: 1 },
        { cookie },
      )
    ).status,
    403,
  );
  const resetLayout = await run({
    action: "dashboard-layout-reset",
    expectedVersion: 1,
  });
  assert.equal(resetLayout.result.layout.version, 2);
  assert.deepEqual(
    resetLayout.result.layout.widgets,
    initialLayout.result.layout.widgets,
  );
  const catalogue = createLocalMcpAdminConsentCatalogue(
    { ...options, store: activeArrBindingStore(options) },
    ids,
    async () => null,
    true,
  );
  cleanup.push(() => catalogue.consent.close());
  assert.deepEqual(await catalogue.readScope(f.adminId), new Set());
  for (const [id, { fixture, draft }] of fixtures) {
    assert.equal(
      (await run({ action: "read", draftId: id })).state,
      "draft-changed",
    );
    const tested = await run({ action: "test", draftId: id });
    assert.equal(tested.state, "tested");
    assert.equal(tested.profiles, 1);
    assert.equal(tested.folders, 1);
    const revert = fixture.changeVersion();
    assert.equal(
      (await run({ action: "activate", draftId: id, proof: tested.proof }))
        .state,
      "stale",
    );
    revert();
    const fresh = await run({ action: "test", draftId: id });
    assert.equal(
      (await run({ action: "activate", draftId: id, proof: fresh.proof }))
        .state,
      "activated",
    );
    const before = fixture.countReads().received;
    assert.equal(
      (await run({ action: "activate", draftId: id, proof: fresh.proof }))
        .state,
      "stale",
    );
    assert.equal(fixture.countReads().received, before);
    const observed = await run({ action: "read", draftId: id });
    assert.equal(observed.state, "available");
    assert.equal(observed.kind, draft.kind);
    assert.equal(Object.values(observed.library)[0].length, 1);
  }
  assert.deepEqual(await catalogue.readScope(f.adminId), new Set(ids));
  assert.equal((await run({ action: "list" })).items.length, 2);
  assert.deepEqual((await lease.listArrDrafts(f.adminId)).items, []);
  for (const [id, { fixture }] of fixtures) {
    assert.equal(
      (await run({ action: "disable", draftId: id })).state,
      "disabled",
    );
    const before = fixture.countReads().received;
    assert.equal(
      (await run({ action: "read", draftId: id })).state,
      "draft-changed",
    );
    assert.equal(fixture.countReads().received, before);
  }
  assert.deepEqual(await catalogue.readScope(f.adminId), new Set());
});
