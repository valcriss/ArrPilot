import type { Buffer } from "node:buffer";
import type { SecretEnvelopeContext } from "@arrpilot/security";
export type OfflinePasswordRecovery = Readonly<{
  begin: (
    email: string | null,
    code: unknown,
    open: (envelope: string, context: SecretEnvelopeContext) => Buffer | null,
  ) => Promise<boolean>;
  replace: (password: unknown) => Promise<boolean>;
  close: () => Promise<void>;
}>;
