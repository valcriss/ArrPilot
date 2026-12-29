import { buildApp } from "./app.js";
import { readServerConfig } from "./config.js";

const mode = process.env.ARRPILOT_RUNTIME_MODE;
if (mode === "production") {
  const controller = new AbortController();
  let service:
    | Awaited<
        ReturnType<
          typeof import("./application/start-production-web-service.js").startProductionWebService
        >
      >
    | undefined;
  const stop = () => {
    controller.abort();
    void service?.close().catch(() => {
      console.error("ArrPilot production shutdown failed");
      process.exitCode = 1;
    });
  };
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, stop);
  try {
    const { startProductionWebService } =
      await import("./application/start-production-web-service.js");
    service = await startProductionWebService(process.env, controller.signal);
  } catch {
    if (!controller.signal.aborted) {
      console.error("ArrPilot production startup blocked");
      process.exitCode = 1;
    }
    stop();
  }
} else if (mode !== undefined) {
  console.error("ArrPilot unknown runtime mode");
  process.exitCode = 1;
} else {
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
}
