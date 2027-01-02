import {
  isProductionNativeMonitoringAuthority,
  isProductionNativeEpisodeModeAuthority,
  isProductionNativePolicyAuthority,
  isProductionNativeAdditionAuthority,
  isProductionNativeCommandAuthority,
  isProductionNativeTargetedBatchAuthority,
  isProductionNativeReleaseGroupAuthority,
} from "./production-oauth-read-grant.mjs";
import { captureCustomCommandWebProof } from "./custom-native-authority.mjs";
import {
  captureMonitoringAutomationWorkerRequest,
  runMonitoringAutomationWorkerUnderLease,
  readMonitoringAutomationWorkerKeyUnderLease,
  recoverMonitoringAutomationRunsUnderLease,
} from "./monitoring-automation-worker.mjs";
import {
  captureMonitoringAutomationRequest,
  runMonitoringAutomationUnderLease,
} from "./monitoring-automation-authority.mjs";
import {
  quarantineEpisodeMonitoringUnderLease,
  captureEpisodeMonitoringRequest,
  runEpisodeMonitoringLedgerUnderLease,
} from "./arr-episode-monitoring-ledger.mjs";
import {
  quarantineMovieMonitoringUnderLease,
  captureMovieMonitoringRequest,
  runMovieMonitoringLedgerUnderLease,
} from "./arr-movie-monitoring-ledger.mjs";
import {
  quarantineSeriesMonitoringPolicyUnderLease,
  captureSeriesMonitoringPolicyRequest,
  runSeriesMonitoringPolicyLedgerUnderLease,
} from "./arr-series-policy-ledger.mjs";
import {
  quarantineSeasonMonitoringPolicyUnderLease,
  captureSeasonMonitoringPolicyRequest,
  runSeasonMonitoringPolicyLedgerUnderLease,
} from "./arr-season-policy-ledger.mjs";
import {
  quarantineSeriesAdditionsUnderLease,
  captureSeriesAdditionRequest,
  runSeriesAdditionLedgerUnderLease,
} from "./arr-series-addition-ledger.mjs";
import { Buffer } from "node:buffer";
import {
  quarantineMovieAdditionsUnderLease,
  captureMovieAdditionRequest,
  runMovieAdditionLedgerUnderLease,
} from "./arr-movie-addition-ledger.mjs";
import { acquireDatabaseMaintenance } from "./maintenance-lock.mjs";
import { assertDatabaseSchema } from "./schema-check.mjs";
import { createStartupLeaseScope } from "./startup-lease-scope.mjs";
import {
  parseCommandLedgerRequest,
  runCommandLedgerUnderLease,
  recoverInterruptedCommandsUnderLease,
} from "./arr-command-ledger.mjs";

/**
 * Verify the schema under the same lease used by maintenance. On success
 * transfer ownership to the server until it closes. No database connection
 * survives verification, and no migration is performed.
 */
export async function acquireStartupDatabase(
  databasePath,
  schedulerRealm = "local",
  groupGoalSchedules = false,
  namedGoalSchedules = undefined,
) {
  if (
    (schedulerRealm !== "local" && schedulerRealm !== "production") ||
    typeof groupGoalSchedules !== "boolean" ||
    (groupGoalSchedules && schedulerRealm !== "production") ||
    (namedGoalSchedules !== undefined &&
      (schedulerRealm !== "production" ||
        !namedGoalSchedules ||
        typeof namedGoalSchedules !== "object" ||
        ![2, 3].includes(Object.keys(namedGoalSchedules).length) ||
        Object.keys(namedGoalSchedules).some(
          (k) => !["series", "films", "aggregates"].includes(k),
        ) ||
        (namedGoalSchedules.aggregates !== undefined &&
          typeof namedGoalSchedules.aggregates !== "boolean") ||
        (namedGoalSchedules.aggregates === true &&
          namedGoalSchedules.series !== true) ||
        typeof namedGoalSchedules.series !== "boolean" ||
        typeof namedGoalSchedules.films !== "boolean" ||
        (!namedGoalSchedules.series && !namedGoalSchedules.films)))
  )
    return { status: "blocked", code: "DATABASE_SCHEMA_UNVERIFIED" };
  const qualityRealm = namedGoalSchedules
    ? {
        kind: "production-named",
        explicitGroups: groupGoalSchedules,
        series: namedGoalSchedules.series,
        films: namedGoalSchedules.films,
        aggregates: namedGoalSchedules.aggregates === true,
      }
    : groupGoalSchedules
      ? "production-group"
      : schedulerRealm;
  let lease;
  try {
    lease = await acquireDatabaseMaintenance(databasePath);
  } catch (error) {
    return {
      status: "blocked",
      code:
        error?.code === "DATABASE_MAINTENANCE_LOCKED"
          ? "DATABASE_MAINTENANCE_LOCKED"
          : "DATABASE_SCHEMA_UNVERIFIED",
    };
  }
  async function block(code) {
    try {
      await lease.release();
    } catch {
      return { status: "blocked", code: "DATABASE_LOCK_RELEASE_FAILED" };
    }
    return { status: "blocked", code };
  }

  try {
    assertDatabaseSchema(lease.database);
  } catch {
    return block("DATABASE_SCHEMA_UNVERIFIED");
  }

  try {
    const { readSettingsFromVerifiedDatabase } =
      await import("./settings-repository.js");
    const settings = await readSettingsFromVerifiedDatabase(lease.database);
    // Recovery only records interruption; it never sends or repeats a command.
    try {
      recoverInterruptedCommandsUnderLease(lease.database);
      quarantineMovieAdditionsUnderLease(lease.database);
      quarantineSeriesAdditionsUnderLease(lease.database);
      quarantineEpisodeMonitoringUnderLease(lease.database);
      quarantineMovieMonitoringUnderLease(lease.database);
      quarantineSeriesMonitoringPolicyUnderLease(lease.database);
      quarantineSeasonMonitoringPolicyUnderLease(lease.database);
      recoverMonitoringAutomationRunsUnderLease(lease.database);
      const { recoverNotificationDeliveriesUnderLease } =
        await import("./local-notification-delivery.js");
      recoverNotificationDeliveriesUnderLease(lease.database);
      if (schedulerRealm === "production") {
        const { revokeDisabledProductionNamedGoalSchedulesUnderLease } =
          await import("./library-quality-goals.js");
        if (
          !revokeDisabledProductionNamedGoalSchedulesUnderLease(
            lease.database,
            namedGoalSchedules?.series === true,
            namedGoalSchedules?.films === true,
            namedGoalSchedules?.aggregates === true,
          )
        )
          throw Error("NAMED_GOAL_REVOCATION_FAILED");
      }
      if (schedulerRealm === "production" && !groupGoalSchedules) {
        const { revokeDisabledProductionGoalGroupsUnderLease } =
          await import("./library-quality-goals.js");
        if (!revokeDisabledProductionGoalGroupsUnderLease(lease.database))
          throw Error("GROUP_GOAL_REVOCATION_FAILED");
      }
    } catch {
      return block("DATABASE_COMMAND_RECOVERY_UNAVAILABLE");
    }
    const scope = createStartupLeaseScope(lease.release);
    const readNativeMonitoringMaterial = (
      operation,
      actor,
      id,
      url,
      address,
      keyDigest,
      credential,
      open,
      revision,
      activationId,
      writeEpoch,
    ) => {
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof url !== "string" ||
        typeof address !== "string" ||
        !(keyDigest instanceof Uint8Array) ||
        keyDigest.byteLength !== 32 ||
        !isProductionNativeMonitoringAuthority(credential) ||
        typeof open !== "function" ||
        (revision === undefined
          ? activationId !== undefined || writeEpoch !== undefined
          : typeof revision !== "string" ||
            typeof activationId !== "string" ||
            typeof writeEpoch !== "string")
      )
        return Promise.resolve(null);
      const key = new Uint8Array(keyDigest);
      return scope
        .run(async () => {
          const material = await import("./arr-active-connection.js");
          const read =
            operation === "movie-monitoring"
              ? material.readActiveMovieMonitoringMaterialUnderLease
              : material.readActiveEpisodeMonitoringMaterialUnderLease;
          return read(
            lease.database,
            actor,
            id,
            url,
            address,
            key,
            credential,
            open,
            revision,
            activationId,
            writeEpoch,
          );
        })
        .catch(() => null)
        .finally(() => key.fill(0));
    };
    const readNativeEpisodeModeMaterial = (
      actor,
      id,
      url,
      address,
      keyDigest,
      credential,
      open,
      revision,
      activationId,
      writeEpoch,
    ) => {
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof url !== "string" ||
        typeof address !== "string" ||
        !(keyDigest instanceof Uint8Array) ||
        keyDigest.byteLength !== 32 ||
        !isProductionNativeEpisodeModeAuthority(credential) ||
        typeof open !== "function" ||
        (revision === undefined
          ? activationId !== undefined || writeEpoch !== undefined
          : typeof revision !== "string" ||
            typeof activationId !== "string" ||
            typeof writeEpoch !== "string")
      )
        return Promise.resolve(null);
      const key = new Uint8Array(keyDigest);
      return scope
        .run(async () => {
          const material = await import("./arr-active-connection.js");
          const read = material.readActiveEpisodeMonitoringMaterialUnderLease;
          return read(
            lease.database,
            actor,
            id,
            url,
            address,
            key,
            credential,
            open,
            revision,
            activationId,
            writeEpoch,
          );
        })
        .catch(() => null)
        .finally(() => key.fill(0));
    };
    const readNativePolicyMaterial = (
      operation,
      actor,
      id,
      url,
      address,
      keyDigest,
      credential,
      open,
      revision,
      activationId,
      writeEpoch,
    ) => {
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof url !== "string" ||
        typeof address !== "string" ||
        !(keyDigest instanceof Uint8Array) ||
        keyDigest.byteLength !== 32 ||
        !isProductionNativePolicyAuthority(credential) ||
        typeof open !== "function" ||
        (revision === undefined
          ? activationId !== undefined || writeEpoch !== undefined
          : typeof revision !== "string" ||
            typeof activationId !== "string" ||
            typeof writeEpoch !== "string")
      )
        return Promise.resolve(null);
      const key = new Uint8Array(keyDigest);
      return scope
        .run(async () => {
          const material = await import("./arr-active-connection.js");
          const read =
            operation === "series-policy"
              ? material.readActiveSeriesMonitoringPolicyMaterialUnderLease
              : material.readActiveSeasonMonitoringPolicyMaterialUnderLease;
          return read(
            lease.database,
            actor,
            id,
            url,
            address,
            key,
            credential,
            open,
            revision,
            activationId,
            writeEpoch,
          );
        })
        .catch(() => null)
        .finally(() => key.fill(0));
    };
    const readNativeAdditionMaterial = (
      operation,
      actor,
      id,
      url,
      address,
      keyDigest,
      credential,
      open,
      revision,
      activationId,
      writeEpoch,
    ) => {
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof url !== "string" ||
        typeof address !== "string" ||
        !(keyDigest instanceof Uint8Array) ||
        keyDigest.byteLength !== 32 ||
        !isProductionNativeAdditionAuthority(credential) ||
        typeof open !== "function" ||
        (revision === undefined
          ? activationId !== undefined || writeEpoch !== undefined
          : typeof revision !== "string" ||
            typeof activationId !== "string" ||
            typeof writeEpoch !== "string")
      )
        return Promise.resolve(null);
      const key = new Uint8Array(keyDigest);
      return scope
        .run(async () => {
          const material = await import("./arr-active-connection.js");
          const read =
            operation === "movie-addition"
              ? material.readActiveMovieAdditionMaterialUnderLease
              : material.readActiveSeriesAdditionMaterialUnderLease;
          return read(
            lease.database,
            actor,
            id,
            url,
            address,
            key,
            credential,
            open,
            revision,
            activationId,
            writeEpoch,
          );
        })
        .catch(() => null)
        .finally(() => key.fill(0));
    };
    const readNativeCommandMaterial = (
      actor,
      id,
      url,
      address,
      keyDigest,
      credential,
      operation,
      open,
      revision,
      activationId,
      writeEpoch,
      family = "singleton",
    ) => {
      if (
        typeof actor !== "string" ||
        typeof id !== "string" ||
        typeof url !== "string" ||
        typeof address !== "string" ||
        !(keyDigest instanceof Uint8Array) ||
        keyDigest.length !== 32 ||
        !(family === "targeted-batch"
          ? isProductionNativeTargetedBatchAuthority(credential)
          : family === "release-group"
            ? isProductionNativeReleaseGroupAuthority(credential)
            : isProductionNativeCommandAuthority(credential)) ||
        !["targeted-search", "release-grab"].includes(operation) ||
        typeof open !== "function" ||
        (revision === undefined
          ? activationId !== undefined || writeEpoch !== undefined
          : typeof revision !== "string" ||
            typeof activationId !== "string" ||
            typeof writeEpoch !== "string")
      )
        return Promise.resolve(null);
      const key = new Uint8Array(keyDigest);
      return scope
        .run(async () => {
          const material = await import("./arr-active-connection.js");
          return material.readProductionNativeCommandMaterialUnderLease(
            lease.database,
            actor,
            id,
            url,
            address,
            key,
            credential,
            operation,
            open,
            revision,
            activationId,
            writeEpoch,
          );
        })
        .catch(() => null)
        .finally(() => key.fill(0));
    };
    // Capture trusted role/session evidence before the async lease queue. A
    // malformed custom context must never be treated as legacy authorization.
    const runQualityGoal = (authorization, operation) => {
      let captured = authorization;
      if (authorization && Object.hasOwn(authorization, "customRead")) {
        try {
          const proof = authorization.customRead;
          captured = {
            ...authorization,
            ...(authorization.sessionDigest instanceof Uint8Array
              ? { sessionDigest: Uint8Array.from(authorization.sessionDigest) }
              : {}),
            customRead: {
              ...proof,
              permissions: [...proof.permissions],
              ...("channel" in proof ? { scopes: [...proof.scopes] } : {}),
              ...("sessionDigest" in proof
                ? {
                    sessionDigest:
                      proof.sessionDigest instanceof Uint8Array
                        ? Uint8Array.from(proof.sessionDigest)
                        : null,
                  }
                : {}),
            },
          };
        } catch {
          return Promise.resolve({ state: "unavailable" });
        }
      }
      return scope
        .run(() => operation(captured))
        .catch(() => ({ state: "unavailable" }))
        .finally(() => {
          if (captured !== authorization) {
            if (captured.sessionDigest instanceof Uint8Array)
              captured.sessionDigest.fill(0);
            if (captured.customRead.sessionDigest instanceof Uint8Array)
              captured.customRead.sessionDigest.fill(0);
          }
        });
    };
    let enrollmentProofs;
    const getEnrollmentProofs = () =>
      (enrollmentProofs ??= import("./web-password-factor.js").then(
        ({ createAdminEnrollmentProofs }) =>
          createAdminEnrollmentProofs(lease.database, scope.run),
      ));
    let loginProofs;
    const getLoginProofs = () =>
      (loginProofs ??= import("./web-password-factor.js").then(
        ({ createWebLoginPasswordProofs }) =>
          createWebLoginPasswordProofs(lease.database, scope.run),
      ));
    const readApprovedDraft = (
      actorId,
      draftId,
      approvedBaseUrl,
      approvedKeyDigest,
      openEnvelope,
      revision,
      requireFixtureGrant = false,
    ) => {
      if (
        typeof actorId !== "string" ||
        !actorId ||
        actorId.length > 128 ||
        typeof draftId !== "string" ||
        !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(draftId) ||
        typeof approvedBaseUrl !== "string" ||
        approvedBaseUrl.length < 1 ||
        approvedBaseUrl.length > 2048 ||
        !(approvedKeyDigest instanceof Uint8Array) ||
        approvedKeyDigest.byteLength !== 32 ||
        typeof openEnvelope !== "function" ||
        (revision !== undefined &&
          (typeof revision !== "string" || !/^[0-9a-f]{64}$/u.test(revision)))
      )
        return Promise.resolve(null);
      const expected = Buffer.from(approvedKeyDigest);
      return scope
        .run(async () => {
          const {
            readPrivateArrDraftBindingUnderLease,
            readApprovedArrDraftKeyUnderLease,
          } = await import("./arr-instance-draft.js");
          const args = [
            lease.database,
            actorId,
            draftId,
            approvedBaseUrl,
            expected,
            openEnvelope,
            requireFixtureGrant,
          ];
          return revision === undefined
            ? readPrivateArrDraftBindingUnderLease(...args)
            : readApprovedArrDraftKeyUnderLease(revision, ...args);
        })
        .catch(() => null)
        .finally(() => expected.fill(0));
    };
    return {
      status: "verified",
      settings,
      release: scope.release,
      // Only trusted local startup code gets this capability. No HTTP or
      // MCP route accepts backup paths, keys or mutation parameters.
      validateLiveBackup: (options) =>
        scope.runBackup(async () => {
          const { validateLiveBackupConfiguration } =
            await import("./local-live-backup.mjs");
          await validateLiveBackupConfiguration(lease.database, options);
          return true;
        }),
      runLiveDailyBackup: (options) =>
        scope.runBackup(async () => {
          const { runLiveDailyBackupUnderLease } =
            await import("./local-live-backup.mjs");
          return runLiveDailyBackupUnderLease(lease.database, options);
        }),
      readPendingBootstrapDeadline: () =>
        scope.run(async () => {
          const { readPendingBootstrapDeadlineUnderStartupLease } =
            await import("./first-admin.js");
          return readPendingBootstrapDeadlineUnderStartupLease(lease.database);
        }),
      hasPendingBootstrapProof: (token) =>
        scope.run(async () => {
          const { hasPendingBootstrapProofUnderStartupLease } =
            await import("./first-admin.js");
          return hasPendingBootstrapProofUnderStartupLease(
            lease.database,
            token,
          );
        }),
      createArrDraft: (actorId, candidate, envelope) =>
        scope
          .run(async () => {
            const { createArrDraftUnderStartupLease } =
              await import("./arr-instance-draft.js");
            return createArrDraftUnderStartupLease(
              lease.database,
              actorId,
              candidate,
              envelope,
            );
          })
          .catch(() => null),
      createAuthenticatedArrDraft: (actorId, candidate, envelope, digest) =>
        scope
          .run(async () => {
            if (!(digest instanceof Uint8Array) || digest.length !== 32)
              return null;
            const { createAuthenticatedArrDraftUnderStartupLease } =
              await import("./arr-instance-draft.js");
            return createAuthenticatedArrDraftUnderStartupLease(
              lease.database,
              actorId,
              candidate,
              envelope,
              digest,
            );
          })
          .catch(() => null),
      addArrDraftKey: (actorId, candidate, envelope) =>
        scope
          .run(async () => {
            const { addArrDraftKeyUnderStartupLease } =
              await import("./arr-instance-draft.js");
            return addArrDraftKeyUnderStartupLease(
              lease.database,
              actorId,
              candidate,
              envelope,
            );
          })
          .catch(() => null),
      renameArrDraft: (actorId, candidate) =>
        scope
          .run(async () => {
            const { renameArrDraftUnderStartupLease } =
              await import("./arr-instance-draft.js");
            return renameArrDraftUnderStartupLease(
              lease.database,
              actorId,
              candidate,
            );
          })
          .catch(() => null),
      changeArrDraftAddress: (actorId, candidate) =>
        scope
          .run(async () => {
            const { changeArrDraftAddressUnderStartupLease } =
              await import("./arr-instance-draft.js");
            return changeArrDraftAddressUnderStartupLease(
              lease.database,
              actorId,
              candidate,
            );
          })
          .catch(() => null),
      saveArrDemoDefaults: (actorId, candidate) =>
        scope
          .run(async () => {
            const { saveArrDemoDefaultsUnderStartupLease } =
              await import("./arr-instance-draft.js");
            return saveArrDemoDefaultsUnderStartupLease(
              lease.database,
              actorId,
              candidate,
            );
          })
          .catch(() => null),
      openProductionOAuthReadGrants: async (options) => {
        const { createProductionOAuthReadGrantStore } =
          await import("./production-oauth-read-grant.mjs");
        const state = createProductionOAuthReadGrantStore(
          lease.database,
          options,
        );
        return Object.freeze({
          issuer: state.issuer,
          activate: (input) => scope.run(() => state.activate(input)),
          monitoringConsentRevision: (...args) =>
            scope.run(() => state.monitoringConsentRevision(...args)),
          nativeMonitoringAuthority: (...args) =>
            scope.run(() => state.nativeMonitoringAuthority(...args)),
          nativeEpisodeModeAuthority: (...args) =>
            scope.run(() => state.nativeEpisodeModeAuthority(...args)),
          policyConsentRevision: (...args) =>
            scope.run(() => state.policyConsentRevision(...args)),
          nativePolicyAuthority: (...args) =>
            scope.run(() => state.nativePolicyAuthority(...args)),
          additionConsentRevision: (...args) =>
            scope.run(() => state.additionConsentRevision(...args)),
          nativeAdditionAuthority: (...args) =>
            scope.run(() => state.nativeAdditionAuthority(...args)),
          commandConsentRevision: (...args) =>
            scope.run(() => state.commandConsentRevision(...args)),
          nativeTargetedBatchAuthority: (...args) =>
            scope.run(() => state.nativeTargetedBatchAuthority(...args)),
          nativeReleaseGroupAuthority: (...args) =>
            scope.run(() => state.nativeReleaseGroupAuthority(...args)),
          nativeCommandAuthority: (...args) =>
            scope.run(() => state.nativeCommandAuthority(...args)),
          qualityUpgradeDraftConsentRevision: (...args) =>
            scope.run(() => state.qualityUpgradeDraftConsentRevision(...args)),
          qualityUpgradeDraftAuthority: (...args) =>
            state.qualityUpgradeDraftAuthority(...args),
          qualityGoalConsentRevision: (...args) =>
            scope.run(() => state.qualityGoalConsentRevision(...args)),
          qualityGoalWriteAuthority: (...args) =>
            state.qualityGoalWriteAuthority(...args),
          preferenceWriteAuthority: (...args) =>
            state.preferenceWriteAuthority(...args),
          preferenceWriteAllowed: (...args) =>
            scope.run(() => state.preferenceWriteAllowed(...args)),
          readProductionMcpStatistics: (...args) =>
            scope.run(() => state.readProductionMcpStatistics(...args)),
          readGlobalSystemHealth: (...args) =>
            scope.run(() => state.readGlobalSystemHealth(...args)),
          read: (client, id) => scope.run(() => state.read(client, id)),
          renewVerifiedRefresh: (client, id, actor) =>
            scope.run(() => state.renewVerifiedRefresh(client, id, actor)),
          revokeSource: (client, id, actor, source) =>
            scope.run(() => state.revokeSource(client, id, actor, source)),
          revokeGrant: (client, id, actor) =>
            scope.run(() => state.revokeGrant(client, id, actor)),
          revokeReplay: (client, id, actor) =>
            scope.run(() => state.revokeReplay(client, id, actor)),
          list: (actor) => scope.run(() => state.list(actor)),
          revokeReference: (actor, id, digest) =>
            scope.run(() => state.revokeReference(actor, id, digest)),
          close: () => state.close(),
        });
      },
      openDurableOAuthReadConsent: async (options) => {
        const { createDurableOAuthReadConsent } =
          await import("./durable-oauth-read-consent.mjs");
        const state = createDurableOAuthReadConsent(lease.database, options);
        // Every operation runs under the actual installation lease. Do not
        // expose a separate writer that could outlive release or restoration.
        return Object.freeze({
          issuer: state.issuer,
          clientId: state.clientId,
          activate: (input) => scope.run(() => state.activate(input)),
          read: (id) => scope.run(() => state.read(id)),
          revokeSource: (actor, id, source) =>
            scope.run(() => state.revokeSource(actor, id, source)),
          revokeGrant: (actor, id) =>
            scope.run(() => state.revokeGrant(actor, id)),
          close: () => state.close(),
        });
      },
      openDurableOAuthProviderState: async (options) => {
        const { createLeasedDurableOAuthProviderState } =
          await import("./durable-oauth-provider-state.mjs");
        const state = createLeasedDurableOAuthProviderState(
          lease.database,
          options,
          scope.run,
        );
        try {
          await state.admit();
          return state;
        } catch {
          state.close();
          throw Error("OAuth provider state unavailable");
        }
      },
      readInstallationAdmission: () =>
        scope
          .run(async () => {
            const { readInstallationAdmissionUnderLease } =
              await import("./installation-inspection.mjs");
            return readInstallationAdmissionUnderLease(lease.database);
          })
          .catch(() => ({
            database: "unavailable",
            administrator: "unchecked",
            secondFactor: "unchecked",
          })),
      readAdministratorInstallation: (actorId) => {
        if (typeof actorId !== "string" || !actorId || actorId.length > 128)
          return Promise.resolve({ state: "forbidden" });
        return scope
          .run(async () => {
            const { readAdministratorInstallationUnderLease } =
              await import("./installation-inspection.mjs");
            return readAdministratorInstallationUnderLease(
              lease.database,
              actorId,
            );
          })
          .catch(() => ({ state: "unavailable" }));
      },
      listArrDrafts: (actorId) => {
        if (typeof actorId !== "string" || !actorId || actorId.length > 128)
          return Promise.resolve(null);
        return scope
          .run(async () => {
            const { listArrDraftsUnderStartupLease } =
              await import("./arr-instance-draft.js");
            return listArrDraftsUnderStartupLease(lease.database, actorId);
          })
          .catch(() => null);
      },
      runDashboardLayout: (actor, action, input, sessionDigest) =>
        scope
          .run(async () => {
            const { runDashboardLayoutUnderLease } =
              await import("./dashboard-layout.js");
            return runDashboardLayoutUnderLease(
              lease.database,
              actor,
              action,
              input,
              sessionDigest,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      setLibraryQualityGoalNoticePreference: (actor, input, authorization) =>
        scope
          .run(async () => {
            const { setLibraryQualityGoalNoticePreferenceUnderLease } =
              await import("./library-quality-goals.js");
            return setLibraryQualityGoalNoticePreferenceUnderLease(
              lease.database,
              actor,
              input,
              authorization,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      readLibraryQualityGoalNoticePreference: (
        actor,
        id,
        authorization,
        sources,
      ) =>
        runQualityGoal(authorization, async (captured) => {
          const { readLibraryQualityGoalNoticePreferenceUnderLease } =
            await import("./library-quality-goals.js");
          return readLibraryQualityGoalNoticePreferenceUnderLease(
            lease.database,
            actor,
            id,
            captured,
            sources,
          );
        }),
      readNotificationOverview: (actor, input, authorization) =>
        scope
          .run(async () => {
            const { readNotificationOverviewUnderLease } =
              await import("./library-quality-goals.js");
            return readNotificationOverviewUnderLease(
              lease.database,
              actor,
              input,
              authorization,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      listLibraryQualityGoalNotices: (actor, input, authorization) =>
        runQualityGoal(authorization, async (captured) => {
          const { listLibraryQualityGoalNoticesUnderLease } =
            await import("./library-quality-goals.js");
          return listLibraryQualityGoalNoticesUnderLease(
            lease.database,
            actor,
            input,
            captured,
            qualityRealm,
          );
        }),
      markLibraryQualityGoalNotice: (actor, input, authorization) =>
        scope
          .run(async () => {
            const { markLibraryQualityGoalNoticeUnderLease } =
              await import("./library-quality-goals.js");
            return markLibraryQualityGoalNoticeUnderLease(
              lease.database,
              actor,
              input,
              authorization,
              qualityRealm,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      configureLibraryQualityGoalSchedule: (actor, input, authorization) =>
        scope
          .run(async () => {
            const { configureLibraryQualityGoalScheduleUnderLease } =
              await import("./library-quality-goals.js");
            return configureLibraryQualityGoalScheduleUnderLease(
              lease.database,
              actor,
              input,
              authorization,
              qualityRealm,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      readLibraryQualityGoalSchedule: (actor, id, authorization) =>
        runQualityGoal(authorization, async (captured) => {
          const { readLibraryQualityGoalScheduleUnderLease } =
            await import("./library-quality-goals.js");
          return readLibraryQualityGoalScheduleUnderLease(
            lease.database,
            actor,
            id,
            captured,
            qualityRealm,
          );
        }),
      claimLibraryQualityGoalSchedule: () =>
        scope
          .run(async () => {
            const { claimLibraryQualityGoalScheduleUnderLease } =
              await import("./library-quality-goals.js");
            return claimLibraryQualityGoalScheduleUnderLease(
              lease.database,
              qualityRealm,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      preflightLibraryQualityGoalSchedule: (claim) =>
        scope
          .run(async () => {
            const { preflightLibraryQualityGoalScheduleUnderLease } =
              await import("./library-quality-goals.js");
            return preflightLibraryQualityGoalScheduleUnderLease(
              lease.database,
              claim,
              qualityRealm,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      finishLibraryQualityGoalSchedule: (claim, result) =>
        scope
          .run(async () => {
            const { finishLibraryQualityGoalScheduleUnderLease } =
              await import("./library-quality-goals.js");
            return finishLibraryQualityGoalScheduleUnderLease(
              lease.database,
              claim,
              result,
              qualityRealm,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      suspendLibraryQualityGoalSchedule: (claim) =>
        scope
          .run(async () => {
            const { suspendLibraryQualityGoalScheduleUnderLease } =
              await import("./library-quality-goals.js");
            return suspendLibraryQualityGoalScheduleUnderLease(
              lease.database,
              claim,
              qualityRealm,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      readLibraryQualityGoalScheduleKey: (
        claim,
        source,
        url,
        address,
        digest,
        open,
      ) =>
        scope
          .run(async () => {
            const { readLibraryQualityGoalScheduleKeyUnderLease } =
              await import("./library-quality-goals.js");
            return readLibraryQualityGoalScheduleKeyUnderLease(
              lease.database,
              claim,
              source,
              url,
              address,
              digest,
              open,
              qualityRealm,
            );
          })
          .catch(() => null),
      listOwnedLibraryQualityGoalHeaders: (actor, input, authorization) =>
        scope
          .run(async () => {
            const { listOwnedLibraryQualityGoalHeadersUnderLease } =
              await import("./library-quality-goals.js");
            return listOwnedLibraryQualityGoalHeadersUnderLease(
              lease.database,
              actor,
              input,
              authorization,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      listLibraryQualityGoals: (
        actor,
        input,
        authorization,
        singleFilmOnly,
        maxExplicitFilmTargets,
        includeNamedSeries,
        includeNamedFilms,
        includeNamedSeriesAggregates,
      ) =>
        runQualityGoal(authorization, async (captured) => {
          const { listLibraryQualityGoalsUnderLease } =
            await import("./library-quality-goals.js");
          return listLibraryQualityGoalsUnderLease(
            lease.database,
            actor,
            input,
            captured,
            singleFilmOnly,
            maxExplicitFilmTargets,
            includeNamedSeries,
            includeNamedFilms,
            includeNamedSeriesAggregates,
          );
        }),
      manageLibraryQualityGoal: (actor, input, authorization) =>
        runQualityGoal(authorization, async (captured) => {
          const { manageLibraryQualityGoalUnderLease } =
            await import("./library-quality-goals.js");
          return manageLibraryQualityGoalUnderLease(
            lease.database,
            actor,
            input,
            captured,
          );
        }),
      createLibraryQualityGoal: (actor, input, authorization) =>
        runQualityGoal(authorization, async (captured) => {
          const { createLibraryQualityGoalUnderLease } =
            await import("./library-quality-goals.js");
          return createLibraryQualityGoalUnderLease(
            lease.database,
            actor,
            input,
            captured,
          );
        }),
      loadLibraryQualityGoal: (actor, id, authorization) =>
        runQualityGoal(authorization, async (captured) => {
          const { loadLibraryQualityGoalUnderLease } =
            await import("./library-quality-goals.js");
          return loadLibraryQualityGoalUnderLease(
            lease.database,
            actor,
            id,
            captured,
          );
        }),
      recordLibraryQualityGoalProgress: (actor, id, input, authorization) =>
        runQualityGoal(authorization, async (captured) => {
          const { recordLibraryQualityGoalProgressUnderLease } =
            await import("./library-quality-goals.js");
          return recordLibraryQualityGoalProgressUnderLease(
            lease.database,
            actor,
            id,
            input,
            captured,
          );
        }),
      runLibraryWatchStatus: (
        actor,
        action,
        input,
        sessionDigest,
        authorizeOAuthWrite,
        customRead,
      ) => {
        const authorization = customRead
          ? {
              ...customRead,
              permissions: [...customRead.permissions],
              ...("channel" in customRead
                ? { scopes: [...customRead.scopes] }
                : { sessionDigest: new Uint8Array(customRead.sessionDigest) }),
            }
          : undefined;
        return scope
          .run(async () => {
            const { runLibraryWatchStatusUnderLease } =
              await import("./library-watch-status.js");
            return runLibraryWatchStatusUnderLease(
              lease.database,
              actor,
              action,
              input,
              sessionDigest,
              authorizeOAuthWrite,
              authorization,
            );
          })
          .catch(() => ({ state: "unavailable" }))
          .finally(() => authorization?.sessionDigest?.fill(0));
      },
      runLibraryPersonalList: (
        actor,
        action,
        input,
        sessionDigest,
        authorizeOAuthWrite,
        customRead,
      ) => {
        const authorization = customRead
          ? {
              ...customRead,
              permissions: [...customRead.permissions],
              ...("channel" in customRead
                ? { scopes: [...customRead.scopes] }
                : { sessionDigest: new Uint8Array(customRead.sessionDigest) }),
            }
          : undefined;
        return scope
          .run(async () => {
            const { runLibraryPersonalListUnderLease } =
              await import("./library-personal-list.js");
            return runLibraryPersonalListUnderLease(
              lease.database,
              actor,
              action,
              input,
              sessionDigest,
              authorizeOAuthWrite,
              authorization,
            );
          })
          .catch(() => ({ state: "unavailable" }))
          .finally(() => authorization?.sessionDigest?.fill(0));
      },
      runLibraryTastePreference: (
        actor,
        action,
        input,
        sessionDigest,
        authorizeOAuthWrite,
        customRead,
      ) => {
        const authorization = customRead
          ? {
              ...customRead,
              permissions: [...customRead.permissions],
              ...("channel" in customRead
                ? { scopes: [...customRead.scopes] }
                : { sessionDigest: new Uint8Array(customRead.sessionDigest) }),
            }
          : undefined;
        return scope
          .run(async () => {
            const { runLibraryTastePreferenceUnderLease } =
              await import("./library-taste-preference.js");
            return runLibraryTastePreferenceUnderLease(
              lease.database,
              actor,
              action,
              input,
              sessionDigest,
              authorizeOAuthWrite,
              authorization,
            );
          })
          .catch(() => ({ state: "unavailable" }))
          .finally(() => authorization?.sessionDigest?.fill(0));
      },
      runCalendarSubscription: (actor, action, input, authorization) =>
        scope
          .run(async () => {
            const { runCalendarSubscriptionUnderLease } =
              await import("./arr-calendar-subscriptions.js");
            return runCalendarSubscriptionUnderLease(
              lease.database,
              actor,
              action,
              input,
              authorization,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      runPersonalMediaPreference: (
        actor,
        action,
        input,
        sessionDigest,
        authorizeOAuthWrite,
        customRead,
        productionWrite,
      ) => {
        const authorization = customRead
          ? {
              ...customRead,
              permissions: [...customRead.permissions],
              ...("channel" in customRead
                ? { scopes: [...customRead.scopes] }
                : { sessionDigest: new Uint8Array(customRead.sessionDigest) }),
            }
          : undefined;
        return scope
          .run(async () => {
            const { runPersonalMediaPreferenceUnderLease } =
              await import("./arr-personal-media-preference.js");
            return runPersonalMediaPreferenceUnderLease(
              lease.database,
              actor,
              action,
              input,
              sessionDigest,
              authorizeOAuthWrite,
              authorization,
              productionWrite,
            );
          })
          .catch(() => ({ state: "unavailable" }))
          .finally(() => authorization?.sessionDigest?.fill(0));
      },
      activateArrConnection: (actor, input, sessionDigest) =>
        scope
          .run(async () => {
            const { activateArrConnectionUnderLease } =
              await import("./arr-active-connection.js");
            return activateArrConnectionUnderLease(
              lease.database,
              actor,
              input,
              sessionDigest,
            );
          })
          .catch(() => false),
      disableArrConnection: (actor, id, digest) =>
        scope
          .run(async () => {
            const { disableArrConnectionUnderLease } =
              await import("./arr-active-connection.js");
            return disableArrConnectionUnderLease(
              lease.database,
              actor,
              id,
              digest,
            );
          })
          .catch(() => false),
      listActiveArrSources: (actor) =>
        scope
          .run(async () => {
            const { listActiveArrSourcesUnderLease } =
              await import("./arr-active-connection.js");
            return listActiveArrSourcesUnderLease(lease.database, actor);
          })
          .catch(() => null),
      readActiveArrBinding: (
        actor,
        id,
        url,
        address,
        digest,
        open,
        customRead,
      ) => {
        const authorization = customRead
          ? {
              ...customRead,
              ...(customRead.channel === "mcp"
                ? { scopes: [...customRead.scopes] }
                : { sessionDigest: new Uint8Array(customRead.sessionDigest) }),
              permissions: [...customRead.permissions],
            }
          : undefined;
        return scope
          .run(async () => {
            const { readActiveArrMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveArrMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              digest,
              open,
              undefined,
              false,
              undefined,
              authorization,
            );
          })
          .catch(() => null)
          .finally(() => authorization?.sessionDigest?.fill(0));
      },
      readActiveArrKey: (
        actor,
        id,
        url,
        address,
        digest,
        open,
        revision,
        customRead,
      ) => {
        if (typeof revision !== "string") return Promise.resolve(null);
        const authorization = customRead
          ? {
              ...customRead,
              ...(customRead.channel === "mcp"
                ? { scopes: [...customRead.scopes] }
                : { sessionDigest: new Uint8Array(customRead.sessionDigest) }),
              permissions: [...customRead.permissions],
            }
          : undefined;
        return scope
          .run(async () => {
            const { readActiveArrMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveArrMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              digest,
              open,
              revision,
              false,
              undefined,
              authorization,
            );
          })
          .catch(() => null)
          .finally(() => authorization?.sessionDigest?.fill(0));
      },
      readActiveArrWriteBinding: (
        actor,
        id,
        url,
        address,
        digest,
        open,
        custom,
      ) => {
        const proof = captureCustomCommandWebProof(custom);
        if (proof === null) return Promise.resolve(null);
        return scope
          .run(async () => {
            const { readActiveArrMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveArrMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              digest,
              open,
              undefined,
              true,
              undefined,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => proof?.sessionDigest.fill(0));
      },
      readActiveArrWriteKey: (
        actor,
        id,
        url,
        address,
        digest,
        open,
        revision,
        writeEpoch,
        custom,
      ) => {
        if (typeof revision !== "string" || typeof writeEpoch !== "string")
          return Promise.resolve(null);
        const proof = captureCustomCommandWebProof(custom);
        if (proof === null) return Promise.resolve(null);
        return scope
          .run(async () => {
            const { readActiveArrMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveArrMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              digest,
              open,
              revision,
              true,
              writeEpoch,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => proof?.sessionDigest.fill(0));
      },
      readActiveMovieAdditionBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveMovieAdditionMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveMovieAdditionMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              undefined,
              undefined,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveMovieAdditionKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        revision,
        activationId,
        writeEpoch,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function" ||
          typeof revision !== "string" ||
          typeof activationId !== "string" ||
          typeof writeEpoch !== "string"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveMovieAdditionMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveMovieAdditionMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              revision,
              activationId,
              writeEpoch,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveSeriesAdditionBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveSeriesAdditionMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveSeriesAdditionMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              undefined,
              undefined,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveSeriesAdditionKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        revision,
        activationId,
        writeEpoch,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function" ||
          typeof revision !== "string" ||
          typeof activationId !== "string" ||
          typeof writeEpoch !== "string"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveSeriesAdditionMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveSeriesAdditionMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              revision,
              activationId,
              writeEpoch,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readProductionEpisodeMonitoringBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativeMonitoringMaterial(
          "episode-monitoring",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
        ),
      readProductionEpisodeMonitoringKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeMonitoringMaterial(
          "episode-monitoring",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readProductionEpisodeModeBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativeEpisodeModeMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
        ),
      readProductionEpisodeModeKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeEpisodeModeMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readProductionMovieMonitoringBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativeMonitoringMaterial(
          "movie-monitoring",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
        ),
      readProductionMovieMonitoringKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeMonitoringMaterial(
          "movie-monitoring",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readProductionSeasonMonitoringPolicyBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativePolicyMaterial(
          "season-policy",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
        ),
      readProductionSeasonMonitoringPolicyKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativePolicyMaterial(
          "season-policy",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readProductionSeriesMonitoringPolicyBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativePolicyMaterial(
          "series-policy",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
        ),
      readProductionSeriesMonitoringPolicyKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativePolicyMaterial(
          "series-policy",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readProductionNativeCommandBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        operation,
        open,
      ) =>
        readNativeCommandMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          operation,
          open,
        ),
      readProductionNativeCommandKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        operation,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeCommandMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          operation,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readProductionNativeTargetedBatchBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativeCommandMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          "targeted-search",
          open,
          undefined,
          undefined,
          undefined,
          "targeted-batch",
        ),
      readProductionNativeTargetedBatchKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeCommandMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          "targeted-search",
          open,
          revision,
          activationId,
          writeEpoch,
          "targeted-batch",
        ),
      readProductionNativeReleaseGroupBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativeCommandMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          "release-grab",
          open,
          undefined,
          undefined,
          undefined,
          "release-group",
        ),
      readProductionNativeReleaseGroupKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeCommandMaterial(
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          "release-grab",
          open,
          revision,
          activationId,
          writeEpoch,
          "release-group",
        ),
      readProductionSeriesAdditionBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativeAdditionMaterial(
          "series-addition",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
        ),
      readProductionSeriesAdditionKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeAdditionMaterial(
          "series-addition",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readProductionMovieAdditionBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
      ) =>
        readNativeAdditionMaterial(
          "movie-addition",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
        ),
      readProductionMovieAdditionKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        credential,
        open,
        revision,
        activationId,
        writeEpoch,
      ) =>
        readNativeAdditionMaterial(
          "movie-addition",
          actor,
          id,
          url,
          address,
          keyDigest,
          credential,
          open,
          revision,
          activationId,
          writeEpoch,
        ),
      readActiveEpisodeMonitoringBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveEpisodeMonitoringMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveEpisodeMonitoringMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              undefined,
              undefined,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveEpisodeMonitoringKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        revision,
        activationId,
        writeEpoch,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function" ||
          typeof revision !== "string" ||
          typeof activationId !== "string" ||
          typeof writeEpoch !== "string"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveEpisodeMonitoringMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveEpisodeMonitoringMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              revision,
              activationId,
              writeEpoch,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveMovieMonitoringBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveMovieMonitoringMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveMovieMonitoringMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              undefined,
              undefined,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveMovieMonitoringKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        revision,
        activationId,
        writeEpoch,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function" ||
          typeof revision !== "string" ||
          typeof activationId !== "string" ||
          typeof writeEpoch !== "string"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveMovieMonitoringMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveMovieMonitoringMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              revision,
              activationId,
              writeEpoch,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveSeriesMonitoringPolicyBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveSeriesMonitoringPolicyMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveSeriesMonitoringPolicyMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              undefined,
              undefined,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveSeriesMonitoringPolicyKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        revision,
        activationId,
        writeEpoch,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function" ||
          typeof revision !== "string" ||
          typeof activationId !== "string" ||
          typeof writeEpoch !== "string"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveSeriesMonitoringPolicyMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveSeriesMonitoringPolicyMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              revision,
              activationId,
              writeEpoch,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveSeasonMonitoringPolicyBinding: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveSeasonMonitoringPolicyMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveSeasonMonitoringPolicyMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              undefined,
              undefined,
              undefined,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readActiveSeasonMonitoringPolicyKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        sessionDigest,
        open,
        revision,
        activationId,
        writeEpoch,
        customWrite,
      ) => {
        if (
          typeof actor !== "string" ||
          typeof id !== "string" ||
          typeof url !== "string" ||
          typeof address !== "string" ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.byteLength !== 32 ||
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.byteLength !== 32 ||
          typeof open !== "function" ||
          typeof revision !== "string" ||
          typeof activationId !== "string" ||
          typeof writeEpoch !== "string"
        )
          return Promise.resolve(null);
        const key = new Uint8Array(keyDigest),
          session = new Uint8Array(sessionDigest),
          proof =
            customWrite === undefined
              ? undefined
              : Object.freeze({ ...customWrite });
        return scope
          .run(async () => {
            const { readActiveSeasonMonitoringPolicyMaterialUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveSeasonMonitoringPolicyMaterialUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              key,
              session,
              open,
              revision,
              activationId,
              writeEpoch,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            key.fill(0);
            session.fill(0);
          });
      },
      readSchedulerReceipt: (operationId) =>
        scope
          .run(async () => {
            const { readSchedulerReceiptUnderLease } =
              await import("./scheduled-search-runtime.js");
            return readSchedulerReceiptUnderLease(
              lease.database,
              operationId,
              schedulerRealm,
            );
          })
          .catch(() => null),
      listSchedulerReceipts: (after) =>
        scope
          .run(async () => {
            const { listSchedulerReceiptsUnderLease } =
              await import("./scheduled-search-runtime.js");
            return listSchedulerReceiptsUnderLease(
              lease.database,
              after,
              schedulerRealm,
            );
          })
          .catch(() => []),
      reconcileSchedulerReceipt: (evidence) =>
        scope
          .run(async () => {
            const { reconcileSchedulerReceiptUnderLease } =
              await import("./scheduled-search-runtime.js");
            return reconcileSchedulerReceiptUnderLease(
              lease.database,
              evidence,
              schedulerRealm,
            );
          })
          .catch(() => ({ state: "not-visible" })),
      readSchedulerHealthBinding: (ruleId) =>
        scope
          .run(async () => {
            const { readSchedulerHealthBindingUnderLease } =
              await import("./scheduled-search-runtime.js");
            return readSchedulerHealthBindingUnderLease(
              lease.database,
              ruleId,
              schedulerRealm,
            );
          })
          .catch(() => null),
      createSchedulerMaintenance: (actor, input, digest) =>
        scope
          .run(async () => {
            const { createSchedulerMaintenanceUnderLease } =
              await import("./scheduled-search-runtime.js");
            return createSchedulerMaintenanceUnderLease(
              lease.database,
              actor,
              input,
              digest,
            );
          })
          .catch(() => null),
      listHealthCollectorSources: () =>
        scope
          .run(async () => {
            const { listHealthCollectorSourcesUnderLease } =
              await import("./arr-health-observation.js");
            return listHealthCollectorSourcesUnderLease(lease.database);
          })
          .catch(() => []),
      readHealthCollectorBinding: (source) =>
        scope
          .run(async () => {
            const { readHealthCollectorBindingUnderLease } =
              await import("./arr-health-observation.js");
            return readHealthCollectorBindingUnderLease(lease.database, source);
          })
          .catch(() => null),
      claimCalendarObservationWindow: (binding, window) =>
        scope
          .run(async () => {
            const { claimCalendarObservationWindowUnderLease } =
              await import("./local-calendar-notifications.js");
            return claimCalendarObservationWindowUnderLease(
              lease.database,
              binding,
              window,
            );
          })
          .catch(() => false),
      recordCalendarObservation: (binding, window, observedAtMs, rows) =>
        scope
          .run(async () => {
            const { recordCalendarObservationUnderLease } =
              await import("./local-calendar-notifications.js");
            return recordCalendarObservationUnderLease(
              lease.database,
              binding,
              window,
              observedAtMs,
              rows,
            );
          })
          .catch(() => "denied"),
      readServiceUpdateDue: (binding) =>
        scope
          .run(async () => {
            const { readServiceUpdateDueUnderLease } =
              await import("./arr-health-observation.js");
            return readServiceUpdateDueUnderLease(lease.database, binding);
          })
          .catch(() => false),
      recordHealthObservation: (binding, sample) =>
        scope
          .run(async () => {
            const { recordHealthObservationUnderLease } =
              await import("./arr-health-observation.js");
            return recordHealthObservationUnderLease(
              lease.database,
              binding,
              sample,
            );
          })
          .catch(() => "denied"),
      recordMcpToolObservation: (input) =>
        scope
          .run(async () => {
            const { recordMcpToolObservationUnderLease } =
              await import("./local-mcp-statistics.js");
            return recordMcpToolObservationUnderLease(lease.database, input);
          })
          .catch(() => false),
      recordProductionMcpToolObservation: (input) =>
        scope
          .run(async () => {
            const { recordProductionMcpToolObservationUnderLease } =
              await import("./local-mcp-statistics.js");
            return recordProductionMcpToolObservationUnderLease(
              lease.database,
              input,
            );
          })
          .catch(() => false),
      readLocalMcpStatistics: (actor, digest, days, mode) =>
        scope
          .run(async () => {
            const { readLocalMcpStatisticsUnderLease } =
              await import("./local-mcp-statistics.js");
            return readLocalMcpStatisticsUnderLease(
              lease.database,
              actor,
              digest,
              days,
              mode,
            );
          })
          .catch(() => null),
      readLocalReadiness: () =>
        scope
          .run(async () => {
            const { readLocalReadinessUnderLease } =
              await import("./local-system-health.js");
            return readLocalReadinessUnderLease(lease.database);
          })
          .catch(() => false),
      readLocalMetricsAggregate: (mode) =>
        scope
          .run(async () => {
            const { readLocalMetricsAggregateUnderLease } =
              await import("./local-system-health.js");
            return readLocalMetricsAggregateUnderLease(lease.database, mode);
          })
          .catch(() => null),
      reviewNotificationRoutes: (actor, digest, routes) =>
        scope
          .run(async () => {
            const { reviewNotificationRoutesUnderLease } =
              await import("./local-notification-delivery.js");
            return reviewNotificationRoutesUnderLease(
              lease.database,
              actor,
              digest,
              routes,
            );
          })
          .catch(() => null),
      approveNotificationRoute: (actor, digest, route) =>
        scope
          .run(async () => {
            const { approveNotificationRouteUnderLease } =
              await import("./local-notification-delivery.js");
            return approveNotificationRouteUnderLease(
              lease.database,
              actor,
              digest,
              route,
            );
          })
          .catch(() => false),
      requestNotificationRouteTest: (actor, digest, route) =>
        scope
          .run(async () => {
            const { requestNotificationRouteTestUnderLease } =
              await import("./local-notification-delivery.js");
            return requestNotificationRouteTestUnderLease(
              lease.database,
              actor,
              digest,
              route,
            );
          })
          .catch(() => null),
      disableNotificationRoute: (actor, digest, id) =>
        scope
          .run(async () => {
            const { disableNotificationRouteUnderLease } =
              await import("./local-notification-delivery.js");
            return disableNotificationRouteUnderLease(
              lease.database,
              actor,
              digest,
              id,
            );
          })
          .catch(() => false),
      enqueueNotificationDeliveries: (routes) =>
        scope
          .run(async () => {
            const { enqueueNotificationDeliveriesUnderLease } =
              await import("./local-notification-delivery.js");
            return enqueueNotificationDeliveriesUnderLease(
              lease.database,
              routes,
            );
          })
          .catch(() => 0),
      claimNotificationDelivery: (routes, digest) =>
        scope
          .run(async () => {
            const { claimNotificationDeliveryUnderLease } =
              await import("./local-notification-delivery.js");
            return claimNotificationDeliveryUnderLease(
              lease.database,
              routes,
              digest,
            );
          })
          .catch(() => null),
      admitNotificationDelivery: (route, id, digest) =>
        scope
          .run(async () => {
            const { admitNotificationDeliveryUnderLease } =
              await import("./local-notification-delivery.js");
            return admitNotificationDeliveryUnderLease(
              lease.database,
              route,
              id,
              digest,
            );
          })
          .catch(() => null),
      checkNotificationDispatch: (route, id, digest) =>
        scope
          .run(async () => {
            const { checkNotificationDispatchUnderLease } =
              await import("./local-notification-delivery.js");
            return checkNotificationDispatchUnderLease(
              lease.database,
              route,
              id,
              digest,
            );
          })
          .catch(() => false),
      finishNotificationDelivery: (id, digest, result) =>
        scope
          .run(async () => {
            const { finishNotificationDeliveryUnderLease } =
              await import("./local-notification-delivery.js");
            return finishNotificationDeliveryUnderLease(
              lease.database,
              id,
              digest,
              result,
            );
          })
          .catch(() => false),
      readAccountSecurityNotifications: (actor, digest) =>
        scope
          .run(async () => {
            const { readAccountSecurityNotificationsUnderLease } =
              await import("./local-notifications.js");
            return readAccountSecurityNotificationsUnderLease(
              lease.database,
              actor,
              digest,
            );
          })
          .catch(() => null),
      redeemWebPasswordReset: (token, password, code, open, signal) =>
        scope
          .run(async () => {
            if (!(signal instanceof globalThis.AbortSignal) || signal.aborted)
              return false;
            const { redeemPasswordResetUnderLease } =
              await import("./password-reset-links.js");
            return redeemPasswordResetUnderLease(
              lease.database,
              token,
              password,
              code,
              open,
              signal,
            );
          })
          .catch(() => false),
      createWebInvitationRedemption: (signal) =>
        scope
          .run(async () => {
            if (!(signal instanceof globalThis.AbortSignal) || signal.aborted)
              return null;
            const { createInvitationRedemptionUnderLease } =
              await import("./offline-invitation-redemption.js");
            return createInvitationRedemptionUnderLease(
              lease.database,
              signal,
              scope.run,
              async () => {},
            );
          })
          .catch(() => null),
      readWebRoleAdministrationSnapshot: (actor, digest, page) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readWebRoleAdministrationSnapshotUnderLease } =
              await import("./web-custom-role-admin.js");
            return readWebRoleAdministrationSnapshotUnderLease(
              lease.database,
              actor,
              key,
              page,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      administerWebCustomRole: (
        actor,
        digest,
        command,
        password,
        code,
        confirmed,
        open,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { administerWebCustomRoleUnderLease } =
              await import("./web-custom-role-admin.js");
            return administerWebCustomRoleUnderLease(
              lease.database,
              actor,
              key,
              command,
              password,
              code,
              confirmed,
              open,
              signal,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      readWebAdminInvitations: (actor, digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readWebAdminInvitationsUnderLease } =
              await import("./web-account-administration.js");
            return readWebAdminInvitationsUnderLease(
              lease.database,
              actor,
              key,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      administerWebAccount: (
        actor,
        digest,
        command,
        password,
        code,
        confirmed,
        open,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { administerWebAccountUnderLease } =
              await import("./web-account-administration.js");
            return administerWebAccountUnderLease(
              lease.database,
              actor,
              key,
              command,
              password,
              code,
              confirmed,
              open,
              signal,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      readOwnAdminMfaPolicy: (actor, digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readOwnAdminMfaPolicyUnderLease } =
              await import("./mfa-policy-admin.js");
            return readOwnAdminMfaPolicyUnderLease(lease.database, actor, key);
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      changeAdminMfaPolicy: (
        actor,
        digest,
        next,
        revision,
        password,
        code,
        confirmed,
        open,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { changeMfaPolicyUnderLease } =
              await import("./mfa-policy-admin.js");
            return changeMfaPolicyUnderLease(
              lease.database,
              actor,
              key,
              next,
              revision,
              password,
              code,
              confirmed,
              open,
              signal,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      readWebBusinessRoleProof: (actor, digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readWebBusinessRoleProofUnderLease } =
              await import("./web-business-role.js");
            return readWebBusinessRoleProofUnderLease(
              lease.database,
              actor,
              key,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      readOwnMfaView: (actor, digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readOwnMfaViewUnderLease } =
              await import("./own-mfa-view.js");
            return readOwnMfaViewUnderLease(lease.database, actor, key);
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      beginOwnFirstFactorEnrollment: async (
        actor,
        digest,
        password,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return null;
        const key = new Uint8Array(digest);
        try {
          const { beginFirstFactorEnrollmentUnderLease } =
            await import("./first-factor-enrollment.js");
          return await beginFirstFactorEnrollmentUnderLease(
            lease.database,
            actor,
            key,
            password,
            scope.run,
            signal,
          );
        } catch {
          return null;
        } finally {
          key.fill(0);
        }
      },
      removeOwnMfa: (
        actor,
        digest,
        password,
        code,
        confirmed,
        open,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(false);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { removeOwnMfaUnderLease } =
              await import("./remove-own-mfa.js");
            return await removeOwnMfaUnderLease(
              lease.database,
              actor,
              key,
              password,
              code,
              confirmed,
              open,
              signal,
            );
          })
          .catch(() => false)
          .finally(() => key.fill(0));
      },
      changeOwnPasswordOnly: (actor, digest, current, next, repeat, signal) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(false);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { changeOwnPasswordOnlyUnderLease } =
              await import("./password-only-change.js");
            return await changeOwnPasswordOnlyUnderLease(
              lease.database,
              actor,
              key,
              current,
              next,
              repeat,
              signal,
            );
          })
          .catch(() => false)
          .finally(() => key.fill(0));
      },
      countOwnWebRecoveryCodes: (actor, digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readOwnRecoveryCodeCountUnderLease } =
              await import("./web-recovery-codes.js");
            return readOwnRecoveryCodeCountUnderLease(
              lease.database,
              actor,
              key,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      generateOwnWebRecoveryCodes: (
        actor,
        digest,
        password,
        code,
        confirmed,
        open,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { generateOwnWebRecoveryCodesUnderLease } =
              await import("./web-recovery-codes.js");
            return generateOwnWebRecoveryCodesUnderLease(
              lease.database,
              actor,
              key,
              password,
              code,
              confirmed,
              open,
              signal,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      prepareOwnWebPasskeyEnrollment: async (
        actor,
        digest,
        password,
        code,
        open,
        rp,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return null;
        const key = new Uint8Array(digest);
        try {
          const { prepareOwnPasskeyEnrollmentUnderLease } =
            await import("./web-passkey-enrollment.js");
          return await prepareOwnPasskeyEnrollmentUnderLease(
            lease.database,
            actor,
            key,
            password,
            code,
            open,
            rp,
            scope.run,
            signal,
          );
        } catch {
          return null;
        } finally {
          key.fill(0);
        }
      },
      revokeOwnWebPasskey: (
        actor,
        digest,
        recordId,
        password,
        code,
        open,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(false);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { revokeOwnPasskeyUnderLease } =
              await import("./web-passkey-enrollment.js");
            return revokeOwnPasskeyUnderLease(
              lease.database,
              actor,
              key,
              recordId,
              password,
              code,
              open,
              signal,
            );
          })
          .catch(() => false)
          .finally(() => key.fill(0));
      },
      listOwnWebPasskeys: (actor, digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { listOwnPasskeysUnderLease } =
              await import("./local-passkey-store.js");
            return listOwnPasskeysUnderLease(lease.database, actor, key);
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      changeOwnWebPassword: (
        actor,
        digest,
        current,
        next,
        code,
        open,
        signal,
      ) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !(signal instanceof globalThis.AbortSignal)
        )
          return Promise.resolve(false);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { changeOwnWebPasswordUnderLease } =
              await import("./web-password-change.js");
            return changeOwnWebPasswordUnderLease(
              lease.database,
              actor,
              key,
              current,
              next,
              code,
              open,
              signal,
            );
          })
          .catch(() => false)
          .finally(() => key.fill(0));
      },
      touchLocalWebSession: (actor, digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(false);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { touchLocalWebSessionUnderLease } =
              await import("./local-web-session-management.js");
            return touchLocalWebSessionUnderLease(lease.database, actor, key);
          })
          .catch(() => false)
          .finally(() => key.fill(0));
      },
      readLocalWebSessions: (actor, digest, page) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32)
          return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readLocalWebSessionsUnderLease } =
              await import("./local-web-session-management.js");
            return readLocalWebSessionsUnderLease(
              lease.database,
              actor,
              key,
              page,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      revokeLocalWebSessions: (actor, digest, target) => {
        if (
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32 ||
          !target ||
          typeof target !== "object" ||
          Object.keys(target).length !== 1
        )
          return Promise.resolve(null);
        const captured =
          target.all === true
            ? { all: true }
            : typeof target.id === "string"
              ? { id: target.id }
              : null;
        if (!captured) return Promise.resolve(null);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { revokeLocalWebSessionsUnderLease } =
              await import("./local-web-session-management.js");
            return revokeLocalWebSessionsUnderLease(
              lease.database,
              actor,
              key,
              captured,
            );
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      readLocalAccountDirectory: (actor, digest, page) =>
        scope
          .run(async () => {
            const { readLocalAccountDirectoryUnderLease } =
              await import("./local-account-directory.js");
            return readLocalAccountDirectoryUnderLease(
              lease.database,
              actor,
              digest,
              page,
            );
          })
          .catch(() => null),
      maintainNotificationRetention: () =>
        scope
          .run(async () => {
            const { maintainNotificationRetentionUnderLease } =
              await import("./local-notification-retention.js");
            return maintainNotificationRetentionUnderLease(lease.database);
          })
          .catch(() => null),
      recordSecurityNotification: (code) =>
        scope
          .run(async () => {
            const { recordSecurityNotificationUnderLease } =
              await import("./local-notifications.js");
            return recordSecurityNotificationUnderLease(lease.database, code);
          })
          .catch(() => false),
      recordBackupNotifications: (status) =>
        scope
          .run(async () => {
            const { recordBackupNotificationsUnderLease } =
              await import("./local-notifications.js");
            return recordBackupNotificationsUnderLease(lease.database, status);
          })
          .catch(() => false),
      markSourceNotification: (actor, source, id, digest) =>
        scope
          .run(async () => {
            const { markSourceNotificationUnderLease } =
              await import("./local-notifications.js");
            return markSourceNotificationUnderLease(
              lease.database,
              actor,
              source,
              id,
              digest,
            );
          })
          .catch(() => false),
      setSourceNotificationPreference: (
        actor,
        source,
        category,
        mode,
        digest,
      ) =>
        scope
          .run(async () => {
            const { setSourceNotificationPreferenceUnderLease } =
              await import("./local-notifications.js");
            return setSourceNotificationPreferenceUnderLease(
              lease.database,
              actor,
              source,
              category,
              mode,
              digest,
            );
          })
          .catch(() => false),
      setDownloadNotificationPreference: (
        actor,
        source,
        channel,
        mode,
        digest,
      ) =>
        scope
          .run(async () => {
            const { setDownloadNotificationPreferenceUnderLease } =
              await import("./local-notifications.js");
            return setDownloadNotificationPreferenceUnderLease(
              lease.database,
              actor,
              source,
              channel,
              mode,
              digest,
            );
          })
          .catch(() => false),
      setCalendarNotificationPreference: (
        actor,
        source,
        code,
        channel,
        mode,
        digest,
      ) =>
        scope
          .run(async () => {
            const { setCalendarNotificationPreferenceUnderLease } =
              await import("./local-notifications.js");
            return setCalendarNotificationPreferenceUnderLease(
              lease.database,
              actor,
              source,
              code,
              channel,
              mode,
              digest,
            );
          })
          .catch(() => false),
      readLocalSystemHealth: (actor, digest) =>
        scope
          .run(async () => {
            const { readLocalSystemHealthUnderLease } =
              await import("./local-system-health.js");
            return readLocalSystemHealthUnderLease(
              lease.database,
              actor,
              digest,
            );
          })
          .catch(() => null),
      recordScheduledDiagnostic: (binding, cycleStartedAt) =>
        scope
          .run(async () => {
            const { recordScheduledDiagnosticUnderLease } =
              await import("./arr-scheduled-diagnostics.js");
            return recordScheduledDiagnosticUnderLease(
              lease.database,
              binding,
              cycleStartedAt,
            );
          })
          .catch(() => null),
      maintainHealthRollups: () =>
        scope
          .run(async () => {
            const { maintainHealthRollupsUnderLease } =
              await import("./arr-health-rollup-store.js");
            return maintainHealthRollupsUnderLease(lease.database);
          })
          .catch(() => null),
      readHealthHistory: (actor, source, days, trendPage) =>
        scope
          .run(async () => {
            const { readHealthHistoryUnderLease } =
              await import("./arr-health-observation.js");
            return readHealthHistoryUnderLease(
              lease.database,
              actor,
              source,
              days,
              trendPage,
            );
          })
          .catch(() => null),
      libraryDailyObservationDue: (binding) =>
        scope
          .run(async () => {
            const { libraryDailyObservationDueUnderLease } =
              await import("./arr-library-daily-observation.js");
            return libraryDailyObservationDueUnderLease(
              lease.database,
              binding,
            );
          })
          .catch(() => false),
      recordLibraryDailyObservation: (binding, sample) =>
        scope
          .run(async () => {
            const { recordLibraryDailyObservationUnderLease } =
              await import("./arr-library-daily-observation.js");
            return recordLibraryDailyObservationUnderLease(
              lease.database,
              binding,
              sample,
            );
          })
          .catch(() => "denied"),
      readLibraryDailyGrowth: (actor, source, months, page) =>
        scope
          .run(async () => {
            const { readLibraryDailyGrowthUnderLease } =
              await import("./arr-library-daily-observation.js");
            return readLibraryDailyGrowthUnderLease(
              lease.database,
              actor,
              source,
              months,
              page,
            );
          })
          .catch(() => null),
      recordDownloadObservation: (
        binding,
        sample,
        tracking,
        transferTracking,
      ) =>
        scope
          .run(async () => {
            const { recordDownloadObservationUnderLease } =
              await import("./arr-download-observation.js");
            return recordDownloadObservationUnderLease(
              lease.database,
              binding,
              sample,
              tracking,
              transferTracking,
            );
          })
          .catch(() => "denied"),
      readDownloadObservations: (actor, source, days) =>
        scope
          .run(async () => {
            const { readDownloadObservationsUnderLease } =
              await import("./arr-download-observation.js");
            return readDownloadObservationsUnderLease(
              lease.database,
              actor,
              source,
              days,
            );
          })
          .catch(() => null),
      readScopedSourceNotifications: (
        actor,
        source,
        category,
        days,
        page,
        digest,
        custom,
      ) =>
        scope
          .run(async () => {
            const { readScopedSourceNotificationsUnderLease } =
              await import("./local-notifications.js");
            return readScopedSourceNotificationsUnderLease(
              lease.database,
              actor,
              source,
              category,
              days,
              page,
              digest,
              custom,
            );
          })
          .catch(() => null),
      readSourceIncidents: (actor, source, days, filter, customRead) =>
        scope
          .run(async () => {
            const { readSourceIncidentsUnderLease } =
              await import("./arr-incident-centre.js");
            return readSourceIncidentsUnderLease(
              lease.database,
              actor,
              source,
              days,
              filter,
              customRead,
            );
          })
          .catch(() => null),
      acknowledgeSourceIncident: (actor, source, id, digest) =>
        scope
          .run(async () => {
            const { acknowledgeSourceIncidentUnderLease } =
              await import("./arr-incident-centre.js");
            return acknowledgeSourceIncidentUnderLease(
              lease.database,
              actor,
              source,
              id,
              digest,
            );
          })
          .catch(() => false),
      readSourceDiagnosticReport: (actor, source, days) =>
        scope
          .run(async () => {
            const { readSourceDiagnosticReportUnderLease } =
              await import("./arr-source-diagnostics.js");
            return readSourceDiagnosticReportUnderLease(
              lease.database,
              actor,
              source,
              days,
            );
          })
          .catch(() => null),
      readSourceDiagnosticEvidenceGroup: (actor, sources) =>
        scope
          .run(async () => {
            const { readSourceDiagnosticEvidenceGroupUnderLease } =
              await import("./arr-source-diagnostics.js");
            return readSourceDiagnosticEvidenceGroupUnderLease(
              lease.database,
              actor,
              sources,
            );
          })
          .catch(() => null),
      readSourceDiagnosticEvidence: (actor, source, customRead) =>
        scope
          .run(async () => {
            const { readSourceDiagnosticEvidenceUnderLease } =
              await import("./arr-source-diagnostics.js");
            return readSourceDiagnosticEvidenceUnderLease(
              lease.database,
              actor,
              source,
              customRead,
            );
          })
          .catch(() => null),
      readSchedulerInventory: (actor, source) =>
        scope
          .run(async () => {
            const { readSchedulerInventoryUnderLease } =
              await import("./scheduled-search-runtime.js");
            return readSchedulerInventoryUnderLease(
              lease.database,
              actor,
              source,
              schedulerRealm,
            );
          })
          .catch(() => null),
      listSchedulerMaintenance: (actor, source, digest) =>
        scope
          .run(async () => {
            const { listSchedulerMaintenanceUnderLease } =
              await import("./scheduled-search-runtime.js");
            return listSchedulerMaintenanceUnderLease(
              lease.database,
              actor,
              source,
              digest,
            );
          })
          .catch(() => null),
      cancelSchedulerMaintenance: (actor, id, digest, source) =>
        scope
          .run(async () => {
            const { cancelSchedulerMaintenanceUnderLease } =
              await import("./scheduled-search-runtime.js");
            return cancelSchedulerMaintenanceUnderLease(
              lease.database,
              actor,
              id,
              digest,
              source,
            );
          })
          .catch(() => false),
      readSchedulerApproval: (actor, draftId, digest) =>
        scope
          .run(async () => {
            const { readSchedulerApprovalUnderLease } =
              await import("./scheduled-search-runtime.js");
            return readSchedulerApprovalUnderLease(
              lease.database,
              actor,
              draftId,
              digest,
              schedulerRealm,
            );
          })
          .catch(() => null),
      approveSchedulerRule: (actor, draftId, fingerprint, digest) =>
        scope
          .run(async () => {
            const { approveSchedulerRuleUnderLease } =
              await import("./scheduled-search-runtime.js");
            return approveSchedulerRuleUnderLease(
              lease.database,
              actor,
              draftId,
              fingerprint,
              digest,
              schedulerRealm,
            );
          })
          .catch(() => null),
      cancelSchedulerRule: (actor, ruleId, digest) =>
        scope
          .run(async () => {
            const { cancelSchedulerRuleUnderLease } =
              await import("./scheduled-search-runtime.js");
            return cancelSchedulerRuleUnderLease(
              lease.database,
              actor,
              ruleId,
              digest,
              schedulerRealm,
            );
          })
          .catch(() => false),
      listSchedulerRules: (actor, sourceId, digest) =>
        scope
          .run(async () => {
            const { listSchedulerRulesUnderLease } =
              await import("./scheduled-search-runtime.js");
            return listSchedulerRulesUnderLease(
              lease.database,
              actor,
              sourceId,
              digest,
              schedulerRealm,
            );
          })
          .catch(() => null),
      listDueSchedulerRules: () =>
        scope
          .run(async () => {
            const { listDueSchedulerRulesUnderLease } =
              await import("./scheduled-search-runtime.js");
            return listDueSchedulerRulesUnderLease(
              lease.database,
              schedulerRealm,
            );
          })
          .catch(() => []),
      claimSchedulerRun: (id, observation) =>
        scope
          .run(async () => {
            const { claimSchedulerRunUnderLease } =
              await import("./scheduled-search-runtime.js");
            return claimSchedulerRunUnderLease(
              lease.database,
              id,
              observation,
              schedulerRealm,
            );
          })
          .catch(() => ({ state: "blocked" })),
      readSchedulerRun: (id, claim) =>
        scope
          .run(async () => {
            const { readSchedulerRunUnderLease } =
              await import("./scheduled-search-runtime.js");
            return readSchedulerRunUnderLease(
              lease.database,
              id,
              claim,
              schedulerRealm,
            );
          })
          .catch(() => null),
      finishSchedulerRun: (id, claim, outcome) =>
        scope
          .run(async () => {
            const { finishSchedulerRunUnderLease } =
              await import("./scheduled-search-runtime.js");
            return finishSchedulerRunUnderLease(
              lease.database,
              id,
              claim,
              outcome,
              schedulerRealm,
            );
          })
          .catch(() => false),
      runSchedulerCommand: (id, claim, action, request, observation) =>
        scope
          .run(async () => {
            const { runSchedulerCommandUnderLease } =
              await import("./scheduled-search-runtime.js");
            return runSchedulerCommandUnderLease(
              lease.database,
              id,
              claim,
              action,
              request,
              observation,
              schedulerRealm,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      readProductionQualityUpgradeDraftBinding: (actor, id, authority) =>
        scope
          .run(async () => {
            const { readProductionQualityUpgradeDraftBindingUnderLease } =
              await import("./arr-active-connection.js");
            return readProductionQualityUpgradeDraftBindingUnderLease(
              lease.database,
              actor,
              id,
              authority,
            );
          })
          .catch(() => null),
      createProductionQualityUpgradeDraft: (actor, input, authority) =>
        scope
          .run(async () => {
            const { createProductionQualityUpgradeDraftUnderLease } =
              await import("./arr-active-connection.js");
            return createProductionQualityUpgradeDraftUnderLease(
              lease.database,
              actor,
              input,
              authority,
            );
          })
          .catch(() => null),
      readProductionQualityUpgradeDraft: (actor, source, id, authority) =>
        scope
          .run(async () => {
            const { readProductionQualityUpgradeDraftUnderLease } =
              await import("./arr-active-connection.js");
            return readProductionQualityUpgradeDraftUnderLease(
              lease.database,
              actor,
              source,
              id,
              authority,
            );
          })
          .catch(() => null),
      listProductionQualityUpgradeDrafts: (actor, source, authority) =>
        scope
          .run(async () => {
            const { listProductionQualityUpgradeDraftsUnderLease } =
              await import("./arr-active-connection.js");
            return listProductionQualityUpgradeDraftsUnderLease(
              lease.database,
              actor,
              source,
              authority,
            );
          })
          .catch(() => null),
      readScheduledSearchDraftBinding: (actor, id, digest) =>
        scope
          .run(async () => {
            const { readScheduledSearchDraftBindingUnderLease } =
              await import("./arr-active-connection.js");
            return readScheduledSearchDraftBindingUnderLease(
              lease.database,
              actor,
              id,
              digest,
            );
          })
          .catch(() => null),
      createScheduledSearchDraft: (actor, input, digest) =>
        scope
          .run(async () => {
            const { createScheduledSearchDraftUnderLease } =
              await import("./arr-active-connection.js");
            return createScheduledSearchDraftUnderLease(
              lease.database,
              actor,
              input,
              digest,
            );
          })
          .catch(() => null),
      readScheduledSearchDraft: (actor, id, digest) =>
        scope
          .run(async () => {
            const { readScheduledSearchDraftUnderLease } =
              await import("./arr-active-connection.js");
            return readScheduledSearchDraftUnderLease(
              lease.database,
              actor,
              id,
              digest,
            );
          })
          .catch(() => null),
      listScheduledSearchDrafts: (actor, sourceId, digest) =>
        scope
          .run(async () => {
            const { listScheduledSearchDraftsUnderLease } =
              await import("./arr-active-connection.js");
            return listScheduledSearchDraftsUnderLease(
              lease.database,
              actor,
              sourceId,
              digest,
            );
          })
          .catch(() => null),
      cancelScheduledSearchDraft: (actor, id, digest) =>
        scope
          .run(async () => {
            const { cancelScheduledSearchDraftUnderLease } =
              await import("./arr-active-connection.js");
            return cancelScheduledSearchDraftUnderLease(
              lease.database,
              actor,
              id,
              digest,
            );
          })
          .catch(() => false),
      readCommandMigrationReview: (actor, digest) =>
        scope
          .run(async () => {
            const { readCommandMigrationReviewUnderLease } =
              await import("./arr-active-connection.js");
            return readCommandMigrationReviewUnderLease(
              lease.database,
              actor,
              digest,
            );
          })
          .catch(() => null),
      confirmEmptyCommandMigrationReview: (actor, digest) =>
        scope
          .run(async () => {
            const { confirmEmptyCommandMigrationReviewUnderLease } =
              await import("./arr-active-connection.js");
            return confirmEmptyCommandMigrationReviewUnderLease(
              lease.database,
              actor,
              digest,
            );
          })
          .catch(() => false),
      readReleaseGrabAccess: (actor, id, sessionDigest, custom) => {
        if (
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.length !== 32
        )
          return Promise.resolve(null);
        const proof = captureCustomCommandWebProof(custom);
        if (proof === null) return Promise.resolve(null);
        const token = new Uint8Array(sessionDigest);
        return scope
          .run(async () => {
            const { readReleaseGrabAccessUnderLease } =
              await import("./arr-active-connection.js");
            return readReleaseGrabAccessUnderLease(
              lease.database,
              actor,
              id,
              token,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            token.fill(0);
            proof?.sessionDigest.fill(0);
          });
      },
      changeReleaseGrabAccess: (actor, input, sessionDigest) => {
        if (
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.length !== 32 ||
          typeof input !== "object" ||
          input === null
        )
          return Promise.resolve(false);
        const token = new Uint8Array(sessionDigest),
          value = Object.freeze({ ...input });
        return scope
          .run(async () => {
            const { changeReleaseGrabAccessUnderLease } =
              await import("./arr-active-connection.js");
            return changeReleaseGrabAccessUnderLease(
              lease.database,
              actor,
              value,
              token,
            );
          })
          .catch(() => false)
          .finally(() => token.fill(0));
      },
      readActiveReleaseGrabKey: (
        actor,
        id,
        url,
        address,
        keyDigest,
        open,
        revision,
        activationId,
        writeEpoch,
        sessionDigest,
        custom,
      ) => {
        if (
          !(sessionDigest instanceof Uint8Array) ||
          sessionDigest.length !== 32 ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.length !== 32
        )
          return Promise.resolve(null);
        const proof = captureCustomCommandWebProof(custom);
        if (proof === null) return Promise.resolve(null);
        const token = new Uint8Array(sessionDigest),
          pin = new Uint8Array(keyDigest);
        return scope
          .run(async () => {
            const { readActiveReleaseGrabKeyUnderLease } =
              await import("./arr-active-connection.js");
            return readActiveReleaseGrabKeyUnderLease(
              lease.database,
              actor,
              id,
              url,
              address,
              pin,
              open,
              revision,
              activationId,
              writeEpoch,
              token,
              proof,
            );
          })
          .catch(() => null)
          .finally(() => {
            token.fill(0);
            pin.fill(0);
            proof?.sessionDigest.fill(0);
          });
      },
      readTargetedSearchAccess: (actor, id) =>
        scope
          .run(async () => {
            const { readTargetedSearchAccessUnderLease } =
              await import("./arr-active-connection.js");
            return readTargetedSearchAccessUnderLease(
              lease.database,
              actor,
              id,
            );
          })
          .catch(() => null),
      changeTargetedSearchAccess: (actor, input, sessionDigest) =>
        scope
          .run(async () => {
            const { changeTargetedSearchAccessUnderLease } =
              await import("./arr-active-connection.js");
            return changeTargetedSearchAccessUnderLease(
              lease.database,
              actor,
              input,
              sessionDigest,
            );
          })
          .catch(() => false),
      readPrivateArrDraftBinding: (actorId, draftId, url, digest, open) =>
        readApprovedDraft(actorId, draftId, url, digest, open),
      readApprovedArrDraftKey: (
        actorId,
        draftId,
        url,
        digest,
        open,
        revision,
      ) =>
        revision === undefined
          ? Promise.resolve(null)
          : readApprovedDraft(actorId, draftId, url, digest, open, revision),
      readFixtureGrantedDraftBinding: (actorId, draftId, url, digest, open) =>
        readApprovedDraft(actorId, draftId, url, digest, open, undefined, true),
      readFixtureGrantedDraftKey: (
        actorId,
        draftId,
        url,
        digest,
        open,
        revision,
      ) =>
        revision === undefined
          ? Promise.resolve(null)
          : readApprovedDraft(
              actorId,
              draftId,
              url,
              digest,
              open,
              revision,
              true,
            ),
      readPrivateMonitoringRule: (subjectId, ruleId, sourceId) => {
        if (
          typeof subjectId !== "string" ||
          subjectId.length < 1 ||
          subjectId.length > 128 ||
          typeof ruleId !== "string" ||
          !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(ruleId) ||
          /\s/u.test(ruleId) ||
          (sourceId !== undefined &&
            (typeof sourceId !== "string" ||
              sourceId.length < 1 ||
              sourceId.length > 128 ||
              /\s/u.test(sourceId) ||
              sourceId.includes("\0")))
        )
          return Promise.resolve({ state: "not-visible" });
        return scope
          .run(async () => {
            const { readPrivateMonitoringRuleUnderLease } =
              await import("./private-monitoring-rule-review.mjs");
            return readPrivateMonitoringRuleUnderLease(
              lease.database,
              subjectId,
              ruleId,
              sourceId,
            );
          })
          .catch(() => ({ state: "unavailable" }));
      },
      listPrivateMonitoringRules: (subjectId, sourceId, after) => {
        if (
          typeof subjectId !== "string" ||
          subjectId.length < 1 ||
          subjectId.length > 128 ||
          typeof sourceId !== "string" ||
          sourceId.length < 1 ||
          sourceId.length > 128 ||
          /\s/u.test(sourceId) ||
          sourceId.includes("\0") ||
          (after !== undefined &&
            (!Number.isSafeInteger(after?.dueMs) ||
              after.dueMs < 1 ||
              after.dueMs > 8_640_000_000_000_000 ||
              typeof after.ruleId !== "string" ||
              !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(after.ruleId) ||
              /\s/u.test(after.ruleId)))
        )
          return Promise.resolve({ state: "not-visible" });
        return scope
          .run(async () => {
            const { listPrivateMonitoringRulesUnderLease } =
              await import("./private-monitoring-rule-review.mjs");
            return listPrivateMonitoringRulesUnderLease(
              lease.database,
              subjectId,
              sourceId,
              after,
            );
          })
          .catch(() => ({ state: "unavailable" }));
      },
      readOwnedCommandJournal: (actor, candidate, digest, custom) =>
        scope
          .run(async () => {
            const { readOwnedCommandJournalUnderLease } =
              await import("./arr-command-ledger.mjs");
            return readOwnedCommandJournalUnderLease(
              lease.database,
              actor,
              candidate,
              digest,
              custom,
            );
          })
          .catch(() => ({ state: "unavailable" })),
      runArrCommandLedger: (actorId, action, candidate, custom) => {
        const captured = parseCommandLedgerRequest(action, actorId, candidate);
        if (!captured) return Promise.resolve({ state: "invalid" });
        const proof = captureCustomCommandWebProof(custom);
        if (proof === null) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runCommandLedgerUnderLease(lease.database, captured, proof),
          )
          .catch(() => ({ state: "unavailable" }))
          .finally(() => proof?.sessionDigest.fill(0));
      },
      runProductionNativeCommandLedger: (
        actor,
        action,
        candidate,
        credential,
      ) => {
        const captured = parseCommandLedgerRequest(action, actor, candidate);
        if (!captured || !isProductionNativeCommandAuthority(credential))
          return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runCommandLedgerUnderLease(
              lease.database,
              captured,
              undefined,
              credential,
            ),
          )
          .catch(() => ({ state: "unavailable" }));
      },
      runProductionNativeTargetedBatchLedger: (
        actor,
        action,
        candidate,
        credential,
      ) => {
        const captured = parseCommandLedgerRequest(action, actor, candidate);
        if (!captured || !isProductionNativeTargetedBatchAuthority(credential))
          return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runCommandLedgerUnderLease(
              lease.database,
              captured,
              undefined,
              credential,
            ),
          )
          .catch(() => ({ state: "unavailable" }));
      },
      runProductionNativeReleaseGroupLedger: (
        actor,
        action,
        candidate,
        credential,
      ) => {
        const captured = parseCommandLedgerRequest(action, actor, candidate);
        if (!captured || !isProductionNativeReleaseGroupAuthority(credential))
          return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runCommandLedgerUnderLease(
              lease.database,
              captured,
              undefined,
              credential,
            ),
          )
          .catch(() => ({ state: "unavailable" }));
      },
      runArrMovieAdditionLedger: (actor, action, value, token) => {
        const request = captureMovieAdditionRequest(
          actor,
          action,
          value,
          token,
        );
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() => runMovieAdditionLedgerUnderLease(lease.database, request))
          .catch(() => ({ state: "unavailable" }))
          .finally(() => {
            if (request.token instanceof Uint8Array) request.token.fill(0);
          });
      },
      runArrSeriesAdditionLedger: (actor, action, value, token) => {
        const request = captureSeriesAdditionRequest(
          actor,
          action,
          value,
          token,
        );
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() => runSeriesAdditionLedgerUnderLease(lease.database, request))
          .catch(() => ({ state: "unavailable" }))
          .finally(() => {
            if (request.token instanceof Uint8Array) request.token.fill(0);
          });
      },
      runMonitoringAutomationWorker: (action, value) => {
        const request = captureMonitoringAutomationWorkerRequest(action, value);
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runMonitoringAutomationWorkerUnderLease(lease.database, request),
          )
          .catch(() => ({ state: "unavailable" }));
      },
      readMonitoringAutomationWorkerKey: (
        raw,
        baseUrl,
        address,
        keyDigest,
        openEnvelope,
      ) => {
        const request = captureMonitoringAutomationWorkerRequest(
          "preflight",
          raw,
        );
        if (
          !request ||
          !(keyDigest instanceof Uint8Array) ||
          keyDigest.length !== 32 ||
          typeof baseUrl !== "string" ||
          typeof address !== "string" ||
          typeof openEnvelope !== "function"
        )
          return Promise.resolve(null);
        const digest = new Uint8Array(keyDigest);
        return scope
          .run(() =>
            readMonitoringAutomationWorkerKeyUnderLease(
              lease.database,
              request.value,
              baseUrl,
              address,
              digest,
              openEnvelope,
            ),
          )
          .catch(() => null)
          .finally(() => digest.fill(0));
      },
      runMonitoringAutomation: (actor, action, value, token) => {
        const request = captureMonitoringAutomationRequest(
          actor,
          action,
          value,
          token,
        );
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() => runMonitoringAutomationUnderLease(lease.database, request))
          .catch(() => ({ state: "unavailable" }))
          .finally(() => {
            if (request.token instanceof Uint8Array) request.token.fill(0);
          });
      },
      runArrEpisodeMonitoringLedger: (actor, action, value, token) => {
        const request = captureEpisodeMonitoringRequest(
          actor,
          action,
          value,
          token,
        );
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runEpisodeMonitoringLedgerUnderLease(lease.database, request),
          )
          .catch(() => ({ state: "unavailable" }))
          .finally(() => {
            if (request.token instanceof Uint8Array) request.token.fill(0);
          });
      },
      runArrMovieMonitoringLedger: (actor, action, value, token) => {
        const request = captureMovieMonitoringRequest(
          actor,
          action,
          value,
          token,
        );
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runMovieMonitoringLedgerUnderLease(lease.database, request),
          )
          .catch(() => ({ state: "unavailable" }))
          .finally(() => {
            if (request.token instanceof Uint8Array) request.token.fill(0);
          });
      },
      runArrSeriesMonitoringPolicyLedger: (actor, action, value, token) => {
        const request = captureSeriesMonitoringPolicyRequest(
          actor,
          action,
          value,
          token,
        );
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runSeriesMonitoringPolicyLedgerUnderLease(lease.database, request),
          )
          .catch(() => ({ state: "unavailable" }))
          .finally(() => {
            if (request.token instanceof Uint8Array) request.token.fill(0);
          });
      },
      runArrSeasonMonitoringPolicyLedger: (actor, action, value, token) => {
        const request = captureSeasonMonitoringPolicyRequest(
          actor,
          action,
          value,
          token,
        );
        if (!request) return Promise.resolve({ state: "invalid" });
        return scope
          .run(() =>
            runSeasonMonitoringPolicyLedgerUnderLease(lease.database, request),
          )
          .catch(() => ({ state: "unavailable" }))
          .finally(() => {
            if (request.token instanceof Uint8Array) request.token.fill(0);
          });
      },
      readArrReadScope: (userId) => {
        if (
          typeof userId !== "string" ||
          userId.length < 1 ||
          userId.length > 128
        )
          return Promise.resolve(null);
        return scope
          .run(async () => {
            const { readArrReadScopeUnderStartupLease } =
              await import("./arr-read-scope.js");
            return readArrReadScopeUnderStartupLease(lease.database, userId);
          })
          .catch(() => null);
      },
      readWebSession: (digest) => {
        if (!(digest instanceof Uint8Array) || digest.byteLength !== 32) {
          return Promise.resolve(null);
        }
        // Capture the exact digest before queuing work; caller mutation must
        // not retarget a lookup. The resolver always supplies a fresh digest.
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { readWebSessionUnderStartupLease } =
              await import("./web-session-reader.js");
            return readWebSessionUnderStartupLease(lease.database, key);
          })
          .catch(() => null)
          .finally(() => key.fill(0));
      },
      revokeOwnWebSession: (userId, digest) => {
        if (
          typeof userId !== "string" ||
          !userId ||
          userId.length > 128 ||
          !(digest instanceof Uint8Array) ||
          digest.byteLength !== 32
        )
          return Promise.resolve(false);
        const key = new Uint8Array(digest);
        return scope
          .run(async () => {
            const { revokeOwnWebSessionUnderStartupLease } =
              await import("./web-session-reader.js");
            return revokeOwnWebSessionUnderStartupLease(
              lease.database,
              userId,
              key,
            );
          })
          .catch(() => false)
          .finally(() => key.fill(0));
      },
      checkWebPasswordFactor: async (email, password) => {
        try {
          const { checkWebPasswordUnderStartupLease } =
            await import("./web-password-factor.js");
          return await checkWebPasswordUnderStartupLease(
            lease.database,
            scope.run,
            email,
            password,
          );
        } catch {
          return null;
        }
      },
      issueWebLoginPasswordProof: (attempt, email, password, prolonged) =>
        getLoginProofs()
          .then((proofs) => proofs.issue(attempt, email, password, prolonged))
          .catch(() => null),
      recheckWebLoginPasswordProof: (attempt, proof) =>
        getLoginProofs()
          .then((proofs) => proofs.recheck(attempt, proof))
          .catch(() => null),
      webLoginFirstFactorDisposition: (attempt, proof) =>
        getLoginProofs()
          .then((proofs) => proofs.firstFactorDisposition(attempt, proof))
          .catch(() => null),
      beginWebLoginFirstFactor: (attempt, proof) =>
        getLoginProofs()
          .then((proofs) => proofs.beginFirstFactor(attempt, proof))
          .catch(() => null),
      webLoginPasswordOnlyAllowed: (attempt, proof) =>
        getLoginProofs()
          .then((proofs) => proofs.passwordOnlyAllowed(attempt, proof))
          .catch(() => false),
      completeWebLoginPasswordOnly: (attempt, proof) =>
        getLoginProofs()
          .then((proofs) => proofs.completePasswordOnly(attempt, proof))
          .catch(() => null),
      beginWebLoginPasskey: (attempt, proof, rp) =>
        getLoginProofs()
          .then((proofs) => proofs.beginPasskey(attempt, proof, rp))
          .catch(() => null),
      completeWebLoginPasskey: (attempt, proof, response) =>
        getLoginProofs()
          .then((proofs) => proofs.completePasskey(attempt, proof, response))
          .catch(() => null),
      completeWebLoginTotp: (attempt, proof, code, openEnvelope) =>
        getLoginProofs()
          .then((proofs) =>
            proofs.completeTotp(attempt, proof, code, openEnvelope),
          )
          .catch(() => null),
      completeWebLoginRecoveryCode: (attempt, proof, code) =>
        getLoginProofs()
          .then((proofs) => proofs.completeRecovery(attempt, proof, code))
          .catch(() => null),
      cancelWebLoginPasswordProof: (attempt) =>
        getLoginProofs()
          .then((proofs) => proofs.cancel(attempt))
          .catch(() => undefined),
      issueAdminEnrollmentPasswordProof: (ceremony, email, password) =>
        getEnrollmentProofs()
          .then((proofs) => proofs.issue(ceremony, email, password))
          .catch(() => null),
      recheckAdminEnrollmentPasswordProof: (ceremony, proof) =>
        getEnrollmentProofs()
          .then((proofs) => proofs.recheck(ceremony, proof))
          .catch(() => null),
      discardAdminEnrollmentPasswordProof: (ceremony, proof) =>
        getEnrollmentProofs()
          .then((proofs) => proofs.discard(ceremony, proof))
          .catch(() => undefined),
      stageAdminTotpFactor: (ceremony, proof, input, openEnvelope) =>
        getEnrollmentProofs()
          .then((proofs) =>
            proofs.stageTotp(ceremony, proof, input, openEnvelope),
          )
          .catch(() => false),
      consumeWebTotpFactor: async (
        userId,
        code,
        openEnvelope,
        now = Date.now,
      ) => {
        try {
          const { consumeWebTotpUnderStartupLease } =
            await import("./web-totp-factor.js");
          return await consumeWebTotpUnderStartupLease(
            lease.database,
            scope.run,
            userId,
            code,
            openEnvelope,
            now,
          );
        } catch {
          return false;
        }
      },
      confirmPendingAdminTotpFactor: (ceremony, proof, code, openEnvelope) =>
        getEnrollmentProofs()
          .then((proofs) =>
            proofs.confirmTotp(ceremony, proof, code, openEnvelope),
          )
          .catch(() => false),
      commitFirstAdministrator: (input) =>
        scope.run(async () => {
          const { commitFirstAdministratorUnderStartupLease } =
            await import("./first-admin.js");
          return commitFirstAdministratorUnderStartupLease(
            lease.database,
            input,
          );
        }),
    };
  } catch {
    return block("DATABASE_SETTINGS_UNAVAILABLE");
  }
}
