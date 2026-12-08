type LocalListener = Readonly<{
  host: "127.0.0.1" | "::1";
  port: number;
}>;

type RequestEnvelope = Readonly<{
  method: string | undefined;
  socket: Readonly<{
    localAddress?: string | undefined;
    localPort?: number | undefined;
    remoteAddress?: string | undefined;
  }>;
  rawHeaders: readonly string[];
}>;

/**
 * For a credential POST on a dedicated, unproxied bootstrap listener only.
 * Call with the actual listener address and the raw Node request, never
 * Fastify's proxy-derived ip, hostname, protocol, or normalized headers.
 * This is not authorization: the one-time token is still required.
 */
export function createLocalBootstrapAdmission(
  listener?: LocalListener,
): (request: RequestEnvelope) => boolean {
  if (listener === undefined) return () => false;
  const { host, port } = listener;
  if (
    (host !== "127.0.0.1" && host !== "::1") ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65_535
  ) {
    throw new Error("Bootstrap listener must use a concrete loopback address");
  }

  const loopback = host === "::1" ? "[::1]" : host;
  const authority = port === 80 ? loopback : `${loopback}:${port}`;
  const expectedOrigin = `http://${authority}`;

  return ({ method, socket, rawHeaders }: RequestEnvelope) => {
    if (
      method !== "POST" ||
      socket.localAddress !== host ||
      socket.localPort !== port ||
      socket.remoteAddress !== host ||
      rawHeaders.length % 2 !== 0
    ) {
      return false;
    }

    let seenHost = false;
    let seenOrigin = false;
    let seenFetchSite = false;
    // Inspect the wire entries: normalized headers may silently discard
    // duplicates. Never give forwarded metadata any authority.
    for (let i = 0; i < rawHeaders.length; i += 2) {
      const field = rawHeaders[i]!.toLowerCase();
      const value = rawHeaders[i + 1];
      if (field === "host") {
        if (seenHost || value !== authority) return false;
        seenHost = true;
      } else if (field === "origin") {
        if (seenOrigin || value !== expectedOrigin) return false;
        seenOrigin = true;
      } else if (field === "sec-fetch-site") {
        if (seenFetchSite || value !== "same-origin") return false;
        seenFetchSite = true;
      } else if (
        field === "forwarded" ||
        field === "via" ||
        field === "x-real-ip" ||
        field.startsWith("x-forwarded-")
      ) {
        return false;
      }
    }
    return seenHost && seenOrigin;
  };
}
