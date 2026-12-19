import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer, request as httpsRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import test from "node:test";

const entrypoint = fileURLToPath(
  new URL("../dist/proxy-rehearsal.js", import.meta.url),
);
const hostname = "arrpilot.example.test";

function get(send, options) {
  return new Promise((resolve, reject) => {
    const req = send(options, (res) => {
      res.resume();
      res.once("end", () => resolve(res.statusCode));
      res.once("error", reject);
    });
    req.once("error", reject);
    req.setTimeout(3000, () =>
      req.destroy(new Error("Fixture request timed out")),
    );
    req.end();
  });
}

test("wrong invocation and a declared database refuse to start", () => {
  for (const [args, env] of [
    [[], { ARRPILOT_PROXY_REHEARSAL_ORIGIN: "https://arrpilot.example.test" }],
    [
      ["--loopback-rehearsal"],
      { ARRPILOT_PROXY_REHEARSAL_ORIGIN: "https://no-real-domain.example.com" },
    ],
    [
      ["--loopback-rehearsal"],
      {
        ARRPILOT_PROXY_REHEARSAL_ORIGIN: "https://arrpilot.example.test",
        ARRPILOT_DATABASE_FILE: "/fixture/not-opened.sqlite",
      },
    ],
  ]) {
    const processResult = spawnSync(process.execPath, [entrypoint, ...args], {
      env,
      timeout: 5000,
    });
    assert.equal(processResult.status, 2);
    assert.equal(processResult.stdout.length, 0);
    assert.doesNotMatch(
      processResult.stderr.toString(),
      /not-opened|example\.com/,
    );
  }
});

test(
  "a real loopback TLS proxy reaches liveness but cannot make the rehearsal ready",
  { timeout: 15000 },
  async (t) => {
    const directory = await mkdtemp(
      join(tmpdir(), "arrpilot-proxy-rehearsal-"),
    );
    t.after(() => rm(directory, { recursive: true, force: true }));
    const keyFile = join(directory, "fixture.key");
    const certFile = join(directory, "fixture.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-new",
        "-x509",
        "-nodes",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-days",
        "1",
        "-subj",
        "/CN=" + hostname,
        "-addext",
        "subjectAltName=DNS:" + hostname,
        "-keyout",
        keyFile,
        "-out",
        certFile,
      ],
      { stdio: "ignore", timeout: 5000 },
    );
    const [key, cert] = await Promise.all([
      readFile(keyFile),
      readFile(certFile),
    ]);
    let backend;
    const edge = createServer({ key, cert }, (incoming, response) => {
      if (!backend) {
        response.writeHead(503).end();
        return;
      }
      const outgoing = httpRequest(
        {
          hostname: "127.0.0.1",
          port: backend.port,
          path: incoming.url,
          // Do not copy incoming forwarding headers.
          headers: {
            host: hostname + ":" + edge.address().port,
            "x-forwarded-proto": "https",
            "x-forwarded-for": "192.0.2.31",
          },
        },
        (reply) => {
          response.writeHead(reply.statusCode);
          reply.pipe(response);
        },
      );
      outgoing.once("error", () => response.writeHead(502).end());
      outgoing.end();
    });
    await new Promise((resolve, reject) => {
      edge.once("error", reject);
      edge.listen(0, "127.0.0.1", resolve);
    });
    t.after(
      () =>
        new Promise((resolve, reject) =>
          edge.close((err) => (err ? reject(err) : resolve())),
        ),
    );
    const edgePort = edge.address().port;
    const child = spawn(
      process.execPath,
      [entrypoint, "--loopback-rehearsal"],
      {
        env: {
          ARRPILOT_PROXY_REHEARSAL_ORIGIN:
            "https://" + hostname + ":" + edgePort,
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    const closed = once(child, "exit");
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      await closed;
    });
    const announcement = await new Promise((resolve, reject) => {
      let line = "";
      child.stdout.setEncoding("utf8");
      child.stdout.on("data", (chunk) => {
        line += chunk;
        if (line.includes("\n")) {
          try {
            resolve(JSON.parse(line.split("\n")[0]));
          } catch (error) {
            reject(error);
          }
        }
      });
      child.once("error", reject);
      child.once("exit", () =>
        reject(new Error("Rehearsal stopped before announcing")),
      );
    });
    assert.equal(announcement.mode, "transport-rehearsal");
    assert.equal(announcement.releaseReady, false);
    backend = new URL(announcement.endpoint);
    assert.equal(backend.hostname, "127.0.0.1");
    assert.equal(
      await get(httpRequest, {
        hostname: "127.0.0.1",
        port: backend.port,
        path: "/health/live",
      }),
      403,
    );
    const viaEdge = {
      hostname: "127.0.0.1",
      port: edgePort,
      servername: hostname,
      ca: cert,
    };
    assert.equal(
      await get(httpsRequest, { ...viaEdge, path: "/health/live" }),
      200,
    );
    assert.equal(
      await get(httpsRequest, { ...viaEdge, path: "/health/ready" }),
      503,
    );
    assert.equal(await get(httpsRequest, { ...viaEdge, path: "/mcp" }), 404);
    child.kill("SIGTERM");
    assert.deepEqual(await closed, [0, null]);
  },
);
