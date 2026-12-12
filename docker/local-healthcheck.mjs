import process from "node:process";
import { readServerConfig } from "../apps/server/dist/config.js";

try {
  const { host, port } = readServerConfig(process.env);
  const response = await globalThis.fetch(
    `http://${host}:${port}/health/live`,
    {
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(2000),
    },
  );
  const result = response.ok ? await response.json() : null;
  if (result?.status !== "ok") process.exitCode = 1;
} catch {
  process.exitCode = 1;
}
