import { once } from "node:events";
import { Agent, request, type IncomingMessage } from "node:http";
import { connect, isIP } from "node:net";
import { canonicalIp } from "./canonical-ip.js";
import { verifyArrTlsSocket } from "./verify-arr-tls-socket.js";

import { nativeSeriesMonitoringPolicyPayload } from "../application/sonarr-series-monitoring-policy-contract.js";
export const maxSeriesMonitoringPolicyResponseBytes = 256 * 1024;
type Target = Readonly<{
  address: string;
  port: number;
  identity: string;
  secure: boolean;
}>;
type SeriesMonitoringPolicyCommand = Readonly<{
  authority: string;
  path: string;
  apiKey: string;
  command: unknown;
}>;
const unavailable = () =>
  new Error("Sonarr series monitoring policy channel unavailable");
async function boundedResponse(response: IncomingMessage) {
  const size = response.headers["content-length"];
  if (
    size !== undefined &&
    (!/^\d+$/u.test(size) ||
      Number(size) > maxSeriesMonitoringPolicyResponseBytes)
  )
    throw unavailable();
  const parts: Buffer[] = [];
  let total = 0;
  for await (const part of response as AsyncIterable<Buffer>) {
    total += part.length;
    if (total > maxSeriesMonitoringPolicyResponseBytes) throw unavailable();
    parts.push(part);
  }
  if (!response.complete) throw unavailable();
  return Buffer.concat(parts, total);
}
/** Internal write-only capability, deliberately separate from the GET
 * channel. Only a trusted, already-admitted caller can construct it. The
 * application must independently enforce consent, exact active binding,
 * source write permission, durable command admission and exact fresh series evidence. It is not
 * attached to a production route until native monitoring is qualified. */
export function createLocalVerifiedSeriesMonitoringPolicyChannel(
  authorityCertificate?: string,
) {
  return async (target: Target, signal: AbortSignal) => {
    const address = canonicalIp(target.address),
      family = address === null ? 0 : isIP(address);
    const { port, identity, secure } = target;
    signal.throwIfAborted();
    if (
      !secure ||
      address === null ||
      !family ||
      !Number.isSafeInteger(port) ||
      port < 1 ||
      port > 65535 ||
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
      socket.on("error", () => undefined);
      const agent = new Agent({ keepAlive: false, maxSockets: 1 });
      let handedOff = false,
        used = false;
      agent.createConnection = () => {
        if (handedOff || !observe().tls.authorized) throw unavailable();
        handedOff = true;
        return socket;
      };
      const close = () => {
        agent.destroy();
        socket.destroy();
      };
      const expectedAuthority =
        (identity.includes(":") ? "[" + identity + "]" : identity) +
        (port === 443 ? "" : ":" + port);
      return {
        peer: observe,
        close,
        async dispatch(
          input: SeriesMonitoringPolicyCommand,
          writeSignal: AbortSignal,
        ) {
          const command = nativeSeriesMonitoringPolicyPayload.safeParse(
            input.command,
          );
          if (
            used ||
            !command.success ||
            input.authority !== expectedAuthority ||
            !/^(?:\/[a-zA-Z0-9_-]+)*\/api\/v3\/series\/editor$/u.test(
              input.path,
            ) ||
            input.path.length > 272 ||
            !/^[\x21-\x7e]{1,256}$/u.test(input.apiKey) ||
            !observe().tls.authorized
          )
            throw unavailable();
          const body = Buffer.from(JSON.stringify(command.data), "utf8");
          if (body.length > 256) throw unavailable();
          used = true;
          try {
            writeSignal.throwIfAborted();
            return await new Promise<
              Readonly<{
                status: number;
                contentType: string;
                body: Uint8Array;
              }>
            >((resolve, reject) => {
              const outgoing = request(
                {
                  host: address,
                  port,
                  method: "PUT",
                  path: input.path,
                  agent,
                  maxHeaderSize: 16384,
                  headers: {
                    Accept: "application/json",
                    "Content-Type": "application/json",
                    "Content-Length": body.length,
                    "X-Api-Key": input.apiKey,
                    Host: input.authority,
                    Connection: "close",
                  },
                  signal: AbortSignal.any([signal, writeSignal]),
                },
                (response) => {
                  const status = response.statusCode ?? 0,
                    contentType = response.headers["content-type"] ?? "";
                  if (status !== 202) {
                    response.destroy();
                    resolve({ status, contentType, body: Buffer.alloc(0) });
                    return;
                  }
                  void boundedResponse(response).then(
                    (bytes) => resolve({ status, contentType, body: bytes }),
                    () => {
                      response.destroy();
                      reject(unavailable());
                    },
                  );
                },
              );
              outgoing.on("error", () => reject(unavailable()));
              outgoing.end(body);
            });
          } catch {
            throw unavailable();
          } finally {
            body.fill(0);
            close();
          }
        },
      };
    } catch {
      raw.destroy();
      throw unavailable();
    }
  };
}
