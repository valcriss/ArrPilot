import {
  registerProxyReadConsent,
  type ProxyReadConsent,
} from "./proxy-read-consent.js";
import type { KeyObject } from "node:crypto";
import { demoLibraryPath, type DemoLibraryResult } from "@arrpilot/core";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { Buffer } from "node:buffer";
import type { loadLocalWebPreviewBundle } from "../infrastructure/local-web-preview-bundle.js";
import { proxyWebLoginPage } from "./local-web-login-page.js";
import type { createPrivateWebLogin } from "../application/private-web-login.js";
import { createWebBrowserAdmission } from "./web-browser-admission.js";
import { createTrustedProxyWebAuthOriginPolicy } from "./web-auth-origin.js";

export type ProxyBrowserSession = Readonly<{
  /** For the admitted persistent service. Rehearsals omit the binding key. */
  cookieBindingKey?: KeyObject;
  readConsent?: ProxyReadConsent;
  login: Pick<
    ReturnType<typeof createPrivateWebLogin>,
    "beginBrowser" | "completeBrowser" | "cancelBrowser"
  >;
  resolveSession: (token: string) => Promise<{ userId: string } | null>;
  revokeSession?: (token: string, userId: string) => Promise<boolean>;
  /** Private rehearsal only; the reader determines fresh scope for the verified actor. */
  readLibrary?: (actor: string) => Promise<DemoLibraryResult | null>;
  page?: Awaited<ReturnType<typeof loadLocalWebPreviewBundle>>;
}>;

const passwordInput = z.strictObject({
  email: z.string().max(254),
  password: z.string().max(256),
});
const totpInput = z.strictObject({ code: z.string().regex(/^[0-9]{6}$/u) });

const privateReply = (reply: FastifyReply) =>
  reply
    .header("Cache-Control", "no-store")
    .header("Referrer-Policy", "no-referrer")
    .header("X-Content-Type-Options", "nosniff")
    .header("Cross-Origin-Resource-Policy", "same-origin");

const bundlePolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const bundleMarker = "data-packaged-preview";

export function registerProxyBrowserSession(
  app: FastifyInstance,
  options: Parameters<typeof createTrustedProxyWebAuthOriginPolicy>[0],
  {
    login,
    resolveSession,
    readLibrary,
    page,
    cookieBindingKey,
    readConsent,
    revokeSession,
  }: ProxyBrowserSession,
) {
  const markers = page?.html.split(bundleMarker).length;
  if (page && (!readLibrary || markers !== 2))
    throw new Error(
      "The proxy page requires a packaged bundle and read-only catalogue.",
    );
  const transport = createWebBrowserAdmission({
    kind: "trusted-https-edge",
    ...options,
    ...(cookieBindingKey === undefined ? {} : { cookieBindingKey }),
  });
  const { cookies } = transport;
  if (readConsent) {
    if (!cookieBindingKey)
      throw new Error("Read consent requires bound browser cookies");
    registerProxyReadConsent(app, transport, resolveSession, readConsent);
  }

  const read = {
    onRequest(request: FastifyRequest, reply: FastifyReply, done: () => void) {
      if (!transport.admitsRequest(request.raw)) {
        void privateReply(reply).code(403).send();
        return;
      }
      done();
    },
  };
  const clients = new WeakMap<FastifyRequest, string>();
  const mutation = {
    bodyLimit: 4096,
    onRequest(request: FastifyRequest, reply: FastifyReply, done: () => void) {
      const client = transport.mutationClient(request.raw);
      if (client === null) {
        void privateReply(reply).code(403).send();
        return;
      }
      clients.set(request, client);
      done();
    },
  };
  app.post("/api/v1/session/password", mutation, async (request, reply) => {
    const client = clients.get(request);
    if (!client) return privateReply(reply).code(403).send();
    const input = passwordInput.safeParse(request.body);
    if (!input.success) return privateReply(reply).code(400).send();
    const existing = cookies.read("challenge", request.raw.rawHeaders);
    if (existing !== null) await login.cancelBrowser(existing);
    const challenge = await login.beginBrowser({
      peerIp: client,
      ...input.data,
    });
    if (challenge === null)
      return privateReply(reply)
        .header("Set-Cookie", cookies.expire("challenge"))
        .code(401)
        .send();
    if (reply.raw.destroyed) {
      await login.cancelBrowser(challenge.token);
      return;
    }
    return privateReply(reply)
      .header(
        "Set-Cookie",
        cookies.set("challenge", challenge.token, challenge.remainingSeconds),
      )
      .code(204)
      .send();
  });
  app.post("/api/v1/session/totp", mutation, async (request, reply) => {
    const client = clients.get(request);
    if (!client) return privateReply(reply).code(403).send();
    const challenge = cookies.read("challenge", request.raw.rawHeaders);
    if (challenge === null) return privateReply(reply).code(401).send();
    const input = totpInput.safeParse(request.body);
    if (!input.success) return privateReply(reply).code(400).send();
    const session = await login.completeBrowser(
      client,
      challenge,
      input.data.code,
    );
    if (session === null) return privateReply(reply).code(401).send();
    return privateReply(reply)
      .header("Set-Cookie", [...cookies.promote(session.token, 900)])
      .code(204)
      .send();
  });
  if (revokeSession) {
    if (!cookieBindingKey)
      throw new Error("Persistent logout requires bound browser cookies");
    app.post("/api/v1/session/logout", mutation, async (request, reply) => {
      privateReply(reply);
      if (
        request.body !== undefined &&
        !z.strictObject({}).safeParse(request.body).success
      )
        return reply.code(400).send();
      const token = cookies.read("session", request.raw.rawHeaders);
      const session = token === null ? null : await resolveSession(token);
      if (
        session &&
        token !== null &&
        !(await revokeSession(token, session.userId))
      )
        return reply.code(503).send();
      return reply
        .header("Set-Cookie", [
          cookies.expire("session"),
          cookies.expire("challenge"),
        ])
        .code(204)
        .send();
    });
  }
  const authenticate = (request: FastifyRequest) => {
    const token = cookies.read("session", request.raw.rawHeaders);
    return token === null ? null : resolveSession(token);
  };
  if (page) {
    const html = page.html.replace(bundleMarker, "data-proxy-library-preview");
    app.get("/login", read, async (_request, reply) =>
      privateReply(reply)
        .header("Content-Security-Policy", proxyWebLoginPage.policy)
        .type("text/html; charset=utf-8")
        .send(proxyWebLoginPage.html),
    );
    app.get("/", read, async (request, reply) => {
      privateReply(reply).header("Vary", "Cookie");
      if ((await authenticate(request)) === null)
        return reply.code(303).header("Location", "/login").send();
      return reply
        .header("Content-Security-Policy", bundlePolicy)
        .type("text/html; charset=utf-8")
        .send(html);
    });
    app.get("/assets/*", read, async (request, reply) => {
      const asset = page.assets.get(request.raw.url ?? "");
      if (asset === undefined) return privateReply(reply).code(404).send();
      return privateReply(reply)
        .type(asset.contentType)
        .send(Buffer.from(asset.body));
    });
  }
  app.get("/api/v1/session", read, async (request, reply) => {
    const session = await authenticate(request);
    return privateReply(reply)
      .code(session === null ? 401 : 204)
      .send();
  });
  if (readLibrary)
    app.get(demoLibraryPath, read, async (request, reply) => {
      privateReply(reply).header("Vary", "Cookie");
      const session = await authenticate(request);
      if (session === null) return reply.code(401).send();
      const library = await readLibrary(session.userId);
      if ((await authenticate(request))?.userId !== session.userId)
        return reply.code(401).send();
      return library === null ? reply.code(404).send() : reply.send(library);
    });
}
