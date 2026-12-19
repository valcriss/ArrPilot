import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { createServer } from "node:https";
import { getCACertificates, setDefaultCACertificates } from "node:tls";
import { buildApp } from "../dist/app.js";

import {
  makeLoopbackMcpFixtureCertificate,
  readPackagedFixtureCertificate,
} from "./fixture-tls-material.mjs";

const host = "127.0.0.1";

export async function startProxiedMcpFixture() {
  const oldCa = getCACertificates("default");
  const sockets = new Set();
  let app;
  let edge;
  let closingApp;
  const closeApp = () => (closingApp ??= app?.close());
  let backendPort;
  try {
    const { ca, cert, key } =
      readPackagedFixtureCertificate("mcp") ??
      (await makeLoopbackMcpFixtureCertificate());
    setDefaultCACertificates([...oldCa, ca]);
    edge = createServer({ key, cert }, (incoming, res) => {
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
    });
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
    }
  }
}
