import {
  isProductionRadarrNamedReference,
  isProductionSonarrAggregateReference,
} from "./private-quality-goal-group.js";
import { createLocalMetricsReader } from "./local-metrics.js";
import {
  createLiveBackupMonitor,
  unknownLiveBackupStatus,
} from "./live-backup-monitor.js";
import { createPrivateSystemHealth } from "./private-system-health.js";
import { createProductionObservationCycle } from "./production-observation-cycle.js";
import { startSchedulerLoop } from "./scheduled-search-loop.js";
import { createScheduledSearchWorker } from "./scheduled-search-worker.js";
import { createSchedulerHealthObserver } from "./scheduled-search-health.js";
import { createSchedulerReconciliation } from "./scheduled-search-reconciliation.js";
import { createQualityGoalScheduleWorker } from "./quality-goal-schedule-worker.js";
import { createBoundedSerialOperationQueue } from "./bounded-serial-operation-queue.js";
import type { assembleProductionOAuthRuntime } from "./assemble-production-oauth-runtime.js";
import {
  customWebReadPermissions,
  projectProductionBusinessCapabilities,
  customWebOptionalReadPermissions,
  customWebRoleAllows,
  productionNativeAdditionPermissions,
  productionNativeAdditionRoleAllows,
  productionNativeMonitoringPermissions,
  productionNativeMonitoringRoleAllows,
  productionTargetedSearchPermissions,
  productionTargetedSearchRoleAllows,
  productionReleaseGrabPermissions,
  productionReleaseGrabRoleAllows,
} from "./custom-web-action-policy.js";
import {
  classifyProductionNativeAddition,
  classifyProductionNativeMonitoring,
  admitsConfiguredProductionMonitoring,
  classifyProductionTargetedSearch,
  classifyProductionScheduler,
  classifyProductionGoalSchedule,
  admitsSingletonProductionTargetedSearch,
  classifyProductionReleaseGrab,
  admitsSingletonProductionReleaseGrab,
  productionSourceSelectorsAdmitted,
} from "./production-source-action-policy.js";
import { readPrivateArrApprovalFile } from "../infrastructure/private-arr-approval-file.js";
import { Buffer } from "node:buffer";
import {
  acquireStartupDatabase,
  createPasskeyRelyingParty,
} from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { readProductionWebRuntimeConfig } from "../cli/production-web-runtime-config.js";
import { admitProductionInstallation } from "../cli/production-installation-preflight.js";
import { createLocalWebLoginRoutes } from "../http/local-web-login-routes.js";
import { loadLocalWebPreviewBundle } from "../infrastructure/local-web-preview-bundle.js";
import { createPrivateWebLogin } from "./private-web-login.js";
import {
  hasActiveWebSession,
  hasRecentNativeApprovalSession,
} from "./web-session-lifetime.js";
import { resolveWebSession } from "./resolve-web-session.js";
import { createWebInvitationEnrollment } from "./web-invitation-enrollment.js";
import { createWebInvitationRoutes } from "../http/web-invitation-routes.js";
import { createFirstFactorManagement } from "./first-factor-management.js";
import { createOwnMfaLifecycle } from "./own-mfa-lifecycle.js";
import { createWebCustomRoleAdministration } from "./web-custom-role-administration.js";
import { createWebAccountAdministration } from "./web-account-administration.js";
import { createMfaPolicyManagement } from "./mfa-policy-management.js";
import { createWebRecoveryCodeManagement } from "./web-recovery-code-management.js";
import { createWebPasskeyManagement } from "./web-passkey-management.js";
import { createWebPasswordChange } from "./web-password-change.js";
import { createWebPasswordReset } from "./web-password-reset.js";
import { createWebPasswordResetRoutes } from "../http/web-password-reset-routes.js";

type Env = Readonly<Record<string, string | undefined>>;

/** Assemble the real persisted production Web session and draft management
 * read capabilities under one verified installation lease. No listener is opened
 * here. Arr activation, remote MCP, source transport and release readiness
 * are separate prerequisites and are deliberately not supplied as fixtures. */
export async function assembleProductionWebRuntime(
  env: Env,
  signal?: AbortSignal,
  dependencies: Readonly<{
    scheduleObservations?: typeof startSchedulerLoop;
    scheduleSearches?: typeof startSchedulerLoop;
    scheduleQualityGoals?: typeof startSchedulerLoop;
    scheduleBackup?: typeof startSchedulerLoop;
    /** Internal read-transport qualification seam. Never supplied from
     * request data or environment; normal runtime uses its verified channel. */
    connectPrivateArrRead?: import("./verified-arr-status.js").VerifiedArrConnect;
    /** Internal isolated TLS test seams; not configurable by HTTP/env. */
    connectPrivateMovieAddition?: ReturnType<
      typeof import("../network/local-verified-radarr-movie-addition-channel.js").createLocalVerifiedMovieAdditionChannel
    >;
    connectPrivateSeriesAddition?: ReturnType<
      typeof import("../network/local-verified-sonarr-series-addition-channel.js").createLocalVerifiedSeriesAdditionChannel
    >;
    connectPrivateReleaseGrab?: ReturnType<
      typeof import("../network/local-verified-arr-release-grab-channel.js").createLocalVerifiedReleaseGrabChannel
    >;
    connectPrivateTargetedSearch?: ReturnType<
      typeof import("../network/local-verified-arr-command-channel.js").createLocalVerifiedTargetedSearchChannel
    >;
    connectPrivateMovieMonitoring?: ReturnType<
      typeof import("../network/local-verified-radarr-movie-monitoring-channel.js").createLocalVerifiedMovieMonitoringChannel
    >;
    connectPrivateEpisodeMonitoring?: ReturnType<
      typeof import("../network/local-verified-sonarr-episode-monitoring-channel.js").createLocalVerifiedEpisodeMonitoringChannel
    >;
    connectPrivateSeriesMonitoringPolicy?: ReturnType<
      typeof import("../network/local-verified-sonarr-series-monitoring-policy-channel.js").createLocalVerifiedSeriesMonitoringPolicyChannel
    >;
    connectPrivateSeasonMonitoringPolicy?: ReturnType<
      typeof import("../network/local-verified-sonarr-season-monitoring-policy-channel.js").createLocalVerifiedSeasonMonitoringPolicyChannel
    >;
  }> = {},
) {
  const config = readProductionWebRuntimeConfig(env);
  if (!config || signal?.aborted)
    throw new Error("Production Web declaration blocked");
  const admission = await admitProductionInstallation(env);
  if (
    !admission ||
    signal?.aborted ||
    admission.origin !== config.origin ||
    config.metricsEnabled !== !!admission.metricsAuthorize ||
    config.liveBackupEnabled !== !!admission.liveBackup
  )
    throw new Error("Production Web installation admission blocked");
  const vault = admission.createVault();
  const approvalPath = env.ARRPILOT_SOURCE_APPROVAL_FILE;
  let approval:
    Awaited<ReturnType<typeof readPrivateArrApprovalFile>> | undefined;
  if (approvalPath !== undefined) {
    const persisted = [env.ARRPILOT_DATA_PATH!, env.ARRPILOT_BACKUP_PATH!];
    if (
      persisted.some(
        (dir) => approvalPath === dir || approvalPath.startsWith(dir + "/"),
      )
    )
      throw new Error(
        "Production source approval must be separate from persisted data",
      );
    try {
      approval = await readPrivateArrApprovalFile(approvalPath, true, true);
    } catch {
      throw new Error("Production source approval blocked");
    }
  }
  const acquired =
    config.qualityGoalNamedSchedulerEnabled === true
      ? await acquireStartupDatabase(
          admission.databaseFile,
          "production",
          config.qualityGoalGroupSchedulerEnabled === true,
          {
            series: config.qualityGoalSeriesEnabled === true,
            films: config.qualityGoalFilmReferencesEnabled === true,
            ...(config.qualityGoalSeriesAggregateSchedulerEnabled === true
              ? { aggregates: true }
              : {}),
          },
        )
      : config.qualityGoalGroupSchedulerEnabled === true
        ? await acquireStartupDatabase(
            admission.databaseFile,
            "production",
            true,
          )
        : await acquireStartupDatabase(admission.databaseFile, "production");
  if (acquired.status !== "verified")
    throw new Error("Production Web database unavailable");
  const lease = acquired;
  let login: ReturnType<typeof createPrivateWebLogin> | undefined;
  let invitations: ReturnType<typeof createWebInvitationEnrollment> | undefined;
  let firstFactor: ReturnType<typeof createFirstFactorManagement> | undefined;
  let ownMfa: ReturnType<typeof createOwnMfaLifecycle> | undefined;
  let webAccountAdmin:
    ReturnType<typeof createWebAccountAdministration> | undefined;
  let customRoleAdmin:
    ReturnType<typeof createWebCustomRoleAdministration> | undefined;
  let mfaPolicy: ReturnType<typeof createMfaPolicyManagement> | undefined;
  let webRecoveryCodes:
    ReturnType<typeof createWebRecoveryCodeManagement> | undefined;
  let passkeyManager: ReturnType<typeof createWebPasskeyManagement> | undefined;
  let passwordChange: ReturnType<typeof createWebPasswordChange> | undefined;
  let passwordReset: ReturnType<typeof createWebPasswordReset> | undefined;
  let oauth:
    Awaited<ReturnType<typeof assembleProductionOAuthRuntime>> | undefined;
  let observationLoop: ReturnType<typeof startSchedulerLoop> | undefined;
  let schedulerLoop: ReturnType<typeof startSchedulerLoop> | undefined;
  let qualityGoalLoop: ReturnType<typeof startSchedulerLoop> | undefined;
  let backupMonitor: ReturnType<typeof createLiveBackupMonitor> | undefined;
  const readBackup = () =>
    backupMonitor?.read() ??
    (admission.liveBackup ? unknownLiveBackupStatus() : undefined);

  let closing: Promise<void> | undefined;
  const verifiedSessions = new Map<string, string | null>();
  const operations = createBoundedSerialOperationQueue();
  const sessionKey = (token: string) => {
    const digest = readWebSessionDigest(token);
    if (!digest) return null;
    try {
      return Buffer.from(digest).toString("hex");
    } finally {
      digest.fill(0);
    }
  };
  function close() {
    return (closing ??= (async () => {
      signal?.removeEventListener("abort", stop);
      verifiedSessions.clear();
      try {
        // Drain the independent SQLite backup lease before any teardown.
        await backupMonitor?.close();
        oauth?.close();
        await schedulerLoop?.close();
        await qualityGoalLoop?.close();
        await observationLoop?.close();
        firstFactor?.close();
        ownMfa?.close();
        webAccountAdmin?.close();
        customRoleAdmin?.close();
        mfaPolicy?.close();
        webRecoveryCodes?.close();
        passkeyManager?.close();
        passwordChange?.close();
        passwordReset?.close();
        await invitations?.close();
        await operations.close();
        await login?.close();
      } finally {
        await lease.release();
      }
    })());
  }
  function stop() {
    void close().catch(() => undefined);
  }
  async function administratorReady() {
    if (closing || signal?.aborted) return false;
    const flags = await lease.readInstallationAdmission();
    return (
      flags.database === "verified" &&
      flags.administrator === "configured" &&
      flags.secondFactor === "confirmed" &&
      (await lease.readLocalReadiness())
    );
  }
  function remember(token: string, owner: string | null = null) {
    const key = sessionKey(token);
    if (!key || closing || signal?.aborted) return false;
    verifiedSessions.delete(key);
    if (verifiedSessions.size >= 64) {
      const oldest = verifiedSessions.keys().next().value;
      if (oldest !== undefined) verifiedSessions.delete(oldest);
    }
    verifiedSessions.set(key, owner);
    return true;
  }
  function resolveAuthenticatedSession(token: string) {
    return operations.run(null, async () => {
      if (!(await administratorReady())) return null;
      const session = await resolveWebSession(token, lease.readWebSession);
      if (!session) {
        const key = sessionKey(token);
        if (key) verifiedSessions.delete(key);
        return null;
      }
      return remember(token, session.userId) ? session : null;
    });
  }
  try {
    if (!(await administratorReady()))
      throw new Error(
        "Production Web requires offline administrator and MFA setup",
      );
    const backup = admission.liveBackup;
    const timeZone = lease.settings?.timeZone;
    const backupConfig =
      backup && timeZone
        ? { ...backup, timeZone, loadVault: () => vault }
        : undefined;
    if (backup && !backupConfig)
      throw new Error("Production live backup configuration blocked");
    if (backupConfig) {
      // The durable validator additionally checks distinct directory
      // identities, tmpfs and an existing journal's owned SQLite header.
      // No archive, timer or listener is created until it succeeds.
      try {
        if (
          !(await lease.validateLiveBackup({
            archives: backupConfig.archives,
            scratch: backupConfig.scratch,
            journal: backupConfig.journal,
            timeZone: backupConfig.timeZone,
            retention: backupConfig.retention,
          }))
        )
          throw Error("Invalid backup storage");
      } catch {
        throw new Error("Production live backup configuration blocked");
      }
    }
    const page = await loadLocalWebPreviewBundle();
    if (page.html.split("data-packaged-preview>").length !== 2)
      throw new Error("Production Web bundle admission blocked");
    login = createPrivateWebLogin(lease, vault.open, {}, vault);
    const credentials = login;
    invitations = createWebInvitationEnrollment(lease, vault, (operation) =>
      operations.run(null, async () =>
        (await administratorReady()) ? operation() : null,
      ),
    );
    const invitationHandler = createWebInvitationRoutes(
      {
        origin: config.origin,
        proxyAddresses: config.proxyAddresses,
        cookieBindingKey: admission.browserCookieKey(),
      },
      invitations,
    );

    const rp = await createPasskeyRelyingParty(config.origin);
    firstFactor = createFirstFactorManagement(lease, vault, (operation) =>
      operations.run(null, async () =>
        (await administratorReady()) ? operation() : null,
      ),
    );
    ownMfa = createOwnMfaLifecycle(lease, vault.open, (operation) =>
      operations.run(null, async () =>
        (await administratorReady()) ? operation() : null,
      ),
    );
    webAccountAdmin = createWebAccountAdministration(
      lease,
      vault.open,
      (operation) =>
        operations.run(null, async () =>
          (await administratorReady()) ? operation() : null,
        ),
    );
    customRoleAdmin = createWebCustomRoleAdministration(
      lease,
      vault.open,
      (operation) =>
        operations.run(null, async () =>
          (await administratorReady()) ? operation() : null,
        ),
    );
    mfaPolicy = createMfaPolicyManagement(lease, vault.open, (operation) =>
      operations.run(null, async () =>
        (await administratorReady()) ? operation() : null,
      ),
    );
    webRecoveryCodes = createWebRecoveryCodeManagement(
      lease,
      vault.open,
      (operation) =>
        operations.run(null, async () =>
          (await administratorReady()) ? operation() : null,
        ),
    );
    passkeyManager = createWebPasskeyManagement(
      lease,
      vault.open,
      rp,
      (operation) =>
        operations.run(null, async () =>
          (await administratorReady()) ? operation() : null,
        ),
    );
    passwordChange = createWebPasswordChange(lease, vault.open, (operation) =>
      operations.run(null, async () =>
        (await administratorReady()) ? operation() : null,
      ),
    );
    passwordReset = createWebPasswordReset(lease, vault.open, (operation) =>
      operations.run(null, async () =>
        (await administratorReady()) ? operation() : null,
      ),
    );
    const passwordResetHandler = createWebPasswordResetRoutes(
      {
        origin: config.origin,
        proxyAddresses: config.proxyAddresses,
      },
      passwordReset,
    );
    const pins = approval;
    const activeConnections = pins
      ? await (async () => {
          const { createActiveArrConnections } =
            await import("./active-arr-connection.js");
          const service = createActiveArrConnections({
            approval: pins,
            productionPlainHttpRead: true,
            productionSingleFilmGoals: true,
            productionMultiFilmGoals: config.qualityGoalGroupsEnabled === true,
            productionSeriesGoals: config.qualityGoalSeriesEnabled === true,
            productionSeriesAggregateGoals:
              config.qualityGoalSeriesAggregatesEnabled === true,
            productionSeriesAggregateGoalSchedules:
              config.qualityGoalSeriesAggregateSchedulerEnabled === true,
            productionNamedFilmGoals:
              config.qualityGoalFilmReferencesEnabled === true,
            productionNamedGoalSchedules:
              config.qualityGoalNamedSchedulerEnabled === true,
            productionMultiFilmGoalSchedules:
              config.qualityGoalGroupSchedulerEnabled === true,
            productionStoredObservationProof: true,
            productionMetadataReviews: true,
            productionReleaseReviews: true,
            productionNativeAdditions: config.nativeAdditionsEnabled === true,
            productionNativeMonitoring: config.nativeMonitoringEnabled === true,
            productionNativeGroupMonitoring:
              config.nativeGroupMonitoringEnabled === true,
            productionNativePolicyMonitoring:
              config.nativePolicyMonitoringEnabled === true,
            productionTargetedSearch:
              config.nativeTargetedSearchEnabled === true,
            schedulerAvailable: () => schedulerLoop !== undefined && !closing,
            qualityGoalSchedulerAvailable: () =>
              qualityGoalLoop?.available() === true && !closing,
            productionNativeReleaseGrab:
              config.nativeReleaseGrabEnabled === true,
            ...(config.nativeReleaseGrabEnabled === true
              ? {
                  releaseGrabQualified: () => true,
                  releaseGrabFingerprints: vault.releaseEvidenceFingerprints,
                  ...(dependencies.connectPrivateReleaseGrab
                    ? {
                        releaseGrabConnect:
                          dependencies.connectPrivateReleaseGrab,
                      }
                    : {}),
                }
              : {}),

            ...(dependencies.connectPrivateTargetedSearch
              ? { commandConnect: dependencies.connectPrivateTargetedSearch }
              : {}),
            ...(dependencies.connectPrivateMovieMonitoring
              ? {
                  movieMonitorConnect:
                    dependencies.connectPrivateMovieMonitoring,
                }
              : {}),
            ...(dependencies.connectPrivateEpisodeMonitoring
              ? { monitorConnect: dependencies.connectPrivateEpisodeMonitoring }
              : {}),
            ...(dependencies.connectPrivateSeriesMonitoringPolicy
              ? {
                  seriesPolicyConnect:
                    dependencies.connectPrivateSeriesMonitoringPolicy,
                }
              : {}),
            ...(dependencies.connectPrivateSeasonMonitoringPolicy
              ? {
                  seasonPolicyConnect:
                    dependencies.connectPrivateSeasonMonitoringPolicy,
                }
              : {}),
            ...(dependencies.connectPrivateArrRead
              ? { connect: dependencies.connectPrivateArrRead }
              : {}),
            ...(dependencies.connectPrivateMovieAddition
              ? { movieConnect: dependencies.connectPrivateMovieAddition }
              : {}),
            ...(dependencies.connectPrivateSeriesAddition
              ? { seriesConnect: dependencies.connectPrivateSeriesAddition }
              : {}),
            store: {
              ...lease,
              // The Web administrator view must observe the same production
              // pseudonymous callbacks as the separately scoped MCP reader,
              // never the legacy local-fixture aggregate.
              readLocalMcpStatistics: (actor, digest, days) =>
                lease.readLocalMcpStatistics(actor, digest, days, "production"),
              async listActiveArrSources(actor) {
                const rows = await lease.listActiveArrSources(actor);
                return rows === null
                  ? null
                  : rows.filter((row) => pins.find(row.id) !== null);
              },
            },
            openEnvelope: vault.open,
          });
          const minimizeList = (result: Awaited<ReturnType<typeof service>>) =>
            result.state === "lists-read" && result.result.state === "visible"
              ? { ...result, result: { ...result.result, recipients: [] } }
              : result;
          const guarded: typeof service = async (
            actor,
            token,
            scope,
            input,
            permission,
          ) => {
            if (
              !productionSourceSelectorsAdmitted(
                input,
                (id) => pins.find(id) !== null,
                config.qualityGoalGroupsEnabled === true,
                config.qualityGoalSeriesEnabled === true,
                config.qualityGoalFilmReferencesEnabled === true,
                config.qualityGoalSeriesAggregatesEnabled === true,
              )
            )
              return { state: "not-approved" } as const;
            const digest = readWebSessionDigest(token);
            if (!digest) return { state: "denied" } as const;
            try {
              const identity = await lease.readWebBusinessRoleProof(
                actor,
                digest,
              );
              if (
                !identity ||
                permission.signal.aborted ||
                !(await permission.stillSignedIn())
              )
                return { state: "denied" } as const;
              const namedGoalReference =
                input.action === "quality-goal-preview-group"
                  ? input.query
                  : input.action === "quality-goal-create"
                    ? input.query.group
                    : undefined;
              if (namedGoalReference) {
                const pin =
                  (namedGoalReference.kind === "sonarr-series" &&
                    config.qualityGoalSeriesEnabled) ||
                  (isProductionSonarrAggregateReference(namedGoalReference) &&
                    config.qualityGoalSeriesAggregatesEnabled &&
                    config.qualityGoalSeriesEnabled) ||
                  (isProductionRadarrNamedReference(namedGoalReference) &&
                    config.qualityGoalFilmReferencesEnabled)
                    ? pins.find(namedGoalReference.source)
                    : null;
                if (
                  identity.kind !== "builtin" ||
                  !["administrator", "user"].includes(identity.roleKey) ||
                  !pin ||
                  pin.allowPlainHttp === true ||
                  !pin.baseUrl.startsWith("https://")
                )
                  return { state: "denied" } as const;
              }
              const nativeAddition = classifyProductionNativeAddition(input);
              const nativeMonitoring =
                classifyProductionNativeMonitoring(input);
              const nativeTargeted = classifyProductionTargetedSearch(input);
              const nativeGrab = classifyProductionReleaseGrab(input);
              if (classifyProductionGoalSchedule(input)) {
                if (
                  !config.qualityGoalSchedulerEnabled ||
                  !qualityGoalLoop ||
                  closing ||
                  identity.kind !== "builtin" ||
                  !["administrator", "user"].includes(identity.roleKey) ||
                  !productionSourceSelectorsAdmitted(input, (id) => {
                    const pin = pins.find(id);
                    return (
                      !!pin &&
                      pin.allowPlainHttp !== true &&
                      pin.baseUrl.startsWith("https://")
                    );
                  })
                )
                  return { state: "denied" } as const;
                return await service(actor, token, scope, input, {
                  ...permission,
                  ...(config.qualityGoalGroupSchedulerEnabled === true
                    ? { productionGroupGoals: true as const }
                    : {}),
                  ...(config.qualityGoalNamedSchedulerEnabled === true
                    ? {
                        productionNamedGoalSchedules: true as const,
                        ...(config.qualityGoalSeriesAggregateSchedulerEnabled ===
                          true &&
                        config.qualityGoalSeriesAggregatesEnabled === true
                          ? {
                              productionSeriesAggregateGoals: true as const,
                              productionSeriesAggregateGoalSchedules:
                                true as const,
                            }
                          : {}),
                        ...(config.qualityGoalSeriesEnabled === true
                          ? { productionSeriesGoals: true as const }
                          : {}),
                        ...(config.qualityGoalFilmReferencesEnabled === true
                          ? { productionNamedFilmGoals: true as const }
                          : {}),
                      }
                    : {}),
                });
              }
              if (classifyProductionScheduler(input)) {
                const source = "draftId" in input ? input.draftId : null;
                const pin = source ? pins.find(source) : null;
                if (
                  !config.schedulerEnabled ||
                  !schedulerLoop ||
                  closing ||
                  identity.kind !== "builtin" ||
                  identity.roleKey !== "administrator" ||
                  !pin ||
                  pin.allowPlainHttp === true ||
                  !pin.baseUrl.startsWith("https://")
                )
                  return { state: "denied" } as const;
                // A recurring production command is a separate sensitive
                // authorization, so it requires the same recent MFA Web
                // session as native access grants, at both review and confirm.
                if (
                  input.action === "scheduled-rule-prepare" ||
                  input.action === "scheduled-rule-confirm"
                ) {
                  const recent = async () => {
                    if (
                      permission.signal.aborted ||
                      !(await permission.stillSignedIn())
                    )
                      return false;
                    const session = await lease.readWebSession(digest);
                    return (
                      !!session &&
                      session.userId === actor &&
                      hasRecentNativeApprovalSession(
                        session,
                        BigInt(Date.now()),
                      ) &&
                      !permission.signal.aborted
                    );
                  };
                  if (!(await recent())) return { state: "denied" } as const;
                  // Keep the digest live until the asynchronous reviewed
                  // operation has finished its repeated authorization checks.
                  return await service(actor, token, scope, input, {
                    ...permission,
                    stillSignedIn: recent,
                  });
                }
                return service(actor, token, scope, input, permission);
              }
              if (
                nativeAddition ||
                nativeMonitoring ||
                nativeTargeted ||
                nativeGrab
              ) {
                const source = "draftId" in input ? input.draftId : null;
                const pin = source ? pins.find(source) : null;
                if (
                  (nativeAddition
                    ? !config.nativeAdditionsEnabled ||
                      !productionNativeAdditionRoleAllows(identity, input)
                    : nativeMonitoring
                      ? !config.nativeMonitoringEnabled ||
                        !productionNativeMonitoringRoleAllows(
                          identity,
                          input,
                        ) ||
                        !admitsConfiguredProductionMonitoring(
                          input,
                          config.nativeGroupMonitoringEnabled === true,
                          config.nativePolicyMonitoringEnabled === true,
                        )
                      : nativeTargeted
                        ? !config.nativeTargetedSearchEnabled ||
                          !productionTargetedSearchRoleAllows(
                            identity,
                            input,
                          ) ||
                          !admitsSingletonProductionTargetedSearch(input)
                        : !config.nativeReleaseGrabEnabled ||
                          !productionReleaseGrabRoleAllows(identity, input) ||
                          !admitsSingletonProductionReleaseGrab(input)) ||
                  !pin ||
                  pin.allowPlainHttp === true ||
                  !pin.baseUrl.startsWith("https://")
                )
                  return { state: "denied" } as const;
              }
              if (identity.kind === "builtin") {
                if (
                  identity.roleKey === "observer" &&
                  input.action === "preference-save"
                )
                  return { state: "denied" } as const;
                // Source-specific native approval is a sensitive administration
                // action. Require a recent authenticated admin session; the
                // actual ledger separately requires live MFA and atomically
                // checks the activation/epoch. Revocation is never delayed.
                if (
                  (nativeAddition?.administration ||
                    nativeMonitoring?.administration ||
                    nativeTargeted?.administration ||
                    nativeGrab?.administration) &&
                  "enable" in input &&
                  input.enable === true
                ) {
                  const recent = async () => {
                    if (
                      permission.signal.aborted ||
                      !(await permission.stillSignedIn())
                    )
                      return false;
                    const session = await lease.readWebSession(digest),
                      now = BigInt(Date.now());
                    return (
                      !!session &&
                      session.userId === actor &&
                      hasRecentNativeApprovalSession(session, now) &&
                      !permission.signal.aborted
                    );
                  };
                  if (!(await recent())) return { state: "denied" } as const;
                  return minimizeList(
                    await service(actor, token, scope, input, {
                      ...permission,
                      stillSignedIn: recent,
                    }),
                  );
                }
                return minimizeList(
                  await service(actor, token, scope, input, {
                    ...permission,
                    ...(config.qualityGoalGroupsEnabled === true &&
                    ["administrator", "user"].includes(identity.roleKey)
                      ? { productionGroupGoals: true as const }
                      : {}),
                    ...(config.qualityGoalSeriesEnabled === true &&
                    ["administrator", "user"].includes(identity.roleKey)
                      ? { productionSeriesGoals: true as const }
                      : {}),
                    ...(config.qualityGoalSeriesAggregatesEnabled === true &&
                    ["administrator", "user"].includes(identity.roleKey)
                      ? { productionSeriesAggregateGoals: true as const }
                      : {}),
                    ...(config.qualityGoalFilmReferencesEnabled === true &&
                    ["administrator", "user"].includes(identity.roleKey)
                      ? { productionNamedFilmGoals: true as const }
                      : {}),
                  }),
                );
              }
              const base = nativeAddition
                ? productionNativeAdditionPermissions(input)
                : nativeMonitoring
                  ? productionNativeMonitoringPermissions(input)
                  : nativeTargeted
                    ? productionTargetedSearchPermissions(input)
                    : nativeGrab
                      ? productionReleaseGrabPermissions(input)
                      : customWebReadPermissions(input);
              const required = base
                ? [
                    ...new Set([
                      ...base,
                      ...customWebOptionalReadPermissions(
                        input,
                        identity.permissions,
                      ),
                    ]),
                  ]
                : null;
              if (
                !required ||
                !customWebRoleAllows(identity.permissions, required)
              )
                return { state: "denied" } as const;
              const visible = await lease.listActiveArrSources(actor);
              const visibleIds = new Set(visible?.map((row) => row.id) ?? []);
              if (
                visible === null ||
                !productionSourceSelectorsAdmitted(
                  input,
                  (id) => pins.find(id) !== null && visibleIds.has(id),
                ) ||
                !(await permission.stillSignedIn())
              )
                return { state: "denied" } as const;
              const result = await service(actor, token, scope, input, {
                ...permission,
                customRead: {
                  sessionDigest: digest,
                  roleKey: identity.roleKey,
                  roleRevision: identity.roleRevision,
                  assignmentRevision: identity.assignmentRevision,
                  permissions: required,
                },
              });
              if (
                result.state === "listed" ||
                result.state === "source-diagnostics" ||
                result.state === "source-incidents"
              ) {
                const resultSourceIds =
                  result.state === "listed"
                    ? result.items.map((item) => item.id)
                    : [result.result.source];
                const liveIdentity = await lease.readWebBusinessRoleProof(
                  actor,
                  digest,
                );
                const liveSources = await lease.listActiveArrSources(actor);
                if (
                  liveIdentity?.kind !== "custom" ||
                  liveIdentity.roleKey !== identity.roleKey ||
                  liveIdentity.roleRevision !== identity.roleRevision ||
                  liveIdentity.assignmentRevision !==
                    identity.assignmentRevision ||
                  !liveSources ||
                  resultSourceIds.some(
                    (id) => !liveSources.some((source) => source.id === id),
                  ) ||
                  !(await permission.stillSignedIn())
                )
                  return { state: "denied" } as const;
              }
              return minimizeList(result);
            } finally {
              digest.fill(0);
            }
          };
          return guarded;
        })()
      : undefined;
    // Session revalidation itself uses the serial installation queue.
    // Queue only the SQLite read, never the outer revalidating operation.
    const systemHealth = createPrivateSystemHealth(
      {
        readLocalSystemHealth: (actor, digest) =>
          operations.run(null, () =>
            lease.readLocalSystemHealth(actor, digest),
          ),
      },
      {
        scheduler: () => schedulerLoop?.snapshot(),
        collector: () => observationLoop?.snapshot(),
        mcpAvailable: () => oauth !== undefined && !closing && !signal?.aborted,
        backup: readBackup,
      },
    );
    if (config.mcpEnabled) {
      if (!approval)
        throw new Error("Production OAuth requires explicit source approval");
      const { assembleProductionOAuthRuntime } =
        await import("./assemble-production-oauth-runtime.js");
      oauth = await assembleProductionOAuthRuntime({
        admission,
        lease,
        approval,
        vault,
        resolveSession: resolveAuthenticatedSession,
        enablePreferenceWrite: config.mcpPreferenceWriteEnabled === true,
        enableGoalWrite: config.mcpGoalWriteEnabled === true,
        enableUpgradeDraft: config.mcpUpgradeDraftEnabled === true,
        enableMonitoringWrite: config.mcpMonitoringWriteEnabled === true,
        enableAdditionWrite: config.mcpAdditionWriteEnabled === true,
        enableTargetedSearchWrite:
          config.mcpTargetedSearchWriteEnabled === true,
        enableReleaseGrabWrite: config.mcpReleaseGrabWriteEnabled === true,
        enableMonitoringBulk: config.mcpMonitoringBulkEnabled === true,
        enableAdditionBulk: config.mcpAdditionBulkEnabled === true,
        enablePolicyWrite: config.mcpPolicyWriteEnabled === true,
        enableModeWrite: config.mcpModeWriteEnabled === true,
        enableTargetedSearchBulk: config.mcpTargetedSearchBulkEnabled === true,
        enableReleaseGrabBulk: config.mcpReleaseGrabBulkEnabled === true,
        projectGlobalSystemHealth: systemHealth.projectAuthorizedSnapshot,
        ...(dependencies.connectPrivateTargetedSearch
          ? { nativeTargetedConnect: dependencies.connectPrivateTargetedSearch }
          : {}),
        ...(dependencies.connectPrivateReleaseGrab
          ? { nativeReleaseGrabConnect: dependencies.connectPrivateReleaseGrab }
          : {}),
        ...(dependencies.connectPrivateMovieAddition
          ? {
              nativeMovieAdditionConnect:
                dependencies.connectPrivateMovieAddition,
            }
          : {}),
        ...(dependencies.connectPrivateSeriesAddition
          ? {
              nativeSeriesAdditionConnect:
                dependencies.connectPrivateSeriesAddition,
            }
          : {}),
        ...(dependencies.connectPrivateMovieMonitoring
          ? { nativeMovieConnect: dependencies.connectPrivateMovieMonitoring }
          : {}),
        ...(dependencies.connectPrivateEpisodeMonitoring
          ? {
              nativeEpisodeConnect:
                dependencies.connectPrivateEpisodeMonitoring,
            }
          : {}),
        ...(dependencies.connectPrivateSeriesMonitoringPolicy
          ? {
              nativeSeriesPolicyConnect:
                dependencies.connectPrivateSeriesMonitoringPolicy,
            }
          : {}),
        ...(dependencies.connectPrivateSeasonMonitoringPolicy
          ? {
              nativeSeasonPolicyConnect:
                dependencies.connectPrivateSeasonMonitoringPolicy,
            }
          : {}),
        ...(dependencies.connectPrivateArrRead
          ? { nativeReadConnect: dependencies.connectPrivateArrRead }
          : {}),
        ...(env.ARRPILOT_OAUTH_MANUAL_CLIENT_ID &&
        env.ARRPILOT_OAUTH_MANUAL_REDIRECT_URI
          ? {
              manualClient: {
                id: env.ARRPILOT_OAUTH_MANUAL_CLIENT_ID,
                redirectUri: env.ARRPILOT_OAUTH_MANUAL_REDIRECT_URI,
              },
            }
          : {}),
      });
    }
    // A scrape is an operator-only read of the already persisted aggregate.
    // Never call Arr, open a scheduler, claim readiness or queue unlimited
    // scrape work on the startup lease.
    let metricsRunning = false;
    const metricsReader = admission.metricsAuthorize
      ? createLocalMetricsReader(
          {
            readLocalMetricsAggregate: () =>
              lease.readLocalMetricsAggregate("production"),
          },
          {
            scheduler: () => schedulerLoop?.snapshot(),
            collector: () => observationLoop?.snapshot(),
            backup: readBackup,
          },
        )
      : undefined;
    const webHandler = createLocalWebLoginRoutes({
      privateSystemHealth: systemHealth,
      ...(admission.metricsAuthorize && metricsReader
        ? {
            privateMetrics: {
              authorize: admission.metricsAuthorize,
              read: async () => {
                if (closing || signal?.aborted || metricsRunning) return null;
                metricsRunning = true;
                try {
                  const result = await metricsReader();
                  return closing || signal?.aborted ? null : result;
                } finally {
                  metricsRunning = false;
                }
              },
            },
          }
        : {}),

      port: config.listener.port,
      trustedEdge: {
        origin: config.origin,
        proxyAddresses: config.proxyAddresses,
        cookieBindingKey: admission.browserCookieKey(),
      },
      // A working authenticated draft UI is not a ready production MCP service.
      privateReadiness: async () => false,
      ...(oauth ? { productionOAuthLoginNavigation: true as const } : {}),
      readAccountSecurityNotifications: (actor, digest) =>
        operations.run(null, () =>
          lease.readAccountSecurityNotifications(actor, digest),
        ),
      ownMfaLifecycle: {
        read: (actor, digest) =>
          operations.run(null, () => lease.readOwnMfaView(actor, digest)),
        begin: (...args) => firstFactor!.begin(...args),
        confirm: async (...args) => {
          const committed = await firstFactor!.confirm(...args);
          if (committed) verifiedSessions.clear();
          return committed;
        },
        cancel: (...args) => firstFactor!.cancel(...args),
        remove: async (...args) => {
          const committed = await ownMfa!.remove(...args);
          if (committed) verifiedSessions.clear();
          return committed;
        },
        changePassword: async (...args) => {
          const committed = await ownMfa!.changePassword(...args);
          if (committed) verifiedSessions.clear();
          return committed;
        },
      },
      webAccountAdministration: {
        read: (actor, digest) =>
          operations.run(null, () =>
            lease.readWebAdminInvitations(actor, digest),
          ),
        mutate: async (...args) => {
          const result = await webAccountAdmin!.mutate(...args);
          if (result?.kind === "disabled") verifiedSessions.clear();
          return result;
        },
      },
      webCustomRoleAdministration: {
        read: (actor, digest, page) =>
          operations.run(null, () =>
            lease.readWebRoleAdministrationSnapshot(actor, digest, page),
          ),
        mutate: async (...args) => {
          const result = await customRoleAdmin!.mutate(...args);
          if (
            result?.kind === "updated" ||
            result?.kind === "assigned" ||
            result?.kind === "disabled"
          )
            verifiedSessions.clear();
          return result;
        },
      },
      mfaPolicyManagement: {
        read: (actor, digest) =>
          operations.run(null, () =>
            lease.readOwnAdminMfaPolicy(actor, digest),
          ),
        change: async (
          peer,
          actor,
          digest,
          next,
          revision,
          password,
          code,
          confirmed,
          signal,
        ) => {
          const result = await mfaPolicy!.change(
            peer,
            actor,
            digest,
            next,
            revision,
            password,
            code,
            confirmed,
            signal,
          );
          if (result) verifiedSessions.clear(); // policy changed; reload every hint
          return result;
        },
      },
      webRecoveryCodeManagement: {
        count: (actor, digest) =>
          operations.run(null, () =>
            lease.countOwnWebRecoveryCodes(actor, digest),
          ),
        generate: (...args) => webRecoveryCodes!.generate(...args),
      },
      passkeyManagement: {
        list: (actor, digest) =>
          operations.run(null, () => lease.listOwnWebPasskeys(actor, digest)),
        begin: (...args) => passkeyManager!.begin(...args),
        cancel: (...args) => passkeyManager!.cancel(...args),
        complete: async (peer, actor, digest, token, response, signal) => {
          const accepted = await passkeyManager!.complete(
            peer,
            actor,
            digest,
            token,
            response,
            signal,
          );
          if (accepted)
            for (const [key, owner] of verifiedSessions)
              if (owner === actor || owner === null)
                verifiedSessions.delete(key);
          return accepted;
        },
        revoke: async (peer, actor, digest, id, password, code, signal) => {
          const accepted = await passkeyManager!.revoke(
            peer,
            actor,
            digest,
            id,
            password,
            code,
            signal,
          );
          if (accepted)
            for (const [key, owner] of verifiedSessions)
              if (owner === actor || owner === null)
                verifiedSessions.delete(key);
          return accepted;
        },
      },
      changeOwnWebPassword: async (
        peer,
        actor,
        digest,
        current,
        next,
        repeat,
        code,
        signal,
      ) => {
        const changed = await passwordChange!.change(
          peer,
          actor,
          digest,
          current,
          next,
          repeat,
          code,
          signal,
        );
        if (changed)
          for (const [key, owner] of verifiedSessions)
            if (owner === actor || owner === null) verifiedSessions.delete(key);
        return changed;
      },
      readSessionCookieLifetime: (token) =>
        operations.run(null, async () => {
          if (!(await administratorReady())) return null;
          const digest = readWebSessionDigest(token);
          if (!digest) return null;
          try {
            const state = await lease.readWebSession(digest);
            const time = Date.now();
            if (
              !state ||
              !Number.isSafeInteger(time) ||
              !hasActiveWebSession(state, BigInt(time))
            )
              return null;
            const remaining = Number(
              (state.absoluteExpiresAtMs - BigInt(time)) / 1000n,
            );
            return remaining > 0 && remaining <= 30 * 86400 ? remaining : null;
          } finally {
            digest.fill(0);
          }
        }),
      touchLocalWebSession: (actor, digest) =>
        operations.run(false, () => lease.touchLocalWebSession(actor, digest)),
      readLocalWebSessions: (actor, digest, page) =>
        operations.run(null, () =>
          lease.readLocalWebSessions(actor, digest, page),
        ),
      revokeLocalWebSessions: (actor, digest, target) =>
        operations.run(null, async () => {
          const result = await lease.revokeLocalWebSessions(
            actor,
            digest,
            target,
          );
          // Invalidate only this owner's hints (and still-unresolved login hints).
          // Other accounts' established admission hints are not affected.
          if (result && result.changed > 0)
            for (const [key, owner] of verifiedSessions)
              if (owner === actor || owner === null)
                verifiedSessions.delete(key);
          return result;
        }),
      readLocalAccountDirectory: (actor, digest, page) =>
        operations.run(null, () =>
          lease.readLocalAccountDirectory(actor, digest, page),
        ),
      login: {
        beginBrowser: (input) =>
          operations.run(null, async () =>
            (await administratorReady())
              ? credentials.beginBrowser(input)
              : null,
          ),
        cancelBrowser: (challenge) =>
          operations.run<void>(undefined, async () => {
            await credentials.cancelBrowser(challenge);
          }),
        completeBrowser: (peer, challenge, code) =>
          operations.run(null, async () => {
            if (!(await administratorReady())) return null;
            const session = await credentials.completeBrowser(
              peer,
              challenge,
              code,
            );
            return session && remember(session.token) ? session : null;
          }),
        beginPasskeyBrowser: (peer, challenge) =>
          operations.run(null, async () =>
            (await administratorReady())
              ? credentials.beginPasskeyBrowser(peer, challenge, rp)
              : null,
          ),
        completePasskeyBrowser: (peer, challenge, response) =>
          operations.run(null, async () => {
            if (!(await administratorReady())) return null;
            const session = await credentials.completePasskeyBrowser(
              peer,
              challenge,
              response,
            );
            return session && remember(session.token) ? session : null;
          }),
        beginFirstFactorBrowser: (peer, challenge) =>
          operations.run(null, async () =>
            (await administratorReady())
              ? credentials.beginFirstFactorBrowser(peer, challenge)
              : null,
          ),
        confirmFirstFactorBrowser: async (peer, challenge, code) => {
          const committed = await operations.run(false, async () =>
            (await administratorReady())
              ? credentials.confirmFirstFactorBrowser(peer, challenge, code)
              : false,
          );
          if (committed) verifiedSessions.clear();
          return committed;
        },
        completePasswordOnlyBrowser: (peer, challenge) =>
          operations.run(null, async () => {
            if (!(await administratorReady())) return null;
            const session = await credentials.completePasswordOnlyBrowser(
              peer,
              challenge,
            );
            return session && remember(session.token) ? session : null;
          }),
        completeRecoveryBrowser: (peer, challenge, code) =>
          operations.run(null, async () => {
            if (!(await administratorReady())) return null;
            const session = await credentials.completeRecoveryBrowser(
              peer,
              challenge,
              code,
            );
            return session && remember(session.token) ? session : null;
          }),
      },
      isSessionIssued(token) {
        const key = sessionKey(token);
        return !closing && key !== null && verifiedSessions.has(key);
      },
      resolveSession: resolveAuthenticatedSession,
      revokeSession(token, actor) {
        return operations.run(false, async () => {
          const digest = readWebSessionDigest(token);
          if (!digest) return false;
          try {
            const revoked = await lease.revokeOwnWebSession(actor, digest);
            if (revoked) {
              const key = sessionKey(token);
              if (key) verifiedSessions.delete(key);
            }
            return revoked;
          } finally {
            digest.fill(0);
          }
        });
      },
      page: {
        ...page,
        html: page.html.replace(
          "data-packaged-preview>",
          "data-packaged-preview data-private-account-security data-private-web-sessions data-private-web-session-activity data-private-web-password-change data-private-web-passkeys data-private-web-recovery-codes data-private-admin-mfa-policy data-private-own-mfa data-private-account-directory data-private-custom-role-admin data-private-source-setup data-private-business-context data-private-system-health" +
            (oauth ? " data-production-oauth-grants" : "") +
            ">",
        ),
      },
      privateSourceSetup: true,
      productionNativeAdditions: config.nativeAdditionsEnabled === true,
      productionNativeMonitoring: config.nativeMonitoringEnabled === true,
      productionNativeGroupMonitoring:
        config.nativeGroupMonitoringEnabled === true,
      productionNativePolicyMonitoring:
        config.nativePolicyMonitoringEnabled === true,
      productionTargetedSearch: config.nativeTargetedSearchEnabled === true,
      productionScheduler: config.schedulerEnabled === true,
      productionQualityGoalScheduler:
        config.qualityGoalSchedulerEnabled === true,
      productionQualityGoalSeries: config.qualityGoalSeriesEnabled === true,
      productionQualityGoalFilmReferences:
        config.qualityGoalFilmReferencesEnabled === true,
      productionNativeReleaseGrab: config.nativeReleaseGrabEnabled === true,
      async readBusinessCapabilities(actor, digest) {
        const identity = await lease.readWebBusinessRoleProof(actor, digest);
        return identity
          ? projectProductionBusinessCapabilities(
              identity,
              pins !== undefined,
              config.nativeAdditionsEnabled === true,
              config.nativeMonitoringEnabled === true,
              config.nativeTargetedSearchEnabled === true,
              config.nativeReleaseGrabEnabled === true,
              config.nativeGroupMonitoringEnabled === true,
              config.nativePolicyMonitoringEnabled === true,
              config.schedulerEnabled === true,
              config.qualityGoalSchedulerEnabled === true,
              config.qualityGoalGroupsEnabled === true,
              config.qualityGoalGroupSchedulerEnabled === true,
              config.qualityGoalSeriesEnabled === true,
              config.qualityGoalFilmReferencesEnabled === true,
              config.qualityGoalNamedSchedulerEnabled === true,
              config.qualityGoalSeriesAggregatesEnabled === true,
              config.qualityGoalSeriesAggregateSchedulerEnabled === true,
            )
          : null;
      },
      ...(activeConnections === undefined ? {} : { activeConnections }),
      drafts: {
        list(actor) {
          return operations.run(null, async () => {
            const result = await lease.listArrDrafts(actor);
            return result === null
              ? null
              : {
                  truncated: result.truncated,
                  items: result.items.map(
                    ({ id, kind, name, state, baseUrl, hasApiKey }) => ({
                      id,
                      kind,
                      name,
                      state,
                      baseUrl,
                      hasApiKey,
                    }),
                  ),
                };
          });
        },
        // The unbound legacy path is never used in trusted-edge mode.
        create: async () => null,
        createBound(actor, input, digest) {
          return operations.run(null, async () =>
            (await administratorReady())
              ? lease.createAuthenticatedArrDraft(actor, input, vault, digest)
              : null,
          );
        },
      },
    });
    if (config.schedulerEnabled) {
      if (
        !approval ||
        !config.nativeTargetedSearchEnabled ||
        closing ||
        signal?.aborted
      )
        throw new Error(
          "Production scheduler requires explicit search and source approval",
        );
      const sourceApproval = approval;
      const find = (id: string) => {
        const pin = sourceApproval.find(id);
        return pin &&
          pin.allowPlainHttp !== true &&
          pin.baseUrl.startsWith("https://")
          ? pin
          : null;
      };
      const schedulerApproval = Object.freeze({
        find,
        admit: (...args: Parameters<typeof sourceApproval.admit>) =>
          find(args[0]) ? sourceApproval.admit(...args) : null,
      });
      const options = {
        store: lease,
        approval: schedulerApproval,
        openEnvelope: vault.open,
        ...(dependencies.connectPrivateArrRead
          ? { connect: dependencies.connectPrivateArrRead }
          : {}),
      };
      const worker = createScheduledSearchWorker({
        ...options,
        observeHealth: createSchedulerHealthObserver(options),
        ...(dependencies.connectPrivateTargetedSearch
          ? { commandConnect: dependencies.connectPrivateTargetedSearch }
          : {}),
      });
      const reconcile = createSchedulerReconciliation(options);
      schedulerLoop = (dependencies.scheduleSearches ?? startSchedulerLoop)(
        async (cycleSignal) => {
          if (cycleSignal.aborted || !(await administratorReady())) return;
          await reconcile(cycleSignal);
          if (!cycleSignal.aborted && (await administratorReady()))
            await worker(cycleSignal);
        },
        60_000,
      );
    }
    if (config.qualityGoalSchedulerEnabled) {
      if (!approval || closing || signal?.aborted)
        throw new Error(
          "Production quality goal scheduler requires explicit source approval",
        );
      const sourceApproval = approval;
      const find = (id: string) => {
        const pin = sourceApproval.find(id);
        return pin &&
          pin.allowPlainHttp !== true &&
          pin.baseUrl.startsWith("https://")
          ? pin
          : null;
      };
      const goalApproval = Object.freeze({
        find,
        admit: (...args: Parameters<typeof sourceApproval.admit>) =>
          find(args[0]) ? sourceApproval.admit(...args) : null,
      });
      const cycle = createQualityGoalScheduleWorker({
        store: lease,
        approval: goalApproval,
        openEnvelope: vault.open,
        qualified: () =>
          !closing &&
          !signal?.aborted &&
          config.qualityGoalSchedulerEnabled === true,
        ...(dependencies.connectPrivateArrRead
          ? { connect: dependencies.connectPrivateArrRead }
          : {}),
      });
      qualityGoalLoop = (
        dependencies.scheduleQualityGoals ?? startSchedulerLoop
      )(async (cycleSignal) => {
        if (!cycleSignal.aborted && (await administratorReady()))
          await cycle(cycleSignal);
      }, 60_000);
    }
    if (config.observationsEnabled) {
      if (!approval)
        throw new Error(
          "Production observations require an explicit source approval",
        );
      const cycle = createProductionObservationCycle({
        store: lease,
        approval,
        openEnvelope: vault.open,
        transferFingerprints: vault.transferIncidentFingerprints,
        ready: administratorReady,
      });
      observationLoop = (
        dependencies.scheduleObservations ?? startSchedulerLoop
      )(cycle, 60_000);
    }
    if (backupConfig) {
      if (closing || signal?.aborted)
        throw new Error("Production Web admission cancelled");
      backupMonitor = createLiveBackupMonitor(
        lease,
        backupConfig,
        dependencies.scheduleBackup ?? startSchedulerLoop,
      );
    }
    signal?.addEventListener("abort", stop, { once: true });
    if (signal?.aborted || closing)
      throw new Error("Production Web admission cancelled");
    return Object.freeze({
      config,
      async handler(
        request: Parameters<typeof webHandler>[0],
        response: Parameters<typeof webHandler>[1],
      ) {
        if (await invitationHandler(request, response)) return;
        if (await passwordResetHandler(request, response)) return;
        if (oauth && (await oauth.handleRequest(request, response))) return;
        await webHandler(request, response);
      },
      close,
      releaseReady: false as const,
    });
  } catch (error) {
    await close();
    throw error;
  }
}
