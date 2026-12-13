import { writeFileSync } from "node:fs";
import process from "node:process";
import { runLocalAdmin } from "./cli/local-admin.js";

const args = process.argv.slice(2);
const stopping = new AbortController();
const requestStop = () => stopping.abort();
const serving =
  args.length === 1 &&
  (args[0] === "bootstrap-serve" ||
    args[0] === "totp-serve" ||
    args[0] === "preview-serve" ||
    args[0] === "source-setup-serve");
if (serving) {
  // Keep the handlers installed until the DB lease has actually been released.
  process.on("SIGINT", requestStop);
  process.on("SIGTERM", requestStop);
}
try {
  process.exitCode = await runLocalAdmin(
    args,
    process.env,
    {
      isTerminal: process.stdout.isTTY === true,
      isInputTerminal: process.stdin.isTTY === true,
      stdout: (message) => writeFileSync(1, message, "utf8"),
      stderr: (message) => writeFileSync(2, message, "utf8"),
    },
    stopping.signal,
  );
} catch {
  // If the console is unavailable, avoid another write or an error stack.
  process.exitCode = 1;
} finally {
  if (serving) {
    process.off("SIGINT", requestStop);
    process.off("SIGTERM", requestStop);
  }
}
