import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { buildApp } from "../dist/app.js";

const host = "127.0.0.1";

export async function startProxiedMcpFixture() {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-mcp-tls-"));
  const oldCa = getCACertificates("default");
  const sockets = new Set();
  let app;
  let edge;
  let closingApp;
  const closeApp = () => (closingApp ??= app?.close());
  let backendPort;
  try {
    const keyFile = join(temp, "fixture.key");
    const caFile = join(temp, "fixture.pem");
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
        "/CN=arrpilot-mcp-rehearsal.test",
        "-addext",
        "subjectAltName=IP:127.0.0.1",
        "-keyout",
        keyFile,
        "-out",
        caFile,
      ],
      { stdio: "ignore", timeout: 5000 },
    );
    const ca = await readFile(caFile, "utf8");
    setDefaultCACertificates([...oldCa, ca]);
    edge = createServer(
      { key: await readFile(keyFile), cert: ca },
      (incoming, res) => {
        if (!backendPort) return void res.writeHead(503).end();
        const headers = [
          "Host",
          incoming.headers.host ?? "",
          "X-Forwarded-Proto",
          "https",
          "X-Forwarded-For",
          "192.0.2.31",
        ];
        for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
          const name = incoming.rawHeaders[i].toLowerCase();
          if (
            [
              "authorization",
              "origin",
              "sec-fetch-site",
              "accept",
              "content-type",
              "content-length",
              "mcp-protocol-version",
              "cookie",
            ].includes(name)
          )
            headers.push(name, incoming.rawHeaders[i + 1]);
        }
        const upstream = httpRequest(
          {
            hostname: host,
            port: backendPort,
            path: incoming.url,
            method: incoming.method,
            headers,
          },
          (reply) => {
            res.writeHead(reply.statusCode, reply.headers);
            reply.pipe(res);
          },
        );
        upstream.once("error", () => res.writeHead(502).end());
        incoming.pipe(upstream);
      },
    );
    edge.on("connection", (socket) => {
      sockets.add(socket);
      socket.once("close", () => sockets.delete(socket));
    });
    const listening = once(edge, "listening");
    edge.listen(0, host);
    await listening;
    const origin = "https://" + host + ":" + edge.address().port;
    return {
      origin,
      backend: () => "http://" + host + ":" + backendPort,
      async start(capabilities) {
        app = buildApp({
          trustedProxyTransport: { origin, proxyAddresses: [host] },
          proxyMcpRehearsal: capabilities,
        });
        await app.listen({ host, port: 0 });
        backendPort = app.server.address().port;
        return { close: closeApp };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }

  async function close() {
    try {
      if (edge?.listening)
        await new Promise((resolve) => {
          edge.close(resolve);
          for (const socket of sockets) socket.destroy();
        });
      await closeApp();
    } finally {
      setDefaultCACertificates(oldCa);
      await rm(temp, { recursive: true, force: true });
    }
  }
}
