import process from "node:process";
import { buildApp } from "./app.js";

/** Transport-only process for isolated test proxies, never a deployment. */
async function run(): Promise<void> {
  const origin = process.env.ARRPILOT_PROXY_REHEARSAL_ORIGIN;
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== "--loopback-rehearsal" ||
    typeof origin !== "string" ||
    origin.length > 256 ||
    !/^https:\/\/[a-z0-9][a-z0-9.-]*\.(?:test|invalid)(?::[0-9]{1,5})?$/u.test(
      origin,
    ) ||
    process.env.ARRPILOT_DATABASE_FILE !== undefined
  ) {
    process.stderr.write("Invalid loopback proxy rehearsal configuration.\n");
    process.exitCode = 2;
    return;
  }
  const app = buildApp({
    trustedProxyTransport: { origin, proxyAddresses: ["127.0.0.1"] },
  });
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= app.close());
  function stop() {
    void close().catch(() => {
      process.exitCode = 1;
    });
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  app.addHook("onClose", () => {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
    return Promise.resolve();
  });
  try {
    const endpoint = await app.listen({ host: "127.0.0.1", port: 0 });
    if (closing === undefined)
      process.stdout.write(
        JSON.stringify({
          endpoint,
          mode: "transport-rehearsal",
          releaseReady: false,
        }) + "\n",
      );
  } catch {
    await close();
    if (process.exitCode === undefined) process.exitCode = 1;
  }
}

try {
  await run();
} catch {
  process.stderr.write("Loopback proxy rehearsal failed.\n");
  process.exitCode = 1;
}
