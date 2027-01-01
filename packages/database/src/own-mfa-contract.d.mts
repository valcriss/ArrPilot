import type { Buffer } from "node:buffer";
import type { SecretEnvelopeContext } from "@arrpilot/security";
import type {
  MfaFactorState,
  MfaAssurance,
  MfaPolicyMode,
} from "./mfa-policy-model.mjs";
export type OwnMfaView = Readonly<{
  factor: MfaFactorState;
  assurance: MfaAssurance;
  policy: MfaPolicyMode;
  canEnroll: boolean;
  canRemove: boolean;
}>;
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
type Material = Readonly<{
  ownerId: string;
  factorId: string;
  secretEnvelope: string;
}>;
export type FirstFactorEnrollment = Readonly<{
  ownerId: string;
  email: string;
  close: () => void;
  stage: (material: Material, open: Open) => Promise<boolean>;
  confirm: (code: unknown, open: Open) => Promise<boolean>;
}>;
