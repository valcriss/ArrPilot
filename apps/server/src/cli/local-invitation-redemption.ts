import { openOfflineInvitationRedemption } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { prepareTotpEnrollmentMaterial } from "../application/totp-enrollment-material.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import type { PrivatePrompt } from "./local-terminal-input.js";
type TerminalIo = Readonly<{
  prompt: PrivatePrompt;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;
/** Recipient chooses a password and enrolls a confirmed authenticator in a
 * private host terminal. The token grants exactly its fixed identity and role. */
export async function runLocalInvitationRedemption(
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
    const ceremony = await openOfflineInvitationRedemption(file, signal);
    let closing: Promise<void> | undefined;
    const close = () => (closing ??= ceremony.close());
    const abort = () => {
      void close().catch(() => undefined);
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      if (signal.aborted) return 1;
      const token = await io.prompt("Invitation token (hidden): ", signal);
      if (token === null || signal.aborted) return 1;
      const recipient = await ceremony.begin(token, vault.open);
      if (!recipient || signal.aborted) return 1;
      io.stdout(
        "Invitation accepted for this fixed identity and role: " +
          recipient.email +
          " (" +
          recipient.role +
          "). No source grants are assigned.\n",
      );
      const newPassword = await io.prompt(
        "New account password (12–128 characters): ",
        signal,
      );
      if (
        newPassword === null ||
        signal.aborted ||
        !isSupportedPassword(newPassword)
      )
        return 1;
      const repeat = await io.prompt(
        "Repeat the new account password: ",
        signal,
      );
      if (repeat !== newPassword || signal.aborted) return 1;
      if (
        (await io.prompt("Type ACCEPT to continue: ", signal)) !== "ACCEPT" ||
        signal.aborted
      )
        return 1;
      if (!(await ceremony.preparePassword(newPassword)) || signal.aborted)
        return 1;
      const material = prepareTotpEnrollmentMaterial(
        recipient.userId,
        recipient.email,
        vault.seal,
      );
      if (!material) return 1;
      try {
        if (
          !(await ceremony.stageAccount(
            {
              ownerId: recipient.userId,
              factorId: material.factorId,
              secretEnvelope: material.secretEnvelope,
            },
            vault.open,
          )) ||
          signal.aborted
        )
          return 1;
        const uri = material.takeSetupUri();
        if (!uri || signal.aborted) return 1;
        io.stdout(
          "Enter this setup URI in the recipient's authenticator privately:\n" +
            uri +
            "\n",
        );
        const code = await io.prompt(
          "New account authenticator code: ",
          signal,
        );
        if (code === null || signal.aborted) return 1;
        committed = await ceremony.confirmAccount(code, vault.open);
        if (!committed) return 1;
        io.stdout(
          "Account created with confirmed two-factor authentication. Invitation consumed. No source grants assigned.\n",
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
    io.stderr(
      committed
        ? "Account created but terminal or maintenance cleanup failed. Verify the local state before restarting.\n"
        : "Unable to complete local invitation enrollment. Verify private database and encryption key and stop the regular server.\n",
    );
    return 1;
  }
}
