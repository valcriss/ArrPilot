import { readWebSessionDigest } from "@arrpilot/security";
import { OAuthError, OAuthErrorCode } from "@modelcontextprotocol/server";
import type { ReadPage } from "../http/local-mcp-private-catalogue-endpoint.js";
import { registerTrustedProxyMcpResource } from "../http/trusted-proxy-mcp-resource.js";
import { registerTrustedProxyOAuthFixtureIssuer } from "../http/trusted-proxy-oauth-fixture-issuer.js";
import { createLocalPrivateWebConsentRequests } from "./local-mcp-oauth-consent-requests.js";
import { createLocalMcpPrivateConsent } from "./local-mcp-private-consent.js";
import { privateCataloguePageInput } from "./local-mcp-private-catalogue-page.js";
import { acquireStartupDatabase } from "@arrpilot/database";
import { buildApp } from "../app.js";
import { admitProductionInstallation } from "../cli/production-installation-preflight.js";
import { createPrivateWebLogin } from "./private-web-login.js";
import { resolveWebSession } from "./resolve-web-session.js";

type Env = Readonly<Record<string, string | undefined>>;
type SyntheticCatalogue = Readonly<{
  accountId: string;
  clientId: string;
  redirectUri: string;
  sources: readonly string[];
  readPage: ReadPage;
}>;
const supported = new Set([
  "ARRPILOT_PUBLIC_URL",
  "ARRPILOT_TRUST_PROXY",
  "ARRPILOT_BIND_IP",
  "ARRPILOT_DATA_PATH",
  "ARRPILOT_BACKUP_PATH",
  "ARRPILOT_ENCRYPTION_KEY",
  "ARRPILOT_ENCRYPTION_KEY_FILE",
  "ARRPILOT_SESSION_SECRET",
  "ARRPILOT_SESSION_SECRET_FILE",
]);

/** A bounded, production-shaped persistent Web admission rehearsal. It owns
 * a real verified SQLite lease and password/MFA/session services. Only a
 * fictional HTTPS origin and a loopback proxy/listener are permitted. An
 * explicit fixture catalogue may exercise the real persisted Web session and
 * current DB grants through an ephemeral read-only OAuth issuer. No live Arr,
 * production listener, public bootstrap or dynamic registration. */
export async function startPersistentWebRehearsal(
  env: Env,
  signal?: AbortSignal,
  syntheticCatalogue?: SyntheticCatalogue,
) {
  if (
    signal?.aborted ||
    Object.keys(env).some(
      (key) =>
        key.startsWith("ARRPILOT_") &&
        env[key] !== undefined &&
        !supported.has(key),
    ) ||
    env.ARRPILOT_TRUST_PROXY !== "127.0.0.1" ||
    (env.ARRPILOT_BIND_IP !== undefined &&
      env.ARRPILOT_BIND_IP !== "127.0.0.1") ||
    !/^https:\/\/[a-z0-9][a-z0-9.-]*\.(?:test|invalid):[1-9][0-9]{0,4}$/u.test(
      env.ARRPILOT_PUBLIC_URL ?? "",
    )
  )
    throw new Error("Invalid persistent Web rehearsal configuration");
  if (syntheticCatalogue) {
    let callback: URL;
    try {
      callback = new URL(syntheticCatalogue.redirectUri);
    } catch {
      throw new Error("Invalid persistent Web synthetic catalogue");
    }
    if (
      !/^[A-Za-z0-9_-]{1,128}$/u.test(syntheticCatalogue.accountId) ||
      !/^[A-Za-z0-9][A-Za-z0-9_-]{2,59}$/u.test(syntheticCatalogue.clientId) ||
      !/\.(?:test|invalid)$/u.test(callback.hostname) ||
      callback.protocol !== "https:" ||
      syntheticCatalogue.sources.length < 1 ||
      syntheticCatalogue.sources.length > 2 ||
      new Set(syntheticCatalogue.sources).size !==
        syntheticCatalogue.sources.length ||
      !syntheticCatalogue.sources.every((id) =>
        /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(id),
      )
    )
      throw new Error("Invalid persistent Web synthetic catalogue");
  }
  const admission = await admitProductionInstallation(env);
  if (!admission || signal?.aborted)
    throw new Error("Persistent Web rehearsal preparation blocked");
  const vault = admission.createVault();
  const acquired = await acquireStartupDatabase(admission.databaseFile);
  if (acquired.status !== "verified")
    throw new Error("Persistent Web rehearsal database unavailable");
  const lease = acquired;
  let app: ReturnType<typeof buildApp> | undefined;
  let login: ReturnType<typeof createPrivateWebLogin> | undefined;
  let closing: Promise<void> | undefined;
  function close() {
    return (closing ??= (async () => {
      signal?.removeEventListener("abort", stop);
      try {
        await app?.close();
      } finally {
        try {
          await login?.close();
        } finally {
          await lease.release();
        }
      }
    })());
  }
  function stop() {
    void close().catch(() => undefined);
  }
  async function administratorReady() {
    const flags = await lease.readInstallationAdmission();
    return (
      flags.database === "verified" &&
      flags.administrator === "configured" &&
      flags.secondFactor === "confirmed" &&
      (await lease.readLocalReadiness())
    );
  }
  try {
    if (signal?.aborted || !(await administratorReady()))
      throw new Error(
        "Persistent Web rehearsal requires offline bootstrap and confirmed MFA",
      );
    login = createPrivateWebLogin(lease, vault.open);
    const credentials = login;
    const fixture = syntheticCatalogue;
    const allowedSources = new Set(fixture?.sources ?? []);
    const readScope = async (actor: string) => {
      if (!fixture || actor !== fixture.accountId) return new Set<string>();
      const current = await lease.readArrReadScope(actor);
      return new Set((current ?? []).filter((id) => allowedSources.has(id)));
    };
    const pending = fixture
      ? createLocalPrivateWebConsentRequests({ readScope })
      : undefined;
    const approvals = fixture
      ? createLocalMcpPrivateConsent({
          readBinding: async (actor, id) =>
            (await readScope(actor)).has(id)
              ? { id, revision: "synthetic-persisted-grant" }
              : null,
        })
      : undefined;
    app = buildApp({
      trustedProxyTransport: {
        origin: admission.origin,
        proxyAddresses: admission.proxyAddresses,
      },
      proxyBrowserSession: {
        cookieBindingKey: admission.browserCookieKey(),
        ...(pending
          ? { readConsent: { pending, csrfKey: admission.consentCsrfKey() } }
          : {}),
        revokeSession: async (token, userId) => {
          const digest = readWebSessionDigest(token);
          if (!digest) return false;
          try {
            return await lease.revokeOwnWebSession(userId, digest);
          } finally {
            digest.fill(0);
          }
        },
        login: {
          beginBrowser: async (input) =>
            (await administratorReady())
              ? credentials.beginBrowser(input)
              : null,
          cancelBrowser: credentials.cancelBrowser,
          completeBrowser: async (peer, challenge, code) =>
            (await administratorReady())
              ? credentials.completeBrowser(peer, challenge, code)
              : null,
        },
        resolveSession: async (token) =>
          (await administratorReady())
            ? resolveWebSession(token, lease.readWebSession)
            : null,
      },
    });
    if (fixture && pending && approvals) {
      const expected = await readScope(fixture.accountId);
      if (fixture.sources.some((id) => !expected.has(id)))
        throw new Error(
          "Persistent Web rehearsal requires exact synthetic source grants",
        );
      const issuer = registerTrustedProxyOAuthFixtureIssuer(
        app,
        {
          origin: admission.origin,
          proxyAddresses: admission.proxyAddresses,
          clientId: fixture.clientId,
          redirectUri: fixture.redirectUri,
        },
        {
          accountId: fixture.accountId,
          sourceIds: fixture.sources,
          pending,
          approvals,
          onPending(handle, response) {
            response
              .writeHead(200, {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              })
              .end(JSON.stringify({ handle }));
          },
        },
      );
      registerTrustedProxyMcpResource(
        app,
        { origin: admission.origin, proxyAddresses: admission.proxyAddresses },
        {
          verifier: {
            async verifyAccessToken(token) {
              const auth = await issuer.revalidate(token);
              if (!auth)
                throw new OAuthError(
                  OAuthErrorCode.InvalidToken,
                  "Invalid access token",
                );
              return auth;
            },
          },
          async readPage(auth, input, signal) {
            const parsed = privateCataloguePageInput.safeParse(input);
            const id = auth.extra?.consentId;
            if (!parsed.success || typeof id !== "string" || signal.aborted)
              return null;
            const before = await approvals.read(id);
            if (
              before?.accountId !== fixture.accountId ||
              !before.sources.includes(parsed.data.source)
            )
              return null;
            const result = await fixture.readPage(auth, parsed.data, signal);
            const after = await approvals.read(id);
            return !signal.aborted &&
              after?.accountId === fixture.accountId &&
              after.sources.includes(parsed.data.source)
              ? result
              : null;
          },
        },
      );
    }
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted) throw new Error("Persistent Web rehearsal cancelled");
    const endpoint = await app.listen({ host: "127.0.0.1", port: 0 });
    const addr = app.server.address();
    if (
      signal?.aborted ||
      closing ||
      !addr ||
      typeof addr === "string" ||
      addr.address !== "127.0.0.1"
    )
      throw new Error("Persistent Web rehearsal did not start");
    return Object.freeze({
      endpoint,
      port: addr.port,
      releaseReady: false as const,
      close,
    });
  } catch (error) {
    await close();
    throw error;
  }
}
