import { buildApp } from "./app.js";

const rawPort = process.env.PORT ?? "3000";
const port = Number(rawPort);
if (
  !/^\d+$/.test(rawPort) ||
  !Number.isInteger(port) ||
  port < 1 ||
  port > 65_535
) {
  throw new Error("PORT must be an integer from 1 to 65535");
}

const app = buildApp();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  });
}
await app.listen({ host: "127.0.0.1", port });
