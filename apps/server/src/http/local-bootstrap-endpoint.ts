import type { createStartupAdministratorService } from "../application/initialize-administrator.js";
import { readLocalBootstrapJson } from "./local-bootstrap-json.js";
import { createLocalBootstrapPage } from "./local-bootstrap-page.js";
import { startLocalBootstrapTransport } from "./local-bootstrap-transport.js";

export const localBootstrapPath = "/api/v1/setup/administrator";

type Initialize = ReturnType<
  typeof createStartupAdministratorService
>["initialize"];
type Options = Parameters<typeof startLocalBootstrapTransport>[0];

/**
 * An internal composition for a dedicated local listener, separate from the
 * main server. The caller must pass the service associated with
 * the running installation's SQLite lease.
 */
export function startLocalBootstrapEndpoint(
  options: Options,
  initialize: Initialize,
  onCreatedAfterReply?: () => void,
) {
  return startLocalBootstrapTransport(
    options,
    async (request, response) => {
      const reply = (status: number) => {
        if (!response.destroyed) response.writeHead(status).end();
      };
      if (request.url !== localBootstrapPath) {
        reply(404);
        return;
      }
      try {
        const input = await readLocalBootstrapJson(request.rawHeaders, request);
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
        const outcome = await initialize(input.value);
        if (outcome.kind === "created" && onCreatedAfterReply) {
          if (response.destroyed) {
            onCreatedAfterReply();
            return;
          }
          // Stop even if the client disconnects after the write commits, but
          // normally only after the response has been handed off to the socket.
          const notify = () => {
            response.off("finish", notify);
            response.off("close", notify);
            onCreatedAfterReply();
          };
          response.once("finish", notify);
          response.once("close", notify);
        }
        // A response must never include a credential, account ID, or diagnostic.
        reply(
          outcome.kind === "created"
            ? 204
            : outcome.kind === "rejected"
              ? 400
              : 503,
        );
      } catch {
        reply(503);
      }
    },
    createLocalBootstrapPage(localBootstrapPath),
  );
}
