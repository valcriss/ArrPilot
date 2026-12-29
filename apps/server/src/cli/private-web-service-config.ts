import { isAbsolute } from "node:path";
import process from "node:process";
import { readDatabaseFile } from "../config.js";

const serviceKeys = new Set([
  "ARRPILOT_DATABASE_FILE",
  "ARRPILOT_ENCRYPTION_KEY_FILE",
  "ARRPILOT_PORT",
  "ARRPILOT_PRIVATE_SERVICE_MODE",
  "ARRPILOT_PRIVATE_ARR_APPROVAL_FILE",
]);

function localPath(value: string | undefined): value is string {
  return (
    value !== undefined &&
    value.length > 0 &&
    value === value.trim() &&
    !value.includes("\0") &&
    isAbsolute(value) &&
    (process.platform === "win32"
      ? /^[a-z]:[\\/]/iu.test(value)
      : !value.startsWith("//"))
  );
}

/** Strict, operator-selected candidate service only. Inherited ArrPilot
 * options (public binds, raw secrets, workers and OAuth trial switches)
 * are refused rather than silently changing the selected service mode. */
export function readPrivateWebServiceConfig(
  env: Readonly<Record<string, string | undefined>>,
) {
  if (
    Object.keys(env).some(
      (key) =>
        key.startsWith("ARRPILOT_") &&
        env[key] !== undefined &&
        !serviceKeys.has(key),
    )
  )
    return null;
  const port = env.ARRPILOT_PORT;
  const mode = env.ARRPILOT_PRIVATE_SERVICE_MODE;
  const key = env.ARRPILOT_ENCRYPTION_KEY_FILE;
  const approval = env.ARRPILOT_PRIVATE_ARR_APPROVAL_FILE;
  if (
    !port ||
    !/^[1-9][0-9]{0,4}$/u.test(port) ||
    Number(port) < 1024 ||
    Number(port) > 65535 ||
    (mode !== "setup" && mode !== "active") ||
    !localPath(key)
  )
    return null;
  if (mode === "setup" && approval !== undefined) return null;
  if (mode === "active" && (!localPath(approval) || approval === key))
    return null;
  let databaseFile: string | undefined;
  try {
    databaseFile = readDatabaseFile(env);
  } catch {
    return null;
  }
  if (!databaseFile || databaseFile === key || databaseFile === approval)
    return null;
  return {
    databaseFile,
    port: Number(port),
    // Only the pre-existing source setup admission receives these settings.
    // No raw key, proxy setting, scheduler, OAuth trial or other inherited flag.
    previewEnv: {
      ARRPILOT_ENCRYPTION_KEY_FILE: key,
      ...(mode === "active"
        ? {
            ARRPILOT_ACTIVE_LOCAL_SOURCES: "1",
            ARRPILOT_PRIVATE_ARR_APPROVAL_FILE: approval,
          }
        : {}),
    },
  };
}
