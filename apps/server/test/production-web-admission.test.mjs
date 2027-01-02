import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  chmod,
  copyFile,
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  statfs,
  rm,
  writeFile,
} from "node:fs/promises";
import {
  createServer as createBackend,
  request as httpRequest,
} from "node:http";
import {
  createServer as createEdge,
  request as httpsRequest,
} from "node:https";
import { join } from "node:path";
import { URL, domainToASCII } from "node:url";
import { tmpdir } from "node:os";
import { test } from "node:test";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { acquireStartupDatabase } from "@arrpilot/database";
import { createSecretEnvelope, hashPassword } from "@arrpilot/security";
import { assembleProductionWebRuntime } from "../dist/application/assemble-production-web-runtime.js";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const supported =
  process.platform === "linux" && (process.geteuid?.() ?? 0) > 0;
test(
  "real production Web assembly uses persisted MFA and real SQLite drafts behind an admitted HTTPS edge, with exact session-bound draft creation but no activation or release",
  { skip: !supported, timeout: 45000 },
  async (t) => {
    const seed = await localPreviewFixture(t);
    const root = await mkdtemp(join(tmpdir(), "arrpilot-production-web-"));
    t.after(() => rm(root, { recursive: true, force: true }));
    const data = join(root, "data"),
      backups = join(root, "backups"),
      file = join(data, "arrpilot.sqlite");
    await mkdir(data, { mode: 0o700 });
    await mkdir(backups, { mode: 0o700 });
    seed.withDb((db) => db.exec("PRAGMA wal_checkpoint(TRUNCATE)"));
    await copyFile(seed.file, file);
    await chmod(file, 0o600);
    const keyFile = join(root, "key.pem"),
      certFile = join(root, "cert.pem");
    const hostname = "arrpilot.example.com";
    execFileSync(
      "openssl",
      [
        "req",
        "-new",
        "-x509",
        "-nodes",
        "-newkey",
        "ec",
        "-pkeyopt",
        "ec_paramgen_curve:prime256v1",
        "-days",
        "1",
        "-subj",
        "/CN=" + hostname,
        "-addext",
        "subjectAltName=DNS:" + hostname,
        "-keyout",
        keyFile,
        "-out",
        certFile,
      ],
      { stdio: "ignore", timeout: 5000 },
    );
    const key = await readFile(keyFile),
      cert = await readFile(certFile);
    let admitted, backend, backupCycle;
    let backupClosed = 0;
    const scheduleBackup = (cycle, interval) => {
      assert.equal(interval, 60000);
      backupCycle = cycle;
      return {
        available: () => true,
        snapshot: () => ({
          installed: true,
          running: false,
          lastStartedAtMs: null,
          lastFinishedAtMs: null,
          lastDurationMs: null,
          lastOutcome: null,
          nextDueAtMs: null,
        }),
        close: async () => {
          backupClosed++;
        },
      };
    };
    const edge = createEdge({ key, cert }, (req, res) => {
      if (!backend) {
        res.writeHead(503).end();
        return;
      }
      const outgoing = httpRequest(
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
            "x-forwarded-for": "203.0.113.11",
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
    const edgePort = edge.address().port,
      origin = "https://" + hostname + ":" + edgePort;
    const source = "arr-f565db0e-21a1-448b-94bb-506d7ed92a30";
    const env = {
      ARRPILOT_RUNTIME_MODE: "production",
      ARRPILOT_PUBLIC_URL: origin,
      ARRPILOT_BIND_IP: "127.0.0.1",
      ARRPILOT_PORT: "8080",
      ARRPILOT_TRUST_PROXY: "127.0.0.1",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backups,
      ARRPILOT_ENCRYPTION_KEY_FILE: seed.env.ARRPILOT_ENCRYPTION_KEY_FILE,
      ARRPILOT_SESSION_SECRET: "cd".repeat(32),
    };
    async function send(path, body, cookie, overrides = {}, browser = true) {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      return new Promise((resolve, reject) => {
        const req = httpsRequest(
          {
            host: "127.0.0.1",
            port: edgePort,
            servername: hostname,
            ca: cert,
            path,
            method: payload === undefined ? "GET" : "POST",
            headers: {
              Host: new URL(origin).host,
              ...(browser
                ? { Origin: origin, "Sec-Fetch-Site": "same-origin" }
                : {}),
              ...(cookie ? { Cookie: cookie } : {}),
              ...(payload
                ? {
                    "Content-Type": "application/json",
                    "Content-Length": Buffer.byteLength(payload),
                  }
                : {}),
              ...overrides,
            },
          },
          (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode,
                body: Buffer.concat(chunks).toString(),
                cookies: res.headers["set-cookie"] ?? [],
                headers: res.headers,
              }),
            );
          },
        );
        req.setTimeout(5000, () => req.destroy(new Error("Fixture deadline")));
        req.on("error", reject);
        req.end(payload);
      });
    }
    async function start() {
      admitted = await assembleProductionWebRuntime(env, undefined, {
        scheduleBackup,
      });
      assert.equal(admitted.releaseReady, false);
      backend = createBackend(
        (req, res) => void admitted.handler(req, res),
      ).listen(0, "127.0.0.1");
      await once(backend, "listening");
    }
    async function stop() {
      if (backend) {
        const pending = backend;
        backend = undefined;
        await new Promise((resolve) => pending.close(resolve));
      }
      await admitted?.close();
      admitted = undefined;
    }
    try {
      await assert.rejects(
        assembleProductionWebRuntime({
          ...env,
          ARRPILOT_ACTIVE_LOCAL_SOURCES: "1",
        }),
        /declaration blocked/,
      );
      await assert.rejects(
        assembleProductionWebRuntime(env),
        /requires offline administrator and MFA setup/,
      );
      const observerPassword = "An explicitly fictitious observer passphrase";
      const observerHash = await hashPassword(observerPassword);
      const observerKey = Buffer.alloc(32, 54),
        observerSeed = Buffer.alloc(20, 42);
      const observerVault = createSecretEnvelope(
        "installation-v1",
        new Map([["installation-v1", observerKey]]),
      );
      const observerEnvelope = observerVault.seal(observerSeed, {
        purpose: "totp",
        ownerId: "fixture-other-security-owner",
        recordId: "fixture-observer-factor",
      });
      observerKey.fill(0);
      observerSeed.fill(0);
      assert.ok(observerEnvelope);
      const db = new DatabaseSync(file);
      try {
        // A disposable fixture zone places the current local time well
        // inside the due window regardless of the CI runner's UTC hour.
        const utcHour = new Date().getUTCHours();
        const backupZone =
          utcHour < 6 ? "Etc/GMT-12" : utcHour >= 18 ? "Etc/GMT+12" : "UTC";
        db.prepare(
          "INSERT INTO installation_settings VALUES(1,'fr',?) ON CONFLICT(id) DO UPDATE SET locale=excluded.locale, timeZone=excluded.timeZone",
        ).run(backupZone);
        db.prepare("INSERT INTO arr_instances VALUES(?,?,?,0)").run(
          source,
          "sonarr",
          "Production fixture draft",
        );
        db.prepare("INSERT INTO arr_instance_drafts VALUES(?,NULL,NULL)").run(
          source,
        );
        db.prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)").run(
          seed.adminId,
          source,
          "write",
        );
        // Synthetic owner-scoped events exercise the actual production API;
        // the offline transaction itself is covered against migrated SQLite.
        db.prepare(
          "INSERT INTO user_accounts VALUES(?,?,1,'observer',CURRENT_TIMESTAMP)",
        ).run("fixture-other-security-owner", "other@fixture.invalid");
        db.prepare(
          "INSERT INTO account_password_credentials VALUES(?,?,?)",
        ).run("fixture-other-security-owner", observerHash, Date.now() - 1000);
        db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,0)").run(
          "fixture-observer-factor",
          "fixture-other-security-owner",
          observerEnvelope,
          Date.now() - 2000,
          Date.now() - 1000,
        );
        const insertEvent = db.prepare(
          "INSERT INTO arr_account_security_notifications VALUES(?,?,?,?)",
        );
        insertEvent.run(
          "11111111-1111-4111-8111-111111111111",
          seed.adminId,
          "password-reset-local",
          Date.now(),
        );
        insertEvent.run(
          "22222222-2222-4222-8222-222222222222",
          "fixture-other-security-owner",
          "password-reset-local",
          Date.now(),
        );
      } finally {
        db.close();
      }
      // Approval is operator-owned and separated from writable data. The
      // synthetic draft has no URL/key; the pin cannot establish a network
      // binding and absolutely no connection is attempted in this test.
      const approvalFile = join(root, "approved-sources.json");
      await writeFile(
        approvalFile,
        JSON.stringify({
          version: 1,
          sources: [
            {
              draftId: source,
              baseUrl: "https://sonarr.fixture.invalid/",
              address: "192.168.244.1",
              keySha256: "ab".repeat(32),
            },
          ],
        }),
        { mode: 0o600 },
      );
      await assert.rejects(
        assembleProductionWebRuntime({
          ...env,
          ARRPILOT_SOURCE_APPROVAL_FILE: join(data, "approval.json"),
        }),
        /separate from persisted data/,
      );
      await assert.rejects(
        assembleProductionWebRuntime({
          ...env,
          ARRPILOT_SOURCE_APPROVAL_FILE: join(root, "absent.json"),
        }),
        /source approval blocked/,
      );
      env.ARRPILOT_SOURCE_APPROVAL_FILE = approvalFile;
      await start();
      assert.equal((await send("/health/ready")).status, 503);
      assert.equal((await send("/metrics")).status, 404);
      assert.equal(admitted.config.liveBackupEnabled, false);
      assert.equal(backupCycle, undefined);
      assert.equal((await send("/health/details")).status, 401);
      assert.equal((await send("/api/v1/demo/session")).status, 401);
      assert.equal(
        (
          await globalThis.fetch(
            "http://127.0.0.1:" +
              backend.address().port +
              "/api/v1/demo/session",
          )
        ).status,
        403,
      );
      const login = await send("/login");
      assert.equal(login.status, 200);
      assert.ok(login.body.includes("Connexion sécurisée"));
      const begun = await send("/api/v1/demo/login/password", {
        email: seed.email,
        password: seed.password,
      });
      assert.equal(begun.status, 204);
      assert.match(begun.cookies[0], /^__Host-arrpilot-challenge=.*; Secure;/u);
      const confirmed = await send(
        "/api/v1/demo/login/totp",
        { code: localPreviewFixtureCode() },
        begun.cookies[0].split(";")[0],
      );
      assert.equal(confirmed.status, 204);
      const cookie = confirmed.cookies
        .find((value) => value.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
      assert.equal(
        (await send("/api/v1/demo/session", undefined, cookie)).status,
        204,
      );
      assert.equal((await send("/api/v1/admin/accounts?page=1")).status, 401);
      const directory = await send(
        "/api/v1/admin/accounts?page=1",
        undefined,
        cookie,
      );
      assert.equal(directory.status, 200, directory.body);
      const accountDirectory = JSON.parse(directory.body);
      const [localPart, domainPart] = seed.email.trim().split("@");
      const normalizedEmail =
        localPart.toLowerCase() + "@" + domainToASCII(domainPart).toLowerCase();
      assert.equal(accountDirectory.page, 1);
      assert.equal(accountDirectory.total, 2);
      assert.ok(
        accountDirectory.items.some(
          (row) =>
            row.email === normalizedEmail &&
            row.self &&
            row.role === "administrator" &&
            row.mfa === "confirmed",
        ),
      );
      assert.ok(
        accountDirectory.items.some(
          (row) =>
            row.email === "other@fixture.invalid" &&
            !row.self &&
            row.role === "observer" &&
            row.mfa === "confirmed",
        ),
      );
      assert.ok(!directory.body.includes(observerHash));
      assert.ok(!directory.body.includes(observerEnvelope));
      assert.ok(!directory.body.includes(seed.adminId));
      const details = await send("/health/details", undefined, cookie);
      assert.equal(details.status, 200, details.body);
      const health = JSON.parse(details.body);
      assert.equal(health.database.journalMode, "wal");
      assert.equal(health.runtime.backupStatus, "unknown");
      assert.equal(health.runtime.mcpAvailable, false);
      assert.equal(health.sources.enabled, 0);
      assert.equal(health.sources.drafts, 1);
      assert.doesNotMatch(
        details.body,
        /fixture-other-security-owner|Production fixture draft|mtr1_|@fixture|\/app\/data|apiKey/,
      );
      assert.match(details.headers["cache-control"], /no-store/);

      const observerBegin = await send("/api/v1/demo/login/password", {
        email: "other@fixture.invalid",
        password: observerPassword,
      });
      assert.equal(observerBegin.status, 204, observerBegin.body);
      const observerConfirm = await send(
        "/api/v1/demo/login/totp",
        { code: localPreviewFixtureCode() },
        observerBegin.cookies[0].split(";")[0],
      );
      assert.equal(observerConfirm.status, 204, observerConfirm.body);
      const observerCookie = observerConfirm.cookies
        .find((v) => v.startsWith("__Host-arrpilot-session="))
        .split(";")[0];
      assert.equal(
        (await send("/health/details", undefined, observerCookie)).status,
        403,
      );

      const deniedDirectory = await send(
        "/api/v1/admin/accounts?page=1",
        undefined,
        observerCookie,
      );
      assert.equal(deniedDirectory.status, 403);
      assert.ok(!deniedDirectory.body.includes(seed.email));
      assert.ok(!deniedDirectory.body.includes("other@fixture.invalid"));
      assert.equal(
        (await send("/api/v1/admin/accounts?page=0", undefined, cookie)).status,
        400,
      );
      const drafts = await send(
        "/api/v1/demo/instance-drafts",
        undefined,
        cookie,
      );
      assert.equal(drafts.status, 200);
      assert.deepEqual(
        JSON.parse(drafts.body).items.map((row) => ({
          id: row.id,
          name: row.name,
          hasApiKey: row.hasApiKey,
        })),
        [{ id: source, name: "Production fixture draft", hasApiKey: false }],
      );
      const csrf = JSON.parse(drafts.body).csrf;
      const activePath = "/api/v1/local/active-arr-connections";
      const readAction = async (body) =>
        send(activePath, body, cookie, { "X-ArrPilot-Csrf": csrf });
      const listed = await readAction({ action: "list" });
      assert.equal(listed.status, 200);
      assert.deepEqual(JSON.parse(listed.body).items, []);
      const unapproved = await readAction({
        action: "test",
        draftId: "arr-33333333-3333-4333-8333-333333333333",
      });
      assert.equal(unapproved.status, 200);
      assert.equal(JSON.parse(unapproved.body).state, "not-approved");
      const incompatible = await readAction({
        action: "test",
        draftId: source,
      });
      assert.equal(incompatible.status, 200);
      assert.equal(JSON.parse(incompatible.body).state, "draft-changed");
      const unqualified = await readAction({
        action: "calendar-subscriptions-list",
      });
      assert.equal(unqualified.status, 404);
      const candidate = {
        kind: "radarr",
        name: "Second inactive fixture",
        baseUrl: "http://192.0.2.1:7878/",
        apiKey: "fixture-only-key",
      };
      assert.equal(
        (await send("/api/v1/demo/instance-drafts", candidate, cookie)).status,
        403,
      );
      assert.equal(
        (
          await send("/api/v1/demo/instance-drafts", candidate, cookie, {
            "X-ArrPilot-Csrf": csrf,
            Origin: "https://other.invalid",
          })
        ).status,
        403,
      );
      const created = await send(
        "/api/v1/demo/instance-drafts",
        candidate,
        cookie,
        { "X-ArrPilot-Csrf": csrf },
      );
      assert.equal(created.status, 201);
      const createdDraft = JSON.parse(created.body);
      assert.equal(createdDraft.hasApiKey, true);
      assert.equal(createdDraft.state, "draft");
      assert.ok(!created.body.includes(candidate.apiKey));
      assert.equal(
        (
          await send(
            "/api/v1/demo/instance-drafts/address",
            { draftId: createdDraft.id, baseUrl: "http://192.0.2.2:7878/" },
            cookie,
            { "X-ArrPilot-Csrf": csrf },
          )
        ).status,
        404,
      );
      const checkDb = new DatabaseSync(file, { readOnly: true });
      try {
        const row = checkDb
          .prepare(
            "SELECT i.is_enabled AS enabled,d.api_key_envelope AS envelope FROM arr_instances i JOIN arr_instance_drafts d ON i.id=d.instance_id WHERE i.id=?",
          )
          .get(createdDraft.id);
        assert.equal(row.enabled, 0);
        assert.equal(typeof row.envelope, "string");
        assert.ok(!row.envelope.includes(candidate.apiKey));
      } finally {
        checkDb.close();
      }
      assert.equal((await send("/mcp", undefined, cookie)).status, 404);
      await stop();
      const metricsToken =
        "mtr1_" + Buffer.alloc(32, 0x39).toString("base64url");
      const metricsFile = join(root, "metrics-token");
      await writeFile(metricsFile, metricsToken + "\n", { mode: 0o600 });
      env.ARRPILOT_METRICS_ENABLED = "true";
      env.ARRPILOT_METRICS_TOKEN_FILE = metricsFile;
      // Global health is a local installation capability, including without
      // any approved native source; existing authenticated drafts stay private.
      delete env.ARRPILOT_SOURCE_APPROVAL_FILE;

      const tempfs =
        (await statfs(tmpdir(), { bigint: true })).type === 0x01021994n
          ? tmpdir()
          : "/dev/shm";
      assert.equal((await statfs(tempfs, { bigint: true })).type, 0x01021994n);
      const backupScratch = await mkdtemp(
        join(tempfs, "arrpilot-live-backup-proof-"),
      );
      t.after(() => rm(backupScratch, { recursive: true, force: true }));
      const backupArchives = join(backups, "daily"),
        backupJournalDir = join(backups, "journal"),
        archiveKeyFile = join(root, "archive-key");
      await mkdir(backupArchives, { mode: 0o700 });
      await mkdir(backupJournalDir, { mode: 0o700 });
      const archiveKey = "71".repeat(32);
      await writeFile(archiveKeyFile, archiveKey, { mode: 0o600 });
      Object.assign(env, {
        ARRPILOT_PRODUCTION_LIVE_BACKUP: "1",
        ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: backupArchives,
        ARRPILOT_LIVE_BACKUP_JOURNAL_FILE: join(
          backupJournalDir,
          "daily.sqlite",
        ),
        ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: backupScratch,
        ARRPILOT_LIVE_BACKUP_KEY_FILE: archiveKeyFile,
      });

      // An existing foreign/corrupt journal is not adopted, replaced,
      // deleted or "recovered" by startup. No monitor or listener opens.
      const badJournal = env.ARRPILOT_LIVE_BACKUP_JOURNAL_FILE;
      await writeFile(badJournal, "explicit foreign journal fixture", {
        mode: 0o600,
      });
      await assert.rejects(
        assembleProductionWebRuntime(env, undefined, { scheduleBackup }),
        /Production live backup configuration blocked/,
      );
      assert.equal(backupCycle, undefined);
      assert.equal(
        await readFile(badJournal, "utf8"),
        "explicit foreign journal fixture",
      );
      assert.deepEqual(await readdir(backupArchives), []);
      await rm(badJournal);
      await start();
      assert.equal(admitted.config.liveBackupEnabled, true);
      assert.equal(typeof backupCycle, "function");
      assert.deepEqual(await readdir(backupArchives), []);
      assert.deepEqual(await readdir(backupJournalDir), []);
      const initialBackup = await send("/health/details", undefined, cookie);
      assert.equal(initialBackup.status, 200, initialBackup.body);
      assert.equal(
        JSON.parse(initialBackup.body).runtime.backupStatus,
        "unknown",
      );
      await backupCycle(new globalThis.AbortController().signal);
      const archives = await readdir(backupArchives);
      assert.equal(archives.length, 1);
      assert.match(archives[0], /\.enc$/u);
      assert.deepEqual(await readdir(backupScratch), []);
      const verifiedBackup = await send("/health/details", undefined, cookie);
      assert.equal(verifiedBackup.status, 200, verifiedBackup.body);
      const backupStatus = JSON.parse(verifiedBackup.body).runtime.backup;
      assert.equal(backupStatus.state, "verified");
      assert.equal(backupStatus.archiveEvidence, "verified");
      assert.equal(backupStatus.attemptsToday, 1);
      assert.ok(backupStatus.lastSuccessAtMs > 0);
      assert.equal(verifiedBackup.body.includes(archiveKey), false);
      assert.equal(verifiedBackup.body.includes(backupArchives), false);
      assert.equal(verifiedBackup.body.includes(archives[0]), false);
      await backupCycle(new globalThis.AbortController().signal);
      assert.deepEqual(await readdir(backupArchives), archives);

      assert.equal(admitted.config.metricsEnabled, true);
      assert.equal((await send("/health/details")).status, 401);
      assert.equal(
        (
          await send(
            "/health/details",
            undefined,
            undefined,
            {
              Authorization: "Bearer " + metricsToken,
            },
            false,
          )
        ).status,
        401,
      );

      assert.equal(
        (await send("/health/details", undefined, cookie)).status,
        200,
      );
      assert.equal(
        (await send("/health/details", undefined, observerCookie)).status,
        403,
      );

      assert.equal((await send("/metrics")).status, 401);
      assert.equal((await send("/metrics", undefined, cookie)).status, 401);
      assert.equal(
        (
          await send("/metrics", undefined, undefined, {
            Authorization: "Bearer " + metricsToken + "x",
          })
        ).status,
        401,
      );
      // Prometheus is an HTTPS client, not a browser: no Origin or Fetch Metadata.
      const metrics = await send(
        "/metrics",
        undefined,
        undefined,
        { Authorization: "Bearer " + metricsToken },
        false,
      );
      assert.equal(metrics.status, 200, metrics.body);
      assert.match(metrics.body, /^arrpilot_backup_enabled 1$/mu);
      assert.match(metrics.body, /^arrpilot_backup_archive_verified 1$/mu);
      assert.match(
        metrics.body,
        /^arrpilot_backup_last_success_timestamp_seconds [0-9.]+$/mu,
      );
      assert.equal(metrics.body.includes(archiveKey), false);
      assert.equal(metrics.body.includes(archives[0]), false);

      assert.match(
        metrics.headers["content-type"],
        /^text\/plain; version=0.0.4/,
      );
      assert.match(metrics.headers["cache-control"], /no-store/);
      assert.match(
        metrics.body,
        /^# TYPE arrpilot_process_uptime_seconds gauge$/m,
      );
      assert.match(metrics.body, /^arrpilot_mcp_callbacks_today [0-9]+$/m);
      assert.doesNotMatch(
        metrics.body,
        /Production fixture draft|fixture-other-security-owner|mtr1_|@fixture|\/app\/data|apiKey/,
      );
      // Change only the disposable fixture archive after verification.
      // Historical success must not become a fresh verified claim.
      await appendFile(join(backupArchives, archives[0]), Buffer.from([0]));
      await backupCycle(new globalThis.AbortController().signal);
      const changed = await send("/health/details", undefined, cookie);
      assert.equal(changed.status, 200, changed.body);
      const changedStatus = JSON.parse(changed.body).runtime.backup;
      assert.equal(changedStatus.state, "missing-or-changed");
      assert.equal(changedStatus.archiveEvidence, "missing-or-changed");
      assert.equal(changedStatus.lastSuccessAtMs, backupStatus.lastSuccessAtMs);
      assert.deepEqual(await readdir(backupArchives), archives);
      const changedMetrics = await send(
        "/metrics",
        undefined,
        undefined,
        { Authorization: "Bearer " + metricsToken },
        false,
      );
      assert.equal(changedMetrics.status, 200, changedMetrics.body);
      assert.match(
        changedMetrics.body,
        /^arrpilot_backup_archive_verified 0$/mu,
      );
      assert.equal(changedMetrics.body.includes(archives[0]), false);

      assert.equal(
        (
          await send("/metrics", {}, undefined, {
            Authorization: "Bearer " + metricsToken,
          })
        ).status,
        404,
      );
      // A token never substitutes for the admitted HTTPS proxy.
      assert.equal(
        (
          await globalThis.fetch(
            "http://127.0.0.1:" + backend.address().port + "/metrics",
            { headers: { Authorization: "Bearer " + metricsToken } },
          )
        ).status,
        403,
      );
      assert.equal((await send("/health/ready")).status, 503);
      const security = await send(
        "/api/v1/private/account-security",
        undefined,
        cookie,
      );
      assert.equal(security.status, 200);
      const securityItems = JSON.parse(security.body).items;
      assert.ok(
        securityItems.some(
          (row) =>
            row.id === "11111111-1111-4111-8111-111111111111" &&
            row.code === "password-reset-local",
        ),
      );
      assert.ok(
        !securityItems.some(
          (row) => row.id === "22222222-2222-4222-8222-222222222222",
        ),
      );
      assert.ok(!security.body.includes("fixture-other-security-owner"));
      assert.equal(
        (await send("/api/v1/demo/session", undefined, cookie)).status,
        204,
      );
      const restored = await send(
        "/api/v1/demo/instance-drafts",
        undefined,
        cookie,
      );
      assert.equal(restored.status, 200);
      assert.ok(
        JSON.parse(restored.body).items.some(
          (item) => item.id === createdDraft.id,
        ),
      );
      const refreshedCsrf = JSON.parse(restored.body).csrf;
      assert.equal(
        (await send("/api/v1/session/logout", {}, cookie)).status,
        204,
      );
      assert.equal(
        (await send("/api/v1/demo/session", undefined, cookie)).status,
        401,
      );
      assert.equal(
        (await send("/health/details", undefined, cookie)).status,
        401,
      );
      assert.equal(
        (
          await send("/api/v1/demo/instance-drafts", candidate, cookie, {
            "X-ArrPilot-Csrf": refreshedCsrf,
          })
        ).status,
        401,
      );
      await stop();
      assert.equal(backupClosed, 1);
      const verified = await acquireStartupDatabase(file);
      assert.equal(verified.status, "verified");
      if (verified.status === "verified") await verified.release();
    } finally {
      await stop();
      await new Promise((resolve) => edge.close(resolve));
    }
  },
);
