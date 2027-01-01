import { openOfflinePasswordRecovery } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { normalizeAccountEmail } from "../application/account-email.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import type { PrivatePrompt } from "./local-terminal-input.js";
type TerminalIo = Readonly<{
  prompt: PrivatePrompt;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;
/** Host-only self recovery. The existing private key and the account's
 * confirmed authenticator are required; never create a session or show a secret. */
export async function runLocalPasswordRecovery(
  file: string,
  env: Readonly<Record<string, string | undefined>>,
  io: TerminalIo,
  externalSignal?: AbortSignal,
): Promise<number> {
  const deadline = AbortSignal.timeout(5 * 60 * 1000);
  const signal = externalSignal
    ? AbortSignal.any([externalSignal, deadline])
    : deadline;
  let committed = false;
  try {
    if (signal.aborted) return 1;
    const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
      privateFile: true,
    });
    const ceremony = await openOfflinePasswordRecovery(file, signal);
    let closing: Promise<void> | undefined;
    const close = () => (closing ??= ceremony.close());
    const abort = () => {
      void close().catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      if (signal.aborted) return 1;
      const email = await io.prompt("Account email (hidden): ", signal);
      if (email === null || signal.aborted) return 1;
      const code = await io.prompt(
        "Current account authenticator code: ",
        signal,
      );
      if (code === null || signal.aborted) return 1;
      if (
        !(await ceremony.begin(
          normalizeAccountEmail(email)?.key ?? null,
          code,
          vault.open,
        )) ||
        signal.aborted
      )
        return 1;
      io.stdout(
        "This replaces the account password and revokes its Web sessions and OAuth grants. The confirmed authenticator and source permissions stay unchanged.\n",
      );
      const password = await io.prompt(
        "New account password (12–128 characters): ",
        signal,
      );
      if (password === null || signal.aborted || !isSupportedPassword(password))
        return 1;
      const repeat = await io.prompt(
        "Repeat the new account password: ",
        signal,
      );
      if (repeat !== password || signal.aborted) return 1;
      if (
        (await io.prompt("Type RESET to continue: ", signal)) !== "RESET" ||
        signal.aborted
      )
        return 1;
      committed = await ceremony.replace(password);
      if (!committed) return 1;
      io.stdout(
        "Password reset. Sessions and OAuth grants revoked. Use a fresh code on the next sign-in.\n",
      );
      return 0;
    } finally {
      signal.removeEventListener("abort", abort);
      await close();
    }
  } catch {
    io.stderr(
      committed
        ? "Password reset committed but terminal or maintenance cleanup failed. Verify the local state before restarting.\n"
        : "Unable to complete local password recovery. Verify private database and encryption key and stop the regular server.\n",
    );
    return 1;
  }
}
