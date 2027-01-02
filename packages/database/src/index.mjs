export { acquireStartupDatabase } from "./startup-check.mjs";

/** Load the offline writer only for explicit offline initialization. */
export async function commitOfflineFirstAdministrator(databaseFile, input) {
  const { commitFirstAdministrator } = await import("./first-admin.js");
  return commitFirstAdministrator(databaseFile, input);
}

/** Load token issuance only for a trusted offline operation. */
export async function issueOfflineBootstrapToken(databaseFile) {
  const { issueOfflineBootstrapToken: issue } =
    await import("./issue-bootstrap-token.js");
  return issue(databaseFile);
}

/** Host-only ceremony: acquires its own exclusive maintenance lease. */
export async function openOfflineAdminTotpRotation(databaseFile, signal) {
  const { openOfflineAdminTotpRotation: open } =
    await import("./offline-admin-totp-rotation.js");
  return open(databaseFile, signal);
}

/** Host-only account management, independently acquiring maintenance admission. */
export async function openOfflineAccountAdministration(databaseFile, signal) {
  const { openOfflineAccountAdministration: open } =
    await import("./offline-account-admin.js");
  return open(databaseFile, signal);
}

/** Local host-only recovery; not an HTTP or MCP authentication route. */
export async function openOfflinePasswordRecovery(databaseFile, signal) {
  const { openOfflinePasswordRecovery: open } =
    await import("./offline-password-recovery.js");
  return open(databaseFile, signal);
}

/** Local recipient enrollment; requires a pending invitation and exclusive maintenance. */
export async function openOfflineInvitationRedemption(databaseFile, signal) {
  const { openOfflineInvitationRedemption: open } =
    await import("./offline-invitation-redemption.js");
  return open(databaseFile, signal);
}

export async function generateOfflineRecoveryCodes(
  databaseFile,
  email,
  password,
  code,
  open,
  signal,
) {
  const { generateRecoveryCodesOffline } =
    await import("./account-recovery-codes.js");
  return generateRecoveryCodesOffline(
    databaseFile,
    email,
    password,
    code,
    open,
    signal,
  );
}

export { inspectLocalInstallation } from "./installation-inspection.mjs";

export {
  calendarWindowsAt,
  calendarPollMs,
  calendarNotificationCodes,
} from "./local-calendar-notification-types.js";

export {
  dashboardGlobalWidgets,
  dashboardSourceWidgets,
  dashboardWidgetKeys,
  defaultDashboardWidgets,
  normalizeDashboardWidgets,
} from "./dashboard-layout-types.js";

export async function createPasskeyRelyingParty(origin) {
  const { relyingParty } = await import("./webauthn-proof.js");
  return relyingParty(origin);
}

// Internal opaque native monitoring credential inspection; never projected to
// MCP tool responses or exposed as a Web-session credential.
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

export { nativeEpisodeModePlanHash } from "./native-episode-mode-ledger-credential.mjs";
