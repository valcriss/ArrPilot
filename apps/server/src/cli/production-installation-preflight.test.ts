import { Buffer } from "node:buffer";
import { createSecretKey } from "node:crypto";
import { createSecretEnvelope } from "@arrpilot/security";
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  rm,
  symlink,
  statfs,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, describe, expect, test } from "vitest";
import {
  admitProductionInstallation,
  productionInstallationPreflight,
} from "./production-installation-preflight.js";

const supported =
  process.platform === "linux" && (process.geteuid?.() ?? 0) > 0;
const paths: string[] = [];
afterEach(async () => {
  await Promise.all(
    paths.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "arrpilot-production-preflight-"));
  paths.push(root);
  const data = join(root, "data");
  const backup = join(root, "backups");
  await Promise.all([
    mkdir(data, { mode: 0o700 }),
    mkdir(backup, { mode: 0o700 }),
  ]);
  const key = join(root, "encryption");
  const session = join(root, "session");
  await Promise.all([
    writeFile(key, "ab".repeat(32) + "\n", { mode: 0o600 }),
    writeFile(session, "cd".repeat(32) + "\r\n", { mode: 0o400 }),
  ]);
  return {
    root,
    data,
    backup,
    key,
    session,
    env: {
      ARRPILOT_PUBLIC_URL: "https://arrpilot.example.invalid:8443",
      ARRPILOT_TRUST_PROXY: "192.0.2.1, 2001:db8:1::/64",
      ARRPILOT_BIND_IP: "127.0.0.1",
      ARRPILOT_PORT: "8443",
      ARRPILOT_DATA_PATH: data,
      ARRPILOT_BACKUP_PATH: backup,
      ARRPILOT_ENCRYPTION_KEY_FILE: key,
      ARRPILOT_SESSION_SECRET_FILE: session,
    },
  };
}

test("unconfigured deployment cannot become ready", async () => {
  const result = await productionInstallationPreflight({});
  expect(result).toMatchObject({
    status: "blocked",
    readiness: "not-assessed",
    checks: {
      edge: "invalid-or-missing",
      storageSeparation: "invalid-or-overlapping",
      encryptionKey: "not-checked",
    },
    verified: {
      runtime: false,
      database: false,
      https: false,
      proxyTraffic: false,
    },
  });
});

describe.skipIf(!supported)(
  "production filesystem and exact edge preparation",
  () => {
    test("validates private file sources and local directory access without mutating storage or leaking values", async () => {
      const { env, data, backup } = await fixture();
      const result = await productionInstallationPreflight(env);
      expect(result).toMatchObject({
        status: "configuration-and-local-access-checked",
        readiness: "not-assessed",
        checks: {
          identity: "non-root-linux",
          edge: "validated-explicit-edge",
          hostBind: "loopback",
          publishedPort: "valid",
          dataDirectory: "private-readable-writable",
          backupDirectory: "private-readable-writable",
          storageSeparation: "separate-paths",
          encryptionKey: "file-validated",
          sessionSecret: "file-validated",
          secretSeparation: "distinct-material",
        },
        verified: {
          filesAndValues: true,
          directoryAccess: true,
          https: false,
          proxyTraffic: false,
          database: false,
          runtime: false,
        },
      });
      const output = JSON.stringify(result);
      for (const value of Object.values(env))
        expect(output).not.toContain(value);
      expect(output).not.toContain("ab".repeat(32));
      expect(output).not.toContain("cd".repeat(32));
      expect(await readdir(data)).toEqual([]);
      expect(await readdir(backup)).toEqual([]);
    });

    test("runtime receives retained admitted material without reopening a changed secret source", async () => {
      const { env, key, session, data } = await fixture();
      const admission = await admitProductionInstallation(env);
      expect(admission?.databaseFile).toBe(join(data, "arrpilot.sqlite"));
      if (!admission) throw new Error("Missing fixture admission");
      const first = admission.browserCookieKey();
      const oauth = admission.oauthProviderKeys();
      expect(oauth.indexKey.equals(oauth.encryptionKey)).toBe(false);
      expect(oauth.indexKey.equals(first)).toBe(false);
      expect(oauth.indexKey.equals(admission.consentCsrfKey())).toBe(false);

      await chmod(session, 0o600);
      await writeFile(session, "ef".repeat(32));
      const sessionRotated = await admitProductionInstallation(env);
      expect(
        sessionRotated?.oauthProviderKeys().indexKey.equals(oauth.indexKey),
      ).toBe(false);
      expect(
        sessionRotated
          ?.oauthProviderKeys()
          .encryptionKey.equals(oauth.encryptionKey),
      ).toBe(true);

      await chmod(key, 0o600);
      await writeFile(key, "12".repeat(32));
      const second = await admitProductionInstallation(env);
      expect(second).not.toBeNull();
      expect(first.equals(second!.browserCookieKey())).toBe(false);
      expect(
        second!
          .oauthProviderKeys()
          .indexKey.equals(sessionRotated!.oauthProviderKeys().indexKey),
      ).toBe(true);
      expect(
        second!.oauthProviderKeys().encryptionKey.equals(oauth.encryptionKey),
      ).toBe(false);

      const context = {
        purpose: "totp",
        recordId: "synthetic",
        ownerId: "synthetic",
      } as const;
      const envelope = admission
        .createVault()
        .seal(Buffer.from("fixture"), context);
      const original = createSecretEnvelope(
        "installation-v1",
        new Map([["installation-v1", Buffer.from("ab".repeat(32), "hex")]]),
      );
      expect(original.open(envelope, context)).toEqual(Buffer.from("fixture"));
      expect(second!.createVault().open(envelope, context)).toBeNull();
      expect(JSON.stringify(admission)).not.toContain("ab".repeat(32));
      expect(JSON.stringify(admission)).not.toContain("cd".repeat(32));
    });

    test("compares actual material across environment and file sources", async () => {
      const { env, session } = await fixture();
      const direct = {
        ...env,
        ARRPILOT_ENCRYPTION_KEY_FILE: "",
        ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32),
      };
      expect(
        (await productionInstallationPreflight(direct)).checks.encryptionKey,
      ).toBe("value-validated");
      await chmod(session, 0o600);
      await writeFile(session, "ab".repeat(32));
      expect(await productionInstallationPreflight(direct)).toMatchObject({
        status: "blocked",
        checks: { secretSeparation: "same-material" },
      });
      expect(await productionInstallationPreflight(env)).toMatchObject({
        status: "blocked",
        checks: { secretSeparation: "same-material" },
      });
      expect(
        await productionInstallationPreflight({
          ...env,
          ARRPILOT_ENCRYPTION_KEY_FILE: "",
          ARRPILOT_SESSION_SECRET_FILE: "",
          ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32),
          ARRPILOT_SESSION_SECRET: "cd".repeat(32),
        }),
      ).toMatchObject({
        status: "configuration-and-local-access-checked",
        checks: {
          secretSeparation: "distinct-material",
          sessionSecret: "value-validated",
        },
      });
    });

    test("rejects missing, conflicting, malformed and unreadable secrets", async () => {
      const { env, root, key } = await fixture();
      for (const [extra, expected] of [
        [{ ARRPILOT_ENCRYPTION_KEY_FILE: "" }, "missing"],
        [{ ARRPILOT_ENCRYPTION_KEY: "ab".repeat(32) }, "conflict"],
        [
          {
            ARRPILOT_ENCRYPTION_KEY_FILE: "",
            ARRPILOT_ENCRYPTION_KEY: "AB".repeat(32),
          },
          "invalid-or-inaccessible",
        ],
        [
          { ARRPILOT_ENCRYPTION_KEY_FILE: join(root, "missing") },
          "invalid-or-inaccessible",
        ],
        [
          { ARRPILOT_ENCRYPTION_KEY_FILE: "relative" },
          "invalid-or-inaccessible",
        ],
      ] as const)
        expect(
          await productionInstallationPreflight({ ...env, ...extra }),
        ).toMatchObject({
          status: "blocked",
          checks: { encryptionKey: expected },
        });
      await chmod(key, 0o644);
      expect(
        (await productionInstallationPreflight(env)).checks.encryptionKey,
      ).toBe("invalid-or-inaccessible");
      await chmod(key, 0o600);
      await writeFile(key, "ab".repeat(33) + "x");
      expect(
        (await productionInstallationPreflight(env)).checks.encryptionKey,
      ).toBe("invalid-or-inaccessible");
    });

    test("rejects links, secret files within persistent storage and storage overlap", async () => {
      const { env, root, key, data, backup } = await fixture();
      const alias = join(root, "key-link");
      await symlink(key, alias);
      expect(
        (
          await productionInstallationPreflight({
            ...env,
            ARRPILOT_ENCRYPTION_KEY_FILE: alias,
          })
        ).checks.encryptionKey,
      ).toBe("invalid-or-inaccessible");
      await rm(alias);
      await link(key, alias);
      expect(
        (await productionInstallationPreflight(env)).checks.encryptionKey,
      ).toBe("invalid-or-inaccessible");
      const inside = join(data, "secret");
      await writeFile(inside, "ab".repeat(32), { mode: 0o600 });
      expect(
        (
          await productionInstallationPreflight({
            ...env,
            ARRPILOT_ENCRYPTION_KEY_FILE: inside,
          })
        ).checks.encryptionKey,
      ).toBe("invalid-or-inaccessible");
      for (const path of [
        data,
        join(data, "nested"),
        "/",
        "relative",
        data + "/",
        undefined,
      ])
        expect(
          await productionInstallationPreflight({
            ...env,
            ARRPILOT_BACKUP_PATH: path,
          }),
        ).toMatchObject({
          status: "blocked",
          checks: {
            storageSeparation: "invalid-or-overlapping",
            encryptionKey: "not-checked",
          },
        });
      const dataAlias = join(root, "data-link");
      await symlink(data, dataAlias);
      expect(
        (
          await productionInstallationPreflight({
            ...env,
            ARRPILOT_DATA_PATH: dataAlias,
          })
        ).checks.dataDirectory,
      ).toBe("invalid-or-inaccessible");
      await chmod(backup, 0o755);
      expect(
        (await productionInstallationPreflight(env)).checks.backupDirectory,
      ).toBe("invalid-or-inaccessible");
      await rm(backup, { recursive: true });
      expect(
        (await productionInstallationPreflight(env)).checks.backupDirectory,
      ).toBe("invalid-or-inaccessible");
    });

    test("rejects unchecked or ambiguous edge, wide host exposure and invalid port", async () => {
      const { env } = await fixture();
      for (const origin of [
        "http://arrpilot.example.invalid",
        "https://arrpilot.example.invalid/",
        "https://ARRPILOT.example.invalid",
        "https://arrpilot.example.invalid.",
        "https://arrpilot.example.invalid:0",
        "https://arrpilot.example.invalid:443",
        "https://[::ffff:7f00:1]",
        "https://arrpilot",
        "https://-bad.example.invalid",
      ]) {
        expect(
          (
            await productionInstallationPreflight({
              ...env,
              ARRPILOT_PUBLIC_URL: origin,
            })
          ).checks.edge,
        ).toBe("invalid-or-missing");
      }
      for (const proxy of [
        "false",
        "true",
        "192.0.2.1/24",
        "192.0.2.1, 192.0.2.1",
        "0.0.0.0/1,128.0.0.0/1",
        "192.0.2.1/024",
      ]) {
        expect(
          (
            await productionInstallationPreflight({
              ...env,
              ARRPILOT_TRUST_PROXY: proxy,
            })
          ).checks.edge,
        ).toBe("invalid-or-missing");
      }
      expect(
        await productionInstallationPreflight({
          ...env,
          ARRPILOT_BIND_IP: "0.0.0.0",
        }),
      ).toMatchObject({
        status: "blocked",
        checks: { hostBind: "invalid-or-exposed" },
      });
      expect(
        await productionInstallationPreflight({
          ...env,
          ARRPILOT_PORT: "65536",
        }),
      ).toMatchObject({
        status: "blocked",
        checks: { publishedPort: "invalid" },
      });
    });
  },
);

test.skipIf(!supported)(
  "production metrics token is a separate private canonical file, not reused installation material",
  async () => {
    const { env, root, data, key, session } = await fixture();
    const file = join(root, "metrics-token"),
      token = "mtr1_" + Buffer.alloc(32, 0x32).toString("base64url");
    await writeFile(file, token + "\n", { mode: 0o600 });
    const enabled = {
      ...env,
      ARRPILOT_METRICS_ENABLED: "true",
      ARRPILOT_METRICS_TOKEN_FILE: file,
    };
    const report = await productionInstallationPreflight(enabled);
    expect(report).toMatchObject({
      status: "configuration-and-local-access-checked",
      checks: { metricsToken: "private-distinct-file-validated" },
      verified: { filesAndValues: true },
    });
    expect(JSON.stringify(report)).not.toContain(token);
    expect(JSON.stringify(report)).not.toContain(file);
    const admission = await admitProductionInstallation(enabled);
    expect(
      admission?.metricsAuthorize?.(["Authorization", "Bearer " + token]),
    ).toBe(true);
    expect(
      admission?.metricsAuthorize?.([
        "Authorization",
        "Bearer mtr1_" + Buffer.alloc(32, 0x33).toString("base64url"),
      ]),
    ).toBe(false);
    expect(
      (await admitProductionInstallation(env))?.metricsAuthorize,
    ).toBeUndefined();
    for (const wrong of [
      { ...enabled, ARRPILOT_METRICS_ENABLED: "false" },
      { ...enabled, ARRPILOT_METRICS_TOKEN_FILE: undefined },
      { ...enabled, ARRPILOT_METRICS_TOKEN_FILE: key },
      { ...enabled, ARRPILOT_METRICS_TOKEN_FILE: session },
      { ...enabled, ARRPILOT_SOURCE_APPROVAL_FILE: file },
    ])
      expect(await admitProductionInstallation(wrong)).toBeNull();
    const inside = join(data, "metrics-token");
    await writeFile(inside, token, { mode: 0o600 });
    expect(
      await admitProductionInstallation({
        ...enabled,
        ARRPILOT_METRICS_TOKEN_FILE: inside,
      }),
    ).toBeNull();
    const relativeAlias = join(root, "alias-token");
    await symlink(file, relativeAlias);
    expect(
      await admitProductionInstallation({
        ...enabled,
        ARRPILOT_METRICS_TOKEN_FILE: relativeAlias,
      }),
    ).toBeNull();
    const hard = join(root, "hard-token");
    await link(file, hard);
    expect(await admitProductionInstallation(enabled)).toBeNull();
    await rm(hard);
    await chmod(file, 0o644);
    expect(await admitProductionInstallation(enabled)).toBeNull();
    await chmod(file, 0o600);
    // A changed mount cannot silently rotate the admitted bearer.
    const rotated = "mtr1_" + Buffer.alloc(32, 0x34).toString("base64url");
    await writeFile(file, rotated);
    expect(
      admission?.metricsAuthorize?.(["Authorization", "Bearer " + token]),
    ).toBe(true);
    expect(
      admission?.metricsAuthorize?.(["Authorization", "Bearer " + rotated]),
    ).toBe(false);
    const readmitted = await admitProductionInstallation(enabled);
    expect(
      readmitted?.metricsAuthorize?.(["Authorization", "Bearer " + rotated]),
    ).toBe(true);
    expect(
      readmitted?.metricsAuthorize?.(["Authorization", "Bearer " + token]),
    ).toBe(false);
    for (const byte of [0xab, 0xcd]) {
      await writeFile(
        file,
        "mtr1_" + Buffer.alloc(32, byte).toString("base64url"),
      );
      expect(await admitProductionInstallation(enabled)).toBeNull();
    }
  },
);

test.skipIf(!supported)(
  "production daily backup validates private tmpfs, separate storage and independently decoded keys without creating a journal",
  async () => {
    const { root, data, backup, env } = await fixture();
    const tempfs =
      (await statfs(tmpdir(), { bigint: true })).type === 0x01021994n
        ? tmpdir()
        : "/dev/shm";
    // A normal Linux production CI runner has /dev/shm. Never substitute
    // persistent disk or mark this branch successful without actual tmpfs.
    expect((await statfs(tempfs, { bigint: true })).type).toBe(0x01021994n);
    const scratch = await mkdtemp(join(tempfs, "arrpilot-backup-scratch-"));
    paths.push(scratch);
    const archives = join(backup, "daily"),
      journalDir = join(backup, "journal"),
      journal = join(journalDir, "daily.sqlite"),
      keyFile = join(root, "archive-key");
    await Promise.all([
      mkdir(archives, { mode: 0o700 }),
      mkdir(journalDir, { mode: 0o700 }),
    ]);
    await writeFile(keyFile, "33".repeat(32), { mode: 0o600 });
    const enabled = {
      ...env,
      ARRPILOT_PRODUCTION_LIVE_BACKUP: "1",
      ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR: archives,
      ARRPILOT_LIVE_BACKUP_JOURNAL_FILE: journal,
      ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: scratch,
      ARRPILOT_LIVE_BACKUP_KEY_FILE: keyFile,
    };
    const report = await productionInstallationPreflight(enabled);
    expect(report).toMatchObject({
      status: "configuration-and-local-access-checked",
      checks: { liveBackup: "private-storage-and-distinct-key-validated" },
      verified: { filesAndValues: true, database: false, runtime: false },
    });
    expect(JSON.stringify(report)).not.toContain(root);
    expect(JSON.stringify(report)).not.toContain(scratch);
    expect(JSON.stringify(report)).not.toContain("33".repeat(32));
    const result = await admitProductionInstallation(enabled);
    expect(result?.liveBackup).toMatchObject({
      archives,
      scratch,
      journal,
      retention: { daily: 7, weekly: 4, monthly: 6 },
    });
    expect(
      result?.liveBackup
        ?.loadArchiveKey()
        .equals(createSecretKey(Buffer.alloc(32, 0x33))),
    ).toBe(true);
    expect(await readdir(archives)).toEqual([]);
    expect(await readdir(journalDir)).toEqual([]);
    expect(await readdir(data)).toEqual([]);
    expect(await readdir(scratch)).toEqual([]);
    await writeFile(keyFile, "34".repeat(32));
    expect(
      result?.liveBackup
        ?.loadArchiveKey()
        .equals(createSecretKey(Buffer.alloc(32, 0x33))),
    ).toBe(true);
    expect(
      (await admitProductionInstallation(enabled))?.liveBackup
        ?.loadArchiveKey()
        .equals(createSecretKey(Buffer.alloc(32, 0x34))),
    ).toBe(true);
    for (const byte of ["ab", "cd"]) {
      await writeFile(keyFile, byte.repeat(32));
      expect(await admitProductionInstallation(enabled)).toBeNull();
    }
    await writeFile(keyFile, "33".repeat(32));
    const metricsFile = join(root, "metrics");
    await writeFile(
      metricsFile,
      "mtr1_" + Buffer.alloc(32, 0x33).toString("base64url"),
      { mode: 0o600 },
    );
    const withMetrics = {
      ...enabled,
      ARRPILOT_METRICS_ENABLED: "true",
      ARRPILOT_METRICS_TOKEN_FILE: metricsFile,
    };
    expect(await admitProductionInstallation(withMetrics)).toBeNull();
    await writeFile(
      metricsFile,
      "mtr1_" + Buffer.alloc(32, 0x35).toString("base64url"),
    );
    expect(
      (await admitProductionInstallation(withMetrics))?.metricsAuthorize,
    ).toBeTypeOf("function");
    await chmod(archives, 0o755);
    expect(await admitProductionInstallation(enabled)).toBeNull();
    await chmod(archives, 0o700);
    await chmod(keyFile, 0o644);
    expect(await admitProductionInstallation(enabled)).toBeNull();
    await chmod(keyFile, 0o600);
    const keyAlias = join(root, "alias-archive");
    await symlink(keyFile, keyAlias);
    expect(
      await admitProductionInstallation({
        ...enabled,
        ARRPILOT_LIVE_BACKUP_KEY_FILE: keyAlias,
      }),
    ).toBeNull();
    const hard = join(root, "hard-archive");
    await link(keyFile, hard);
    expect(await admitProductionInstallation(enabled)).toBeNull();
    await rm(hard);
    const persistentScratch = await mkdtemp(
      join(process.cwd(), ".arrpilot-test-persistent-scratch-"),
    );
    paths.push(persistentScratch);
    if (
      (await statfs(persistentScratch, { bigint: true })).type !== 0x01021994n
    )
      expect(
        await admitProductionInstallation({
          ...enabled,
          ARRPILOT_LIVE_BACKUP_SCRATCH_DIR: persistentScratch,
        }),
      ).toBeNull();
    expect(
      await admitProductionInstallation({
        ...enabled,
        ARRPILOT_PRODUCTION_LIVE_BACKUP: "0",
      }),
    ).toBeNull();
    expect(
      (await admitProductionInstallation(env))?.liveBackup,
    ).toBeUndefined();
  },
);
