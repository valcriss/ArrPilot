import { startLocalBootstrapSession } from "../infrastructure/local-bootstrap-session.js";

type Output = Readonly<{
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}>;

export async function runLocalBootstrapServe(
  databaseFile: string,
  io: Output,
  signal?: AbortSignal,
): Promise<number> {
  if (signal?.aborted) return 0;

  const host = "127.0.0.1";
  try {
    const session = await startLocalBootstrapSession(databaseFile, {
      host,
      port: 0,
    });
    if (session.kind !== "listening") {
      io.stderr(
        session.kind === "not_pending"
          ? "No active first-run token for this installation.\n"
          : "Unable to start local setup. Verify the database and stop the regular server.\n",
      );
      return 1;
    }

    const stop = () => {
      // The awaited done/close promises below report a shutdown error.
      void session.close().catch(() => {});
    };
    signal?.addEventListener("abort", stop, { once: true });
    try {
      if (signal?.aborted) return 0;
      // Do not include proof, credentials, or the database path in this URL.
      io.stdout(`http://${host}:${session.port}\n`);
      await session.done;
      return 0;
    } finally {
      signal?.removeEventListener("abort", stop);
      await session.close();
    }
  } catch {
    io.stderr("The local setup session could not be completed.\n");
    return 1;
  }
}
