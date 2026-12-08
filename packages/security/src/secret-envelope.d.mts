import type { Buffer } from "node:buffer";

export type SecretEnvelopeContext = Readonly<{
  purpose: string;
  ownerId: string;
  recordId: string;
}>;

export function createSecretEnvelope(
  activeKeyId: string,
  suppliedKeys: ReadonlyMap<string, Buffer>,
): Readonly<{
  seal(secret: unknown, context: SecretEnvelopeContext): string | null;
  open(envelope: unknown, context: SecretEnvelopeContext): Buffer | null;
}>;
