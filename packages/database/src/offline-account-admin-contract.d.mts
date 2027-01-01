import type { Buffer } from "node:buffer";
import type { SecretEnvelopeContext } from "@arrpilot/security";
type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;
type Material = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;
export type OfflineAccountRole = "administrator" | "user" | "observer";
export type OfflineAccountAdministration = Readonly<{
  begin: (
    email: string | null,
    password: unknown,
    code: unknown,
    open: OpenEnvelope,
  ) => Promise<boolean>;
  prepareAccount: (
    email: string | null,
    role: unknown,
    password: unknown,
  ) => Promise<{ userId: string } | null>;
  stageAccount: (material: Material, open: OpenEnvelope) => Promise<boolean>;
  confirmAccount: (code: unknown, open: OpenEnvelope) => Promise<boolean>;
  disableAccount: (email: string | null) => Promise<boolean>;
  close: () => Promise<void>;
}>;
