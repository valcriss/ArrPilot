import { readProductionOrigin } from "../network/production-origin.js";
import { readProductionLiveBackupDeclaration } from "./production-live-backup-declaration.js";
import { reviewDeploymentConfiguration } from "../application/deployment-configuration-review.js";
import { createTrustedProxyTransportPolicy } from "../http/web-auth-origin.js";

type Env = Readonly<Record<string, string | undefined>>;
const supported = new Set([
  "ARRPILOT_RUNTIME_MODE",
  "ARRPILOT_PUBLIC_URL",
  "ARRPILOT_BIND_IP",
  "ARRPILOT_PORT",
  "ARRPILOT_TRUST_PROXY",
  "ARRPILOT_DATA_PATH",
  "ARRPILOT_BACKUP_PATH",
  "ARRPILOT_ENCRYPTION_KEY",
  "ARRPILOT_ENCRYPTION_KEY_FILE",
  "ARRPILOT_SESSION_SECRET",
  "ARRPILOT_SESSION_SECRET_FILE",
  "ARRPILOT_DEFAULT_LANGUAGE",
  "ARRPILOT_LOG_LEVEL",
  "ARRPILOT_METRICS_ENABLED",
  "ARRPILOT_METRICS_TOKEN_FILE",
  "ARRPILOT_PRODUCTION_LIVE_BACKUP",
  "ARRPILOT_LIVE_BACKUP_ARCHIVE_DIR",
  "ARRPILOT_LIVE_BACKUP_SCRATCH_DIR",
  "ARRPILOT_LIVE_BACKUP_JOURNAL_FILE",
  "ARRPILOT_LIVE_BACKUP_KEY_FILE",
  "ARRPILOT_LIVE_BACKUP_KEEP_DAILY",
  "ARRPILOT_LIVE_BACKUP_KEEP_WEEKLY",
  "ARRPILOT_LIVE_BACKUP_KEEP_MONTHLY",
  "ARRPILOT_SOURCE_APPROVAL_FILE",
  "ARRPILOT_PRODUCTION_MCP",
  "ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE",
  "ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE",
  "ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT",
  "ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE",
  "ARRPILOT_PRODUCTION_MCP_POLICY_WRITE",
  "ARRPILOT_PRODUCTION_MCP_MODE_WRITE",
  "ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE",
  "ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE",
  "ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE",
  "ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE",
  "ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE",
  "ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE",
  "ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE",
  "ARRPILOT_PRODUCTION_OBSERVATIONS",
  "ARRPILOT_PRODUCTION_NATIVE_ADDITIONS",
  "ARRPILOT_PRODUCTION_NATIVE_MONITORING",
  "ARRPILOT_PRODUCTION_GROUP_MONITORING",
  "ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY",
  "ARRPILOT_PRODUCTION_TARGETED_SEARCH",
  "ARRPILOT_PRODUCTION_SCHEDULER",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER",
  "ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER",
  "ARRPILOT_PRODUCTION_RELEASE_GRAB",
  "ARRPILOT_OAUTH_MANUAL_CLIENT_ID",
  "ARRPILOT_OAUTH_MANUAL_REDIRECT_URI",
]);
const logLevels = new Set(["fatal", "error", "warn", "info", "debug", "trace"]);

/** Production container runtime selection. This is a pure declaration check,
 * not startup admission, a listener, a TLS proof or a release readiness claim.
 * The host-bind declaration is not the container's internal listener address. */
export function readProductionWebRuntimeConfig(env: Env) {
  if (
    env.ARRPILOT_RUNTIME_MODE !== "production" ||
    Object.keys(env).some(
      (key) =>
        key.startsWith("ARRPILOT_") &&
        env[key] !== undefined &&
        !supported.has(key),
    ) ||
    env.ARRPILOT_PORT !== "8080" ||
    env.ARRPILOT_BIND_IP !== "127.0.0.1"
  )
    return null;
  const backup = readProductionLiveBackupDeclaration(env);
  if (!backup) return null;
  const origin = readProductionOrigin(env.ARRPILOT_PUBLIC_URL);
  const review = reviewDeploymentConfiguration(env);
  const language = env.ARRPILOT_DEFAULT_LANGUAGE ?? "en";
  const approvalPath = env.ARRPILOT_SOURCE_APPROVAL_FILE;
  const metricsFlag = env.ARRPILOT_METRICS_ENABLED,
    metricsFile = env.ARRPILOT_METRICS_TOKEN_FILE;
  if (
    (metricsFlag !== undefined &&
      metricsFlag !== "false" &&
      metricsFlag !== "true") ||
    (metricsFlag === "true"
      ? !metricsFile ||
        !metricsFile.startsWith("/") ||
        metricsFile.includes("//") ||
        metricsFile.endsWith("/") ||
        metricsFile.length > 4096 ||
        metricsFile !== metricsFile.trim() ||
        metricsFile.split("/").some((part) => part === ".." || part === ".") ||
        Array.from(metricsFile).some(
          (ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127,
        )
      : metricsFile !== undefined)
  )
    return null;

  const mcp = env.ARRPILOT_PRODUCTION_MCP;
  const mcpPreferenceWrite = env.ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE;
  const mcpGoalWrite = env.ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE;
  const mcpUpgradeDraft = env.ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT;
  const mcpAdditionWrite = env.ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE;
  const mcpTargetedSearchWrite =
    env.ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE;
  const mcpTargetedSearchBulk =
    env.ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE;
  const mcpReleaseGrabWrite = env.ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE;
  const mcpReleaseGrabBulk =
    env.ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE;
  const mcpMonitoringWrite = env.ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE;
  const mcpPolicyWrite = env.ARRPILOT_PRODUCTION_MCP_POLICY_WRITE;
  const mcpModeWrite = env.ARRPILOT_PRODUCTION_MCP_MODE_WRITE;
  const mcpMonitoringBulk = env.ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE;
  const mcpAdditionBulk = env.ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE;
  const observations = env.ARRPILOT_PRODUCTION_OBSERVATIONS;
  const nativeAdditions = env.ARRPILOT_PRODUCTION_NATIVE_ADDITIONS;
  const nativeMonitoring = env.ARRPILOT_PRODUCTION_NATIVE_MONITORING;
  const nativeGroupMonitoring = env.ARRPILOT_PRODUCTION_GROUP_MONITORING;
  const nativePolicyMonitoring = env.ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY;
  const nativeTargetedSearch = env.ARRPILOT_PRODUCTION_TARGETED_SEARCH;
  const scheduler = env.ARRPILOT_PRODUCTION_SCHEDULER;
  const goalScheduler = env.ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER;
  const goalGroups = env.ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS;
  const goalSeries = env.ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES;
  const goalSeriesAggregates =
    env.ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES;
  const goalSeriesAggregateScheduler =
    env.ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER;
  const goalFilmRefs = env.ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES;
  const goalNamedScheduler =
    env.ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER;
  const goalGroupScheduler =
    env.ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER;
  const nativeReleaseGrab = env.ARRPILOT_PRODUCTION_RELEASE_GRAB;
  const manualId = env.ARRPILOT_OAUTH_MANUAL_CLIENT_ID,
    manualRedirect = env.ARRPILOT_OAUTH_MANUAL_REDIRECT_URI;
  if (
    (mcp !== undefined && mcp !== "0" && mcp !== "1") ||
    (mcp === "1" && !approvalPath) ||
    (mcpPreferenceWrite !== undefined &&
      mcpPreferenceWrite !== "0" &&
      mcpPreferenceWrite !== "1") ||
    (mcpPreferenceWrite === "1" && (mcp !== "1" || !approvalPath)) ||
    (mcpGoalWrite !== undefined &&
      mcpGoalWrite !== "0" &&
      mcpGoalWrite !== "1") ||
    (mcpGoalWrite === "1" && (mcp !== "1" || !approvalPath)) ||
    (mcpUpgradeDraft !== undefined &&
      mcpUpgradeDraft !== "0" &&
      mcpUpgradeDraft !== "1") ||
    (mcpUpgradeDraft === "1" &&
      (mcp !== "1" || nativeTargetedSearch !== "1" || !approvalPath)) ||
    (mcpTargetedSearchWrite !== undefined &&
      mcpTargetedSearchWrite !== "0" &&
      mcpTargetedSearchWrite !== "1") ||
    (mcpTargetedSearchWrite === "1" &&
      (mcp !== "1" || nativeTargetedSearch !== "1" || !approvalPath)) ||
    (mcpTargetedSearchBulk !== undefined &&
      mcpTargetedSearchBulk !== "0" &&
      mcpTargetedSearchBulk !== "1") ||
    (mcpTargetedSearchBulk === "1" && mcpTargetedSearchWrite !== "1") ||
    (mcpReleaseGrabWrite !== undefined &&
      mcpReleaseGrabWrite !== "0" &&
      mcpReleaseGrabWrite !== "1") ||
    (mcpReleaseGrabWrite === "1" &&
      (mcp !== "1" || nativeReleaseGrab !== "1" || !approvalPath)) ||
    (mcpReleaseGrabBulk !== undefined &&
      mcpReleaseGrabBulk !== "0" &&
      mcpReleaseGrabBulk !== "1") ||
    (mcpReleaseGrabBulk === "1" && mcpReleaseGrabWrite !== "1") ||
    (mcpAdditionWrite !== undefined &&
      mcpAdditionWrite !== "0" &&
      mcpAdditionWrite !== "1") ||
    (mcpAdditionWrite === "1" &&
      (mcp !== "1" || nativeAdditions !== "1" || !approvalPath)) ||
    (mcpMonitoringWrite !== undefined &&
      mcpMonitoringWrite !== "0" &&
      mcpMonitoringWrite !== "1") ||
    (mcpMonitoringWrite === "1" &&
      (mcp !== "1" || nativeMonitoring !== "1" || !approvalPath)) ||
    (mcpPolicyWrite !== undefined &&
      mcpPolicyWrite !== "0" &&
      mcpPolicyWrite !== "1") ||
    (mcpPolicyWrite === "1" &&
      (mcp !== "1" || nativePolicyMonitoring !== "1" || !approvalPath)) ||
    (mcpModeWrite !== undefined &&
      mcpModeWrite !== "0" &&
      mcpModeWrite !== "1") ||
    (mcpModeWrite === "1" && mcpMonitoringWrite !== "1") ||
    (mcpMonitoringBulk !== undefined &&
      mcpMonitoringBulk !== "0" &&
      mcpMonitoringBulk !== "1") ||
    (mcpMonitoringBulk === "1" && mcpMonitoringWrite !== "1") ||
    (mcpAdditionBulk !== undefined &&
      mcpAdditionBulk !== "0" &&
      mcpAdditionBulk !== "1") ||
    (mcpAdditionBulk === "1" && mcpAdditionWrite !== "1") ||
    (observations !== undefined &&
      observations !== "0" &&
      observations !== "1") ||
    (observations === "1" && !approvalPath) ||
    (nativeAdditions !== undefined &&
      nativeAdditions !== "0" &&
      nativeAdditions !== "1") ||
    (nativeAdditions === "1" && !approvalPath) ||
    (nativeMonitoring !== undefined &&
      nativeMonitoring !== "0" &&
      nativeMonitoring !== "1") ||
    (nativeMonitoring === "1" && !approvalPath) ||
    (nativeGroupMonitoring !== undefined &&
      nativeGroupMonitoring !== "0" &&
      nativeGroupMonitoring !== "1") ||
    (nativeGroupMonitoring === "1" &&
      (nativeMonitoring !== "1" || !approvalPath)) ||
    (nativePolicyMonitoring !== undefined &&
      nativePolicyMonitoring !== "0" &&
      nativePolicyMonitoring !== "1") ||
    (nativePolicyMonitoring === "1" &&
      (nativeMonitoring !== "1" || !approvalPath)) ||
    (nativeTargetedSearch !== undefined &&
      nativeTargetedSearch !== "0" &&
      nativeTargetedSearch !== "1") ||
    (nativeTargetedSearch === "1" && !approvalPath) ||
    (scheduler !== undefined && scheduler !== "0" && scheduler !== "1") ||
    (scheduler === "1" && (nativeTargetedSearch !== "1" || !approvalPath)) ||
    (goalScheduler !== undefined &&
      goalScheduler !== "0" &&
      goalScheduler !== "1") ||
    (goalScheduler === "1" && !approvalPath) ||
    (goalGroups !== undefined && goalGroups !== "0" && goalGroups !== "1") ||
    (goalGroups === "1" && !approvalPath) ||
    (goalSeries !== undefined && goalSeries !== "0" && goalSeries !== "1") ||
    (goalSeries === "1" && !approvalPath) ||
    (goalSeriesAggregates !== undefined &&
      goalSeriesAggregates !== "0" &&
      goalSeriesAggregates !== "1") ||
    (goalSeriesAggregates === "1" && (goalSeries !== "1" || !approvalPath)) ||
    (goalFilmRefs !== undefined &&
      goalFilmRefs !== "0" &&
      goalFilmRefs !== "1") ||
    (goalFilmRefs === "1" && !approvalPath) ||
    (goalNamedScheduler !== undefined &&
      goalNamedScheduler !== "0" &&
      goalNamedScheduler !== "1") ||
    (goalNamedScheduler === "1" &&
      (goalScheduler !== "1" ||
        !approvalPath ||
        (goalSeries !== "1" && goalFilmRefs !== "1"))) ||
    (goalSeriesAggregateScheduler !== undefined &&
      goalSeriesAggregateScheduler !== "0" &&
      goalSeriesAggregateScheduler !== "1") ||
    (goalSeriesAggregateScheduler === "1" &&
      (goalSeriesAggregates !== "1" || goalNamedScheduler !== "1")) ||
    (goalGroupScheduler !== undefined &&
      goalGroupScheduler !== "0" &&
      goalGroupScheduler !== "1") ||
    (goalGroupScheduler === "1" &&
      (goalGroups !== "1" || goalScheduler !== "1" || !approvalPath)) ||
    (nativeReleaseGrab !== undefined &&
      nativeReleaseGrab !== "0" &&
      nativeReleaseGrab !== "1") ||
    (nativeReleaseGrab === "1" && !approvalPath) ||
    ((manualId !== undefined || manualRedirect !== undefined) &&
      (mcp !== "1" ||
        typeof manualId !== "string" ||
        !/^arrpilot-manual-[A-Za-z0-9_-]{8,96}$/u.test(manualId) ||
        ![
          "https://chatgpt.com/connector_platform_oauth_redirect",
          "https://claude.ai/api/mcp/auth_callback",
        ].includes(manualRedirect ?? "")))
  )
    return null;
  if (
    approvalPath !== undefined &&
    (!approvalPath.startsWith("/") ||
      approvalPath.startsWith("//") ||
      approvalPath.endsWith("/") ||
      approvalPath.length > 4096 ||
      approvalPath !== approvalPath.trim() ||
      approvalPath.includes("\0") ||
      approvalPath.split("/").some((part) => part === ".." || part === "."))
  )
    return null;
  const logLevel = env.ARRPILOT_LOG_LEVEL ?? "info";
  if (
    !origin ||
    /\.(?:test|invalid)$/u.test(origin.hostname) ||
    review.checks.publicOrigin !== "https-origin" ||
    review.checks.trustedProxy !== "explicit-addresses" ||
    review.checks.bindAddress !== "loopback" ||
    review.checks.publishedPort !== "valid" ||
    (language !== "en" && language !== "fr") ||
    !logLevels.has(logLevel)
  )
    return null;
  const proxies = env
    .ARRPILOT_TRUST_PROXY!.split(",")
    .map((value) => value.trim());
  try {
    createTrustedProxyTransportPolicy({
      origin: origin.origin,
      proxyAddresses: proxies,
    });
  } catch {
    return null;
  }
  return Object.freeze({
    mode: "production" as const,
    origin: origin.origin,
    // Compose publishes on host loopback, or removes the publication for
    // a trusted container proxy. The in-container port is constant.
    listener: Object.freeze({ host: "0.0.0.0" as const, port: 8080 as const }),
    hostBindDeclaration: "127.0.0.1" as const,
    proxyAddresses: Object.freeze(proxies),
    language,
    logLevel,
    metricsEnabled: metricsFlag === "true",
    liveBackupEnabled: backup.enabled,
    ...(mcp === "1" ? { mcpEnabled: true as const } : {}),
    ...(mcpPreferenceWrite === "1"
      ? { mcpPreferenceWriteEnabled: true as const }
      : {}),
    ...(mcpGoalWrite === "1" ? { mcpGoalWriteEnabled: true as const } : {}),
    ...(mcpUpgradeDraft === "1"
      ? { mcpUpgradeDraftEnabled: true as const }
      : {}),
    ...(mcpTargetedSearchWrite === "1"
      ? { mcpTargetedSearchWriteEnabled: true as const }
      : {}),
    ...(mcpReleaseGrabWrite === "1"
      ? { mcpReleaseGrabWriteEnabled: true as const }
      : {}),
    ...(mcpReleaseGrabBulk === "1"
      ? { mcpReleaseGrabBulkEnabled: true as const }
      : {}),
    ...(mcpAdditionWrite === "1"
      ? { mcpAdditionWriteEnabled: true as const }
      : {}),
    ...(mcpMonitoringWrite === "1"
      ? { mcpMonitoringWriteEnabled: true as const }
      : {}),
    ...(mcpPolicyWrite === "1" ? { mcpPolicyWriteEnabled: true as const } : {}),
    ...(mcpModeWrite === "1" ? { mcpModeWriteEnabled: true as const } : {}),
    ...(mcpTargetedSearchBulk === "1"
      ? { mcpTargetedSearchBulkEnabled: true as const }
      : {}),
    ...(mcpMonitoringBulk === "1"
      ? { mcpMonitoringBulkEnabled: true as const }
      : {}),
    ...(mcpAdditionBulk === "1"
      ? { mcpAdditionBulkEnabled: true as const }
      : {}),
    ...(observations === "1" ? { observationsEnabled: true as const } : {}),
    ...(nativeAdditions === "1"
      ? { nativeAdditionsEnabled: true as const }
      : {}),
    ...(nativeMonitoring === "1"
      ? { nativeMonitoringEnabled: true as const }
      : {}),
    ...(nativeGroupMonitoring === "1"
      ? { nativeGroupMonitoringEnabled: true as const }
      : {}),
    ...(nativePolicyMonitoring === "1"
      ? { nativePolicyMonitoringEnabled: true as const }
      : {}),
    ...(scheduler === "1" ? { schedulerEnabled: true as const } : {}),
    ...(goalGroupScheduler === "1"
      ? { qualityGoalGroupSchedulerEnabled: true as const }
      : {}),
    ...(goalGroups === "1" ? { qualityGoalGroupsEnabled: true as const } : {}),
    ...(goalSeries === "1" ? { qualityGoalSeriesEnabled: true as const } : {}),
    ...(goalSeriesAggregates === "1"
      ? { qualityGoalSeriesAggregatesEnabled: true as const }
      : {}),
    ...(goalSeriesAggregateScheduler === "1"
      ? { qualityGoalSeriesAggregateSchedulerEnabled: true as const }
      : {}),
    ...(goalNamedScheduler === "1"
      ? { qualityGoalNamedSchedulerEnabled: true as const }
      : {}),
    ...(goalFilmRefs === "1"
      ? { qualityGoalFilmReferencesEnabled: true as const }
      : {}),
    ...(goalScheduler === "1"
      ? { qualityGoalSchedulerEnabled: true as const }
      : {}),
    ...(nativeTargetedSearch === "1"
      ? { nativeTargetedSearchEnabled: true as const }
      : {}),
    ...(nativeReleaseGrab === "1"
      ? { nativeReleaseGrabEnabled: true as const }
      : {}),
    releaseReady: false as const,
  });
}
