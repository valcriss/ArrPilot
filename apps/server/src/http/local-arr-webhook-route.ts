import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { createArrWebhookHints } from "../application/arr-webhook-hints.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";
const path =
  /^\/arrpilot\/webhook\/arr\/(arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/u;
export const arrWebhookPrefix = "/arrpilot/webhook/arr/";
const header = "x-arrpilot-webhook-secret";
const json = z.record(z.string(), z.unknown());
/** This route is deliberately separate from browser sessions and proxy trust.
 * Only direct loopback requests at the exact authority can enter local trials. */
export function createLocalArrWebhookRoute(
  port: number,
  hints: Pick<
    ReturnType<typeof createArrWebhookHints>,
    "authenticate" | "accept"
  >,
  clock = () => performance.now(),
) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("WEBHOOK_PORT");
  let window = clock(),
    requests = 0,
    active = 0;
  return async (request: IncomingMessage, response: ServerResponse) => {
    function finish(status: number) {
      if (!response.destroyed && !response.writableEnded)
        response
          .writeHead(status, {
            "cache-control": "no-store",
            connection: "close",
            "x-content-type-options": "nosniff",
          })
          .end();
    }
    if (
      request.socket.remoteAddress !== "127.0.0.1" ||
      request.headers.host !== `127.0.0.1:${port}`
    ) {
      finish(403);
      return;
    }
    const match = path.exec(request.url ?? "");
    if (request.method !== "POST" || !match) {
      finish(404);
      return;
    }
    const tick = clock();
    if (!Number.isFinite(tick) || tick < window) {
      finish(503);
      return;
    }
    if (tick - window >= 60000) {
      window = tick;
      requests = 0;
    }
    if (++requests > 120 || active >= 16) {
      finish(429);
      return;
    }
    const fields = request.rawHeaders;
    let secret: string | undefined,
      hosts = 0;
    for (let i = 0; i < fields.length; i += 2) {
      const name = fields[i]!.toLowerCase();
      if (name === "host") hosts++;
      if (
        name === "forwarded" ||
        name.startsWith("x-forwarded-") ||
        name === "authorization" ||
        name === "cookie"
      ) {
        finish(403);
        return;
      }
      if (name === header) {
        if (secret !== undefined) {
          finish(401);
          return;
        }
        secret = fields[i + 1];
      }
    }
    const source = match[1]!;
    if (hosts !== 1 || !hints.authenticate(source, secret)) {
      finish(401);
      return;
    }
    active++;
    let readStatus: number | undefined;
    const timer = setTimeout(() => request.destroy(), 5000);
    timer.unref();
    try {
      const result = await hints.accept(source, secret, async () => {
        const body = await readBoundedLocalJson(
          fields,
          request,
          64 * 1024,
          json,
        );
        if (body.kind !== "ok") {
          readStatus =
            body.kind === "too_large"
              ? 413
              : body.kind === "unsupported_media"
                ? 415
                : 400;
          throw Error("WEBHOOK_BODY");
        }
        return body.value;
      });
      const status = {
        accepted: 202,
        duplicate: 204,
        test: 204,
        denied: 401,
        invalid: readStatus ?? 400,
        limited: 429,
        unavailable: 503,
      }[result];
      finish(status);
    } catch {
      finish(503);
    } finally {
      clearTimeout(timer);
      active--;
    }
  };
}
