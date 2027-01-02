import type { KeyObject } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { ProductionOAuthAdditionalReadScope } from "@arrpilot/security";
export const productionOAuthGrantLifetimeMs: number;
export type ProductionOAuthReadGrantOptions = Readonly<{
  issuer: string;
  grantKey: KeyObject;
  clock?: () => number;
  enablePreferenceWrite?: boolean;
  enableMonitoringWrite?: boolean;
  enableAdditionWrite?: boolean;
}>;
export type ProductionReadGrant = Readonly<{
  id: string;
  accountId: string;
  clientId: string;
  scope: "library:read";
  additionalScopes?: readonly (
    | ProductionOAuthAdditionalReadScope
    | "preferences:write"
    | "monitoring:write"
    | "media:add"
    | "series:add"
  )[];
  sources: readonly string[];
  expiresAtMs: number;
  /** Internal role-bound proof for production MCP reads, not grant-management output. */
  customRole?: Readonly<{
    roleKey: string;
    roleRevision: number;
    assignmentRevision: number;
    grantDigest: string;
  }>;
}>;
export type ProductionReadGrantList = Readonly<{
  items: readonly Readonly<{
    id: string;
    clientKind: "chatgpt-metadata" | "registered-client" | "manual-client";
    scope: "library:read";
    additionalScopes?: readonly (
      | ProductionOAuthAdditionalReadScope
      | "preferences:write"
      | "monitoring:write"
      | "media:add"
      | "series:add"
    )[];
    createdAtMs: number;
    refreshedAtMs: number;
    expiresAtMs: number;
    sources: readonly string[];
  }>[];
  truncated: boolean;
}>;
export type ProductionPreferenceWriteAuthority = (
  db: DatabaseSync,
  actor: string,
  source: string,
  revision: string,
  now: number,
) => boolean;
export type NativeMonitoringOperation =
  "movie-monitoring" | "episode-monitoring";
export type NativeMonitoringExactBinding = Readonly<{
  actor: string;
  source: string;
  operation: NativeMonitoringOperation;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
declare const nativeMonitoringAuthorityMarker: unique symbol;
export type ProductionNativeMonitoringAuthority = Readonly<{
  kind: "production-native-monitoring";
  [nativeMonitoringAuthorityMarker]: true;
}>;
export function isProductionNativeMonitoringAuthority(
  value: unknown,
): value is ProductionNativeMonitoringAuthority;
export function productionNativeMonitoringStamp(value: unknown): string | null;
export function checkProductionNativeMonitoringAuthority(
  value: unknown,
  db: DatabaseSync,
  exact: NativeMonitoringExactBinding,
  now: number,
): boolean;
export function nativeMonitoringLedgerAttribution(
  value: unknown,
  exact: NativeMonitoringExactBinding,
  intentId: string,
): Readonly<{ stamp: string; mac: string }> | null;
export type NativeAdditionOperation = "movie-addition" | "series-addition";
export type NativeAdditionExactBinding = Readonly<{
  actor: string;
  source: string;
  operation: NativeAdditionOperation;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
declare const nativeAdditionAuthorityMarker: unique symbol;
export type ProductionNativeAdditionAuthority = Readonly<{
  kind: "production-native-addition";
  [nativeAdditionAuthorityMarker]: true;
}>;
export function isProductionNativeAdditionAuthority(
  value: unknown,
): value is ProductionNativeAdditionAuthority;
export function productionNativeAdditionStamp(value: unknown): string | null;
export function checkProductionNativeAdditionAuthority(
  value: unknown,
  db: DatabaseSync,
  exact: NativeAdditionExactBinding,
  now: number,
): boolean;
export function nativeAdditionLedgerAttribution(
  value: unknown,
  exact: NativeAdditionExactBinding,
  intentId: string,
): Readonly<{ stamp: string; mac: string }> | null;
export interface ProductionOAuthReadGrantStore {
  monitoringConsentRevision(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ): Promise<string | null>;
  nativeMonitoringAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    operation: NativeMonitoringOperation,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): ProductionNativeMonitoringAuthority | null;
  additionConsentRevision(
    actor: string,
    source: string,
    operation: NativeAdditionOperation,
    sessionDigest: Uint8Array,
  ): Promise<string | null>;
  nativeAdditionAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    operation: NativeAdditionOperation,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): ProductionNativeAdditionAuthority | null;
  preferenceWriteAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): ProductionPreferenceWriteAuthority | null;
  preferenceWriteAllowed(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    revision: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): Promise<boolean>;
  readonly issuer: string;
  activate(
    input: Readonly<{
      clientId: string;
      grantId: string;
      accountId: string;
      sessionDigest: Uint8Array;
      sources: readonly string[];
      revisions: Readonly<Record<string, string>>;
      monitoringRevisions?: Readonly<Record<string, string>>;
      additionRevisions?: Readonly<Record<string, string>>;
      scope?: string;
    }>,
  ): Promise<boolean>;
  read(clientId: string, grantId: string): Promise<ProductionReadGrant | null>;
  renewVerifiedRefresh(
    clientId: string,
    grantId: string,
    accountId: string,
  ): Promise<boolean>;
  revokeSource(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
  ): Promise<boolean>;
  revokeReplay(
    clientId: string,
    grantId: string,
    accountId: string,
  ): Promise<boolean>;
  revokeGrant(
    clientId: string,
    grantId: string,
    accountId: string,
  ): Promise<boolean>;
  list(accountId: string): Promise<ProductionReadGrantList | null>;
  revokeReference(
    accountId: string,
    id: string,
    sessionDigest: Uint8Array,
  ): Promise<boolean>;
  close(): void;
}
export function createProductionOAuthReadGrantStore(
  databasePath: string,
  options: ProductionOAuthReadGrantOptions,
): ProductionOAuthReadGrantStore;
