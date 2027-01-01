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

function codeFor(seed) {
  const bits = Array.from(seed, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(
    bits.match(/.{8}/gu).map((part) => Number.parseInt(part, 2)),
  );
  try {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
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

function resetCode() {
  const secret = Buffer.alloc(20, 43),
    counter = Buffer.alloc(8);
  try {
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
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

async function startFixture(production = false, resetMode = false) {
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
      { initializeSettings: true },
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
    if (resetMode) {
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
          db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
            "fixture-reset-factor",
            resetTarget,
            envelope,
            now - 60000,
            now - 30000,
            0,
          );
          db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
            "fixture-reset-session",
            resetTarget,
            Buffer.alloc(32, 8),
            now - 1000,
            now,
            now + 60000,
          );
        });
      } finally {
        bytes.fill(0);
      }
    }
    const local = await openOfflineAccountAdministration(
      seed.file,
      new globalThis.AbortController().signal,
    );
    let invitation;
    try {
      if (
        !(await local.begin(
          owner,
          seed.password,
          localPreviewFixtureCode(),
          vault.open,
        ))
      )
        throw Error("fixture operator unavailable");
      invitation = resetMode
        ? await local.issuePasswordReset(address)
        : await local.issueInvitation(address, "observer");
      if (!invitation) throw Error("fixture invitation unavailable");
    } finally {
      await local.close();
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
      (production ? hostname : "127.0.0.1") +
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

      const login = createPrivateWebLogin(lease, vault.open);
      const web = createLocalWebLoginRoutes({
        port: 8080,
        trustedEdge: edgeOptions,
        login,
        resolveSession: async () => null,
        revokeSession: async () => false,
      });
      admitted = {
        async handler(req, res) {
          if (!(await route(req, res)) && !(await resetRoute(req, res)))
            await web(req, res);
        },
        async close() {
          try {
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
            ...(production ? { servername: hostname } : {}),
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
    const probe = await send(resetMode ? "/password-reset" : "/invitation");
    if (probe.status !== 200)
      throw Error("Fixture TLS edge returned " + probe.status);
    return { origin, invite: invitation.token, targets, withDb, close, send };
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
