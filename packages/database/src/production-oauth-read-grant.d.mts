import type {
  LocalMcpStatistics,
  McpStatisticsDays,
} from "./local-mcp-statistics-types.js";
import type { LocalDatabaseHealth } from "./local-system-health-types.js";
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
  enableTargetedSearchWrite?: boolean;
  enableReleaseGrabWrite?: boolean;
  enableMonitoringBulk?: boolean;
  enableAdditionBulk?: boolean;
  enablePolicyWrite?: boolean;
  enableModeWrite?: boolean;
  enableTargetedSearchBulk?: boolean;
  enableReleaseGrabBulk?: boolean;
  enableGlobalSupervision?: boolean;
  enableMcpStatistics?: boolean;
  enableGoalWrite?: boolean;
  enableUpgradeDraft?: boolean;
}>;
export type ProductionReadGrant = Readonly<{
  id: string;
  accountId: string;
  clientId: string;
  scope: "library:read";
  additionalScopes?: readonly (
    | ProductionOAuthAdditionalReadScope
    | "supervision:global"
    | "supervision:statistics"
    | "quality:goals:write"
    | "quality:rules:write"
    | "preferences:write"
    | "monitoring:write"
    | "media:add"
    | "series:add"
    | "downloads:write"
    | "release:grab"
    | "monitoring:bulk"
    | "media:bulk"
    | "series:bulk"
    | "series:policy"
    | "season:policy"
    | "monitoring:mode"
    | "downloads:bulk"
    | "release:bulk"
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
      | "supervision:global"
      | "supervision:statistics"
      | "quality:goals:write"
      | "preferences:write"
      | "monitoring:write"
      | "media:add"
      | "series:add"
      | "downloads:write"
      | "release:grab"
      | "monitoring:bulk"
      | "media:bulk"
      | "series:bulk"
      | "series:policy"
      | "season:policy"
      | "monitoring:mode"
      | "downloads:bulk"
      | "release:bulk"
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
export type ProductionUpgradeDraftBinding = Readonly<{
  sourceId: string;
  kind: "radarr";
  activationId: string;
  writeEpoch: string;
  revision: string;
  epoch: string;
  stamp: string;
}>;
export type ProductionUpgradeDraftAuthority = (
  db: DatabaseSync,
  actor: string,
  source: string,
  now: number,
) => ProductionUpgradeDraftBinding | null;
export type ProductionGoalWriteAuthority = (
  db: DatabaseSync,
  actor: string,
  source: string,
  revision: string,
  now: number,
) => Uint8Array | null;
export type NativeGroupChildBinding = Readonly<{
  batchRef: string;
  planDigest: string;
  childId: string;
}>;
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
export function productionNativeMonitoringGroupBinding(
  value: unknown,
): NativeGroupChildBinding | null;
export function isProductionNativeMonitoringGroupAuthority(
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
export function productionNativeAdditionGroupBinding(
  value: unknown,
): NativeGroupChildBinding | null;
export function isProductionNativeAdditionGroupAuthority(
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
export type NativeCommandOperation = "targeted-search" | "release-grab";
export type NativeCommandExactBinding = Readonly<{
  actor: string;
  source: string;
  operation: NativeCommandOperation;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
declare const nativeCommandAuthorityMarker: unique symbol;
export type ProductionNativeCommandAuthority = Readonly<{
  kind: "production-native-command";
  [nativeCommandAuthorityMarker]: true;
}>;
export function isProductionNativeCommandAuthority(
  value: unknown,
): value is ProductionNativeCommandAuthority;
export function productionNativeCommandStamp(value: unknown): string | null;
export function checkProductionNativeCommandAuthority(
  value: unknown,
  db: DatabaseSync,
  exact: NativeCommandExactBinding,
  now: number,
): boolean;
export function nativeCommandLedgerAttribution(
  value: unknown,
  exact: NativeCommandExactBinding,
  intentId: string,
): Readonly<{ stamp: string; mac: string }> | null;
export function productionNativeCommandBinding(
  value: unknown,
): NativeCommandExactBinding | null;
export type NativeTargetedBatchTarget = Readonly<
  | { kind: "film"; movieId: number; tmdbId: number }
  | {
      kind: "episode";
      seriesId: number;
      episodeId: number;
      seasonNumber: number;
      episodeNumber: number;
    }
>;
export type NativeTargetedBatchContext = Readonly<
  | { stage: "review" }
  | {
      stage: "child" | "receipt";
      batchRef: string;
      planDigest: string;
      childId: string;
      position: number;
      size: number;
      target: NativeTargetedBatchTarget;
    }
>;
declare const nativeTargetedBatchAuthorityMarker: unique symbol;
export type ProductionNativeTargetedBatchAuthority = Readonly<{
  kind: "production-native-targeted-batch";
  [nativeTargetedBatchAuthorityMarker]: true;
}>;
export function isProductionNativeTargetedBatchAuthority(
  value: unknown,
): value is ProductionNativeTargetedBatchAuthority;
export function productionNativeTargetedBatchContext(
  value: unknown,
): NativeTargetedBatchContext | null;
export function productionNativeTargetedBatchStamp(
  value: unknown,
): string | null;
export function productionNativeTargetedBatchBinding(
  value: unknown,
): NativeCommandExactBinding | null;
export function checkProductionNativeTargetedBatchAuthority(
  value: unknown,
  db: DatabaseSync,
  exact: NativeCommandExactBinding,
  now: number,
): boolean;
export function nativeTargetedBatchLedgerAttribution(
  value: unknown,
  exact: NativeCommandExactBinding,
  entry: Readonly<{
    intentId: string;
    batchRef: string;
    planDigest: string;
    position: number;
    size: number;
    target: NativeTargetedBatchTarget;
  }>,
): Readonly<{ stamp: string; groupStamp: string; mac: string }> | null;
export type NativeReleaseGroupSelection = Readonly<{
  target: NativeTargetedBatchTarget;
  sessionId: string;
  preparationRef: string;
  rank: number;
}>;
export type NativeReleaseGroupContext = Readonly<
  | { stage: "review" }
  | {
      stage: "child" | "receipt";
      groupRef: string;
      planDigest: string;
      childId: string;
      position: number;
      size: number;
      selection: NativeReleaseGroupSelection;
    }
>;
declare const nativeReleaseGroupAuthorityMarker: unique symbol;
export type ProductionNativeReleaseGroupAuthority = Readonly<{
  kind: "production-native-release-group";
  [nativeReleaseGroupAuthorityMarker]: true;
}>;
export function isProductionNativeReleaseGroupAuthority(
  value: unknown,
): value is ProductionNativeReleaseGroupAuthority;
export function productionNativeReleaseGroupContext(
  value: unknown,
): NativeReleaseGroupContext | null;
export function productionNativeReleaseGroupStamp(
  value: unknown,
): string | null;
export function productionNativeReleaseGroupReviewStamp(
  value: unknown,
): string | null;
export function productionNativeReleaseGroupBinding(
  value: unknown,
): NativeCommandExactBinding | null;
export function checkProductionNativeReleaseGroupAuthority(
  value: unknown,
  db: DatabaseSync,
  exact: NativeCommandExactBinding,
  now: number,
): boolean;
export function nativeReleaseGroupLedgerAttribution(
  value: unknown,
  exact: NativeCommandExactBinding,
  entry: Readonly<{
    intentId: string;
    groupRef: string;
    planDigest: string;
    position: number;
    size: number;
    target: NativeTargetedBatchTarget;
    fingerprint: Readonly<{
      version: 1;
      generation: string;
      scope: string;
      reference?: string;
      torrent?: string;
    }>;
  }>,
): Readonly<{ stamp: string; groupStamp: string; mac: string }> | null;
export type NativePolicyOperation = "series-policy" | "season-policy";
export type NativePolicyExactBinding = Readonly<{
  actor: string;
  source: string;
  operation: NativePolicyOperation;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
export type NativeEpisodeModeContext = Readonly<
  {
    seriesId: number;
    tvdbId: number;
  } & (
    | { stage: "review" }
    | ({
        reviewId: string;
        planDigest: string;
        step: 1 | 2;
        childId: string;
      } & ({ stage: "child"; planHash: string } | { stage: "receipt" }))
  )
>;
export type NativeEpisodeModeEntry = Readonly<{
  seriesId: number;
  tvdbId: number;
  intentId: string;
  reviewId: string;
  planDigest: string;
  step: 1 | 2;
  planHash: string;
}>;
declare const nativeEpisodeModeAuthorityMarker: unique symbol;
export type ProductionNativeEpisodeModeAuthority = Readonly<{
  kind: "production-native-episode-mode";
  [nativeEpisodeModeAuthorityMarker]: true;
}>;
export function isProductionNativeEpisodeModeAuthority(
  value: unknown,
): value is ProductionNativeEpisodeModeAuthority;
export function productionNativeEpisodeModeContext(
  value: unknown,
): NativeEpisodeModeContext | null;
export function productionNativeEpisodeModePlanStamp(
  value: unknown,
): string | null;
export function productionNativeEpisodeModeStamp(value: unknown): string | null;
export function checkProductionNativeEpisodeModeAuthority(
  value: unknown,
  db: DatabaseSync,
  exact: NativeMonitoringExactBinding,
  now: number,
): boolean;
export function nativeEpisodeModeLedgerAttribution(
  value: unknown,
  exact: NativeMonitoringExactBinding,
  entry: NativeEpisodeModeEntry,
): Readonly<{ stamp: string; planStamp: string; mac: string }> | null;
declare const nativePolicyAuthorityMarker: unique symbol;
export type ProductionNativePolicyAuthority = Readonly<{
  kind: "production-native-policy";
  [nativePolicyAuthorityMarker]: true;
}>;
export function isProductionNativePolicyAuthority(
  value: unknown,
): value is ProductionNativePolicyAuthority;
export function productionNativePolicyStamp(value: unknown): string | null;
export function checkProductionNativePolicyAuthority(
  value: unknown,
  db: DatabaseSync,
  exact: NativePolicyExactBinding,
  now: number,
): boolean;
export function nativePolicyLedgerAttribution(
  value: unknown,
  exact: NativePolicyExactBinding,
  intentId: string,
): Readonly<{ stamp: string; mac: string }> | null;
export interface ProductionOAuthReadGrantStore {
  nativeEpisodeModeAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
    context: NativeEpisodeModeContext,
  ): ProductionNativeEpisodeModeAuthority | null;

  policyConsentRevision(
    actor: string,
    source: string,
    operation: NativePolicyOperation,
    sessionDigest: Uint8Array,
  ): Promise<string | null>;
  nativePolicyAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    operation: NativePolicyOperation,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): ProductionNativePolicyAuthority | null;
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
    groupChild?: NativeGroupChildBinding,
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
    groupChild?: NativeGroupChildBinding,
  ): ProductionNativeAdditionAuthority | null;
  commandConsentRevision(
    actor: string,
    source: string,
    operation: NativeCommandOperation,
    sessionDigest: Uint8Array,
  ): Promise<string | null>;
  nativeReleaseGroupAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
    context: NativeReleaseGroupContext,
  ): ProductionNativeReleaseGroupAuthority | null;
  nativeTargetedBatchAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
    context: NativeTargetedBatchContext,
  ): ProductionNativeTargetedBatchAuthority | null;
  nativeCommandAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    operation: NativeCommandOperation,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): ProductionNativeCommandAuthority | null;
  qualityUpgradeDraftConsentRevision(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ): Promise<string | null>;
  qualityUpgradeDraftAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): ProductionUpgradeDraftAuthority | null;
  qualityGoalConsentRevision(
    actor: string,
    source: string,
    sessionDigest: Uint8Array,
  ): Promise<string | null>;
  qualityGoalWriteAuthority(
    clientId: string,
    grantId: string,
    accountId: string,
    source: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): ProductionGoalWriteAuthority | null;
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
      policyRevisions?: Readonly<
        Record<string, Readonly<Partial<Record<NativePolicyOperation, string>>>>
      >;
      commandRevisions?: Readonly<
        Record<
          string,
          Readonly<Partial<Record<NativeCommandOperation, string>>>
        >
      >;
      scope?: string;
    }>,
  ): Promise<boolean>;
  readGlobalSystemHealth(
    clientId: string,
    grantId: string,
    accountId: string,
    tokenScope: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
  ): Promise<LocalDatabaseHealth | null>;
  readProductionMcpStatistics(
    clientId: string,
    grantId: string,
    accountId: string,
    tokenScope: string,
    expiresAtSeconds: number,
    signal: AbortSignal,
    days: McpStatisticsDays,
  ): Promise<LocalMcpStatistics | null>;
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
