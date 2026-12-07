import { buildApp } from "./app.js";
import { readServerConfig } from "./config.js";

const config = readServerConfig(process.env);
const app = buildApp({
  ...(config.databaseFile === undefined
    ? {}
    : { databaseFile: config.databaseFile }),
  onDatabaseCheck(result) {
    if (result.status === "blocked") {
      console.warn("ArrPilot startup database check:", result.code);
    }
  },
});
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  });
}
await app.listen({ host: config.host, port: config.port });
