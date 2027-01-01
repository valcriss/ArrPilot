import type { Buffer } from "node:buffer";
import type { SecretEnvelopeContext } from "@arrpilot/security";
import type { OfflineAccountRole } from "./offline-account-admin-contract.mjs";
type OpenEnvelope = (
  envelope: string,
  context: SecretEnvelopeContext,
) => Buffer | null;
type Material = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;
export type OfflineInvitationRedemption = Readonly<{
  begin: (
    token: unknown,
    open: OpenEnvelope,
  ) => Promise<{
    userId: string;
    email: string;
    role: OfflineAccountRole;
  } | null>;
  canSkipFactor?: () => Promise<boolean>;
  preparePassword: (password: unknown) => Promise<boolean>;
  completeWithoutMfa?: (
    confirmed: unknown,
    open: OpenEnvelope,
  ) => Promise<boolean>;
  stageAccount: (material: Material, open: OpenEnvelope) => Promise<boolean>;
  confirmAccount: (code: unknown, open: OpenEnvelope) => Promise<boolean>;
  close: () => Promise<void>;
}>;
