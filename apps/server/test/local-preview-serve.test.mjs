import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { get as httpGet } from "node:http";
import { URL, URLSearchParams } from "node:url";
import { test } from "node:test";
import { chmod, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { acquireStartupDatabase } from "@arrpilot/database";
import { loadExternalSecretEnvelope } from "../dist/infrastructure/external-encryption-key.js";
import { runLocalAdmin } from "../dist/cli/local-admin.js";
import { runLocalPreviewServe } from "../dist/cli/local-preview-serve.js";
import { resolveWebSession } from "../dist/application/resolve-web-session.js";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

test("the private packaged preview requires a new two-factor session and closes cleanly", async (t) => {
  const f = await localPreviewFixture(t);
  const priorLease = await acquireStartupDatabase(f.file);
  assert.equal(priorLease.status, "verified");
  try {
    assert.equal(
      (await resolveWebSession(f.previous, priorLease.readWebSession))?.userId,
      f.adminId,
    );
  } finally {
    await priorLease.release();
  }
  const errors = [];
  const stopping = new globalThis.AbortController();
  const address = Promise.withResolvers();
  const task = runLocalPreviewServe(
    f.file,
    f.env,
    {
      stdout: (out) => address.resolve(out.trim()),
      stderr: (out) => errors.push(out),
    },
    stopping.signal,
  );
  try {
    const origin = await Promise.race([
      address.promise,
      task.then(() => {
        throw new Error("The fixture preview did not start");
      }),
    ]);
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
    const request = (path, cookie, body) =>
      globalThis.fetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(cookie === undefined ? {} : { Cookie: cookie }),
          ...(body === undefined
            ? {}
            : { Origin: origin, "Content-Type": "application/json" }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "manual",
        signal: globalThis.AbortSignal.timeout(6000),
      });
    const first = await request("/");
    assert.equal(first.status, 303);
    assert.equal(first.headers.get("location"), "/login");
    await first.body?.cancel();

    const previous = await request("/", "arrpilot-dev-session=" + f.previous);
    assert.equal(previous.status, 303);
    await previous.body?.cancel();
    const challenge = await request("/api/v1/demo/login/password", undefined, {
      email: f.email,
      password: f.password,
    });
    assert.equal(challenge.status, 204);
    const challengeCookie = challenge.headers
      .getSetCookie()
      .find((entry) => entry.startsWith("arrpilot-dev-challenge="))
      ?.split(";")[0];
    assert.ok(challengeCookie);
    const preTotp = await request("/", challengeCookie);
    assert.equal(preTotp.status, 303);
    await preTotp.body?.cancel();
    const authenticated = await request(
      "/api/v1/demo/login/totp",
      challengeCookie,
      {
        code: localPreviewFixtureCode(),
      },
    );
    assert.equal(authenticated.status, 204);
    const session = authenticated.headers
      .getSetCookie()
      .find((entry) => entry.startsWith("arrpilot-dev-session="))
      ?.split(";")[0];
    assert.ok(session);
    const result = await request("/", session);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("cache-control"), "no-store");
    assert.match(
      result.headers.get("content-security-policy"),
      /connect-src 'self'/u,
    );
    const html = await result.text();
    assert.match(html, /data-packaged-preview/u);
    const asset = /src="(\/assets\/[^"]+\.js)"/u.exec(html)?.[1];
    assert.ok(asset);
    const js = await request(asset, session);
    assert.equal(js.status, 200);
    assert.match(js.headers.get("content-type"), /javascript/u);
    await js.body?.cancel();
    for (const disabled of [
      "/api/v1/demo/library",
      "/api/v1/demo/instance-drafts",
      "/configuration/instances",
      "/mcp",
    ]) {
      const failure = await request(disabled, session);
      assert.equal(failure.status, 404);
      await failure.body?.cancel();
    }
  } finally {
    stopping.abort();
    assert.equal(await task, 0);
  }
  assert.deepEqual(errors, []);
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

test("refuses a non-private key file without logging its path or retaining the lease", async (t) => {
  const f = await localPreviewFixture(t);
  await chmod(f.env.ARRPILOT_ENCRYPTION_KEY_FILE, 0o644);
  const out = [];
  const err = [];
  assert.equal(
    await runLocalPreviewServe(f.file, f.env, {
      stdout: (line) => out.push(line),
      stderr: (line) => err.push(line),
    }),
    1,
  );
  assert.deepEqual(out, []);
  assert.match(err.join(""), /^Unable to run the private preview/u);
  assert.equal(err.join("").includes(f.file), false);
  assert.equal(
    err.join("").includes(f.env.ARRPILOT_ENCRYPTION_KEY_FILE),
    false,
  );
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

test("private source setup persists a redacted and disabled draft, with no network route", async (t) => {
  const f = await localPreviewFixture(t);
  const control = new globalThis.AbortController();
  const address = Promise.withResolvers();
  const errors = [];
  const task = runLocalAdmin(
    ["source-setup-serve"],
    f.env,
    {
      isTerminal: true,
      isInputTerminal: true,
      stdout: (out) => address.resolve(out.trim()),
      stderr: (out) => errors.push(out),
    },
    control.signal,
  );
  const draftPath = "/api/v1/demo/instance-drafts";
  const apiKey = "fictitious-source-only-key";
  try {
    const origin = await Promise.race([
      address.promise,
      task.then(() => {
        throw new Error("The fixture setup did not start");
      }),
    ]);
    const draw = (path, { cookie, body, csrf } = {}) =>
      globalThis.fetch(origin + path, {
        method: body === undefined ? "GET" : "POST",
        redirect: "manual",
        signal: globalThis.AbortSignal.timeout(6000),
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body
            ? { Origin: origin, "Content-Type": "application/json" }
            : {}),
          ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    const from = (response, prefix) =>
      response.headers
        .getSetCookie()
        .find((entry) => entry.startsWith(prefix))
        ?.split(";")[0];
    assert.equal((await draw(draftPath)).status, 401);
    assert.equal(
      (await draw(draftPath, { cookie: "arrpilot-dev-session=" + f.previous }))
        .status,
      401,
    );
    const attempt = await draw("/api/v1/demo/login/password", {
      body: { email: f.email, password: f.password },
    });
    const challenge = from(attempt, "arrpilot-dev-challenge=");
    assert.ok(challenge);
    assert.equal((await draw(draftPath, { cookie: challenge })).status, 401);
    const auth = await draw("/api/v1/demo/login/totp", {
      cookie: challenge,
      body: { code: localPreviewFixtureCode() },
    });
    const cookie = from(auth, "arrpilot-dev-session=");
    assert.ok(cookie);
    assert.match(
      await (await draw("/", { cookie })).text(),
      /data-private-source-setup/u,
    );
    assert.match(
      await (await draw("/configuration/instances", { cookie })).text(),
      /ne fait que préparer les sources/u,
    );
    const list = await (await draw(draftPath, { cookie })).json();
    assert.deepEqual(list.items, []);
    assert.equal(list.probeAvailable, false);
    assert.equal(list.canRename, true);
    assert.equal(list.canChangeAddress, true);
    assert.equal(list.canAddKey, true);
    const body = {
      kind: "sonarr",
      name: "Sonarr de recette",
      baseUrl: "https://source.example.invalid/",
      apiKey,
    };
    assert.equal((await draw(draftPath, { cookie, body })).status, 403);
    const created = await draw(draftPath, { cookie, body, csrf: list.csrf });
    assert.equal(created.status, 201);
    const publicResponse = await created.text();
    assert.doesNotMatch(publicResponse, new RegExp(apiKey, "u"));
    const saved = JSON.parse(publicResponse);
    assert.equal(saved.state, "draft");
    const mutate = async (action, values) =>
      (
        await draw(draftPath + "/" + action, {
          cookie,
          body: { draftId: saved.id, ...values },
          csrf: list.csrf,
        })
      ).status;
    const listed = async () => {
      const reload = await (await draw(draftPath, { cookie })).text();
      assert.doesNotMatch(reload, /fictitious-source-only-key/u);
      return JSON.parse(reload).items[0];
    };
    assert.equal((await listed()).hasApiKey, true);
    assert.equal(
      await mutate("rename", { expectedName: body.name, name: "Sonarr local" }),
      204,
    );
    assert.equal(
      await mutate("rename", { expectedName: body.name, name: "Stale edit" }),
      409,
    );
    const changedAddress = "https://next-source.example.invalid/";
    assert.equal(
      await mutate("address", {
        expectedBaseUrl: body.baseUrl,
        baseUrl: changedAddress,
      }),
      204,
    );
    assert.equal((await listed()).hasApiKey, false);
    assert.equal(
      await mutate("key", { expectedBaseUrl: body.baseUrl, apiKey }),
      409,
    );
    assert.equal(
      await mutate("key", { expectedBaseUrl: changedAddress, apiKey }),
      204,
    );
    assert.deepEqual(await listed(), {
      id: saved.id,
      kind: "sonarr",
      name: "Sonarr local",
      state: "draft",
      baseUrl: changedAddress,
      hasApiKey: true,
    });
    assert.equal(
      (
        await draw(draftPath + "/test-connection", {
          cookie,
          body: {},
          csrf: list.csrf,
        })
      ).status,
      404,
    );
    assert.equal((await draw("/mcp", { cookie })).status, 404);
    assert.equal((await draw("/api/v1/demo/library", { cookie })).status, 404);
    f.withDb((db) => {
      db.prepare(
        "UPDATE user_accounts SET role_key = 'observer' WHERE id = ?",
      ).run(f.adminId);
    });
    // A role change invalidates the session assurance, not merely its scope.
    assert.equal((await draw(draftPath, { cookie })).status, 401);
    assert.equal(
      await mutate("rename", {
        expectedName: "Sonarr local",
        name: "No access",
      }),
      401,
    );
    // Restoring the previous role must not revive the stale cookie.
    f.withDb((db) => {
      db.prepare(
        "UPDATE user_accounts SET role_key = 'administrator' WHERE id = ?",
      ).run(f.adminId);
    });
    assert.equal((await draw(draftPath, { cookie })).status, 401);
  } finally {
    control.abort();
    assert.equal(await task, 0);
  }
  assert.deepEqual(errors, []);
  f.withDb((db) => {
    assert.equal(
      db.prepare("SELECT is_enabled FROM arr_instances").get().is_enabled,
      0,
    );
    const encrypted = db
      .prepare("SELECT api_key_envelope AS key FROM arr_instance_drafts")
      .get().key;
    assert.ok(encrypted);
    assert.ok(!Buffer.from(encrypted).includes(apiKey));
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM arr_instance_grants").get().n,
      0,
    );
  });
  const reopened = await acquireStartupDatabase(f.file);
  assert.equal(reopened.status, "verified");
  await reopened.release();
});

test("source setup diagnoses approval file failures before mounting any route", async (t) => {
  const f = await localPreviewFixture(t);
  const marker = "approval-details-must-not-leak";
  const nonexistent = join(dirname(f.file), marker + "-missing");
  const unreadable = join(dirname(f.file), marker + "-permissions.json");
  const invalid = join(dirname(f.file), marker + "-invalid.json");
  await writeFile(unreadable, "{}", { mode: 0o644 });
  await writeFile(invalid, JSON.stringify({ secret: marker }), { mode: 0o600 });
  for (const [file, message] of [
    [marker, /^Private source approval path is invalid/u],
    [nonexistent, /^Private source approval file is missing/u],
    [unreadable, /^Private source approval file is unreadable or not private/u],
    [invalid, /^Private source approval file is invalid/u],
  ]) {
    const out = [];
    const err = [];
    const code = await runLocalAdmin(
      ["source-setup-serve"],
      { ...f.env, ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: file },
      {
        isTerminal: true,
        isInputTerminal: true,
        stdout: (line) => out.push(line),
        stderr: (line) => err.push(line),
      },
    );
    assert.equal(code, 1);
    assert.deepEqual(out, []);
    assert.equal(err.length, 1);
    assert.match(err[0], message);
    assert.equal(err[0].includes(marker), false);
    assert.equal(err[0].includes(f.file), false);
  }
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  await lease.release();
});

test("the opt-in MCP command starts three loopback endpoints and releases the lease on stop", async (t) => {
  const f = await localPreviewFixture(t);
  const out = [];
  const err = [];
  const ready = Promise.withResolvers();
  const io = {
    isTerminal: true,
    isInputTerminal: true,
    stdout: (line) => {
      out.push(line.trim());
      if (out.length === 3) ready.resolve(out);
    },
    stderr: (line) => err.push(line),
  };
  assert.equal(await runLocalAdmin(["mcp-trial-serve"], f.env, io), 2);
  assert.match(err.shift(), /approved drafts/u);
  const vault = await loadExternalSecretEnvelope(f.env, "installation-v1", {
    privateFile: true,
  });
  const lease = await acquireStartupDatabase(f.file);
  assert.equal(lease.status, "verified");
  let draft;
  const baseUrl = "https://sonarr.fixture.invalid/";
  const apiKey = "fictitious-local-mcp-trial-key";
  try {
    draft = await lease.createArrDraft(
      f.adminId,
      { kind: "sonarr", name: "Sonarr d’essai", baseUrl, apiKey },
      vault,
    );
    assert.equal(draft?.kind, "sonarr");
  } finally {
    await lease.release();
  }
  const approvalFile = join(dirname(f.file), "local-mcp-trial-approval.json");
  await writeFile(
    approvalFile,
    JSON.stringify({
      version: 1,
      sources: [
        {
          draftId: draft.id,
          baseUrl,
          address: "192.168.10.11",
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    }),
    { mode: 0o600 },
  );
  const client = "local-trial-test";
  const redirect = "http://127.0.0.1:48900/client-callback";
  const env = {
    ...f.env,
    ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approvalFile,
    ARRPILOT_PRIVATE_MCP_ACCOUNT: f.adminId,
    ARRPILOT_PRIVATE_MCP_CLIENT: client,
    ARRPILOT_PRIVATE_MCP_CALLBACK: redirect,
    ARRPILOT_PRIVATE_MCP_DRAFTS: draft.id,
  };
  const cancel = new globalThis.AbortController();
  const running = runLocalAdmin(["mcp-trial-serve"], env, io, cancel.signal);
  let web;
  let issuer;
  let resource;
  const fetch = (input, options) =>
    globalThis.fetch(input, {
      redirect: "manual",
      signal: globalThis.AbortSignal.timeout(6000),
      ...options,
    });
  try {
    const [url, authority, mcp] = await Promise.race([
      ready.promise,
      running.then((code) => {
        throw new Error(
          "Local trial did not start: " + code + " " + err.join(""),
        );
      }),
    ]);
    web = new URL(url);
    issuer = new URL(authority.replace("OAuth issuer: ", ""));
    resource = new URL(mcp.replace("Read-only MCP: ", ""));
    assert.equal(web.hostname, "localhost");
    assert.equal(issuer.hostname, "127.0.0.1");
    assert.equal(resource.hostname, "127.0.0.1");
    assert.equal(new Set([web.port, issuer.port, resource.port]).size, 3);
    assert.equal((await fetch(new URL("/mcp", web))).status, 404);
    assert.equal((await fetch(resource)).status, 401);
    const auth = new URL("/auth", issuer);
    auth.search = new URLSearchParams({
      response_type: "code",
      client_id: client,
      redirect_uri: redirect,
      scope: "library:read",
      resource: resource.href,
      state: "explicit-trial-fixture",
      code_challenge_method: "S256",
      code_challenge: createHash("sha256")
        .update("x".repeat(43))
        .digest("base64url"),
    });
    const first = await fetch(auth);
    assert.equal(first.status, 303);
    const interaction = new URL(first.headers.get("location"), issuer);
    const cookie = first.headers
      .getSetCookie()
      .map((entry) => entry.split(";")[0])
      .join("; ");
    const page = await fetch(interaction, { headers: { Cookie: cookie } });
    assert.equal(page.status, 200);
    const html = await page.text();
    const href = /href="([^"]+)"/u.exec(html)?.[1];
    const consent = new URL(href);
    assert.equal(consent.origin, web.origin);
    assert.equal(consent.pathname, "/login");
    assert.match(consent.hash, /^#oauth-consent=[0-9a-f]{32}$/u);
    assert.doesNotMatch(html, new RegExp(apiKey, "u"));
    const navigationStatus = await new Promise((resolve, reject) => {
      httpGet(
        consent,
        {
          headers: {
            "Sec-Fetch-Site": "cross-site",
            "Sec-Fetch-Mode": "navigate",
            "Sec-Fetch-Dest": "document",
            "Sec-Fetch-User": "?1",
          },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      ).on("error", reject);
    });
    assert.equal(navigationStatus, 200);
    const noLogin = await fetch(
      new URL("/api/v1/local-mcp/consent/" + consent.hash.split("=")[1], web),
    );
    assert.equal(noLogin.status, 401);
  } finally {
    cancel.abort();
    assert.equal(await running, 0);
  }
  assert.deepEqual(err, []);
  for (const endpoint of [web, issuer, resource])
    await assert.rejects(fetch(endpoint), /fetch failed/u);
  const released = await acquireStartupDatabase(f.file);
  assert.equal(released.status, "verified");
  await released.release();
});
