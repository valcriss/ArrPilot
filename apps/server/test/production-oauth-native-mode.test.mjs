import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { once } from "node:events";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  createServer as createBackend,
  request as httpRequest,
} from "node:http";
import {
  createServer as createEdge,
  request as httpsRequest,
} from "node:https";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import process from "node:process";
import { URL, URLSearchParams } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { createSecretEnvelope } from "@arrpilot/security";
import { assembleProductionWebRuntime } from "../dist/application/assemble-production-web-runtime.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedEpisodeMonitoringChannel } from "../dist/network/local-verified-sonarr-episode-monitoring-channel.js";
import { makeFixtureCertificate } from "./fixture-tls-material.mjs";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const loopback = process.env.ARRPILOT_PRODUCTION_MODE_LOOPBACK_FIXTURE === "1";
const isolated =
  process.env.ARRPILOT_PRODUCTION_MODE_WRITE_QUALIFICATION === "1";
const source = "arr-11111111-1111-4111-8111-111111111111";
const foreign = "arr-22222222-2222-4222-8222-222222222222";
const address = "192.168.249.17";
const identity = "sonarr-mode.fixture.invalid";
const host = "arrpilot.example.com";
const keyValue = "fixture-only-sonarr-key";
const nativeHeaders = {
  "Content-Type": "application/json",
  Connection: "close",
};

test(
  "production OAuth exact Sonarr episode modes under TLS, bounded two-step confirmation, partial recovery and refresh revocation",
  {
    skip:
      (!loopback && !isolated) ||
      process.platform !== "linux" ||
      (process.geteuid?.() ?? 0) === 0,
    timeout: 240000,
  },
  async (t) => {
    assert.notEqual(loopback && isolated, true, "fixture modes are exclusive");
    const seed = await localPreviewFixture(t, { initializeSettings: true });
    const root = await mkdtemp(join(tmpdir(), "arrpilot-production-mode-"));
    const data = join(root, "data"),
      backups = join(root, "backups"),
      file = join(data, "arrpilot.sqlite");
    let runtime, backend, edge, native;
    const previousCas = getCACertificates("default");
    t.after(async () => {
      await runtime?.close();
      for (const s of [edge, backend, native]) {
        if (!s) continue;
        s.closeAllConnections();
        if (s.listening) await new Promise((resolve) => s.close(resolve));
      }
      setDefaultCACertificates(previousCas);
      await rm(root, { recursive: true, force: true });
    });
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const series = {
      id: 7,
      tvdbId: 42000,
      title: "Fictional series",
      year: 2020,
      monitored: true,
      monitorNewItems: "none",
      qualityProfileId: 11,
      seriesType: "standard",
      seasonFolder: true,
      path: "/fixture/private/series",
      seasons: [{ seasonNumber: 1, monitored: true }],
      tags: [],
      statistics: {
        episodeFileCount: 1,
        episodeCount: 2,
        totalEpisodeCount: 2,
      },
    };
    const episodes = [
      {
        id: 91,
        tvdbId: 42091,
        seriesId: 7,
        seasonNumber: 1,
        episodeNumber: 1,
        title: "Fictional episode",
        hasFile: true,
        episodeFileId: 701,
        monitored: true,
      },
      {
        id: 92,
        tvdbId: 42092,
        seriesId: 7,
        seasonNumber: 1,
        episodeNumber: 2,
        title: "Second synthetic episode",
        airDateUtc: "2020-01-02T10:00:00Z",
        hasFile: false,
        episodeFileId: 0,
        monitored: false,
      },
    ];
    const baselineSeries = globalThis.structuredClone(series),
      baselineEpisodes = globalThis.structuredClone(episodes),
      writes = [],
      rejected = [],
      hits = [];
    let loseOnWrite = 0;
    const certs = await makeFixtureCertificate(identity);
    setDefaultCACertificates([...previousCas, certs.ca.toString("utf8")]);
    native = createEdge({ key: certs.key, cert: certs.cert }, (req, res) => {
      void (async () => {
        hits.push({ method: req.method, path: req.url });
        if (
          req.headers["x-api-key"] !== keyValue ||
          req.headers.host !== identity + ":" + native.address().port
        )
          throw Error("bad fixture authority");
        const reply = (value, status = 200) =>
          res.writeHead(status, nativeHeaders).end(JSON.stringify(value));
        if (req.method === "GET" && req.url === "/private/api/v3/system/status")
          return reply({ appName: "Sonarr", version: "4.0.20.3014" });
        if (req.method === "GET" && req.url === "/private/api/v3/series/7")
          return reply(series);
        if (
          req.method === "GET" &&
          req.url === "/private/api/v3/episode?seriesId=7"
        )
          return reply(episodes);
        if (
          req.method !== "PUT" ||
          req.url !== "/private/api/v3/episode/monitor"
        )
          throw Error("unexpected native path");
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size > 4096) throw Error("fixture payload too large");
          chunks.push(chunk);
        }
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        assert.equal(typeof body.monitored, "boolean");
        assert.equal(body.episodeIds?.length, 1);
        const changed = episodes.filter((e) => body.episodeIds.includes(e.id));
        assert.equal(changed.length, 1);
        assert.deepEqual(body, {
          episodeIds: [changed[0].id],
          monitored: body.monitored,
        });
        assert.notEqual(changed[0].monitored, body.monitored);
        changed[0].monitored = body.monitored;
        writes.push({ method: req.method, path: req.url, body });
        if (writes.length === loseOnWrite) {
          res.destroy();
          return;
        }
        return reply(changed, 202);
      })().catch(() => {
        rejected.push({ method: req.method, path: req.url });
        if (!res.headersSent && !res.destroyed)
          res.writeHead(403, { Connection: "close" }).end();
        else res.destroy();
      });
    }).listen(0, loopback ? "127.0.0.1" : address);
    await once(native, "listening");
    const nativePort = native.address().port,
      sourceUrl = "https://" + identity + ":" + nativePort + "/private/";
    const vaultKey = Buffer.from(
      (await readFile(seed.env.ARRPILOT_ENCRYPTION_KEY_FILE, "utf8")).trim(),
      "hex",
    );
    const vault = createSecretEnvelope(
      "installation-v1",
      new Map([["installation-v1", vaultKey]]),
    );
    vaultKey.fill(0);
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA foreign_keys=ON");
      const now = Date.now();
      for (const [id, name] of [
        [source, "Approved Sonarr fixture"],
        [foreign, "Foreign Sonarr fixture"],
      ]) {
        const activationId = id.slice(4);
        db.prepare("INSERT INTO arr_instances VALUES(?,'sonarr',?,1)").run(
          id,
          name,
        );
        db.prepare(
          "INSERT INTO arr_instance_connections VALUES(?,?,?,?,?,?,?)",
        ).run(
          id,
          sourceUrl,
          vault.seal(Buffer.from(keyValue), {
            purpose: "arr-api-key",
            recordId: id,
            ownerId: "arrpilot-instance",
          }),
          address,
          "4.0.20.3014",
          now,
          activationId,
        );
        db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,'read')").run(
          seed.adminId,
          id,
        );
        db.prepare(
          "INSERT INTO arr_episode_monitoring_grants VALUES(?,?,?,?,?)",
        ).run(
          seed.adminId,
          id,
          activationId,
          "33333333-3333-4333-8333-333333333333",
          now,
        );
      }
      assert.equal(
        db
          .prepare("SELECT count(*) AS n FROM arr_episode_monitoring_grants")
          .get().n,
        2,
      );
    } finally {
      db.close();
    }
    const approval = join(root, "approval.json");
    await writeFile(
      approval,
      JSON.stringify({
        version: 1,
        sources: [
          {
            draftId: source,
            baseUrl: sourceUrl,
            address,
            keySha256: createHash("sha256").update(keyValue).digest("hex"),
          },
        ],
      }),
      { mode: 0o600 },
    );
    const edgeCert = await makeFixtureCertificate(host);
    edge = createEdge(
      { key: edgeCert.key, cert: edgeCert.cert },
      (req, res) => {
        if (!backend) {
          res.writeHead(503).end();
          return;
        }
        const outgoing = httpRequest(
          {
            host: "127.0.0.1",
            port: backend.address().port,
            path: req.url,
            method: req.method,
            headers: {
              ...Object.fromEntries(
                Object.entries(req.headers).filter(
                  ([name]) =>
                    name !== "forwarded" &&
                    !name.startsWith("x-forwarded-") &&
                    name !== "x-real-ip" &&
                    name !== "via",
                ),
              ),
              "x-forwarded-proto": "https",
              "x-forwarded-for": "203.0.113.11",
            },
          },
          (reply) => {
            res.writeHead(reply.statusCode, reply.headers);
            reply.pipe(res);
          },
        );
        outgoing.on("error", () => {
          if (!res.headersSent) res.writeHead(503).end();
        });
        req.pipe(outgoing);
      },
    ).listen(0, "127.0.0.1");
    await once(edge, "listening");
    const port = edge.address().port,
      origin = "https://" + host + ":" + port,
      resource = origin + "/mcp";
    const client = "arrpilot-manual-modefixture",
      callback = "https://claude.ai/api/mcp/auth_callback";
    const scope = "library:read monitoring:write monitoring:mode";
    const jar = new Map();
    async function send(
      path,
      { body, form, authorization, headers = {} } = {},
    ) {
      const payload = form
        ? new URLSearchParams(form).toString()
        : body === undefined
          ? undefined
          : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = httpsRequest(
          {
            host: "127.0.0.1",
            port,
            servername: host,
            ca: edgeCert.ca,
            path,
            method: payload === undefined ? "GET" : "POST",
            headers: {
              Host: new URL(origin).host,
              ...(path === "/token" ? {} : { Origin: origin }),
              "Sec-Fetch-Site": "same-origin",
              ...(jar.size
                ? { Cookie: [...jar].map(([n, v]) => n + "=" + v).join("; ") }
                : {}),
              ...(payload === undefined
                ? {}
                : {
                    "Content-Type": form
                      ? "application/x-www-form-urlencoded"
                      : "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                  }),
              ...(authorization
                ? { Authorization: "Bearer " + authorization }
                : {}),
              ...headers,
            },
          },
          (res) => {
            const chunks = [];
            for (const value of res.headers["set-cookie"] ?? []) {
              const pair = value.split(";")[0],
                eq = pair.indexOf("=");
              if (pair.slice(eq + 1))
                jar.set(pair.slice(0, eq), pair.slice(eq + 1));
              else jar.delete(pair.slice(0, eq));
            }
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                location: res.headers.location,
                body: Buffer.concat(chunks).toString(),
                headers: res.headers,
              }),
            );
          },
        );
        req.setTimeout(body?.method === "tools/call" ? 100000 : 10000, () =>
          req.destroy(Error("fixture request timeout " + path)),
        );
        req.on("error", reject);
        req.end(payload);
      });
    }
    const relay = (connect) => async (target, signal) => {
      assert.equal(target.address, address);
      assert.equal(target.port, nativePort);
      assert.equal(target.identity, identity);
      const channel = await connect(
        { ...target, address: "127.0.0.1" },
        signal,
      );
      return {
        ...channel,
        peer: () => {
          const observed = channel.peer();
          assert.equal(observed.address, "127.0.0.1");
          assert.equal(observed.tls.authorized, true);
          return { ...observed, address };
        },
      };
    };
    runtime = await assembleProductionWebRuntime(
      {
        ARRPILOT_RUNTIME_MODE: "production",
        ARRPILOT_PUBLIC_URL: origin,
        ARRPILOT_BIND_IP: "127.0.0.1",
        ARRPILOT_PORT: "8080",
        ARRPILOT_TRUST_PROXY: "127.0.0.1",
        ARRPILOT_DATA_PATH: data,
        ARRPILOT_BACKUP_PATH: backups,
        ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
        ARRPILOT_SESSION_SECRET: "cd".repeat(32),
        ARRPILOT_SOURCE_APPROVAL_FILE: approval,
        ARRPILOT_PRODUCTION_MCP: "1",
        ARRPILOT_PRODUCTION_NATIVE_MONITORING: "1",
        ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE: "1",
        ARRPILOT_PRODUCTION_MCP_MODE_WRITE: "1",
        ARRPILOT_OAUTH_MANUAL_CLIENT_ID: client,
        ARRPILOT_OAUTH_MANUAL_REDIRECT_URI: callback,
      },
      undefined,
      loopback
        ? {
            connectPrivateArrRead: relay(createLocalVerifiedArrChannel()),
            connectPrivateEpisodeMonitoring: relay(
              createLocalVerifiedEpisodeMonitoringChannel(),
            ),
          }
        : {},
    );
    backend = createBackend(
      (req, res) => void runtime.handler(req, res),
    ).listen(0, "127.0.0.1");
    await once(backend, "listening");
    const metadata = await send("/.well-known/oauth-protected-resource/mcp");
    assert.equal(metadata.status, 200, metadata.body);
    const supported = JSON.parse(metadata.body).scopes_supported;
    assert.ok(
      supported.includes("monitoring:write") &&
        supported.includes("monitoring:mode"),
    );
    assert.ok(
      !supported.includes("series:policy") &&
        !supported.includes("monitoring:bulk"),
    );
    const verifier = "a".repeat(64),
      challenge = createHash("sha256").update(verifier).digest("base64url");
    const query = new URLSearchParams({
      client_id: client,
      redirect_uri: callback,
      response_type: "code",
      scope,
      resource,
      code_challenge: challenge,
      code_challenge_method: "S256",
      state: "fixture-mode",
    });
    let next = await send("/auth?" + query);
    assert.ok([302, 303].includes(next.status), next.body);
    const interaction = new URL(next.location, origin);
    assert.equal(interaction.origin, origin);
    assert.match(interaction.pathname, /^\/private-interaction\//u);
    assert.equal((await send(interaction.pathname)).status, 303);
    assert.equal(
      (
        await send("/api/v1/demo/login/password", {
          body: { email: seed.email, password: seed.password },
        })
      ).status,
      204,
    );
    assert.equal(
      (
        await send("/api/v1/demo/login/totp", {
          body: { code: localPreviewFixtureCode() },
        })
      ).status,
      204,
    );
    const page = await send(interaction.pathname);
    assert.equal(page.status, 200, page.body);
    assert.ok(
      page.body.includes("Approved Sonarr fixture") &&
        !page.body.includes("Foreign Sonarr fixture"),
    );
    assert.ok(
      page.body.includes("monitoring:write") &&
        page.body.includes("monitoring:mode"),
    );
    const csrf = /name="csrf" value="([a-f0-9]{64})"/u.exec(page.body)?.[1];
    assert.ok(csrf);
    assert.equal(hits.length, 0);
    next = await send(interaction.pathname, {
      form: { csrf, decision: "approve", source },
    });
    assert.ok([302, 303].includes(next.status), next.body);
    let code;
    for (let i = 0; i < 5; i++) {
      const location = new URL(next.location, origin);
      if (location.origin !== origin) {
        assert.equal(location.origin, new URL(callback).origin);
        assert.equal(location.pathname, new URL(callback).pathname);
        assert.equal(location.searchParams.get("state"), "fixture-mode");
        code = location.searchParams.get("code");
        break;
      }
      next = await send(location.pathname + location.search);
      assert.ok([302, 303].includes(next.status), next.body);
    }
    assert.ok(code);
    const issued = await send("/token", {
      form: {
        grant_type: "authorization_code",
        client_id: client,
        code,
        redirect_uri: callback,
        code_verifier: verifier,
        resource,
      },
    });
    assert.equal(issued.status, 200, issued.body);
    const access = JSON.parse(issued.body);
    assert.deepEqual(
      new Set(access.scope.split(" ")),
      new Set(scope.split(" ")),
    );
    const headers = {
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": "2025-11-25",
    };
    const rpc = async (method, params, token = access.access_token) => {
      const response = await send("/mcp", {
        authorization: token,
        body: { jsonrpc: "2.0", id: 99, method, params },
        headers,
      });
      assert.equal(response.status, 200, response.body);
      const line = response.body
        .split("\n")
        .find((x) => x.startsWith("data: "));
      return JSON.parse(line ? line.slice(6) : response.body);
    };
    await rpc("initialize", {
      protocolVersion: "2025-11-25",
      capabilities: {},
      clientInfo: { name: "mode fixture", version: "1" },
    });
    const tools = JSON.stringify(await rpc("tools/list"));
    for (const name of [
      "review_episode_monitoring_mode",
      "set_episode_monitoring_mode",
      "cancel_episode_monitoring_mode_review",
      "get_episode_monitoring_mode_receipt",
      "reconcile_episode_monitoring_mode_receipt",
      "set_episode_monitoring",
    ])
      assert.ok(tools.includes('"name":"' + name + '"'), name);
    assert.ok(!tools.includes('"name":"set_series_monitoring_policy"'));
    const call = (name, args, token) =>
      rpc("tools/call", { name, arguments: args }, token);
    const value = (result) => {
      assert.equal(result.error, undefined, JSON.stringify(result));
      assert.notEqual(result.result?.isError, true, JSON.stringify(result));
      return result.result.structuredContent;
    };
    const exact = { source, seriesId: 7, tvdbId: 42000 };
    const selection = {
      ...exact,
      strategy: "replacement",
      mode: { kind: "missing-file" },
      includeSpecials: false,
    };
    const wrongSource = await call("review_episode_monitoring_mode", {
      ...selection,
      source: foreign,
    });
    assert.ok(
      wrongSource.result?.isError ||
        wrongSource.result?.structuredContent?.state === "not-submitted",
    );
    assert.equal(writes.length, 0);
    const review = value(
      await call("review_episode_monitoring_mode", selection),
    );
    assert.equal(review.state, "episode-mode-review", JSON.stringify(review));
    assert.equal(review.atomic, false);
    assert.deepEqual(
      review.steps.map((x) => [x.operation, x.count]),
      [
        ["remove-only", 1],
        ["add-only", 1],
      ],
    );
    assert.deepEqual(
      review.changes.map((x) => [x.episodeNumber, x.before, x.after]),
      [
        [1, true, false],
        [2, false, true],
      ],
    );
    const proof = {
      ...exact,
      reviewId: review.reviewId,
      planDigest: review.planDigest,
    };
    await call("set_episode_monitoring_mode", {
      ...proof,
      confirmedByUser: false,
    });
    const wrongIdentity = value(
      await call("set_episode_monitoring_mode", {
        ...proof,
        tvdbId: 42001,
        confirmedByUser: true,
      }),
    );
    assert.equal(wrongIdentity.state, "not-submitted");
    assert.equal(writes.length, 0);
    const confirmed = value(
      await call("set_episode_monitoring_mode", {
        ...proof,
        confirmedByUser: true,
      }),
    );
    assert.equal(confirmed.state, "mode-execution", JSON.stringify(confirmed));
    assert.equal(
      confirmed.finalObservation,
      "matched",
      JSON.stringify(confirmed),
    );
    assert.deepEqual(
      confirmed.steps.map((x) => x.outcome),
      ["change-observed", "change-observed"],
    );
    assert.equal(writes.length, 2);
    assert.deepEqual(
      episodes.map((e) => e.monitored),
      [false, true],
    );
    assert.equal(
      value(
        await call("set_episode_monitoring_mode", {
          ...proof,
          confirmedByUser: true,
        }),
      ).state,
      "not-submitted",
    );
    const receipt = value(
      await call("get_episode_monitoring_mode_receipt", { ...proof, step: 1 }),
    );
    assert.equal(receipt.receipt.state, "change-observed");
    assert.equal(receipt.channel, "mcp");
    const generic = await call("get_episode_monitoring_receipt", {
      source,
      operationId: review.steps[0].operationId,
    });
    assert.ok(
      generic.result?.isError ||
        generic.result?.structuredContent?.state === "not-submitted",
    );
    const cancelled = value(
      await call("review_episode_monitoring_mode", {
        ...selection,
        mode: { kind: "existing-file" },
      }),
    );
    const cancelProof = {
      ...exact,
      reviewId: cancelled.reviewId,
      planDigest: cancelled.planDigest,
    };
    assert.equal(
      value(await call("cancel_episode_monitoring_mode_review", cancelProof))
        .state,
      "review-cancelled",
    );
    assert.equal(
      value(
        await call("set_episode_monitoring_mode", {
          ...cancelProof,
          confirmedByUser: true,
        }),
      ).state,
      "not-submitted",
    );
    const reverse = value(
      await call("review_episode_monitoring_mode", {
        ...selection,
        mode: { kind: "existing-file" },
      }),
    );
    const reverseProof = {
      ...exact,
      reviewId: reverse.reviewId,
      planDigest: reverse.planDigest,
    };
    loseOnWrite = 4;
    const partial = value(
      await call("set_episode_monitoring_mode", {
        ...reverseProof,
        confirmedByUser: true,
      }),
    );
    assert.equal(partial.state, "mode-execution", JSON.stringify(partial));
    assert.equal(partial.finalObservation, "not-complete");
    assert.deepEqual(
      partial.steps.map((x) => x.outcome),
      ["change-observed", "needs-reconciliation"],
    );
    assert.equal(writes.length, 4);
    const unknown = value(
      await call("get_episode_monitoring_mode_receipt", {
        ...reverseProof,
        step: 2,
      }),
    );
    assert.equal(unknown.receipt.state, "outcome-unknown");
    const observed = value(
      await call("reconcile_episode_monitoring_mode_receipt", {
        ...reverseProof,
        step: 2,
      }),
    );
    assert.equal(observed.receipt.state, "change-observed");
    assert.equal(writes.length, 4);
    assert.equal(
      value(
        await call("set_episode_monitoring_mode", {
          ...reverseProof,
          confirmedByUser: true,
        }),
      ).state,
      "not-submitted",
    );
    assert.deepEqual(series, baselineSeries);
    assert.deepEqual(episodes, baselineEpisodes);
    const refresh = await send("/token", {
      form: {
        grant_type: "refresh_token",
        client_id: client,
        refresh_token: access.refresh_token,
        resource,
      },
    });
    assert.equal(refresh.status, 200, refresh.body);
    const rotated = JSON.parse(refresh.body);
    const preserved = value(
      await call(
        "get_episode_monitoring_mode_receipt",
        { ...reverseProof, step: 2 },
        rotated.access_token,
      ),
    );
    assert.equal(preserved.receipt.state, "change-observed");
    const replay = await send("/token", {
      form: {
        grant_type: "refresh_token",
        client_id: client,
        refresh_token: access.refresh_token,
        resource,
      },
    });
    assert.equal(replay.status, 400, replay.body);
    const denied = await send("/mcp", {
      authorization: rotated.access_token,
      body: { jsonrpc: "2.0", id: 1, method: "tools/list" },
      headers,
    });
    assert.equal(denied.status, 401);
    assert.deepEqual(rejected, []);
    assert.deepEqual(
      writes.map((x) => [x.method, x.body]),
      [
        ["PUT", { episodeIds: [91], monitored: false }],
        ["PUT", { episodeIds: [92], monitored: true }],
        ["PUT", { episodeIds: [92], monitored: false }],
        ["PUT", { episodeIds: [91], monitored: true }],
      ],
    );
  },
);
