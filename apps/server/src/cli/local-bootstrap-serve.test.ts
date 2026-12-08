import { beforeEach, describe, expect, it, vi } from "vitest";
import { startLocalBootstrapSession } from "../infrastructure/local-bootstrap-session.js";
import { runLocalBootstrapServe } from "./local-bootstrap-serve.js";

vi.mock("../infrastructure/local-bootstrap-session.js", () => ({
  startLocalBootstrapSession: vi.fn(),
}));

const start = vi.mocked(startLocalBootstrapSession);
const file = "/fixtures/db.sqlite";

function output() {
  return { stdout: vi.fn(), stderr: vi.fn() };
}

function fixtureSession() {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const close = vi.fn(async () => finish());
  return { kind: "listening" as const, port: 43210, done, close, finish };
}

describe("the development setup command", () => {
  beforeEach(() => {
    start.mockReset();
  });

  it.each(["not_pending", "unavailable"] as const)(
    "reports %s without printing an address or database path",
    async (kind) => {
      start.mockResolvedValue({ kind });
      const io = output();
      expect(await runLocalBootstrapServe(file, io)).toBe(1);
      expect(io.stdout).not.toHaveBeenCalled();
      expect(io.stderr.mock.calls.flat().join("")).not.toContain(file);
    },
  );

  it("does not start a session if interruption is already pending", async () => {
    expect(
      await runLocalBootstrapServe(file, output(), AbortSignal.abort()),
    ).toBe(0);
    expect(start).not.toHaveBeenCalled();
  });

  it("closes without printing if interrupted during startup", async () => {
    const controller = new AbortController();
    const session = fixtureSession();
    start.mockImplementation(async () => {
      controller.abort();
      return session;
    });
    const io = output();
    expect(await runLocalBootstrapServe(file, io, controller.signal)).toBe(0);
    expect(io.stdout).not.toHaveBeenCalled();
    expect(session.close).toHaveBeenCalledOnce();
  });

  it("prints only the loopback origin and stops on interruption", async () => {
    const controller = new AbortController();
    const session = fixtureSession();
    start.mockResolvedValue(session);
    const io = output();
    io.stdout.mockImplementation(() => controller.abort());
    expect(await runLocalBootstrapServe(file, io, controller.signal)).toBe(0);
    expect(start).toHaveBeenCalledWith(file, { host: "127.0.0.1", port: 0 });
    expect(io.stdout).toHaveBeenCalledExactlyOnceWith(
      "http://127.0.0.1:43210\n",
    );
    expect(io.stderr).not.toHaveBeenCalled();
    expect(session.close).toHaveBeenCalled();
  });

  it("waits for normal session completion and reports cleanup errors without details", async () => {
    const session = fixtureSession();
    session.close.mockRejectedValue(new Error("a private fixture detail"));
    start.mockResolvedValue(session);
    const io = output();
    const pending = runLocalBootstrapServe(file, io);
    await Promise.resolve();
    expect(io.stdout).toHaveBeenCalledOnce();
    expect(io.stderr).not.toHaveBeenCalled();
    session.finish();
    expect(await pending).toBe(1);
    expect(io.stderr).toHaveBeenCalledExactlyOnceWith(
      "The local setup session could not be completed.\n",
    );
  });
});
