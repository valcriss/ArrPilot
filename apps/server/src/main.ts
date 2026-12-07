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
let closing: Promise<void> | undefined;
function close() {
  return (closing ??= app.close().catch(() => {
    console.error("ArrPilot shutdown failed");
    process.exitCode = 1;
  }));
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void close();
  });
}

try {
  await app.listen({ host: config.host, port: config.port });
} catch {
  console.error("ArrPilot startup failed");
  process.exitCode = 1;
  await close();
}
