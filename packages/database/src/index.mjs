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
