import { once } from "node:events";
import { Agent, request, type IncomingMessage } from "node:http";
import { connect, isIP } from "node:net";
import { canonicalIp } from "./canonical-ip.js";
import { verifyArrTlsSocket } from "./verify-arr-tls-socket.js";

type Target = Readonly<{
  address: string;
  port: number;
  identity: string;
  secure: boolean;
}>;
type Read = Readonly<{
  method: "GET";
  authority: string;
  path: string;
  headers: Readonly<{ Accept: "application/json"; "X-Api-Key": string }>;
}>;

function unavailable() {
  return new Error("Arr read channel unavailable");
}

// Shared hard limit for bounded JSON reads. Streamed Radarr catalogue retains its separate reviewed path.
export const maxVerifiedArrReadBytes = 1024 * 1024;

export class ArrReadBodyLimit extends Error {
  constructor(readonly contentType: string) {
    super("Arr response exceeded its byte limit");
  }
}

async function boundedBody(response: IncomingMessage, maxBytes: number) {
  const size = response.headers["content-length"];
  if (size !== undefined && !/^\d+$/u.test(size)) throw unavailable();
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
  if (!response.complete) throw unavailable();
  return Buffer.concat(chunks, total);
}

/**
 * The caller owns the private-address policy. It supplies one admitted
 * numeric address and the original certificate identity. The returned
 * channel can send one bounded GET; it cannot re-resolve or reconnect.
 * No server route creates a channel implicitly.
 */
export function createLocalVerifiedArrChannel(authorityCertificate?: string) {
  return async (target: Target, signal: AbortSignal) => {
    const { address: supplied, port, identity, secure } = target;
    const address = canonicalIp(supplied);
    const family = address === null ? 0 : isIP(address);
    signal.throwIfAborted();
    if (
      !secure ||
      address === null ||
      !family ||
      !Number.isSafeInteger(port) ||
      port < 1 ||
      port > 65_535 ||
      !/^[a-zA-Z0-9.:-]{1,253}$/u.test(identity)
    )
      throw unavailable();

    const raw = connect({ host: address, port, family });
    try {
      await once(raw, "connect", { signal });
      const { socket, observe } = await verifyArrTlsSocket(
        raw,
        {
          address,
          port,
          identity,
          ...(authorityCertificate === undefined
            ? {}
            : { ca: authorityCertificate }),
        },
        signal,
      );
      // The verified socket can fail while the application awaits the key.
      // Keep errors from escaping the owning operation in that interval.
      socket.on("error", () => undefined);
      const agent = new Agent({ keepAlive: false, maxSockets: 1 });
      let handedOff = false;
      agent.createConnection = () => {
        if (handedOff || !observe().tls.authorized) throw unavailable();
        handedOff = true;
        return socket;
      };
      const close = () => {
        agent.destroy();
        socket.destroy();
      };
      let used = false;
      async function exchangeOnce<T>(
        input: Read,
        readSignal: AbortSignal,
        receive: (response: IncomingMessage) => Promise<T>,
      ): Promise<T> {
        if (
          used ||
          input.method !== "GET" ||
          !input.path.startsWith("/") ||
          input.path.startsWith("//") ||
          !observe().tls.authorized
        )
          throw unavailable();
        used = true;
        readSignal.throwIfAborted();
        try {
          return await new Promise<T>((resolve, reject) => {
            const outgoing = request(
              {
                host: address,
                port,
                method: "GET",
                path: input.path,
                agent,
                maxHeaderSize: 16_384,
                headers: {
                  Accept: input.headers.Accept,
                  "X-Api-Key": input.headers["X-Api-Key"],
                  Host: input.authority,
                  Connection: "close",
                },
                signal: AbortSignal.any([signal, readSignal]),
              },
              (response) => {
                void receive(response).then(resolve, (error: unknown) => {
                  reject(error);
                  response.destroy();
                });
              },
            );
            outgoing.on("error", () => reject(unavailable()));
            outgoing.end();
          });
        } catch (error) {
          if (error instanceof ArrReadBodyLimit) throw error;
          throw unavailable();
        } finally {
          close();
        }
      }

      return {
        peer: observe,
        close,
        async exchange(input: Read, maxBytes: number, readSignal: AbortSignal) {
          if (
            !Number.isSafeInteger(maxBytes) ||
            maxBytes < 1 ||
            maxBytes > maxVerifiedArrReadBytes
          )
            throw unavailable();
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
        async exchangeMovieStream<T>(
          input: Read,
          readSignal: AbortSignal,
          receive: (
            chunks: AsyncIterable<Uint8Array>,
            contentType: string,
          ) => Promise<T>,
        ): Promise<T> {
          // No caller URL, query, dot segment, alternative path or fallback.
          if (
            !/^(?:\/[a-zA-Z0-9._~-]+)*\/api\/v3\/movie$/u.test(input.path) ||
            input.path.split("/").some((part) => part === "." || part === "..")
          )
            throw unavailable();
          return exchangeOnce(input, readSignal, async (response) => {
            if (response.statusCode !== 200) throw unavailable();
            const result = await receive(
              response as AsyncIterable<Buffer>,
              response.headers["content-type"] ?? "",
            );
            if (!response.complete) throw unavailable();
            return result;
          });
        },
      };
    } catch {
      raw.destroy();
      throw unavailable();
    }
  };
}
