import { isAbsolute } from "node:path";
import process from "node:process";
import { z } from "zod";

const portSchema = z
  .string()
  .min(1)
  .max(5)
  .refine((value) => !/\D/.test(value))
  .transform(Number)
  .pipe(z.number().int().min(1).max(65_535));

export function readServerConfig(
  env: Readonly<Record<string, string | undefined>>,
) {
  const name = env.ARRPILOT_PORT !== undefined ? "ARRPILOT_PORT" : "PORT";
  const parsed = portSchema.safeParse(env[name] ?? "3000");
  if (!parsed.success) {
    // Report the invalid setting, never its raw value or surrounding environment.
    throw new Error(`${name} must be an integer from 1 to 65535`);
  }
  const databaseFile = readDatabaseFile(env);
  return {
    host: "127.0.0.1",
    port: parsed.data,
    ...(databaseFile === undefined ? {} : { databaseFile }),
  } as const;
}

export function readDatabaseFile(
  env: Readonly<Record<string, string | undefined>>,
) {
  const databaseFile = env.ARRPILOT_DATABASE_FILE;
  if (
    databaseFile !== undefined &&
    (!isAbsolute(databaseFile) ||
      databaseFile !== databaseFile.trim() ||
      databaseFile.includes("\0") ||
      (process.platform === "win32"
        ? !/^[a-z]:[\\/]/i.test(databaseFile)
        : databaseFile.startsWith("//")))
  ) {
    throw new Error("ARRPILOT_DATABASE_FILE must be an absolute local path");
  }
  return databaseFile;
}
