import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:https";
import { test } from "node:test";
import { makeFixtureCertificate } from "./arr-tls-fixture.mjs";
import { createLocalVerifiedSeasonMonitoringPolicyChannel } from "../dist/network/local-verified-sonarr-season-monitoring-policy-channel.js";

test("dedicated season policy channel enforces one exact TLS POST and rejects broader commands", async (t) => {
  const identity = "sonarr-series.fixture.invalid",
    address = "127.0.0.1";
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const journal = [];
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      void (async () => {
        const parts = [];
        for await (const part of req) parts.push(part);
        journal.push({
          method: req.method,
          path: req.url,
          authority: req.headers.host,
          body: JSON.parse(Buffer.concat(parts).toString("utf8")),
        });
        res.writeHead(202, { "Content-Type": "application/json" }).end("{}");
      })().catch(() => res.destroy());
    },
  );
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  });
  const port = server.address().port,
    signal = globalThis.AbortSignal.timeout(10000),
    target = { address, identity, port, secure: true };
  const connect = createLocalVerifiedSeasonMonitoringPolicyChannel(ca);
  const command = {
    authority: identity + ":" + port,
    path: "/fixture/api/v3/seasonpass",
    apiKey: "fictional-test-key",
    command: {
      series: [{ id: 81, seasons: [{ seasonNumber: 1, monitored: true }] }],
    },
  };
  await assert.rejects(
    connect({ ...target, identity: "other.invalid" }, signal),
  );
  await assert.rejects(connect({ ...target, secure: false }, signal));
  const c = await connect(target, signal);
  try {
    for (const bad of [
      { ...command, path: "/fixture/api/v3/series/81" },
      { ...command, authority: "elsewhere.invalid" },
      { ...command, command: { ...command.command, seriesIds: [81, 82] } },
      { ...command, command: { ...command.command, monitorNewItems: "all" } },
      { ...command, command: { ...command.command, moveFiles: true } },
      { ...command, command: { ...command.command, qualityProfileId: 9 } },
    ])
      await assert.rejects(c.dispatch(bad, signal));
    assert.deepEqual(journal, []);
    assert.equal((await c.dispatch(command, signal)).status, 202);
    await assert.rejects(c.dispatch(command, signal));
    assert.deepEqual(journal, [
      {
        method: "POST",
        path: command.path,
        authority: command.authority,
        body: command.command,
      },
    ]);
  } finally {
    c.close();
  }
  const next = await connect(target, signal);
  try {
    const second = {
      ...command,
      command: {
        series: [{ id: 81, seasons: [{ seasonNumber: 0, monitored: false }] }],
      },
    };
    assert.equal((await next.dispatch(second, signal)).status, 202);
    assert.deepEqual(journal.at(-1), {
      method: "POST",
      path: second.path,
      authority: second.authority,
      body: second.command,
    });
  } finally {
    next.close();
  }
});
