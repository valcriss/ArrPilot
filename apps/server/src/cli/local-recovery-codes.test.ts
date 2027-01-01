import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateOfflineRecoveryCodes } from "@arrpilot/database";
import { runLocalRecoveryCodeGeneration } from "./local-recovery-codes.js";

vi.mock("@arrpilot/database", () => ({
  generateOfflineRecoveryCodes: vi.fn(),
}));

const answers = [
  "Fixture@Example.invalid",
  "fixture-password",
  "123456",
  "GENERATE",
];
const codes = Array.from({ length: 10 }, (_, i) => "fictional-code-" + i);
const ioFor = (values: (string | null)[] = answers) => {
  const queue = [...values];
  return {
    prompt: vi.fn<
      (label: string, signal: AbortSignal) => Promise<string | null>
    >(async () => queue.shift() ?? null),
    stdout: vi.fn<(message: string) => void>(),
    stderr: vi.fn<(message: string) => void>(),
  };
};

describe("private recovery code generation", () => {
  let directory: string;
  let env: Record<string, string>;
  beforeEach(async () => {
    vi.resetAllMocks();
    directory = await mkdtemp(
      join(tmpdir(), "recovery-code-terminal-fixture-"),
    );
    const path = join(directory, "fixture.key");
    await writeFile(path, "ab".repeat(32), { mode: 0o600 });
    env = { ARRPILOT_ENCRYPTION_KEY_FILE: path };
    vi.mocked(generateOfflineRecoveryCodes).mockResolvedValue(codes);
  });
  afterEach(async () => rm(directory, { recursive: true, force: true }));
  it("only outputs new backup codes after explicit confirmation", async () => {
    const io = ioFor();
    expect(await runLocalRecoveryCodeGeneration("fixture.db", env, io)).toBe(0);
    expect(generateOfflineRecoveryCodes).toHaveBeenCalledWith(
      "fixture.db",
      "fixture@example.invalid",
      answers[1],
      answers[2],
      expect.any(Function),
      expect.any(AbortSignal),
    );
    const output = io.stdout.mock.calls.flat().join("");
    expect(output).toContain(codes.join("\n"));
    for (const secret of answers.slice(0, 3))
      expect(output).not.toContain(secret);
    expect(io.stderr).not.toHaveBeenCalled();
  });
  it.each([
    [null],
    [answers[0]!, null],
    [...answers.slice(0, 2), null],
    [...answers.slice(0, 3), "CANCEL"],
  ])("does not commit incomplete prompts (%s)", async (...values) => {
    const io = ioFor(values);
    expect(await runLocalRecoveryCodeGeneration("fixture.db", env, io)).toBe(1);
    expect(generateOfflineRecoveryCodes).not.toHaveBeenCalled();
  });
  it("fails safely when key is unavailable or authentication is rejected", async () => {
    let io = ioFor();
    expect(await runLocalRecoveryCodeGeneration("fixture.db", {}, io)).toBe(1);
    expect(io.stderr).toHaveBeenCalledOnce();
    vi.mocked(generateOfflineRecoveryCodes).mockResolvedValue(null);
    io = ioFor(["invalid", ...answers.slice(1)]);
    expect(await runLocalRecoveryCodeGeneration("fixture.db", env, io)).toBe(1);
    expect(generateOfflineRecoveryCodes).toHaveBeenCalledWith(
      "fixture.db",
      null,
      answers[1],
      answers[2],
      expect.any(Function),
      expect.any(AbortSignal),
    );
    expect(io.stderr).not.toHaveBeenCalled();
  });
  it("honors cancellation before and during the ceremony", async () => {
    const abort = new AbortController();
    abort.abort();
    expect(
      await runLocalRecoveryCodeGeneration(
        "fixture.db",
        env,
        ioFor(),
        abort.signal,
      ),
    ).toBe(1);
    for (let i = 1; i <= 4; i++) {
      const c = new AbortController();
      const io = ioFor();
      let n = 0;
      io.prompt.mockImplementation(async () => {
        if (++n === i) c.abort();
        return answers[n - 1] ?? null;
      });
      expect(
        await runLocalRecoveryCodeGeneration("fixture.db", env, io, c.signal),
      ).toBe(1);
    }
    expect(generateOfflineRecoveryCodes).not.toHaveBeenCalled();
    const c = new AbortController();
    vi.mocked(generateOfflineRecoveryCodes).mockImplementationOnce(async () => {
      c.abort();
      return codes;
    });
    const io = ioFor();
    expect(
      await runLocalRecoveryCodeGeneration("fixture.db", env, io, c.signal),
    ).toBe(1);
    expect(io.stdout.mock.calls.flat().join("")).not.toContain(codes[0]);
  });
  it("reports failure without leaking keys or codes, including committed output failure", async () => {
    const io = ioFor();
    vi.mocked(generateOfflineRecoveryCodes).mockRejectedValueOnce(
      Error("private fixture secret"),
    );
    expect(await runLocalRecoveryCodeGeneration("fixture.db", env, io)).toBe(1);
    expect(io.stderr.mock.calls.flat().join("")).not.toContain(
      "private fixture secret",
    );
    const broken = ioFor();
    broken.stdout
      .mockImplementationOnce(() => undefined)
      .mockImplementationOnce(() => {
        throw Error("private fixture secret");
      });
    expect(
      await runLocalRecoveryCodeGeneration("fixture.db", env, broken),
    ).toBe(1);
    expect(broken.stderr.mock.calls.flat().join("")).toContain(
      "replaced but terminal output failed",
    );
  });
});
