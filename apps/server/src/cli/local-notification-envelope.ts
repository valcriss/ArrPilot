import { Buffer } from "node:buffer";
import { z } from "zod";
import type { PrivatePrompt } from "./local-terminal-input.js";
import { loadExternalSecretEnvelope } from "../infrastructure/external-encryption-key.js";
type Io = Readonly<{
  prompt: PrivatePrompt;
  stdout: (s: string) => void;
  stderr: (s: string) => void;
}>;
const identity = z.strictObject({
  routeId: z.uuidv4(),
  actorId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/u),
  channel: z.enum(["smtp", "webhook"]),
});
/** Local operator helper: secrets are collected without echo, never in argv
 * or environment. Only context-bound ciphertext is printed. The envelope
 * itself is not approval; Web MFA still approves exact config digest. */
export async function sealLocalNotificationCredential(
  env: Readonly<Record<string, string | undefined>>,
  io: Io,
  signal: AbortSignal,
) {
  let secret: Buffer | undefined;
  try {
    const routeId = await io.prompt("Route UUID: ", signal),
      actorId = await io.prompt("Recipient account ID: ", signal),
      channel = await io.prompt("Channel (smtp/webhook): ", signal);
    const parsed = identity.safeParse({ routeId, actorId, channel });
    if (!parsed.success || signal.aborted) return 2;
    if (parsed.data.channel === "webhook") {
      const key = await io.prompt(
        "Webhook HMAC key (64 lowercase hex characters): ",
        signal,
      );
      if (!key || !/^[a-f0-9]{64}$/u.test(key)) return 2;
      secret = Buffer.from(key, "hex");
    } else {
      const username = await io.prompt("SMTP username: ", signal),
        password = await io.prompt("SMTP password: ", signal);
      if (
        !username ||
        !password ||
        !/^[\x21-\x7e]{1,256}$/u.test(username) ||
        !/^[\x20-\x7e]{1,512}$/u.test(password)
      )
        return 2;
      secret = Buffer.from(JSON.stringify({ username, password }), "utf8");
    }
    const vault = await loadExternalSecretEnvelope(env, "installation-v1", {
      privateFile: true,
    });
    const sealed = vault.seal(secret, {
      purpose:
        parsed.data.channel === "smtp"
          ? "notification-smtp-auth"
          : "notification-webhook-hmac",
      ownerId: parsed.data.actorId,
      recordId: parsed.data.routeId,
    });
    if (!sealed || signal.aborted) return 1;
    io.stdout(sealed + "\n");
    return 0;
  } catch {
    io.stderr(
      "Unable to seal notification credential. Verify private installation key and terminal input.\n",
    );
    return 1;
  } finally {
    secret?.fill(0);
  }
}
