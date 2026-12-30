import { productVersion, readProductVersion } from "@arrpilot/core";
import { get } from "node:http";
import { readFile } from "node:fs/promises";
import { URL } from "node:url";
import { inspectLocalInstallation } from "@arrpilot/database";
import { readDatabaseFile, readServerConfig } from "../config.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";

type Env = Readonly<Record<string, string | undefined>>;
const noInspection = Object.freeze({
  administrator: "unchecked",
  secondFactor: "unchecked",
});

function checkProcess(port: number) {
  return new Promise<"responding" | "unavailable">((resolve) => {
    // Direct loopback, no global fetch dispatcher, proxies or redirects.
    const request = get(
      {
        hostname: "127.0.0.1",
        port,
        path: "/health/live",
        agent: false,
        signal: AbortSignal.timeout(750),
      },
      (response) => {
        response.on("error", () => resolve("unavailable"));
        if (response.statusCode !== 200) {
          resolve("unavailable");
          response.destroy();
          return;
        }
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          body += chunk;
          if (body.length > 64) {
            resolve("unavailable");
            response.destroy();
          }
        });
        response.on("end", () =>
          resolve(body === '{"status":"ok"}' ? "responding" : "unavailable"),
        );
      },
    );
    request.on("error", () => resolve("unavailable"));
  });
}

async function checkEncryptionKey(env: Env) {
  if (!env.ARRPILOT_ENCRYPTION_KEY_FILE && !env.ARRPILOT_ENCRYPTION_KEY)
    return "not-configured";
  try {
    // Format and readability only, not a check against saved credentials.
    await loadExternalSecretEnvelope(env, "installation-v1");
    return "readable-format";
  } catch {
    return "invalid-or-unreadable";
  }
}

async function inspectDatabase(env: Env) {
  let db;
  try {
    db = readDatabaseFile(env);
  } catch {
    return { database: "invalid-configuration", ...noInspection };
  }
  return db === undefined
    ? { database: "not-configured", ...noInspection }
    : inspectLocalInstallation(db);
}

function portFromConfig(env: Env) {
  try {
    return readServerConfig({
      ARRPILOT_PORT: env.ARRPILOT_PORT,
      PORT: env.PORT,
    }).port;
  } catch {
    return null;
  }
}

export async function installationDoctor(env: Env) {
  const port = portFromConfig(env);
  const [storage, process, encryptionKey] = await Promise.all([
    inspectDatabase(env),
    port === null ? "invalid-configuration" : checkProcess(port),
    checkEncryptionKey(env),
  ]);
  return { ...storage, process, encryptionKey, readiness: "not-assessed" };
}

export async function localServerVersion() {
  const manifest: unknown = JSON.parse(
    await readFile(new URL("../../package.json", import.meta.url), "utf8"),
  );
  if (
    manifest === null ||
    typeof manifest !== "object" ||
    !("version" in manifest) ||
    readProductVersion(manifest.version) !== productVersion
  ) {
    throw new Error("Unusable component version");
  }
  return { component: "@arrpilot/server", version: productVersion };
}
