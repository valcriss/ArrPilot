import { Buffer } from "node:buffer";
import { resolve4 } from "node:dns/promises";
import { request } from "node:https";
import { isIP } from "node:net";
import { checkServerIdentity, TLSSocket } from "node:tls";
import { canonicalIp } from "./canonical-ip.js";
import {
  chatgptMetadataDocument,
  projectChatgptPublicClientMetadata,
} from "../application/production-oauth-client-policy.js";

const host = "chatgpt.com";
const path = "/oauth/client.json";
const maxBytes = 4096;
const maximumDnsAnswers = 16;
const deadlineMs = 2500;

/** Conservative IPv4-only first production transport. No alternate family
 * fallback, loopback, private, shared, documentation, reserved, multicast or
 * benchmarking address. IPv6 remains unavailable rather than bypassing policy. */
export function isGlobalMetadataIpv4(address: unknown): address is string {
  if (typeof address !== "string" || isIP(address) !== 4) return false;
  const [a, b, c] = address.split(".").map(Number);
  return (
    a! > 0 &&
    a! < 224 &&
    a !== 10 &&
    a !== 127 &&
    !(a === 100 && b! >= 64 && b! <= 127) &&
    !(a === 169 && b === 254) &&
    !(a === 172 && b! >= 16 && b! <= 31) &&
    !(
      a === 192 &&
      (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))
    ) &&
    !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) &&
    !(a === 203 && b === 0 && c === 113)
  );
}

function refused() {
  return new Error("Production client metadata request refused");
}
function abortable<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    void operation.catch(() => undefined);
    return Promise.reject(refused());
  }
  return new Promise((resolve, reject) => {
    const stop = () => reject(refused());
    signal.addEventListener("abort", stop, { once: true });
    void operation.then(
      (value) => {
        signal.removeEventListener("abort", stop);
        if (signal.aborted) reject(refused());
        else resolve(value);
      },
      () => {
        signal.removeEventListener("abort", stop);
        reject(refused());
      },
    );
  });
}

/** Internal direct TLS client. Never follows redirects, accepts user-provided
 * targets/headers or uses environment proxies. The socket peer must match the
 * previously vetted DNS answer; system trust validates exact SNI identity. */
async function retrievePinned(
  address: string,
  signal: AbortSignal,
): Promise<unknown> {
  if (!isGlobalMetadataIpv4(address) || signal.aborted) throw refused();
  return new Promise((resolve, reject) => {
    let completed = false;
    function fail() {
      if (completed) return;
      completed = true;
      req.destroy();
      reject(refused());
    }
    const req = request(
      {
        host: address,
        port: 443,
        servername: host,
        method: "GET",
        path,
        headers: { Host: host, Accept: "application/json" },
        agent: false,
        rejectUnauthorized: true,
        checkServerIdentity: (_identity, certificate) =>
          checkServerIdentity(host, certificate),
        minVersion: "TLSv1.2",
        signal,
      },
      (res) => {
        const peer = res.socket;
        const type = res.headers["content-type"],
          length = res.headers["content-length"];
        if (
          res.statusCode !== 200 ||
          !(peer instanceof TLSSocket) ||
          !peer.authorized ||
          canonicalIp(peer.remoteAddress) !== address ||
          peer.remotePort !== 443 ||
          !["TLSv1.2", "TLSv1.3"].includes(peer.getProtocol() ?? "") ||
          typeof type !== "string" ||
          !/^application\/json(?:;\s*charset=utf-8)?$/iu.test(type) ||
          res.headers["content-encoding"] !== undefined ||
          (length !== undefined &&
            (!/^[0-9]{1,4}$/u.test(length) || Number(length) > maxBytes))
        ) {
          res.destroy();
          fail();
          return;
        }
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            res.destroy();
            fail();
          } else chunks.push(chunk);
        });
        res.on("error", fail);
        res.on("aborted", fail);
        res.on("end", () => {
          if (completed) return;
          if (
            signal.aborted ||
            size === 0 ||
            (length !== undefined && Number(length) !== size)
          ) {
            fail();
            return;
          }
          try {
            const parsed: unknown = JSON.parse(
              new TextDecoder("utf-8", { fatal: true }).decode(
                Buffer.concat(chunks),
              ),
            );
            completed = true;
            resolve(parsed);
          } catch {
            fail();
          }
        });
      },
    );
    req.on("error", fail);
    req.end();
  });
}

type Transport = Readonly<{
  resolve: () => Promise<readonly string[]>;
  retrieve: (address: string, signal: AbortSignal) => Promise<unknown>;
}>;
/** Only the exact documented ChatGPT Client ID Metadata Document may be read.
 * Injection is internal test composition, not runtime/user configuration. No
 * other OAuth document, JWKS URI, logo, callback, IP list or credential is
 * fetched; output is reconstructed via the explicit public-client projection.
 * Not yet integrated with the live provider or enabled by default. */
export function createProductionClientMetadataReader(
  transport: Transport = {
    resolve: () => resolve4(host),
    retrieve: retrievePinned,
  },
) {
  let outstanding: Promise<string> | undefined;
  async function load() {
    const deadline = AbortSignal.timeout(deadlineMs);
    const answers = await abortable(transport.resolve(), deadline);
    if (
      !Array.isArray(answers) ||
      answers.length < 1 ||
      answers.length > maximumDnsAnswers ||
      !answers.every(isGlobalMetadataIpv4) ||
      new Set(answers).size !== answers.length
    )
      throw refused();
    const body = await abortable(
      transport.retrieve(answers[0]!, deadline),
      deadline,
    );
    const projected = projectChatgptPublicClientMetadata(
      chatgptMetadataDocument,
      body,
    );
    if (!projected || deadline.aborted) throw refused();
    return JSON.stringify(projected);
  }
  async function fetchDocument(
    input: unknown,
    init?: RequestInit,
  ): Promise<Response> {
    const value =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : undefined;
    if (
      value !== chatgptMetadataDocument ||
      init?.method !== "GET" ||
      init.signal?.aborted
    )
      throw refused();
    if (!outstanding) {
      const pending = load().catch(() => {
        throw refused();
      });
      outstanding = pending;
      void pending.then(
        () => {
          if (outstanding === pending) outstanding = undefined;
        },
        () => {
          if (outstanding === pending) outstanding = undefined;
        },
      );
    }
    const body = init.signal
      ? await abortable(outstanding, init.signal)
      : await outstanding;
    return new Response(body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    });
  }
  return Object.freeze({ fetch: fetchDocument });
}
