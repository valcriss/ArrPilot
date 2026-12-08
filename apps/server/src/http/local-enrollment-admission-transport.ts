import { clearTimeout, setTimeout } from "node:timers";
import { z } from "zod";
import {
  createLocalEnrollmentAdmission,
  localEnrollmentAdmissionLifetimeMs,
} from "../application/local-enrollment-admission.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";
import { startLocalBootstrapTransport } from "./local-bootstrap-transport.js";

export const localEnrollmentAdmissionPath = "/api/v1/local-enrollment/admit";
const bodyFields = z.strictObject({ code: z.string() });
type Admission = NonNullable<
  ReturnType<ReturnType<typeof createLocalEnrollmentAdmission>["claim"]>
>;

/**
 * An internal, short-lived host listener with no public-server registration.
 * The caller must pass the code to a verified interactive terminal only.
 * A reservation cannot enroll an account or establish a browser session.
 */
export async function startLocalEnrollmentAdmissionTransport(
  onReserved: (reservation: Admission) => void | Promise<void>,
  expiresInMs = localEnrollmentAdmissionLifetimeMs,
  monotonicNow?: () => number,
) {
  if (
    !Number.isSafeInteger(expiresInMs) ||
    expiresInMs < 1 ||
    expiresInMs > localEnrollmentAdmissionLifetimeMs
  ) {
    throw new RangeError("Invalid local enrollment lifetime");
  }
  const admission = createLocalEnrollmentAdmission(monotonicNow);
  try {
    const transport = await startLocalBootstrapTransport(
      { host: "127.0.0.1", port: 0 },
      async (request, response) => {
        if (request.url !== localEnrollmentAdmissionPath) {
          response.writeHead(404).end();
          return;
        }
        response.setHeader("Referrer-Policy", "no-referrer");
        const reply = (status: number) => {
          if (!response.destroyed && !response.headersSent) {
            response.writeHead(status).end();
          }
        };
        try {
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            512,
            bodyFields,
          );
          if (input.kind !== "ok") {
            const status =
              input.kind === "too_large"
                ? 413
                : input.kind === "unsupported_media"
                  ? 415
                  : 400;
            reply(status);
            return;
          }
          if (response.destroyed) return;
          const reservation = admission.claim(input.value.code);
          if (reservation === null) {
            reply(403);
            return;
          }
          response.once("close", () => {
            if (!response.writableFinished) admission.close();
          });
          await onReserved(reservation);
          const continuation = admission.issueContinuation(reservation);
          if (continuation === null) {
            reply(403);
            return;
          }
          response
            .writeHead(200, {
              "Content-Type": "application/json; charset=utf-8",
              "X-Content-Type-Options": "nosniff",
            })
            .end(JSON.stringify({ continuation }));
        } catch {
          admission.close();
          reply(503);
        }
      },
    );
    // The supplied bind options always select the private transport.
    if (transport === null) throw new Error("Local enrollment unavailable");
    const close = () => {
      clearTimeout(timer);
      admission.close();
      return transport.close();
    };
    const timer = setTimeout(() => {
      void close().catch(() => undefined);
    }, expiresInMs);
    timer.unref();
    return Object.freeze({
      port: transport.port,
      takeTerminalCode: admission.takeTerminalCode,
      authorizes: admission.authorizes,
      resume: admission.resume,
      finish: admission.finish,
      close,
    });
  } catch (error) {
    admission.close();
    throw error;
  }
}
