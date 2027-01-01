import { writeFileSync } from "node:fs";
import process from "node:process";
import { runLocalAdmin } from "./cli/local-admin.js";
import { openPrivateTerminal } from "./cli/local-terminal-input.js";

const display = (message: string) => writeFileSync(1, message, "utf8");

const args = process.argv.slice(2);
const stopping = new AbortController();
const requestStop = () => stopping.abort();
const terminalOperation =
  args.length === 1 &&
  (args[0] === "bootstrap-terminal" ||
    args[0] === "totp-terminal" ||
    args[0] === "totp-rotate-terminal" ||
    args[0] === "account-create-terminal" ||
    args[0] === "account-disable-terminal" ||
    args[0] === "password-reset-terminal" ||
    args[0] === "invitation-issue-terminal" ||
    args[0] === "invitation-cancel-terminal" ||
    args[0] === "password-reset-issue-terminal" ||
    args[0] === "password-reset-cancel-terminal" ||
    args[0] === "recovery-codes-terminal" ||
    args[0] === "invitation-accept-terminal" ||
    args[0] === "notification-seal");
const interactiveOperation =
  terminalOperation ||
  (args.length === 1 &&
    (args[0] === "private-service-serve" ||
      args[0] === "bootstrap-serve" ||
      args[0] === "totp-serve" ||
      args[0] === "preview-serve" ||
      args[0] === "source-setup-serve" ||
      args[0] === "mcp-trial-serve"));
if (interactiveOperation) {
  // Keep the handlers installed until the DB lease has actually been released.
  process.on("SIGINT", requestStop);
  process.on("SIGTERM", requestStop);
}
let terminal: ReturnType<typeof openPrivateTerminal> | undefined;
try {
  if (
    terminalOperation &&
    process.stdin.isTTY === true &&
    process.stdout.isTTY === true
  ) {
    terminal = openPrivateTerminal(process.stdin, display, requestStop);
  }
  process.exitCode = await runLocalAdmin(
    args,
    process.env,
    {
      isTerminal: process.stdout.isTTY === true,
      isInputTerminal: process.stdin.isTTY === true,
      stdout: display,
      ...(terminal === undefined ? {} : { prompt: terminal.prompt }),
      stderr: (message) => writeFileSync(2, message, "utf8"),
    },
    stopping.signal,
  );
} catch {
  // If the console is unavailable, avoid another write or an error stack.
  process.exitCode = 1;
} finally {
  try {
    terminal?.close();
  } catch {
    process.exitCode = 1;
  }
  if (interactiveOperation) {
    process.off("SIGINT", requestStop);
    process.off("SIGTERM", requestStop);
  }
}
