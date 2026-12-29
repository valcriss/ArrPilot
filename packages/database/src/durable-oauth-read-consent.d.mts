import type { KeyObject } from "node:crypto";

export type DurableOAuthReadConsentOptions = Readonly<{
  issuer: string;
  clientId: string;
  consentKey: KeyObject;
  clock?: () => number;
}>;

export interface DurableOAuthReadConsent {
  readonly issuer: string;
  readonly clientId: string;
  activate(
    input: Readonly<{
      grantId: string;
      accountId: string;
      sessionDigest: Uint8Array;
      sources: readonly string[];
    }>,
  ): Promise<boolean>;
  read(grantId: string): Promise<Readonly<{
    id: string;
    accountId: string;
    clientId: string;
    sources: readonly string[];
  }> | null>;
  revokeSource(
    accountId: string,
    grantId: string,
    sourceId: string,
  ): Promise<boolean>;
  revokeGrant(accountId: string, grantId: string): Promise<boolean>;
  close(): void;
}

export function createDurableOAuthReadConsent(
  databasePath: string,
  options: DurableOAuthReadConsentOptions,
): DurableOAuthReadConsent;
