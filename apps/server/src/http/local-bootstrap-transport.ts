import { once } from "node:events";
import {
  createServer,
  type RequestListener,
  type ServerResponse,
} from "node:http";
import { createLocalBootstrapAdmission } from "./local-bootstrap-admission.js";
import { createLocalBootstrapThrottle } from "./local-bootstrap-throttle.js";

type Options = Readonly<{
  host: "127.0.0.1" | "::1";
  port: number;
}>;

function reject(response: ServerResponse, status: number) {
  response.writeHead(status).end();
}

/**
 * Internal transport, separate from the main server. Only a read-only page
 * can bypass the mutation quota, and only with independently verified direct
 * loopback navigation. The POST handler still bounds and validates inputs.
 */
export async function startLocalBootstrapTransport(
  options: Options | undefined,
  onAdmitted: RequestListener,
  servePage?: RequestListener,
) {
  if (options === undefined) return null;
  const { host, port } = options;
  // Validate before allocating a server; zero explicitly requests an
  // ephemeral port. The policy below uses the actual bound port.
  createLocalBootstrapAdmission({ host, port: port === 0 ? 1 : port });

  let admits = createLocalBootstrapAdmission();
  let admitsPage = createLocalBootstrapAdmission(undefined, "GET");
  const takeAttempt = createLocalBootstrapThrottle();
  const server = createServer({
    maxHeaderSize: 8 * 1024,
    headersTimeout: 5_000,
    requestTimeout: 10_000,
    connectionsCheckingInterval: 1_000,
  });
  // Bound header bytes, but don't truncate the list of parsed headers:
  // the admission gate must see duplicate security-sensitive fields.
  server.maxHeadersCount = 0;
  server.maxConnections = 16;
  server.maxRequestsPerSocket = 1;
  const privateResponse = (response: ServerResponse) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("Connection", "close");
  };
  server.on("request", (request, response) => {
    privateResponse(response);
    const envelope = {
      method: request.method,
      socket: request.socket,
      rawHeaders: request.rawHeaders,
    };
    if (request.method === "GET" && servePage) {
      if (!admitsPage(envelope)) return reject(response, 403);
      servePage(request, response);
      return;
    }
    if (!admits(envelope)) return reject(response, 403);
    const budget = takeAttempt();
    if (budget.kind === "limited") {
      response.setHeader("Retry-After", String(budget.retryAfterSeconds));
      reject(response, 429);
      return;
    }
    onAdmitted(request, response);
  });
  const refuseExpectation: RequestListener = (_request, response) => {
    privateResponse(response);
    reject(response, 417);
  };
  server.on("checkContinue", refuseExpectation);
  server.on("checkExpectation", refuseExpectation);

  const listening = once(server, "listening");
  server.listen({ host, port, exclusive: true, ipv6Only: host === "::1" });
  await listening;
  const address = server.address();
  if (
    typeof address !== "object" ||
    address === null ||
    address.address !== host
  ) {
    server.close();
    throw new Error("Bootstrap listener did not bind the requested loopback");
  }
  admits = createLocalBootstrapAdmission({ host, port: address.port });

  admitsPage = createLocalBootstrapAdmission(
    { host, port: address.port },
    "GET",
  );

  let closing: Promise<void> | undefined;
  return {
    port: address.port,
    close() {
      closing ??= new Promise<void>((resolve, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolve()));
        server.closeAllConnections();
      });
      return closing;
    },
  };
}
