export const totpSecretBytes: 20;

export function matchTotpStep(
  secret: unknown,
  code: unknown,
  nowMs: unknown,
  lastAcceptedStep: unknown,
): bigint | null;
