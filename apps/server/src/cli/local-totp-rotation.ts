import { openOfflineAdminTotpRotation } from "@arrpilot/database";
import { normalizeAccountEmail } from "../application/account-email.js";
import { prepareTotpEnrollmentMaterial } from "../application/totp-enrollment-material.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import type { PrivatePrompt } from "./local-terminal-input.js";

type TerminalIo = Readonly<{
  prompt: PrivatePrompt;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

/** Offline operator only. A successful replacement requires host access,
 * the current administrator password and a valid new authenticator code.
 * The former factor remains confirmed until the single atomic commit. */
export async function runLocalTotpRotation(
  databaseFile: string,
  env: Readonly<Record<string, string | undefined>>,
  io: TerminalIo,
  externalSignal?: AbortSignal,
): Promise<number> {
  const timeout = AbortSignal.timeout(5 * 60 * 1000);
  const signal = externalSignal
    ? AbortSignal.any([externalSignal, timeout])
    : timeout;
  let committed = false;
  try {
    if (signal.aborted) return 1;
    const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
      privateFile: true,
    });
    const ceremony = await openOfflineAdminTotpRotation(databaseFile, signal);
    let closing: Promise<void> | undefined;
    const close = () => (closing ??= ceremony.close());
    const abort = () => {
      void close().catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      if (signal.aborted) return 1;
      const email = await io.prompt("Administrator email (hidden): ", signal);
      if (email === null || signal.aborted) return 1;
      const password = await io.prompt(
        "Current administrator password: ",
        signal,
      );
      if (password === null || signal.aborted) return 1;
      io.stdout(
        "This offline operation replaces the confirmed authenticator only after a valid new code. It revokes this account's Web sessions and OAuth grants.\n",
      );
      const approval = await io.prompt("Type ROTATE to continue: ", signal);
      if (approval !== "ROTATE" || signal.aborted) return 1;
      const normalized = normalizeAccountEmail(email)?.key ?? null;
      const owner = await ceremony.begin(normalized, password, vault.open);
      if (!owner || !normalized || signal.aborted) return 1;
      const material = prepareTotpEnrollmentMaterial(
        owner.userId,
        normalized,
        vault.seal,
      );
      if (!material) return 1;
      try {
        const staged = await ceremony.stage(
          {
            ownerId: owner.userId,
            factorId: material.factorId,
            secretEnvelope: material.secretEnvelope,
          },
          vault.open,
        );
        if (!staged || signal.aborted) return 1;
        const uri = material.takeSetupUri();
        if (!uri || signal.aborted) return 1;
        io.stdout(
          "Enter this new setup URI in your authenticator privately:\n" +
            uri +
            "\n",
        );
        const code = await io.prompt("New authenticator code: ", signal);
        if (code === null || signal.aborted) return 1;
        committed = await ceremony.confirm(code, vault.open);
        if (!committed) return 1;
        io.stdout(
          "New authenticator confirmed. Previous Web sessions and OAuth grants revoked.\n",
        );
        return 0;
      } finally {
        material.discard();
      }
    } finally {
      signal.removeEventListener("abort", abort);
      await close();
    }
  } catch {
    // No password, envelope, URI, account or local path in failure output.
    io.stderr(
      committed
        ? "New authenticator committed but terminal or maintenance cleanup failed. Verify local state before restarting.\n"
        : "Unable to complete offline authenticator rotation. Stop the regular server and verify the private database and encryption key.\n",
    );
    return 1;
  }
}
