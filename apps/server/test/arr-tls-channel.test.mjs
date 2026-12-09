import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:https";
import { connect } from "node:net";
import { test } from "node:test";
import { createVerifiedArrStatus } from "../dist/application/verified-arr-status.js";
import { verifyArrTlsSocket } from "../dist/network/verify-arr-tls-socket.js";

import { makeFixtureCertificate, sendOnFixture } from "./arr-tls-fixture.mjs";

const address = "127.0.0.1";
const identity = "sonarr.fixture.invalid";

test("actual TLS validates the fixture CA and identity before releasing any HTTP", async (t) => {
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const observed = [];
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      observed.push([
        req.method,
        req.url,
        req.headers.host,
        req.headers["x-api-key"],
      ]);
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ appName: "Sonarr", version: "4.0.20.3014" }));
    },
  );
  t.after(
    () =>
      new Promise((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      ),
  );
  const listening = once(server, "listening");
  server.listen(0, address);
  await listening;
  const { port } = server.address();
  let keyReads = 0;
  let transportCalls = 0;
  async function check(expectedIdentity, authority, expectedPort = port) {
    // Loopback is intentionally admitted by this test fixture only, never by
    // the configured private destination policy used outside this test.
    const status = createVerifiedArrStatus({
      admit: () => ({
        hostname: expectedIdentity,
        authority: expectedIdentity + ":" + port,
        port,
        secure: true,
        basePath: "/fixture",
        addresses: [address],
        allowsPeer: (peer) =>
          peer.address === address &&
          peer.port === port &&
          peer.tls.authorized &&
          peer.tls.identity === expectedIdentity &&
          ["TLSv1.2", "TLSv1.3"].includes(peer.tls.protocol),
      }),
      connect: async (target, signal) => {
        const raw = connect({ host: address, port });
        try {
          await once(raw, "connect", { signal });
          const channel = await verifyArrTlsSocket(
            raw,
            {
              address: target.address,
              port: expectedPort,
              identity: target.identity,
              ...(authority === undefined ? {} : { ca: authority }),
            },
            signal,
          );
          return {
            peer: channel.observe,
            exchange: (...args) => {
              transportCalls += 1;
              return sendOnFixture(channel.socket, ...args);
            },
            close: () => channel.socket.destroy(),
          };
        } catch (error) {
          raw.destroy();
          throw error;
        }
      },
      readKey: async () => {
        keyReads += 1;
        return Buffer.from("fixture-only-key");
      },
    });
    return status({
      kind: "Sonarr",
      instanceId: "arr-fixture",
      storedBaseUrl: "https://sonarr.fixture.invalid/",
      addresses: [address],
    });
  }

  assert.deepEqual(await check(identity, undefined), { state: "unavailable" });
  assert.deepEqual(await check("other.fixture.invalid", ca), {
    state: "unavailable",
  });
  assert.deepEqual(
    await check(identity, ca, port === 65535 ? port - 1 : port + 1),
    { state: "unavailable" },
  );
  assert.equal(transportCalls, 0);
  assert.equal(keyReads, 0);
  assert.deepEqual(observed, []);

  assert.deepEqual(await check(identity, ca), {
    state: "reachable",
    version: "4.0.20.3014",
  });
  assert.equal(transportCalls, 1);
  assert.equal(keyReads, 1);
  assert.deepEqual(observed, [
    [
      "GET",
      "/fixture/api/v3/system/status",
      identity + ":" + port,
      "fixture-only-key",
    ],
  ]);
});
