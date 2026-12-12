import { Buffer } from "node:buffer";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:https";
import { connect } from "node:net";
import {
  createVerifiedArrFixtureCatalogue,
  createVerifiedArrStatus,
} from "../dist/application/verified-arr-status.js";
import { verifyArrTlsSocket } from "../dist/network/verify-arr-tls-socket.js";
import { makeFixtureCertificate, sendOnFixture } from "./arr-tls-fixture.mjs";

const address = "127.0.0.1";
const identity = "sonarr-draft.fixture.invalid";
const basePath = "/fixture/sonarr-draft";
const version = "4.0.20.3014";

export async function startArrHttpsDraftFixture() {
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const apiKey = randomBytes(24).toString("base64url");
  let keyReads = 0;
  let received = 0;
  let changedVersion = false;
  let trust = true;
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      received += 1;
      const headers = { Connection: "close" };
      if (req.method !== "GET") return res.writeHead(405, headers).end();
      if (req.headers["x-api-key"] !== apiKey)
        return res.writeHead(401, headers).end();
      let payload;
      switch (req.url) {
        case basePath + "/api/v3/system/status":
          payload = {
            appName: "Sonarr",
            version: changedVersion ? "0.0.0.1" : version,
          };
          break;
        case basePath + "/api/v3/series":
          payload = [
            { id: 21, title: "Série fictive", year: 2024, monitored: true },
          ];
          break;
        default:
          return res.writeHead(404, headers).end();
      }
      res
        .writeHead(200, {
          ...headers,
          "Content-Type": "application/json",
        })
        .end(JSON.stringify(payload));
    },
  );
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  const { port } = server.address();
  const authority = identity + ":" + port;
  const baseUrl = "https://" + authority + basePath;
  const bind = (draftId) => {
    const readOptions = {
      // Only a test runner may use this fixed loopback binding. It must not
      // widen the admission rules for an installation or serve a typed URL.
      admit: (id, url, observedAddresses) =>
        id === draftId &&
        url === baseUrl &&
        observedAddresses.length === 1 &&
        observedAddresses[0] === address
          ? {
              hostname: identity,
              authority,
              port,
              secure: true,
              basePath,
              addresses: [address],
              allowsPeer: (peer) =>
                peer.address === address &&
                peer.port === port &&
                peer.tls.authorized &&
                peer.tls.identity === identity &&
                ["TLSv1.2", "TLSv1.3"].includes(peer.tls.protocol),
            }
          : null,
      connect: async (target, signal) => {
        if (
          !target.secure ||
          target.address !== address ||
          target.port !== port ||
          target.identity !== identity
        )
          throw new Error("Unapproved test destination");
        const raw = connect({ host: address, port });
        try {
          await once(raw, "connect", { signal });
          const channel = await verifyArrTlsSocket(
            raw,
            {
              address,
              port,
              identity,
              ...(trust ? { ca } : {}),
            },
            signal,
          );
          return {
            peer: channel.observe,
            exchange: (...args) => sendOnFixture(channel.socket, ...args),
            close: () => channel.socket.destroy(),
          };
        } catch (error) {
          raw.destroy();
          throw error;
        }
      },
      readKey: async (id) => {
        if (id !== draftId) return null;
        keyReads += 1;
        return Buffer.from(apiKey, "ascii");
      },
    };
    const readStatus = createVerifiedArrStatus(readOptions);
    const readCatalogue = createVerifiedArrFixtureCatalogue(readOptions);
    const input = {
      kind: "Sonarr",
      instanceId: draftId,
      storedBaseUrl: baseUrl,
      addresses: [address],
    };
    return {
      expectedBaseUrl: baseUrl,
      digest: createHash("sha256").update(apiKey, "ascii").digest(),
      pinnedVersion: version,
      readStatus: (permit) => readStatus(input, permit),
      readCatalogue: (permit) => readCatalogue(input, permit),
    };
  };
  return {
    apiKey,
    baseUrl,
    bind,
    changeVersion() {
      changedVersion = true;
      return () => {
        changedVersion = false;
      };
    },
    setTrust(value) {
      trust = value;
    },
    countReads: () => ({ keyReads, received }),
    close: () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  };
}
