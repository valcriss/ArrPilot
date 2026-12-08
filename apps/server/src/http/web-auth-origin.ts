type Options = Readonly<{
  origin: string;
  transport: "direct-https" | "loopback-development";
}>;

type RequestEnvelope = Readonly<{
  method: string | undefined;
  rawHeaders: readonly string[];
  socket: Readonly<{
    encrypted?: boolean;
    localAddress?: string | undefined;
    localPort?: number | undefined;
    remoteAddress?: string | undefined;
  }>;
}>;

/**
 * Admission for browser auth mutations, not authorization or a route.
 * Use Node's raw headers and socket facts. Never populate these fields from
 * proxy-derived values. A future proxy adapter must independently verify its
 * immediate peer and forwarded metadata before configuring auth exposure.
 */
export function createWebAuthOriginPolicy(
  options?: Options,
): (request: RequestEnvelope) => boolean {
  if (options === undefined) return () => false;
  const { origin, transport } = options;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error("Invalid web authentication origin");
  }
  const development = transport === "loopback-development";
  const host = url.hostname;
  const localHost = host === "127.0.0.1" || host === "[::1]";
  if (
    origin !== url.origin ||
    !host ||
    host.endsWith(".") ||
    (development
      ? url.protocol !== "http:" || !localHost
      : transport !== "direct-https" || url.protocol !== "https:")
  ) {
    throw new Error("Invalid web authentication origin");
  }
  const authority = url.host;
  const localAddress = host === "[::1]" ? "::1" : "127.0.0.1";
  const localPort = Number(url.port || "80");

  return ({ method, rawHeaders, socket }: RequestEnvelope): boolean => {
    if (method !== "POST" || rawHeaders.length % 2 !== 0) return false;
    if (development) {
      if (
        socket.encrypted === true ||
        socket.localPort !== localPort ||
        socket.localAddress !== localAddress ||
        socket.remoteAddress !== localAddress
      )
        return false;
    } else if (socket.encrypted !== true) return false;

    let hasHost = false;
    let hasOrigin = false;
    let hasFetchSite = false;
    for (let i = 0; i < rawHeaders.length; i += 2) {
      const field = rawHeaders[i]!.toLowerCase();
      const value = rawHeaders[i + 1]!;
      if (field === "host") {
        if (hasHost || value.toLowerCase() !== authority) return false;
        hasHost = true;
      } else if (field === "origin") {
        if (hasOrigin || value !== origin) return false;
        hasOrigin = true;
      } else if (field === "sec-fetch-site") {
        if (hasFetchSite || value !== "same-origin") return false;
        hasFetchSite = true;
      } else if (
        field === "forwarded" ||
        field === "via" ||
        field === "x-real-ip" ||
        field.startsWith("x-forwarded-")
      ) {
        // This policy provides no trusted proxy mode.
        return false;
      }
    }
    return hasHost && hasOrigin;
  };
}
