import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import {
  demoLibraryPath,
  demoLibraryWorksPath,
  type DemoWorksResult,
  demoLibrarySearchPath,
  demoMoviesPath,
  queryDemoLibrary,
  type DemoLibraryResult,
} from "@arrpilot/core";
import { demoLibraryQuerySchema } from "./demo-library-query-schema.js";
import type { createPrivateWebLogin } from "../application/private-web-login.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";
import {
  localWebLoginPage,
  localWebLoginPagePolicy,
} from "./local-web-login-page.js";
import { createWebAuthCookies } from "./web-auth-cookies.js";
import { createWebAuthOriginPolicy } from "./web-auth-origin.js";

type Login = Pick<
  ReturnType<typeof createPrivateWebLogin>,
  "beginBrowser" | "completeBrowser" | "cancelBrowser"
>;

const start = "/api/v1/demo/login/password";
const confirm = "/api/v1/demo/login/totp";
const status = "/api/v1/demo/session";
export const localDemoSeriesPath = "/api/v1/demo/series";
const passwordInput = z.strictObject({
  email: z.string().max(254),
  password: z.string().max(256),
});
const totpInput = z.strictObject({ code: z.string().regex(/^[0-9]{6}$/u) });
const cookies = createWebAuthCookies("loopback-development");
const maxBody = 4096;
const security = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

function reply(
  response: ServerResponse,
  statusCode: number,
  cookieFields?: string | readonly string[],
  data?: unknown,
) {
  if (response.destroyed || response.headersSent) return;
  response
    .writeHead(statusCode, {
      ...security,
      Connection: "close",
      ...(cookieFields === undefined
        ? {}
        : {
            "Set-Cookie":
              typeof cookieFields === "string"
                ? cookieFields
                : [...cookieFields],
          }),
      ...(data === undefined
        ? {}
        : { "Content-Type": "application/json; charset=utf-8" }),
    })
    .end(data === undefined ? undefined : JSON.stringify(data));
}

function originForRead(request: IncomingMessage, authority: string): boolean {
  if (request.rawHeaders.length % 2 !== 0) return false;
  let found = false;
  for (let i = 0; i < request.rawHeaders.length; i += 2) {
    const name = request.rawHeaders[i]!.toLowerCase();
    const value = request.rawHeaders[i + 1]!;
    if (name === "host") {
      if (found || value !== authority) return false;
      found = true;
    } else if (
      name === "forwarded" ||
      name === "via" ||
      name === "x-real-ip" ||
      name.startsWith("x-forwarded-") ||
      (name === "sec-fetch-site" && value !== "same-origin" && value !== "none")
    )
      return false;
  }
  return found;
}

function demoLibrarySearch(rawQuery: string, snapshot: DemoLibraryResult) {
  if (rawQuery.length > 2400) return null;
  const values = new URLSearchParams(rawQuery);
  const known = ["kind", "source", "title", "after", "limit"] as const;
  for (const [key] of values) {
    if (
      !known.some((expected) => key === expected) ||
      values.getAll(key).length !== 1
    )
      return null;
  }
  const input = {
    kind: values.get("kind"),
    source: values.get("source") ?? undefined,
    title: values.get("title") ?? undefined,
    after: values.get("after") ?? undefined,
    limit: values.get("limit"),
  };
  if (input.limit !== null && !/^[1-9][0-9]{0,2}$/.test(input.limit))
    return null;
  const parsed = demoLibraryQuerySchema.safeParse({
    ...input,
    limit: input.limit === null ? undefined : Number(input.limit),
  });
  if (!parsed.success) return null;
  const { kind, source, title, after, limit } = parsed.data;
  return queryDemoLibrary(snapshot, {
    kind,
    ...(source === undefined ? {} : { source }),
    ...(title === undefined ? {} : { title }),
    ...(after === undefined ? {} : { after }),
    ...(limit === undefined ? {} : { limit }),
  });
}

/** Opt-in IPv4 loopback fixture routes only. Never mount on normal startup. */
export function createLocalWebLoginRoutes(
  options: Readonly<{
    port: number;
    login: Login;
    resolveSession: (token: string) => Promise<{ userId: string } | null>;
    readSeries?: (userId: string) => unknown;
    readMovies?: (userId: string) => unknown;
    readLibrary?: (
      userId: string,
    ) => DemoLibraryResult | null | Promise<DemoLibraryResult | null>;
    readWorks?: (
      userId: string,
    ) => DemoWorksResult | null | Promise<DemoWorksResult | null>;
    page?: Readonly<{
      html: string;
      assets: ReadonlyMap<
        string,
        Readonly<{ contentType: string; body: Uint8Array }>
      >;
    }>;
  }>,
) {
  const {
    port,
    login,
    resolveSession,
    readSeries,
    readMovies,
    readLibrary,
    readWorks,
    page,
  } = options;
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid demo port");
  const authority = "127.0.0.1:" + port;
  const allowsMutation = createWebAuthOriginPolicy({
    origin: "http://" + authority,
    transport: "loopback-development",
  });

  return async (request: IncomingMessage, response: ServerResponse) => {
    const socket = request.socket;
    if (
      socket.localAddress !== "127.0.0.1" ||
      socket.remoteAddress !== "127.0.0.1" ||
      socket.localPort !== port ||
      !originForRead(request, authority)
    )
      return reply(response, 403);

    if (request.method === "GET" && request.url === "/login") {
      return response
        .writeHead(200, {
          ...security,
          Connection: "close",
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": localWebLoginPagePolicy,
        })
        .end(localWebLoginPage);
    }

    try {
      if (request.method === "GET" && page !== undefined) {
        const path = request.url ?? "";
        const asset = page.assets.get(path);
        // Static build artifacts contain no fixture data. Serving them without
        // a DB lookup also lets browsers load CSS and JS concurrently.
        if (asset !== undefined) {
          return response
            .writeHead(200, {
              ...security,
              Connection: "close",
              "Content-Type": asset.contentType,
            })
            .end(asset.body);
        }
        if (path === "/") {
          const token = cookies.read("session", request.rawHeaders);
          if (token === null || (await resolveSession(token)) === null) {
            return response
              .writeHead(303, {
                ...security,
                Location: "/login",
                Connection: "close",
              })
              .end();
          }
          return response
            .writeHead(200, {
              ...security,
              Connection: "close",
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
            })
            .end(page.html);
        }
      }
      if (
        request.method === "GET" &&
        (request.url === demoLibrarySearchPath ||
          request.url?.startsWith(demoLibrarySearchPath + "?"))
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        const library = await readLibrary?.(session.userId);
        if (library == null) return reply(response, 404);
        const result = demoLibrarySearch(
          request.url.slice(demoLibrarySearchPath.length + 1),
          library,
        );
        return result === null
          ? reply(response, 400)
          : reply(response, 200, undefined, result);
      }
      if (
        request.method === "GET" &&
        (request.url === status ||
          request.url === localDemoSeriesPath ||
          request.url === demoMoviesPath ||
          request.url === demoLibraryPath ||
          request.url === demoLibraryWorksPath)
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (request.url !== status) {
          const reader =
            request.url === localDemoSeriesPath
              ? readSeries
              : request.url === demoMoviesPath
                ? readMovies
                : request.url === demoLibraryWorksPath
                  ? readWorks
                  : readLibrary;
          const data = await reader?.(session.userId);
          return data == null
            ? reply(response, 404)
            : reply(response, 200, undefined, data);
        }
        return reply(response, 204);
      }
      if (
        request.method !== "POST" ||
        (request.url !== start && request.url !== confirm)
      )
        return reply(response, 404);
      if (!allowsMutation(request)) return reply(response, 403);

      if (request.url === start) {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          passwordInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const old = cookies.read("challenge", request.rawHeaders);
        if (old !== null) await login.cancelBrowser(old);
        const challenge = await login.beginBrowser({
          peerIp: "127.0.0.1",
          ...body.value,
        });
        if (challenge === null)
          return reply(response, 401, cookies.expire("challenge"));
        if (response.destroyed)
          return void (await login.cancelBrowser(challenge.token));
        return reply(
          response,
          204,
          cookies.set("challenge", challenge.token, challenge.remainingSeconds),
        );
      }

      const token = cookies.read("challenge", request.rawHeaders);
      if (token === null) return reply(response, 401);
      const body = await readBoundedLocalJson(
        request.rawHeaders,
        request,
        maxBody,
        totpInput,
      );
      if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
      if (response.destroyed) return;
      const session = await login.completeBrowser(
        "127.0.0.1",
        token,
        body.value.code,
      );
      if (session === null) return reply(response, 401);
      // The demo cookie is deliberately shorter than server-side absolute expiry.
      return reply(response, 204, cookies.promote(session.token, 900));
    } catch {
      return reply(response, 503);
    }
  };
}

function bodyStatus(
  reason: "invalid" | "too_large" | "unsupported_media",
): number {
  return reason === "too_large"
    ? 413
    : reason === "unsupported_media"
      ? 415
      : 400;
}
