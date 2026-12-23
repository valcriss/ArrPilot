import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { z } from "zod";
import type { DeliveryRouteBinding } from "@arrpilot/database";
import { canonicalIp } from "../network/canonical-ip.js";
import { normalizeAccountEmail } from "../application/account-email.js";

const maxBytes = 65536;
const hostPattern =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u;
/** Dedicated notification egress admission; no Arr source approval is
 * accepted as a notification destination. Deny reserved/metadata, loopback,
 * link-local, tunnel/multicast; explicit private RFC1918/ULA and routable
 * unicast pins are allowed only by the independent operator file. */
export function notificationAddress(value: string): string | null {
  const ip = canonicalIp(value);
  if (ip === null || ip !== value) return null;
  if (ip.includes(":")) {
    if (/^fd[0-9a-f]{2}:/u.test(ip) && !ip.startsWith("fd00:ec2:")) return ip;
    if (
      /^[23][0-9a-f]{3}:/u.test(ip) &&
      !/^2001:(?:[0-9a-f]{1,2}|1[0-9a-f]{2}|db8):/u.test(ip) &&
      !ip.startsWith("2001::") &&
      !ip.startsWith("2002:") &&
      !ip.startsWith("3fff:")
    )
      return ip;
    return null;
  }
  const [a, b, c] = ip.split(".").map(Number);
  if (
    a === 0 ||
    a === 127 ||
    a! >= 224 ||
    (a === 169 && b === 254) ||
    (a === 100 && b! >= 64 && b! <= 127) ||
    (a === 192 &&
      ((b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113) ||
    ip === "168.63.129.16"
  )
    return null;
  return ip;
}
function destination(host: string, address: string) {
  const literal = canonicalIp(host);
  if (literal !== null) return literal === address;
  return (
    host.length <= 253 &&
    hostPattern.test(host) &&
    host !== "localhost" &&
    !host.endsWith(".localhost") &&
    host !== "metadata.google.internal" &&
    host !== "metadata" &&
    !host.endsWith(".localtest.me")
  );
}
function normalizedAddress(v: string) {
  const parsed = normalizeAccountEmail(v);
  return parsed &&
    parsed.deliveryAddress === v &&
    /^[\x21-\x7e]{1,254}$/u.test(v)
    ? parsed
    : null;
}
const common = {
  id: z.uuidv4(),
  actorId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/u),
  source: z
    .string()
    .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u)
    .nullable(),
  mode: z.enum(["individual", "daily", "weekly"]),
  timeZone: z.string().min(1).max(64),
  hour: z.int().min(0).max(23),
  host: z.string().min(1).max(253),
  address: z.string().min(1).max(45),
  port: z.int().min(1).max(65535),
};
const routeSchema = z.discriminatedUnion("channel", [
  z.strictObject({
    ...common,
    channel: z.literal("smtp"),
    from: z.string().max(254),
    to: z.string().max(254),
    credentialEnvelope: z.string().max(8192).optional(),
  }),
  z.strictObject({
    ...common,
    channel: z.literal("webhook"),
    path: z
      .string()
      .max(512)
      .regex(/^\/(?:[A-Za-z0-9_~.-]+\/?)*$/u),
    credentialEnvelope: z.string().min(1).max(8192),
  }),
]);
const document = z.strictObject({
  version: z.literal(1),
  routes: z.array(routeSchema).max(16),
});
type RawRoute = z.infer<typeof routeSchema>;
export type PrivateNotificationRoute = Readonly<{
  binding: DeliveryRouteBinding;
  destinationLabel: string;
  target: RawRoute;
}>;
function invalid() {
  return Error("Private notification delivery configuration invalid");
}
export function parsePrivateNotificationDelivery(value: unknown) {
  const parsed = document.safeParse(value);
  if (!parsed.success) throw invalid();
  const routes = new Map<string, PrivateNotificationRoute>(),
    pairs = new Set<string>();
  for (const r of parsed.data.routes) {
    const address = notificationAddress(r.address);
    let validZone = false;
    try {
      new Intl.DateTimeFormat("en", { timeZone: r.timeZone });
      validZone = true;
    } catch {
      /* reject */
    }
    if (
      !address ||
      !destination(r.host, address) ||
      !validZone ||
      routes.has(r.id)
    )
      throw invalid();
    const pair = [r.actorId, r.source ?? "system", r.channel].join("\0");
    if (pairs.has(pair)) throw invalid();
    pairs.add(pair);
    let recipientDigest: string | null = null,
      destinationLabel: string;
    if (r.channel === "smtp") {
      const to = normalizedAddress(r.to);
      if (!to || !normalizedAddress(r.from)) throw invalid();
      recipientDigest = createHash("sha256")
        .update("arrpilot:notification-recipient:v1:" + to.key)
        .digest("hex");
      destinationLabel = r.to + " via " + r.host + ":" + r.port;
    } else {
      if (
        r.path.split("/").some((part) => part === "." || part === "..") ||
        r.path.includes("//")
      )
        throw invalid();
      destinationLabel = "https://" + r.host + ":" + r.port + " (path hidden)";
    }
    const digest = createHash("sha256")
      .update("arrpilot:notification-route:v1:" + JSON.stringify(r))
      .digest("hex");
    routes.set(
      r.id,
      Object.freeze({
        binding: Object.freeze({
          id: r.id,
          digest,
          actorId: r.actorId,
          source: r.source,
          channel: r.channel,
          mode: r.mode,
          recipientDigest,
          timeZone: r.timeZone,
          hour: r.hour,
        }),
        destinationLabel,
        target: Object.freeze(r),
      }),
    );
  }
  return Object.freeze({
    bindings: () => [...routes.values()].map((r) => r.binding),
    routes: () => [...routes.values()],
    find: (id: string) => routes.get(id) ?? null,
  });
}
export type PrivateNotificationDelivery = ReturnType<
  typeof parsePrivateNotificationDelivery
>;
/** A separately mounted operator file, not browser/MCP arguments. Re-read
 * before each dispatch; an inaccessible or malformed replacement pauses
 * delivery, it never authorizes a fallback destination. */
export async function readPrivateNotificationDeliveryFile(
  path: string,
): Promise<PrivateNotificationDelivery> {
  if (
    typeof path !== "string" ||
    !isAbsolute(path) ||
    path !== path.trim() ||
    path.includes("\0") ||
    path.startsWith("//")
  )
    throw invalid();
  let handle;
  try {
    handle = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const before = await handle.stat();
    if (
      !before.isFile() ||
      before.nlink !== 1 ||
      (before.mode & 0o077) !== 0 ||
      before.size < 1 ||
      before.size > maxBytes
    )
      throw invalid();
    const bytes = Buffer.alloc(before.size + 1);
    try {
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await handle.read(
          bytes,
          length,
          bytes.length - length,
          length,
        );
        if (!bytesRead) break;
        length += bytesRead;
      }
      const after = await handle.stat();
      if (
        length !== before.size ||
        after.size !== before.size ||
        after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs
      )
        throw invalid();
      return parsePrivateNotificationDelivery(
        JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(
            bytes.subarray(0, length),
          ),
        ),
      );
    } finally {
      bytes.fill(0);
    }
  } catch {
    throw invalid();
  } finally {
    await handle?.close();
  }
}
