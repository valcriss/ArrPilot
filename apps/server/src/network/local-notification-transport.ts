import { once } from "node:events";
import { createHmac } from "node:crypto";
import { Agent, request } from "node:https";
import { connect, isIP } from "node:net";
import type { TLSSocket } from "node:tls";
import { z } from "zod";
import type { DeliveryPayload, DeliveryResult } from "@arrpilot/database";
import type { createSecretEnvelope } from "@arrpilot/security";
import { canonicalIp } from "./canonical-ip.js";
import { normalizeAccountEmail } from "../application/account-email.js";
import { verifyArrTlsSocket } from "./verify-arr-tls-socket.js";
import {
  notificationAddress,
  type PrivateNotificationRoute,
} from "../infrastructure/private-notification-delivery-file.js";

type Guard = () => Promise<boolean>;
type Peer = Readonly<{
  address: string | undefined;
  port: number | undefined;
  tls: { authorized: boolean; identity: string; protocol: string | null };
}>;
type VerifiedChannel = Readonly<{ socket: TLSSocket; observe: () => Peer }>;
type ConnectNotificationTls = (
  route: PrivateNotificationRoute,
  signal: AbortSignal,
) => Promise<VerifiedChannel>;
const unavailable = (retryable = true): DeliveryResult => ({
  outcome: "unavailable",
  retryable,
});
const cancelled: DeliveryResult = { outcome: "cancelled" };
const unknown: DeliveryResult = { outcome: "unknown" };
const item = z
  .strictObject({
    category: z.enum(["health", "version", "system", "calendar", "download"]),
    code: z.enum([
      "source-incident",
      "native-health-warning",
      "native-health-error",
      "storage-warning",
      "storage-critical",
      "latency-warning",
      "download-queue-blocked",
      "download-queue-failed",
      "download-possible-stagnation",
      "version-update",
      "backup-failed",
      "backup-overdue",
      "backup-proof-missing",
      "delivery-test",
      "calendar-date-changed",
      "episode-file-available",
      "movie-file-available",
      "digital-date-declared",
      "finale-declared",
    ]),
    transition: z.enum([
      "opened",
      "closed",
      "interrupted",
      "available",
      "condition-ended",
    ]),
    severity: z.enum(["info", "warning", "critical"]),
    observedAtMs: z.int().positive(),
    candidateVersion: z
      .string()
      .regex(/^(?:\d{1,5}\.){3}\d{1,5}$/u)
      .nullable(),
  })
  .refine((i) =>
    i.category === "download" ||
    i.code.startsWith("download-") ||
    i.transition === "condition-ended"
      ? i.category === "download" &&
        i.code.startsWith("download-") &&
        i.candidateVersion === null &&
        ["opened", "condition-ended", "interrupted"].includes(i.transition) &&
        i.severity === (i.transition === "opened" ? "warning" : "info")
      : true,
  );
const payloadSchema = z
  .strictObject({
    deliveryId: z.uuidv4(),
    channel: z.enum(["smtp", "webhook"]),
    mode: z.enum(["individual", "daily", "weekly"]),
    windowKey: z
      .string()
      .regex(/^(?:test|event|(?:daily|weekly):\d{4}-\d{2}-\d{2})$/u),
    items: z.array(item).min(1).max(100),
    truncated: z.boolean(),
  })
  .refine((p) =>
    p.windowKey === "test"
      ? !p.truncated &&
        p.items.length === 1 &&
        p.items[0]?.code === "delivery-test" &&
        p.items[0].category === "system" &&
        p.items[0].transition === "available" &&
        p.items[0].severity === "info" &&
        p.items[0].candidateVersion === null
      : p.items.every((i) => i.code !== "delivery-test"),
  );
function authorized(channel: VerifiedChannel, route: PrivateNotificationRoute) {
  const peer = channel.observe();
  return (
    canonicalIp(peer.address) === route.target.address &&
    peer.port === route.target.port &&
    peer.tls.authorized &&
    peer.tls.identity === route.target.host &&
    (peer.tls.protocol === "TLSv1.2" || peer.tls.protocol === "TLSv1.3")
  );
}
export async function connectPinnedNotificationTls(
  route: PrivateNotificationRoute,
  signal: AbortSignal,
): Promise<VerifiedChannel> {
  const { address, port, host } = route.target;
  const ip = notificationAddress(address),
    family = ip === null ? 0 : isIP(ip);
  if (!ip || !family || !Number.isSafeInteger(port) || port < 1 || port > 65535)
    throw Error("NOTIFICATION_TLS_UNAVAILABLE");
  signal.throwIfAborted();
  const raw = connect({ host: ip, port, family });
  try {
    await once(raw, "connect", { signal });
    const result = await verifyArrTlsSocket(
      raw,
      { address: ip, port, identity: host },
      signal,
    );
    result.socket.on("error", () => undefined);
    if (!authorized(result, route)) {
      result.socket.destroy();
      throw Error("NOTIFICATION_TLS_UNAVAILABLE");
    }
    return result;
  } catch {
    raw.destroy();
    throw Error("NOTIFICATION_TLS_UNAVAILABLE");
  }
}
/** A single HTTPS POST, already independently pinned and TLS-verified.
 * The callback body, response headers, paths and secrets are never persisted
 * or returned; redirects are not followed. After body dispatch uncertain
 * outcomes are terminal unknown, not automatic retries. */
export async function sendNotificationWebhook(
  channel: VerifiedChannel,
  route: PrivateNotificationRoute,
  payload: DeliveryPayload,
  secret: Buffer,
  guard: Guard,
  signal: AbortSignal,
): Promise<DeliveryResult> {
  if (
    route.target.channel !== "webhook" ||
    secret.length < 32 ||
    secret.length > 64
  )
    return unavailable(false);
  let dispatched = false,
    handedOff = false;
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  if (body.length > 65536) {
    body.fill(0);
    return unavailable(false);
  }
  const agent = new Agent({ keepAlive: false, maxSockets: 1 });
  agent.createConnection = () => {
    if (handedOff || !authorized(channel, route))
      throw Error("NOTIFICATION_PEER");
    handedOff = true;
    return channel.socket;
  };
  try {
    if (signal.aborted || !(await guard()) || signal.aborted) return cancelled;
    if (!authorized(channel, route)) return unavailable(false);
    const signature = createHmac("sha256", secret).update(body).digest("hex");
    const { host, address, port, path } = route.target;
    const authority =
      (host.includes(":") ? "[" + host + "]" : host) +
      (port === 443 ? "" : ":" + port);
    // Verified socket supplied via one-use agent. No DNS or reconnect.
    return await new Promise<DeliveryResult>((resolve) => {
      const outgoing = request(
        {
          host: address,
          port,
          path,
          method: "POST",
          agent,
          maxHeaderSize: 8192,
          headers: {
            Host: authority,
            "Content-Type": "application/json",
            "Content-Length": body.length,
            "Idempotency-Key": payload.deliveryId,
            "X-ArrPilot-Signature": "sha256=" + signature,
            Connection: "close",
          },
          signal,
        },
        (response) => {
          const status = response.statusCode ?? 0;
          response.on("error", () => undefined);
          response.destroy();
          if (status >= 200 && status < 300) resolve({ outcome: "accepted" });
          else if ([400, 401, 403, 404, 410, 413, 415, 422].includes(status))
            resolve({ outcome: "rejected", retryable: false });
          else resolve(unknown);
        },
      );
      outgoing.on("error", () => resolve(dispatched ? unknown : unavailable()));
      dispatched = true;
      outgoing.end(body);
    });
  } catch {
    return dispatched ? unknown : unavailable();
  } finally {
    body.fill(0);
    agent.destroy();
    channel.socket.destroy();
  }
}

type SmtpReply = { code: number; lines: readonly string[] };
function smtpSession(socket: TLSSocket, signal: AbortSignal) {
  const iterator = socket[Symbol.asyncIterator]();
  let buffer = Buffer.alloc(0),
    consumed = 0;
  const abort = () => socket.destroy();
  signal.addEventListener("abort", abort, { once: true });
  async function line() {
    for (;;) {
      signal.throwIfAborted();
      const split = buffer.indexOf(10);
      if (split >= 0) {
        if (split < 1 || buffer[split - 1] !== 13 || split > 1024)
          throw Error("SMTP_REPLY");
        const current = buffer.subarray(0, split - 1);
        if (!current.every((b) => b >= 32 && b <= 126))
          throw Error("SMTP_REPLY");
        const text = current.toString("ascii");
        buffer = buffer.subarray(split + 1);
        return text;
      }
      if (buffer.length > 1024 || consumed > 32768) throw Error("SMTP_LIMIT");
      const next = await iterator.next();
      if (next.done) throw Error("SMTP_CLOSED");
      const part = Buffer.from(next.value as Uint8Array);
      consumed += part.length;
      if (consumed > 32768) throw Error("SMTP_LIMIT");
      buffer = Buffer.concat([buffer, part]);
    }
  }
  async function reply(): Promise<SmtpReply> {
    let code: number | undefined;
    const lines: string[] = [];
    for (let i = 0; i < 32; i++) {
      const m = /^([245][0-9]{2}|354|334)([ -])(.*)$/u.exec(await line());
      if (!m) throw Error("SMTP_REPLY");
      const n = Number(m[1]);
      if (code !== undefined && code !== n) throw Error("SMTP_REPLY");
      code = n;
      lines.push(m[3]!);
      if (m[2] === " ") return { code, lines };
    }
    throw Error("SMTP_LIMIT");
  }
  const write = async (data: string | Buffer) => {
    signal.throwIfAborted();
    await new Promise<void>((resolve, reject) =>
      socket.write(data, (err?: Error | null) =>
        err ? reject(Error("SMTP_WRITE")) : resolve(),
      ),
    );
  };
  return {
    reply,
    command: async (command: string) => {
      if (/[\r\n]/u.test(command) || command.length > 2048)
        throw Error("SMTP_COMMAND");
      await write(command + "\r\n");
      return reply();
    },
    write,
    close() {
      signal.removeEventListener("abort", abort);
      socket.destroy();
    },
  };
}
function smtpRejected(r: SmtpReply): DeliveryResult {
  return r.code >= 400 && r.code < 600
    ? { outcome: "rejected", retryable: r.code < 500 }
    : unavailable(false);
}
const authSchema = z.strictObject({
  username: z.string().regex(/^[\x21-\x7e]{1,256}$/u),
  password: z.string().regex(/^[\x20-\x7e]{1,512}$/u),
});
function makeMessage(
  route: Extract<PrivateNotificationRoute["target"], { channel: "smtp" }>,
  payload: DeliveryPayload,
) {
  const lines = [
    "From: <" + route.from + ">",
    "To: <" + route.to + ">",
    payload.windowKey === "test"
      ? "Subject: ArrPilot delivery test"
      : "Subject: ArrPilot notification",
    "Message-ID: <" + payload.deliveryId + "@arrpilot.local>",
    "Date: " + new Date().toUTCString(),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 7bit",
    "",
    "ArrPilot " + payload.mode + " notification",
    ...payload.items.map(
      (i) =>
        new Date(i.observedAtMs).toISOString() +
        " " +
        i.category +
        " " +
        i.code +
        " " +
        i.transition +
        " " +
        i.severity +
        (i.candidateVersion ? " " + i.candidateVersion : ""),
    ),
    ...(payload.truncated
      ? ["Additional events omitted from this bounded digest."]
      : []),
  ];
  if (lines.some((l) => /[\r\n]/u.test(l) || l.length > 998))
    throw Error("SMTP_MESSAGE");
  return Buffer.from(
    lines.map((l) => (l.startsWith(".") ? "." + l : l)).join("\r\n") +
      "\r\n.\r\n",
    "utf8",
  );
}
/** SMTP implicit TLS with bounded reply parsing, exact envelope recipients,
 * no SMTPUTF8, no fallback to plaintext and no dynamic headers. Acceptance is
 * the server's 250 after DATA, not proof of final mailbox delivery. */
export async function sendNotificationSmtp(
  channel: VerifiedChannel,
  route: PrivateNotificationRoute,
  payload: DeliveryPayload,
  credential: Buffer | null,
  guard: Guard,
  signal: AbortSignal,
): Promise<DeliveryResult> {
  if (
    route.target.channel !== "smtp" ||
    normalizeAccountEmail(route.target.from)?.deliveryAddress !==
      route.target.from ||
    normalizeAccountEmail(route.target.to)?.deliveryAddress !== route.target.to
  )
    return unavailable(false);
  const target = route.target,
    session = smtpSession(channel.socket, signal);
  let dispatched = false,
    message: Buffer | undefined,
    auth: Buffer | undefined;
  const allowed = async () =>
    !signal.aborted &&
    authorized(channel, route) &&
    (await guard()) &&
    !signal.aborted &&
    authorized(channel, route);
  try {
    if (!(await allowed())) return cancelled;
    let r = await session.reply();
    if (r.code !== 220) return smtpRejected(r);
    r = await session.command("EHLO arrpilot.local");
    if (r.code !== 250) return smtpRejected(r);
    if (credential) {
      const parsed = authSchema.safeParse(
        JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(credential),
        ),
      );
      if (
        !parsed.success ||
        !r.lines.some((l) => /^AUTH(?: |=).*\bPLAIN\b/iu.test(l))
      )
        return unavailable(false);
      if (!(await allowed())) return cancelled;
      auth = Buffer.from(
        "\0" + parsed.data.username + "\0" + parsed.data.password,
        "utf8",
      );
      r = await session.command("AUTH PLAIN " + auth.toString("base64"));
      auth.fill(0);
      if (r.code !== 235) return smtpRejected(r);
    }
    if (!(await allowed())) return cancelled;
    r = await session.command("MAIL FROM:<" + target.from + ">");
    if (r.code !== 250) return smtpRejected(r);
    r = await session.command("RCPT TO:<" + target.to + ">");
    if (r.code !== 250 && r.code !== 251) return smtpRejected(r);
    if (!(await allowed())) return cancelled;
    message = makeMessage(target, payload);
    if (message.length > 65536) return unavailable(false);
    r = await session.command("DATA");
    if (r.code !== 354) return smtpRejected(r);
    if (!(await allowed())) return cancelled;
    dispatched = true;
    await session.write(message);
    r = await session.reply();
    if (r.code === 250) return { outcome: "accepted" };
    if (r.code >= 400 && r.code < 600)
      return { outcome: "rejected", retryable: r.code < 500 };
    return unknown;
  } catch {
    return dispatched ? unknown : unavailable();
  } finally {
    auth?.fill(0);
    message?.fill(0);
    session.close();
  }
}
export function createLocalNotificationTransport(
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"],
  connectTls: ConnectNotificationTls = connectPinnedNotificationTls,
) {
  return async (
    route: PrivateNotificationRoute,
    payload: DeliveryPayload,
    guard: Guard,
    outer: AbortSignal,
  ): Promise<DeliveryResult> => {
    const checked = payloadSchema.safeParse(payload);
    if (
      !checked.success ||
      checked.data.channel !== route.binding.channel ||
      checked.data.mode !== route.binding.mode
    )
      return unavailable(false);
    const signal = AbortSignal.any([outer, AbortSignal.timeout(12000)]);
    let secret: Buffer | null = null,
      channel: VerifiedChannel | undefined;
    try {
      if (signal.aborted || !(await guard()) || signal.aborted)
        return cancelled;
      if (route.target.credentialEnvelope) {
        secret = openEnvelope(route.target.credentialEnvelope, {
          purpose:
            route.target.channel === "smtp"
              ? "notification-smtp-auth"
              : "notification-webhook-hmac",
          ownerId: route.binding.actorId,
          recordId: route.binding.id,
        });
        if (!secret) return unavailable(false);
      }
      if (route.target.channel === "webhook" && !secret)
        return unavailable(false);
      channel = await connectTls(route, signal);
      if (!authorized(channel, route)) return unavailable(false);
      return route.target.channel === "smtp"
        ? await sendNotificationSmtp(
            channel,
            route,
            checked.data,
            secret,
            guard,
            signal,
          )
        : await sendNotificationWebhook(
            channel,
            route,
            checked.data,
            secret!,
            guard,
            signal,
          );
    } catch {
      return unavailable();
    } finally {
      secret?.fill(0);
      channel?.socket.destroy();
    }
  };
}
