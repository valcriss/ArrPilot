import { generateOfflineRecoveryCodes } from "@arrpilot/database";
import { normalizeAccountEmail } from "../application/account-email.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import type { PrivatePrompt } from "./local-terminal-input.js";

type TerminalIo = Readonly<{
  prompt: PrivatePrompt;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

/** Regenerates only the authenticated account's own backup codes, under a
 * private host terminal. Never write reusable material to stderr or files. */
export async function runLocalRecoveryCodeGeneration(
  file: string,
  env: Readonly<Record<string, string | undefined>>,
  io: TerminalIo,
  externalSignal?: AbortSignal,
): Promise<number> {
  const timeout = AbortSignal.timeout(5 * 60 * 1000),
    signal = externalSignal
      ? AbortSignal.any([externalSignal, timeout])
      : timeout;
  let committed = false;
  try {
    if (signal.aborted) return 1;
    const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
      privateFile: true,
    });
    const email = await io.prompt("Your account email (hidden): ", signal);
    if (email === null || signal.aborted) return 1;
    const normalized = normalizeAccountEmail(email)?.key ?? null;
    const password = await io.prompt("Current account password: ", signal);
    if (password === null || signal.aborted) return 1;
    const code = await io.prompt("Current authenticator code: ", signal);
    if (code === null || signal.aborted) return 1;
    io.stdout(
      "Generate ten new single-use recovery codes for your own account. All previous codes become invalid. Your password, MFA, sessions and grants are unchanged.\n",
    );
    if (
      (await io.prompt("Type GENERATE to continue: ", signal)) !== "GENERATE" ||
      signal.aborted
    )
      return 1;
    const codes = await generateOfflineRecoveryCodes(
      file,
      normalized,
      password,
      code,
      vault.open,
      signal,
    );
    if (!codes) return 1;
    committed = true;
    if (signal.aborted) return 1;
    io.stdout(
      "Recovery codes (private, shown once; store securely):\n" +
        codes.join("\n") +
        "\n",
    );
    return 0;
  } catch {
    io.stderr(
      committed
        ? "Recovery codes were replaced but terminal output failed. Verify the current account state before regenerating.\n"
        : "Unable to generate recovery codes. Verify the private database and encryption key and stop the regular server.\n",
    );
    return 1;
  }
}
