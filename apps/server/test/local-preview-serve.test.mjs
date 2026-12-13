import assert from "node:assert/strict";
import { test } from "node:test";
import { chmod } from "node:fs/promises";
import { acquireStartupDatabase } from "@arrpilot/database";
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
    for (const disabled of ["/api/v1/demo/library", "/mcp"]) {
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
