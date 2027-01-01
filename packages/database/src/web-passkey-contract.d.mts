import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
} from "@simplewebauthn/server";
export type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
  PublicKeyCredentialRequestOptionsJSON,
  PublicKeyCredentialCreationOptionsJSON,
};
export type PasskeyRelyingParty = Readonly<{ origin: string; rpID: string }>;
export type WebPasskeyEnrollment = Readonly<{
  options: PublicKeyCredentialCreationOptionsJSON;
  complete(response: RegistrationResponseJSON): Promise<boolean>;
  close(): void;
}>;
export type WebPasskeyList = Readonly<{
  items: readonly Readonly<{
    id: string;
    createdAtMs: number;
    lastUsedAtMs: number | null;
    deviceType: "singleDevice" | "multiDevice";
    backedUp: boolean;
    transports: readonly string[];
  }>[];
}>;
