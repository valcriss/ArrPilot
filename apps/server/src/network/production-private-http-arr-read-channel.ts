import { once } from "node:events";
import { Agent, request, type IncomingMessage } from "node:http";
import { connect, isIP } from "node:net";
import type { VerifiedArrConnect } from "../application/verified-arr-status.js";
import { canonicalIp } from "./canonical-ip.js";
import {
  ArrReadBodyLimit,
  createLocalVerifiedArrChannel,
  maxVerifiedArrReadBytes,
} from "./local-verified-arr-channel.js";

function refused() {
  return new Error("Private Arr read channel unavailable");
}

/** The policy's explicit private pin remains necessary. This second check
 * refuses public, metadata, loopback and noncanonical destinations before dial. */
function isPrivateAddress(address: string) {
  if (address.includes(":"))
    return /^fd[0-9a-f]{2}:/u.test(address) && !address.startsWith("fd00:ec2:");
  const [a, b] = address.split(".").map(Number);
  return (
    a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)
  );
}

async function boundedBody(response: IncomingMessage, maxBytes: number) {
  const size = response.headers["content-length"];
  if (size !== undefined && !/^\d+$/u.test(size)) throw refused();
  const tooLarge = () =>
    new ArrReadBodyLimit(response.headers["content-type"] ?? "");
  if (size !== undefined && Number(size) > maxBytes) throw tooLarge();
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    total += chunk.byteLength;
    if (total > maxBytes) throw tooLarge();
    chunks.push(chunk);
  }
  if (!response.complete) throw refused();
  return Buffer.concat(chunks, total);
}

/** Only explicit production read assembly may select this connector. Plain
 * HTTP has no certificate identity/transport confidentiality; it is allowed
 * solely for an independently pinned private IP and a separately approved
 * source, never as a fallback from HTTPS or for any upstream write. */
export function createProductionPrivateHttpArrReadChannel(): VerifiedArrConnect {
  const tls = createLocalVerifiedArrChannel();
  return async (target, signal) => {
    if (target.secure === true) return tls(target, signal);
    const address = canonicalIp(target.address);
    const family = address === null ? 0 : isIP(address);
    signal.throwIfAborted();
    if (
      target.secure !== false ||
      !address ||
      !family ||
      !isPrivateAddress(address) ||
      !Number.isSafeInteger(target.port) ||
      target.port < 1 ||
      target.port > 65535 ||
      !/^[a-zA-Z0-9.:-]{1,253}$/u.test(target.identity)
    )
      throw refused();
    const authority =
      (isIP(target.identity) === 6 ? `[${target.identity}]` : target.identity) +
      (target.port === 80 ? "" : `:${target.port}`);
    const raw = connect({ host: address, port: target.port, family });
    try {
      await once(raw, "connect", { signal });
      const verified = () =>
        !raw.destroyed &&
        !raw.connecting &&
        canonicalIp(raw.remoteAddress) === address &&
        raw.remotePort === target.port;
      if (!verified()) throw refused();
      raw.on("error", () => undefined);
      const agent = new Agent({ keepAlive: false, maxSockets: 1 });
      let handedOff = false,
        used = false;
      agent.createConnection = () => {
        if (handedOff || !verified()) throw refused();
        handedOff = true;
        return raw;
      };
      const close = () => {
        agent.destroy();
        raw.destroy();
      };
      const peer = () => ({
        address: verified() ? address : undefined,
        port: verified() ? target.port : undefined,
      });
      async function exchangeOnce<T>(
        input: Parameters<
          Awaited<ReturnType<VerifiedArrConnect>>["exchange"]
        >[0],
        readSignal: AbortSignal,
        receive: (response: IncomingMessage) => Promise<T>,
      ): Promise<T> {
        try {
          if (
            used ||
            input.method !== "GET" ||
            !input.path.startsWith("/") ||
            input.path.startsWith("//") ||
            /[\s#\\]/u.test(input.path) ||
            input.path
              .split("?", 1)[0]!
              .split("/")
              .some((part) => part === "." || part === "..") ||
            input.authority !== authority ||
            input.headers.Accept !== "application/json" ||
            !/^[\x21-\x7e]{1,256}$/u.test(input.headers["X-Api-Key"]) ||
            !verified()
          )
            throw refused();
          used = true;
          readSignal.throwIfAborted();
          return await new Promise<T>((resolve, reject) => {
            const outgoing = request(
              {
                host: address,
                port: target.port,
                method: "GET",
                path: input.path,
                agent,
                maxHeaderSize: 16384,
                headers: {
                  Accept: input.headers.Accept,
                  "X-Api-Key": input.headers["X-Api-Key"],
                  Host: input.authority,
                  Connection: "close",
                },
                signal: AbortSignal.any([signal, readSignal]),
              },
              (response) => {
                void receive(response).then(resolve, (error) => {
                  reject(error);
                  response.destroy();
                });
              },
            );
            outgoing.on("error", () => reject(refused()));
            outgoing.end();
          });
        } catch (error) {
          if (error instanceof ArrReadBodyLimit) throw error;
          throw refused();
        } finally {
          close();
        }
      }
      return {
        peer,
        close,
        async exchange(input, maxBytes, readSignal) {
          if (
            !Number.isSafeInteger(maxBytes) ||
            maxBytes < 1 ||
            maxBytes > maxVerifiedArrReadBytes
          )
            throw refused();
          return exchangeOnce(input, readSignal, async (response) => {
            const status = response.statusCode ?? 0;
            const contentType = response.headers["content-type"] ?? "";
            if (status !== 200) {
              response.destroy();
              return { status, contentType, body: Buffer.alloc(0) };
            }
            return {
              status,
              contentType,
              body: await boundedBody(response, maxBytes),
            };
          });
        },
        async exchangeMovieStream(input, readSignal, receive) {
          if (
            !/^(?:\/[a-zA-Z0-9._~-]+)*\/api\/v3\/movie$/u.test(input.path) ||
            input.path.split("/").some((part) => part === "." || part === "..")
          )
            throw refused();
          return exchangeOnce(input, readSignal, async (response) => {
            if (response.statusCode !== 200) throw refused();
            const result = await receive(
              response as AsyncIterable<Buffer>,
              response.headers["content-type"] ?? "",
            );
            if (!response.complete) throw refused();
            return result;
          });
        },
      };
    } catch {
      raw.destroy();
      throw refused();
    }
  };
}
