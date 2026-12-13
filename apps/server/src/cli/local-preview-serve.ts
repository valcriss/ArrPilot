import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:http";
import { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { createPrivateWebLogin } from "../application/private-web-login.js";
import { resolveWebSession } from "../application/resolve-web-session.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import { loadLocalWebPreviewBundle } from "../infrastructure/local-web-preview-bundle.js";
import { createLocalWebLoginRoutes } from "../http/local-web-login-routes.js";

type Output = Readonly<{
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

function tokenKey(token: string) {
  const digest = readWebSessionDigest(token);
  if (!digest) return null;
  try {
    return Buffer.from(
      digest.buffer,
      digest.byteOffset,
      digest.byteLength,
    ).toString("hex");
  } finally {
    digest.fill(0);
  }
}

export async function runLocalPreviewServe(
  databaseFile: string,
  env: Readonly<Record<string, string | undefined>>,
  io: Output,
  signal?: AbortSignal,
) {
  if (signal?.aborted) return 0;
  try {
    const bundle = await loadLocalWebPreviewBundle();
    const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
      privateFile: true,
    });
    if (signal?.aborted) return 0;
    const lease = await acquireStartupDatabase(databaseFile);
    if (lease.status !== "verified") {
      io.stderr("Stop the regular server and verify the local database.\n");
      return 1;
    }
    try {
      if (signal?.aborted) return 0;
      const login = createPrivateWebLogin(lease, vault.open);
      // A browser session from an earlier preview or another service does
      // not open this instance. This set contains digests, not session tokens.
      const issued = new Set<string>();
      let routes: ReturnType<typeof createLocalWebLoginRoutes> | undefined;
      const server = createServer((request, response) => {
        if (routes) void routes(request, response);
        else response.writeHead(503).end();
      });
      const stop = () => {
        if (server.listening) server.close();
        server.closeAllConnections();
      };
      try {
        const listening = once(server, "listening");
        server.listen(0, "127.0.0.1");
        await listening;
        const closed = once(server, "close");
        signal?.addEventListener("abort", stop, { once: true });
        try {
          if (signal?.aborted) return 0;
          const address = server.address();
          if (!address || typeof address === "string")
            throw new Error("Preview address unavailable");
          routes = createLocalWebLoginRoutes({
            port: address.port,
            login: {
              beginBrowser: login.beginBrowser,
              cancelBrowser: login.cancelBrowser,
              async completeBrowser(peerIp, token, code) {
                const session = await login.completeBrowser(
                  peerIp,
                  token,
                  code,
                );
                const key = session === null ? null : tokenKey(session.token);
                if (key === null) return null;
                if (issued.size >= 32) {
                  const first = issued.values().next().value;
                  if (first !== undefined) issued.delete(first);
                }
                issued.add(key);
                return session;
              },
            },
            resolveSession: async (token) => {
              const key = tokenKey(token);
              return key !== null && issued.has(key)
                ? resolveWebSession(token, lease.readWebSession)
                : null;
            },
            page: bundle,
          });
          io.stdout("http://127.0.0.1:" + address.port + "\n");
          await closed;
          return 0;
        } finally {
          signal?.removeEventListener("abort", stop);
          stop();
          await closed;
        }
      } finally {
        issued.clear();
        stop();
        await login.close();
      }
    } finally {
      await lease.release();
    }
  } catch {
    io.stderr(
      "Unable to run the private preview. Verify the packaged interface, local database and encryption key.\n",
    );
    return 1;
  }
}
