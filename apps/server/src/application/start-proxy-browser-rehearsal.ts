import { Buffer } from "node:buffer";
import { demoSourceIdPattern, type DemoLibraryResult } from "@arrpilot/core";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { buildApp } from "../app.js";
import type { loadLocalWebPreviewBundle } from "../infrastructure/local-web-preview-bundle.js";
import { normalizeAccountEmail } from "./account-email.js";
import type { createPrivateWebLogin } from "./private-web-login.js";
import { resolveWebSession } from "./resolve-web-session.js";

type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Store = Pick<
  Lease,
  "readAdministratorInstallation" | "readArrReadScope" | "readWebSession"
>;
type Source = Readonly<{ id: string; kind: "sonarr" | "radarr" }>;
type Options = Readonly<{
  origin: string;
  accountId: string;
  accountEmail: string;
  sources: readonly Source[];
  store: Store;
  login: Pick<
    ReturnType<typeof createPrivateWebLogin>,
    "beginBrowser" | "cancelBrowser" | "completeBrowser"
  >;
  page: Awaited<ReturnType<typeof loadLocalWebPreviewBundle>>;
  readLibrary: (actor: string) => Promise<DemoLibraryResult | null>;
  signal?: AbortSignal;
}>;

function tokenKey(token: string): string | null {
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

/** Internal isolated runner. The caller owns the verified DB lease, fixture
 * sources, TLS edge and login service, and closes them after this runner. */
export async function startProxyBrowserRehearsal(options: Options) {
  const { origin, accountId, store, login, page, readLibrary, signal } =
    options;
  const accountEmail = normalizeAccountEmail(options.accountEmail)?.key;
  const sources = new Map(options.sources.map(({ id, kind }) => [id, kind]));
  const validSourcePair =
    options.sources.length === 2 &&
    sources.size === 2 &&
    [...sources.keys()].every((id) => demoSourceIdPattern.test(id)) &&
    [...sources.values()].includes("sonarr") &&
    [...sources.values()].includes("radarr");
  if (
    signal?.aborted ||
    origin.length > 256 ||
    !/^https:\/\/(?:127\.0\.0\.1|[a-z0-9][a-z0-9.-]*\.(?:test|invalid)):[1-9][0-9]{0,4}$/u.test(
      origin,
    ) ||
    !/^[a-zA-Z0-9_-]{1,128}$/u.test(accountId) ||
    !accountEmail ||
    !validSourcePair
  )
    throw new Error("Invalid private browser rehearsal configuration.");
  const url = new URL(origin);
  if (url.origin !== origin || !url.port)
    throw new Error("Invalid private browser rehearsal origin.");

  const isEnrolledAdministrator = async () => {
    const status = await store.readAdministratorInstallation(accountId);
    return (
      status.state === "available" &&
      status.report.database === "verified" &&
      status.report.administrator === "configured" &&
      status.report.secondFactor === "confirmed"
    );
  };
  if (!(await isEnrolledAdministrator()))
    throw new Error(
      "The browser rehearsal requires an enrolled administrator.",
    );
  const initial = await store.readArrReadScope(accountId);
  if (
    !initial ||
    initial.length !== sources.size ||
    new Set(initial).size !== sources.size ||
    !initial.every((id) => sources.has(id)) ||
    signal?.aborted
  )
    throw new Error(
      "The browser rehearsal requires two exact approved sources.",
    );

  const issued = new Set<string>();
  const app = buildApp({
    trustedProxyTransport: { origin, proxyAddresses: ["127.0.0.1"] },
    proxyBrowserSession: {
      page,
      login: {
        beginBrowser: async (input) =>
          normalizeAccountEmail(input.email)?.key === accountEmail &&
          (await isEnrolledAdministrator())
            ? login.beginBrowser(input)
            : null,
        cancelBrowser: login.cancelBrowser,
        async completeBrowser(peerIp, challenge, code) {
          if (!(await isEnrolledAdministrator())) return null;
          const session = await login.completeBrowser(peerIp, challenge, code);
          const key = session === null ? null : tokenKey(session.token);
          if (key === null) return null;
          if (issued.size >= 32) {
            const oldest = issued.values().next().value;
            if (oldest !== undefined) issued.delete(oldest);
          }
          issued.add(key);
          return session;
        },
      },
      async resolveSession(token) {
        const key = tokenKey(token);
        if (key === null || !issued.has(key)) return null;
        const session = await resolveWebSession(token, store.readWebSession);
        if (session?.userId !== accountId || !(await isEnrolledAdministrator()))
          return null;
        return session;
      },
      async readLibrary(actor) {
        if (actor !== accountId) return null;
        const before = await store.readArrReadScope(actor);
        if (!before) return null;
        const started = new Set(before.filter((id) => sources.has(id)));
        if (started.size === 0) return { sources: [] };
        const result = await readLibrary(actor);
        const after = await store.readArrReadScope(actor);
        if (!result || !after) return null;
        const remaining = new Set(after);
        return {
          sources: result.sources.filter(
            ({ id, kind }) =>
              started.has(id) && remaining.has(id) && sources.get(id) === kind,
          ),
        };
      },
    },
  });
  let closing: Promise<void> | undefined;
  const close = () => {
    issued.clear();
    if (!closing) {
      signal?.removeEventListener("abort", stop);
      closing = app.close();
    }
    return closing;
  };
  function stop() {
    void close().catch(() => undefined);
  }
  signal?.addEventListener("abort", stop, { once: true });
  try {
    const endpoint = await app.listen({ host: "127.0.0.1", port: 0 });
    const address = app.server.address();
    if (
      signal?.aborted ||
      closing ||
      !address ||
      typeof address === "string" ||
      address.address !== "127.0.0.1"
    )
      throw new Error("Private browser rehearsal did not start.");
    return {
      endpoint,
      port: address.port,
      releaseReady: false as const,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
