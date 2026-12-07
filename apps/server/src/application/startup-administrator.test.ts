import { createBootstrapToken } from "@arrpilot/security";
import { describe, expect, it, vi } from "vitest";
import { createStartupAdministratorService } from "./initialize-administrator.js";

const { hash } = vi.hoisted(() => ({ hash: vi.fn<() => Promise<string>>() }));
vi.mock(import("@arrpilot/security"), async (actual) => ({
  ...(await actual()),
  hashPassword: hash,
}));

const input = {
  email: "fixture@example.invalid",
  password: "A distinct fictitious passphrase",
  token: createBootstrapToken().token,
};

describe("initializer scoped to a started installation", () => {
  it("does not hash when proof is wrong or unavailable and releases admission", async () => {
    hash.mockClear();
    const check = vi
      .fn<(token: string) => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockRejectedValueOnce(new Error("Fixture backend detail"));
    const commit = vi.fn();
    const service = createStartupAdministratorService(check, commit);
    expect(await service.initialize(input)).toEqual({ kind: "rejected" });
    expect(await service.initialize(input)).toEqual({ kind: "unavailable" });
    expect(check.mock.calls).toEqual([[input.token], [input.token]]);
    expect(hash).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it("admits one attempt through hashing and does not commit after stop", async () => {
    let reportStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      reportStarted = resolve;
    });
    let finishHash!: (value: string) => void;
    const hashed = new Promise<string>((resolve) => {
      finishHash = resolve;
    });
    hash.mockImplementationOnce(() => {
      reportStarted();
      return hashed;
    });
    const check = vi.fn(async () => true);
    const commit = vi.fn();
    const service = createStartupAdministratorService(check, commit);
    const attempt = service.initialize(input);
    await started;
    expect(await service.initialize(input)).toEqual({ kind: "unavailable" });
    expect(check).toHaveBeenCalledOnce();
    service.stop();
    finishHash("fictitious-hash");
    expect(await attempt).toEqual({ kind: "unavailable" });
    expect(await service.initialize(input)).toEqual({ kind: "unavailable" });
    expect(commit).not.toHaveBeenCalled();
  });

  it("does not start hashing if the service stops during the proof check", async () => {
    hash.mockClear();
    let finishCheck!: (valid: boolean) => void;
    const pendingCheck = new Promise<boolean>((resolve) => {
      finishCheck = resolve;
    });
    const check = vi.fn(() => pendingCheck);
    const commit = vi.fn();
    const service = createStartupAdministratorService(check, commit);
    const attempt = service.initialize(input);
    expect(check).toHaveBeenCalledOnce();
    service.stop();
    finishCheck(true);
    expect(await attempt).toEqual({ kind: "unavailable" });
    expect(hash).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it("respects a refusal at the atomic commit after preliminary admission", async () => {
    const check = vi.fn(async () => true);
    const commit = vi.fn(async () => null);
    hash.mockClear();
    hash.mockResolvedValueOnce("fictitious-hash");
    const service = createStartupAdministratorService(check, commit);
    expect(await service.initialize(input)).toEqual({ kind: "rejected" });
    expect(commit).toHaveBeenCalledOnce();
    expect(check).toHaveBeenCalledBefore(hash);
  });
});
