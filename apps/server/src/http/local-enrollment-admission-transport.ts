import { clearTimeout, setTimeout } from "node:timers";
import { z } from "zod";
import {
  createLocalEnrollmentAdmission,
  localEnrollmentAdmissionLifetimeMs,
} from "../application/local-enrollment-admission.js";
import type { createLocalTotpEnrollment } from "../application/local-totp-enrollment.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";
import { startLocalBootstrapTransport } from "./local-bootstrap-transport.js";
import { createLocalEnrollmentPage } from "./local-enrollment-page.js";
import {
  createLocalEnrollmentRoutes,
  localEnrollmentBeginPath,
  localEnrollmentConfirmPath,
  writeLocalEnrollmentJson,
} from "./local-enrollment-routes.js";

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
  ceremony?: ReturnType<typeof createLocalTotpEnrollment>,
) {
  if (
    !Number.isSafeInteger(expiresInMs) ||
    expiresInMs < 1 ||
    expiresInMs > localEnrollmentAdmissionLifetimeMs
  ) {
    throw new RangeError("Invalid local enrollment lifetime");
  }
  const admission = createLocalEnrollmentAdmission(monotonicNow);
  let close: () => Promise<void>;
  const stop = () => {
    void close().catch(() => undefined);
  };
  const routes =
    ceremony && createLocalEnrollmentRoutes(ceremony, admission, stop);
  try {
    const transport = await startLocalBootstrapTransport(
      { host: "127.0.0.1", port: 0 },
      async (request, response) => {
        response.setHeader("Referrer-Policy", "no-referrer");
        if (
          routes &&
          (request.url === localEnrollmentBeginPath ||
            request.url === localEnrollmentConfirmPath)
        ) {
          await routes(request, response);
          return;
        }
        if (request.url !== localEnrollmentAdmissionPath) {
          response.writeHead(404).end();
          return;
        }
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
          writeLocalEnrollmentJson(response, { continuation });
        } catch {
          admission.close();
          reply(503);
        }
      },
      ceremony &&
        createLocalEnrollmentPage({
          admit: localEnrollmentAdmissionPath,
          begin: localEnrollmentBeginPath,
          confirm: localEnrollmentConfirmPath,
        }),
    );
    // The supplied bind options always select the private transport.
    if (transport === null) throw new Error("Local enrollment unavailable");
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    const done = new Promise<void>((complete, fail) => {
      resolve = complete;
      reject = fail;
    });
    // Expiration and successful confirmation can close without a caller.
    void done.catch(() => undefined);
    let closing = false;
    close = () => {
      clearTimeout(timer);
      admission.close();
      if (!closing) {
        closing = true;
        void Promise.allSettled([ceremony?.close(), transport.close()]).then(
          (results) => {
            if (results.some((result) => result.status === "rejected")) {
              reject(new Error("Local enrollment shutdown failed"));
            } else {
              resolve();
            }
          },
        );
      }
      return done;
    };
    const timer = setTimeout(stop, expiresInMs);
    timer.unref();
    return Object.freeze({
      port: transport.port,
      done,
      takeTerminalCode: admission.takeTerminalCode,
      authorizes: admission.authorizes,
      resume: admission.resume,
      finish: admission.finish,
      close,
    });
  } catch (error) {
    admission.close();
    await ceremony?.close();
    throw error;
  }
}
