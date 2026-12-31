import type { Buffer } from "node:buffer";
import type { SecretEnvelopeContext } from "@arrpilot/security";

type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;

type PendingMaterial = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;

export type OfflineAdminTotpRotation = Readonly<{
  begin: (
    normalizedEmail: string | null,
    password: unknown,
    open: OpenEnvelope,
  ) => Promise<{ userId: string } | null>;
  stage: (material: PendingMaterial, open: OpenEnvelope) => Promise<boolean>;
  confirm: (code: unknown, open: OpenEnvelope) => Promise<boolean>;
  close: () => Promise<void>;
}>;
