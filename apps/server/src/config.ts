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
  return { host: "127.0.0.1", port: parsed.data } as const;
}
