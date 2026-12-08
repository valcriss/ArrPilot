import { acquireStartupDatabase } from "@arrpilot/database";
import { createLocalTotpEnrollment } from "../application/local-totp-enrollment.js";
import { startLocalEnrollmentAdmissionTransport } from "../http/local-enrollment-admission-transport.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";

type Output = Readonly<{
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

export async function runLocalTotpServe(
  databaseFile: string,
  env: Readonly<Record<string, string | undefined>>,
  io: Output,
  signal?: AbortSignal,
): Promise<number> {
  if (signal?.aborted) return 0;
  try {
    const vault = await loadExternalSecretEnvelope(env, "installation-v1");
    if (signal?.aborted) return 0;
    const lease = await acquireStartupDatabase(databaseFile);
    if (lease.status !== "verified") {
      io.stderr("Stop the regular server and verify the local database.\n");
      return 1;
    }
    try {
      if (signal?.aborted) return 0;
      const ceremony = createLocalTotpEnrollment(lease, vault);
      const listener = await startLocalEnrollmentAdmissionTransport(
        () => undefined,
        undefined,
        undefined,
        ceremony,
      );
      const stop = () => {
        void listener.close().catch(() => undefined);
      };
      signal?.addEventListener("abort", stop, { once: true });
      try {
        if (signal?.aborted) return 0;
        const code = listener.takeTerminalCode();
        if (code === null) return 1;
        // These are separate lines. The terminal code is never part of a URL.
        io.stdout(`http://127.0.0.1:${listener.port}\n`);
        io.stdout(`Local enrollment code: ${code}\n`);
        await listener.done;
        return 0;
      } finally {
        signal?.removeEventListener("abort", stop);
        await listener.close();
      }
    } finally {
      await lease.release();
    }
  } catch {
    // The configuration or console exception may expose paths or values.
    io.stderr(
      "Unable to run local enrollment. Verify the encryption key and local database.\n",
    );
    return 1;
  }
}
