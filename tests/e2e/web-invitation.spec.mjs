import { Buffer } from "node:buffer";
import { createHmac, createSecretKey } from "node:crypto";
import { once } from "node:events";
import { chmod, copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import {
  createServer as backendServer,
  request as backendRequest,
} from "node:http";
import { createServer as edgeServer, request as edgeRequest } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "../../apps/server/test/local-preview-fixture.mjs";
import {
  makeFixtureCertificate,
  makeLoopbackMcpFixtureCertificate,
} from "../../apps/server/test/fixture-tls-material.mjs";
import { loadExternalSecretEnvelope } from "../../apps/server/dist/infrastructure/external-encryption-key.js";
import { assembleProductionWebRuntime } from "../../apps/server/dist/application/assemble-production-web-runtime.js";
import {
  acquireStartupDatabase,
  openOfflineAccountAdministration,
  generateOfflineRecoveryCodes,
} from "../../packages/database/dist/index.mjs";
import { createWebInvitationEnrollment } from "../../apps/server/dist/application/web-invitation-enrollment.js";
import { createWebInvitationRoutes } from "../../apps/server/dist/http/web-invitation-routes.js";
import { createBoundedSerialOperationQueue } from "../../apps/server/dist/application/bounded-serial-operation-queue.js";
import { createLocalWebLoginRoutes } from "../../apps/server/dist/http/local-web-login-routes.js";
import { createPrivateWebLogin } from "../../apps/server/dist/application/private-web-login.js";
import { createWebPasswordReset } from "../../apps/server/dist/application/web-password-reset.js";
import { createWebPasswordResetRoutes } from "../../apps/server/dist/http/web-password-reset-routes.js";
import {
  hashPassword,
  verifyPassword,
} from "../../packages/security/src/password-hash.mjs";

import { resolveWebSession } from "../../apps/server/dist/application/resolve-web-session.js";
import { loadLocalWebPreviewBundle } from "../../apps/server/dist/infrastructure/local-web-preview-bundle.js";
const fixtureAdminSessionId = "f0000000-0000-4000-8000-000000000001";
const fixtureOtherSessionId = "f0000000-0000-4000-8000-000000000002";
import { readWebSessionDigest } from "../../packages/security/src/web-session-token.mjs";
import { generateRecoveryCodesOffline } from "../../packages/database/dist/account-recovery-codes.js";
import { createWebPasswordChange } from "../../apps/server/dist/application/web-password-change.js";
import { createWebRecoveryCodeManagement } from "../../apps/server/dist/application/web-recovery-code-management.js";
import { insertSessionAssuranceWithinWriter } from "../../packages/database/dist/mfa-policy-store.mjs";
import { createFirstFactorManagement } from "../../apps/server/dist/application/first-factor-management.js";
import { createOwnMfaLifecycle } from "../../apps/server/dist/application/own-mfa-lifecycle.js";
import { createWebAccountAdministration } from "../../apps/server/dist/application/web-account-administration.js";
import { createWebPasskeyManagement } from "../../apps/server/dist/application/web-passkey-management.js";
import { createPasskeyRelyingParty } from "../../packages/database/dist/index.mjs";
import { fixtureAuthenticator } from "../../packages/database/test/webauthn-test-fixture.mjs";
const hostname = "invitation.arrpilot.example.com";
const address = "recipient@fixture.invalid";
const password = "An explicitly fictitious invitation passphrase";
const resetPassword = "An explicitly fictitious reset passphrase";
const oldPassword = "An explicitly fictitious existing password";
const resetTarget = "fixture-existing-recipient";

test.use({
  // Synthetic TLS only; browsers use the isolated HTTPS loopback edge.
  ignoreHTTPSErrors: true,
  trace: "off",
  screenshot: "off",
  video: "off",
  launchOptions: {
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
      : {}),
    args: ["--no-proxy-server"],
  },
});
test.skip(
  process.platform !== "linux" || (process.geteuid?.() ?? 0) === 0,
  "Production fixture requires non-root Linux",
);

function codeFor(seed, at = Date.now()) {
  const bits = Array.from(seed, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(
    bits.match(/.{8}/gu).map((part) => Number.parseInt(part, 2)),
  );
  try {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
    const mac = createHmac("sha1", key).update(counter).digest();
    try {
      return String(
        (mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  } finally {
    key.fill(0);
  }
}

function resetCode(at = Date.now()) {
  const secret = Buffer.alloc(20, 43),
    counter = Buffer.alloc(8);
  try {
    counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
    const mac = createHmac("sha1", secret).update(counter).digest();
    try {
      return String(
        (mac.readUInt32BE(mac.at(-1) & 15) & 0x7fffffff) % 1000000,
      ).padStart(6, "0");
    } finally {
      mac.fill(0);
    }
  } finally {
    secret.fill(0);
  }
}

async function startFixture(
  production = false,
  resetMode = false,
  recoveryMode = false,
  sessionMode = false,
  extendedMode = false,
  passwordChangeMode = false,
  passkeyMode = false,
  webRecoveryMode = false,
  mfaPolicyMode = false,
  missingFactorResetMode = false,
  adminWebMode = false,
) {
  // Only the production policy test performs a separate administrator
  // recovery-code sign-in. Browser owner-only scenarios need no extra proof.
  const adminRecoveryMode = (production && mfaPolicyMode) || adminWebMode;
  const cleanup = [];
  const root = await mkdtemp(
    join(tmpdir(), "arrpilot-web-invitation-browser-"),
  );
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  let edge, backend, admitted;
  const close = async () => {
    if (edge) {
      edge.closeAllConnections();
      await new Promise((resolve) => edge.close(resolve));
    }
    if (backend) {
      backend.closeAllConnections();
      await new Promise((resolve) => backend.close(resolve));
    }
    await admitted?.close();
    for (const action of cleanup.reverse()) await action();
  };
  try {
    const seed = await localPreviewFixture(
      { after: (work) => cleanup.push(work) },
      {
        initializeSettings: true,
        previousSessionLifetimeMs: sessionMode ? 300000 : 60000,
        previousSessionId: sessionMode
          ? fixtureAdminSessionId
          : "prior-preview-session",
        factorAgeMs: adminRecoveryMode ? 90000 : 1000,
      },
    );
    const owner = seed.withDb(
      (db) =>
        db
          .prepare("SELECT email_normalized FROM user_accounts WHERE id=?")
          .get(seed.adminId).email_normalized,
    );
    const vault = await loadExternalSecretEnvelope(
      seed.env,
      "installation-v1",
      { privateFile: true },
    );
    if (resetMode || recoveryMode) {
      const hash = await hashPassword(oldPassword);
      const bytes = Buffer.alloc(20, 43);
      try {
        const envelope = vault.seal(bytes, {
          purpose: "totp",
          ownerId: resetTarget,
          recordId: "fixture-reset-factor",
        });
        if (!envelope) throw Error("fixture factor");
        seed.withDb((db) => {
          const now = Date.now();
          db.prepare(
            "INSERT INTO user_accounts VALUES(?,?,1,'observer',CURRENT_TIMESTAMP)",
          ).run(resetTarget, address);
          db.prepare(
            "INSERT INTO account_password_credentials VALUES(?,?,?)",
          ).run(resetTarget, hash, now - 30000);
          if (!missingFactorResetMode)
            db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
              "fixture-reset-factor",
              resetTarget,
              envelope,
              now - 60000,
              now - 30000,
              0,
            );
          db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
            sessionMode ? fixtureOtherSessionId : "fixture-reset-session",
            resetTarget,
            Buffer.alloc(32, 8),
            now - 1000,
            now,
            now + (sessionMode ? 300000 : 60000),
          );
          if (
            !insertSessionAssuranceWithinWriter(
              db,
              sessionMode ? fixtureOtherSessionId : "fixture-reset-session",
              resetTarget,
              missingFactorResetMode ? "password-only" : "mfa",
            )
          )
            throw Error("fixture observer evidence");
        });
      } finally {
        bytes.fill(0);
      }
    }
    let adminBackupCode;
    if (adminRecoveryMode) {
      const prior = Date.now() - 60000;
      const codes = await generateRecoveryCodesOffline(
        seed.file,
        owner,
        seed.password,
        localPreviewFixtureCode(Math.floor(prior / 30000)),
        vault.open,
        new globalThis.AbortController().signal,
        () => prior,
      );
      if (!codes || codes.length !== 10) throw Error("fixture admin recovery");
      adminBackupCode = codes[0];
    }
    let backupCode, backupCodes;

    if (recoveryMode) {
      const prior = Date.now() - 30000;
      const codes = passwordChangeMode
        ? await generateRecoveryCodesOffline(
            seed.file,
            address,
            oldPassword,
            resetCode(prior),
            vault.open,
            new globalThis.AbortController().signal,
            () => prior,
          )
        : await generateOfflineRecoveryCodes(
            seed.file,
            address,
            oldPassword,
            resetCode(),
            vault.open,
            new globalThis.AbortController().signal,
          );
      if (!codes || codes.length !== 10)
        throw Error("fixture recovery codes unavailable");
      backupCode = codes[0];
      backupCodes = codes;
    }
    const local = recoveryMode
      ? null
      : await openOfflineAccountAdministration(
          seed.file,
          new globalThis.AbortController().signal,
          adminRecoveryMode ? () => Date.now() - 30000 : Date.now,
        );
    let invitation;
    try {
      if (local) {
        if (
          !(await local.begin(
            owner,
            seed.password,
            adminRecoveryMode
              ? localPreviewFixtureCode(
                  Math.floor((Date.now() - 30000) / 30000),
                )
              : localPreviewFixtureCode(),
            vault.open,
          ))
        )
          throw Error("fixture operator unavailable");
        invitation = resetMode
          ? await local.issuePasswordReset(address)
          : await local.issueInvitation(address, "observer");
        if (!invitation) throw Error("fixture invitation unavailable");
      }
    } finally {
      await local?.close();
    }
    const data = join(root, "data"),
      backups = join(root, "backups"),
      file = join(data, "arrpilot.sqlite");
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const { key, cert, ca } = production
      ? await makeFixtureCertificate(hostname)
      : passkeyMode
        ? await makeFixtureCertificate("localhost")
        : await makeLoopbackMcpFixtureCertificate();
    const targets = [];
    edge = edgeServer({ key, cert }, (req, res) => {
      if (!backend) return res.writeHead(503).end();
      // Only paths (never sensitive request bodies or headers) are collected.
      targets.push(req.url);
      const outgoing = backendRequest(
        {
          host: "127.0.0.1",
          port: backend.address().port,
          path: req.url,
          method: req.method,
          headers: {
            ...Object.fromEntries(
              Object.entries(req.headers).filter(
                ([name]) =>
                  name !== "forwarded" &&
                  !name.startsWith("x-forwarded-") &&
                  name !== "x-real-ip" &&
                  name !== "via",
              ),
            ),
            "x-forwarded-proto": "https",
            "x-forwarded-for": "192.0.2.10",
          },
        },
        (reply) => {
          res.writeHead(reply.statusCode, reply.headers);
          reply.pipe(res);
        },
      );
      outgoing.on("error", () => {
        if (!res.headersSent) res.writeHead(503).end();
      });
      req.pipe(outgoing);
    }).listen(0, "127.0.0.1");
    await once(edge, "listening");
    const origin =
      "https://" +
      (production ? hostname : passkeyMode ? "localhost" : "127.0.0.1") +
      ":" +
      edge.address().port;
    if (production)
      admitted = await assembleProductionWebRuntime({
        ARRPILOT_RUNTIME_MODE: "production",
        ARRPILOT_PUBLIC_URL: origin,
        ARRPILOT_BIND_IP: "127.0.0.1",
        ARRPILOT_PORT: "8080",
        ARRPILOT_TRUST_PROXY: "127.0.0.1",
        ARRPILOT_DATA_PATH: data,
        ARRPILOT_BACKUP_PATH: backups,
        ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
        ARRPILOT_SESSION_SECRET: "cd".repeat(32),
      });
    else {
      // The browser fixture uses HTTPS loopback so it never needs DNS or an
      // external proxy. The production-only DNS/installation admission is
      // exercised separately by the trusted real TLS request test below.
      const lease = await acquireStartupDatabase(file);
      if (lease.status !== "verified")
        throw Error("fixture startup lease unavailable");
      const queue = createBoundedSerialOperationQueue();
      const enrollment = createWebInvitationEnrollment(
        lease,
        vault,
        (operation) => queue.run(null, operation),
      );
      const cookieBindingKey = createSecretKey(Buffer.alloc(32, 11));
      const edgeOptions = {
        origin,
        proxyAddresses: ["127.0.0.1"],
        cookieBindingKey,
      };
      const route = createWebInvitationRoutes(edgeOptions, enrollment);
      const reset = createWebPasswordReset(lease, vault.open, (operation) =>
        queue.run(null, operation),
      );
      const resetRoute = createWebPasswordResetRoutes(edgeOptions, reset);

      const login = createPrivateWebLogin(
        lease,
        vault.open,
        {},
        mfaPolicyMode ? vault : undefined,
      );
      const accountAdmin = adminWebMode
        ? createWebAccountAdministration(lease, vault.open, (op) =>
            queue.run(null, op),
          )
        : null;
      const firstFactor = mfaPolicyMode
        ? createFirstFactorManagement(lease, vault, (op) => queue.run(null, op))
        : null;
      const lifecycle = mfaPolicyMode
        ? createOwnMfaLifecycle(lease, vault.open, (op) => queue.run(null, op))
        : null;
      const page = sessionMode ? await loadLocalWebPreviewBundle() : null;
      const issued = new Set();
      const change = passwordChangeMode
        ? createWebPasswordChange(lease, vault.open, (operation) =>
            queue.run(null, operation),
          )
        : null;
      const webRecovery = webRecoveryMode
        ? createWebRecoveryCodeManagement(lease, vault.open, (op) =>
            queue.run(null, op),
          )
        : null;
      const rp = passkeyMode ? await createPasskeyRelyingParty(origin) : null;
      const passkeys = rp
        ? createWebPasskeyManagement(lease, vault.open, rp, (operation) =>
            queue.run(null, operation),
          )
        : null;
      const web = createLocalWebLoginRoutes({
        port: 8080,
        trustedEdge: edgeOptions,
        login: passkeys
          ? {
              ...login,
              beginPasskeyBrowser: (peer, token) =>
                login.beginPasskeyBrowser(peer, token, rp),
            }
          : login,
        resolveSession: sessionMode
          ? async (token) => {
              const session = await resolveWebSession(
                token,
                lease.readWebSession,
              );
              if (session) issued.add(token);
              else issued.delete(token);
              return session;
            }
          : async () => null,
        revokeSession: async () => false,
        ...(sessionMode
          ? {
              isSessionIssued: (token) => issued.has(token),
              readLocalWebSessions: lease.readLocalWebSessions,
              ...(adminWebMode
                ? {
                    readLocalAccountDirectory: lease.readLocalAccountDirectory,
                    webAccountAdministration: {
                      read: (actor, digest) =>
                        lease.readWebAdminInvitations(actor, digest),
                      mutate: (...args) => accountAdmin.mutate(...args),
                    },
                  }
                : {}),
              ...(mfaPolicyMode
                ? {
                    ownMfaLifecycle: {
                      read: (actor, digest) =>
                        lease.readOwnMfaView(actor, digest),
                      begin: (...args) => firstFactor.begin(...args),
                      confirm: async (...args) => {
                        const ok = await firstFactor.confirm(...args);
                        if (ok) issued.clear();
                        return ok;
                      },
                      cancel: (...args) => firstFactor.cancel(...args),
                      remove: async (...args) => {
                        const ok = await lifecycle.remove(...args);
                        if (ok) issued.clear();
                        return ok;
                      },
                      changePassword: async (...args) => {
                        const ok = await lifecycle.changePassword(...args);
                        if (ok) issued.clear();
                        return ok;
                      },
                    },
                  }
                : {}),
              ...(webRecoveryMode
                ? {
                    webRecoveryCodeManagement: {
                      count: (actor, digest) =>
                        lease.countOwnWebRecoveryCodes(actor, digest),
                      generate: (...args) => webRecovery.generate(...args),
                    },
                  }
                : {}),
              ...(passkeyMode
                ? {
                    passkeyManagement: {
                      list: (actor, digest) =>
                        lease.listOwnWebPasskeys(actor, digest),
                      begin: (...args) => passkeys.begin(...args),
                      cancel: (...args) => passkeys.cancel(...args),
                      complete: async (...args) => {
                        const accepted = await passkeys.complete(...args);
                        if (accepted) issued.clear();
                        return accepted;
                      },
                      revoke: async (...args) => {
                        const accepted = await passkeys.revoke(...args);
                        if (accepted) issued.clear();
                        return accepted;
                      },
                    },
                  }
                : {}),
              ...(passwordChangeMode
                ? { changeOwnWebPassword: (...args) => change.change(...args) }
                : {}),
              ...(extendedMode
                ? {
                    touchLocalWebSession: lease.touchLocalWebSession,
                    readSessionCookieLifetime: async (token) => {
                      const digest = readWebSessionDigest(token);
                      if (!digest) return null;
                      try {
                        const state = await lease.readWebSession(digest);
                        if (!state) return null;
                        const remaining = Number(
                          (state.absoluteExpiresAtMs - BigInt(Date.now())) /
                            1000n,
                        );
                        return remaining > 0 && remaining <= 30 * 86400
                          ? remaining
                          : null;
                      } finally {
                        digest.fill(0);
                      }
                    },
                  }
                : {}),
              revokeLocalWebSessions: async (...args) => {
                const result = await lease.revokeLocalWebSessions(...args);
                if (result?.changed) issued.clear();
                return result;
              },
              page: {
                ...page,
                html: page.html.replace(
                  "data-packaged-preview>",
                  extendedMode
                    ? passwordChangeMode
                      ? "data-packaged-preview data-private-web-sessions data-private-web-session-activity data-private-web-password-change" +
                        (passkeyMode ? " data-private-web-passkeys" : "") +
                        (mfaPolicyMode ? " data-private-own-mfa" : "") +
                        (webRecoveryMode
                          ? " data-private-web-recovery-codes"
                          : "") +
                        (adminWebMode
                          ? " data-private-account-directory"
                          : "") +
                        ">"
                      : "data-packaged-preview data-private-web-sessions data-private-web-session-activity>"
                    : "data-packaged-preview data-private-web-sessions>",
                ),
              },
            }
          : {}),
      });
      admitted = {
        async handler(req, res) {
          if (!(await route(req, res)) && !(await resetRoute(req, res)))
            await web(req, res);
        },
        async close() {
          try {
            accountAdmin?.close();
            firstFactor?.close();
            lifecycle?.close();
            webRecovery?.close();
            passkeys?.close();
            change?.close();
            reset.close();
            await enrollment.close();
            await queue.close();
            await login.close();
          } finally {
            await lease.release();
          }
        },
      };
    }
    backend = backendServer(
      (req, res) => void admitted.handler(req, res),
    ).listen(0, "127.0.0.1");
    await once(backend, "listening");
    const withDb = (fn) => {
      const db = new DatabaseSync(file, { readOnly: true });
      try {
        return fn(db);
      } finally {
        db.close();
      }
    };

    const send = (path, body, cookie, overrides = {}) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = edgeRequest(
          {
            host: "127.0.0.1",
            port: edge.address().port,
            ...(production
              ? { servername: hostname }
              : passkeyMode
                ? { servername: "localhost" }
                : {}),
            ca,
            headers: {
              Host: new globalThis.URL(origin).host,
              ...(payload
                ? {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                    Origin: origin,
                    "Sec-Fetch-Site": "same-origin",
                  }
                : {}),
              ...(cookie ? { Cookie: cookie } : {}),
              ...overrides,
            },
            path,
            method: payload ? "POST" : "GET",
          },
          (res) => {
            let result = "";
            res.setEncoding("utf8");
            res.on("data", (part) => {
              result += part;
            });
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                body: result,
                cookies: res.headers["set-cookie"] ?? [],
                headers: res.headers,
              }),
            );
          },
        );
        req.setTimeout(5000, () => req.destroy(Error("Fixture deadline")));
        req.on("error", reject);
        req.end(payload);
      });
    };
    const probe = await send(
      recoveryMode ? "/login" : resetMode ? "/password-reset" : "/invitation",
    );
    if (probe.status !== 200)
      throw Error("Fixture TLS edge returned " + probe.status);
    return {
      origin,
      invite: invitation?.token,
      adminId: seed.adminId,
      adminEmail: seed.email,
      adminPassword: seed.password,
      adminBackupCode,
      backupCodes,
      backupCode,
      targets,
      withDb,
      close,
      send,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

test("production admission consumes a single-use invitation through a real certificate-verified HTTPS edge", async () => {
  const f = await startFixture(true);
  try {
    const rejected = await f.send(
      "/api/v1/invitation/begin",
      { token: f.invite },
      undefined,
      { Origin: "https://other.invalid" },
    );
    expect(rejected.status).toBe(403);
    const start = await f.send("/api/v1/invitation/begin", { token: f.invite });
    expect(start.status).toBe(200);
    expect(JSON.parse(start.body)).toEqual({
      email: address,
      role: "observer",
      canSkipFactor: true,
    });
    const cookie = start.cookies[0].split(";")[0];
    const staged = await f.send(
      "/api/v1/invitation/password",
      { password },
      cookie,
    );
    expect(staged.status).toBe(200);
    const key = new globalThis.URL(
      JSON.parse(staged.body).setupUri,
    ).searchParams.get("secret");
    expect(key).toMatch(/^[A-Z2-7]{32}$/u);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM user_accounts WHERE email_normalized=?",
            )
            .get(address).n,
      ),
    ).toBe(0);
    const confirmed = await f.send(
      "/api/v1/invitation/confirm",
      { code: codeFor(key) },
      cookie,
    );
    expect(confirmed.status).toBe(204);
    expect(confirmed.cookies).toEqual([
      "__Host-arrpilot-invitation=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0",
    ]);
    expect(
      (await f.send("/api/v1/invitation/begin", { token: f.invite })).status,
    ).toBe(400);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM user_accounts WHERE email_normalized=?",
            )
            .get(address).n,
      ),
    ).toBe(1);
    expect(f.targets.every((target) => !target.includes(f.invite))).toBe(true);
  } finally {
    await f.close();
  }
});

for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale, () => {
    test.use({ locale });
    test("recipient completes a real imported invitation over local HTTPS without a session or source grant", async ({
      page,
      context,
    }) => {
      const f = await startFixture();
      try {
        const fr = locale.startsWith("fr");
        const external = [];
        page.on("request", (request) => {
          if (!request.url().startsWith(f.origin + "/"))
            external.push(new globalThis.URL(request.url()).origin);
        });
        const r = await page.goto(f.origin + "/invitation#" + f.invite);
        expect(r.status()).toBe(200);
        expect(r.headers()["cache-control"]).toBe("no-store");
        expect(r.headers()["referrer-policy"]).toBe("no-referrer");
        await expect(page.getByRole("heading")).toHaveText(
          fr ? "Invitation ArrPilot" : "ArrPilot invitation",
        );
        await expect(page.locator("#recipient")).toHaveText(address);
        await expect(page.locator("#recipient-role")).toHaveText(
          fr ? "Observateur" : "Observer",
        );
        expect(page.url()).toBe(f.origin + "/invitation");
        expect(f.targets.every((target) => !target.includes(f.invite))).toBe(
          true,
        );
        expect(
          await page.locator("body").evaluate((el) => el.scrollWidth),
        ).toBeLessThanOrEqual(page.viewportSize().width);
        let cookies = await context.cookies(f.origin);
        const challenge = cookies.find(
          (cookie) => cookie.name === "__Host-arrpilot-invitation",
        );
        expect(challenge?.secure).toBe(true);
        expect(challenge?.httpOnly).toBe(true);
        expect(challenge?.sameSite).toBe("Strict");
        expect(
          cookies.some((cookie) => cookie.name === "__Host-arrpilot-session"),
        ).toBe(false);
        await page.locator("#password").fill(password);
        await page.locator("#repeat").fill(password);
        await page.locator("#next-label").click();
        await expect(page.locator("#seed")).toBeVisible();
        const key = await page.locator("#seed").inputValue();
        expect(key).toMatch(/^[A-Z2-7]{32}$/u);
        await expect(page.locator("#password")).toHaveValue("");
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM user_accounts WHERE email_normalized=?",
                )
                .get(address).n,
          ),
        ).toBe(0);
        await page.locator("#code").fill(codeFor(key));
        await page.locator("#finish-label").click();
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Compte créé. Connecte-toi avec ton mot de passe et un nouveau code de vérification."
            : "Account created. Sign in with your password and a fresh verification code.",
        );
        await expect(page.locator("#seed")).toHaveValue("");
        await expect(page.locator("#code")).toHaveValue("");
        cookies = await context.cookies(f.origin);
        expect(
          cookies.some(
            (cookie) =>
              cookie.name === "__Host-arrpilot-invitation" ||
              cookie.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const account = f.withDb((db) =>
          db
            .prepare(
              "SELECT u.role_key,u.is_active,f.confirmed_at_ms,f.secret_envelope,(SELECT count(*) FROM arr_instance_grants g WHERE g.user_id=u.id) AS grants,(SELECT count(*) FROM web_sessions s WHERE s.user_id=u.id) AS sessions FROM user_accounts u JOIN totp_factors f ON u.id=f.user_id WHERE u.email_normalized=?",
            )
            .get(address),
        );
        expect(account).toMatchObject({
          role_key: "observer",
          is_active: 1,
          confirmed_at_ms: expect.any(Number),
          grants: 0,
          sessions: 0,
        });
        expect(account.secret_envelope).not.toContain(key);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM offline_account_invitations",
                )
                .get().n,
          ),
        ).toBe(0);
        await page.locator("#login-label").click();
        await expect(page).toHaveURL(f.origin + "/login");
        await page.goto(f.origin + "/invitation#" + f.invite);
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Invitation indisponible ou expirée. Demande un nouveau lien à l’administrateur."
            : "Invitation unavailable or expired. Ask the administrator for a new link.",
        );
        expect(f.targets.every((target) => !target.includes(f.invite))).toBe(
          true,
        );
        expect(external).toEqual([]);
      } finally {
        await f.close();
      }
    });
  });
}

test("production admission consumes a reset link and revokes existing sessions over verified HTTPS", async () => {
  const f = await startFixture(true, true);
  try {
    const body = {
      token: f.invite,
      password: resetPassword,
      code: resetCode(),
    };
    expect(
      (
        await f.send("/api/v1/password-reset", body, undefined, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    const success = await f.send("/api/v1/password-reset", body);
    expect(success.status).toBe(204);
    expect(success.cookies).toEqual([]);
    expect((await f.send("/api/v1/password-reset", body)).status).toBe(400);
    const credential = f.withDb((db) =>
      db
        .prepare(
          "SELECT c.password_hash,s.revoked_at_ms FROM account_password_credentials c JOIN web_sessions s ON s.user_id=c.user_id WHERE c.user_id=?",
        )
        .get(resetTarget),
    );
    expect(credential.revoked_at_ms).toBeGreaterThan(0);
    expect(await verifyPassword(resetPassword, credential.password_hash)).toBe(
      true,
    );
    expect(
      f.withDb(
        (db) =>
          db.prepare("SELECT count(*) AS n FROM password_reset_links").get().n,
      ),
    ).toBe(0);
    expect(f.targets.every((target) => !target.includes(f.invite))).toBe(true);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " reset", () => {
    test.use({ locale });
    test("recipient resets their password using one link and existing authenticator over local HTTPS", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, true);
      try {
        const fr = locale.startsWith("fr");
        const external = [];
        page.on("request", (request) => {
          if (!request.url().startsWith(f.origin + "/"))
            external.push(new globalThis.URL(request.url()).origin);
        });
        const r = await page.goto(f.origin + "/password-reset#" + f.invite);
        expect(r.status()).toBe(200);
        expect(r.headers()["cache-control"]).toBe("no-store");
        expect(r.headers()["referrer-policy"]).toBe("no-referrer");
        await expect(page.getByRole("heading")).toHaveText(
          fr ? "Réinitialiser le mot de passe" : "Reset password",
        );
        await expect(page.locator("#password")).toBeVisible();
        expect(page.url()).toBe(f.origin + "/password-reset");
        expect(
          await page.locator("body").evaluate((el) => el.scrollWidth),
        ).toBeLessThanOrEqual(page.viewportSize().width);
        await page.locator("#password").fill(resetPassword);
        await page.locator("#repeat").fill(resetPassword);
        await page.locator("#code").fill(resetCode());
        await page.locator("#confirm-label").click();
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Mot de passe réinitialisé. Tes anciennes sessions et autorisations MCP sont révoquées. Connecte-toi avec ton nouveau mot de passe et un nouveau code."
            : "Password reset. Your old sessions and MCP grants have been revoked. Sign in with your new password and a fresh code.",
        );
        await expect(page.locator("#password")).toHaveValue("");
        await expect(page.locator("#code")).toHaveValue("");
        expect(
          (await context.cookies(f.origin)).some(
            (cookie) => cookie.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const account = f.withDb((db) =>
          db
            .prepare(
              "SELECT c.password_hash,s.revoked_at_ms,f.confirmed_at_ms FROM account_password_credentials c JOIN web_sessions s ON s.user_id=c.user_id JOIN totp_factors f ON f.user_id=c.user_id WHERE c.user_id=?",
            )
            .get(resetTarget),
        );
        expect(account.revoked_at_ms).toBeGreaterThan(0);
        expect(account.confirmed_at_ms).toBeGreaterThan(0);
        expect(await verifyPassword(resetPassword, account.password_hash)).toBe(
          true,
        );
        expect(
          f.withDb(
            (db) =>
              db.prepare("SELECT count(*) AS n FROM password_reset_links").get()
                .n,
          ),
        ).toBe(0);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='password-reset-link'",
                )
                .get(resetTarget).n,
          ),
        ).toBe(1);
        await page.locator("#login-label").click();
        await expect(page).toHaveURL(f.origin + "/login");
        await page.goto(f.origin + "/password-reset#" + f.invite);
        await page.locator("#password").fill(password);
        await page.locator("#repeat").fill(password);
        await page.locator("#code").fill(resetCode());
        await page.locator("#confirm-label").click();
        await expect(page.locator("#status")).toHaveText(
          fr
            ? "Lien ou preuve indisponible. Rouvre ton lien ou demande un nouveau lien à l’administrateur."
            : "The link or proof is unavailable. Reopen your link or ask the administrator for another.",
        );
        expect(f.targets.every((target) => !target.includes(f.invite))).toBe(
          true,
        );
        expect(external).toEqual([]);
      } finally {
        await f.close();
      }
    });
  });
}

test("production login consumes a recovery code only after current password proof, over certificate-verified HTTPS", async () => {
  const f = await startFixture(true, false, true);
  try {
    const code = f.backupCode;
    expect(code).toMatch(/^arc1_[A-Za-z0-9_-]{22}$/u);
    expect((await f.send("/api/v1/demo/login/recovery", { code })).status).toBe(
      401,
    );
    const pw = await f.send("/api/v1/demo/login/password", {
      email: address,
      password: oldPassword,
    });
    expect(pw.status).toBe(204);
    const challenge = pw.cookies[0].split(";")[0];
    expect(
      (
        await f.send("/api/v1/demo/login/recovery", { code }, challenge, {
          Origin: "https://another.invalid",
        })
      ).status,
    ).toBe(403);
    const before = f.withDb(
      (db) =>
        db
          .prepare(
            "SELECT last_accepted_step FROM totp_factors WHERE user_id=?",
          )
          .get(resetTarget).last_accepted_step,
    );
    const complete = await f.send(
      "/api/v1/demo/login/recovery",
      { code },
      challenge,
    );
    expect(complete.status).toBe(204);
    const session = complete.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    expect(
      (await f.send("/api/v1/demo/session", undefined, session)).status,
    ).toBe(204);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=?",
            )
            .get(resetTarget).n,
      ),
    ).toBe(9);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT last_accepted_step FROM totp_factors WHERE user_id=?",
            )
            .get(resetTarget).last_accepted_step,
      ),
    ).toBe(before);
    const fresh = await f.send("/api/v1/demo/login/password", {
      email: address,
      password: oldPassword,
    });
    expect(fresh.status).toBe(204);
    expect(
      (
        await f.send(
          "/api/v1/demo/login/recovery",
          { code },
          fresh.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(401);
    expect(f.targets.every((target) => !target.includes(code))).toBe(true);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " recovery", () => {
    test.use({ locale });
    test("recipient signs in from recovery-code control without changing the existing authenticator", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true);
      try {
        const fr = locale.startsWith("fr"),
          code = f.backupCode;
        const external = [];
        page.on("request", (request) => {
          if (!request.url().startsWith(f.origin + "/"))
            external.push(new globalThis.URL(request.url()).origin);
        });
        const r = await page.goto(f.origin + "/login");
        expect(r.status()).toBe(200);
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await expect(page.locator("#recovery-choice")).toHaveText(
          fr ? "Utiliser un code de secours" : "Use a recovery code",
        );
        await expect(page.locator("#recovery-choice")).toBeVisible();
        await page.locator("#recovery-choice").click();
        await expect(page.locator("#factor-label")).toHaveText(
          fr ? "Code de secours à usage unique" : "Single-use recovery code",
        );
        await page.locator("#code").fill(code);
        const result = page.waitForResponse(
          (res) => res.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await result).status()).toBe(204);
        await expect
          .poll(async () =>
            (await context.cookies(f.origin)).some(
              (cookie) =>
                cookie.name === "__Host-arrpilot-session" &&
                cookie.httpOnly &&
                cookie.secure,
            ),
          )
          .toBe(true);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=?",
                )
                .get(resetTarget).n,
          ),
        ).toBe(9);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='recovery-code-used'",
                )
                .get(resetTarget).n,
          ),
        ).toBe(1);
        expect(f.targets.every((target) => !target.includes(code))).toBe(true);
        expect(external).toEqual([]);
      } finally {
        await f.close();
      }
    });
  });
}

test("production Web session list and revocation are owner-only over verified HTTPS", async () => {
  const f = await startFixture(true, false, true, true);
  try {
    const signIn = async (code) => {
      const p = await f.send("/api/v1/demo/login/password", {
        email: address,
        password: oldPassword,
      });
      expect(p.status).toBe(204);
      const r = await f.send(
        "/api/v1/demo/login/recovery",
        { code },
        p.cookies[0].split(";")[0],
      );
      expect(r.status).toBe(204);
      return r.cookies
        .find((c) => c.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
    };
    const a = await signIn(f.backupCodes[0]);
    const b = await signIn(f.backupCodes[1]);
    const path = "/api/v1/private/web-sessions",
      revoke = path + "/revoke";
    expect((await f.send(path)).status).toBe(401);
    const listed = await f.send(path + "?page=1", undefined, a);
    expect(listed.status).toBe(200);
    expect(listed.body).not.toMatch(
      /token|digest|password|fixture-existing-recipient/iu,
    );
    const info = JSON.parse(listed.body);
    expect(info.total).toBe(3);
    expect(info.items[0].current).toBe(true);
    expect(info.items.some((i) => i.id === fixtureAdminSessionId)).toBe(false);
    const bList = JSON.parse((await f.send(path, undefined, b)).body);
    const bId = bList.items[0].id;
    expect(
      (
        await f.send(revoke, { id: bId }, a, {
          Origin: "https://another.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      JSON.parse((await f.send(revoke, { id: fixtureAdminSessionId }, a)).body),
    ).toEqual({ current: false, changed: 0 });
    expect(JSON.parse((await f.send(revoke, { id: bId }, a)).body)).toEqual({
      current: false,
      changed: 1,
    });
    expect((await f.send(path, undefined, b)).status).toBe(401);
    expect((await f.send(path, undefined, a)).status).toBe(200);
    const global = await f.send(revoke, { all: true }, a);
    expect(global.status).toBe(200);
    expect(JSON.parse(global.body)).toEqual({ current: true, changed: 2 });
    expect(
      global.cookies.some(
        (c) =>
          c.startsWith("__Host-arrpilot-session=") && c.includes("Max-Age=0"),
      ),
    ).toBe(true);
    expect((await f.send(path, undefined, a)).status).toBe(401);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web sessions", () => {
    test.use({ locale });
    test("owner can review and revoke sessions using the actual Web panel", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true);
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        const login = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await login).status()).toBe(204);
        const panel = page.locator(
          'section[aria-labelledby="web-session-title"]',
        );
        await expect(panel).toBeVisible();
        // Packaged preview intentionally defaults to French independently of
        // browser language; exercise the real language selector for English.
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await expect(
          panel.getByText(fr ? "Session actuelle" : "Current session", {
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          panel.getByText(fr ? "Autre session" : "Other session", {
            exact: true,
          }),
        ).toBeVisible();
        await panel
          .getByRole("button", {
            name: fr ? "Fermer cette session" : "Revoke this session",
          })
          .click();
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer" : "Confirm",
            exact: true,
          })
          .click();
        await expect(
          panel.getByText(fr ? "Autre session" : "Other session", {
            exact: true,
          }),
        ).toHaveCount(0);
        await panel
          .getByRole("button", {
            name: fr ? "Fermer toutes mes sessions" : "Revoke all my sessions",
          })
          .click();
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer" : "Confirm",
            exact: true,
          })
          .click();
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        expect(
          f.withDb(
            (db) =>
              db
                .prepare(
                  "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
                )
                .get(resetTarget).n,
          ),
        ).toBe(0);
      } finally {
        await f.close();
      }
    });
  });
}

test("production prolonged session is bound to the password proof and explicit same-origin activity over verified HTTPS", async () => {
  const f = await startFixture(true, false, true, true, true);
  try {
    const path = "/api/v1/demo/login/",
      activity = "/api/v1/private/web-session/activity";
    const p0 = await f.send(path + "password", {
      email: address,
      password: oldPassword,
      prolonged: "true",
    });
    expect(p0.status).toBe(400);
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
      prolonged: true,
    });
    expect(p.status).toBe(204);
    const challenge = p.cookies[0].split(";")[0];
    const bad = await f.send(
      path + "recovery",
      { code: f.backupCodes[0], prolonged: false },
      challenge,
    );
    expect(bad.status).toBe(400);
    const r = await f.send(
      path + "recovery",
      { code: f.backupCodes[0] },
      challenge,
    );
    expect(r.status).toBe(204);
    const cookie = r.cookies.find((c) =>
      c.startsWith("__Host-arrpilot-session="),
    );
    const maxAge = Number(/Max-Age=(\d+)/u.exec(cookie)?.[1]);
    expect(maxAge).toBeGreaterThan(29 * 86400);
    expect(maxAge).toBeLessThanOrEqual(30 * 86400);
    const token = cookie.split(";")[0];
    const read = () =>
      f.withDb((db) =>
        db
          .prepare(
            "SELECT created_at_ms,last_activity_at_ms,absolute_expires_at_ms FROM web_sessions WHERE user_id=? ORDER BY created_at_ms DESC LIMIT 1",
          )
          .get(resetTarget),
      );
    const before = read();
    expect(before.absolute_expires_at_ms - before.created_at_ms).toBe(
      30 * 86400000,
    );
    expect(
      (await f.send(activity, {}, token, { Origin: "https://another.invalid" }))
        .status,
    ).toBe(403);
    expect((await f.send(activity, {})).status).toBe(401);
    expect((await f.send(activity, {}, token)).status).toBe(204);
    expect(read().absolute_expires_at_ms).toBe(before.absolute_expires_at_ms);
    const p2 = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const r2 = await f.send(
      path + "recovery",
      { code: f.backupCodes[1] },
      p2.cookies[0].split(";")[0],
    );
    expect(r2.status).toBe(204);
    const standardAge = Number(
      /Max-Age=(\d+)/u.exec(
        r2.cookies.find((c) => c.startsWith("__Host-arrpilot-session=")),
      )?.[1],
    );
    expect(standardAge).toBeGreaterThan(23 * 3600);
    expect(standardAge).toBeLessThanOrEqual(86400);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " prolonged session", () => {
    test.use({ locale });
    test("prolonged login checkbox and explicit foreground activity use real browser cookies", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true, true);
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        const box = page.getByRole("checkbox", {
          name: fr ? /Rester connecté/u : /Stay signed in/u,
        });
        await expect(box).toBeVisible();
        await expect(box).not.toBeChecked();
        await box.check();
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        const login = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await login).status()).toBe(204);
        await expect(
          page.locator('section[aria-labelledby="web-session-title"]'),
        ).toBeVisible();
        const c = (await context.cookies(f.origin)).find(
          (c) => c.name === "__Host-arrpilot-session",
        );
        expect(c.httpOnly && c.secure).toBe(true);
        expect(c.expires - Math.floor(Date.now() / 1000)).toBeGreaterThan(
          29 * 86400,
        );
        const foreground = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/web-session/activity",
        );
        await page.getByRole("combobox", { name: /Langue|Language/u }).click();
        expect((await foreground).status()).toBe(204);
        expect(
          f.targets.filter((t) => t === "/api/v1/private/web-session/activity"),
        ).toHaveLength(1);
      } finally {
        await f.close();
      }
    });
  });
}

test("production owner changes password only with current password and fresh MFA over verified HTTPS", async () => {
  const f = await startFixture(true, false, true, true, true, true);
  try {
    const path = "/api/v1/demo/login/";
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const r = await f.send(
      path + "recovery",
      { code: f.backupCode },
      p.cookies[0].split(";")[0],
    );
    expect(r.status).toBe(204);
    const session = r.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const endpoint = "/api/v1/private/account/password";
    const change = {
      current: oldPassword,
      next: resetPassword,
      repeat: resetPassword,
      code: resetCode(),
    };
    expect((await f.send(endpoint, change)).status).toBe(401);
    expect(
      (
        await f.send(endpoint, change, session, {
          Origin: "https://wrong.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await f.send(
          endpoint,
          { ...change, current: "Incorrect fixture password" },
          session,
        )
      ).status,
    ).toBe(401);
    const consumedCode = resetCode();
    const result = await f.send(
      endpoint,
      { ...change, code: consumedCode },
      session,
    );
    expect(result.status).toBe(204);
    expect(result.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, session)).status,
    ).toBe(401);
    expect(
      (
        await f.send(path + "password", {
          email: address,
          password: oldPassword,
        })
      ).status,
    ).toBe(401);
    const next = await f.send(path + "password", {
      email: address,
      password: resetPassword,
    });
    expect(next.status).toBe(204);
    // The consumed step cannot authenticate the newly accepted password.
    // The following fresh step is tested deterministically in the DB proof registry;
    // the production clock must not accept a future TOTP step.
    const logged = await f.send(
      path + "totp",
      { code: consumedCode },
      next.cookies[0].split(";")[0],
    );
    expect(logged.status).toBe(401);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM arr_account_security_notifications WHERE user_id=? AND code='password-changed-web'",
            )
            .get(resetTarget).n,
      ),
    ).toBe(1);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM account_recovery_codes WHERE user_id=?",
            )
            .get(resetTarget).n,
      ),
    ).toBe(0);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web password change", () => {
    test.use({ locale });
    test("account holder changes password through real Web security form and is signed out", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true, true, true);
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        const login = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await login).status()).toBe(204);
        const panel = page.locator(
          'section[aria-labelledby="own-password-title"]',
        );
        await expect(panel).toBeVisible();
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await expect(panel.getByRole("heading")).toHaveText(
          fr ? "Changer mon mot de passe" : "Change my password",
        );
        await panel.locator('[name="current"]').fill(oldPassword);
        await panel.locator('[name="next"]').fill(resetPassword);
        await panel.locator('[name="repeat"]').fill(resetPassword);
        await panel.locator('[name="code"]').fill(resetCode());
        const changed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/account/password",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Changer et me déconnecter" : "Change and sign out",
          })
          .click();
        expect((await changed).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const row = f.withDb((db) =>
          db
            .prepare(
              "SELECT password_hash FROM account_password_credentials WHERE user_id=?",
            )
            .get(resetTarget),
        );
        expect(await verifyPassword(resetPassword, row.password_hash)).toBe(
          true,
        );
        expect(await verifyPassword(oldPassword, row.password_hash)).toBe(
          false,
        );
      } finally {
        await f.close();
      }
    });
  });
}

test("production owner enrolls a passkey after fresh password and TOTP and signs in with a real signed assertion over HTTPS", async () => {
  const f = await startFixture(true, false, true, true, true, true, true);
  try {
    const path = "/api/v1/demo/login/",
      endpoint = "/api/v1/private/account/passkeys";
    const authenticator = fixtureAuthenticator(
      f.origin,
      new globalThis.URL(f.origin).hostname,
    );
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const challenge = p.cookies[0].split(";")[0];
    const r = await f.send(
      path + "recovery",
      { code: f.backupCode },
      challenge,
    );
    expect(r.status).toBe(204);
    const session = r.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const proof = { password: oldPassword, code: resetCode() };
    expect((await f.send(endpoint + "/begin", proof)).status).toBe(401);
    expect(
      (
        await f.send(endpoint + "/begin", proof, session, {
          Origin: "https://wrong.invalid",
        })
      ).status,
    ).toBe(403);
    const prepared = await f.send(endpoint + "/begin", proof, session);
    expect(prepared.status).toBe(200);
    const { token, options } = JSON.parse(prepared.body);
    expect(options.rp.id).toBe(new globalThis.URL(f.origin).hostname);
    const reg = authenticator.registration(options.challenge);
    const done = await f.send(
      endpoint + "/complete",
      { token, response: reg },
      session,
    );
    expect(done.status).toBe(204);
    expect(done.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect((await f.send(endpoint, undefined, session)).status).toBe(401);
    expect((await f.send(path + "passkey/options", {})).status).toBe(401);
    const next = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const cookie = next.cookies[0].split(";")[0];
    const begin = await f.send(path + "passkey/options", {}, cookie);
    expect(begin.status).toBe(200);
    const opts = JSON.parse(begin.body);
    const assertion = authenticator.assertion(opts.challenge, 1);
    const login = await f.send(path + "passkey", assertion, cookie);
    expect(login.status).toBe(204);
    expect((await f.send(path + "passkey", assertion, cookie)).status).toBe(
      401,
    );
    const fresh = login.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const list = await f.send(endpoint, undefined, fresh);
    expect(list.status).toBe(200);
    const listed = JSON.parse(list.body).items;
    expect(listed).toHaveLength(1);
    expect(listed[0].lastUsedAtMs).toBeGreaterThan(0);
    expect(list.body).not.toContain(authenticator.id);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM account_passkey_credentials WHERE user_id=?",
            )
            .get(resetTarget).n,
      ),
    ).toBe(1);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web passkeys", () => {
    test.use({ locale });
    test("virtual authenticator registers and signs in through the real Web UI", async ({
      page,
      context,
    }) => {
      const f = await startFixture(false, false, true, true, true, true, true);
      const cdp = await context.newCDPSession(page);
      let authenticatorId;
      try {
        await cdp.send("WebAuthn.enable");
        ({ authenticatorId } = await cdp.send(
          "WebAuthn.addVirtualAuthenticator",
          {
            options: {
              protocol: "ctap2",
              transport: "usb",
              hasResidentKey: true,
              hasUserVerification: true,
              isUserVerified: true,
              automaticPresenceSimulation: true,
            },
          },
        ));
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.backupCode);
        await page.locator('button[type="submit"]').click();
        const panel = page.locator(
          'section[aria-labelledby="own-passkeys-title"]',
        );
        await expect(panel).toBeVisible();
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await panel
          .getByRole("button", {
            name: fr ? "Ajouter une clé d’accès" : "Add a passkey",
          })
          .click();
        await panel.locator('[name="password"]').fill(oldPassword);
        await panel.locator('[name="code"]').fill(resetCode());
        const registered = page.waitForResponse(
          (r) =>
            r.url() === f.origin + "/api/v1/private/account/passkeys/complete",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Enregistrer la clé" : "Register passkey",
          })
          .click();
        expect((await registered).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        await page.locator("#email").fill(address);
        await page.locator("#password").fill(oldPassword);
        await page.locator('button[type="submit"]').click();
        await expect(page.locator("#code")).toBeVisible();
        const authenticated = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/passkey",
        );
        await page.locator("#passkey-choice").click();
        expect((await authenticated).status()).toBe(204);
        await expect(panel).toBeVisible();
        await expect(
          panel.getByRole("button", {
            name: /Révoquer cette clé|Revoke this passkey/u,
          }),
        ).toHaveCount(1);
        expect(
          (await cdp.send("WebAuthn.getCredentials", { authenticatorId }))
            .credentials,
        ).toHaveLength(1);
      } finally {
        if (authenticatorId)
          await cdp.send("WebAuthn.removeVirtualAuthenticator", {
            authenticatorId,
          });
        await cdp.detach();
        await f.close();
      }
    });
  });
}
test("production owner regenerates one-time recovery codes over verified HTTPS and old set cannot sign in", async () => {
  const f = await startFixture(
    true,
    false,
    true,
    true,
    true,
    true,
    false,
    true,
  );
  try {
    const path = "/api/v1/demo/login/",
      endpoint = "/api/v1/private/account/recovery-codes";
    const p = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const oldChallenge = p.cookies[0].split(";")[0];
    const logged = await f.send(
      path + "recovery",
      { code: f.backupCode },
      oldChallenge,
    );
    expect(logged.status).toBe(204);
    const session = logged.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const before = await f.send(endpoint, undefined, session);
    expect(JSON.parse(before.body)).toEqual({ remaining: 9 });
    expect(before.body).not.toContain(f.backupCodes[1]);
    const proof = { password: oldPassword, code: resetCode(), confirmed: true };
    expect((await f.send(endpoint + "/generate", proof)).status).toBe(401);
    expect(
      (
        await f.send(
          endpoint + "/generate",
          { ...proof, confirmed: false },
          session,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await f.send(endpoint + "/generate", proof, session, {
          Origin: "https://wrong.invalid",
        })
      ).status,
    ).toBe(403);
    const generated = await f.send(endpoint + "/generate", proof, session);
    expect(generated.status).toBe(200);
    expect(generated.headers["cache-control"]).toBe("no-store");
    const { codes } = JSON.parse(generated.body);
    expect(codes).toHaveLength(10);
    expect(codes.every((c) => !f.backupCodes.includes(c))).toBe(true);
    expect((await f.send(endpoint + "/generate", proof, session)).status).toBe(
      401,
    );
    const after = await f.send(endpoint, undefined, session);
    expect(after.status).toBe(200);
    expect(JSON.parse(after.body)).toEqual({ remaining: 10 });
    expect(after.body).not.toContain(codes[0]);
    const fresh = await f.send(path + "password", {
      email: address,
      password: oldPassword,
    });
    const challenge = fresh.cookies[0].split(";")[0];
    expect(
      (await f.send(path + "recovery", { code: f.backupCodes[1] }, challenge))
        .status,
    ).toBe(401);
    const accepted = await f.send(
      path + "recovery",
      { code: codes[0] },
      challenge,
    );
    expect(accepted.status).toBe(204);
    expect(
      JSON.parse((await f.send(endpoint, undefined, session)).body),
    ).toEqual({ remaining: 9 });
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT revoked_at_ms FROM web_sessions WHERE id=?")
            .get(fixtureAdminSessionId).revoked_at_ms,
      ),
    ).toBeNull();
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web recovery code management", () => {
    test.use({ locale });
    test("owner regenerates recovery codes once through Web UI and uses a new code in another session", async ({
      page,
      context,
    }) => {
      const f = await startFixture(
        false,
        false,
        true,
        true,
        true,
        true,
        false,
        true,
      );
      try {
        const fr = locale.startsWith("fr");
        const login = async (code) => {
          await page.goto(f.origin + "/login");
          await page.locator("#email").fill(address);
          await page.locator("#password").fill(oldPassword);
          await page.locator('button[type="submit"]').click();
          await page.locator("#recovery-choice").click();
          await page.locator("#code").fill(code);
          await page.locator('button[type="submit"]').click();
        };
        await login(f.backupCode);
        const panel = page.locator(
          'section[aria-labelledby="own-recovery-codes-title"]',
        );
        await expect(panel).toBeVisible();
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await expect(panel.locator("strong")).toHaveText("9");
        await panel
          .getByRole("button", {
            name: fr ? "Générer dix nouveaux codes" : "Generate ten new codes",
          })
          .click();
        await panel.locator('[name="password"]').fill(oldPassword);
        await panel.locator('[name="code"]').fill(resetCode());
        await panel.locator('[name="confirmed"]').check();
        const generation = page.waitForResponse(
          (r) =>
            r.url() ===
            f.origin + "/api/v1/private/account/recovery-codes/generate",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer le renouvellement" : "Confirm regeneration",
          })
          .click();
        expect((await generation).status()).toBe(200);
        const list = panel.locator("ol code");
        await expect(list).toHaveCount(10);
        const newCode = await list.first().textContent();
        expect(newCode).toMatch(/^arc1_/u);
        await panel
          .getByRole("button", {
            name: fr
              ? "J’ai conservé mes codes, masquer"
              : "I have saved my codes, hide them",
          })
          .click();
        await expect(list).toHaveCount(0);
        await page.reload();
        await expect(panel.locator("strong")).toHaveText("10");
        await expect(list).toHaveCount(0);
        // Independent browser authentication, without logging any code or
        // using it as a locator in snapshots.
        await context.clearCookies();
        await login(newCode);
        await expect(panel.locator("strong")).toHaveText("9");
      } finally {
        await f.close();
      }
    });
  });
}

test("administrator policy allows an invited observer to choose password-only and tightening immediately revokes the session over verified HTTPS", async () => {
  // The new authenticator's confirmation step is consumed. This new scenario
  // deliberately waits for a genuinely fresh 30-second step, not a bypass.
  test.setTimeout(65000);
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
  );
  try {
    const invitation = "/api/v1/invitation/",
      login = "/api/v1/demo/login/",
      policy = "/api/v1/private/admin/mfa-policy";
    const admitted = await f.send(invitation + "begin", { token: f.invite });
    expect(admitted.status).toBe(200);
    expect(JSON.parse(admitted.body)).toEqual({
      email: address,
      role: "observer",
      canSkipFactor: true,
    });
    const inviteCookie = admitted.cookies[0].split(";")[0];
    const created = await f.send(
      invitation + "password",
      { password, withoutMfa: true },
      inviteCookie,
    );
    expect(created.status).toBe(200);
    expect(JSON.parse(created.body)).toEqual({ completed: true });
    expect(created.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    const identity = f.withDb((db) =>
      db
        .prepare(
          "SELECT u.id,count(f.id) AS factors FROM user_accounts u LEFT JOIN totp_factors f ON f.user_id=u.id WHERE u.email_normalized=? GROUP BY u.id",
        )
        .get(address),
    );
    expect(identity?.factors).toBe(0);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT count(*) AS n FROM web_sessions WHERE user_id=?")
            .get(identity.id).n,
      ),
    ).toBe(0);
    const proof = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(proof.status).toBe(204);
    expect(proof.headers["x-arrpilot-password-only"]).toBe("allowed");
    const challenge = proof.cookies[0].split(";")[0];
    expect(
      (
        await f.send(login + "password-only", {}, challenge, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    const signed = await f.send(login + "password-only", {}, challenge);
    expect(signed.status).toBe(204);
    const session = signed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, session)).status,
    ).toBe(200);
    expect((await f.send(policy, undefined, session)).status).toBe(403);
    const admin = await f.send(login + "password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    expect(admin.status).toBe(204);
    expect(admin.headers["x-arrpilot-password-only"]).toBeUndefined();
    const adminChallenge = admin.cookies[0].split(";")[0];
    expect(
      (await f.send(login + "password-only", {}, adminChallenge)).status,
    ).toBe(401);
    const strong = await f.send(
      login + "recovery",
      { code: f.adminBackupCode },
      adminChallenge,
    );
    expect(strong.status).toBe(204);
    const adminCookie = strong.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const read = await f.send(policy, undefined, adminCookie);
    expect(read.status).toBe(200);
    const current = JSON.parse(read.body);
    expect(current.mode).toBe("administrator");
    const changed = await f.send(
      policy + "/change",
      {
        next: "all",
        revision: current.revision,
        password: f.adminPassword,
        code: localPreviewFixtureCode(),
        confirmed: true,
      },
      adminCookie,
    );
    expect(changed.status).toBe(200);
    expect(JSON.parse(changed.body)).toMatchObject({
      mode: "all",
      revokedSessions: 1,
    });
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, session)).status,
    ).toBe(401);
    const after = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(after.status).toBe(204);
    expect(after.headers["x-arrpilot-password-only"]).toBeUndefined();
    expect(after.headers["x-arrpilot-enrollment"]).toBe("enrollment-required");
    expect(
      (
        await f.send(
          login + "password-only",
          {},
          after.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(401);
    const enrollmentCookie = after.cookies[0].split(";")[0];
    expect(
      (
        await f.send(login + "enroll/begin", {}, enrollmentCookie, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    const begin = await f.send(login + "enroll/begin", {}, enrollmentCookie);
    expect(begin.status).toBe(200);
    const setup = JSON.parse(begin.body).setupUri;
    const secret = new globalThis.URL(setup).searchParams.get("secret");
    expect(secret).toMatch(/^[A-Z2-7]{32}$/u);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
            )
            .get(identity.id).n,
      ),
    ).toBe(0);
    const confirmedAt = Date.now();
    const completed = await f.send(
      login + "enroll/confirm",
      { code: codeFor(secret, confirmedAt) },
      enrollmentCookie,
    );
    expect(completed.status).toBe(204);
    expect(completed.cookies.every((c) => c.includes("Max-Age=0"))).toBe(true);
    expect(
      completed.cookies.some((c) => c.startsWith("__Host-arrpilot-session=")),
    ).toBe(false);
    expect(
      (
        await f.send(
          login + "enroll/confirm",
          { code: codeFor(secret, confirmedAt) },
          enrollmentCookie,
        )
      ).status,
    ).toBe(401);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare(
              "SELECT count(*) AS n FROM web_sessions WHERE user_id=? AND revoked_at_ms IS NULL",
            )
            .get(identity.id).n,
      ),
    ).toBe(0);
    const relogin = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(relogin.status).toBe(204);
    expect(relogin.headers["x-arrpilot-enrollment"]).toBeUndefined();
    // Confirmation consumed this step. Wait for the next physical clock
    // boundary; the production verifier still rejects future/replayed codes.
    const remaining = Math.max(
      0,
      (Math.floor(confirmedAt / 30000) + 1) * 30000 - Date.now() + 350,
    );
    if (remaining > 0)
      await new Promise((resolve) => globalThis.setTimeout(resolve, remaining));
    const verified = await f.send(
      login + "totp",
      { code: codeFor(secret) },
      relogin.cookies[0].split(";")[0],
    );
    expect(verified.status).toBe(204);
  } finally {
    await f.close();
  }
});

async function openWeakMfaBrowser(locale, page) {
  const f = await startFixture(
    false,
    false,
    false,
    true,
    true,
    true,
    true,
    false,
    true,
  );
  try {
    const fr = locale.startsWith("fr"),
      login = "/api/v1/demo/login/",
      invitation = "/api/v1/invitation/",
      password = "A fictional invited account password",
      newPassword = "A different fictional invited account password";
    const invitationAdmitted = await f.send(invitation + "begin", {
      token: f.invite,
    });
    expect(invitationAdmitted.status).toBe(200);
    expect(
      (
        await f.send(
          invitation + "password",
          { password, withoutMfa: true },
          invitationAdmitted.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(200);
    const signIn = async (p) => {
      await page.goto(f.origin + "/login");
      await page.locator("#email").fill(address);
      await page.locator("#password").fill(p);
      await page.locator('button[type="submit"]').click();
      await expect(page.locator("#password-only-choice")).toBeVisible();
      const session = page.waitForResponse(
        (r) => r.url() === f.origin + login + "password-only",
      );
      await page.locator("#password-only-choice").click();
      expect((await session).status()).toBe(204);
    };
    await signIn(password);
    const panel = page.locator('section[aria-labelledby="own-mfa-title"]'),
      pwd = page.locator('section[aria-labelledby="own-password-title"]');
    await expect(panel).toBeVisible();
    await page
      .getByRole("combobox", { name: /Langue|Language/u })
      .selectOption(fr ? "fr" : "en");
    await expect(panel.getByRole("heading")).toHaveText(
      fr ? "Sécurité de mon compte" : "My account security",
    );
    await expect(
      page.locator('section[aria-labelledby="own-passkeys-title"]'),
    ).toHaveCount(0);
    await expect(pwd.locator('[name="code"]')).toHaveCount(0);
    return { f, fr, password, newPassword, panel, pwd, signIn };
  } catch (e) {
    await f.close();
    throw e;
  }
}
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " optional MFA owner lifecycle", () => {
    test.use({ locale });
    test("password-only invited user changes password and signs in with the new password from the Web security panel", async ({
      page,
      context,
    }) => {
      const { f, fr, password, newPassword, panel, pwd, signIn } =
        await openWeakMfaBrowser(locale, page);
      try {
        await pwd.locator('[name="current"]').fill(password);
        await pwd.locator('[name="next"]').fill(newPassword);
        await pwd.locator('[name="repeat"]').fill(newPassword);
        const changed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/account/mfa/password",
        );
        await pwd
          .getByRole("button", {
            name: fr ? "Changer et me déconnecter" : "Change and sign out",
          })
          .click();
        expect((await changed).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        await signIn(newPassword);
        await expect(panel).toBeVisible();
      } finally {
        await f.close();
      }
    });
    test("password-only invited user enrolls first factor from the Web security panel", async ({
      page,
      context,
    }) => {
      const { f, fr, password, panel } = await openWeakMfaBrowser(locale, page);
      try {
        await panel.locator('[name="password"]').fill(password);
        await panel
          .getByRole("button", {
            name: fr
              ? "Activer la double authentification"
              : "Enable two-factor authentication",
          })
          .click();
        const secretElement = panel.locator(".setup-secret");
        await expect(secretElement).toBeVisible();
        const secret = new globalThis.URL(
          await secretElement.textContent(),
        ).searchParams.get("secret");
        expect(secret).toMatch(/^[A-Z2-7]{32}$/u);
        await panel.locator('[name="code"]').fill(codeFor(secret));
        const confirmed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/private/account/mfa/confirm",
        );
        await panel
          .getByRole("button", {
            name: fr
              ? "Confirmer et me reconnecter"
              : "Confirm and sign in again",
          })
          .click();
        expect((await confirmed).status()).toBe(204);
        await expect(page).toHaveURL(f.origin + "/login");
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        const evidence = f.withDb(
          (db) =>
            db
              .prepare(
                "SELECT count(*) AS n FROM totp_factors f JOIN user_accounts u ON u.id=f.user_id WHERE u.email_normalized=? AND f.confirmed_at_ms IS NOT NULL",
              )
              .get(address).n,
        );
        expect(evidence).toBe(1);
      } finally {
        await f.close();
      }
    });
  });
}

test("production password reset link for an unenrolled account is one-shot and no session is created over verified HTTPS", async () => {
  const f = await startFixture(
    true,
    true,
    false,
    false,
    false,
    false,
    false,
    false,
    false,
    true,
  );
  try {
    const body = { token: f.invite, password: resetPassword, code: "" };
    expect(
      (await f.send("/api/v1/password-reset", { ...body, code: "123456" }))
        .status,
    ).toBe(400);
    const r = await f.send("/api/v1/password-reset", body);
    expect(r.status).toBe(204);
    expect(r.cookies).toEqual([]);
    expect((await f.send("/api/v1/password-reset", body)).status).toBe(400);
    const state = f.withDb((db) =>
      db
        .prepare(
          "SELECT c.password_hash,s.revoked_at_ms FROM account_password_credentials c JOIN web_sessions s ON s.user_id=c.user_id WHERE c.user_id=?",
        )
        .get(resetTarget),
    );
    expect(state.revoked_at_ms).toBeGreaterThan(0);
    expect(await verifyPassword(resetPassword, state.password_hash)).toBe(true);
    expect(
      f.withDb(
        (db) =>
          db
            .prepare("SELECT count(*) AS n FROM totp_factors WHERE user_id=?")
            .get(resetTarget).n,
      ),
    ).toBe(0);
  } finally {
    await f.close();
  }
});
for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " reset without enrolled factor", () => {
    test.use({ locale });
    test("unenrolled recipient resets with an explicitly blank code from the Web form", async ({
      page,
      context,
    }) => {
      const f = await startFixture(
        false,
        true,
        false,
        false,
        false,
        false,
        false,
        false,
        false,
        true,
      );
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/password-reset#" + f.invite);
        await page.locator("#password").fill(resetPassword);
        await page.locator("#repeat").fill(resetPassword);
        await expect(page.locator("#code")).toHaveValue("");
        const result = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/password-reset",
        );
        await page.locator("#confirm-label").click();
        expect((await result).status()).toBe(204);
        await expect(page.locator("#status")).toContainText(
          fr
            ? "inscris un authentificateur si nécessaire"
            : "enroll an authenticator if required",
        );
        expect(
          (await context.cookies(f.origin)).some(
            (c) => c.name === "__Host-arrpilot-session",
          ),
        ).toBe(false);
        expect(
          f.withDb(
            (db) =>
              db.prepare("SELECT count(*) AS n FROM password_reset_links").get()
                .n,
          ),
        ).toBe(0);
      } finally {
        await f.close();
      }
    });
  });
}

async function openProductionAdminAccountFixture() {
  const f = await startFixture(
    true,
    false,
    false,
    true,
    true,
    false,
    false,
    false,
    true,
  );
  try {
    const login = "/api/v1/demo/login/";
    const admin = await f.send(login + "password", {
      email: f.adminEmail,
      password: f.adminPassword,
    });
    expect(admin.status).toBe(204);
    const signed = await f.send(
      login + "recovery",
      { code: f.adminBackupCode },
      admin.cookies[0].split(";")[0],
    );
    expect(signed.status).toBe(204);
    const cookie = signed.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    const endpoint = "/api/v1/private/admin/accounts";
    const command = (command, overrides) => ({
      command,
      password: f.adminPassword,
      code: localPreviewFixtureCode(),
      confirmed: true,
      ...overrides,
    });
    return { f, login, cookie, endpoint, command };
  } catch (e) {
    await f.close();
    throw e;
  }
}
test("production Web administrator issues a private invitation once and recipient redeems it through HTTPS", async () => {
  const { f, cookie, endpoint, command } =
    await openProductionAdminAccountFixture();
  try {
    const email = "web-invited@fixture.invalid",
      mutation = command({ action: "invite", email, role: "observer" });
    expect((await f.send(endpoint + "/invitations")).status).toBe(401);
    expect(
      (
        await f.send(endpoint + "/command", mutation, cookie, {
          Origin: "https://other.invalid",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await f.send(
          endpoint + "/command",
          { ...mutation, actor: "foreign" },
          cookie,
        )
      ).status,
    ).toBe(400);
    const issued = await f.send(endpoint + "/command", mutation, cookie);
    expect(issued.status).toBe(200);
    expect(issued.headers["cache-control"]).toBe("no-store");
    const result = JSON.parse(issued.body);
    expect(result.kind).toBe("issued");
    expect(result.token).toMatch(/^ari1_/u);
    const listed = await f.send(endpoint + "/invitations", undefined, cookie);
    expect(listed.status).toBe(200);
    expect(listed.body).not.toContain(result.token);
    expect(JSON.parse(listed.body).items).toContainEqual({
      invitationId: expect.any(String),
      email,
      role: "observer",
      expiresAtMs: result.expiresAtMs,
    });
    expect((await f.send(endpoint + "/command", mutation, cookie)).status).toBe(
      401,
    );
    const admitted = await f.send("/api/v1/invitation/begin", {
      token: result.token,
    });
    expect(admitted.status).toBe(200);
    expect(JSON.parse(admitted.body)).toEqual({
      email,
      role: "observer",
      canSkipFactor: true,
    });
    const redeemed = await f.send(
      "/api/v1/invitation/password",
      { password, withoutMfa: true },
      admitted.cookies[0].split(";")[0],
    );
    expect(redeemed.status).toBe(200);
    expect(
      (await f.send("/api/v1/invitation/begin", { token: result.token }))
        .status,
    ).toBe(400);
  } finally {
    await f.close();
  }
});
test("production Web administrator cancels only the exact pending invitation", async () => {
  const { f, cookie, endpoint, command } =
    await openProductionAdminAccountFixture();
  try {
    const list = JSON.parse(
      (await f.send(endpoint + "/invitations", undefined, cookie)).body,
    ).items;
    const pending = list.find((row) => row.email === address);
    expect(pending).toBeTruthy();
    expect(
      (
        await f.send(
          endpoint + "/command",
          command({
            action: "cancel-invitation",
            email: address,
            invitationId: "a0000000-0000-4000-8000-000000000001",
          }),
          cookie,
        )
      ).status,
    ).toBe(401);
    const result = await f.send(
      endpoint + "/command",
      command({
        action: "cancel-invitation",
        email: address,
        invitationId: pending.invitationId,
      }),
      cookie,
    );
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ kind: "cancelled" });
    expect(
      JSON.parse(
        (await f.send(endpoint + "/invitations", undefined, cookie)).body,
      ).items,
    ).toEqual([]);
    expect(
      (await f.send("/api/v1/invitation/begin", { token: f.invite })).status,
    ).toBe(400);
  } finally {
    await f.close();
  }
});
test("production Web administrator deactivates an invited observer and revokes its live session", async () => {
  const { f, login, cookie, endpoint, command } =
    await openProductionAdminAccountFixture();
  try {
    const first = await f.send("/api/v1/invitation/begin", { token: f.invite });
    expect(first.status).toBe(200);
    expect(
      (
        await f.send(
          "/api/v1/invitation/password",
          { password, withoutMfa: true },
          first.cookies[0].split(";")[0],
        )
      ).status,
    ).toBe(200);
    const start = await f.send(login + "password", {
      email: address,
      password,
    });
    expect(start.status).toBe(204);
    const session = await f.send(
      login + "password-only",
      {},
      start.cookies[0].split(";")[0],
    );
    expect(session.status).toBe(204);
    const observer = session.cookies
      .find((c) => c.startsWith("__Host-arrpilot-session="))
      .split(";")[0];
    expect(
      (await f.send(endpoint + "/invitations", undefined, observer)).status,
    ).toBe(403);
    expect(
      (
        await f.send(
          endpoint + "/command",
          command({
            action: "disable",
            email: f.adminEmail,
            role: "administrator",
          }),
          observer,
        )
      ).status,
    ).toBe(401);
    expect(
      (
        await f.send(
          endpoint + "/command",
          command({
            action: "disable",
            email: f.adminEmail,
            role: "administrator",
          }),
          cookie,
        )
      ).status,
    ).toBe(401);
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, observer))
        .status,
    ).toBe(200);
    const result = await f.send(
      endpoint + "/command",
      command({ action: "disable", email: address, role: "observer" }),
      cookie,
    );
    expect(result.status).toBe(200);
    expect(JSON.parse(result.body)).toEqual({ kind: "disabled" });
    expect(
      (await f.send("/api/v1/private/web-sessions", undefined, observer))
        .status,
    ).toBe(401);
    expect(
      (await f.send(endpoint + "/invitations", undefined, cookie)).status,
    ).toBe(200);
    expect(
      f.withDb((db) =>
        db
          .prepare(
            "SELECT is_active AS active FROM user_accounts WHERE email_normalized=?",
          )
          .get(address),
      ).active,
    ).toBe(0);
  } finally {
    await f.close();
  }
});

for (const locale of ["fr-FR", "en-GB"]) {
  test.describe(locale + " Web administrator invitation", () => {
    test.use({ locale });
    test("actual Web panel issues and hides a private invitation over HTTPS loopback", async ({
      page,
    }) => {
      const f = await startFixture(
        false,
        false,
        false,
        true,
        true,
        true,
        true,
        false,
        true,
        false,
        true,
      );
      try {
        const fr = locale.startsWith("fr");
        await page.goto(f.origin + "/login");
        await page.locator("#email").fill(f.adminEmail);
        await page.locator("#password").fill(f.adminPassword);
        await page.locator('button[type="submit"]').click();
        await page.locator("#recovery-choice").click();
        await page.locator("#code").fill(f.adminBackupCode);
        const signed = page.waitForResponse(
          (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
        );
        await page.locator('button[type="submit"]').click();
        expect((await signed).status()).toBe(204);
        await page
          .getByRole("combobox", { name: /Langue|Language/u })
          .selectOption(fr ? "fr" : "en");
        await page
          .getByRole("button", { name: "Instances", exact: true })
          .click();
        const panel = page.getByRole("region", {
          name: fr ? "Actions administrateur" : "Administrator actions",
        });
        await expect(panel).toBeVisible();
        const email = "ui-invited@fixture.invalid";
        await panel
          .getByLabel(fr ? "Adresse e-mail à inviter" : "Email to invite")
          .fill(email);
        await panel
          .getByLabel(fr ? "Rôle à attribuer" : "Role to assign")
          .selectOption("observer");
        await panel
          .getByRole("button", {
            name: fr ? "Préparer l’action" : "Review action",
          })
          .click();
        await expect(panel.getByText(email, { exact: true })).toBeVisible();
        await panel
          .getByLabel(
            fr ? "Mot de passe administrateur" : "Administrator password",
          )
          .fill(f.adminPassword);
        await panel
          .getByLabel(fr ? "Code MFA actuel" : "Current MFA code")
          .fill(localPreviewFixtureCode());
        await panel
          .getByLabel(
            fr
              ? "Je confirme cette action précise."
              : "I confirm this exact action.",
          )
          .check();
        const issued = page.waitForResponse(
          (r) =>
            r.url() === f.origin + "/api/v1/private/admin/accounts/command",
        );
        await panel
          .getByRole("button", {
            name: fr ? "Confirmer l’action" : "Confirm action",
          })
          .click();
        expect((await issued).status()).toBe(200);
        const link = panel.getByLabel(
          fr ? "Lien d’invitation" : "Invitation link",
        );
        await expect(link).toBeVisible();
        const value = await link.inputValue();
        expect(value).toMatch(/\/invitation#ari1_/u);
        expect(
          await page.evaluate(() => JSON.stringify(globalThis.localStorage)),
        ).not.toContain(value);
        expect(
          await page.evaluate(() => JSON.stringify(globalThis.sessionStorage)),
        ).not.toContain(value);
        await panel
          .getByRole("button", { name: fr ? "Masquer le lien" : "Hide link" })
          .click();
        await expect(link).toHaveCount(0);
        const admitted = await f.send("/api/v1/invitation/begin", {
          token: new globalThis.URL(value).hash.slice(1),
        });
        expect(admitted.status).toBe(200);
        expect(JSON.parse(admitted.body).email).toBe(email);
      } finally {
        await f.close();
      }
    });
  });
}

test.describe("Web administrator lifecycle controls", () => {
  async function activePanel(f, page) {
    await page.goto(f.origin + "/login");
    await page.locator("#email").fill(f.adminEmail);
    await page.locator("#password").fill(f.adminPassword);
    await page.locator('button[type="submit"]').click();
    await page.locator("#recovery-choice").click();
    await page.locator("#code").fill(f.adminBackupCode);
    const signed = page.waitForResponse(
      (r) => r.url() === f.origin + "/api/v1/demo/login/recovery",
    );
    await page.locator('button[type="submit"]').click();
    expect((await signed).status()).toBe(204);
    await page.getByRole("button", { name: "Instances", exact: true }).click();
    const panel = page.getByRole("region", { name: "Actions administrateur" });
    await expect(panel).toBeVisible();
    return panel;
  }
  async function confirmAction(f, panel, page) {
    await panel.getByLabel("Mot de passe administrateur").fill(f.adminPassword);
    await panel.getByLabel("Code MFA actuel").fill(localPreviewFixtureCode());
    await panel.getByLabel("Je confirme cette action précise.").check();
    const committed = page.waitForResponse(
      (r) => r.url() === f.origin + "/api/v1/private/admin/accounts/command",
    );
    await panel.getByRole("button", { name: "Confirmer l’action" }).click();
    expect((await committed).status()).toBe(200);
  }
  test("actual Web panel cancels an exact invitation after confirmation", async ({
    page,
  }) => {
    const f = await startFixture(
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      false,
      true,
      false,
      true,
    );
    try {
      const panel = await activePanel(f, page);
      await panel
        .getByLabel("Action sur les comptes")
        .selectOption("cancel-invitation");
      await panel
        .getByLabel("Invitation à annuler")
        .selectOption({ label: address + " · Observateur" });
      await panel.getByRole("button", { name: "Préparer l’action" }).click();
      await confirmAction(f, panel, page);
      await expect(panel.getByText("Invitation annulée.")).toBeVisible();
      expect(
        (await f.send("/api/v1/invitation/begin", { token: f.invite })).status,
      ).toBe(400);
    } finally {
      await f.close();
    }
  });
  test("actual Web panel disables another account and refreshes the directory", async ({
    page,
  }) => {
    const f = await startFixture(
      false,
      false,
      false,
      true,
      true,
      true,
      true,
      false,
      true,
      false,
      true,
    );
    try {
      const start = await f.send("/api/v1/invitation/begin", {
        token: f.invite,
      });
      expect(start.status).toBe(200);
      expect(
        (
          await f.send(
            "/api/v1/invitation/password",
            { password, withoutMfa: true },
            start.cookies[0].split(";")[0],
          )
        ).status,
      ).toBe(200);
      const panel = await activePanel(f, page);
      await panel.getByLabel("Action sur les comptes").selectOption("disable");
      const target = panel.getByLabel("Compte à désactiver");
      expect(await target.locator("option").allTextContents()).not.toContain(
        f.adminEmail,
      );
      await target.selectOption(address);
      await panel.getByRole("button", { name: "Préparer l’action" }).click();
      await confirmAction(f, panel, page);
      const row = page
        .getByRole("region", { name: "Comptes utilisateurs" })
        .getByRole("listitem")
        .filter({ hasText: address });
      await expect(row.getByText(/Désactivé/u)).toBeVisible();
    } finally {
      await f.close();
    }
  });
});
