import { openOfflineAccountAdministration } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { normalizeAccountEmail } from "../application/account-email.js";
import { prepareTotpEnrollmentMaterial } from "../application/totp-enrollment-material.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import type { PrivatePrompt } from "./local-terminal-input.js";
type TerminalIo = Readonly<{
  prompt: PrivatePrompt;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

/** Offline operator only. An existing administrator proves both factors,
 * and a new user enrolls a confirmed authenticator before account creation.
 * No default source grants or public registration are provided. */
export async function runLocalAccountAdministration(
  command:
    | "account-create-terminal"
    | "account-disable-terminal"
    | "invitation-issue-terminal"
    | "invitation-cancel-terminal"
    | "password-reset-issue-terminal"
    | "password-reset-cancel-terminal",
  file: string,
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
    const ceremony = await openOfflineAccountAdministration(file, signal);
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
      const code = await io.prompt(
        "Current administrator authenticator code: ",
        signal,
      );
      if (code === null || signal.aborted) return 1;
      if (
        !(await ceremony.begin(
          normalizeAccountEmail(email)?.key ?? null,
          password,
          code,
          vault.open,
        )) ||
        signal.aborted
      )
        return 1;
      const target = await io.prompt("Target account email (hidden): ", signal);
      if (target === null || signal.aborted) return 1;
      const normalized = normalizeAccountEmail(target)?.key ?? null;
      if (!normalized) return 1;
      if (command === "account-disable-terminal") {
        io.stdout(
          "This disables another account and revokes its Web sessions and OAuth grants. The active administrator performing the operation cannot disable itself.\n",
        );
        if (
          (await io.prompt("Type DISABLE to continue: ", signal)) !==
            "DISABLE" ||
          signal.aborted
        )
          return 1;
        committed = await ceremony.disableAccount(normalized);
        if (!committed) return 1;
        io.stdout(
          "Account disabled. Its sessions and OAuth grants are revoked.\n",
        );
        return 0;
      }
      if (command === "invitation-cancel-terminal") {
        io.stdout(
          "This invalidates the pending invitation for the selected identity without changing any account.\n",
        );
        if (
          (await io.prompt("Type CANCEL to continue: ", signal)) !== "CANCEL" ||
          signal.aborted
        )
          return 1;
        committed = await ceremony.cancelInvitation(normalized);
        if (!committed) return 1;
        io.stdout("Pending invitation cancelled.\n");
        return 0;
      }
      if (command === "password-reset-issue-terminal") {
        io.stdout(
          "Issue a single-use 30-minute password reset for this existing account. The recipient must prove their own confirmed authenticator. No password, MFA, session or grant changes now.\n",
        );
        if (
          (await io.prompt("Type ISSUE to continue: ", signal)) !== "ISSUE" ||
          signal.aborted
        )
          return 1;
        const result = await ceremony.issuePasswordReset(normalized);
        if (!result) return 1;
        committed = true;
        if (signal.aborted) return 1;
        io.stdout(
          "Password reset token (private, shown once; deliver securely):\n" +
            result.token +
            "\nExpires: " +
            new Date(result.expiresAtMs).toISOString() +
            "\n",
        );
        return 0;
      }
      if (command === "password-reset-cancel-terminal") {
        io.stdout(
          "This invalidates the pending password reset without changing credentials or sessions.\n",
        );
        if (
          (await io.prompt("Type CANCEL to continue: ", signal)) !== "CANCEL" ||
          signal.aborted
        )
          return 1;
        committed = await ceremony.cancelPasswordReset(normalized);
        if (!committed) return 1;
        io.stdout("Pending password reset cancelled.\n");
        return 0;
      }
      const role = await io.prompt(
        "New account role (administrator, user, observer): ",
        signal,
      );
      if (role !== "administrator" && role !== "user" && role !== "observer")
        return 1;
      if (command === "invitation-issue-terminal") {
        io.stdout(
          "Issue a single-use invitation bound to this identity and role, replacing any previous invitation. No account or source grant is created.\n",
        );
        if (
          (await io.prompt("Type ISSUE to continue: ", signal)) !== "ISSUE" ||
          signal.aborted
        )
          return 1;
        const invitation = await ceremony.issueInvitation(normalized, role);
        if (!invitation) return 1;
        committed = true;
        if (signal.aborted) return 1;
        io.stdout(
          "Invitation token (private, shown once; deliver securely):\n" +
            invitation.token +
            "\nExpires: " +
            new Date(invitation.expiresAtMs).toISOString() +
            "\n",
        );
        return 0;
      }
      io.stdout(
        "The recipient should enter their own private password and enroll their own authenticator. No source grants are assigned.\n",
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
        (await io.prompt("Type CREATE to continue: ", signal)) !== "CREATE" ||
        signal.aborted
      )
        return 1;
      const account = await ceremony.prepareAccount(
        normalized,
        role,
        newPassword,
      );
      if (!account || signal.aborted) return 1;
      const material = prepareTotpEnrollmentMaterial(
        account.userId,
        normalized,
        vault.seal,
      );
      if (!material) return 1;
      try {
        if (
          !(await ceremony.stageAccount(
            {
              ownerId: account.userId,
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
        const newCode = await io.prompt(
          "New account authenticator code: ",
          signal,
        );
        if (newCode === null || signal.aborted) return 1;
        committed = await ceremony.confirmAccount(newCode, vault.open);
        if (!committed) return 1;
        io.stdout(
          "Account created with confirmed two-factor authentication. No source grants assigned.\n",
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
        ? "Account transition committed but terminal or maintenance cleanup failed. Verify the local state before restarting.\n"
        : "Unable to complete offline account administration. Verify the private database and encryption key and stop the regular server.\n",
    );
    return 1;
  }
}
