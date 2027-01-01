import { issueOfflineBootstrapToken } from "@arrpilot/database";
import { productionInstallationPreflight } from "./production-installation-preflight.js";
import { reviewDeploymentConfiguration } from "../application/deployment-configuration-review.js";
import { readDatabaseFile } from "../config.js";
import { runLocalTotpServe } from "./local-totp-serve.js";
import { runLocalPreviewServe } from "./local-preview-serve.js";
import { readPrivateWebServiceConfig } from "./private-web-service-config.js";
import {
  installationDoctor,
  localServerVersion,
} from "./local-installation-doctor.js";
import { runLocalBootstrapServe } from "./local-bootstrap-serve.js";

import { runLocalTerminalAdministrator } from "./local-terminal-administrator.js";
import { runLocalTotpRotation } from "./local-totp-rotation.js";
import { runLocalAccountAdministration } from "./local-account-admin.js";
import { runLocalRecoveryCodeGeneration } from "./local-recovery-codes.js";
import { runLocalInvitationRedemption } from "./local-invitation-redemption.js";
import { runLocalPasswordRecovery } from "./local-password-recovery.js";
import { sealLocalNotificationCredential } from "./local-notification-envelope.js";
import type { PrivatePrompt } from "./local-terminal-input.js";

type Console = Readonly<{
  isTerminal: boolean;
  isInputTerminal?: boolean;
  prompt?: PrivatePrompt;
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

const usage =
  "Usage: node apps/server/dist/local-admin.js <version|doctor|review-deployment|preflight-production|bootstrap-token|bootstrap-terminal|totp-terminal|totp-rotate-terminal|account-create-terminal|account-disable-terminal|password-reset-terminal|invitation-issue-terminal|invitation-cancel-terminal|invitation-accept-terminal|password-reset-issue-terminal|password-reset-cancel-terminal|recovery-codes-terminal|bootstrap-serve|totp-serve|preview-serve|source-setup-serve|private-service-serve|mcp-trial-serve|notification-seal>\n";

export async function runLocalAdmin(
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  io: Console,
  signal?: AbortSignal,
): Promise<number> {
  if (argv.length === 1 && argv[0] === "--help") {
    io.stdout(usage);
    return 0;
  }
  const command = argv[0];
  if (argv.length === 1 && command === "private-service-serve") {
    const config = readPrivateWebServiceConfig(env);
    if (!config) {
      io.stderr(
        "Invalid private candidate service configuration. Specify a fixed loopback port, private key file, database and explicit setup or active mode.\n",
      );
      return 2;
    }
    return runLocalPreviewServe(
      config.databaseFile,
      config.previewEnv,
      io,
      signal,
      "source-setup",
      undefined,
      undefined,
      config.port,
    );
  }
  if (argv.length === 1 && command === "preflight-production") {
    const result = await productionInstallationPreflight(env);
    io.stdout(JSON.stringify(result) + "\n");
    return result.status === "blocked" ? 3 : 0;
  }
  if (argv.length === 1 && command === "review-deployment") {
    const result = reviewDeploymentConfiguration(env);
    io.stdout(JSON.stringify(result) + "\n");
    return result.status === "needs-review" ? 3 : 0;
  }
  if (argv.length === 1 && (command === "doctor" || command === "version")) {
    const result =
      command === "doctor"
        ? await installationDoctor(env)
        : await localServerVersion();
    io.stdout(JSON.stringify(result) + "\n");
    return 0;
  }

  if (
    argv.length !== 1 ||
    (command !== "bootstrap-token" &&
      command !== "bootstrap-serve" &&
      command !== "bootstrap-terminal" &&
      command !== "totp-terminal" &&
      command !== "totp-rotate-terminal" &&
      command !== "account-create-terminal" &&
      command !== "account-disable-terminal" &&
      command !== "password-reset-terminal" &&
      command !== "invitation-issue-terminal" &&
      command !== "invitation-cancel-terminal" &&
      command !== "password-reset-issue-terminal" &&
      command !== "password-reset-cancel-terminal" &&
      command !== "recovery-codes-terminal" &&
      command !== "invitation-accept-terminal" &&
      command !== "totp-serve" &&
      command !== "preview-serve" &&
      command !== "source-setup-serve" &&
      command !== "mcp-trial-serve" &&
      command !== "notification-seal")
  ) {
    // Don't echo arguments: someone may have accidentally pasted a credential.
    io.stderr(usage);
    return 2;
  }
  if (
    !io.isTerminal ||
    (command !== "bootstrap-token" && !io.isInputTerminal)
  ) {
    io.stderr("This command requires an interactive terminal.\n");
    return 2;
  }

  if (command === "notification-seal") {
    if (!io.prompt) {
      io.stderr("Private terminal input is unavailable.\n");
      return 2;
    }
    return sealLocalNotificationCredential(
      env,
      { ...io, prompt: io.prompt },
      signal ?? new AbortController().signal,
    );
  }

  let databaseFile: string | undefined;
  try {
    databaseFile = readDatabaseFile(env);
  } catch {
    // Reuse the server's validation, without disclosing paths or values.
  }
  if (databaseFile === undefined) {
    io.stderr("Set ARRPILOT_DATABASE_FILE to an absolute local path.\n");
    return 2;
  }

  if (command === "password-reset-terminal") {
    if (!io.prompt) {
      io.stderr("Private terminal input is unavailable.\n");
      return 2;
    }
    const result = await runLocalPasswordRecovery(
      databaseFile,
      env,
      { ...io, prompt: io.prompt },
      signal,
    );
    if (result !== 0)
      io.stderr(
        "Verify the current account state before retrying an interrupted operation.\n",
      );
    return result;
  }

  if (command === "recovery-codes-terminal") {
    if (!io.prompt) {
      io.stderr("Private terminal input is unavailable.\n");
      return 2;
    }
    const result = await runLocalRecoveryCodeGeneration(
      databaseFile,
      env,
      { ...io, prompt: io.prompt },
      signal,
    );
    if (result !== 0)
      io.stderr(
        "Verify the current account state before retrying an interrupted operation.\n",
      );
    return result;
  }

  if (command === "invitation-accept-terminal") {
    if (!io.prompt) {
      io.stderr("Private terminal input is unavailable.\n");
      return 2;
    }
    const result = await runLocalInvitationRedemption(
      databaseFile,
      env,
      { ...io, prompt: io.prompt },
      signal,
    );
    if (result !== 0)
      io.stderr(
        "Verify the current invitation or account state before retrying an interrupted operation.\n",
      );
    return result;
  }
  if (
    command === "account-create-terminal" ||
    command === "account-disable-terminal" ||
    command === "invitation-issue-terminal" ||
    command === "invitation-cancel-terminal" ||
    command === "password-reset-issue-terminal" ||
    command === "password-reset-cancel-terminal"
  ) {
    if (!io.prompt) {
      io.stderr("Private terminal input is unavailable.\n");
      return 2;
    }
    const result = await runLocalAccountAdministration(
      command,
      databaseFile,
      env,
      { ...io, prompt: io.prompt },
      signal,
    );
    if (result !== 0)
      io.stderr(
        "Verify the current account state before retrying an interrupted operation.\n",
      );
    return result;
  }

  if (command === "totp-rotate-terminal") {
    if (!io.prompt) {
      io.stderr("Private terminal input is unavailable.\n");
      return 2;
    }
    const result = await runLocalTotpRotation(
      databaseFile,
      env,
      { ...io, prompt: io.prompt },
      signal,
    );
    if (result !== 0)
      io.stderr(
        "Verify the current authenticator before retrying an interrupted rotation.\n",
      );
    return result;
  }

  if (command === "bootstrap-terminal" || command === "totp-terminal") {
    if (!io.prompt) {
      io.stderr("Private terminal input is unavailable.\n");
      return 2;
    }
    return runLocalTerminalAdministrator(
      command,
      databaseFile,
      env,
      { ...io, prompt: io.prompt },
      signal,
    );
  }

  if (command === "bootstrap-serve") {
    return runLocalBootstrapServe(databaseFile, io, signal);
  }

  if (command === "totp-serve")
    return runLocalTotpServe(databaseFile, env, io, signal);

  if (
    command === "preview-serve" ||
    command === "source-setup-serve" ||
    command === "mcp-trial-serve"
  )
    return runLocalPreviewServe(
      databaseFile,
      env,
      io,
      signal,
      command === "mcp-trial-serve"
        ? "mcp-trial"
        : command === "source-setup-serve"
          ? "source-setup"
          : "preview",
    );

  let result: Awaited<ReturnType<typeof issueOfflineBootstrapToken>>;
  try {
    result = await issueOfflineBootstrapToken(databaseFile);
  } catch (error) {
    io.stderr(
      error instanceof Error &&
        "code" in error &&
        error.code === "DATABASE_MAINTENANCE_LOCKED"
        ? "Stop the server and finish other database operations first.\n"
        : "Unable to issue a bootstrap token. Verify the local database.\n",
    );
    return 1;
  }
  if (result === null) {
    io.stderr("Bootstrap is not available for this installation.\n");
    return 1;
  }

  try {
    io.stdout(result.token + "\n");
  } catch {
    io.stderr(
      "Token output failed. Run the command again in a private terminal.\n",
    );
    return 1;
  }
  return 0;
}
