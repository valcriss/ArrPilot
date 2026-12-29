import { execFileSync } from "node:child_process";
import { createServer } from "node:https";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { expect, test } from "vitest";
import { createFixtureClientMetadataReader } from "./durable-oauth-fixture-client-metadata.js";

test("CIMD fixture fetches only the pinned TLS document and rejects redirects, oversized or untrusted metadata", async () => {
  const root = mkdtempSync(join(tmpdir(), "arrpilot-cimd-"));
  const key = join(root, "key.pem"),
    cert = join(root, "cert.pem");
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=client.example.test",
      "-addext",
      "subjectAltName=DNS:client.example.test",
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  let count = 0;
  let mode = "valid";
  let metadata: Record<string, unknown> = {};
  const server = createServer(
    { key: readFileSync(key), cert: readFileSync(cert) },
    (req, res) => {
      count++;
      expect(req.url).toBe("/metadata.json");
      expect(req.method).toBe("GET");
      expect(req.headers.authorization).toBeUndefined();
      if (mode === "redirect") {
        res
          .writeHead(302, { Location: "https://other.invalid/metadata" })
          .end();
        return;
      }
      res.setHeader(
        "Content-Type",
        mode === "type" ? "text/html" : "application/json",
      );
      if (mode === "encoding") res.setHeader("Content-Encoding", "gzip");
      if (mode === "malformed") {
        res.end("{not-json");
        return;
      }
      if (mode === "invalid-utf8") {
        res.end(Buffer.from([0xff]));
        return;
      }
      if (mode === "stream-large") {
        res.write(" ".repeat(2048));
        res.end(" ".repeat(2049));
        return;
      }
      if (mode === "large") {
        res.end(" ".repeat(4097));
        return;
      }
      if (mode === "foreign") {
        res.end(
          JSON.stringify({
            ...metadata,
            jwks_uri: "https://other.invalid/jwks",
          }),
        );
        return;
      }
      res.end(JSON.stringify(metadata));
    },
  ).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture address");
    const origin = "https://client.example.test:" + address.port;
    const document = origin + "/metadata.json",
      callback = origin + "/callback";
    metadata = {
      client_id: document,
      redirect_uris: [callback],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      application_type: "web",
      token_endpoint_auth_method: "none",
      scope: "library:read",
    };
    const reader = createFixtureClientMetadataReader({
      issuer: "https://arrpilot.example.test:8443",
      callback,
      document,
      ca: readFileSync(cert),
    });
    expect(
      await (
        await reader.fetchDocument(document, {
          method: "GET",
          headers: { authorization: "must-not-forward" },
        })
      ).json(),
    ).toEqual(metadata);
    expect(count).toBe(1);
    const concurrent = await Promise.all([
      reader.fetchDocument(document, { method: "GET" }),
      reader.fetchDocument(document, { method: "GET" }),
    ]);
    expect(
      await Promise.all(concurrent.map((response) => response.json())),
    ).toEqual([metadata, metadata]);
    expect(count).toBe(2);
    for (const id of [
      "https://other.invalid/metadata",
      document + "?x=1",
      document + "#x",
      "https://127.0.0.1/metadata.json",
    ])
      await expect(reader.fetchDocument(id, { method: "GET" })).rejects.toThrow(
        "refused",
      );
    await expect(
      reader.fetchDocument(document, { method: "POST" }),
    ).rejects.toThrow("refused");
    expect(count).toBe(2);
    for (const negative of [
      "redirect",
      "large",
      "stream-large",
      "foreign",
      "type",
      "encoding",
      "malformed",
      "invalid-utf8",
    ]) {
      mode = negative;
      await expect(
        reader.fetchDocument(document, { method: "GET" }),
      ).rejects.toThrow("refused");
    }
    expect(count).toBe(10);
    const wrongIdentity = createFixtureClientMetadataReader({
      issuer: "https://arrpilot.example.test:8443",
      callback: callback.replace("client.example.test", "wrong.example.test"),
      document: document.replace("client.example.test", "wrong.example.test"),
      ca: readFileSync(cert),
    });
    await expect(
      wrongIdentity.fetchDocument(wrongIdentity.document, { method: "GET" }),
    ).rejects.toThrow("refused");
    expect(count).toBe(10);
    expect(
      reader.validates({
        ...metadata,
        client_id: "https://wrong.invalid/metadata",
      }),
    ).toBe(false);
    expect(() =>
      createFixtureClientMetadataReader({
        issuer: "https://arrpilot.example.test:8443",
        callback,
        document: "https://client.example.com/metadata",
        ca: readFileSync(cert),
      }),
    ).toThrow();
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  }
}, 15000);
