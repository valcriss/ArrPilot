import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type { createLocalEnrollmentAdmission } from "../application/local-enrollment-admission.js";
import type { createLocalTotpEnrollment } from "../application/local-totp-enrollment.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";

export const localEnrollmentBeginPath = "/api/v1/local-enrollment/begin";
export const localEnrollmentConfirmPath = "/api/v1/local-enrollment/confirm";

type Admission = ReturnType<typeof createLocalEnrollmentAdmission>;
type Ceremony = ReturnType<typeof createLocalTotpEnrollment>;
const continuation = z.string().length(43);
const beginFields = z.strictObject({
  continuation,
  email: z.string().max(254),
  password: z.string().max(256),
});
const confirmFields = z.strictObject({
  continuation,
  code: z.string().regex(/^[0-9]{6}$/u),
});

export function writeLocalEnrollmentJson(
  response: ServerResponse,
  data: { continuation: string } | { setupUri: string },
) {
  response
    .writeHead(200, {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
    })
    .end(JSON.stringify(data));
}

/** Called only after the dedicated direct-loopback POST gate. */
export function createLocalEnrollmentRoutes(
  ceremony: Ceremony,
  admission: Admission,
  stop: () => void,
) {
  return async function handle(
    request: IncomingMessage,
    response: ServerResponse,
  ) {
    const begin = request.url === localEnrollmentBeginPath;
    const reply = (status: number) => {
      if (!response.destroyed && !response.headersSent)
        response.writeHead(status).end();
    };
    try {
      const input = await readBoundedLocalJson<
        z.infer<typeof beginFields> | z.infer<typeof confirmFields>
      >(request.rawHeaders, request, 4096, begin ? beginFields : confirmFields);
      if (input.kind !== "ok") {
        reply(
          input.kind === "too_large"
            ? 413
            : input.kind === "unsupported_media"
              ? 415
              : 400,
        );
        return;
      }
      if (response.destroyed) return;
      const reservation = admission.resume(input.value.continuation);
      if (reservation === null) {
        reply(403);
        return;
      }
      response.once("close", () => {
        if (!response.writableFinished) stop();
      });

      if ("email" in input.value) {
        const uri = await ceremony.begin(
          input.value.email,
          input.value.password,
        );
        if (response.destroyed) return;
        if (uri !== null && admission.authorizes(reservation)) {
          writeLocalEnrollmentJson(response, { setupUri: uri });
          return;
        }
        reply(403);
        return;
      }

      if (await ceremony.confirm(input.value.code)) {
        admission.finish(reservation);
        // Wait until the response is flushed before destroying remaining sockets.
        response.once("finish", stop);
        if (response.destroyed) stop();
        else reply(204);
        return;
      }
      reply(403);
    } catch {
      response.once("finish", stop);
      if (response.destroyed) stop();
      else reply(503);
    }
  };
}
