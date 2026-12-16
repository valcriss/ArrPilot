import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { createServer } from "node:https";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createVerifiedArrReferences,
  createVerifiedArrStatus,
} from "../dist/application/verified-arr-status.js";
import { verifyArrTlsSocket } from "../dist/network/verify-arr-tls-socket.js";

const address = "127.0.0.1";

export async function makeFixtureCertificate(
  identity,
  caName = "ArrPilot fixture CA",
) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-tls-fixture-"));
  try {
    await writeFile(
      join(dir, "server.ext"),
      [
        "subjectAltName=DNS:" + identity,
        "basicConstraints=critical,CA:FALSE",
        "extendedKeyUsage=serverAuth",
      ].join("\n"),
    );
    const run = (...args) =>
      execFileSync("openssl", args, {
        cwd: dir,
        stdio: "ignore",
        timeout: 15_000,
      });
    run(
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
      "/CN=" + caName,
      "-addext",
      "basicConstraints=critical,CA:TRUE",
      "-addext",
      "keyUsage=critical,keyCertSign,cRLSign",
      "-keyout",
      "ca.key",
      "-out",
      "ca.pem",
    );
    run(
      "req",
      "-new",
      "-nodes",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-subj",
      "/CN=" + identity,
      "-keyout",
      "server.key",
      "-out",
      "server.csr",
    );
    run(
      "x509",
      "-req",
      "-days",
      "1",
      "-in",
      "server.csr",
      "-CA",
      "ca.pem",
      "-CAkey",
      "ca.key",
      "-CAcreateserial",
      "-extfile",
      "server.ext",
      "-out",
      "server.pem",
    );
    return {
      key: await readFile(join(dir, "server.key")),
      cert: await readFile(join(dir, "server.pem")),
      ca: await readFile(join(dir, "ca.pem"), "utf8"),
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function sendOnFixture(socket, input, maxBytes, signal) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: address,
        port: socket.remotePort,
        path: input.path,
        method: input.method,
        headers: {
          ...input.headers,
          Host: input.authority,
          Connection: "close",
        },
        createConnection: () => socket,
        signal,
      },
      (response) => {
        const chunks = [];
        let bytes = 0;
        response.on("error", reject);
        response.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes <= maxBytes) chunks.push(chunk);
          else response.destroy(new Error("Fixture body too large"));
        });
        response.on("end", () =>
          resolve({
            status: response.statusCode,
            contentType: response.headers["content-type"],
            body: Buffer.concat(chunks),
          }),
        );
      },
    );
    req.on("error", reject);
    req.end();
  });
}

/** Test-only HTTPS service. The browser may choose one of two product labels,
 * never an authority, port, path, key or certificate. */
export async function startLocalArrStatusFixture() {
  const identity = "arr-demo.fixture.invalid";
  const { key, cert, ca } = await makeFixtureCertificate(identity);
  const apiKey = randomBytes(24).toString("base64url");
  const services = new Map([
    ["sonarr", { appName: "Sonarr", version: "4.0.0.1" }],
    ["radarr", { appName: "Radarr", version: "7.0.0.1" }],
  ]);
  let omitDemoSonarrHdProfile = false;
  let omitDemoRadarrFamilyFolder = false;
  let pauseDemoSonarrProfiles = false;
  const references = {
    sonarr: {
      profiles: [
        { id: 11, name: "Séries HD" },
        { id: 12, name: "Séries UHD" },
      ],
      folders: [{ id: 31, path: "/demo/series" }],
    },
    radarr: {
      profiles: [{ id: 21, name: "Films HD" }],
      folders: [
        { id: 41, path: "/demo/films" },
        { id: 42, path: "/demo/films-famille" },
      ],
    },
  };
  const destinations = new Map([
    ["sonarr-main", "sonarr"],
    ["sonarr-east", "sonarr"],
    ["sonarr-offline", "sonarr"],
    ["radarr-main", "radarr"],
    ["radarr-west", "radarr"],
  ]);
  const destinationRefs = new Map();
  for (const [source, kind] of destinations) {
    services.set(source, services.get(kind));
    destinationRefs.set(source, {
      profiles: [
        { id: 11, name: "HD · " + source },
        { id: 12, name: "UHD · " + source },
      ],
      folders: [
        { id: 31, path: "/demo/" + source + "/media" },
        { id: 32, path: "/demo/" + source + "/archive" },
      ],
    });
  }
  const server = createServer(
    { key, cert, minVersion: "TLSv1.2" },
    (req, res) => {
      const matched =
        /^\/fixture\/([a-z-]+)\/api\/v3\/(system\/status|qualityprofile|rootfolder)$/u.exec(
          req.url ?? "",
        );
      const fixture = matched ? services.get(matched[1]) : undefined;
      if (req.method !== "GET" || fixture === undefined) {
        res.writeHead(404, { Connection: "close" }).end();
      } else if (req.headers["x-api-key"] !== apiKey) {
        res.writeHead(401, { Connection: "close" }).end();
      } else if (
        matched[1] === "sonarr" &&
        matched[2] === "qualityprofile" &&
        pauseDemoSonarrProfiles
      ) {
        res.writeHead(503, { Connection: "close" }).end();
      } else {
        const fixtureReferences =
          destinationRefs.get(matched[1]) ?? references[matched[1]];
        const payload =
          matched[2] === "qualityprofile"
            ? fixtureReferences.profiles.filter(
                ({ id }) =>
                  matched[1] !== "sonarr" ||
                  !omitDemoSonarrHdProfile ||
                  id !== 11,
              )
            : matched[2] === "rootfolder"
              ? fixtureReferences.folders.filter(
                  ({ id }) =>
                    matched[1] !== "radarr" ||
                    !omitDemoRadarrFamilyFolder ||
                    id !== 42,
                )
              : fixture;
        res
          .writeHead(200, {
            "Content-Type": "application/json",
            Connection: "close",
          })
          .end(JSON.stringify(payload));
      }
    },
  );
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  const { port } = server.address();
  const authority = identity + ":" + port;
  return {
    close: () =>
      new Promise((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      ),
    omitSonarrHdProfile() {
      omitDemoSonarrHdProfile = true;
    },
    omitRadarrFamilyFolder() {
      omitDemoRadarrFamilyFolder = true;
    },
    pauseSonarrProfiles(paused) {
      pauseDemoSonarrProfiles = paused;
    },
    async probe(product) {
      return run(product, createVerifiedArrStatus);
    },
    async destinationReferences(source) {
      return destinations.has(source)
        ? run(source, createVerifiedArrReferences)
        : null;
    },
    async references(product) {
      return run(product, createVerifiedArrReferences);
    },
  };
  async function run(product, reader) {
    const fixture = services.get(product);
    if (fixture === undefined) return { state: "unexpected-service" };
    const path = "/fixture/" + product;
    const status = reader({
      // Separate test-only policy. No change to private target admission.
      admit: () => ({
        hostname: identity,
        authority,
        port,
        secure: true,
        basePath: path,
        addresses: [address],
        allowsPeer: (peer) =>
          peer.address === address &&
          peer.port === port &&
          peer.tls.authorized &&
          peer.tls.identity === identity &&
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
              port: target.port,
              identity: target.identity,
              ca,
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
      readKey: async () => Buffer.from(apiKey, "ascii"),
    });
    return status({
      kind: fixture.appName,
      instanceId: "arr-demo-" + product,
      storedBaseUrl: "https://" + authority + path,
      addresses: [address],
    });
  }
}
