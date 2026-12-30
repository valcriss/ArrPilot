import type { KeyObject } from "node:crypto";

export type DurableOAuthProviderOptions = Readonly<{
  issuer: string;
  indexKey: KeyObject;
  encryptionKey: KeyObject;
  clock?: () => number;
  mode?: "fixture" | "production";
}>;

export interface DurableOAuthProviderAdapter {
  upsert(
    id: string,
    payload: Record<string, unknown>,
    expiresIn: number,
    createOnly?: true,
  ): Promise<void>;
  find(id: string): Promise<Record<string, unknown> | undefined>;
  findByUid(uid: string): Promise<Record<string, unknown> | undefined>;
  consume(id: string): Promise<void>;
  destroy(id: string): Promise<void>;
  revokeByGrantId(grantId: string): Promise<void>;
}

export interface DurableOAuthProviderState {
  readonly issuer: string;
  readonly mode?: "fixture" | "production";
  admit(): Promise<true>;
  revokeRefreshFamily(grantId: string): Promise<void>;
  renewProductionRegistration?(clientId: string): Promise<boolean>;
  adapter(model: string): DurableOAuthProviderAdapter;
  close(): void;
}

export function createDurableOAuthProviderState(
  databasePath: string,
  options: DurableOAuthProviderOptions,
): DurableOAuthProviderState;

export function createLeasedDurableOAuthProviderState(
  databasePath: string,
  options: DurableOAuthProviderOptions,
  runUnderLease: <T>(operation: () => Promise<T>) => Promise<T>,
): DurableOAuthProviderState;
