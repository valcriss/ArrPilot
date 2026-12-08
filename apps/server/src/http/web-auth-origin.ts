import { canonicalIp } from "../network/canonical-ip.js";

type Options = Readonly<{
  origin: string;
  transport: "direct-https" | "loopback-development";
}>;
type RequestEnvelope = Readonly<{
  method?: string | undefined;
  rawHeaders: readonly string[];
  socket: Readonly<{
    encrypted?: boolean;
    localAddress?: string | undefined;
    localPort?: number | undefined;
    remoteAddress?: string | undefined;
  }>;
}>;

function parseOrigin(origin: string, development: boolean): URL {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error("Invalid web authentication origin");
  }
  const host = url.hostname;
  if (
    origin !== url.origin ||
    !host ||
    host.endsWith(".") ||
    (development
      ? url.protocol !== "http:" || (host !== "127.0.0.1" && host !== "[::1]")
      : url.protocol !== "https:")
  ) {
    throw new Error("Invalid web authentication origin");
  }
  return url;
}

function readMutationHeaders(
  origin: URL,
  { method, rawHeaders }: RequestEnvelope,
  proxied: boolean,
): { clientIp: string | null } | null {
  if (method !== "POST" || rawHeaders.length % 2 !== 0) return null;
  let hasHost = false;
  let hasOrigin = false;
  let hasFetchSite = false;
  let hasHttps = false;
  let clientIp: string | null = null;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const field = rawHeaders[i]!.toLowerCase();
    const value = rawHeaders[i + 1]!;
    if (field === "host") {
      if (hasHost || value.toLowerCase() !== origin.host) return null;
      hasHost = true;
    } else if (field === "origin") {
      if (hasOrigin || value !== origin.origin) return null;
      hasOrigin = true;
    } else if (field === "sec-fetch-site") {
      if (hasFetchSite || value !== "same-origin") return null;
      hasFetchSite = true;
    } else if (proxied && field === "x-forwarded-proto") {
      if (hasHttps || value !== "https") return null;
      hasHttps = true;
    } else if (proxied && field === "x-forwarded-for") {
      if (clientIp !== null) return null;
      clientIp = specificIp(value);
      if (clientIp === null) return null;
    } else if (
      field === "forwarded" ||
      field === "via" ||
      field === "x-real-ip" ||
      field.startsWith("x-forwarded-")
    ) {
      return null;
    }
  }
  if (!hasHost || !hasOrigin || (proxied && (!hasHttps || clientIp === null))) {
    return null;
  }
  return { clientIp };
}

function specificIp(value: string | undefined): string | null {
  const ip = canonicalIp(value);
  return ip === "0.0.0.0" || ip === "::" ? null : ip;
}

/** Direct admission for browser auth mutations, not authorization or a route.
 * Use Node's raw headers and socket facts, never proxy-derived values. */
export function createWebAuthOriginPolicy(
  options?: Options,
): (request: RequestEnvelope) => boolean {
  if (options === undefined) return () => false;
  const { origin, transport } = options;
  const development = transport === "loopback-development";
  if (!development && transport !== "direct-https") {
    throw new Error("Invalid web authentication origin");
  }
  const url = parseOrigin(origin, development);
  const localAddress = url.hostname === "[::1]" ? "::1" : "127.0.0.1";
  const localPort = Number(url.port || "80");

  return (request): boolean => {
    const { socket } = request;
    if (development) {
      if (
        socket.encrypted === true ||
        socket.localPort !== localPort ||
        socket.localAddress !== localAddress ||
        socket.remoteAddress !== localAddress
      ) {
        return false;
      }
    } else if (socket.encrypted !== true) return false;
    return readMutationHeaders(url, request, false) !== null;
  };
}

/** A single HTTPS edge on explicitly listed peers. The edge must strip
 * inbound forwarding metadata and overwrite the two allowed headers.
 * Return only the normalized client IP, or null before auth dispatch. */
export function createTrustedProxyWebAuthOriginPolicy(
  options: Readonly<{
    origin: string;
    proxyAddresses: readonly string[];
  }>,
): (request: RequestEnvelope) => string | null {
  const origin = parseOrigin(options.origin, false);
  const peers = new Set<string>();
  if (
    !Array.isArray(options.proxyAddresses) ||
    options.proxyAddresses.length < 1 ||
    options.proxyAddresses.length > 32
  ) {
    throw new Error("Invalid web authentication proxy addresses");
  }
  for (const address of options.proxyAddresses) {
    const canonical = specificIp(address);
    if (canonical === null || peers.has(canonical)) {
      throw new Error("Invalid web authentication proxy addresses");
    }
    peers.add(canonical);
  }

  return (request) => {
    const peer = specificIp(request.socket.remoteAddress);
    if (peer === null || !peers.has(peer)) return null;
    return readMutationHeaders(origin, request, true)?.clientIp ?? null;
  };
}
