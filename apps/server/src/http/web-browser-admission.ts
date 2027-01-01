import type { KeyObject } from "node:crypto";
import { createWebAuthCookies } from "./web-auth-cookies.js";
import {
  createTrustedProxyTransportPolicy,
  createTrustedProxyWebAuthOriginPolicy,
  createWebAuthOriginPolicy,
} from "./web-auth-origin.js";

type BrowserRequest = Parameters<
  ReturnType<typeof createTrustedProxyTransportPolicy>
>[0] & { url?: string | undefined };
type BrowserAdmissionOptions =
  | Readonly<{
      kind: "loopback";
      port: number;
      privateLoginNavigation?: boolean;
    }>
  | Readonly<{
      kind: "trusted-https-edge";
      origin: string;
      proxyAddresses: readonly string[];
      cookieBindingKey?: KeyObject;
      extendedSessions?: boolean;
    }>;

function browserHeaders(request: BrowserRequest) {
  const values = new Map<string, string>();
  const relevant = new Set([
    "origin",
    "sec-fetch-site",
    "sec-fetch-mode",
    "sec-fetch-dest",
    "sec-fetch-user",
  ]);
  if (request.rawHeaders.length % 2 !== 0) return null;
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i]!.toLowerCase();
    if (!relevant.has(name)) continue;
    if (values.has(name)) return null;
    values.set(name, request.rawHeaders[i + 1]!);
  }
  return values;
}

function allowsBrowserSite(
  request: BrowserRequest,
  permitLoginNavigation: boolean,
  origin?: string,
) {
  const headers = browserHeaders(request);
  if (!headers) return false;
  const requestOrigin = headers.get("origin");
  if (origin && requestOrigin !== undefined && requestOrigin !== origin)
    return false;
  const site = headers.get("sec-fetch-site");
  if (site === undefined || site === "same-origin" || site === "none")
    return true;
  // An external OAuth client may lead the user to the login page, not to an
  // API or an arbitrary protected page. No POST or authenticated read opens.
  return (
    permitLoginNavigation &&
    request.method === "GET" &&
    request.url === "/login" &&
    site === "cross-site" &&
    headers.get("sec-fetch-mode") === "navigate" &&
    headers.get("sec-fetch-dest") === "document" &&
    headers.get("sec-fetch-user") === "?1"
  );
}

function directLoopbackRequest(
  request: BrowserRequest,
  port: number,
  authority: string,
) {
  const { socket, rawHeaders } = request;
  if (
    socket.encrypted === true ||
    socket.localAddress !== "127.0.0.1" ||
    socket.remoteAddress !== "127.0.0.1" ||
    socket.localPort !== port ||
    rawHeaders.length % 2 !== 0
  )
    return false;
  let found = false;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    const name = rawHeaders[i]!.toLowerCase();
    const value = rawHeaders[i + 1]!;
    if (name === "host") {
      if (found || value !== authority) return false;
      found = true;
    } else if (
      name === "forwarded" ||
      name === "via" ||
      name === "x-real-ip" ||
      name.startsWith("x-forwarded-")
    )
      return false;
  }
  return found;
}

/** Browser route transport only. Authorization, CSRF capability checks and
 * session revalidation still belong to each route. No server/listener is
 * created, and the trusted edge option never changes the loopback mode. */
export function createWebBrowserAdmission(options: BrowserAdmissionOptions) {
  if (options.kind === "loopback") {
    const port = options.port;
    const privateLoginNavigation = options.privateLoginNavigation === true;
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new Error("Invalid demo port");
    const authority =
      (privateLoginNavigation ? "localhost:" : "127.0.0.1:") + port;
    const origin = "http://" + authority;
    const allowMutation = createWebAuthOriginPolicy({
      origin,
      transport: privateLoginNavigation
        ? "loopback-private-web"
        : "loopback-development",
    });
    function admitsRequest(request: BrowserRequest) {
      return (
        directLoopbackRequest(request, port, authority) &&
        allowsBrowserSite(request, privateLoginNavigation)
      );
    }
    return Object.freeze({
      origin,
      cookies: createWebAuthCookies("loopback-development"),
      admitsRequest,
      mutationClient: (request: BrowserRequest) =>
        admitsRequest(request) && allowMutation(request) ? "127.0.0.1" : null,
    });
  }
  if (options.kind !== "trusted-https-edge")
    throw new Error("Invalid browser admission mode");
  const origin = options.origin;
  const acceptsTransport = createTrustedProxyTransportPolicy(options);
  const mutationClient = createTrustedProxyWebAuthOriginPolicy(options);
  function admitsRequest(request: BrowserRequest) {
    return (
      acceptsTransport(request) && allowsBrowserSite(request, true, origin)
    );
  }
  return Object.freeze({
    origin,
    cookies: createWebAuthCookies(
      "production",
      options.cookieBindingKey,
      options.extendedSessions ?? false,
    ),
    admitsRequest,
    mutationClient: (request: BrowserRequest) =>
      admitsRequest(request) ? mutationClient(request) : null,
  });
}
