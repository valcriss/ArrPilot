import { writeFileSync } from "node:fs";
import process from "node:process";
import { runLocalAdmin } from "./cli/local-admin.js";

try {
  process.exitCode = await runLocalAdmin(process.argv.slice(2), process.env, {
    isTerminal: process.stdout.isTTY === true,
    stdout: (message) => writeFileSync(1, message, "utf8"),
    stderr: (message) => writeFileSync(2, message, "utf8"),
  });
} catch {
  // If the console is unavailable, avoid another write or an error stack.
  process.exitCode = 1;
}
