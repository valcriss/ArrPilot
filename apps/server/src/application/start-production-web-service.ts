import { createServer } from "node:http";
import { assembleProductionWebRuntime } from "./assemble-production-web-runtime.js";

type Env = Readonly<Record<string, string | undefined>>;

/** Explicit production-shaped entry point. The admitted Web capabilities are
 * served through the configured trusted edge; readiness remains false until
 * active source and remote OAuth/MCP service qualification is complete. */
export async function startProductionWebService(
  env: Env,
  signal?: AbortSignal,
) {
  const runtime = await assembleProductionWebRuntime(env, signal);
  let closing: Promise<void> | undefined;
  const server = createServer(
    {
      requestTimeout: 15_000,
      headersTimeout: 5_000,
      keepAliveTimeout: 2_000,
      maxHeaderSize: 16_384,
    },
    (request, response) => {
      if (closing || signal?.aborted) {
        response
          .writeHead(503, { Connection: "close", "Cache-Control": "no-store" })
          .end();
        return;
      }
      void runtime.handler(request, response).catch(() => {
        if (response.headersSent) response.destroy();
        else
          response
            .writeHead(503, {
              Connection: "close",
              "Cache-Control": "no-store",
            })
            .end();
      });
    },
  );
  server.maxRequestsPerSocket = 100;
  function close() {
    return (closing ??= (async () => {
      signal?.removeEventListener("abort", stop);
      if (server.listening) {
        const disconnected = new Promise<void>((resolve) =>
          server.close(() => resolve()),
        );
        server.closeAllConnections();
        await disconnected;
      }
      await runtime.close();
    })());
  }
  function stop() {
    void close().catch(() => undefined);
  }
  signal?.addEventListener("abort", stop, { once: true });
  try {
    if (signal?.aborted) throw new Error("Production Web startup cancelled");
    await new Promise<void>((resolve, reject) => {
      const failed = (error: Error) => {
        server.off("listening", listening);
        reject(error);
      };
      const listening = () => {
        server.off("error", failed);
        resolve();
      };
      server.once("error", failed);
      server.once("listening", listening);
      server.listen(runtime.config.listener);
    });
    if (signal?.aborted || closing) {
      // A cancellation may arrive while the socket was being opened.
      if (server.listening) {
        const disconnected = new Promise<void>((resolve) =>
          server.close(() => resolve()),
        );
        server.closeAllConnections();
        await disconnected;
      }
      throw new Error("Production Web startup cancelled");
    }
    return Object.freeze({ close, releaseReady: false as const });
  } catch (error) {
    await close();
    throw error;
  }
}
