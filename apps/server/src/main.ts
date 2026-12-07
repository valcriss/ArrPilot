import { buildApp } from "./app.js";
import { readServerConfig } from "./config.js";

const config = readServerConfig(process.env);
const app = buildApp();
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  });
}
await app.listen(config);
