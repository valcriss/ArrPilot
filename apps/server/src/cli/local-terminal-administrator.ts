import { acquireStartupDatabase } from "@arrpilot/database";
import { isSupportedPassword } from "@arrpilot/security";
import { createStartupAdministratorService } from "../application/initialize-administrator.js";
import { createLocalTotpEnrollment } from "../application/local-totp-enrollment.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import type { PrivatePrompt } from "./local-terminal-input.js";

type TerminalIo = Readonly<{
  prompt: PrivatePrompt;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;

async function bootstrap(lease: Lease, io: TerminalIo, signal: AbortSignal) {
  const expiry = await lease.readPendingBootstrapDeadline();
  if (expiry === null || expiry <= Date.now()) return false;
  const service = createStartupAdministratorService(
    lease.hasPendingBootstrapProof,
    lease.commitFirstAdministrator,
  );
  const stop = () => service.stop();
  signal.addEventListener("abort", stop, { once: true });
  try {
    const token = await io.prompt("First-run token: ", signal);
    if (token === null || signal.aborted) return false;
    const email = await io.prompt("Administrator email (hidden): ", signal);
    if (email === null || signal.aborted) return false;
    const password = await io.prompt(
      "New administrator password (12–128 characters): ",
      signal,
    );
    if (password === null || signal.aborted) return false;
    if (!isSupportedPassword(password)) {
      io.stderr("Password must contain 12–128 supported characters.\n");
      return false;
    }
    const confirmation = await io.prompt("Repeat the password: ", signal);
    if (confirmation === null || signal.aborted) return false;
    if (password !== confirmation) {
      io.stderr("Passwords do not match.\n");
      return false;
    }

    const result = await service.initialize({ token, email, password });
    return result.kind === "created";
  } finally {
    signal.removeEventListener("abort", stop);
    stop();
  }
}

async function enroll(
  lease: Lease,
  io: TerminalIo,
  vault: Awaited<ReturnType<typeof loadExternalSecretEnvelope>>,
  signal: AbortSignal,
) {
  const ceremony = createLocalTotpEnrollment(lease, vault);
  let closing: Promise<void> | undefined;
  const close = () => (closing ??= ceremony.close());
  signal.addEventListener("abort", close, { once: true });
  try {
    const email = await io.prompt("Administrator email (hidden): ", signal);
    if (email === null || signal.aborted) return false;
    const password = await io.prompt(
      "Current administrator password: ",
      signal,
    );
    if (password === null || signal.aborted) return false;
    const uri = await ceremony.begin(email, password);
    if (uri === null || signal.aborted) return false;
    // Private terminal only. Do not copy this URI into logs or online tools.
    io.stdout(
      "Enter this setup URI in your authenticator privately:\n" + uri + "\n",
    );
    const code = await io.prompt("Authenticator code: ", signal);
    if (code === null || signal.aborted) return false;
    return await ceremony.confirm(code);
  } finally {
    signal.removeEventListener("abort", close);
    await close();
  }
}

export async function runLocalTerminalAdministrator(
  command: "bootstrap-terminal" | "totp-terminal",
  databaseFile: string,
  env: Readonly<Record<string, string | undefined>>,
  io: TerminalIo,
  externalSignal?: AbortSignal,
): Promise<number> {
  const timeout = AbortSignal.timeout(5 * 60 * 1000);
  const signal = externalSignal
    ? AbortSignal.any([externalSignal, timeout])
    : timeout;
  try {
    if (!signal.aborted) {
      const vault =
        command === "totp-terminal"
          ? await loadExternalSecretEnvelope(env, "installation-v1", {
              privateFile: true,
            })
          : undefined;
      const lease = await acquireStartupDatabase(databaseFile);
      if (lease.status !== "verified") {
        io.stderr("Stop the regular server and verify the local database.\n");
        return 1;
      }
      try {
        if (!signal.aborted) {
          const complete = vault
            ? await enroll(lease, io, vault, signal)
            : await bootstrap(lease, io, signal);
          if (complete) {
            io.stdout(
              vault
                ? "Two-factor authentication confirmed.\n"
                : "First administrator created. Enroll two-factor authentication next.\n",
            );
            return 0;
          }
        }
      } finally {
        await lease.release();
      }
    }
    io.stderr(
      "Setup was cancelled or not accepted. Verify the current setup state before retrying.\n",
    );
    return 1;
  } catch {
    io.stderr(
      "Unable to complete setup. Verify the local database and the private encryption key file.\n",
    );
    return 1;
  }
}
