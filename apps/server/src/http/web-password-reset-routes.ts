import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { createWebPasswordReset } from "../application/web-password-reset.js";
import {
  createTrustedProxyTransportPolicy,
  createTrustedProxyWebAuthOriginPolicy,
} from "./web-auth-origin.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";
import { webPasswordResetPage } from "./web-password-reset-page.js";

const page = "/password-reset",
  api = "/api/v1/password-reset";
const fields = z.strictObject({
  token: z.string(),
  password: z.string(),
  code: z.string(),
});
const headers = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
};
function reply(response: ServerResponse, status: number) {
  if (response.destroyed) return;
  response.writeHead(status, {
    ...headers,
    "Content-Security-Policy":
      "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  });
  response.end();
}

/** The document is neutral; no token or identity enters GET or a session.
 * The exact same-origin trusted HTTPS POST is the only reset mutation. */
export function createWebPasswordResetRoutes(
  edge: Readonly<{ origin: string; proxyAddresses: readonly string[] }>,
  service: ReturnType<typeof createWebPasswordReset>,
) {
  const transport = createTrustedProxyTransportPolicy(edge),
    mutation = createTrustedProxyWebAuthOriginPolicy(edge);
  return async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<boolean> => {
    const target = request.url ?? "";
    if (
      ![page, api].some(
        (path) =>
          target === path ||
          target.startsWith(path + "?") ||
          target.startsWith(path + "/"),
      )
    )
      return false;
    if (!transport(request)) {
      reply(response, 403);
      return true;
    }
    if (target === page && request.method === "GET") {
      response.writeHead(200, {
        ...headers,
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": webPasswordResetPage.policy,
        "Cross-Origin-Opener-Policy": "same-origin",
      });
      response.end(webPasswordResetPage.html);
      return true;
    }
    if (target !== api || request.method !== "POST") {
      reply(response, 404);
      return true;
    }
    const peer = mutation(request);
    if (!peer) {
      reply(response, 403);
      return true;
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    request.once("aborted", abort);
    response.once("close", abort);
    try {
      const body = await readBoundedLocalJson(
        request.rawHeaders,
        request,
        8192,
        fields,
      );
      if (body.kind !== "ok" || request.aborted || response.destroyed) {
        reply(response, 400);
        return true;
      }
      const { token, password, code } = body.value;
      reply(
        response,
        (await service.reset(peer, token, password, code, controller.signal))
          ? 204
          : 400,
      );
      return true;
    } catch {
      reply(response, 400);
      return true;
    } finally {
      request.removeListener("aborted", abort);
      response.removeListener("close", abort);
      controller.abort();
    }
  };
}
