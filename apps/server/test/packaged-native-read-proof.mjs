import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { writeFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:https";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { acquireStartupDatabase } from "@arrpilot/database";
import { runLocalAdmin } from "../dist/cli/local-admin.js";
import { loadExternalSecretEnvelope } from "../dist/infrastructure/external-encryption-key.js";
import { makeFixtureCertificate } from "./arr-tls-fixture.mjs";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const draftPath = "/api/v1/demo/instance-drafts";
const apis = { sonarr: "series", radarr: "movie" };
const fixtureAddress = "192.168.249.17";

async function openRelay(kind, native, cleanup) {
  const identity = kind + "-native.fixture.invalid";
  const { key, cert, ca } = await makeFixtureCertificate(
    identity,
    "ArrPilot fixture CA " + kind,
  );
  const hits = [];
  const allowed = new Set(["/api/v3/system/status", "/api/v3/" + apis[kind]]);
  const relay = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (incoming, response) => {
      const path = incoming.url;
      if (
        incoming.method !== "GET" ||
        !allowed.has(path) ||
        incoming.headers["x-api-key"] !== native.key
      ) {
        response.writeHead(403, { Connection: "close" }).end();
        return;
      }
      hits.push(path);
      const upstream = request(
        {
          host: "127.0.0.1",
          port: native.port,
          path: "/compat" + path,
          method: "GET",
          headers: {
            "X-Api-Key": native.key,
            Accept: "application/json",
            Connection: "close",
          },
          timeout: 1500,
          agent: false,
        },
        (reply) => {
          response.writeHead(reply.statusCode ?? 502, {
            "Content-Type":
              reply.headers["content-type"] ?? "application/octet-stream",
            Connection: "close",
          });
          reply.on("error", () => response.destroy());
          reply.pipe(response);
        },
      );
      response.once("close", () => upstream.destroy());
      upstream.on("timeout", () => upstream.destroy());
      upstream.on("error", () => {
        if (!response.headersSent)
          response.writeHead(502, { Connection: "close" }).end();
        else response.destroy();
      });
      upstream.end();
    },
  );
  const ready = once(relay, "listening");
  relay.listen(0, fixtureAddress);
  await ready;
  cleanup.push(
    () =>
      new Promise((resolve) => {
        relay.close(resolve);
        relay.closeAllConnections();
      }),
  );
  return {
    hits,
    ca,
    baseUrl: "https://" + identity + ":" + relay.address().port + "/",
  };
}

function sessionCookie(response, key) {
  const value = response.headers
    .getSetCookie()
    .find((item) => item.startsWith(key + "="))
    ?.split(";")[0];
  assert.ok(
    value,
    "The private session must be issued by the packaged Web mode",
  );
  return value;
}

export async function assertPackagedNativeRead(sonarr, radarr) {
  const cleanup = [];
  let child;
  try {
    const natives = { sonarr, radarr };
    const f = await localPreviewFixture({
      after: (work) => cleanup.push(work),
    });
    const caPath = join(dirname(f.file), "pinned-test-ca.pem");
    const approvalFile = join(dirname(f.file), "pinned-approval.json");
    const vault = await loadExternalSecretEnvelope(f.env, "installation-v1", {
      privateFile: true,
    });
    const sources = {};
    const lease = await acquireStartupDatabase(f.file);
    assert.equal(lease.status, "verified");
    try {
      for (const kind of Object.keys(apis)) {
        const native = natives[kind];
        const expected = await native.populate();
        const relay = await openRelay(kind, native, cleanup);
        const saved = await lease.createArrDraft(
          f.adminId,
          {
            kind,
            name: kind + " local de test",
            baseUrl: relay.baseUrl,
            apiKey: native.key,
          },
          vault,
        );
        assert.equal(saved?.state, "draft");
        sources[kind] = { ...relay, saved, expected };
      }
    } finally {
      await lease.release();
    }

    await writeFile(
      caPath,
      Object.values(sources)
        .map(({ ca }) => ca)
        .join("\n"),
      { flag: "wx", mode: 0o600 },
    );
    await writeFile(
      approvalFile,
      JSON.stringify({
        version: 1,
        sources: Object.entries(sources).map(([kind, { saved, baseUrl }]) => ({
          draftId: saved.id,
          baseUrl,
          address: fixtureAddress,
          keySha256: createHash("sha256")
            .update(natives[kind].key)
            .digest("hex"),
        })),
      }),
      { flag: "wx", mode: 0o600 },
    );

    child = spawn(
      process.execPath,
      [fileURLToPath(import.meta.url), "--fixture-child"],
      {
        env: {
          ...f.env,
          NODE_EXTRA_CA_CERTS: caPath,
          ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approvalFile,
          PATH: process.env.PATH,
        },
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const first = await Promise.race([
      once(child.stdout, "data", {
        signal: globalThis.AbortSignal.timeout(8000),
      }),
      once(child, "exit").then(() => {
        throw new Error("Packaged source setup did not start");
      }),
    ]);
    const origin = first[0].toString().trim();
    assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/u);
    const fetch = (path, { cookie, csrf, json } = {}) =>
      globalThis.fetch(origin + path, {
        method: json === undefined ? "GET" : "POST",
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(csrf ? { "X-ArrPilot-Csrf": csrf } : {}),
          ...(json
            ? { Origin: origin, "Content-Type": "application/json" }
            : {}),
        },
        body: json === undefined ? undefined : JSON.stringify(json),
        signal: globalThis.AbortSignal.timeout(6000),
        redirect: "manual",
      });
    const readPath = draftPath + "/private-read";
    assert.equal(
      (await fetch(readPath, { json: { draftId: sources.sonarr.saved.id } }))
        .status,
      401,
    );
    const attempt = await fetch("/api/v1/demo/login/password", {
      json: { email: f.email, password: f.password },
    });
    const challenge = sessionCookie(attempt, "arrpilot-dev-challenge");
    assert.equal((await fetch(draftPath, { cookie: challenge })).status, 401);
    const login = await fetch("/api/v1/demo/login/totp", {
      cookie: challenge,
      json: { code: localPreviewFixtureCode() },
    });
    const cookie = sessionCookie(login, "arrpilot-dev-session");
    assert.match(
      await (await fetch("/", { cookie })).text(),
      /data-private-source-setup/u,
    );
    const list = await (await fetch(draftPath, { cookie })).json();
    assert.deepEqual(
      new Set(list.items.map(({ id }) => id)),
      new Set(Object.values(sources).map(({ saved }) => saved.id)),
    );
    assert.ok(
      list.items.every(
        ({ state, hasApiKey }) => state === "draft" && hasApiKey === true,
      ),
    );
    assert.deepEqual(
      Object.values(sources).map(({ hits }) => hits.length),
      [0, 0],
    );
    const read = async (kind) => {
      const response = await fetch(readPath, {
        cookie,
        csrf: list.csrf,
        json: { draftId: sources[kind].saved.id },
      });
      assert.equal(response.status, 200);
      const body = await response.text();
      assert.ok(Object.values(natives).every(({ key }) => !body.includes(key)));
      return JSON.parse(body);
    };
    for (const kind of Object.keys(apis)) {
      const report = await read(kind);
      assert.equal(report.state, "available");
      assert.equal(report.kind, kind);
      const catalogue = kind === "sonarr" ? "series" : "movies";
      assert.deepEqual(
        report.library[catalogue],
        sources[kind].expected[catalogue],
      );
      assert.deepEqual(sources[kind].hits, [
        "/api/v3/system/status",
        "/api/v3/" + apis[kind],
      ]);
    }
    await sonarr.stop();
    assert.deepEqual(await read("sonarr"), { state: "unavailable" });
    assert.equal((await read("radarr")).state, "available");
    assert.equal((await fetch("/mcp", { cookie })).status, 404);
    process.stdout.write(
      "Packaged private Web verified both pinned native catalogues through independent approved HTTPS sources and preserved Radarr reads after Sonarr stopped.\n",
    );
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      const stopped = once(child, "exit");
      child.kill("SIGTERM");
      const kill = globalThis.setTimeout(() => child.kill("SIGKILL"), 3000);
      try {
        await stopped;
      } finally {
        globalThis.clearTimeout(kill);
      }
    }
    for (const work of cleanup.reverse()) await work();
  }
}

if (
  process.argv[1] === fileURLToPath(import.meta.url) &&
  process.argv[2] === "--fixture-child"
) {
  const control = new globalThis.AbortController();
  const stop = () => control.abort();
  process.once("SIGTERM", stop);
  try {
    process.exitCode = await runLocalAdmin(
      ["source-setup-serve"],
      process.env,
      {
        isTerminal: true,
        isInputTerminal: true,
        stdout: (line) => process.stdout.write(line),
        stderr: (line) => process.stderr.write(line),
      },
      control.signal,
    );
  } finally {
    process.off("SIGTERM", stop);
  }
}
