import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
import { sealLocalNotificationCredential } from "./local-notification-envelope.js";
test("terminal helper emits only ciphertext bound to exact route, actor and purpose", async () => {
  const dir = await mkdtemp(join(tmpdir(), "notification-envelope-"));
  const file = join(dir, "test-envelope.key");
  const routeId = "bbb00000-1000-4000-8000-000000000001",
    actorId = "fixture-actor",
    hmac = "07".repeat(32);
  try {
    await writeFile(file, "ab".repeat(32), { mode: 0o600 });
    const env = { ARRPILOT_ENCRYPTION_KEY_FILE: file },
      signal = new AbortController().signal;
    const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
      privateFile: true,
    });
    const answers = [routeId, actorId, "webhook", hmac];
    const output: string[] = [];
    const io = {
      prompt: vi.fn(async () => answers.shift() ?? null),
      stdout: (s: string) => {
        output.push(s);
      },
      stderr: vi.fn(),
    };
    expect(await sealLocalNotificationCredential(env, io, signal)).toBe(0);
    expect(output).toHaveLength(1);
    expect(output[0]).not.toContain(hmac);
    const sealed = output[0]!.trim();
    const context = {
      purpose: "notification-webhook-hmac",
      ownerId: actorId,
      recordId: routeId,
    };
    const opened = vault.open(sealed, context);
    expect(opened?.toString("hex")).toBe(hmac);
    opened?.fill(0);
    expect(vault.open(sealed, { ...context, ownerId: "other" })).toBeNull();
    expect(
      vault.open(sealed, { ...context, purpose: "notification-smtp-auth" }),
    ).toBeNull();
    answers.push(
      routeId,
      actorId,
      "smtp",
      "fixture-user",
      "fictional-password",
    );
    expect(await sealLocalNotificationCredential(env, io, signal)).toBe(0);
    const smtp = vault.open(output[1]!.trim(), {
      ...context,
      purpose: "notification-smtp-auth",
    });
    expect(JSON.parse(smtp!.toString())).toEqual({
      username: "fixture-user",
      password: "fictional-password",
    });
    smtp?.fill(0);
    expect(output[1]).not.toContain("fictional-password");
    answers.push(routeId, actorId, "webhook", "invalid");
    expect(await sealLocalNotificationCredential(env, io, signal)).toBe(2);
    expect(output).toHaveLength(2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
