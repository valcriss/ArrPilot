import { request } from "node:https";
import { readProductionOrigin } from "../network/production-origin.js";
import { createDurableOAuthFixtureRegistrationPolicy } from "./durable-oauth-fixture-registration.js";

const maxBytes = 4096;
const deadlineMs = 2500;

/** CIMD rehearsal transport only. The caller admits one exact fictional
 * HTTPS document and its fixture CA. No DNS resolution, redirect following,
 * proxy environment, arbitrary fetch or remote JWKS/sector URI is admitted. */
export function createFixtureClientMetadataReader({
  issuer,
  callback,
  document,
  ca,
}: Readonly<{
  issuer: string;
  callback: string;
  document: string;
  ca: Buffer;
}>) {
  const registration = createDurableOAuthFixtureRegistrationPolicy({
    issuer,
    callback,
  });
  const url = new URL(document);
  const target = readProductionOrigin(url.origin);
  const callbackUrl = new URL(callback);
  if (
    !target ||
    !/\.(?:test|invalid)$/u.test(url.hostname) ||
    !url.port ||
    url.href !== document ||
    document !== url.origin + url.pathname ||
    url.origin !== callbackUrl.origin ||
    document === callback ||
    !/^\/[A-Za-z0-9._~/-]+$/u.test(url.pathname) ||
    url.pathname.includes("//") ||
    !Buffer.isBuffer(ca) ||
    ca.length < 1 ||
    ca.length > 16384
  )
    throw new Error("Invalid fixture client metadata admission");
  const trustedCA = Buffer.from(ca);
  let outstanding: Promise<string> | undefined;
  function validates(value: unknown): value is Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
      return false;
    const metadata = value as Record<string, unknown>;
    if (metadata.client_id !== document) return false;
    const body = { ...metadata };
    delete body.client_id;
    return registration.accepts(body);
  }
  async function fetchDocument(
    input: unknown,
    init?: RequestInit,
  ): Promise<Response> {
    const id =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : undefined;
    if (id !== document || init?.method !== "GET" || init.signal?.aborted)
      throw new Error("Fixture client metadata request refused");
    // SDK discovery, initialize and tool calls can validate the same client
    // concurrently. Share only the one exact, independently bounded fetch;
    // construct fresh Response objects for each waiter.
    if (!outstanding) {
      outstanding = new Promise<string>((resolve, reject) => {
        let settled = false;
        const fail = () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          req.destroy();
          reject(new Error("Fixture client metadata request refused"));
        };
        const req = request(
          {
            host: "127.0.0.1",
            port: Number(url.port),
            servername: url.hostname,
            path: url.pathname,
            method: "GET",
            headers: { Host: url.host, Accept: "application/json" },
            ca: trustedCA,
            rejectUnauthorized: true,
            agent: false,
            signal: init.signal ?? undefined,
          },
          (res) => {
            const contentType = res.headers["content-type"];
            const contentLength = res.headers["content-length"];
            if (
              res.statusCode !== 200 ||
              res.socket.remoteAddress !== "127.0.0.1" ||
              typeof contentType !== "string" ||
              !/^application\/json(?:;\s*charset=utf-8)?$/iu.test(
                contentType,
              ) ||
              res.headers["content-encoding"] !== undefined ||
              (contentLength !== undefined &&
                (!/^[0-9]{1,4}$/u.test(contentLength) ||
                  Number(contentLength) > maxBytes))
            ) {
              res.destroy();
              fail();
              return;
            }
            const chunks: Buffer[] = [];
            let size = 0;
            res.on("data", (chunk: Buffer) => {
              size += chunk.length;
              if (size > maxBytes) {
                res.destroy();
                fail();
              } else chunks.push(chunk);
            });
            res.on("error", fail);
            res.on("end", () => {
              if (settled) return;
              let metadata: unknown;
              try {
                metadata = JSON.parse(
                  new TextDecoder("utf-8", { fatal: true }).decode(
                    Buffer.concat(chunks),
                  ),
                );
                if (!validates(metadata)) {
                  fail();
                  return;
                }
              } catch {
                fail();
                return;
              }
              // Reconstruct rather than returning raw response headers/body to
              // the provider. No credentials, remote keys or secondary URLs
              // ever reach its metadata resolver.
              settled = true;
              clearTimeout(timer);
              resolve(JSON.stringify(metadata));
            });
          },
        );
        const timer = setTimeout(fail, deadlineMs);
        req.on("error", fail);
        req.end();
      }).finally(() => {
        outstanding = undefined;
      });
    }
    const body = await outstanding;
    if (init.signal?.aborted)
      throw new Error("Fixture client metadata request refused");
    return new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  }
  return Object.freeze({ document, callback, validates, fetchDocument });
}
