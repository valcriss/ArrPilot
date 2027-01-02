import type { FirstAdminInput } from "./startup-check.mjs";

export {
  acquireStartupDatabase,
  type InstallationSettings,
  type FirstAdminInput,
  type ArrDraft,
  type ArrDemoDefaults,
  type ArrDraftList,
  type ActiveArrWriteBinding,
  type EpisodeMonitoringReceipt,
  type MovieMonitoringReceipt,
  type SeriesMonitoringPolicyReceipt,
  type SeasonMonitoringPolicyReceipt,
  type TargetedSearchAccess,
  type StartupDatabaseCheck,
  type WebSessionSnapshot,
  type CommandTarget,
  type CommandBatchLink,
  type CommandMigrationReview,
  type CommandState,
  type CommandReceipt,
  type CommandLedgerAction,
  type CommandLedgerResult,
  type PersonalMediaPreference,
  type PersonalMediaPreferenceResult,
} from "./startup-check.mjs";

export function commitOfflineFirstAdministrator(
  databaseFile: string,
  input: FirstAdminInput,
): Promise<{ id: string } | null>;

export function issueOfflineBootstrapToken(
  databaseFile: string,
): Promise<Readonly<{ token: string; expiresAtMs: number }> | null>;

export function openOfflineAdminTotpRotation(
  databaseFile: string,
  signal: AbortSignal,
): Promise<
  import("./offline-admin-totp-rotation-contract.mjs").OfflineAdminTotpRotation
>;

export function openOfflineAccountAdministration(
  databaseFile: string,
  signal: AbortSignal,
): Promise<
  import("./offline-account-admin-contract.mjs").OfflineAccountAdministration
>;

export function openOfflinePasswordRecovery(
  databaseFile: string,
  signal: AbortSignal,
): Promise<
  import("./offline-password-recovery-contract.mjs").OfflinePasswordRecovery
>;

export function openOfflineInvitationRedemption(
  databaseFile: string,
  signal: AbortSignal,
): Promise<
  import("./offline-invitation-redemption-contract.mjs").OfflineInvitationRedemption
>;

export function generateOfflineRecoveryCodes(
  databaseFile: string,
  email: string | null,
  password: unknown,
  code: unknown,
  open: (
    envelope: string,
    context: import("@arrpilot/security").SecretEnvelopeContext,
  ) => import("node:buffer").Buffer | null,
  signal: AbortSignal,
): Promise<readonly string[] | null>;

export type LocalInstallationInspection = Readonly<{
  database:
    | "missing"
    | "unsupported-file"
    | "unavailable"
    | "busy"
    | "schema-unverified"
    | "wal-required"
    | "verified";
  administrator:
    "unchecked" | "missing" | "inactive" | "password-required" | "configured";
  secondFactor: "unchecked" | "missing" | "pending" | "confirmed";
}>;

export function inspectLocalInstallation(
  file: string,
): Promise<LocalInstallationInspection>;

export type {
  ScheduledSearchDraft,
  ScheduledSearchDraftList,
  ScheduledSearchDraftBinding,
  ScheduledDraftConfiguration,
  ScheduledDraftTarget,
} from "./scheduled-search-draft.js";

export type {
  ScheduledRuleApprovalPreview,
  ScheduledRuleSummary,
  ScheduledRunClaim,
  SchedulerRunBinding,
  SchedulerObservation,
  ScheduledDueRule,
  ScheduledClaimResult,
  SchedulerHealthBinding,
  SchedulerMaintenanceInput,
  SchedulerMaintenanceSummary,
  SchedulerReceiptBinding,
  SchedulerTerminalEvidence,
  RunOutcome,
  WorkerAction,
  WorkerRequest,
} from "./scheduled-search-runtime-types.js";

export type {
  ServiceBranch,
  ServiceVersionEvidence,
  ServiceUpdateEvidence,
  ServiceVersionSummary,
} from "./arr-service-version-types.js";

export type {
  DeliveryChannel,
  DeliveryMode,
  DeliveryRouteBinding,
  DeliveryRouteReview,
  DeliveryReceiptState,
  DeliveryTestReceipt,
  DeliveryItem,
  DeliveryPayload,
  DeliveryClaim,
  DeliveryResult,
  DeliveryStatistics,
} from "./local-notification-delivery-types.js";

export {
  calendarWindowsAt,
  calendarPollMs,
  calendarNotificationCodes,
} from "./local-calendar-notification-types.js";
export type {
  CalendarNativeObservation,
  CalendarObservationWindow,
  CalendarNotificationDetail,
  CalendarNotificationCode,
  CalendarNotificationChannel,
  CalendarDateKind,
  CalendarObservationStatus,
} from "./local-calendar-notification-types.js";
export type { DownloadTransferTracking } from "./arr-download-types.js";

export {
  dashboardGlobalWidgets,
  dashboardSourceWidgets,
  dashboardWidgetKeys,
  defaultDashboardWidgets,
  normalizeDashboardWidgets,
} from "./dashboard-layout-types.js";

export type {
  CalendarSubscriptionAuthorization,
  CalendarSubscriptionFilters,
  CalendarSubscriptionBinding,
  CalendarSubscriptionMetadata,
  CalendarSubscriptionResult,
} from "./arr-calendar-subscriptions-types.js";

export type {
  DurableOAuthProviderOptions,
  DurableOAuthProviderState,
  DurableOAuthProviderAdapter,
} from "./durable-oauth-provider-state.mjs";

export type {
  DurableOAuthReadConsent,
  DurableOAuthReadConsentOptions,
} from "./durable-oauth-read-consent.mjs";
export type {
  ProductionOAuthReadGrantStore,
  ProductionOAuthReadGrantOptions,
  ProductionReadGrant,
  ProductionReadGrantList,
} from "./production-oauth-read-grant.mjs";

export function createPasskeyRelyingParty(
  origin: string,
): Promise<import("./web-passkey-contract.mjs").PasskeyRelyingParty>;
export type {
  CustomSourceReadAuthorization,
  CustomMcpSourceReadAuthorization,
  CustomWebSourceReadAuthorization,
  WebBusinessRoleProof,
} from "./web-business-role-contract.mjs";

export type { CustomCommandWebProof } from "./custom-native-authority.mjs";

export type {
  ProductionPreferenceWriteAuthority,
  ProductionNativeMonitoringAuthority,
  NativeMonitoringOperation,
  NativeGroupChildBinding,
  ProductionNativeAdditionAuthority,
  NativeAdditionOperation,
  ProductionNativeCommandAuthority,
  ProductionUpgradeDraftAuthority,
  ProductionUpgradeDraftBinding,
  ProductionNativeTargetedBatchAuthority,
  NativeTargetedBatchTarget,
  NativeTargetedBatchContext,
  ProductionNativeReleaseGroupAuthority,
  NativeReleaseGroupContext,
  NativeReleaseGroupSelection,
  ProductionNativePolicyAuthority,
  ProductionNativeEpisodeModeAuthority,
  NativeEpisodeModeContext,
  NativeEpisodeModeEntry,
  NativePolicyOperation,
  NativePolicyExactBinding,
  NativeCommandOperation,
  NativeCommandExactBinding,
} from "./production-oauth-read-grant.mjs";
export {
  isProductionNativeMonitoringAuthority,
  isProductionNativeMonitoringGroupAuthority,
  productionNativeMonitoringGroupBinding,
  productionNativeMonitoringStamp,
  isProductionNativeAdditionAuthority,
  isProductionNativeAdditionGroupAuthority,
  productionNativeAdditionGroupBinding,
  productionNativeAdditionStamp,
  isProductionNativeCommandAuthority,
  isProductionNativeTargetedBatchAuthority,
  productionNativeTargetedBatchContext,
  productionNativeTargetedBatchStamp,
  productionNativeTargetedBatchBinding,
  checkProductionNativeTargetedBatchAuthority,
  nativeTargetedBatchLedgerAttribution,
  isProductionNativeReleaseGroupAuthority,
  productionNativeReleaseGroupContext,
  productionNativeReleaseGroupStamp,
  productionNativeReleaseGroupReviewStamp,
  productionNativeReleaseGroupBinding,
  checkProductionNativeReleaseGroupAuthority,
  nativeReleaseGroupLedgerAttribution,
  isProductionNativePolicyAuthority,
  isProductionNativeEpisodeModeAuthority,
  productionNativeEpisodeModeContext,
  productionNativeEpisodeModeStamp,
  productionNativeEpisodeModePlanStamp,
  checkProductionNativeEpisodeModeAuthority,
  nativeEpisodeModeLedgerAttribution,
  productionNativePolicyStamp,
  checkProductionNativePolicyAuthority,
  nativePolicyLedgerAttribution,
  productionNativeCommandStamp,
  productionNativeCommandBinding,
} from "./production-oauth-read-grant.mjs";

export function nativeEpisodeModePlanHash(plan: unknown): string | null;
