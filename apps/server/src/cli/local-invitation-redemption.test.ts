import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openOfflineInvitationRedemption } from "@arrpilot/database";
import { prepareTotpEnrollmentMaterial } from "../application/totp-enrollment-material.js";
import { runLocalInvitationRedemption } from "./local-invitation-redemption.js";

vi.mock("@arrpilot/database", () => ({
  openOfflineInvitationRedemption: vi.fn(),
}));
vi.mock("../application/totp-enrollment-material.js", () => ({
  prepareTotpEnrollmentMaterial: vi.fn(),
}));

const token = "fixture-invitation-token",
  password = "fixture-long-password",
  code = "123456",
  recipient = {
    userId: "fixture-recipient",
    email: "fixture@example.test",
    role: "observer" as const,
  },
  factorId = "fixture-factor",
  secretEnvelope = "fixture-encrypted-envelope",
  uri = "otpauth://totp/fixture-only";

const successfulAnswers = [token, password, password, "ACCEPT", code];

describe("local invitation redemption ceremony", () => {
  let directory: string;
  let env: Record<string, string>;
  const makeCeremony = () => ({
    begin: vi.fn(async () => recipient),
    preparePassword: vi.fn(async () => true),
    stageAccount: vi.fn(async () => true),
    confirmAccount: vi.fn(async () => true),
    close: vi.fn(async () => undefined),
  });
  const makeMaterial = () => ({
    factorId,
    secretEnvelope,
    takeSetupUri: vi.fn((): string | null => uri),
    discard: vi.fn(),
  });
  let ceremony: ReturnType<typeof makeCeremony>;
  let material: ReturnType<typeof makeMaterial>;
  const makeIo = (answers: (string | null)[] = successfulAnswers) => {
    const queue = [...answers];
    return {
      prompt: vi.fn<
        (label: string, signal: AbortSignal) => Promise<string | null>
      >(async () => (queue.length ? queue.shift()! : null)),
      stdout: vi.fn<(message: string) => void>(),
      stderr: vi.fn<(message: string) => void>(),
    };
  };

  beforeEach(async () => {
    vi.resetAllMocks();
    directory = await mkdtemp(join(tmpdir(), "invitation-terminal-fixture-"));
    const path = join(directory, "fixture.key");
    await writeFile(path, "ab".repeat(32), { mode: 0o600 });
    env = { ARRPILOT_ENCRYPTION_KEY_FILE: path };
    ceremony = makeCeremony();
    material = makeMaterial();
    vi.mocked(openOfflineInvitationRedemption).mockResolvedValue(ceremony);
    vi.mocked(prepareTotpEnrollmentMaterial).mockReturnValue(material);
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("binds the recipient and material, commits only after confirmation and closes once", async () => {
    const io = makeIo();
    expect(await runLocalInvitationRedemption("fixture.db", env, io)).toBe(0);
    expect(openOfflineInvitationRedemption).toHaveBeenCalledWith(
      "fixture.db",
      expect.any(AbortSignal),
    );
    expect(ceremony.begin).toHaveBeenCalledWith(token, expect.any(Function));
    expect(ceremony.preparePassword).toHaveBeenCalledWith(password);
    expect(prepareTotpEnrollmentMaterial).toHaveBeenCalledWith(
      recipient.userId,
      recipient.email,
      expect.any(Function),
    );
    expect(ceremony.stageAccount).toHaveBeenCalledWith(
      { ownerId: recipient.userId, factorId, secretEnvelope },
      expect.any(Function),
    );
    expect(ceremony.confirmAccount).toHaveBeenCalledWith(
      code,
      expect.any(Function),
    );
    expect(ceremony.stageAccount.mock.invocationCallOrder[0]).toBeLessThan(
      material.takeSetupUri.mock.invocationCallOrder[0]!,
    );
    expect(material.takeSetupUri.mock.invocationCallOrder[0]).toBeLessThan(
      ceremony.confirmAccount.mock.invocationCallOrder[0]!,
    );
    const output = io.stdout.mock.calls.flat().join("");
    expect(output).toContain(recipient.email);
    expect(output).toContain(uri);
    expect(output).toContain("Invitation consumed");
    for (const secret of [token, password, code, secretEnvelope])
      expect(output).not.toContain(secret);
    expect(io.stderr).not.toHaveBeenCalled();
    expect(material.discard).toHaveBeenCalledOnce();
    expect(ceremony.close).toHaveBeenCalledOnce();
  });

  it.each([
    [null],
    [token, null],
    [token, "short"],
    [token, password, "different"],
    [token, password, password, "CANCEL"],
  ])(
    "closes without staging or confirming when input is rejected (%s)",
    async (...answers) => {
      const io = makeIo(answers);
      expect(await runLocalInvitationRedemption("fixture.db", env, io)).toBe(1);
      expect(ceremony.stageAccount).not.toHaveBeenCalled();
      expect(ceremony.confirmAccount).not.toHaveBeenCalled();
      expect(ceremony.close).toHaveBeenCalledOnce();
      expect(io.stderr).not.toHaveBeenCalled();
    },
  );

  it("rejects an invalid or expired token before asking for a password", async () => {
    vi.mocked(openOfflineInvitationRedemption).mockResolvedValue({
      ...ceremony,
      begin: vi.fn(async () => null),
    });
    const io = makeIo();
    expect(await runLocalInvitationRedemption("fixture.db", env, io)).toBe(1);
    expect(io.prompt).toHaveBeenCalledOnce();
    expect(io.stdout).not.toHaveBeenCalled();
    expect(ceremony.close).toHaveBeenCalledOnce();
  });

  it("does not generate material when password preparation fails", async () => {
    ceremony.preparePassword.mockResolvedValue(false);
    expect(
      await runLocalInvitationRedemption("fixture.db", env, makeIo()),
    ).toBe(1);
    expect(prepareTotpEnrollmentMaterial).not.toHaveBeenCalled();
    expect(ceremony.close).toHaveBeenCalledOnce();
  });

  it("closes on unavailable enrollment material", async () => {
    vi.mocked(prepareTotpEnrollmentMaterial).mockReturnValue(null);
    expect(
      await runLocalInvitationRedemption("fixture.db", env, makeIo()),
    ).toBe(1);
    expect(ceremony.stageAccount).not.toHaveBeenCalled();
    expect(ceremony.close).toHaveBeenCalledOnce();
  });

  it.each(["stage", "uri", "cancel", "code"])(
    "discards staged material and never reports success after %s failure",
    async (failure) => {
      if (failure === "stage") ceremony.stageAccount.mockResolvedValue(false);
      if (failure === "uri") material.takeSetupUri.mockReturnValue(null);
      if (failure === "code") ceremony.confirmAccount.mockResolvedValue(false);
      const io = makeIo(
        failure === "cancel"
          ? [...successfulAnswers.slice(0, 4), null]
          : successfulAnswers,
      );
      expect(await runLocalInvitationRedemption("fixture.db", env, io)).toBe(1);
      expect(io.stdout.mock.calls.flat().join("")).not.toContain(
        "Invitation consumed",
      );
      if (failure === "stage")
        expect(material.takeSetupUri).not.toHaveBeenCalled();
      if (failure !== "code")
        expect(ceremony.confirmAccount).not.toHaveBeenCalled();
      expect(material.discard).toHaveBeenCalledOnce();
      expect(ceremony.close).toHaveBeenCalledOnce();
    },
  );

  it("does not acquire a lease for an already aborted operation", async () => {
    const io = makeIo();
    const controller = new AbortController();
    controller.abort();
    expect(
      await runLocalInvitationRedemption(
        "fixture.db",
        env,
        io,
        controller.signal,
      ),
    ).toBe(1);
    expect(openOfflineInvitationRedemption).not.toHaveBeenCalled();
    expect(io.prompt).not.toHaveBeenCalled();
  });

  it("closes once on abort during confirmation prompt and discards material", async () => {
    const controller = new AbortController();
    const io = makeIo();
    io.prompt.mockImplementation(async (label) => {
      if (label === "New account authenticator code: ") {
        controller.abort();
        return code;
      }
      return successfulAnswers[io.prompt.mock.calls.length - 1] ?? null;
    });
    expect(
      await runLocalInvitationRedemption(
        "fixture.db",
        env,
        io,
        controller.signal,
      ),
    ).toBe(1);
    expect(ceremony.confirmAccount).not.toHaveBeenCalled();
    expect(ceremony.close).toHaveBeenCalledOnce();
    expect(material.discard).toHaveBeenCalledOnce();
  });

  it("closes a lease acquired concurrently with cancellation before prompting", async () => {
    const controller = new AbortController();
    vi.mocked(openOfflineInvitationRedemption).mockImplementation(async () => {
      controller.abort();
      return ceremony;
    });
    const io = makeIo();
    expect(
      await runLocalInvitationRedemption(
        "fixture.db",
        env,
        io,
        controller.signal,
      ),
    ).toBe(1);
    expect(io.prompt).not.toHaveBeenCalled();
    expect(ceremony.close).toHaveBeenCalledOnce();
  });

  it("handles lease cleanup failure during cancellation without exposing its contents", async () => {
    const controller = new AbortController();
    ceremony.close.mockRejectedValue(new Error(token));
    const io = makeIo();
    io.prompt.mockImplementation(async () => {
      controller.abort();
      return token;
    });
    expect(
      await runLocalInvitationRedemption(
        "fixture.db",
        env,
        io,
        controller.signal,
      ),
    ).toBe(1);
    expect(ceremony.begin).not.toHaveBeenCalled();
    expect(ceremony.close).toHaveBeenCalledOnce();
    expect(io.stderr.mock.calls.flat().join("")).not.toContain(token);
    expect(io.stderr).toHaveBeenCalledOnce();
  });

  it("reports missing private key and acquisition errors without echoing details", async () => {
    const io = makeIo();
    expect(await runLocalInvitationRedemption("fixture.db", {}, io)).toBe(1);
    expect(openOfflineInvitationRedemption).not.toHaveBeenCalled();
    vi.mocked(openOfflineInvitationRedemption).mockRejectedValue(
      new Error(token),
    );
    expect(await runLocalInvitationRedemption("fixture.db", env, io)).toBe(1);
    const errors = io.stderr.mock.calls.flat().join("");
    expect(errors).toContain("Unable to complete local invitation enrollment");
    expect(errors).not.toContain(token);
    expect(io.prompt).not.toHaveBeenCalled();
  });

  it("distinguishes a committed account from failed cleanup and does not echo the error", async () => {
    ceremony.close.mockRejectedValue(new Error(token));
    const io = makeIo();
    expect(await runLocalInvitationRedemption("fixture.db", env, io)).toBe(1);
    expect(ceremony.confirmAccount).toHaveBeenCalledOnce();
    expect(ceremony.close).toHaveBeenCalledOnce();
    expect(io.stderr).toHaveBeenCalledWith(
      "Account created but terminal or maintenance cleanup failed. Verify the local state before restarting.\n",
    );
    expect(io.stderr.mock.calls.flat().join("")).not.toContain(token);
  });
});
