import { createBootstrapToken, verifyPassword } from "@arrpilot/security";
import { describe, expect, it, vi } from "vitest";
import { initializeAdministrator } from "./initialize-administrator.js";

const token = createBootstrapToken().token;
const password = "Fictitious passphrase for bootstrap";
const email = "  Fixture.Admin@Exämple.invalid  ";

describe("initializing the first administrator", () => {
  it.each([
    { email: "broken", password, token },
    { email, password: "short", token },
    { email, password: "x".repeat(129), token },
    { email, password, token: null },
    { email, password, token: token.slice(0, -1) + "B" },
    { email, password, token: token + "=" },
  ])("rejects malformed inputs before persisting", async (input) => {
    const commit = vi.fn(async () => null);
    expect(await initializeAdministrator(input, commit)).toEqual({
      kind: "rejected",
    });
    expect(commit).not.toHaveBeenCalled();
  });

  it("passes only the normalized email, hash, and one-time proof to persistence", async () => {
    const commit = vi.fn<Parameters<typeof initializeAdministrator>[1]>(
      async () => ({ id: "fixture-admin" }),
    );
    expect(
      await initializeAdministrator({ email, password, token }, commit),
    ).toEqual({ kind: "created", id: "fixture-admin" });
    expect(commit).toHaveBeenCalledOnce();
    const [persisted] = commit.mock.calls[0]!;
    expect(persisted).toEqual({
      emailNormalized: "fixture.admin@xn--exmple-cua.invalid",
      token,
      passwordHash: expect.stringMatching(/^\$argon2id\$/u),
    });
    expect(persisted.passwordHash).not.toContain(password);
    expect(await verifyPassword(password, persisted.passwordHash)).toBe(true);
  });

  it("does not distinguish why a canonical proof was refused by persistence", async () => {
    const commit = vi.fn(async () => null);
    expect(
      await initializeAdministrator({ email, password, token }, commit),
    ).toEqual({ kind: "rejected" });
    expect(commit).toHaveBeenCalledOnce();
  });

  it("does not expose failed persistence diagnostics", async () => {
    const commit = vi.fn(async () => {
      throw new Error("Untrusted fixture detail");
    });
    expect(
      await initializeAdministrator({ email, password, token }, commit),
    ).toEqual({ kind: "unavailable" });
  });
});
