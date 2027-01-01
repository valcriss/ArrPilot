import type { IncomingMessage, ServerResponse } from "node:http";
import type { KeyObject } from "node:crypto";
import { z } from "zod";
import type { createWebInvitationEnrollment } from "../application/web-invitation-enrollment.js";
import {
  createTrustedProxyTransportPolicy,
  createTrustedProxyWebAuthOriginPolicy,
} from "./web-auth-origin.js";
import { createWebAuthCookies } from "./web-auth-cookies.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";
import { webInvitationPage } from "./web-invitation-page.js";

const page = "/invitation";
const api = "/api/v1/invitation/";
const paths = ["begin", "password", "confirm", "cancel"] as const;
const tokenBody = z.strictObject({ token: z.string() });
const passwordBody = z.strictObject({
  password: z.string(),
  withoutMfa: z.boolean().optional(),
});
const codeBody = z.strictObject({ code: z.string() });
const cancelBody = z.strictObject({});

type Enrollment = ReturnType<typeof createWebInvitationEnrollment>;

function reply(
  response: ServerResponse,
  status: number,
  cookie?: string,
  value?: object,
) {
  response.statusCode = status;
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Pragma", "no-cache");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  if (cookie) response.setHeader("Set-Cookie", cookie);
  if (value) {
    response.setHeader("Content-Type", "application/json; charset=utf-8");
    response.end(JSON.stringify(value));
  } else response.end();
}

/** Separate from login, source routes and OAuth; only the neutral document
 * accepts a cross-site navigation. Every mutation is the same trusted edge
 * and exact origin, with a separate cookie bound to the installation. */
export function createWebInvitationRoutes(
  edge: Readonly<{
    origin: string;
    proxyAddresses: readonly string[];
    cookieBindingKey: KeyObject;
  }>,
  enrollment: Enrollment,
) {
  const transport = createTrustedProxyTransportPolicy(edge);
  const mutation = createTrustedProxyWebAuthOriginPolicy(edge);
  const cookies = createWebAuthCookies("production", edge.cookieBindingKey);
  const expire = () => cookies.expire("invitation");
  return async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<boolean> => {
    const target = request.url ?? "";
    if (
      target !== page &&
      !target.startsWith(page + "?") &&
      !target.startsWith(page + "/") &&
      target !== api.slice(0, -1) &&
      !target.startsWith(api)
    )
      return false;
    if (!transport(request)) {
      reply(response, 403);
      return true;
    }
    if (target === page && request.method === "GET") {
      response.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        Pragma: "no-cache",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": webInvitationPage.policy,
        "Cross-Origin-Opener-Policy": "same-origin",
      });
      response.end(webInvitationPage.html);
      return true;
    }
    const step = paths.find((value) => target === api + value);
    if (!step || request.method !== "POST") {
      reply(response, 404);
      return true;
    }
    const peer = mutation(request);
    if (!peer) {
      reply(response, 403);
      return true;
    }
    const challenge = cookies.read("invitation", request.rawHeaders);
    try {
      if (step === "begin") {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          1024,
          tokenBody,
        );
        if (body.kind !== "ok") {
          reply(response, 400, expire());
          return true;
        }
        if (challenge) await enrollment.cancel(peer, challenge);
        const admitted = await enrollment.begin(peer, body.value.token);
        if (!admitted) {
          reply(response, 400, expire());
          return true;
        }
        if (request.aborted || response.destroyed) {
          await enrollment.cancel(peer, admitted.challenge);
          return true;
        }
        reply(
          response,
          200,
          cookies.set("invitation", admitted.challenge, 120),
          {
            email: admitted.email,
            role: admitted.role,
            ...(admitted.canSkipFactor ? { canSkipFactor: true } : {}),
          },
        );
        return true;
      }
      if (!challenge && step !== "cancel") {
        reply(response, 400, expire());
        return true;
      }
      if (step === "password") {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          8192,
          passwordBody,
        );
        if (body.kind !== "ok") {
          if (challenge) await enrollment.cancel(peer, challenge);
          reply(response, 400, expire());
          return true;
        }
        const result = await enrollment.stage(
          peer,
          challenge,
          body.value.password,
          body.value.withoutMfa ?? false,
        );
        if (!result) {
          reply(response, 400, expire());
          return true;
        }
        if (request.aborted || response.destroyed) {
          await enrollment.cancel(peer, challenge);
          return true;
        }
        reply(
          response,
          200,
          "completed" in result && result.completed ? expire() : undefined,
          result,
        );
        return true;
      }
      if (step === "confirm") {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          1024,
          codeBody,
        );
        if (body.kind !== "ok") {
          if (challenge) await enrollment.cancel(peer, challenge);
          reply(response, 400, expire());
          return true;
        }
        if (request.aborted || response.destroyed) {
          await enrollment.cancel(peer, challenge);
          return true;
        }
        reply(
          response,
          (await enrollment.confirm(peer, challenge, body.value.code))
            ? 204
            : 400,
          expire(),
        );
        return true;
      }
      const body = await readBoundedLocalJson(
        request.rawHeaders,
        request,
        64,
        cancelBody,
      );
      if (body.kind !== "ok") {
        reply(response, 400, expire());
        return true;
      }
      await enrollment.cancel(peer, challenge);
      reply(response, 204, expire());
      return true;
    } catch {
      if (challenge) await enrollment.cancel(peer, challenge);
      if (!response.headersSent && !response.destroyed)
        reply(response, 400, expire());
      else if (!response.destroyed) response.destroy();
      return true;
    }
  };
}
