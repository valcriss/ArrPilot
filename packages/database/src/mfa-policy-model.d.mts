export type MfaPolicyMode = "all" | "administrator" | "optional";
export type MfaRole =
  "administrator" | "user" | "observer" | `custom:${string}`;
export function validMfaRoleBinding(
  role: unknown,
  roleRevision: unknown,
): role is MfaRole;
export type MfaFactorState = "missing" | "pending" | "confirmed";
export type MfaAssurance = "password-only" | "mfa";
export type MfaAccountState = Readonly<{
  policy: MfaPolicyMode;
  role: MfaRole;
  roleRevision?: number | null;
  factor: MfaFactorState;
  active: boolean;
}>;
export type MfaSessionState = MfaAccountState &
  Readonly<{ assurance: MfaAssurance }>;
export function signInDisposition(
  evidence: MfaAccountState,
):
  | "blocked"
  | "mfa-required"
  | "enrollment-required"
  | "password-only-permitted";
export function admitSession(evidence: MfaSessionState): boolean;
export function protectSensitiveAction(
  evidence: MfaSessionState,
  action: string,
  proof: Readonly<{
    recentPassword: boolean;
    recentMfa?: boolean;
    newFactorConfirmed?: boolean;
    removalWouldRespectPolicy?: boolean;
  }>,
): boolean;
