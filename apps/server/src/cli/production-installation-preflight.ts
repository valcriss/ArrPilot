import { readProductionMetricsTokenFile } from "../infrastructure/local-metrics-token.js";
import { Buffer } from "node:buffer";
import { createHmac, createSecretKey, type KeyObject } from "node:crypto";
import { constants } from "node:fs";
import { access, lstat, realpath, statfs } from "node:fs/promises";
import { readProductionLiveBackupDeclaration } from "./production-live-backup-declaration.js";
import { readProductionOrigin } from "../network/production-origin.js";
import { posix } from "node:path";
import process from "node:process";
import { reviewDeploymentConfiguration } from "../application/deployment-configuration-review.js";
import { createTrustedProxyTransportPolicy } from "../http/web-auth-origin.js";
import {
  externalSecretEnvelopeFromKey,
  loadPrivateInstallationKeyFile,
} from "../infrastructure/external-encryption-key.js";

type Env = Readonly<Record<string, string | undefined>>;
type DirectoryCheck = "private-readable-writable" | "invalid-or-inaccessible";
type SecretCheck =
  | "value-validated"
  | "file-validated"
  | "missing"
  | "conflict"
  | "invalid-or-inaccessible";

function canonicalPath(path: string | undefined): path is string {
  return (
    typeof path === "string" &&
    path.length <= 4096 &&
    path !== "/" &&
    path.startsWith("/") &&
    !path.startsWith("//") &&
    !path.endsWith("/") &&
    path === path.trim() &&
    Array.from(path).every((character) => {
      const code = character.charCodeAt(0);
      return code >= 32 && code !== 127;
    }) &&
    posix.normalize(path) === path
  );
}

function inside(parent: string, child: string) {
  return child === parent || child.startsWith(parent + "/");
}

async function directory(path: string | undefined): Promise<DirectoryCheck> {
  if (!canonicalPath(path)) return "invalid-or-inaccessible";
  try {
    const info = await lstat(path);
    if (
      !info.isDirectory() ||
      (info.mode & 0o777) !== 0o700 ||
      info.uid !== process.geteuid?.() ||
      (await realpath(path)) !== path
    ) {
      return "invalid-or-inaccessible";
    }
    await access(path, constants.R_OK | constants.W_OK | constants.X_OK);
    return "private-readable-writable";
  } catch {
    return "invalid-or-inaccessible";
  }
}

async function secret(
  value: string | undefined,
  file: string | undefined,
  directories: readonly string[],
): Promise<{ check: SecretCheck; key?: KeyObject }> {
  if (value && file) return { check: "conflict" };
  if (!value && !file) return { check: "missing" };
  try {
    if (file) {
      if (
        !canonicalPath(file) ||
        directories.some((parent) => inside(parent, file)) ||
        (await realpath(file)) !== file
      )
        return { check: "invalid-or-inaccessible" };
      const info = await lstat(file);
      if (!info.isFile() || info.uid !== process.geteuid?.())
        return { check: "invalid-or-inaccessible" };
      // Same bounded, descriptor-based reader as the existing private key path.
      // In particular: no symlinks, special files, hard links or group/world access.
      return {
        check: "file-validated",
        key: await loadPrivateInstallationKeyFile(file),
      };
    }
    if (!value || !/^[0-9a-f]{64}$/u.test(value))
      return { check: "invalid-or-inaccessible" };
    const bytes = Buffer.from(value, "hex");
    try {
      return { check: "value-validated", key: createSecretKey(bytes) };
    } finally {
      bytes.fill(0);
    }
  } catch {
    return { check: "invalid-or-inaccessible" };
  }
}

/** The existing descriptor reader verifies private owner/nlink/format.
 * Also compare the canonical path's identity before and after the read;
 * no file location or key material is returned in the public report. */
async function privateArchiveKey(path: string) {
  if (!canonicalPath(path) || (await realpath(path)) !== path)
    throw Error("Invalid archive key");
  const before = await lstat(path, { bigint: true });
  const key = await loadPrivateInstallationKeyFile(path);
  const after = await lstat(path, { bigint: true });
  if (
    !after.isFile() ||
    after.nlink !== 1n ||
    after.uid !== BigInt(process.geteuid?.() ?? -1) ||
    (after.mode & 0o077n) !== 0n ||
    before.dev !== after.dev ||
    before.ino !== after.ino ||
    before.ctimeNs !== after.ctimeNs ||
    before.size !== after.size ||
    before.mode !== after.mode ||
    (await realpath(path)) !== path
  )
    throw Error("Invalid archive key");
  return key;
}

function edgePolicy(env: Env) {
  const review = reviewDeploymentConfiguration(env);
  if (
    review.checks.publicOrigin !== "https-origin" ||
    review.checks.trustedProxy !== "explicit-addresses"
  )
    return "invalid-or-missing";
  try {
    const origin = readProductionOrigin(env.ARRPILOT_PUBLIC_URL);
    if (!origin) return "invalid-or-missing";
    // The existing transport validator additionally rejects duplicate peers,
    // misaligned CIDRs and combined ranges that admit a whole address family.
    createTrustedProxyTransportPolicy({
      origin: origin.origin,
      proxyAddresses: env
        .ARRPILOT_TRUST_PROXY!.split(",")
        .map((entry) => entry.trim()),
    });
    return "validated-explicit-edge";
  } catch {
    return "invalid-or-missing";
  }
}

/** Operator-side production-preparation check. No DB open, network request,
 * mutation, listener, secret output or production-readiness assertion. The
 * supplied paths refer to the filesystem of the effective service user. */
async function inspectProductionInstallation(env: Env) {
  const review = reviewDeploymentConfiguration(env);
  const identity =
    process.platform === "linux" && (process.geteuid?.() ?? 0) > 0
      ? "non-root-linux"
      : "unsupported-or-root";
  const data = env.ARRPILOT_DATA_PATH;
  const backup = env.ARRPILOT_BACKUP_PATH;
  const distinct =
    canonicalPath(data) &&
    canonicalPath(backup) &&
    !inside(data, backup) &&
    !inside(backup, data);
  const directories = distinct ? [data, backup] : [];
  // Invalid platform or directory declarations prevent opening any secret file.
  const [dataDirectory, backupDirectory] =
    identity === "non-root-linux" && distinct
      ? await Promise.all([directory(data), directory(backup)])
      : (["invalid-or-inaccessible", "invalid-or-inaccessible"] as const);
  const storageOk =
    dataDirectory === "private-readable-writable" &&
    backupDirectory === "private-readable-writable";
  const [encryption, session] = storageOk
    ? await Promise.all([
        secret(
          env.ARRPILOT_ENCRYPTION_KEY,
          env.ARRPILOT_ENCRYPTION_KEY_FILE,
          directories,
        ),
        secret(
          env.ARRPILOT_SESSION_SECRET,
          env.ARRPILOT_SESSION_SECRET_FILE,
          directories,
        ),
      ])
    : ([{ check: "not-checked" }, { check: "not-checked" }] as const);
  const separation =
    "key" in encryption && encryption.key && "key" in session && session.key
      ? encryption.key.equals(session.key)
        ? "same-material"
        : "distinct-material"
      : "not-checked";
  const backupDeclaration = readProductionLiveBackupDeclaration(env);
  const backupDeclared =
    backupDeclaration === null || backupDeclaration.enabled;
  let liveBackup:
    | {
        archives: string;
        scratch: string;
        journal: string;
        retention: { daily: number; weekly: number; monthly: number };
        loadArchiveKey: () => KeyObject;
      }
    | undefined;
  let archiveKey: KeyObject | undefined;
  if (
    backupDeclaration?.enabled &&
    storageOk &&
    separation === "distinct-material" &&
    "key" in encryption &&
    encryption.key &&
    "key" in session &&
    session.key
  ) {
    try {
      const { archives, scratch, journal, keyFile, retention } =
        backupDeclaration;
      const privateDirectories = [archives, scratch, posix.dirname(journal)];
      if (
        !(await Promise.all(privateDirectories.map(directory))).every(
          (result) => result === "private-readable-writable",
        ) ||
        (await statfs(scratch, { bigint: true })).type !== 0x01021994n ||
        // Persistent keys and any source approval are never located in
        // ephemeral plaintext scratch, nor in writable backup subtrees.
        [
          env.ARRPILOT_ENCRYPTION_KEY_FILE,
          env.ARRPILOT_SESSION_SECRET_FILE,
          env.ARRPILOT_METRICS_TOKEN_FILE,
          env.ARRPILOT_SOURCE_APPROVAL_FILE,
        ].some(
          (file) =>
            file !== undefined &&
            privateDirectories.some((dir) => inside(dir, file)),
        )
      )
        throw Error("Invalid private backup storage");
      const key = await privateArchiveKey(keyFile);
      if (key.equals(encryption.key) || key.equals(session.key))
        throw Error("Archive key must be independent");
      archiveKey = key;
      liveBackup = Object.freeze({
        archives,
        scratch,
        journal,
        retention: Object.freeze({ ...retention }),
        loadArchiveKey: () => key,
      });
    } catch {
      /* fail closed; no path or material in report */
    }
  }
  const backupOk = !backupDeclared || liveBackup !== undefined;
  const metricsFlag = env.ARRPILOT_METRICS_ENABLED,
    metricsFile = env.ARRPILOT_METRICS_TOKEN_FILE;
  const metricsDeclared =
    (metricsFlag !== undefined && metricsFlag !== "false") ||
    metricsFile !== undefined;
  let metricsAuthorize:
    Awaited<ReturnType<typeof readProductionMetricsTokenFile>> | undefined;
  if (
    metricsFlag === "true" &&
    storageOk &&
    separation === "distinct-material" &&
    "key" in encryption &&
    encryption.key &&
    "key" in session &&
    session.key &&
    canonicalPath(metricsFile) &&
    !directories.some((parent) => inside(parent, metricsFile)) &&
    ![
      env.ARRPILOT_ENCRYPTION_KEY_FILE,
      env.ARRPILOT_SESSION_SECRET_FILE,
      env.ARRPILOT_SOURCE_APPROVAL_FILE,
    ].includes(metricsFile)
  ) {
    try {
      metricsAuthorize = await readProductionMetricsTokenFile(metricsFile, [
        encryption.key,
        session.key,
        ...(archiveKey ? [archiveKey] : []),
      ]);
    } catch {
      /* fail closed without path, token or material */
    }
  }
  const metricsOk = !metricsDeclared || metricsAuthorize !== undefined;
  const checks = {
    identity,
    edge: edgePolicy(env),
    hostBind:
      review.checks.bindAddress === "loopback"
        ? "loopback"
        : "invalid-or-exposed",
    publishedPort: review.checks.publishedPort,
    storageSeparation: distinct ? "separate-paths" : "invalid-or-overlapping",
    dataDirectory,
    backupDirectory,
    encryptionKey: encryption.check,
    sessionSecret: session.check,
    secretSeparation: separation,
    ...(backupDeclared
      ? {
          liveBackup: liveBackup
            ? "private-storage-and-distinct-key-validated"
            : "invalid-or-inaccessible",
        }
      : {}),
    ...(metricsDeclared
      ? {
          metricsToken: metricsAuthorize
            ? "private-distinct-file-validated"
            : "invalid-or-inaccessible",
        }
      : {}),
  };
  const valid =
    identity === "non-root-linux" &&
    storageOk &&
    checks.edge === "validated-explicit-edge" &&
    checks.hostBind === "loopback" &&
    checks.publishedPort === "valid" &&
    separation === "distinct-material" &&
    metricsOk &&
    backupOk;
  const report = {
    status: valid ? "configuration-and-local-access-checked" : "blocked",
    checks,
    readiness: "not-assessed",
    verified: {
      filesAndValues:
        separation === "distinct-material" && metricsOk && backupOk,
      directoryAccess: storageOk,
      https: false,
      proxyTraffic: false,
      database: false,
      runtime: false,
    },
  } as const;
  if (
    !valid ||
    !("key" in encryption) ||
    !encryption.key ||
    !("key" in session) ||
    !session.key ||
    !distinct
  )
    return { report, admission: null };
  const origin = readProductionOrigin(env.ARRPILOT_PUBLIC_URL);
  if (!origin) return { report, admission: null };
  // Retain the actual admitted material in a closure, not in serializable
  // settings. Browser cookies use a dedicated derived key, never the vault key.
  const encryptionMaterial = encryption.key,
    sessionMaterial = session.key;
  function derive(label: string, material = sessionMaterial) {
    const bytes = createHmac("sha256", material).update(label, "utf8").digest();
    try {
      return createSecretKey(bytes);
    } finally {
      bytes.fill(0);
    }
  }
  const cookieKey = derive("arrpilot/browser-cookie/v1\0");
  const csrfKey = derive("arrpilot/browser-consent-csrf/v1\0");
  const oauthIndexKey = derive("arrpilot/oauth-provider-index/v1\0");
  const oauthReadConsentKey = derive("arrpilot/oauth-read-consent-index/v1\0");
  const mcpStatisticsKey = derive(
    "arrpilot/production-mcp-statistics-identity/v1\0",
  );
  const oauthEncryptionKey = derive(
    "arrpilot/oauth-provider-payload/v1\0",
    encryptionMaterial,
  );
  const admission = Object.freeze({
    origin: origin.origin,
    proxyAddresses: Object.freeze(
      env.ARRPILOT_TRUST_PROXY!.split(",").map((entry) => entry.trim()),
    ),
    databaseFile: posix.join(data, "arrpilot.sqlite"),
    ...(metricsAuthorize ? { metricsAuthorize } : {}),
    ...(liveBackup ? { liveBackup } : {}),
    createVault: () =>
      externalSecretEnvelopeFromKey("installation-v1", encryptionMaterial),
    browserCookieKey: () => cookieKey,
    consentCsrfKey: () => csrfKey,
    oauthReadConsentKey: () => oauthReadConsentKey,
    mcpStatisticsKey: () => mcpStatisticsKey,
    oauthProviderKeys: () =>
      Object.freeze({
        indexKey: oauthIndexKey,
        encryptionKey: oauthEncryptionKey,
      }),
  });
  return { report, admission };
}

/** Public redacted CLI output, never key capabilities. */
export async function productionInstallationPreflight(env: Env) {
  return (await inspectProductionInstallation(env)).report;
}

/** Internal preparation for the admitted service. No keys are re-read after
 * validation; no database or network is opened here. */
export async function admitProductionInstallation(env: Env) {
  return (await inspectProductionInstallation(env)).admission;
}
