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
  issueInvitation: (
    email: string | null,
    role: unknown,
  ) => Promise<{ token: string; expiresAtMs: number } | null>;
  cancelInvitation: (email: string | null) => Promise<boolean>;
  issuePasswordReset: (
    email: string | null,
  ) => Promise<{ token: string; expiresAtMs: number } | null>;
  cancelPasswordReset: (email: string | null) => Promise<boolean>;
  disableAccount: (email: string | null) => Promise<boolean>;
  close: () => Promise<void>;
}>;
