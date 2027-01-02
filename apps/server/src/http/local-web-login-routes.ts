import { matchesPrivateCatalogueStatistics } from "../application/private-library-statistics.js";
import { readWebSessionDigest } from "@arrpilot/security";
import { privatePersonalMediaPreferenceWebInput } from "../application/private-personal-media-preference.js";
import {
  privateQualityProfileInput,
  privateQualityProfileOutput,
  matchesPrivateQualityProfile,
} from "../application/private-arr-quality-profile.js";
import {
  privateWantedInput,
  privateWantedOutput,
  matchesPrivateWantedPage,
} from "../application/private-arr-wanted.js";
import {
  activeArrInput,
  activeArrReviewInput,
  type createActiveArrConnections,
} from "../application/active-arr-connection.js";
import {
  privateReleaseSearchInput,
  privateReleasePageOutput,
  matchesPrivateReleasePage,
  privateReleaseSearchTimeoutMs,
} from "../application/private-arr-release-search.js";
import { maxQueueObservationRefLength } from "../application/private-arr-queue-comparison.js";
import {
  privateMediaEvidenceInput,
  privateMediaEvidenceOutput,
  matchesPrivateMediaEvidence,
} from "../application/private-arr-media-evidence.js";
import {
  privateHistoryInput,
  privateHistoryOutput,
  matchesPrivateHistoryPage,
} from "../application/private-arr-history.js";
import {
  privateQueueInput,
  privateQueueOutput,
  matchesPrivateQueuePage,
  privateQueuePairInput,
  privateQueuePairOutput,
} from "../application/private-arr-queue.js";
import {
  privateMixedAgendaOutput,
  privateMixedAgendaRequest,
} from "../application/private-mixed-agenda.js";
import { privateSonarrCalendarWindow } from "../application/private-sonarr-calendar.js";
import { classifyPrivateEpisodeAvailability } from "../application/private-sonarr-season-coverage.js";
import {
  type createApprovedPrivateArrDestinationPreview,
  privateArrDestinationInput,
  privateArrDestinationOutput,
} from "../application/private-arr-destination-preview.js";
import {
  previewPrivateSonarrSeasons,
  privateSonarrSeasonChoice,
} from "../application/private-sonarr-season-preview.js";
import {
  isolatedReceiptHistoryRequest,
  type IsolatedReceiptHistoryRequest,
  type IsolatedReceiptHistoryResult,
  isolatedNativeHistoryRequest,
  type IsolatedNativeHistoryResult,
  type IsolatedNativeHistoryRequest,
} from "../application/isolated-arr-history.js";
import type { DemoFilmFollowupResult } from "../application/demo-film-followup.js";
import {
  isolatedReleasePageRequest,
  type IsolatedReleasePage,
  type IsolatedReleasePageRequest,
} from "../application/isolated-arr-release-pages.js";
import {
  isolatedReleaseComparisonRequest,
  type IsolatedReleaseComparison,
  type IsolatedReleaseComparisonRequest,
} from "../application/isolated-arr-release-projection.js";
import {
  privateMonitoringReviewInput,
  privateMonitoringListInput,
  type PrivateMonitoringListReader,
  type PrivateMonitoringReviewReader,
} from "../application/private-monitoring-review.js";
import type {
  DemoAdmitted,
  DemoReadContext,
} from "../application/demo-read-admission.js";
import {
  demoEpisodeBatchPrepareRequest,
  demoEpisodeBatchConfirmRequest,
  demoEpisodeBatchReceiptRequest,
  type DemoEpisodeBatchPrepareResult,
  type DemoEpisodeBatchConfirmResult,
  type DemoEpisodeBatchReceiptResult,
  type DemoEpisodeBatchFollowupResult,
} from "../application/demo-episode-batch-receipts.js";
import {
  demoEpisodeReleaseBatchRequest,
  type DemoEpisodeReleaseBatchRequest,
  type DemoEpisodeReleaseBatchResult,
} from "../application/demo-episode-release-batch.js";
import {
  demoEpisodeReleaseRequest,
  demoEpisodeReleaseReviewRequest,
  demoEpisodeReleaseSimulationRequest,
  demoEpisodeReleaseReceiptRequest,
  type DemoEpisodeReleaseSimulationRequest,
  type DemoEpisodeReleaseSimulationResult,
  type DemoEpisodeReleaseReceiptRequest,
  type DemoEpisodeReleaseReceiptResult,
  type DemoEpisodeReleaseFollowupResult,
  type DemoEpisodeReleaseReviewRequest,
  type DemoEpisodeReleaseReviewResult,
  type DemoEpisodeReleaseRequest,
  type DemoEpisodeReleaseResult,
} from "../application/demo-episode-release-pages.js";
import { fixtureFilmRehearsalRequest } from "../application/fixture-film-rehearsal.js";
import {
  fixtureSeriesBatchRehearsalRequest,
  fixtureSeriesRehearsalRead,
  fixtureSeriesRehearsalRequest,
} from "../application/fixture-series-rehearsal.js";
import {
  fixtureMovieCollectionInput,
  fixtureMovieCollectionRecordInput,
} from "../application/fixture-movie-collection.js";
import { fixtureTitleDestinationInput } from "../application/fixture-title-destination.js";
import { fixtureTitlePresenceInput } from "../application/fixture-title-presence.js";
import { fixtureTitleBatchRehearsalInput } from "../application/fixture-title-batch-rehearsal.js";
import {
  fixtureTitleBatchInput,
  fixtureTitleBatchTimeoutMs,
} from "../application/fixture-title-discovery-batch.js";
import {
  fixtureTitlePagedSearchInput,
  fixtureTitlePageInput,
  fixtureTitleSessionDetailInput,
  fixtureTitleSessionPreviewInput,
} from "../application/fixture-title-search-sessions.js";
import {
  privateCatalogueSearchInput,
  privateCatalogueSelectionInput,
} from "../application/private-arr-catalogue-selection.js";
import { privateAdditionSimulationRequest } from "../application/private-arr-draft-simulation.js";
import {
  privateAdditionReferenceQuery,
  type createPrivateArrDraftAddition,
} from "../application/private-arr-draft-addition.js";
import {
  privateWebRadarrPageInput,
  privateSingleCataloguePageOutput,
} from "../application/local-mcp-private-catalogue-page.js";
import type { createPrivateArrDraftInspection } from "../application/private-arr-draft-inspection.js";
import {
  localArrDiagnosticsPath,
  localArrDiagnosticSnapshot,
} from "../application/local-arr-source-diagnostics.js";
import type { checkLocalFixtureMcpConnection } from "../application/local-mcp-connection-check.js";
import type {
  createLocalFixtureConsentRequests,
  createLocalPrivateWebConsentRequests,
} from "../application/local-mcp-oauth-consent-requests.js";
import type { createLocalFixtureOAuthGrants } from "../application/local-mcp-oauth-grants.js";
import {
  fixtureAdditionBatchChoice,
  fixtureAdditionBatchResult,
} from "../application/fixture-addition-batch.js";
import {
  fixtureAdditionChoiceSchema,
  fixtureAdditionPreviewSchema,
} from "../application/fixture-addition-preview.js";
import {
  fixtureDestinationChoiceSchema,
  fixtureDestinationPreviewSchema,
} from "../application/fixture-destination-preview.js";
import {
  fixtureSourceReferencesSchema,
  type FixtureSourceReferences,
} from "../application/arr-default-references.js";
import type { createIsolatedArrPublication } from "../application/isolated-arr-publication.js";
import {
  demoInstallationDiagnosticsPath,
  readDemoInstallationDiagnostics,
  type DemoInstallationDiagnostics,
} from "@arrpilot/core";
import {
  demoMonitoringSimulationInput,
  demoMonitoringSimulationUndoBatchInput,
  demoMonitoringUndoInput,
} from "./demo-monitoring-history-schema.js";
import type { createDemoMonitoringSimulationJournal } from "../application/demo-monitoring-simulation-journal.js";
import {
  demoSeriesPauseInput,
  demoSeriesActivationInput,
  demoSeriesMonitoringBatchInput,
  demoMixedMonitoringBatchInput,
} from "./demo-series-pause-schema.js";
import { reviewDemoSeriesBatch } from "../application/demo-series-batch-review.js";
import type { DemoSeriesSettingsReader } from "../application/demo-series-settings.js";
import {
  demoSeriesBatchReviewInput,
  demoSeriesEpisodeInput,
  demoSeriesSeasonInput,
  demoSeriesSettingsInput,
} from "./demo-series-seasons-schema.js";
import {
  demoSeriesBatchReviewPath,
  demoSeriesSeasonsPath,
  demoSeriesEpisodesPath,
  demoSeriesSettingsPath,
  type DemoSeriesEpisodes,
  type DemoEpisodePosition,
  previewDemoSeriesScope,
  withDemoSonarrIntent,
  withDemoEpisodeMonitoring,
  type DemoSeriesSelection,
  type DemoSeriesSeasons,
} from "@arrpilot/core";
import {
  demoEpisodeReleasePagePath,
  demoEpisodeReleaseReviewPath,
  demoEpisodeReleaseBatchPath,
  demoEpisodeBatchPreparePath,
  demoEpisodeBatchConfirmPath,
  demoEpisodeBatchReceiptPath,
  demoEpisodeBatchFollowupPath,
  demoEpisodeReleaseSimulationPath,
  demoEpisodeReleaseReceiptPath,
  demoEpisodeReleaseFollowupPath,
  demoReleasePagePath,
  demoFilmReleaseReviewPath,
  demoFilmPreparePath,
  demoFilmConfirmPath,
  demoFilmReceiptPath,
  demoFilmFollowupPath,
} from "@arrpilot/core";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
  type KeyObject,
} from "node:crypto";
import type {
  ArrDemoDefaults,
  ArrDraft,
  ArrDraftList,
} from "@arrpilot/database";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import {
  demoDigestPreferencePath,
  demoInboxItemKey,
  demoInboxReadPath,
  maxDemoInboxReadBatch,
  readDemoDigestPreference,
  demoLibraryPath,
  demoCalendarPath,
  type DemoCalendar,
  type DemoComparison,
  demoMissingFilmsPath,
  demoMissingEpisodesPath,
  demoMonitoringSummaryPath,
  demoMonitoringHistoryPath,
  demoMonitoringSimulationPath,
  demoMonitoringSimulationUndoPath,
  demoMonitoringSimulationUndoBatchPath,
  demoMonitoringRuleReviewPath,
  demoMonitoringRuleListPath,
  demoMonitoringUndoPreviewPath,
  type DemoMonitoringHistory,
  type DemoMonitoringUndoRequest,
  type DemoMonitoringUndoPreview,
  demoMonitoringEvidencePath,
  demoSeriesPausePath,
  demoSeriesActivationPath,
  demoSeriesMonitoringBatchPath,
  demoMixedMonitoringBatchPath,
  type DemoMixedMonitoringBatchRequest,
  type DemoSeriesMonitoringBatchRequest,
  type DemoSeriesMonitoringBatchResult,
  type DemoSeriesActivationRequest,
  type DemoSeriesActivationResult,
  type DemoSeriesPauseRequest,
  type DemoSeriesPauseResult,
  type DemoMonitoringEvidence,
  type DemoMonitoringSummary,
  type DemoMissingEpisodes,
  type DemoMissingFilms,
  demoHealthPath,
  demoDestinationSettingsPath,
  demoMovieIdPattern,
  demoMovieMatches,
  demoMovieRegistrationPath,
  demoMovieTagsPath,
  readDemoMovieTagCatalogue,
  type DemoMovieMatch,
  type DemoMovieRegistration,
  demoSourceIdPattern,
  type DemoHealthResult,
  demoLibraryWorksPath,
  type DemoWorksResult,
  demoLibrarySearchPath,
  demoMoviesPath,
  queryDemoLibrary,
  type DemoLibraryResult,
} from "@arrpilot/core";
import {
  type DemoFilmReview,
  type DemoFilmReviewInput,
  type DemoReleasePage,
  type DemoReleasePageInput,
} from "../application/demo-release-pages.js";
import {
  demoCalendarFeedSelectionSchema,
  type createDemoPrivateCalendarFeeds,
} from "../application/demo-private-calendar-feed.js";
import type { createDemoDigestPreferences } from "../application/demo-digest-preferences.js";
import type { createDemoObservationReadState } from "../application/demo-observation-read-state.js";
import {
  demoFilmPrepareInput,
  demoFilmConfirmInput,
  demoFilmReceiptInput,
  type DemoFilmPrepareInput,
  type DemoFilmConfirmInput,
  type DemoFilmReceiptInput,
  type DemoFilmPrepare,
  type DemoFilmConfirm,
  type DemoFilmReceipt,
} from "../application/demo-film-receipts.js";
import {
  demoFilmReviewInput,
  demoReleasePageInput,
} from "./demo-release-page-schema.js";
import { demoLibraryQuerySchema } from "./demo-library-query-schema.js";
import type {
  RegistrationResponseJSON,
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
} from "@simplewebauthn/server";
import type { createPrivateWebLogin } from "../application/private-web-login.js";
import {
  inspectArrDefaults,
  projectArrDefaultReferences,
} from "../application/arr-default-references.js";
import { readBoundedLocalJson } from "./local-bootstrap-json.js";
import {
  localWebLoginPage,
  localWebLoginPagePolicy,
  productionWebLoginPage,
  productionEnrollmentWebLoginPage,
  productionEnrollmentOAuthLoginPage,
  productionPasskeyWebLoginPage,
  productionPasskeyOAuthLoginPage,
  productionExtendedWebLoginPage,
  productionExtendedOAuthLoginPage,
  productionWebRecoveryLoginPage,
  productionOAuthRecoveryLoginPage,
  productionOAuthLoginPage,
} from "./local-web-login-page.js";
import {
  localArrDraftApiPath,
  localDemoObserverAccessPath,
  localArrDraftPage,
  localArrDraftPagePath,
  localArrDraftProbePath,
  localArrDraftRenamePath,
  fixtureDraftLibraryPath,
  fixtureDraftPublicationPath,
  localArrDraftAddressPath,
  localArrDraftKeyPath,
  localArrDraftPagePolicy,
  privateSourceSetupPage,
  activeArrConnectionsPath,
  activeArrReviewPath,
  activePersonalPreferencePath,
  privateArrDraftReadPath,
  privateWebRadarrPagePath,
  privateWebQueuePath,
  privateWebHistoryPath,
  privateWebWantedPath,
  privateWebQualityProfilesPath,
  privateWebMediaEvidencePath,
  privateWebReleaseSearchPath,
  privateWebQueuePairPath,
  privateArrDraftEpisodesPath,
  privateArrDraftMixedAgendaPath,
  privateArrDraftMixedAgendaExportPath,
  privateArrDraftSonarrCalendarPath,
  privateArrDraftDestinationPath,
  privateArrDraftExportCheckPath,
  privateArrDraftAdditionPath,
} from "./local-arr-draft-page.js";
import { createWebBrowserAdmission } from "./web-browser-admission.js";
import { productionPwaAsset, productionPwaHead } from "./production-pwa.js";
import { admitsProductionSourceAction } from "../application/production-source-action-policy.js";

type Login = Pick<
  ReturnType<typeof createPrivateWebLogin>,
  "beginBrowser" | "completeBrowser" | "cancelBrowser"
> &
  Partial<
    Pick<
      ReturnType<typeof createPrivateWebLogin>,
      | "completeRecoveryBrowser"
      | "completePasskeyBrowser"
      | "beginFirstFactorBrowser"
      | "confirmFirstFactorBrowser"
      | "completePasswordOnlyBrowser"
    >
  > & {
    beginPasskeyBrowser?: (
      peer: string,
      token: unknown,
    ) => ReturnType<
      ReturnType<typeof createPrivateWebLogin>["beginPasskeyBrowser"]
    >;
  };

type PrivateDraftInspection = ReturnType<
  typeof createPrivateArrDraftInspection
>;
type LocalPrivateDraftInspection = ((
  ...args: Parameters<PrivateDraftInspection>
) => ReturnType<PrivateDraftInspection>) &
  Pick<
    PrivateDraftInspection,
    | "checkApproval"
    | "exportMixedAgenda"
    | "inspectMixedAgenda"
    | "inspectRadarrPage"
    | "inspectQueue"
    | "inspectHistory"
    | "inspectWanted"
    | "inspectQualityProfiles"
    | "inspectMediaEvidence"
    | "inspectQueuePair"
    | "inspectSonarrCalendar"
    | "inspectSonarrEpisodes"
    | "reviewObservations"
  > &
  Partial<Pick<PrivateDraftInspection, "inspectReleases">>;

const base64Proof = z
  .string()
  .min(1)
  .max(8192)
  .regex(/^[A-Za-z0-9_-]+$/u);
const passkeyId = z
  .string()
  .min(1)
  .max(1024)
  .regex(/^[A-Za-z0-9_-]+$/u);
const passkeyTransport = z.enum([
  "usb",
  "nfc",
  "ble",
  "internal",
  "hybrid",
  "smart-card",
]);
const authenticatorAttachment = z
  .enum(["platform", "cross-platform"])
  .optional();
const passkeyAssertionInput = z.strictObject({
  id: passkeyId,
  rawId: passkeyId,
  type: z.literal("public-key"),
  authenticatorAttachment,
  clientExtensionResults: z.strictObject({}),
  response: z.strictObject({
    clientDataJSON: base64Proof,
    authenticatorData: base64Proof,
    signature: base64Proof,
    userHandle: z
      .string()
      .min(1)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/u)
      .nullish(),
  }),
});
const passkeyRegistrationInput = z.strictObject({
  id: passkeyId,
  rawId: passkeyId,
  type: z.literal("public-key"),
  authenticatorAttachment,
  clientExtensionResults: z.strictObject({
    credProps: z.strictObject({ rk: z.boolean().optional() }).optional(),
  }),
  response: z.strictObject({
    clientDataJSON: base64Proof,
    attestationObject: z
      .string()
      .min(1)
      .max(48000)
      .regex(/^[A-Za-z0-9_-]+$/u),
    authenticatorData: base64Proof.optional(),
    transports: z.array(passkeyTransport).max(6).optional(),
    publicKeyAlgorithm: z.int().optional(),
    publicKey: base64Proof.optional(),
  }),
});
const passkeyMgmtToken = z
  .string()
  .length(47)
  .regex(/^pk1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u);
const passkeyProofInput = z.strictObject({
  password: z.string().max(256),
  code: z
    .string()
    .length(6)
    .regex(/^\d{6}$/u),
});
const passkeyListSchema = z.strictObject({
  items: z
    .array(
      z.strictObject({
        id: z.uuid(),
        createdAtMs: z.int().positive(),
        lastUsedAtMs: z.int().positive().nullable(),
        deviceType: z.enum(["singleDevice", "multiDevice"]),
        backedUp: z.boolean(),
        transports: z.array(passkeyTransport).max(6),
      }),
    )
    .max(16),
});
const loginEnrollmentBeginPath = "/api/v1/demo/login/enroll/begin";
const loginEnrollmentConfirmPath = "/api/v1/demo/login/enroll/confirm";
const passwordOnlyPath = "/api/v1/demo/login/password-only";
const passkeyOptionsPath = "/api/v1/demo/login/passkey/options";
const passkeyLoginPath = "/api/v1/demo/login/passkey";
const ownMfaPath = "/api/v1/private/account/mfa";
const ownMfaMutationPaths = [
  "/begin",
  "/confirm",
  "/cancel",
  "/remove",
  "/password",
].map((s) => ownMfaPath + s);
const ownMfaViewSchema = z.strictObject({
  factor: z.enum(["missing", "pending", "confirmed"]),
  assurance: z.enum(["password-only", "mfa"]),
  policy: z.enum(["all", "administrator", "optional"]),
  canEnroll: z.boolean(),
  canRemove: z.boolean(),
});
const ownMfaToken = z
  .string()
  .regex(/^tf1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u);
const ownMfaCode = z.string().regex(/^\d{6}$/u);
const ownMfaBeginBody = z.strictObject({ password: z.string().max(256) });
const ownMfaConfirmBody = z.strictObject({
  token: ownMfaToken,
  code: ownMfaCode,
});
const ownMfaCancelBody = z.strictObject({ token: ownMfaToken });
const ownMfaRemoveBody = z.strictObject({
  password: z.string().max(256),
  code: ownMfaCode,
  confirmed: z.literal(true),
});
const ownMfaPasswordBody = z.strictObject({
  current: z.string().max(256),
  next: z.string().max(256),
  repeat: z.string().max(256),
});
const ownMfaBeginResult = z.strictObject({
  token: ownMfaToken,
  setupUri: z.string().max(1024).startsWith("otpauth://totp/"),
});
const webAdminAccountsPath = "/api/v1/private/admin/accounts";
const adminAccountRole = z.enum(["administrator", "user", "observer"]);
const adminAccountEmail = z.string().min(1).max(1024);
const adminAccountCommandSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("invite"),
    email: adminAccountEmail,
    role: adminAccountRole,
  }),
  z.strictObject({
    action: z.literal("cancel-invitation"),
    email: adminAccountEmail,
    invitationId: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("disable"),
    email: adminAccountEmail,
    role: adminAccountRole,
  }),
]);
const adminAccountProofSchema = z.strictObject({
  command: adminAccountCommandSchema,
  password: z.string().max(256),
  code: ownMfaCode,
  confirmed: z.literal(true),
});
const adminAccountInvitationsSchema = z
  .array(
    z.strictObject({
      invitationId: z.uuid(),
      email: z.string().min(1).max(254),
      role: adminAccountRole,
      expiresAtMs: z.int().positive(),
    }),
  )
  .max(200);
const adminAccountResultSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("issued"),
    token: z.string().regex(/^ari1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/u),
    expiresAtMs: z.int().positive(),
  }),
  z.strictObject({ kind: z.literal("cancelled") }),
  z.strictObject({ kind: z.literal("disabled") }),
]);
const webCustomRolesPath = "/api/v1/private/admin/roles";
const customRoleKey = z.string().regex(/^custom:[a-z0-9][a-z0-9-]{0,47}$/u);
const delegatedRoleKey = z.union([
  customRoleKey,
  z.literal("user"),
  z.literal("observer"),
]);
const roleRevision = z.int().min(1).max(2147483647);
const rolePermissions = z.array(z.string().min(1).max(80)).max(32);
const instanceGrantSourceId = z.string().regex(/^[a-z][a-z0-9-]{0,63}$/u);
const instanceGrantSourceRevision = z.string().regex(/^[0-9a-f]{64}$/u);
const instanceGrantRevision = z
  .string()
  .regex(/^[0-9a-f]{32}$/u)
  .nullable();
const instanceGrantLevel = z.enum(["none", "read", "write"]);
const nativeRoleOperation = z.enum([
  "targeted-search",
  "release-grab",
  "movie-addition",
  "series-addition",
  "episode-monitoring",
  "movie-monitoring",
  "series-policy",
  "season-policy",
]);
const customRoleCommand = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("create"),
    roleKey: customRoleKey,
    permissions: rolePermissions,
  }),
  z.strictObject({
    action: z.literal("update"),
    roleKey: customRoleKey,
    expectedRevision: roleRevision,
    permissions: rolePermissions,
  }),
  z.strictObject({
    action: z.literal("delete"),
    roleKey: customRoleKey,
    expectedRevision: roleRevision,
  }),
  z.strictObject({
    action: z.literal("assign"),
    email: adminAccountEmail,
    expectedRoleKey: delegatedRoleKey,
    expectedRoleRevision: roleRevision.nullable(),
    expectedAssignmentRevision: roleRevision,
    roleKey: delegatedRoleKey,
    roleRevision: roleRevision.nullable(),
  }),
  z.strictObject({
    action: z.literal("native-approval"),
    email: adminAccountEmail,
    expectedRoleKey: customRoleKey,
    expectedRoleRevision: roleRevision,
    expectedAssignmentRevision: roleRevision,
    sourceId: instanceGrantSourceId,
    sourceRevision: instanceGrantSourceRevision,
    expectedGrantRevision: z.string().regex(/^[0-9a-f]{32}$/u),
    operation: nativeRoleOperation,
    expectedEpoch: z.uuid().nullable(),
    expectedApprovalRevision: instanceGrantRevision,
    enable: z.boolean(),
  }),
  z.strictObject({
    action: z.literal("source-grant"),
    email: adminAccountEmail,
    expectedRoleKey: customRoleKey,
    expectedRoleRevision: roleRevision,
    expectedAssignmentRevision: roleRevision,
    sourceId: instanceGrantSourceId,
    sourceRevision: instanceGrantSourceRevision,
    expectedLevel: instanceGrantLevel,
    expectedGrantRevision: instanceGrantRevision,
    level: instanceGrantLevel,
  }),
  z.strictObject({
    action: z.literal("disable"),
    email: adminAccountEmail,
    expectedRoleKey: customRoleKey,
    expectedRoleRevision: roleRevision,
    expectedAssignmentRevision: roleRevision,
  }),
]);
const customRoleProof = z.strictObject({
  command: customRoleCommand,
  password: z.string().max(256),
  code: ownMfaCode,
  confirmed: z.literal(true),
});
const customRoleSnapshot = z.strictObject({
  items: z
    .array(
      z.strictObject({
        roleKey: customRoleKey,
        revision: roleRevision,
        permissions: rolePermissions,
        inUse: z.int().nonnegative(),
      }),
    )
    .max(100),
  targets: z
    .array(
      z.strictObject({
        email: z.string().min(1).max(254),
        roleKey: delegatedRoleKey,
        roleRevision: roleRevision.nullable(),
        assignmentRevision: roleRevision,
        nativeApprovals: z
          .array(
            z.strictObject({
              sourceId: instanceGrantSourceId,
              operation: nativeRoleOperation,
              epoch: z.uuid().nullable(),
              revision: instanceGrantRevision,
              writeHeld: z.boolean(),
              valid: z.boolean(),
            }),
          )
          .max(800),
        grants: z
          .array(
            z.strictObject({
              sourceId: instanceGrantSourceId,
              level: instanceGrantLevel,
              revision: instanceGrantRevision,
            }),
          )
          .max(100),
      }),
    )
    .max(50),
  sources: z
    .array(
      z.strictObject({
        id: instanceGrantSourceId,
        kind: z.enum(["sonarr", "radarr"]),
        name: z.string().min(1).max(120),
        revision: instanceGrantSourceRevision,
        writeSupported: z.boolean(),
      }),
    )
    .max(100),
  page: z.int().min(1).max(9999),
  total: z.int().nonnegative(),
});
const customRoleResult = z.strictObject({
  kind: z.enum([
    "created",
    "updated",
    "deleted",
    "assigned",
    "disabled",
    "source-grant-changed",
    "native-approval-changed",
  ]),
});
const mfaPolicyPath = "/api/v1/private/admin/mfa-policy";
const mfaPolicyMode = z.enum(["all", "administrator", "optional"]);
const mfaPolicyViewSchema = z.strictObject({
  mode: mfaPolicyMode,
  revision: z.int().min(1).max(2147483647),
  updatedAtMs: z.int().positive().nullable(),
});
const mfaPolicyChangeSchema = mfaPolicyViewSchema.extend({
  revokedSessions: z.int().nonnegative(),
  revokedGrants: z.int().nonnegative(),
});
const mfaPolicyProofSchema = z.strictObject({
  next: mfaPolicyMode,
  revision: z.int().min(1).max(2147483646),
  password: z.string().max(256),
  code: z.string().regex(/^\d{6}$/u),
  confirmed: z.literal(true),
});
const webRecoveryCodePath = "/api/v1/private/account/recovery-codes";
const webRecoveryCountSchema = z.strictObject({
  remaining: z.int().min(0).max(10),
});
const webRecoveryCodeProofSchema = z.strictObject({
  password: z.string().max(256),
  code: z
    .string()
    .length(6)
    .regex(/^\d{6}$/u),
  confirmed: z.literal(true),
});
const webRecoveryCodeResultSchema = z.strictObject({
  codes: z
    .array(z.string().regex(/^arc1_[A-Za-z0-9_-]{21}[AQgw]$/u))
    .length(10)
    .refine((codes) => new Set(codes).size === 10),
});
const passkeyManagementPath = "/api/v1/private/account/passkeys";
const passkeyMutationPaths = [
  passkeyManagementPath + "/begin",
  passkeyManagementPath + "/complete",
  passkeyManagementPath + "/cancel",
  passkeyManagementPath + "/revoke",
];
const start = "/api/v1/demo/login/password";
const confirm = "/api/v1/demo/login/totp";
const recovery = "/api/v1/demo/login/recovery";
const status = "/api/v1/demo/session";
const mcpConnectionCheckPath = "/api/v1/demo/mcp/connection-check";
const oauthConsentPath = "/api/v1/demo/mcp/oauth-consent";
export const localPrivateMcpConsentPath = "/api/v1/local-mcp/consent";
const consentHandle = /^[a-f0-9]{32}$/u;
const oauthConsentDecision = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("deny") }),
  z.strictObject({
    kind: z.literal("approve"),
    renew: z.literal(true).optional(),
    preferencesRead: z.literal(true).optional(),
    preferencesWrite: z.literal(true).optional(),
    targetedSearch: z.literal(true).optional(),
    supervisionRead: z.literal(true).optional(),
    mediaSearch: z.literal(true).optional(),
    mediaAdd: z.literal(true).optional(),
    seriesAdd: z.literal(true).optional(),
    seriesMonitor: z.literal(true).optional(),
    seriesPolicy: z.literal(true).optional(),
    seasonPolicy: z.literal(true).optional(),
    movieMonitor: z.literal(true).optional(),
    releaseGrab: z.literal(true).optional(),
    sources: z
      .array(z.string().regex(/^[a-z][a-z0-9-]{0,39}$/u))
      .min(1)
      .max(32),
  }),
]);
const oauthGrantsPath = "/api/v1/demo/mcp/oauth-grants";
const revokeOAuthGrantInput = z.strictObject({
  id: z.string().regex(/^[a-f0-9]{32}$/u),
});
const calendarFeedsPath = "/api/v1/demo/library/calendar-feeds";
const calendarFeedPath = "/api/v1/demo/library/calendar-feed.ics";
export const localPrivateCalendarRehearsalPath =
  "/api/v1/local/private-calendar-rehearsal.ics";
const calendarFeedAction = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("issue"),
    selection: demoCalendarFeedSelectionSchema,
  }),
  z.strictObject({
    action: z.literal("rotate"),
    id: z.string().regex(/^[a-f0-9]{32}$/u),
  }),
  z.strictObject({
    action: z.literal("revoke"),
    id: z.string().regex(/^[a-f0-9]{32}$/u),
  }),
]);
export const localDemoSeriesPath = "/api/v1/demo/series";
const passwordInput = z.strictObject({
  email: z.string().max(254),
  password: z.string().max(256),
});
const prolongedPasswordInput = passwordInput.extend({
  prolonged: z.boolean().optional(),
});
const totpInput = z.strictObject({ code: z.string().regex(/^[0-9]{6}$/u) });
const recoveryInput = z.strictObject({
  code: z
    .string()
    .length(27)
    .regex(/^arc1_[A-Za-z0-9_-]{21}[AQgw]$/u),
});
const digestPreferenceInput = z.unknown().transform((input, ctx) => {
  const preference = readDemoDigestPreference(input);
  if (preference !== null) return preference;
  ctx.addIssue({ code: "custom", message: "Invalid digest preference" });
  return z.NEVER;
});
const digestRequestInput = z.union([
  z.strictObject({
    action: z.literal("simulate"),
    at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u),
    expected: digestPreferenceInput,
  }),
  digestPreferenceInput,
]);
const observationId = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);
const observationReadInput = z.union([
  z.strictObject({ id: observationId }),
  z.strictObject({
    ids: z
      .array(observationId)
      .min(1)
      .max(maxDemoInboxReadBatch)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
]);
const draftInput = z.strictObject({
  kind: z.enum(["sonarr", "radarr"]),
  name: z.string().trim().min(1).max(120),
  baseUrl: z.string().max(2048).optional(),
  apiKey: z.string().max(256).optional(),
});
const accessChange = z.strictObject({
  sourceId: z.string().regex(/^[a-z0-9-]{1,48}$/u),
  allow: z.boolean(),
  expected: z.boolean(),
});
type DemoAccessRow = Readonly<{ id: string; label: string; allowed: boolean }>;
const productInput = z.enum(["sonarr", "radarr"]);
const demoReference = z.number().int().positive().max(2_147_483_647);
const privateAdditionQuery = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("references"),
    input: privateAdditionReferenceQuery,
  }),
  z.strictObject({
    kind: z.literal("destination"),
    input: fixtureDestinationChoiceSchema,
  }),
  z.strictObject({
    kind: z.literal("addition"),
    input: fixtureAdditionChoiceSchema,
  }),
  z.strictObject({
    kind: z.literal("simulate"),
    input: privateAdditionSimulationRequest,
  }),
  z.strictObject({
    kind: z.literal("catalogueSearch"),
    input: privateCatalogueSearchInput,
  }),
  z.strictObject({
    kind: z.literal("cataloguePreview"),
    input: privateCatalogueSelectionInput,
  }),
  z.strictObject({
    kind: z.literal("titleSearch"),
    input: fixtureTitlePagedSearchInput,
  }),
  z.strictObject({
    kind: z.literal("titlePage"),
    input: fixtureTitlePageInput,
  }),
  z.strictObject({
    kind: z.literal("movieCollection"),
    input: fixtureMovieCollectionInput,
  }),
  z.strictObject({
    kind: z.literal("movieCollectionRecord"),
    input: fixtureMovieCollectionRecordInput,
  }),
  z.strictObject({
    kind: z.literal("filmRehearsal"),
    input: fixtureFilmRehearsalRequest,
  }),
  z.strictObject({
    kind: z.literal("seriesRehearsalRead"),
    input: fixtureSeriesRehearsalRead,
  }),
  z.strictObject({
    kind: z.literal("seriesRehearsal"),
    input: fixtureSeriesRehearsalRequest,
  }),
  z.strictObject({
    kind: z.literal("seriesBatchRehearsal"),
    input: fixtureSeriesBatchRehearsalRequest,
  }),
  z.strictObject({
    kind: z.literal("titleDestination"),
    input: fixtureTitleDestinationInput,
  }),
  z.strictObject({
    kind: z.literal("titlePresence"),
    input: fixtureTitlePresenceInput,
  }),
  z.strictObject({
    kind: z.literal("titleDetail"),
    input: fixtureTitleSessionDetailInput,
  }),
  z.strictObject({
    kind: z.literal("titlePreview"),
    input: fixtureTitleSessionPreviewInput,
  }),
  z.strictObject({
    kind: z.literal("titleBatch"),
    input: fixtureTitleBatchInput,
  }),
  z.strictObject({
    kind: z.literal("rehearseTitleBatch"),
    input: fixtureTitleBatchRehearsalInput,
  }),
]);
const demoDraftId = z.string().regex(/^arr-[0-9a-f-]{36}$/u);
const renameDraftInput = z.strictObject({
  draftId: demoDraftId,
  expectedName: z.string().min(1).max(120),
  name: z.string().trim().min(1).max(120),
});
const changeDraftAddressInput = z.strictObject({
  draftId: demoDraftId,
  expectedBaseUrl: z.string().max(2048).nullable(),
  baseUrl: z.string().max(2048),
});
const addDraftKeyInput = z.strictObject({
  draftId: demoDraftId,
  expectedBaseUrl: z.string().min(1).max(2048),
  apiKey: z.string().regex(/^[!-~]{1,256}$/u),
});
const probeInput = z.union([
  z.strictObject({ action: z.literal("readiness"), draftId: demoDraftId }),
  z.strictObject({ kind: productInput }),
  z.strictObject({
    kind: productInput,
    profileId: demoReference,
    folderId: demoReference,
  }),
  z.strictObject({
    draftId: demoDraftId,
    kind: productInput,
    profileId: demoReference,
    folderId: demoReference,
  }),
]);
const maxBody = 4096;
const security = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};

async function replyDemoRead<T>(
  response: ServerResponse,
  stillSignedIn: () => Promise<boolean>,
  read: (context: DemoReadContext) => Promise<T>,
) {
  const stop = new AbortController();
  const abort = () => stop.abort();
  response.once("close", abort);
  try {
    const result = await read({ signal: stop.signal, stillSignedIn });
    if (response.destroyed) return;
    if (!(await stillSignedIn())) return reply(response, 401);
    return reply(response, 200, undefined, result);
  } finally {
    response.off("close", abort);
  }
}

function reply(
  response: ServerResponse,
  statusCode: number,
  cookieFields?: string | readonly string[],
  data?: unknown,
) {
  if (response.destroyed || response.headersSent) return;
  response
    .writeHead(statusCode, {
      ...security,
      Connection: "close",
      ...(cookieFields === undefined
        ? {}
        : {
            "Set-Cookie":
              typeof cookieFields === "string"
                ? cookieFields
                : [...cookieFields],
          }),
      ...(data === undefined
        ? {}
        : { "Content-Type": "application/json; charset=utf-8" }),
    })
    .end(data === undefined ? undefined : JSON.stringify(data));
}

function publicDraft(draft: ArrDraft): ArrDraft {
  return {
    id: draft.id,
    kind: draft.kind,
    name: draft.name,
    state: "draft",
    hasApiKey: draft.hasApiKey,
  };
}

function publicDemoDefaults(value: ArrDemoDefaults): ArrDemoDefaults {
  return {
    provenance: "local-fixture",
    profile: { id: value.profile.id, name: value.profile.name },
    folder: { id: value.folder.id, path: value.folder.path },
  };
}

function demoLibrarySearch(rawQuery: string, snapshot: DemoLibraryResult) {
  if (rawQuery.length > 2400) return null;
  const values = new URLSearchParams(rawQuery);
  const known = ["kind", "source", "title", "year", "after", "limit"] as const;
  for (const [key] of values) {
    if (
      !known.some((expected) => key === expected) ||
      values.getAll(key).length !== 1
    )
      return null;
  }
  const input = {
    kind: values.get("kind"),
    source: values.get("source") ?? undefined,
    title: values.get("title") ?? undefined,
    after: values.get("after") ?? undefined,
    limit: values.get("limit"),
    year: values.get("year"),
  };
  if (input.limit !== null && !/^[1-9][0-9]{0,2}$/.test(input.limit))
    return null;
  if (input.year !== null && !/^[1-9][0-9]{3}$/.test(input.year)) return null;
  const parsed = demoLibraryQuerySchema.safeParse({
    ...input,
    year: input.year === null ? undefined : Number(input.year),
    limit: input.limit === null ? undefined : Number(input.limit),
  });
  if (!parsed.success) return null;
  const { kind, source, title, year, after, limit } = parsed.data;
  return queryDemoLibrary(snapshot, {
    kind,
    ...(source === undefined ? {} : { source }),
    ...(title === undefined ? {} : { title }),
    ...(year === undefined ? {} : { year }),
    ...(after === undefined ? {} : { after }),
    ...(limit === undefined ? {} : { limit }),
  });
}

const emptyFixtureAction = z.strictObject({});
const publicationAction = z.strictObject({
  action: z.enum(["publish", "grant", "revoke", "withdraw"]),
  expectedGeneration: z.union([z.literal("initial"), z.uuid()]),
});

/** Opt-in IPv4 loopback fixture routes only. Never mount on normal startup. */
type FixtureDraftPublication = Pick<
  ReturnType<typeof createIsolatedArrPublication>,
  "inspect" | "change"
>;

type FixtureDraftPreview = Readonly<{
  draftId: string;
  validate: (
    userId: string,
  ) => Promise<
    | Readonly<{ state: "not-validated" | "unavailable" }>
    | Readonly<{ state: "validated"; sourceId: string }>
  >;
  read: (
    userId: string,
  ) => Promise<
    | Readonly<{ state: "not-validated" | "unavailable" }>
    | Readonly<{ state: "available"; library: DemoLibraryResult }>
  >;
}>;

type FixtureDraftMember = FixtureDraftPreview & {
  publication: FixtureDraftPublication;
  readReferences?: (userId: string) => Promise<FixtureSourceReferences | null>;
  previewAddition?: (
    userId: string,
    choice: z.infer<typeof fixtureAdditionChoiceSchema>,
  ) => Promise<z.infer<typeof fixtureAdditionPreviewSchema> | null>;
  previewDestination?: (
    userId: string,
    choice: z.infer<typeof fixtureDestinationChoiceSchema>,
  ) => Promise<z.infer<typeof fixtureDestinationPreviewSchema> | null>;
};

function makeConsentSessionGuard(
  resolveSession: (token: string) => Promise<{ userId: string } | null>,
  token: string,
  userId: string,
) {
  return async () => (await resolveSession(token))?.userId === userId;
}

export function createLocalWebLoginRoutes(
  options: Readonly<{
    privateReadiness?: () => Promise<boolean>;
    readAccountSecurityNotifications?: (
      actor: string,
      digest: Uint8Array,
    ) => Promise<unknown>;
    ownMfaLifecycle?: Readonly<{
      read: (actor: string, digest: Uint8Array) => Promise<unknown>;
      begin: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        password: unknown,
        signal: AbortSignal,
      ) => Promise<unknown>;
      confirm: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        token: unknown,
        code: unknown,
        signal: AbortSignal,
      ) => Promise<boolean>;
      cancel: (actor: string, digest: Uint8Array, token: unknown) => void;
      remove: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        signal: AbortSignal,
      ) => Promise<boolean>;
      changePassword: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        current: unknown,
        next: unknown,
        repeat: unknown,
        signal: AbortSignal,
      ) => Promise<boolean>;
    }>;
    webAccountAdministration?: Readonly<{
      read: (actor: string, digest: Uint8Array) => Promise<unknown>;
      mutate: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        command: unknown,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        signal: AbortSignal,
      ) => Promise<unknown>;
    }>;
    webCustomRoleAdministration?: Readonly<{
      read: (
        actor: string,
        digest: Uint8Array,
        page: number,
      ) => Promise<unknown>;
      mutate: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        command: unknown,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        signal: AbortSignal,
      ) => Promise<unknown>;
    }>;
    mfaPolicyManagement?: Readonly<{
      read: (actor: string, digest: Uint8Array) => Promise<unknown>;
      change: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        next: unknown,
        revision: unknown,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        signal: AbortSignal,
      ) => Promise<unknown>;
    }>;
    webRecoveryCodeManagement?: Readonly<{
      count: (actor: string, digest: Uint8Array) => Promise<unknown>;
      generate: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        signal: AbortSignal,
      ) => Promise<readonly string[] | null>;
    }>;
    passkeyManagement?: Readonly<{
      list: (actor: string, digest: Uint8Array) => Promise<unknown>;
      begin: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        password: unknown,
        code: unknown,
        signal: AbortSignal,
      ) => Promise<{
        token: string;
        options: PublicKeyCredentialCreationOptionsJSON;
      } | null>;
      complete: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        token: string,
        response: RegistrationResponseJSON,
        signal: AbortSignal,
      ) => Promise<boolean>;
      revoke: (
        peer: string,
        actor: string,
        digest: Uint8Array,
        id: string,
        password: unknown,
        code: unknown,
        signal: AbortSignal,
      ) => Promise<boolean>;
      cancel: (actor: string, digest: Uint8Array, token: string) => void;
    }>;
    changeOwnWebPassword?: (
      peer: string,
      actor: string,
      digest: Uint8Array,
      current: unknown,
      next: unknown,
      repeat: unknown,
      code: unknown,
      signal: AbortSignal,
    ) => Promise<boolean>;
    readSessionCookieLifetime?: (token: string) => Promise<number | null>;
    touchLocalWebSession?: (
      actor: string,
      digest: Uint8Array,
    ) => Promise<boolean>;
    readLocalWebSessions?: (
      actor: string,
      digest: Uint8Array,
      page: number,
    ) => Promise<unknown>;
    revokeLocalWebSessions?: (
      actor: string,
      digest: Uint8Array,
      target: Readonly<{ id: string }> | Readonly<{ all: true }>,
    ) => Promise<unknown>;
    readLocalAccountDirectory?: (
      actor: string,
      digest: Uint8Array,
      page: number,
    ) => Promise<unknown>;
    privateSystemHealth?: (
      actor: string,
      token: string,
      permit: { signal: AbortSignal; stillSignedIn: () => Promise<boolean> },
    ) => Promise<
      Awaited<
        ReturnType<
          ReturnType<
            typeof import("../application/private-system-health.js").createPrivateSystemHealth
          >
        >
      >
    >;
    privateMetrics?: Readonly<{
      authorize: (rawHeaders: readonly string[]) => boolean;
      read: () => Promise<string | null>;
    }>;
    port: number;
    /** Explicit production-shaped transport. The caller must own the
     * verified installation and session lifecycle. */
    trustedEdge?: Readonly<{
      origin: string;
      proxyAddresses: readonly string[];
      cookieBindingKey: KeyObject;
    }>;
    revokeSession?: (token: string, userId: string) => Promise<boolean>;
    productionOAuthLoginNavigation?: true;
    login: Login;
    resolveSession: (token: string) => Promise<{ userId: string } | null>;
    // This guard is required for OAuth write consent: local browser admission
    // must still hold synchronously after the DB writer takes its lock.
    isSessionIssued?: (token: string) => boolean;
    checkMcpConnection?: () => ReturnType<
      typeof checkLocalFixtureMcpConnection
    >;
    oauthConsent?: Pick<
      ReturnType<typeof createLocalFixtureConsentRequests>,
      "preview" | "decide"
    >;
    privateMcpConsent?: Pick<
      ReturnType<typeof createLocalPrivateWebConsentRequests>,
      "preview" | "decideBound"
    >;
    oauthGrants?: Pick<
      ReturnType<typeof createLocalFixtureOAuthGrants>,
      "list" | "revoke"
    >;
    readInstallationDiagnostics?: (actorId: string) => Promise<
      | Readonly<{ state: "forbidden" | "unavailable" }>
      | Readonly<{
          state: "available";
          report: Omit<DemoInstallationDiagnostics, "readiness">;
        }>
    >;

    readSeries?: (userId: string) => unknown;
    readMovies?: (userId: string) => unknown;
    readLibrary?: (
      userId: string,
    ) => DemoLibraryResult | null | Promise<DemoLibraryResult | null>;
    readSourceDiagnostics?: (
      userId: string,
    ) => Promise<z.infer<typeof localArrDiagnosticSnapshot> | null>;
    readWorks?: (
      userId: string,
    ) => DemoWorksResult | null | Promise<DemoWorksResult | null>;
    fixtureDraftPublication?: FixtureDraftPublication;
    fixtureDraftPreview?: FixtureDraftPreview;
    fixtureDraftMembers?: readonly FixtureDraftMember[];
    previewFixtureAdditionBatch?: (
      userId: string,
      input: z.infer<typeof fixtureAdditionBatchChoice>,
    ) => Promise<z.infer<typeof fixtureAdditionBatchResult> | null>;
    privateSourceSetup?: boolean;
    productionNativeAdditions?: boolean;
    productionNativeMonitoring?: boolean;
    productionNativeGroupMonitoring?: boolean;
    productionNativePolicyMonitoring?: boolean;
    productionTargetedSearch?: boolean;
    productionScheduler?: boolean;
    productionQualityGoalScheduler?: boolean;
    productionQualityGoalSeries?: boolean;
    productionQualityGoalFilmReferences?: boolean;
    productionNativeReleaseGrab?: boolean;
    readBusinessCapabilities?: (
      actor: string,
      digest: Uint8Array,
    ) => Promise<ReturnType<
      typeof import("../application/custom-web-action-policy.js").projectProductionBusinessCapabilities
    > | null>;
    activeConnections?: ReturnType<typeof createActiveArrConnections>;
    privateDraftAddition?: ReturnType<typeof createPrivateArrDraftAddition>;
    previewPrivateDestination?: ReturnType<
      typeof createApprovedPrivateArrDestinationPreview
    >;
    inspectPrivateDraft?: LocalPrivateDraftInspection;
    drafts?: Readonly<{
      list: (userId: string) => Promise<ArrDraftList | null>;
      rename?: (
        userId: string,
        value: z.infer<typeof renameDraftInput>,
      ) => Promise<"changed" | "stale" | "forbidden" | "invalid" | null>;
      changeAddress?: (
        userId: string,
        value: z.infer<typeof changeDraftAddressInput>,
      ) => Promise<"changed" | "stale" | "forbidden" | "invalid" | null>;
      addKey?: (
        userId: string,
        value: z.infer<typeof addDraftKeyInput>,
      ) => Promise<"changed" | "stale" | "forbidden" | "invalid" | null>;
      saveDemoDefaults?: (
        userId: string,
        value: Readonly<{
          draftId: string;
          kind: "sonarr" | "radarr";
          profileId: number;
          profileName: string;
          folderId: number;
          folderPath: string;
        }>,
      ) => Promise<ArrDemoDefaults | null>;
      references?: (kind: "sonarr" | "radarr") => Promise<unknown>;
      probe?: (
        kind: "sonarr" | "radarr",
      ) => Promise<{ state: string; version?: string }>;
      create: (
        userId: string,
        input: z.infer<typeof draftInput>,
      ) => Promise<ArrDraft | null>;
      createBound?: (
        userId: string,
        input: z.infer<typeof draftInput>,
        digest: Uint8Array,
      ) => Promise<ArrDraft | null>;
    }>;
    readSeriesEpisodes?: (
      userId: string,
      selection: DemoSeriesSelection,
      positions?: readonly DemoEpisodePosition[],
    ) => Promise<DemoSeriesEpisodes | null>;
    readSeriesSettings?: DemoSeriesSettingsReader;
    readSeriesSeasons?: (
      userId: string,
      selection: DemoSeriesSelection,
    ) => Promise<DemoSeriesSeasons | null>;
    readMissingEpisodes?: (
      userId: string,
    ) => Promise<DemoMissingEpisodes | null>;
    monitoringSimulations?: ReturnType<
      typeof createDemoMonitoringSimulationJournal
    >;
    readMonitoringHistory?: (
      userId: string,
    ) => Promise<DemoMonitoringHistory | null>;
    readPrivateMonitoringRule?: PrivateMonitoringReviewReader;
    listPrivateMonitoringRules?: PrivateMonitoringListReader;
    readMonitoringUndo?: (
      userId: string,
      args: DemoMonitoringUndoRequest,
    ) => Promise<DemoMonitoringUndoPreview | null>;
    readMixedMonitoringBatch?: (
      userId: string,
      request: DemoMixedMonitoringBatchRequest,
    ) => Promise<DemoSeriesMonitoringBatchResult | null>;
    readSeriesMonitoringBatch?: (
      userId: string,
      request: DemoSeriesMonitoringBatchRequest,
    ) => Promise<DemoSeriesMonitoringBatchResult | null>;
    readSeriesActivation?: (
      userId: string,
      request: DemoSeriesActivationRequest,
    ) => Promise<DemoSeriesActivationResult | null>;
    readSeriesPause?: (
      userId: string,
      request: DemoSeriesPauseRequest,
    ) => Promise<DemoSeriesPauseResult | null>;
    readMonitoringEvidence?: (
      userId: string,
      source: string,
    ) => Promise<DemoMonitoringEvidence | null>;
    readMonitoringSummary?: (
      userId: string,
    ) => Promise<DemoMonitoringSummary | null>;
    digestPreferences?: ReturnType<typeof createDemoDigestPreferences>;
    readComparisonHistory?: (
      userId: string,
    ) => Promise<DemoComparison[] | "unavailable" | null>;
    observationReadState?: ReturnType<typeof createDemoObservationReadState>;
    calendarFeeds?: ReturnType<typeof createDemoPrivateCalendarFeeds>;
    /** Explicitly injected by an isolated rehearsal, never enabled by startup. */
    privateCalendarRehearsal?: Readonly<{
      render: (secret: string) => Promise<string | null>;
    }>;
    readCalendar?: (userId: string) => Promise<DemoCalendar | null>;
    readMissingFilms?: (userId: string) => Promise<DemoMissingFilms | null>;
    simulateEpisodeRelease?: (
      userId: string,
      input: DemoEpisodeReleaseSimulationRequest,
      stillSignedIn: () => Promise<boolean>,
    ) => Promise<DemoEpisodeReleaseSimulationResult>;
    readEpisodeReleaseFollowup?: (
      userId: string,
      input: DemoEpisodeReleaseReceiptRequest,
      stillSignedIn: () => Promise<boolean>,
    ) => Promise<DemoEpisodeReleaseFollowupResult>;
    readEpisodeReleaseReceipt?: (
      userId: string,
      input: DemoEpisodeReleaseReceiptRequest,
    ) => Promise<DemoEpisodeReleaseReceiptResult>;
    batchSimulationFixture?: Readonly<{
      followup?: (
        userId: string,
        input: unknown,
        stillSignedIn: () => Promise<boolean>,
      ) => Promise<DemoEpisodeBatchFollowupResult>;
      prepare: (
        userId: string,
        input: unknown,
        stillSignedIn: () => Promise<boolean>,
      ) => Promise<DemoEpisodeBatchPrepareResult>;
      confirm: (
        userId: string,
        input: unknown,
        stillSignedIn: () => Promise<boolean>,
      ) => Promise<DemoEpisodeBatchConfirmResult>;
      read: (
        userId: string,
        input: unknown,
        stillSignedIn: () => Promise<boolean>,
      ) => Promise<DemoEpisodeBatchReceiptResult>;
    }>;
    reviewEpisodeReleaseBatch?: (
      userId: string,
      input: DemoEpisodeReleaseBatchRequest,
      context: DemoReadContext,
    ) => Promise<DemoEpisodeReleaseBatchResult>;
    reviewEpisodeRelease?: (
      userId: string,
      input: DemoEpisodeReleaseReviewRequest,
      context: DemoReadContext,
    ) => Promise<DemoAdmitted<DemoEpisodeReleaseReviewResult>>;
    readIsolatedNativeHistory?: (
      userId: string,
      input: IsolatedNativeHistoryRequest,
      context: DemoReadContext,
    ) => Promise<DemoAdmitted<IsolatedNativeHistoryResult>>;
    readIsolatedReceiptHistory?: (
      userId: string,
      input: IsolatedReceiptHistoryRequest,
      context: DemoReadContext,
    ) => Promise<DemoAdmitted<IsolatedReceiptHistoryResult>>;
    readIsolatedReleasePage?: (
      userId: string,
      input: IsolatedReleasePageRequest,
      context: DemoReadContext & { credential: string },
    ) => Promise<DemoAdmitted<IsolatedReleasePage>>;
    readIsolatedReleaseComparison?: (
      userId: string,
      input: IsolatedReleaseComparisonRequest,
      context: DemoReadContext,
    ) => Promise<DemoAdmitted<IsolatedReleaseComparison>>;
    readEpisodeReleasePage?: (
      userId: string,
      input: DemoEpisodeReleaseRequest,
      context: DemoReadContext,
    ) => Promise<DemoAdmitted<DemoEpisodeReleaseResult>>;
    filmSimulation?: {
      followup?(
        owner: string,
        input: DemoFilmReceiptInput,
        stillSignedIn: () => Promise<boolean>,
      ): Promise<DemoFilmFollowupResult>;
      prepare(
        owner: string,
        input: DemoFilmPrepareInput,
        stillSignedIn: () => Promise<boolean>,
      ): Promise<DemoFilmPrepare>;
      confirm(
        owner: string,
        input: DemoFilmConfirmInput,
        stillSignedIn: () => Promise<boolean>,
      ): Promise<DemoFilmConfirm>;
      read(
        owner: string,
        input: DemoFilmReceiptInput,
        stillSignedIn: () => Promise<boolean>,
      ): Promise<DemoFilmReceipt>;
    };
    reviewFilmRelease?: (
      userId: string,
      input: DemoFilmReviewInput,
      context: DemoReadContext,
    ) => Promise<DemoAdmitted<DemoFilmReview>>;
    readReleasePage?: (
      userId: string,
      input: DemoReleasePageInput,
      context: DemoReadContext,
    ) => Promise<DemoAdmitted<DemoReleasePage>>;
    fixtureHealth?: Readonly<{
      read: (userId: string) => Promise<DemoHealthResult | null>;
      refresh: (
        scenario:
          | "restore"
          | "failure"
          | "calendar-shift"
          | "file-appearance"
          | "calendar-inbox",
      ) => Promise<boolean>;
    }>;
    readFixtureMovieTags?: (userId: string, source: string) => Promise<unknown>;
    readFixtureMovieRegistration?: (
      userId: string,
      movieId: DemoMovieMatch["id"],
      source: string,
    ) => Promise<DemoMovieRegistration | null>;
    readFixtureDestinationReferences?: (source: string) => Promise<unknown>;
    fixtureObserverAccess?: Readonly<{
      list: (actor: string) => readonly DemoAccessRow[] | null;
      change: (
        actor: string,
        input: z.infer<typeof accessChange>,
      ) => "changed" | "forbidden" | "conflict";
    }>;
    page?: Readonly<{
      html: string;
      assets: ReadonlyMap<
        string,
        Readonly<{ contentType: string; body: Uint8Array }>
      >;
    }>;
  }>,
) {
  const {
    privateMetrics,
    privateSystemHealth,
    privateReadiness,
    readAccountSecurityNotifications,
    ownMfaLifecycle,
    webAccountAdministration,
    webCustomRoleAdministration,
    mfaPolicyManagement,
    webRecoveryCodeManagement,
    passkeyManagement,
    changeOwnWebPassword,
    touchLocalWebSession,
    readLocalWebSessions,
    revokeLocalWebSessions,
    readLocalAccountDirectory,
    port,
    login,
    resolveSession,
    isSessionIssued,
    oauthGrants,
    oauthConsent,
    privateMcpConsent,
    checkMcpConnection,
    readInstallationDiagnostics,
    readSeries,
    readMovies,
    readLibrary,
    readSourceDiagnostics,
    readSeriesSeasons,
    readSeriesSettings,
    readSeriesEpisodes,
    readWorks,
    readMissingFilms,
    readCalendar,
    calendarFeeds,
    privateCalendarRehearsal,
    digestPreferences,
    observationReadState,
    readComparisonHistory,
    readMissingEpisodes,
    readMonitoringSummary,
    readMonitoringEvidence,
    readSeriesPause,
    readSeriesActivation,
    readSeriesMonitoringBatch,
    readMixedMonitoringBatch,
    readMonitoringHistory,
    readPrivateMonitoringRule,
    listPrivateMonitoringRules,
    readMonitoringUndo,
    monitoringSimulations,
    readIsolatedReleaseComparison,
    readIsolatedReleasePage,
    readIsolatedNativeHistory,
    readIsolatedReceiptHistory,
    readEpisodeReleasePage,
    reviewEpisodeRelease,
    reviewEpisodeReleaseBatch,
    batchSimulationFixture,
    simulateEpisodeRelease,
    readEpisodeReleaseReceipt,
    readEpisodeReleaseFollowup,
    readReleasePage,
    reviewFilmRelease,
    filmSimulation,
    drafts,
    fixtureDraftPreview,
    fixtureDraftPublication,
    fixtureDraftMembers,
    previewFixtureAdditionBatch,
    fixtureObserverAccess,
    fixtureHealth,
    readFixtureDestinationReferences,
    privateSourceSetup,
    productionNativeAdditions,
    productionNativeMonitoring,
    productionNativeGroupMonitoring,
    productionNativePolicyMonitoring,
    productionTargetedSearch,
    productionScheduler,
    productionQualityGoalScheduler,
    productionQualityGoalSeries,
    productionQualityGoalFilmReferences,
    productionNativeReleaseGrab,
    readBusinessCapabilities,
    activeConnections,
    previewPrivateDestination,
    inspectPrivateDraft,
    privateDraftAddition,
    readFixtureMovieRegistration,
    readFixtureMovieTags,
    page,
  } = options;
  // Trusted-edge mode is an explicit capability, not a way to expose
  // historical demonstration/fixture callbacks. The allowlist grows only
  // with independently qualified production services.
  const trustedEdge = options.trustedEdge;
  if (trustedEdge) {
    const allowed = new Set([
      "port",
      "trustedEdge",
      "revokeSession",
      "productionOAuthLoginNavigation",
      "login",
      "resolveSession",
      "isSessionIssued",
      "privateReadiness",
      "privateMetrics",
      "privateSystemHealth",
      "readAccountSecurityNotifications",
      "ownMfaLifecycle",
      "webAccountAdministration",
      "webCustomRoleAdministration",
      "mfaPolicyManagement",
      "webRecoveryCodeManagement",
      "passkeyManagement",
      "changeOwnWebPassword",
      "readSessionCookieLifetime",
      "touchLocalWebSession",
      "readLocalWebSessions",
      "revokeLocalWebSessions",
      "readLocalAccountDirectory",
      "privateSourceSetup",
      "productionNativeAdditions",
      "productionNativeMonitoring",
      "productionNativeGroupMonitoring",
      "productionNativePolicyMonitoring",
      "productionTargetedSearch",
      "productionScheduler",
      "productionQualityGoalScheduler",
      "productionQualityGoalSeries",
      "productionQualityGoalFilmReferences",
      "productionNativeReleaseGrab",
      "readBusinessCapabilities",
      "activeConnections",
      "privateDraftAddition",
      "previewPrivateDestination",
      "inspectPrivateDraft",
      "drafts",
      "page",
      "readInstallationDiagnostics",
    ]);
    if (
      !options.revokeSession ||
      !trustedEdge.cookieBindingKey ||
      Object.keys(options).some(
        (key) =>
          !allowed.has(key) &&
          options[key as keyof typeof options] !== undefined,
      )
    )
      throw new Error("Unqualified Web capability in trusted edge mode");
  }
  const transport = createWebBrowserAdmission(
    trustedEdge
      ? {
          kind: "trusted-https-edge",
          ...trustedEdge,
          extendedSessions: !!options.readSessionCookieLifetime,
        }
      : { kind: "loopback", port, privateLoginNavigation: !!privateMcpConsent },
  );
  // Health probes from the container itself have exactly two non-sensitive
  // GET endpoints; no session, catalogue, setup or mutation bypasses the edge.
  const localHealth = trustedEdge
    ? createWebBrowserAdmission({ kind: "loopback", port })
    : undefined;
  const recoveryEnabled =
    !!trustedEdge && typeof login.completeRecoveryBrowser === "function";
  const extendedEnabled =
    !!trustedEdge &&
    recoveryEnabled &&
    typeof options.readSessionCookieLifetime === "function";
  const passkeyEnabled =
    extendedEnabled &&
    !!passkeyManagement &&
    typeof login.beginPasskeyBrowser === "function" &&
    typeof login.completePasskeyBrowser === "function";
  const passwordOnlyEnabled =
    extendedEnabled && typeof login.completePasswordOnlyBrowser === "function";
  const loginEnrollmentEnabled =
    passkeyEnabled &&
    typeof login.beginFirstFactorBrowser === "function" &&
    typeof login.confirmFirstFactorBrowser === "function";
  const loginPage = trustedEdge
    ? loginEnrollmentEnabled
      ? options.productionOAuthLoginNavigation
        ? productionEnrollmentOAuthLoginPage
        : productionEnrollmentWebLoginPage
      : passkeyEnabled
        ? options.productionOAuthLoginNavigation
          ? productionPasskeyOAuthLoginPage
          : productionPasskeyWebLoginPage
        : extendedEnabled
          ? options.productionOAuthLoginNavigation
            ? productionExtendedOAuthLoginPage
            : productionExtendedWebLoginPage
          : options.productionOAuthLoginNavigation
            ? recoveryEnabled
              ? productionOAuthRecoveryLoginPage
              : productionOAuthLoginPage
            : recoveryEnabled
              ? productionWebRecoveryLoginPage
              : productionWebLoginPage
    : { html: localWebLoginPage, policy: localWebLoginPagePolicy };
  const { origin: webOrigin, cookies } = transport;
  const memberPreviews = new Map<string, FixtureDraftPreview>();
  const memberPublications = new Map<string, FixtureDraftPublication>();
  const memberIds = new Set<string>();
  const activeEpisodeReaders = new Set<string>();
  const memberReferences = new Map<
    string,
    NonNullable<FixtureDraftMember["readReferences"]>
  >();
  const memberDestinationPreviews = new Map<
    string,
    NonNullable<FixtureDraftMember["previewDestination"]>
  >();
  const memberAdditionPreviews = new Map<
    string,
    NonNullable<FixtureDraftMember["previewAddition"]>
  >();
  const additionMemberIds: string[] = [];
  const referenceMemberIds: string[] = [];
  for (const member of fixtureDraftMembers ?? []) {
    if (
      memberIds.size >= 4 ||
      !/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(
        member.draftId,
      ) ||
      memberIds.has(member.draftId)
    )
      throw new Error("Invalid isolated fixture draft routes");
    memberIds.add(member.draftId);
    const path = localArrDraftApiPath + "/" + member.draftId;
    memberPreviews.set(path + "/library-preview", member);
    memberPublications.set(path + "/library-publication", member.publication);
    if (member.previewDestination && member.readReferences)
      memberDestinationPreviews.set(
        path + "/destination-preview",
        member.previewDestination,
      );
    if (
      member.previewAddition &&
      member.previewDestination &&
      member.readReferences
    ) {
      memberAdditionPreviews.set(
        path + "/addition-preview",
        member.previewAddition,
      );
      additionMemberIds.push(member.draftId);
    }
    if (member.readReferences) {
      referenceMemberIds.push(member.draftId);
      memberReferences.set(
        path + "/destination-references",
        member.readReferences,
      );
    }
  }
  const allowsMutation = (request: IncomingMessage) =>
    transport.mutationClient(request) !== null;

  const oauthConsentCsrfKey =
    oauthConsent || privateMcpConsent ? randomBytes(32) : null;
  const oauthCsrfKey = oauthGrants ? randomBytes(32) : null;
  const csrfKey = drafts || fixtureHealth ? randomBytes(32) : null;
  const calendarCsrfKey = calendarFeeds ? randomBytes(32) : null;
  const calendarCsrf = (token: string) =>
    calendarCsrfKey === null
      ? null
      : createHmac("sha256", calendarCsrfKey)
          .update(token, "utf8")
          .digest("base64url");
  const digestCsrfKey = digestPreferences ? randomBytes(32) : null;
  const inboxCsrfKey = observationReadState ? randomBytes(32) : null;
  const digestCsrf = (token: string) =>
    digestCsrfKey === null
      ? null
      : createHmac("sha256", digestCsrfKey)
          .update(token, "utf8")
          .digest("base64url");
  let probeRunning = false;
  let mcpCheckRunning = false;
  let privateCalendarReads = 0;
  const csrfFor = (token: string) =>
    csrfKey === null
      ? null
      : createHmac("sha256", csrfKey).update(token, "utf8").digest("base64url");

  return async (request: IncomingMessage, response: ServerResponse) => {
    const probe =
      request.method === "GET" &&
      (request.url === "/health/live" || request.url === "/health/ready");
    if (
      !transport.admitsRequest(request) &&
      !(probe && localHealth?.admitsRequest(request))
    )
      return reply(response, 403);

    // Only session establishment, logout and a separately bound inactive
    // draft creation are writable. Activation, other source mutations and
    // OAuth consent require independent production admission.
    if (
      trustedEdge &&
      request.method !== "GET" &&
      !(
        request.method === "POST" &&
        ([start, confirm, "/api/v1/session/logout"].includes(
          request.url ?? "",
        ) ||
          (request.url === "/api/v1/private/account/password" &&
            !!changeOwnWebPassword) ||
          (request.url === "/api/v1/private/web-session/activity" &&
            !!touchLocalWebSession) ||
          (request.url === "/api/v1/private/web-sessions/revoke" &&
            !!revokeLocalWebSessions &&
            !!readLocalWebSessions) ||
          (loginEnrollmentEnabled &&
            (request.url === loginEnrollmentBeginPath ||
              request.url === loginEnrollmentConfirmPath)) ||
          (passwordOnlyEnabled && request.url === passwordOnlyPath) ||
          (passkeyEnabled &&
            (request.url === passkeyOptionsPath ||
              request.url === passkeyLoginPath)) ||
          (!!ownMfaLifecycle &&
            ownMfaMutationPaths.includes(request.url ?? "")) ||
          (!!webAccountAdministration &&
            request.url === webAdminAccountsPath + "/command") ||
          (!!webCustomRoleAdministration &&
            request.url === webCustomRolesPath + "/command") ||
          (!!mfaPolicyManagement &&
            request.url === mfaPolicyPath + "/change") ||
          (!!webRecoveryCodeManagement &&
            request.url === webRecoveryCodePath + "/generate") ||
          (!!passkeyManagement &&
            passkeyMutationPaths.includes(request.url ?? "")) ||
          (recoveryEnabled && request.url === recovery) ||
          (request.url === localArrDraftApiPath &&
            drafts?.createBound !== undefined) ||
          (!!activeConnections &&
            (request.url === activeArrConnectionsPath ||
              request.url === activeArrReviewPath ||
              request.url === activePersonalPreferencePath)))
      )
    )
      return reply(response, 404);

    if (request.url === "/health/live" || request.url === "/health/ready") {
      if (request.method !== "GET") return reply(response, 405);
      if (request.url === "/health/live")
        return reply(response, 200, undefined, { status: "ok" });
      const ready = privateReadiness
        ? await privateReadiness().catch(() => false)
        : false;
      return reply(response, ready ? 200 : 503, undefined, {
        status: ready ? "ok" : "not_ready",
      });
    }
    if (request.url === "/metrics") {
      if (!privateMetrics || request.method !== "GET")
        return reply(response, 404);
      if (!privateMetrics.authorize(request.rawHeaders)) {
        response
          .writeHead(401, {
            ...security,
            Connection: "close",
            "WWW-Authenticate": "Bearer",
          })
          .end();
        return;
      }
      const result = await privateMetrics.read().catch(() => null);
      if (result === null) return reply(response, 503);
      if (response.destroyed) return;
      response
        .writeHead(200, {
          ...security,
          Connection: "close",
          "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
        })
        .end(result);
      return;
    }
    if (trustedEdge && request.method === "GET") {
      const asset = productionPwaAsset(request.url);
      if (asset)
        return response
          .writeHead(200, {
            ...security,
            Connection: "close",
            "Content-Type": asset.contentType,
            ...("worker" in asset
              ? {
                  "Service-Worker-Allowed": "/",
                  "Content-Security-Policy":
                    "default-src 'none'; script-src 'self'; connect-src 'self'",
                }
              : {}),
          })
          .end(asset.body);
    }
    if (request.method === "GET" && request.url === "/login") {
      return response
        .writeHead(200, {
          ...security,
          Connection: "close",
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy": loginPage.policy,
        })
        .end(loginPage.html);
    }

    try {
      if (trustedEdge && request.url === "/api/v1/session/logout") {
        if (!allowsMutation(request) || request.method !== "POST")
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          z.strictObject({}),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (
          session &&
          token !== null &&
          !(await options.revokeSession!(token, session.userId))
        )
          return reply(response, 503);
        return reply(response, 204, [
          cookies.expire("session"),
          cookies.expire("challenge"),
        ]);
      }
      if (
        trustedEdge &&
        (request.url ?? "").startsWith("/api/v1/local/calendar-feed/")
      )
        return reply(response, 404);
      if (
        request.url === "/api/v1/admin/accounts" ||
        request.url?.startsWith("/api/v1/admin/accounts?")
      ) {
        if (
          request.method !== "GET" ||
          !readLocalAccountDirectory ||
          !isSessionIssued
        )
          return reply(response, 404);
        const path =
          /^\/api\/v1\/admin\/accounts(?:\?page=([1-9]\d{0,3}))?$/u.exec(
            request.url,
          );
        if (!path) return reply(response, 400);
        const page = Number(path[1] ?? "1");
        const token = cookies.read("session", request.rawHeaders);
        if (!token || (!trustedEdge && !isSessionIssued(token)))
          return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        let result: unknown;
        try {
          result = await readLocalAccountDirectory(
            session.userId,
            digest,
            page,
          );
        } finally {
          digest.fill(0);
        }
        if (
          !isSessionIssued(token) ||
          (await resolveSession(token))?.userId !== session.userId ||
          !isSessionIssued(token)
        )
          return reply(response, 401);
        if (result === null) return reply(response, 403);
        const directorySchema = z
          .strictObject({
            page: z.int().min(1).max(9999),
            total: z.int().positive(),
            items: z
              .array(
                z.strictObject({
                  email: z
                    .string()
                    .min(3)
                    .max(254)
                    .refine(
                      (v) =>
                        v === v.toLowerCase() &&
                        !/\p{C}/u.test(v) &&
                        /^[^\s@]+@[^\s@]+$/u.test(v),
                    ),
                  role: z.string().regex(/^[a-zA-Z0-9._:-]{1,64}$/u),
                  builtinRole: z.boolean(),
                  active: z.boolean(),
                  mfa: z.enum(["confirmed", "pending", "missing"]),
                  self: z.boolean(),
                }),
              )
              .max(50),
          })
          .refine(
            (v) =>
              v.page === page &&
              v.items.length ===
                Math.min(50, Math.max(0, v.total - (page - 1) * 50)) &&
              new Set(v.items.map((row) => row.email)).size ===
                v.items.length &&
              v.items.filter((row) => row.self).length <= 1,
          );
        const checked = directorySchema.safeParse(result);
        return checked.success
          ? reply(response, 200, undefined, checked.data)
          : reply(response, 503);
      }
      if (
        request.url === "/api/v1/private/web-sessions" ||
        request.url?.startsWith("/api/v1/private/web-sessions?") ||
        request.url === "/api/v1/private/web-sessions/revoke"
      ) {
        if (
          !trustedEdge ||
          !readLocalWebSessions ||
          !revokeLocalWebSessions ||
          !isSessionIssued
        )
          return reply(response, 404);
        const revocation =
          request.url === "/api/v1/private/web-sessions/revoke";
        if (
          revocation
            ? request.method !== "POST" || !allowsMutation(request)
            : request.method !== "GET"
        )
          return reply(response, 403);
        const path =
          /^\/api\/v1\/private\/web-sessions(?:\?page=([1-9]\d{0,3}))?$/u.exec(
            request.url,
          );
        if (!revocation && !path) return reply(response, 400);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        try {
          if (revocation) {
            const body = await readBoundedLocalJson(
              request.rawHeaders,
              request,
              maxBody,
              z.union([
                z.strictObject({ id: z.uuid() }),
                z.strictObject({ all: z.literal(true) }),
              ]),
            );
            if (body.kind !== "ok")
              return reply(response, bodyStatus(body.kind));
            if (response.destroyed) return;
            const result = await revokeLocalWebSessions(
              session.userId,
              digest,
              body.value,
            );
            const checked = z
              .strictObject({
                current: z.boolean(),
                changed: z.int().nonnegative(),
              })
              .refine((v) =>
                "all" in body.value
                  ? v.current && v.changed >= 1
                  : v.changed <= 1 && (!v.current || v.changed === 1),
              )
              .safeParse(result);
            if (!checked.success) return reply(response, 503);
            return reply(
              response,
              200,
              checked.data.current
                ? [cookies.expire("session"), cookies.expire("challenge")]
                : undefined,
              checked.data,
            );
          }
          const page = Number(path?.[1] ?? "1");
          const result = await readLocalWebSessions(
            session.userId,
            digest,
            page,
          );
          if (
            (await resolveSession(token))?.userId !== session.userId ||
            !isSessionIssued(token)
          )
            return reply(response, 401);
          const schema = z
            .strictObject({
              page: z.int().min(1).max(9999),
              total: z.int().positive(),
              items: z
                .array(
                  z
                    .strictObject({
                      id: z.uuid(),
                      createdAtMs: z.int().positive(),
                      lastActivityAtMs: z.int().positive(),
                      absoluteExpiresAtMs: z.int().positive(),
                      current: z.boolean(),
                    })
                    .refine(
                      (v) =>
                        v.lastActivityAtMs >= v.createdAtMs &&
                        v.absoluteExpiresAtMs > v.lastActivityAtMs,
                    ),
                )
                .max(30),
            })
            .refine(
              (v) =>
                v.page === page &&
                v.items.length ===
                  Math.min(30, Math.max(0, v.total - (page - 1) * 30)) &&
                new Set(v.items.map((i) => i.id)).size === v.items.length &&
                v.items.filter((i) => i.current).length ===
                  (page === 1 ? 1 : 0) &&
                (page !== 1 || v.items[0]?.current === true),
            );
          const checked = schema.safeParse(result);
          return checked.success
            ? reply(response, 200, undefined, checked.data)
            : reply(response, 503);
        } finally {
          digest.fill(0);
        }
      }
      if (request.url === "/api/v1/private/web-session/activity") {
        if (!trustedEdge || !touchLocalWebSession || !isSessionIssued)
          return reply(response, 404);
        if (request.method !== "POST" || !allowsMutation(request))
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          z.strictObject({}),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        try {
          return reply(
            response,
            (await touchLocalWebSession(session.userId, digest)) ? 204 : 401,
          );
        } finally {
          digest.fill(0);
        }
      }
      if (
        request.url === passkeyManagementPath ||
        passkeyMutationPaths.includes(request.url ?? "")
      ) {
        if (!trustedEdge || !passkeyManagement || !isSessionIssued)
          return reply(response, 404);
        const read = request.url === passkeyManagementPath;
        if (
          read
            ? request.method !== "GET"
            : request.method !== "POST" || !allowsMutation(request)
        )
          return reply(response, 403);
        const peer = read ? null : transport.mutationClient(request);
        if (!read && !peer) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        const controller = new AbortController();
        const stop = () => controller.abort();
        response.once("close", stop);
        if (response.destroyed) stop();
        try {
          if (read) {
            const result = await passkeyManagement.list(session.userId, digest);
            if (
              (await resolveSession(token))?.userId !== session.userId ||
              !isSessionIssued(token)
            )
              return reply(response, 401);
            const checked = passkeyListSchema.safeParse(result);
            return checked.success
              ? reply(response, 200, undefined, checked.data)
              : reply(response, 503);
          }
          if (request.url === passkeyManagementPath + "/begin") {
            const body = await readBoundedLocalJson(
              request.rawHeaders,
              request,
              maxBody,
              passkeyProofInput,
            );
            if (body.kind !== "ok")
              return reply(response, bodyStatus(body.kind));
            if (response.destroyed) return;
            const prepared = await passkeyManagement.begin(
              peer!,
              session.userId,
              digest,
              body.value.password,
              body.value.code,
              controller.signal,
            );
            if (response.destroyed) {
              if (prepared)
                passkeyManagement.cancel(
                  session.userId,
                  digest,
                  prepared.token,
                );
              return;
            }
            return prepared
              ? reply(response, 200, undefined, prepared)
              : reply(response, 401);
          }
          if (request.url === passkeyManagementPath + "/cancel") {
            const body = await readBoundedLocalJson(
              request.rawHeaders,
              request,
              maxBody,
              z.strictObject({ token: passkeyMgmtToken }),
            );
            if (body.kind !== "ok")
              return reply(response, bodyStatus(body.kind));
            passkeyManagement.cancel(session.userId, digest, body.value.token);
            return reply(response, 204);
          }
          if (request.url === passkeyManagementPath + "/complete") {
            const body = await readBoundedLocalJson(
              request.rawHeaders,
              request,
              65536,
              z.strictObject({
                token: passkeyMgmtToken,
                response: passkeyRegistrationInput,
              }),
            );
            if (body.kind !== "ok")
              return reply(response, bodyStatus(body.kind));
            if (response.destroyed) return;
            const accepted = await passkeyManagement.complete(
              peer!,
              session.userId,
              digest,
              body.value.token,
              body.value.response as RegistrationResponseJSON,
              controller.signal,
            );
            return accepted
              ? reply(response, 204, [
                  cookies.expire("session"),
                  cookies.expire("challenge"),
                ])
              : reply(response, 401);
          }
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            passkeyProofInput.extend({ id: z.uuid() }),
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const accepted = await passkeyManagement.revoke(
            peer!,
            session.userId,
            digest,
            body.value.id,
            body.value.password,
            body.value.code,
            controller.signal,
          );
          return accepted
            ? reply(response, 204, [
                cookies.expire("session"),
                cookies.expire("challenge"),
              ])
            : reply(response, 401);
        } finally {
          response.off("close", stop);
          digest.fill(0);
        }
      }
      if (
        request.url === webRecoveryCodePath ||
        request.url === webRecoveryCodePath + "/generate"
      ) {
        if (!trustedEdge || !webRecoveryCodeManagement || !isSessionIssued)
          return reply(response, 404);
        const read = request.url === webRecoveryCodePath;
        if (
          read
            ? request.method !== "GET"
            : request.method !== "POST" || !allowsMutation(request)
        )
          return reply(response, 403);
        const peer = read ? null : transport.mutationClient(request);
        if (!read && !peer) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        const controller = new AbortController();
        const stop = () => controller.abort();
        response.once("close", stop);
        if (response.destroyed) stop();
        try {
          if (read) {
            const result = await webRecoveryCodeManagement.count(
              session.userId,
              digest,
            );
            if (
              (await resolveSession(token))?.userId !== session.userId ||
              !isSessionIssued(token)
            )
              return reply(response, 401);
            const checked = webRecoveryCountSchema.safeParse(result);
            return checked.success
              ? reply(response, 200, undefined, checked.data)
              : reply(response, 503);
          }
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            webRecoveryCodeProofSchema,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const generated = await webRecoveryCodeManagement.generate(
            peer!,
            session.userId,
            digest,
            body.value.password,
            body.value.code,
            body.value.confirmed,
            controller.signal,
          );
          if (!generated) return reply(response, 401);
          // The generated set is never exposed after a concurrent session
          // revocation. A committed-but-lost response requires regeneration.
          if (
            (await resolveSession(token))?.userId !== session.userId ||
            !isSessionIssued(token)
          )
            return reply(response, 401);
          const checked = webRecoveryCodeResultSchema.safeParse({
            codes: generated,
          });
          return checked.success
            ? reply(response, 200, undefined, checked.data)
            : reply(response, 503);
        } finally {
          response.off("close", stop);
          digest.fill(0);
        }
      }
      if (
        request.url === ownMfaPath ||
        ownMfaMutationPaths.includes(request.url ?? "")
      ) {
        if (!trustedEdge || !ownMfaLifecycle || !isSessionIssued)
          return reply(response, 404);
        const read = request.url === ownMfaPath;
        if (
          read
            ? request.method !== "GET"
            : request.method !== "POST" || !allowsMutation(request)
        )
          return reply(response, 403);
        const peer = read ? null : transport.mutationClient(request);
        if (!read && !peer) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        const controller = new AbortController(),
          stop = () => controller.abort();
        response.once("close", stop);
        if (response.destroyed) stop();
        const body = async <T>(schema: z.ZodType<T>) =>
          readBoundedLocalJson(request.rawHeaders, request, maxBody, schema);
        const expire = () => [
          cookies.expire("session"),
          cookies.expire("challenge"),
        ];
        try {
          if (read) {
            const result = await ownMfaLifecycle.read(session.userId, digest);
            if (
              (await resolveSession(token))?.userId !== session.userId ||
              !isSessionIssued(token)
            )
              return reply(response, 401);
            const view = ownMfaViewSchema.safeParse(result);
            return view.success
              ? reply(response, 200, undefined, view.data)
              : reply(response, 403);
          }
          if (request.url === ownMfaPath + "/begin") {
            const input = await body(ownMfaBeginBody);
            if (input.kind !== "ok")
              return reply(response, bodyStatus(input.kind));
            if (response.destroyed) return;
            const result = await ownMfaLifecycle.begin(
              peer!,
              session.userId,
              digest,
              input.value.password,
              controller.signal,
            );
            const checked = ownMfaBeginResult.safeParse(result);
            if (!checked.success) return reply(response, 401);
            if (
              (await resolveSession(token))?.userId !== session.userId ||
              !isSessionIssued(token) ||
              response.destroyed
            ) {
              ownMfaLifecycle.cancel(
                session.userId,
                digest,
                checked.data.token,
              );
              if (response.destroyed) return;
              return reply(response, 401);
            }
            return reply(response, 200, undefined, checked.data);
          }
          if (request.url === ownMfaPath + "/cancel") {
            const input = await body(ownMfaCancelBody);
            if (input.kind !== "ok")
              return reply(response, bodyStatus(input.kind));
            ownMfaLifecycle.cancel(session.userId, digest, input.value.token);
            return reply(response, 204);
          }
          let committed = false;
          if (request.url === ownMfaPath + "/confirm") {
            const input = await body(ownMfaConfirmBody);
            if (input.kind !== "ok")
              return reply(response, bodyStatus(input.kind));
            if (response.destroyed) return;
            committed = await ownMfaLifecycle.confirm(
              peer!,
              session.userId,
              digest,
              input.value.token,
              input.value.code,
              controller.signal,
            );
          } else if (request.url === ownMfaPath + "/remove") {
            const input = await body(ownMfaRemoveBody);
            if (input.kind !== "ok")
              return reply(response, bodyStatus(input.kind));
            if (response.destroyed) return;
            committed = await ownMfaLifecycle.remove(
              peer!,
              session.userId,
              digest,
              input.value.password,
              input.value.code,
              input.value.confirmed,
              controller.signal,
            );
          } else {
            const input = await body(ownMfaPasswordBody);
            if (input.kind !== "ok")
              return reply(response, bodyStatus(input.kind));
            if (response.destroyed) return;
            committed = await ownMfaLifecycle.changePassword(
              peer!,
              session.userId,
              digest,
              input.value.current,
              input.value.next,
              input.value.repeat,
              controller.signal,
            );
          }
          if (response.destroyed) return;
          return committed
            ? reply(response, 204, expire())
            : reply(response, 401);
        } finally {
          response.off("close", stop);
          digest.fill(0);
        }
      }
      if (
        request.url === webAdminAccountsPath + "/invitations" ||
        request.url === webAdminAccountsPath + "/command"
      ) {
        if (!trustedEdge || !webAccountAdministration || !isSessionIssued)
          return reply(response, 404);
        const read = request.url === webAdminAccountsPath + "/invitations";
        if (
          read
            ? request.method !== "GET"
            : request.method !== "POST" || !allowsMutation(request)
        )
          return reply(response, 403);
        const peer = read ? null : transport.mutationClient(request);
        if (!read && !peer) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        const controller = new AbortController();
        const stop = () => controller.abort();
        response.once("close", stop);
        if (response.destroyed) stop();
        try {
          if (read) {
            const result = await webAccountAdministration.read(
              session.userId,
              digest,
            );
            if (
              (await resolveSession(token))?.userId !== session.userId ||
              !isSessionIssued(token)
            )
              return reply(response, 401);
            const view = adminAccountInvitationsSchema.safeParse(result);
            return view.success
              ? reply(response, 200, undefined, { items: view.data })
              : reply(response, 403);
          }
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            adminAccountProofSchema,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const result = await webAccountAdministration.mutate(
            peer!,
            session.userId,
            digest,
            body.value.command,
            body.value.password,
            body.value.code,
            body.value.confirmed,
            controller.signal,
          );
          if (
            !result ||
            (await resolveSession(token))?.userId !== session.userId ||
            !isSessionIssued(token)
          )
            return reply(response, 401);
          const changed = adminAccountResultSchema.safeParse(result);
          const expected =
            body.value.command.action === "invite"
              ? "issued"
              : body.value.command.action === "cancel-invitation"
                ? "cancelled"
                : "disabled";
          if (!changed.success || changed.data.kind !== expected)
            return reply(response, 503);
          // The bearer is returned once only in a no-store response to the
          // authorized administrator. No query parameter or redirect.
          return reply(response, 200, undefined, changed.data);
        } finally {
          response.off("close", stop);
          digest.fill(0);
        }
      }
      const customRolePage =
        /^\/api\/v1\/private\/admin\/roles(?:\?page=([1-9]\d{0,3}))?$/u.exec(
          request.url ?? "",
        );
      if (customRolePage || request.url === webCustomRolesPath + "/command") {
        if (!trustedEdge || !webCustomRoleAdministration || !isSessionIssued)
          return reply(response, 404);
        const read = customRolePage !== null;
        if (
          read
            ? request.method !== "GET"
            : request.method !== "POST" || !allowsMutation(request)
        )
          return reply(response, 403);
        const peer = read ? null : transport.mutationClient(request);
        if (!read && !peer) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        const controller = new AbortController(),
          stop = () => controller.abort();
        response.once("close", stop);
        if (response.destroyed) stop();
        try {
          if (read) {
            const page = Number(customRolePage?.[1] ?? 1);
            const view = customRoleSnapshot.safeParse(
              await webCustomRoleAdministration.read(
                session.userId,
                digest,
                page,
              ),
            );
            if (
              (await resolveSession(token))?.userId !== session.userId ||
              !isSessionIssued(token)
            )
              return reply(response, 401);
            return view.success && view.data.page === page
              ? reply(response, 200, undefined, view.data)
              : reply(response, 403);
          }
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            customRoleProof,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const result = await webCustomRoleAdministration.mutate(
            peer!,
            session.userId,
            digest,
            body.value.command,
            body.value.password,
            body.value.code,
            body.value.confirmed,
            controller.signal,
          );
          if (
            !result ||
            (await resolveSession(token))?.userId !== session.userId ||
            !isSessionIssued(token)
          )
            return reply(response, 401);
          const changed = customRoleResult.safeParse(result);
          const expected = {
            create: "created",
            update: "updated",
            delete: "deleted",
            assign: "assigned",
            "source-grant": "source-grant-changed",
            "native-approval": "native-approval-changed",
            disable: "disabled",
          }[body.value.command.action];
          return changed.success && changed.data.kind === expected
            ? reply(response, 200, undefined, changed.data)
            : reply(response, 503);
        } finally {
          response.off("close", stop);
          digest.fill(0);
        }
      }
      if (
        request.url === mfaPolicyPath ||
        request.url === mfaPolicyPath + "/change"
      ) {
        if (!trustedEdge || !mfaPolicyManagement || !isSessionIssued)
          return reply(response, 404);
        const read = request.url === mfaPolicyPath;
        if (
          read
            ? request.method !== "GET"
            : request.method !== "POST" || !allowsMutation(request)
        )
          return reply(response, 403);
        const peer = read ? null : transport.mutationClient(request);
        if (!read && !peer) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        const controller = new AbortController();
        const stop = () => controller.abort();
        response.once("close", stop);
        if (response.destroyed) stop();
        try {
          if (read) {
            const result = await mfaPolicyManagement.read(
              session.userId,
              digest,
            );
            if (
              (await resolveSession(token))?.userId !== session.userId ||
              !isSessionIssued(token)
            )
              return reply(response, 401);
            const view = mfaPolicyViewSchema.safeParse(result);
            return view.success
              ? reply(response, 200, undefined, view.data)
              : reply(response, 403);
          }
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            mfaPolicyProofSchema,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const result = await mfaPolicyManagement.change(
            peer!,
            session.userId,
            digest,
            body.value.next,
            body.value.revision,
            body.value.password,
            body.value.code,
            body.value.confirmed,
            controller.signal,
          );
          if (!result) return reply(response, 401);
          const changed = mfaPolicyChangeSchema.safeParse(result);
          return changed.success
            ? reply(response, 200, undefined, changed.data)
            : reply(response, 503);
        } finally {
          response.off("close", stop);
          digest.fill(0);
        }
      }
      if (request.url === "/api/v1/private/account/password") {
        if (!trustedEdge || !changeOwnWebPassword || !isSessionIssued)
          return reply(response, 404);
        if (request.method !== "POST" || !allowsMutation(request))
          return reply(response, 403);
        const peer = transport.mutationClient(request);
        if (!peer) return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          z.strictObject({
            current: z.string().max(256),
            next: z.string().max(256),
            repeat: z.string().max(256),
            code: z
              .string()
              .length(6)
              .regex(/^\d{6}$/u),
          }),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        const controller = new AbortController();
        const stop = () => controller.abort();
        response.once("close", stop);
        if (response.destroyed) stop();
        try {
          const { current, next, repeat, code } = body.value;
          const changed = await changeOwnWebPassword(
            peer,
            session.userId,
            digest,
            current,
            next,
            repeat,
            code,
            controller.signal,
          );
          if (response.destroyed) return;
          return changed
            ? reply(response, 204, [
                cookies.expire("session"),
                cookies.expire("challenge"),
              ])
            : reply(response, 401);
        } finally {
          response.off("close", stop);
          digest.fill(0);
        }
      }
      if (request.url === "/api/v1/private/account-security") {
        if (
          request.method !== "GET" ||
          !readAccountSecurityNotifications ||
          !isSessionIssued
        )
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (!token || (!trustedEdge && !isSessionIssued(token)))
          return reply(response, 401);
        const session = await resolveSession(token);
        if (!session || !isSessionIssued(token)) return reply(response, 401);
        const digest = readWebSessionDigest(token);
        if (!digest) return reply(response, 401);
        let result: unknown;
        try {
          result = await readAccountSecurityNotifications(
            session.userId,
            digest,
          );
        } finally {
          digest.fill(0);
        }
        if (
          !isSessionIssued(token) ||
          (await resolveSession(token))?.userId !== session.userId ||
          !isSessionIssued(token)
        )
          return reply(response, 401);
        const schema = z
          .strictObject({
            count: z.int().min(0).max(256),
            truncated: z.boolean(),
            items: z
              .array(
                z.strictObject({
                  id: z.uuidv4(),
                  code: z.enum([
                    "mfa-enrolled",
                    "mfa-removed",
                    "arr-read-grant-activated",
                    "arr-write-grant-activated",
                    "arr-write-grant-revoked",
                    "arr-source-grant-revoked",
                    "oauth-refresh-replay",
                    "password-reset-local",
                    "password-reset-link",
                    "recovery-codes-generated",
                    "passkey-enrolled",
                    "passkey-revoked",
                    "passkey-used",
                    "password-changed-web",
                    "recovery-code-used",
                  ]),
                  observedAtMs: z.int().positive(),
                }),
              )
              .max(30),
          })
          .refine(
            (v) =>
              v.count >= v.items.length &&
              v.truncated === v.count > v.items.length,
          );
        const checked = schema.safeParse(result);
        return checked.success
          ? reply(response, 200, undefined, checked.data)
          : reply(response, 503);
      }
      if (request.url === mcpConnectionCheckPath && checkMcpConnection) {
        if (request.method !== "GET") return reply(response, 405);
        const token = cookies.read("session", request.rawHeaders);
        if (!token) return reply(response, 401);
        const session = await resolveSession(token);
        if (!session) return reply(response, 401);
        if (mcpCheckRunning) return reply(response, 503);
        mcpCheckRunning = true;
        try {
          const report = await checkMcpConnection();
          if ((await resolveSession(token))?.userId !== session.userId)
            return reply(response, 401);
          return reply(response, 200, undefined, report);
        } catch {
          return reply(response, 503);
        } finally {
          mcpCheckRunning = false;
        }
      }
      const privateConsent = request.url?.startsWith(
        localPrivateMcpConsentPath + "/",
      )
        ? privateMcpConsent
        : undefined;
      const fixtureConsent = request.url?.startsWith(oauthConsentPath + "/")
        ? oauthConsent
        : undefined;
      const selectedConsent = privateConsent ?? fixtureConsent;
      if (selectedConsent && oauthConsentCsrfKey && request.url) {
        const path = privateConsent
          ? localPrivateMcpConsentPath
          : oauthConsentPath;
        const handle = request.url.slice(path.length + 1);
        if (
          !consentHandle.test(handle) ||
          (request.method !== "GET" && request.method !== "POST")
        )
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const userId = session.userId;
        // Kept only in this process. Do not retain response/socket state in
        // the grant, and never serialize the token or this verifier.
        const stillSignedIn = makeConsentSessionGuard(
          resolveSession,
          token,
          userId,
        );
        const stillOwner = async () =>
          (await stillSignedIn()) && !response.destroyed;
        const csrf = createHmac("sha256", oauthConsentCsrfKey)
          .update(path, "utf8")
          .update(token, "utf8")
          .update(handle, "utf8")
          .digest("base64url");
        if (request.method === "GET") {
          const preview = await selectedConsent.preview(userId, handle);
          if (!(await stillOwner())) return reply(response, 401);
          return preview === null
            ? reply(response, 404)
            : reply(response, 200, undefined, { ...preview, csrf });
        }
        if (
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          1536,
          oauthConsentDecision,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (!(await stillOwner())) return reply(response, 401);
        const decided = privateConsent
          ? await privateConsent.decideBound(
              userId,
              handle,
              body.value,
              stillOwner,
              stillSignedIn,
              isSessionIssued
                ? () =>
                    isSessionIssued(token) ? readWebSessionDigest(token) : null
                : undefined,
            )
          : await fixtureConsent?.decide(
              userId,
              handle,
              body.value,
              stillOwner,
            );
        return reply(response, decided ? 204 : 404);
      }
      if (request.url === oauthGrantsPath && oauthGrants && oauthCsrfKey) {
        if (request.method !== "GET" && request.method !== "POST")
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const csrf = createHmac("sha256", oauthCsrfKey)
          .update(token, "utf8")
          .digest("base64url");
        if (request.method === "GET") {
          const grants = await oauthGrants.list(session.userId);
          if ((await resolveSession(token))?.userId !== session.userId)
            return reply(response, 401);
          return grants === null
            ? reply(response, 403)
            : reply(response, 200, undefined, { csrf, grants });
        }
        if (
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          256,
          revokeOAuthGrantInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        if ((await oauthGrants.list(session.userId)) === null)
          return reply(response, 403);
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        if (response.destroyed) return;
        return reply(
          response,
          oauthGrants.revoke(session.userId, body.value.id) ? 204 : 404,
        );
      }
      if (request.url === demoInstallationDiagnosticsPath) {
        if (!readInstallationDiagnostics || request.method !== "GET")
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (!session || token === null) return reply(response, 401);
        const result = await readInstallationDiagnostics(session.userId);
        if (result.state === "forbidden") return reply(response, 403);
        if (result.state !== "available") return reply(response, 503);
        const report = readDemoInstallationDiagnostics({
          ...result.report,
          readiness: "not-assessed",
        });
        if (!report) return reply(response, 503);
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        return reply(response, 200, undefined, report);
      }
      if (
        observationReadState &&
        inboxCsrfKey &&
        request.url === demoInboxReadPath
      ) {
        if (request.method !== "GET" && request.method !== "POST")
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = createHmac("sha256", inboxCsrfKey)
          .update(token, "utf8")
          .digest("base64url");
        if (request.method === "GET") {
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          const data = await observationReadState.read(session.userId, {
            includeUnmonitored: true,
          });
          const history = await readComparisonHistory?.(session.userId);
          return data === null || history === null
            ? reply(response, 403)
            : reply(response, 200, undefined, {
                ...(history === undefined
                  ? {}
                  : { history: history === "unavailable" ? null : history }),
                calendar: data.calendar,
                csrf,
                marks: data.items.map(({ id, read, item }) => ({
                  id,
                  read,
                  key: demoInboxItemKey(item),
                })),
              });
        }
        if (
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxDemoInboxReadBatch * 46 + 64,
          observationReadInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (response.destroyed) return;
        const marked = await observationReadState.markRead(
          session.userId,
          "id" in body.value ? body.value.id : body.value.ids,
        );
        return reply(response, marked ? 204 : 404);
      }
      if (digestPreferences && request.url === demoDigestPreferencePath) {
        if (request.method !== "GET" && request.method !== "POST")
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = digestCsrf(token);
        if (csrf === null) return reply(response, 404);
        if (request.method === "GET") {
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          const data = await digestPreferences.read(session.userId);
          return data === null
            ? reply(response, 403)
            : reply(response, 200, undefined, { ...data, csrf });
        }
        if (
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          512,
          digestRequestInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (response.destroyed) return;
        if ("action" in body.value) {
          const outcome = await digestPreferences.simulate(
            session.userId,
            body.value.at,
            body.value.expected,
          );
          return reply(response, 200, undefined, outcome);
        }
        const data = await digestPreferences.save(session.userId, body.value);
        return data === null
          ? reply(response, 403)
          : reply(response, 200, undefined, { ...data, csrf });
      }
      // Private capability URL for calendar clients on the loopback installation.
      // No redirect, query parameter, source data or plaintext bearer is logged.
      const privateFeedMatch =
        /^\/api\/v1\/local\/calendar-feed\/([A-Za-z0-9_-]{43})\.ics$/u.exec(
          request.url ?? "",
        );
      if ((request.url ?? "").startsWith("/api/v1/local/calendar-feed/")) {
        if (
          !privateSourceSetup ||
          !activeConnections?.renderCalendarFeed ||
          request.method !== "GET" ||
          !privateFeedMatch
        )
          return reply(response, 404);
        const origin = request.headers.origin;
        if (origin !== undefined && origin !== webOrigin)
          return reply(response, 403);
        if (privateCalendarReads >= 4) return reply(response, 503);
        privateCalendarReads++;
        const stop = new AbortController(),
          abort = () => stop.abort();
        response.once("close", abort);
        try {
          const calendar = await activeConnections.renderCalendarFeed(
            privateFeedMatch[1]!,
            stop.signal,
          );
          if (response.destroyed || response.headersSent) return;
          if (calendar === null) return reply(response, 404);
          return response
            .writeHead(200, {
              ...security,
              Connection: "close",
              "Content-Type": "text/calendar; charset=utf-8",
              "Content-Length": Buffer.byteLength(calendar, "utf8"),
            })
            .end(calendar);
        } finally {
          response.off("close", abort);
          privateCalendarReads--;
        }
      }
      if (request.url === localPrivateCalendarRehearsalPath) {
        if (!privateCalendarRehearsal || request.method !== "GET")
          return reply(response, 404);
        const origin = request.headers.origin;
        if (origin !== undefined && origin !== webOrigin)
          return reply(response, 403);
        const secret = readCalendarBearer(request.rawHeaders);
        if (secret === null) return reply(response, 404);
        // Keep this test transport bounded even if its collector responds slowly.
        if (privateCalendarReads >= 4) return reply(response, 503);
        privateCalendarReads += 1;
        try {
          const calendar = await privateCalendarRehearsal.render(secret);
          if (response.destroyed || response.headersSent) return;
          if (calendar === null) return reply(response, 404);
          return response
            .writeHead(200, {
              ...security,
              Connection: "close",
              "Content-Type": "text/calendar; charset=utf-8",
              "Content-Length": Buffer.byteLength(calendar, "utf8"),
            })
            .end(calendar);
        } finally {
          privateCalendarReads -= 1;
        }
      }
      if (calendarFeeds && request.url === calendarFeedPath) {
        if (request.method !== "GET") return reply(response, 404);
        const secret = readCalendarBearer(request.rawHeaders);
        const calendar =
          secret === null ? null : await calendarFeeds.render(secret);
        if (calendar === null) return reply(response, 404);
        if (response.destroyed || response.headersSent) return;
        return response
          .writeHead(200, {
            ...security,
            Connection: "close",
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Length": Buffer.byteLength(calendar, "utf8"),
          })
          .end(calendar);
      }
      if (calendarFeeds && request.url === calendarFeedsPath) {
        if (request.method !== "GET" && request.method !== "POST")
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = calendarCsrf(token);
        if (csrf === null) return reply(response, 404);
        if (request.method === "GET") {
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          return reply(response, 200, undefined, {
            csrf,
            feeds: await calendarFeeds.list(session.userId),
          });
        }
        if (
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          calendarFeedAction,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (response.destroyed) return;
        if (body.value.action === "revoke")
          return reply(
            response,
            calendarFeeds.revoke(session.userId, body.value.id) ? 204 : 404,
          );
        if (body.value.action === "rotate") {
          const rotated = await calendarFeeds.rotate(
            session.userId,
            body.value.id,
          );
          // Keep the new generation if the response is lost. The owner can
          // rotate again, but the previously invalidated secret stays invalid.
          return rotated === null
            ? reply(response, 404)
            : reply(response, 200, undefined, rotated);
        }
        const feed = await calendarFeeds.issue(
          session.userId,
          body.value.selection,
        );
        // Do not leave an orphaned secret if its only delivery has already failed.
        if (feed !== null && response.destroyed) {
          calendarFeeds.revoke(session.userId, feed.id);
          return;
        }
        return feed === null
          ? reply(response, 409)
          : reply(response, 201, undefined, feed);
      }
      if (
        (simulateEpisodeRelease &&
          request.url === demoEpisodeReleaseSimulationPath) ||
        (readEpisodeReleaseReceipt &&
          request.url === demoEpisodeReleaseReceiptPath) ||
        (readEpisodeReleaseFollowup &&
          request.url === demoEpisodeReleaseFollowupPath)
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const stillSignedIn = async () =>
          (await resolveSession(token))?.userId === session.userId;
        if (
          request.url === demoEpisodeReleaseSimulationPath &&
          simulateEpisodeRelease
        ) {
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            demoEpisodeReleaseSimulationRequest,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const result = await simulateEpisodeRelease(
            session.userId,
            body.value,
            stillSignedIn,
          );
          if (!(await stillSignedIn())) return reply(response, 401);
          return reply(response, 200, undefined, result);
        }
        const read =
          request.url === demoEpisodeReleaseFollowupPath
            ? readEpisodeReleaseFollowup
            : readEpisodeReleaseReceipt;
        if (!read) return reply(response, 404);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          demoEpisodeReleaseReceiptRequest,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const result = await read(session.userId, body.value, stillSignedIn);
        if (!(await stillSignedIn())) return reply(response, 401);
        return reply(response, 200, undefined, result);
      }
      if (
        batchSimulationFixture &&
        (request.url === demoEpisodeBatchPreparePath ||
          request.url === demoEpisodeBatchConfirmPath ||
          request.url === demoEpisodeBatchReceiptPath ||
          (batchSimulationFixture.followup &&
            request.url === demoEpisodeBatchFollowupPath))
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const stillSignedIn = async () =>
          (await resolveSession(token))?.userId === session.userId;
        const [schema, handle] =
          request.url === demoEpisodeBatchPreparePath
            ? ([
                demoEpisodeBatchPrepareRequest,
                batchSimulationFixture.prepare,
              ] as const)
            : request.url === demoEpisodeBatchConfirmPath
              ? ([
                  demoEpisodeBatchConfirmRequest,
                  batchSimulationFixture.confirm,
                ] as const)
              : ([
                  demoEpisodeBatchReceiptRequest,
                  request.url === demoEpisodeBatchFollowupPath
                    ? batchSimulationFixture.followup
                    : batchSimulationFixture.read,
                ] as const);
        const body = await readBoundedLocalJson<unknown>(
          request.rawHeaders,
          request,
          maxBody,
          schema,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        if (!handle) return reply(response, 404);
        const result = await handle(session.userId, body.value, stillSignedIn);
        if (!(await stillSignedIn())) return reply(response, 401);
        return reply(response, 200, undefined, result);
      }
      if (
        (reviewEpisodeRelease &&
          request.url === demoEpisodeReleaseReviewPath) ||
        (reviewEpisodeReleaseBatch &&
          request.url === demoEpisodeReleaseBatchPath)
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const stillSignedIn = async () =>
          (await resolveSession(token))?.userId === session.userId;
        if (
          request.url === demoEpisodeReleaseBatchPath &&
          reviewEpisodeReleaseBatch
        ) {
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            demoEpisodeReleaseBatchRequest,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          return await replyDemoRead(response, stillSignedIn, (context) =>
            reviewEpisodeReleaseBatch(session.userId, body.value, context),
          );
        }
        if (!reviewEpisodeRelease) return reply(response, 404);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          demoEpisodeReleaseReviewRequest,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) =>
            reviewEpisodeRelease(session.userId, body.value, context),
        );
      }
      if (
        readIsolatedReleaseComparison &&
        request.url === "/api/v1/demo/library/isolated-release-comparison"
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          isolatedReleaseComparisonRequest,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) =>
            readIsolatedReleaseComparison(session.userId, body.value, context),
        );
      }
      if (
        readIsolatedNativeHistory &&
        request.url === "/api/v1/demo/library/isolated-native-history"
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          isolatedNativeHistoryRequest,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) =>
            readIsolatedNativeHistory(session.userId, body.value, context),
        );
      }
      if (
        readIsolatedReceiptHistory &&
        request.url === "/api/v1/demo/library/isolated-receipt-history"
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          isolatedReceiptHistoryRequest,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) =>
            readIsolatedReceiptHistory(session.userId, body.value, context),
        );
      }
      if (
        readIsolatedReleasePage &&
        request.url === "/api/v1/demo/library/isolated-release-page"
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          isolatedReleasePageRequest,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const credential =
          "web:" + createHash("sha256").update(token).digest("hex");
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) =>
            readIsolatedReleasePage(session.userId, body.value, {
              ...context,
              credential,
            }),
        );
      }
      if (
        readEpisodeReleasePage &&
        request.url === demoEpisodeReleasePagePath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          demoEpisodeReleaseRequest,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) =>
            readEpisodeReleasePage(session.userId, body.value, context),
        );
      }
      if (
        filmSimulation &&
        (request.url === demoFilmPreparePath ||
          request.url === demoFilmConfirmPath ||
          request.url === demoFilmReceiptPath ||
          (filmSimulation.followup && request.url === demoFilmFollowupPath))
      ) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const stillSignedIn = async () =>
          (await resolveSession(token))?.userId === session.userId;
        if (request.url === demoFilmPreparePath) {
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            demoFilmPrepareInput,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const result = await filmSimulation.prepare(
            session.userId,
            body.value,
            stillSignedIn,
          );
          if (!(await stillSignedIn())) return reply(response, 401);
          return reply(response, 200, undefined, result);
        }
        if (request.url === demoFilmConfirmPath) {
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maxBody,
            demoFilmConfirmInput,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const result = await filmSimulation.confirm(
            session.userId,
            body.value,
            stillSignedIn,
          );
          if (!(await stillSignedIn())) return reply(response, 401);
          return reply(response, 200, undefined, result);
        }
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          demoFilmReceiptInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const lookup =
          request.url === demoFilmFollowupPath
            ? filmSimulation.followup
            : filmSimulation.read;
        if (!lookup) return reply(response, 404);
        const result = await lookup(session.userId, body.value, stillSignedIn);
        if (!(await stillSignedIn())) return reply(response, 401);
        return reply(response, 200, undefined, result);
      }
      if (reviewFilmRelease && request.url === demoFilmReleaseReviewPath) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          demoFilmReviewInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) => reviewFilmRelease(session.userId, body.value, context),
        );
      }
      if (readReleasePage && request.url === demoReleasePagePath) {
        if (request.method !== "POST") return reply(response, 404);
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          demoReleasePageInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        return await replyDemoRead(
          response,
          async () => (await resolveSession(token))?.userId === session.userId,
          (context) => readReleasePage(session.userId, body.value, context),
        );
      }
      if (
        readFixtureMovieTags &&
        request.url?.startsWith(demoMovieTagsPath + "?")
      ) {
        if (request.method !== "GET") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        const query = request.url.slice(demoMovieTagsPath.length + 1);
        const source = query.startsWith("source=") ? query.slice(7) : "";
        if (!demoSourceIdPattern.test(source)) return reply(response, 400);
        const raw = await readFixtureMovieTags(session.userId, source);
        if (raw === null) return reply(response, 404);
        const catalogue = readDemoMovieTagCatalogue(raw);
        return catalogue?.source === source
          ? reply(response, 200, undefined, catalogue)
          : reply(response, 503);
      }
      if (
        readFixtureMovieRegistration &&
        request.url?.startsWith(demoMovieRegistrationPath + "?")
      ) {
        if (request.method !== "GET") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null || token === null) return reply(response, 401);
        const rawQuery = request.url.slice(
          demoMovieRegistrationPath.length + 1,
        );
        if (rawQuery.length > 140) return reply(response, 400);
        const query = new URLSearchParams(rawQuery);
        const movieId = query.get("movieId");
        const source = query.get("source");
        if (
          query.size !== 2 ||
          source === null ||
          !demoSourceIdPattern.test(source) ||
          movieId === null ||
          !demoMovieIdPattern.test(movieId)
        )
          return reply(response, 400);
        const film = demoMovieMatches.find(({ id }) => id === movieId);
        if (film === undefined) return reply(response, 404);
        // The fixture reader checks the active account's exact source grant
        // and projects synchronously from one snapshot. Re-resolve the Web
        // session before asking it for the result to return.
        if (
          (await readFixtureMovieRegistration(
            session.userId,
            film.id,
            source,
          )) === null
        )
          return reply(response, 404);
        const confirmed = await resolveSession(token);
        if (confirmed?.userId !== session.userId) return reply(response, 401);
        const result = await readFixtureMovieRegistration(
          confirmed.userId,
          film.id,
          source,
        );
        return result === null
          ? reply(response, 404)
          : reply(response, 200, undefined, result);
      }
      if (
        fixtureHealth &&
        readFixtureDestinationReferences &&
        request.url?.startsWith(demoDestinationSettingsPath + "?")
      ) {
        if (request.method !== "GET") return reply(response, 404);
        const query = request.url.slice(demoDestinationSettingsPath.length + 1);
        const source = query.startsWith("source=") ? query.slice(7) : "";
        if (!demoSourceIdPattern.test(source)) return reply(response, 400);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const allowed = async () =>
          (await fixtureHealth.read(session.userId))?.sources.some(
            (row) => row.id === source && row.state === "available",
          ) === true;
        if (!(await allowed())) return reply(response, 404);
        if (response.destroyed) return;
        const refs = projectArrDefaultReferences(
          await readFixtureDestinationReferences(source),
        );
        if (response.destroyed) return;
        const confirmed = await resolveSession(token);
        if (confirmed?.userId !== session.userId) return reply(response, 401);
        if (!(await allowed())) return reply(response, 404);
        if (refs === null) return reply(response, 503);
        return reply(response, 200, undefined, {
          source,
          profiles: refs.profiles.map(({ id, name }) => ({ id, label: name })),
          folders: refs.folders.map(({ id, path }) => ({ id, label: path })),
        });
      }
      if (fixtureHealth && request.url === demoHealthPath) {
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (request.method === "GET") {
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          const isAdmin =
            drafts && (await drafts.list(session.userId)) !== null;
          const snapshot = await fixtureHealth.read(session.userId);
          if (snapshot === null) return reply(response, 403);
          return reply(response, 200, undefined, {
            ...snapshot,
            refreshToken: isAdmin ? csrf : null,
          });
        }
        if (request.method !== "POST") return reply(response, 404);
        if (
          csrf === null ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          32,
          z.strictObject({
            scenario: z
              .enum([
                "restore",
                "failure",
                "calendar-shift",
                "file-appearance",
                "calendar-inbox",
              ])
              .optional(),
          }),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (!drafts || (await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (
          (body.value.scenario === "calendar-shift" ||
            body.value.scenario === "file-appearance" ||
            body.value.scenario === "calendar-inbox") &&
          readCalendar === undefined
        )
          return reply(response, 404);
        if (response.destroyed) return;
        return reply(
          response,
          (await fixtureHealth.refresh(body.value.scenario ?? "restore"))
            ? 204
            : 409,
        );
      }
      if (
        previewFixtureAdditionBatch &&
        request.url === localArrDraftApiPath + "/addition-batch-preview"
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          32768,
          fixtureAdditionBatchChoice,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const raw = await previewFixtureAdditionBatch(
          session.userId,
          body.value,
        );
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        const result = fixtureAdditionBatchResult.safeParse(raw);
        return result.success
          ? reply(response, 200, undefined, result.data)
          : reply(response, 404);
      }
      const selectedReferences = memberReferences.get(request.url ?? "");
      if (selectedReferences) {
        if (request.method !== "GET") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const raw = await selectedReferences(session.userId);
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        const result = fixtureSourceReferencesSchema.safeParse(raw);
        return result.success
          ? reply(response, 200, undefined, result.data)
          : reply(response, 404);
      }
      const previewDestination = memberDestinationPreviews.get(
        request.url ?? "",
      );
      const previewAddition = memberAdditionPreviews.get(request.url ?? "");
      if (previewDestination || previewAddition) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (previewAddition) {
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            4096,
            fixtureAdditionChoiceSchema,
          );
          if (input.kind !== "ok")
            return reply(response, bodyStatus(input.kind));
          if (response.destroyed) return;
          const raw = await previewAddition(session.userId, input.value);
          if ((await resolveSession(token))?.userId !== session.userId)
            return reply(response, 401);
          const result = fixtureAdditionPreviewSchema.safeParse(raw);
          return result.success
            ? reply(response, 200, undefined, result.data)
            : reply(response, 404);
        }
        if (!previewDestination) return reply(response, 404);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          4096,
          fixtureDestinationChoiceSchema,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const raw = await previewDestination(session.userId, input.value);
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        const result = fixtureDestinationPreviewSchema.safeParse(raw);
        return result.success
          ? reply(response, 200, undefined, result.data)
          : reply(response, 404);
      }
      const selectedPublication =
        request.url === fixtureDraftPublicationPath
          ? fixtureDraftPreview && fixtureDraftPublication
          : memberPublications.get(request.url ?? "");
      if (request.url === fixtureDraftPublicationPath || selectedPublication) {
        if (
          !selectedPublication ||
          (request.method !== "GET" && request.method !== "POST")
        )
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        let action: z.infer<typeof publicationAction> | undefined;
        if (request.method === "POST") {
          const csrf = csrfFor(token);
          if (
            !csrf ||
            !allowsMutation(request) ||
            !matchesDraftCsrf(request.rawHeaders, csrf)
          )
            return reply(response, 403);
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            256,
            publicationAction,
          );
          if (input.kind !== "ok")
            return reply(response, bodyStatus(input.kind));
          if (response.destroyed) return;
          action = input.value;
        }
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        const result = action
          ? await selectedPublication.change(
              session.userId,
              action.action,
              action.expectedGeneration,
            )
          : await selectedPublication.inspect(session.userId);
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        if (result.state === "forbidden") return reply(response, 403);
        if (result.state === "unavailable") return reply(response, 503);
        return reply(
          response,
          result.state === "available" ? 200 : 409,
          undefined,
          result,
        );
      }
      const selectedPreview =
        request.url === fixtureDraftLibraryPath
          ? fixtureDraftPreview
          : memberPreviews.get(request.url ?? "");
      if (request.url === fixtureDraftLibraryPath || selectedPreview) {
        if (
          !drafts ||
          !selectedPreview ||
          (request.method !== "GET" && request.method !== "POST")
        )
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const mutating = request.method === "POST";
        if (mutating) {
          const csrf = csrfFor(token);
          if (
            !csrf ||
            !allowsMutation(request) ||
            !matchesDraftCsrf(request.rawHeaders, csrf)
          )
            return reply(response, 403);
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            32,
            emptyFixtureAction,
          );
          if (input.kind !== "ok")
            return reply(response, bodyStatus(input.kind));
          if (response.destroyed) return;
        }
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        const result = mutating
          ? await selectedPreview.validate(session.userId)
          : await selectedPreview.read(session.userId);
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        return reply(response, 200, undefined, result);
      }
      if (
        drafts !== undefined &&
        request.method === "GET" &&
        request.url === localArrDraftPagePath
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        return response
          .writeHead(200, {
            ...security,
            Connection: "close",
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy": localArrDraftPagePolicy,
          })
          .end(privateSourceSetup ? privateSourceSetupPage : localArrDraftPage);
      }
      if (
        drafts !== undefined &&
        fixtureObserverAccess &&
        request.url === localDemoObserverAccessPath
      ) {
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (csrf === null) return reply(response, 404);
        if (request.method === "GET") {
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          const items = fixtureObserverAccess.list(session.userId);
          if (items === null) return reply(response, 403);
          return reply(response, 200, undefined, {
            items: items.map(({ id, label, allowed }) => ({
              id,
              label,
              allowed,
            })),
          });
        }
        if (request.method !== "POST") return reply(response, 404);
        if (
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          256,
          accessChange,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (input.value.allow === input.value.expected)
          return reply(response, 400);
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (response.destroyed) return;
        const outcome = fixtureObserverAccess.change(
          session.userId,
          input.value,
        );
        return reply(
          response,
          outcome === "changed" ? 204 : outcome === "forbidden" ? 403 : 409,
        );
      }
      if (
        request.method === "GET" &&
        request.url === "/health/details" &&
        (privateSystemHealth || (privateSourceSetup && activeConnections))
      ) {
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (!csrf) return reply(response, 403);
        const session = await resolveSession(token);
        if (!session) return reply(response, 401);
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController(),
          abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            !response.destroyed &&
            (await resolveSession(token))?.userId === session.userId;
          // Global runtime health is installation-local, not a source
          // operation. A production installation may have no Arr approval.
          // It still requires a current built-in administrator MFA session.
          if (privateSystemHealth) {
            const result = await privateSystemHealth(session.userId, token, {
              signal: stop.signal,
              stillSignedIn,
            });
            if (response.destroyed) return;
            if (!(await stillSignedIn())) return reply(response, 401);
            return result === null
              ? reply(response, 403)
              : reply(response, 200, undefined, result);
          }
          if (!activeConnections) return reply(response, 404);
          const result = await activeConnections(
            session.userId,
            token,
            csrf,
            { action: "system-health" },
            { signal: stop.signal, stillSignedIn, selectionScope: csrf },
          );
          if (response.destroyed) return;
          if (!(await stillSignedIn())) return reply(response, 401);
          return result.state === "system-health"
            ? reply(response, 200, undefined, result.result)
            : reply(response, 403);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      // Business users must not obtain session-bound source CSRF from the
      // administrator-only instance-draft directory. Expose a distinct
      // read-only source context on the production route, with no draft data.
      if (
        trustedEdge &&
        privateSourceSetup &&
        readBusinessCapabilities &&
        request.method === "GET" &&
        request.url === activeArrConnectionsPath
      ) {
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (!csrf) return reply(response, 403);
        const session = await resolveSession(token);
        if (!session) return reply(response, 401);
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            !response.destroyed &&
            (await resolveSession(token))?.userId === session.userId;
          const digest = readWebSessionDigest(token);
          if (!digest) return reply(response, 401);
          try {
            const capabilities = await readBusinessCapabilities(
              session.userId,
              digest,
            );
            if (!capabilities) return reply(response, 401);
            const result =
              capabilities.sources && activeConnections
                ? await activeConnections(
                    session.userId,
                    token,
                    csrf,
                    { action: "list" },
                    {
                      signal: stop.signal,
                      stillSignedIn,
                      selectionScope: csrf,
                    },
                  )
                : { state: "listed" as const, items: [], truncated: false };
            if (response.destroyed) return;
            if (!(await stillSignedIn())) return reply(response, 401);
            if (result.state !== "listed") return reply(response, 403);
            const verified = await readBusinessCapabilities(
              session.userId,
              digest,
            );
            if (
              !verified ||
              JSON.stringify(verified) !== JSON.stringify(capabilities) ||
              !(await stillSignedIn())
            )
              return reply(response, 401);
            return reply(response, 200, undefined, {
              state: "listed",
              items: result.items.map(({ id, name, kind }) => ({
                id,
                name,
                kind,
              })),
              truncated: result.truncated,
              csrf,
              capabilities,
            });
          } finally {
            digest.fill(0);
          }
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        activeConnections &&
        (request.url === activeArrConnectionsPath ||
          request.url === activeArrReviewPath ||
          request.url === activePersonalPreferencePath)
      ) {
        const reviewing = request.url === activeArrReviewPath;
        const personalPreference = request.url === activePersonalPreferencePath;
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson<
          | z.infer<typeof activeArrInput>
          | z.infer<typeof activeArrReviewInput>
          | z.infer<typeof privatePersonalMediaPreferenceWebInput>
        >(
          request.rawHeaders,
          request,
          reviewing
            ? maxQueueObservationRefLength + 1024
            : personalPreference
              ? 1024
              : 16 * 1024,
          reviewing
            ? activeArrReviewInput
            : personalPreference
              ? privatePersonalMediaPreferenceWebInput
              : activeArrInput,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (
          trustedEdge &&
          !admitsProductionSourceAction(
            input.value,
            reviewing,
            productionNativeAdditions === true,
            productionNativeMonitoring === true,
            productionTargetedSearch === true,
            productionNativeReleaseGrab === true,
            productionNativeGroupMonitoring === true,
            productionNativePolicyMonitoring === true,
            productionScheduler === true,
            productionQualityGoalScheduler === true,
            productionQualityGoalSeries === true,
            productionQualityGoalFilmReferences === true,
          )
        )
          return reply(response, 404);
        const session = await resolveSession(token);
        if (!session) return reply(response, 401);
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            !response.destroyed &&
            (await resolveSession(token))?.userId === session.userId;
          const result = await activeConnections(
            session.userId,
            token,
            csrf,
            input.value,
            {
              signal: stop.signal,
              stillSignedIn,
              selectionScope: csrf,
            },
          );
          if (response.destroyed) return;
          if (!(await stillSignedIn())) return reply(response, 401);
          if (reviewing)
            return result.state === "review"
              ? reply(response, 200, undefined, result.result)
              : reply(response, 404);
          return reply(response, 200, undefined, result);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        privateDraftAddition &&
        request.url === privateArrDraftAdditionPath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          privateDraftAddition.rehearseBatch ? 65536 : 8192,
          privateAdditionQuery,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            !stop.signal.aborted &&
            (await resolveSession(token))?.userId === session.userId &&
            !stop.signal.aborted;
          const operation = input.value.kind;
          const permission = {
            signal:
              operation === "seriesBatchRehearsal" ||
              operation === "titleBatch" ||
              operation === "rehearseTitleBatch" ||
              operation === "titlePresence"
                ? AbortSignal.any([
                    stop.signal,
                    AbortSignal.timeout(fixtureTitleBatchTimeoutMs),
                  ])
                : operation === "titleDestination" ||
                    operation === "movieCollection" ||
                    operation === "movieCollectionRecord" ||
                    operation === "seriesRehearsal" ||
                    operation === "filmRehearsal"
                  ? AbortSignal.any([stop.signal, AbortSignal.timeout(13000)])
                  : stop.signal,
            stillSignedIn,
          };
          const result =
            operation === "filmRehearsal"
              ? await privateDraftAddition.filmRehearsal(
                  session.userId,
                  input.value.input,
                  permission,
                  csrf,
                )
              : operation === "movieCollection" ||
                  operation === "movieCollectionRecord"
                ? ((await privateDraftAddition.discovery?.movieCollection(
                    session.userId,
                    input.value.input,
                    permission,
                    undefined,
                    undefined,
                    csrf,
                  )) ?? null)
                : operation === "seriesBatchRehearsal"
                  ? await privateDraftAddition.seriesBatchRehearsal(
                      session.userId,
                      input.value.input,
                      permission,
                      csrf,
                    )
                  : operation === "seriesRehearsal"
                    ? await privateDraftAddition.seriesRehearsal(
                        session.userId,
                        input.value.input,
                        permission,
                        csrf,
                      )
                    : operation === "rehearseTitleBatch"
                      ? ((await privateDraftAddition.rehearseBatch?.(
                          session.userId,
                          input.value.input,
                          permission,
                        )) ?? null)
                      : operation === "titleBatch"
                        ? ((await privateDraftAddition.batch?.(
                            session.userId,
                            input.value.input,
                            permission,
                          )) ?? null)
                        : operation === "titleSearch" ||
                            operation === "titlePreview" ||
                            operation === "titlePage" ||
                            operation === "titleDetail" ||
                            operation === "titlePresence" ||
                            operation === "titleDestination"
                          ? ((await privateDraftAddition.discovery?.[
                              operation === "titleSearch"
                                ? "search"
                                : operation === "titlePage"
                                  ? "page"
                                  : operation === "titleDetail"
                                    ? "detail"
                                    : operation === "titlePresence"
                                      ? "presence"
                                      : operation === "titleDestination"
                                        ? "destination"
                                        : "preview"
                            ](session.userId, input.value.input, permission)) ??
                            null)
                          : await privateDraftAddition[operation](
                              session.userId,
                              input.value.input,
                              permission,
                            );
          if (response.destroyed) return;
          if (!(await stillSignedIn())) return reply(response, 401);
          return result === null
            ? reply(response, 404)
            : reply(response, 200, undefined, result);
        } finally {
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft &&
        request.url === privateArrDraftExportCheckPath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          768,
          z.strictObject({
            sources: z
              .array(
                z.strictObject({
                  draftId: demoDraftId,
                  observation: z.string().regex(/^\d{13}[.][a-f0-9]{64}$/u),
                }),
              )
              .min(1)
              .max(4),
          }),
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId;
          const valid = await inspectPrivateDraft.reviewObservations(
            session.userId,
            input.value.sources,
            { signal: stop.signal, stillSignedIn },
          );
          if (response.destroyed) return;
          if (!(await stillSignedIn())) return reply(response, 401);
          if ((await drafts.list(session.userId)) === null)
            return reply(response, 403);
          return valid ? reply(response, 204) : reply(response, 409);
        } finally {
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        previewPrivateDestination &&
        request.url === privateArrDraftDestinationPath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const parsed = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          1536,
          privateArrDestinationInput,
        );
        if (parsed.kind !== "ok")
          return reply(response, bodyStatus(parsed.kind));
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId;
          const result = await previewPrivateDestination(
            session.userId,
            csrf,
            parsed.value,
            {
              signal: AbortSignal.any([stop.signal, AbortSignal.timeout(6000)]),
              stillSignedIn,
            },
          );
          if (response.destroyed) return;
          if (!(await stillSignedIn())) return reply(response, 401);
          if ((await drafts.list(session.userId)) === null)
            return reply(response, 403);
          const output = privateArrDestinationOutput.safeParse(result);
          return output.success
            ? reply(response, 200, undefined, output.data)
            : reply(response, 404);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft &&
        request.url === privateArrDraftSonarrCalendarPath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          256,
          z.strictObject({
            draftId: demoDraftId,
            window: privateSonarrCalendarWindow,
          }),
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId;
          const result = await inspectPrivateDraft.inspectSonarrCalendar(
            session.userId,
            input.value.draftId,
            input.value.window,
            { signal: stop.signal, stillSignedIn },
          );
          if (response.destroyed) return;
          if (!(await stillSignedIn())) return reply(response, 401);
          if ((await drafts.list(session.userId)) === null)
            return reply(response, 403);
          return reply(response, 200, undefined, result);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft &&
        (request.url === privateArrDraftMixedAgendaPath ||
          request.url === privateArrDraftMixedAgendaExportPath)
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const exporting = request.url === privateArrDraftMixedAgendaExportPath;
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          512,
          privateMixedAgendaRequest,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId &&
            (await drafts.list(session.userId)) !== null;
          const signal = AbortSignal.any([
            stop.signal,
            AbortSignal.timeout(12000),
          ]);
          const {
            sonarrSource,
            radarrSource,
            window,
            page,
            fileState,
            eventKind,
            monitoring,
            includeStatistics,
          } = input.value;
          const sources = {
            sonarr: { id: sonarrSource, permission: { signal, stillSignedIn } },
            radarr: { id: radarrSource, permission: { signal, stillSignedIn } },
          };
          const query = {
            window,
            page,
            fileState,
            eventKind,
            ...(monitoring ? { monitoring } : {}),
            ...(includeStatistics ? { includeStatistics } : {}),
          };
          if (exporting && page !== 1) return reply(response, 400);
          const result = exporting
            ? await inspectPrivateDraft.exportMixedAgenda(
                session.userId,
                sources,
                query,
              )
            : await inspectPrivateDraft.inspectMixedAgenda(
                session.userId,
                sources,
                query,
              );
          if (response.destroyed) return;
          if ((await resolveSession(token))?.userId !== session.userId)
            return reply(response, 401);
          if ((await drafts.list(session.userId)) === null)
            return reply(response, 403);
          if (exporting) {
            if (signal.aborted || typeof result !== "string")
              return reply(response, 409);
            return response
              .writeHead(200, {
                ...security,
                Connection: "close",
                "Content-Type": "text/calendar; charset=utf-8",
                "Content-Disposition":
                  'attachment; filename="arrpilot-agenda.ics"',
                "Content-Length": Buffer.byteLength(result, "utf8"),
              })
              .end(result);
          }
          const output = privateMixedAgendaOutput.safeParse(result);
          return output.success && !signal.aborted
            ? reply(response, 200, undefined, output.data)
            : reply(response, 404);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft?.inspectReleases &&
        request.url === privateWebReleaseSearchPath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          1024,
          privateReleaseSearchInput,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        const stop = new AbortController(),
          abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId &&
            (await drafts.list(session.userId)) !== null;
          const signal = AbortSignal.any([
            stop.signal,
            AbortSignal.timeout(
              input.value.sessionId === undefined ||
                input.value.prepareRank !== undefined
                ? privateReleaseSearchTimeoutMs
                : 6000,
            ),
          ]);
          const result = await inspectPrivateDraft.inspectReleases(
            session.userId,
            input.value,
            { signal, stillSignedIn, selectionScope: csrf },
          );
          if (response.destroyed || stop.signal.aborted) return;
          if (!(await stillSignedIn())) return reply(response, 403);
          if (response.destroyed || stop.signal.aborted) return;
          const output = privateReleasePageOutput.safeParse(result);
          if (
            output.success &&
            !signal.aborted &&
            matchesPrivateReleasePage(output.data, input.value)
          )
            return reply(response, 200, undefined, output.data);
          return reply(response, 404);
        } finally {
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft &&
        request.url === privateWebMediaEvidencePath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          512,
          privateMediaEvidenceInput,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId &&
            (await drafts.list(session.userId)) !== null;
          const signal = AbortSignal.any([
            stop.signal,
            AbortSignal.timeout(6000),
          ]);
          const result = await inspectPrivateDraft.inspectMediaEvidence(
            session.userId,
            input.value,
            { signal, stillSignedIn },
          );
          if (response.destroyed || stop.signal.aborted) return;
          if (!(await stillSignedIn())) return reply(response, 403);
          if (response.destroyed || stop.signal.aborted) return;
          const output = privateMediaEvidenceOutput.safeParse(result);
          if (
            output.success &&
            !signal.aborted &&
            matchesPrivateMediaEvidence(output.data, input.value)
          )
            return reply(response, 200, undefined, output.data);
          return reply(response, 404);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft &&
        request.url === privateWebQueuePairPath
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          512,
          privateQueuePairInput,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId &&
            (await drafts.list(session.userId)) !== null;
          const signal = AbortSignal.any([
            stop.signal,
            AbortSignal.timeout(12000),
          ]);
          const result = await inspectPrivateDraft.inspectQueuePair(
            session.userId,
            input.value,
            () => ({ signal, stillSignedIn }),
          );
          if (response.destroyed || stop.signal.aborted) return;
          if (!(await stillSignedIn())) return reply(response, 403);
          if (response.destroyed || stop.signal.aborted) return;
          const output = privateQueuePairOutput.safeParse(result);
          if (
            output.success &&
            !signal.aborted &&
            matchesPrivateQueuePage(
              output.data.first,
              input.value.firstPage,
              input.value.filters,
            ) &&
            matchesPrivateQueuePage(
              output.data.second,
              input.value.secondPage,
              input.value.filters,
            )
          )
            return reply(response, 200, undefined, output.data);
          return reply(response, 404);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft &&
        (request.url === privateWebRadarrPagePath ||
          request.url === privateWebQueuePath ||
          request.url === privateWebHistoryPath ||
          request.url === privateWebWantedPath ||
          request.url === privateWebQualityProfilesPath)
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const isQueue = request.url === privateWebQueuePath;
        const isHistory = request.url === privateWebHistoryPath;
        const isWanted = request.url === privateWebWantedPath;
        const isQualityProfiles = request.url === privateWebQualityProfilesPath;
        const input = await readBoundedLocalJson<
          | z.infer<typeof privateQueueInput>
          | z.infer<typeof privateHistoryInput>
          | z.infer<typeof privateWantedInput>
          | z.infer<typeof privateQualityProfileInput>
          | z.infer<typeof privateWebRadarrPageInput>
        >(
          request.rawHeaders,
          request,
          isQueue ? maxQueueObservationRefLength + 512 : isWanted ? 4096 : 512,
          isQualityProfiles
            ? privateQualityProfileInput
            : isWanted
              ? privateWantedInput
              : isHistory
                ? privateHistoryInput
                : isQueue
                  ? privateQueueInput
                  : privateWebRadarrPageInput,
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        if (
          activeEpisodeReaders.size >= 2 ||
          activeEpisodeReaders.has(session.userId)
        )
          return reply(response, 429);
        activeEpisodeReaders.add(session.userId);
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId &&
            (await drafts.list(session.userId)) !== null;
          const result = await (
            isQualityProfiles
              ? inspectPrivateDraft.inspectQualityProfiles
              : isWanted
                ? inspectPrivateDraft.inspectWanted
                : isHistory
                  ? inspectPrivateDraft.inspectHistory
                  : isQueue
                    ? inspectPrivateDraft.inspectQueue
                    : inspectPrivateDraft.inspectRadarrPage
          )(session.userId, input.value, {
            signal: stop.signal,
            stillSignedIn,
            ...(isQueue || isWanted ? { selectionScope: csrf } : {}),
          });
          if (response.destroyed || stop.signal.aborted) return;
          if (!(await stillSignedIn())) return reply(response, 403);
          if (response.destroyed || stop.signal.aborted) return;
          if (isQualityProfiles) {
            const query = privateQualityProfileInput.safeParse(input.value),
              output = privateQualityProfileOutput.safeParse(result);
            return query.success &&
              output.success &&
              matchesPrivateQualityProfile(output.data, query.data)
              ? reply(response, 200, undefined, output.data)
              : reply(response, 404);
          }
          if (isWanted) {
            const query = privateWantedInput.safeParse(input.value),
              output = privateWantedOutput.safeParse(result);
            return query.success &&
              output.success &&
              matchesPrivateWantedPage(output.data, query.data)
              ? reply(response, 200, undefined, output.data)
              : reply(response, 404);
          }
          if (isHistory) {
            const query = privateHistoryInput.safeParse(input.value),
              output = privateHistoryOutput.safeParse(result);
            return query.success &&
              output.success &&
              matchesPrivateHistoryPage(
                output.data,
                query.data.page,
                query.data.filters,
                query.data.relatedTo,
              )
              ? reply(response, 200, undefined, output.data)
              : reply(response, 404);
          }
          if (isQueue) {
            const query = privateQueueInput.safeParse(input.value),
              output = privateQueueOutput.safeParse(result);
            return query.success &&
              output.success &&
              matchesPrivateQueuePage(
                output.data,
                query.data.page,
                query.data.filters,
                query.data.comparison,
              )
              ? reply(response, 200, undefined, output.data)
              : reply(response, 404);
          }
          const output = privateSingleCataloguePageOutput.safeParse(result);
          const query = privateWebRadarrPageInput.safeParse(input.value);
          if (
            query.success &&
            output.success &&
            matchesPrivateCatalogueStatistics(output.data, query.data) &&
            (output.data.state === "unavailable" ||
              (output.data.kind === "radarr" &&
                output.data.page === query.data.page))
          )
            return reply(response, 200, undefined, output.data);
          return reply(response, 404);
        } finally {
          activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        privateSourceSetup &&
        drafts !== undefined &&
        inspectPrivateDraft &&
        (request.url === privateArrDraftReadPath ||
          request.url === privateArrDraftEpisodesPath)
      ) {
        if (request.method !== "POST") return reply(response, 404);
        const readingEpisodes = request.url === privateArrDraftEpisodesPath;
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (
          !csrf ||
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        const input = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          readingEpisodes ? 512 : 256,
          z
            .strictObject({
              draftId: demoDraftId,
              checkApproval: z.literal(true).optional(),
            })
            .or(
              z.strictObject({
                draftId: demoDraftId,
                seriesId: z.int().positive().max(2147483647),
                includeFileDetails: z.boolean().optional(),
                seasonChoice: privateSonarrSeasonChoice.optional(),
                selection: z.string().regex(/^\d{13}[.][a-f0-9]{64}$/u),
              }),
            ),
        );
        if (input.kind !== "ok") return reply(response, bodyStatus(input.kind));
        const selection = "seriesId" in input.value ? input.value : null;
        if (readingEpisodes !== (selection !== null))
          return reply(response, 400);
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        if (readingEpisodes) {
          if (
            activeEpisodeReaders.size >= 2 ||
            activeEpisodeReaders.has(session.userId)
          )
            return reply(response, 429);
          activeEpisodeReaders.add(session.userId);
        }
        const stop = new AbortController();
        const abort = () => stop.abort();
        response.once("close", abort);
        try {
          const stillSignedIn = async () =>
            (await resolveSession(token))?.userId === session.userId;
          const permission = {
            signal: stop.signal,
            stillSignedIn,
            selectionScope: csrf,
          };
          const result =
            selection === null
              ? "checkApproval" in input.value &&
                input.value.checkApproval === true
                ? await inspectPrivateDraft.checkApproval(
                    session.userId,
                    input.value.draftId,
                    permission,
                  )
                : await inspectPrivateDraft(
                    session.userId,
                    input.value.draftId,
                    permission,
                  )
              : await inspectPrivateDraft.inspectSonarrEpisodes(
                  session.userId,
                  selection.draftId,
                  selection.seriesId,
                  selection.selection,
                  permission,
                  ...(selection.includeFileDetails === true
                    ? ([true] as const)
                    : ([] as const)),
                );
          if (response.destroyed) return;
          if (!(await stillSignedIn())) return reply(response, 401);
          if ((await drafts.list(session.userId)) === null)
            return reply(response, 403);
          const projected =
            selection !== null &&
            result.state === "available" &&
            "seasonCoverage" in result
              ? {
                  ...result,
                  episodes: result.episodes.map((episode) => {
                    const row = { ...episode };
                    if (selection.includeFileDetails !== true)
                      delete row.declaredFile;
                    return {
                      ...row,
                      availability: classifyPrivateEpisodeAvailability(
                        episode,
                        result.observedAt,
                      ),
                    };
                  }),
                  ...(selection.seasonChoice === undefined
                    ? {}
                    : {
                        seasonPreview: previewPrivateSonarrSeasons(
                          result.seasonCoverage,
                          selection.seasonChoice,
                        ),
                      }),
                }
              : result;
          return reply(response, 200, undefined, projected);
        } finally {
          if (readingEpisodes) activeEpisodeReaders.delete(session.userId);
          response.off("close", abort);
        }
      }
      if (
        drafts !== undefined &&
        (request.url === localArrDraftApiPath ||
          request.url === localArrDraftProbePath ||
          request.url === localArrDraftRenamePath ||
          request.url === localArrDraftAddressPath ||
          request.url === localArrDraftKeyPath)
      ) {
        const testing = request.url === localArrDraftProbePath;
        const renaming = request.url === localArrDraftRenamePath;
        const addingKey = request.url === localArrDraftKeyPath;
        if (addingKey && (!drafts.addKey || request.method !== "POST"))
          return reply(response, 404);
        const changingAddress = request.url === localArrDraftAddressPath;
        if (
          changingAddress &&
          (!drafts.changeAddress || request.method !== "POST")
        )
          return reply(response, 404);
        if (renaming && (!drafts.rename || request.method !== "POST"))
          return reply(response, 404);
        if (testing && (!drafts.probe || request.method !== "POST"))
          return reply(response, 404);
        if (request.method !== "GET" && request.method !== "POST")
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        if (token === null) return reply(response, 401);
        const csrf = csrfFor(token);
        if (csrf === null) return reply(response, 404);
        if (request.method === "GET") {
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          const data = await drafts.list(session.userId);
          if (data === null) return reply(response, 403);
          if (
            privateSourceSetup &&
            (await resolveSession(token))?.userId !== session.userId
          )
            return reply(response, 401);
          return reply(response, 200, undefined, {
            items: data.items.map((row) => ({
              ...publicDraft(row),
              baseUrl: row.baseUrl,
              ...(row.demoDefaults === undefined
                ? {}
                : { demoDefaults: publicDemoDefaults(row.demoDefaults) }),
            })),
            truncated: data.truncated,
            probeAvailable: drafts.probe !== undefined,
            fixtureObserverAccessAvailable: fixtureObserverAccess !== undefined,
            canRename: drafts.rename !== undefined,
            canChangeAddress: drafts.changeAddress !== undefined,
            canAddKey: drafts.addKey !== undefined,
            ...(privateSourceSetup
              ? {
                  privateSourceSetup: true,
                  localMcpAccount: session.userId,
                }
              : {}),
            ...(privateSourceSetup && privateDraftAddition
              ? {
                  privateAdditionAvailable: true,
                  ...(privateDraftAddition.filmReceiptAvailable
                    ? { filmRehearsalAvailable: true }
                    : {}),
                  ...(privateDraftAddition.seriesBatchRehearsalAvailable
                    ? { seriesBatchRehearsalAvailable: true }
                    : {}),
                  ...(privateDraftAddition.discovery
                    ? { disposableTitleDiscoveryAvailable: true }
                    : {}),
                }
              : {}),
            ...(privateSourceSetup && inspectPrivateDraft
              ? { privateReadAvailable: true }
              : {}),
            ...(activeConnections ? { activeConnectionsAvailable: true } : {}),
            canSaveDemoDefaults: drafts.saveDemoDefaults !== undefined,
            canCheckDemoReadiness:
              drafts.probe !== undefined && drafts.references !== undefined,
            ...(previewFixtureAdditionBatch
              ? { fixtureAdditionBatchAvailable: true }
              : {}),
            ...(additionMemberIds.length > 0
              ? { fixtureAdditionMemberIds: additionMemberIds }
              : {}),
            ...(referenceMemberIds.length > 0
              ? { fixtureReferenceMemberIds: referenceMemberIds }
              : {}),
            ...(memberIds.size > 0
              ? { fixtureDraftMemberIds: [...memberIds] }
              : {}),
            ...(fixtureDraftPreview
              ? {
                  fixtureDraftPreviewId: fixtureDraftPreview.draftId,
                  fixtureDraftPublicationAvailable:
                    fixtureDraftPublication !== undefined,
                }
              : {}),
            csrf,
          });
        }
        if (
          !allowsMutation(request) ||
          !matchesDraftCsrf(request.rawHeaders, csrf)
        )
          return reply(response, 403);
        if (renaming && drafts.rename !== undefined) {
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            2048,
            renameDraftInput,
          );
          if (input.kind !== "ok")
            return reply(response, bodyStatus(input.kind));
          if (response.destroyed) return;
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          if (response.destroyed) return;
          const result = await drafts.rename(session.userId, input.value);
          const code =
            result === "changed"
              ? 204
              : result === "forbidden"
                ? 403
                : result === "stale"
                  ? 409
                  : result === "invalid"
                    ? 400
                    : 503;
          return reply(response, code);
        }
        if (changingAddress && drafts.changeAddress !== undefined) {
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            32768,
            changeDraftAddressInput,
          );
          if (input.kind !== "ok")
            return reply(response, bodyStatus(input.kind));
          if (response.destroyed) return;
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          if (response.destroyed) return;
          const result = await drafts.changeAddress(
            session.userId,
            input.value,
          );
          const code =
            result === "changed"
              ? 204
              : result === "forbidden"
                ? 403
                : result === "stale"
                  ? 409
                  : result === "invalid"
                    ? 400
                    : 503;
          return reply(response, code);
        }
        if (addingKey && drafts.addKey !== undefined) {
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            16384,
            addDraftKeyInput,
          );
          if (input.kind !== "ok")
            return reply(response, bodyStatus(input.kind));
          if (response.destroyed) return;
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          if (response.destroyed) return;
          const result = await drafts.addKey(session.userId, input.value);
          const code =
            result === "changed"
              ? 204
              : result === "forbidden"
                ? 403
                : result === "stale"
                  ? 409
                  : result === "invalid"
                    ? 400
                    : 503;
          return reply(response, code);
        }
        if (testing && drafts.probe !== undefined) {
          const input = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            256,
            probeInput,
          );
          if (input.kind !== "ok")
            return reply(response, bodyStatus(input.kind));
          if (response.destroyed) return;
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          const initial = await drafts.list(session.userId);
          if (initial === null) return reply(response, 403);
          if (response.destroyed) return;
          if (probeRunning) return reply(response, 409);
          probeRunning = true;
          try {
            if ("action" in input.value) {
              if (drafts.references === undefined) return reply(response, 404);
              const { draftId } = input.value;
              const selected = initial.items.find((row) => row.id === draftId);
              if (!selected) return reply(response, 409);
              const saved = selected.demoDefaults;
              const result = (state: string) =>
                reply(response, 200, undefined, {
                  state,
                  activationAvailable: false,
                });
              if (saved === undefined) return result("incomplete");
              const references = projectArrDefaultReferences(
                await drafts.references(selected.kind),
              );
              const current = await resolveSession(token);
              if (current === null || current.userId !== session.userId)
                return reply(response, 401);
              const latest = await drafts.list(current.userId);
              if (latest === null) return reply(response, 403);
              const row = latest.items.find((row) => row.id === draftId);
              if (
                !row ||
                row.kind !== selected.kind ||
                row.demoDefaults?.profile.id !== saved.profile.id ||
                row.demoDefaults.folder.id !== saved.folder.id
              )
                return reply(response, 409);
              if (references === null) return result("unavailable");
              const choices = inspectArrDefaults(
                references,
                saved.profile.id,
                saved.folder.id,
              );
              if (choices.state !== "available") return result(choices.state);
              if (
                choices.profile.name !== saved.profile.name ||
                choices.folder.path !== saved.folder.path
              )
                return result("reference-changed");
              return result("fixture-verified");
            }
            const { kind } = input.value;
            if ("profileId" in input.value) {
              if (drafts.references === undefined) return reply(response, 404);
              const refs = projectArrDefaultReferences(
                await drafts.references(kind),
              );
              if (refs === null)
                return reply(response, 503, undefined, {
                  state: "unavailable",
                });
              const choices = inspectArrDefaults(
                refs,
                input.value.profileId,
                input.value.folderId,
              );
              if (choices.state !== "available")
                return reply(response, 409, undefined, {
                  state: choices.state,
                });
              const { profile, folder } = choices;
              if (!("draftId" in input.value))
                return reply(response, 200, undefined, {
                  state: "defaults-preview",
                  profile,
                  folder,
                });
              if (drafts.saveDemoDefaults === undefined)
                return reply(response, 404);
              if (response.destroyed) return;
              // Recheck the session after the fixture read and the draft/account
              // together again in the repository writer.
              const current = await resolveSession(token);
              if (current === null || current.userId !== session.userId)
                return reply(response, 401);
              if (response.destroyed) return;
              const saved = await drafts.saveDemoDefaults(current.userId, {
                draftId: input.value.draftId,
                kind,
                profileId: profile.id,
                profileName: profile.name,
                folderId: folder.id,
                folderPath: folder.path,
              });
              return saved === null
                ? reply(response, 409, undefined, {
                    state: "draft-unavailable",
                  })
                : reply(response, 200, undefined, {
                    state: "defaults-saved",
                    ...publicDemoDefaults(saved),
                  });
            }
            const result = await drafts.probe(kind);
            if (
              result.state !== "reachable" ||
              typeof result.version !== "string" ||
              !/^(?:\d{1,5}\.){3}\d{1,5}$/u.test(result.version)
            )
              return reply(response, 200, undefined, { state: "unavailable" });
            const refs =
              drafts.references === undefined
                ? null
                : projectArrDefaultReferences(await drafts.references(kind));
            return reply(response, 200, undefined, {
              state: "reachable",
              version: result.version,
              ...(refs === null ? {} : { references: refs }),
            });
          } finally {
            probeRunning = false;
          }
        }
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          16_384,
          draftInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const session = await resolveSession(token);
        if (session === null) return reply(response, 401);
        if ((await drafts.list(session.userId)) === null)
          return reply(response, 403);
        if (response.destroyed) return;
        let entry: ArrDraft | null;
        if (trustedEdge) {
          if (!drafts.createBound) return reply(response, 404);
          const digest = readWebSessionDigest(token);
          if (!digest) return reply(response, 401);
          try {
            entry = await drafts.createBound(
              session.userId,
              body.value,
              digest,
            );
          } finally {
            digest.fill(0);
          }
        } else entry = await drafts.create(session.userId, body.value);
        return entry === null
          ? reply(response, 400)
          : reply(response, 201, undefined, publicDraft(entry));
      }
      if (request.method === "GET" && page !== undefined) {
        const path = request.url ?? "";
        const asset = page.assets.get(path);
        // Static build artifacts contain no fixture data. Serving them without
        // a DB lookup also lets browsers load CSS and JS concurrently.
        if (asset !== undefined) {
          return response
            .writeHead(200, {
              ...security,
              Connection: "close",
              "Content-Type": asset.contentType,
            })
            .end(asset.body);
        }
        if (path === "/") {
          const token = cookies.read("session", request.rawHeaders);
          if (token === null || (await resolveSession(token)) === null) {
            return response
              .writeHead(303, {
                ...security,
                Location: "/login",
                Connection: "close",
              })
              .end();
          }
          return response
            .writeHead(200, {
              ...security,
              Connection: "close",
              "Content-Type": "text/html; charset=utf-8",
              "Content-Security-Policy":
                "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'" +
                (trustedEdge ? "; manifest-src 'self'; worker-src 'self'" : ""),
            })
            .end(
              trustedEdge
                ? page.html.replace(
                    "</head>",
                    productionPwaHead +
                      '<script src="/pwa/register.js" defer></script></head>',
                  )
                : page.html,
            );
        }
      }
      if (
        request.url === demoMonitoringSimulationPath &&
        request.method === "GET"
      ) {
        if (!monitoringSimulations) return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        const result = await monitoringSimulations.read(session.userId);
        return result === null
          ? reply(response, 404)
          : reply(response, 200, undefined, result);
      }
      if (request.url === demoMonitoringHistoryPath) {
        if (request.method !== "GET" || !readMonitoringHistory)
          return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        const history = await readMonitoringHistory(session.userId);
        return history === null
          ? reply(response, 404)
          : reply(response, 200, undefined, history);
      }
      if (
        request.url === demoSeriesPausePath ||
        request.url === demoSeriesActivationPath ||
        request.url === demoSeriesMonitoringBatchPath ||
        request.url === demoMixedMonitoringBatchPath ||
        request.url === demoMonitoringSimulationPath ||
        request.url === demoMonitoringSimulationUndoPath ||
        request.url === demoMonitoringSimulationUndoBatchPath ||
        request.url === demoMonitoringUndoPreviewPath ||
        request.url === demoMonitoringRuleReviewPath ||
        request.url === demoMonitoringRuleListPath
      ) {
        async function preview<T>(
          schema: z.ZodType<T>,
          maximumBytes: number,
          reader:
            ((userId: string, args: T) => Promise<object | null>) | undefined,
        ) {
          if (request.method !== "POST" || !reader) return reply(response, 404);
          if (!allowsMutation(request)) return reply(response, 403);
          const token = cookies.read("session", request.rawHeaders);
          if (token === null || (await resolveSession(token)) === null)
            return reply(response, 401);
          const body = await readBoundedLocalJson(
            request.rawHeaders,
            request,
            maximumBytes,
            schema,
          );
          if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
          if (response.destroyed) return;
          const session = await resolveSession(token);
          if (session === null) return reply(response, 401);
          const result = await reader(session.userId, body.value);
          return result === null
            ? reply(response, 404)
            : reply(response, 200, undefined, result);
        }
        if (request.url === demoMonitoringSimulationPath)
          return preview(
            demoMonitoringSimulationInput,
            24 * 1024,
            monitoringSimulations &&
              ((userId, input) =>
                monitoringSimulations.record(userId, "web", input)),
          );
        if (request.url === demoMonitoringSimulationUndoBatchPath)
          return preview(
            demoMonitoringSimulationUndoBatchInput,
            512,
            monitoringSimulations &&
              ((userId, input) =>
                monitoringSimulations.undoBatch(userId, input.eventIds)),
          );
        if (request.url === demoMonitoringSimulationUndoPath)
          return preview(
            demoMonitoringUndoInput,
            256,
            monitoringSimulations &&
              ((userId, input) =>
                monitoringSimulations.undo(userId, input.eventId)),
          );
        if (request.url === demoMonitoringRuleListPath)
          return preview(
            privateMonitoringListInput,
            512,
            listPrivateMonitoringRules &&
              ((subjectId, { source, after }) =>
                listPrivateMonitoringRules(subjectId, source, after)),
          );
        if (request.url === demoMonitoringRuleReviewPath)
          return preview(
            privateMonitoringReviewInput,
            256,
            readPrivateMonitoringRule &&
              ((subjectId, { ruleId }) =>
                readPrivateMonitoringRule(subjectId, ruleId)),
          );
        if (request.url === demoMonitoringUndoPreviewPath)
          return preview(demoMonitoringUndoInput, 256, readMonitoringUndo);
        if (request.url === demoMixedMonitoringBatchPath)
          return preview(
            demoMixedMonitoringBatchInput,
            24 * 1024,
            readMixedMonitoringBatch,
          );
        if (request.url === demoSeriesMonitoringBatchPath)
          return preview(
            demoSeriesMonitoringBatchInput,
            24 * 1024,
            readSeriesMonitoringBatch,
          );
        return request.url === demoSeriesActivationPath
          ? preview(demoSeriesActivationInput, 2048, readSeriesActivation)
          : preview(demoSeriesPauseInput, 2048, readSeriesPause);
      }
      if (request.url === demoSeriesBatchReviewPath) {
        if (request.method !== "POST" || !readSeriesSettings || !readLibrary)
          return reply(response, 404);
        // A bounded read-only POST avoids putting up to 20 identities in the URL.
        // Reuse the strict local same-origin admission without introducing a write.
        if (!allowsMutation(request)) return reply(response, 403);
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null || token === null) return reply(response, 401);
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          24 * 1024,
          demoSeriesBatchReviewInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const result = await reviewDemoSeriesBatch(
          body.value.items,
          (selection, choice) =>
            readSeriesSettings(session.userId, selection, choice),
          () => readLibrary(session.userId),
        );
        if (response.destroyed) return;
        const confirmed = await resolveSession(token);
        if (confirmed?.userId !== session.userId) return reply(response, 401);
        return result === null
          ? reply(response, 400)
          : reply(response, 200, undefined, result);
      }
      const episodeRequest =
        readSeriesEpisodes !== undefined &&
        request.url?.startsWith(demoSeriesEpisodesPath + "?");
      const seasonRequest =
        readSeriesSeasons !== undefined &&
        request.url?.startsWith(demoSeriesSeasonsPath + "?");
      const settingsRequest =
        readSeriesSettings !== undefined &&
        request.url?.startsWith(demoSeriesSettingsPath + "?");
      if (episodeRequest || seasonRequest || settingsRequest) {
        if (request.method !== "GET") return reply(response, 404);
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null || token === null) return reply(response, 401);
        const query =
          request.url?.slice(
            (settingsRequest
              ? demoSeriesSettingsPath
              : episodeRequest
                ? demoSeriesEpisodesPath
                : demoSeriesSeasonsPath
            ).length + 1,
          ) ?? "";
        if (query.length > 2400) return reply(response, 400);
        const values = new URLSearchParams(query);
        for (const [key] of values)
          if (values.getAll(key).length !== 1) return reply(response, 400);
        const data = Object.fromEntries(values);
        if (
          !/^[1-9][0-9]{0,15}$/.test(data.seriesId ?? "") ||
          !/^[1-9][0-9]{3}$/.test(data.year ?? "")
        )
          return reply(response, 400);
        if (settingsRequest && readSeriesSettings) {
          const nativeId = /^[1-9][0-9]{0,9}$/;
          if (
            (data.profileId !== undefined && !nativeId.test(data.profileId)) ||
            (data.folderId !== undefined && !nativeId.test(data.folderId))
          )
            return reply(response, 400);
          let reviewSeasons: unknown;
          if (data.reviewSeasons !== undefined) {
            try {
              reviewSeasons = JSON.parse(data.reviewSeasons) as unknown;
            } catch {
              return reply(response, 400);
            }
          }
          const input = demoSeriesSettingsInput.safeParse({
            ...data,
            reviewSeasons,
            seriesId: Number(data.seriesId),
            year: Number(data.year),
            profileId:
              data.profileId === undefined ? undefined : Number(data.profileId),
            folderId:
              data.folderId === undefined ? undefined : Number(data.folderId),
          });
          if (!input.success) return reply(response, 400);
          const {
            seriesType,
            profileId,
            folderId,
            reviewSeasons: chosenSeasons,
            future,
            monitor,
            search,
            ...selection
          } = input.data;
          const result = await readSeriesSettings(session.userId, selection, {
            seriesType,
            profileId,
            folderId,
            reviewSeasons: chosenSeasons,
            future,
            monitor,
            search,
          });
          if (response.destroyed) return;
          const confirmed = await resolveSession(token);
          if (confirmed?.userId !== session.userId) return reply(response, 401);
          return result === null
            ? reply(response, 404)
            : reply(response, 200, undefined, result);
        }
        const input = {
          ...data,
          seriesId: Number(data.seriesId),
          year: Number(data.year),
        } as Record<string, unknown>;
        const keys = episodeRequest
          ? ["positions", "monitoringSeasons"]
          : ["choice"];
        for (const key of keys) {
          if (data[key] === undefined) continue;
          try {
            input[key] = JSON.parse(data[key]) as unknown;
          } catch {
            return reply(response, 400);
          }
        }
        if (episodeRequest && readSeriesEpisodes) {
          const parsed = demoSeriesEpisodeInput.safeParse(input);
          if (!parsed.success) return reply(response, 400);
          const {
            positions,
            monitor,
            search,
            monitoringMode,
            monitoringSeasons,
            ...selection
          } = parsed.data;
          const result = await readSeriesEpisodes(
            session.userId,
            selection,
            positions,
          );
          return result === null
            ? reply(response, 404)
            : reply(
                response,
                200,
                undefined,
                withDemoSonarrIntent(
                  withDemoEpisodeMonitoring(
                    result,
                    monitoringMode,
                    monitoringSeasons,
                  ),
                  { monitor, search },
                ),
              );
        }
        if (!readSeriesSeasons) return reply(response, 404);
        const parsed = demoSeriesSeasonInput.safeParse(input);
        if (!parsed.success) return reply(response, 400);
        const { choice, future, monitor, search, ...selection } = parsed.data;
        const result = await readSeriesSeasons(session.userId, selection);
        return result === null
          ? reply(response, 404)
          : reply(
              response,
              200,
              undefined,
              withDemoSonarrIntent(
                previewDemoSeriesScope(result, { choice, future }),
                { monitor, search },
              ),
            );
      }
      if (
        request.method === "GET" &&
        (request.url === demoLibrarySearchPath ||
          request.url?.startsWith(demoLibrarySearchPath + "?"))
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        const library = await readLibrary?.(session.userId);
        if (library == null) return reply(response, 404);
        const result = demoLibrarySearch(
          request.url.slice(demoLibrarySearchPath.length + 1),
          library,
        );
        return result === null
          ? reply(response, 400)
          : reply(response, 200, undefined, result);
      }
      if (
        request.method === "GET" &&
        readMonitoringEvidence &&
        (request.url === demoMonitoringEvidencePath ||
          request.url?.startsWith(demoMonitoringEvidencePath + "?"))
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        const query = request.url.slice(demoMonitoringEvidencePath.length + 1);
        if (query.length > 80) return reply(response, 400);
        const params = new URLSearchParams(query);
        const source = params.get("source");
        if (
          params.size !== 1 ||
          source === null ||
          !demoSourceIdPattern.test(source)
        )
          return reply(response, 400);
        const data = await readMonitoringEvidence(session.userId, source);
        return data === null
          ? reply(response, 404)
          : reply(response, 200, undefined, data);
      }
      if (
        request.method === "GET" &&
        request.url === demoMonitoringSummaryPath &&
        readMonitoringSummary
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        const data = await readMonitoringSummary(session.userId);
        return data === null
          ? reply(response, 404)
          : reply(response, 200, undefined, data);
      }
      if (
        request.method === "GET" &&
        request.url === localArrDiagnosticsPath &&
        readSourceDiagnostics
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (token === null || session === null) return reply(response, 401);
        const raw = await readSourceDiagnostics(session.userId);
        if ((await resolveSession(token))?.userId !== session.userId)
          return reply(response, 401);
        const report = localArrDiagnosticSnapshot.safeParse(raw);
        return report.success
          ? reply(response, 200, undefined, report.data)
          : reply(response, 404);
      }
      if (
        request.method === "GET" &&
        (request.url === status ||
          request.url === localDemoSeriesPath ||
          request.url === demoMoviesPath ||
          request.url === demoLibraryPath ||
          request.url === demoLibraryWorksPath ||
          request.url === demoMissingFilmsPath ||
          request.url === demoMissingEpisodesPath ||
          (request.url === demoCalendarPath && readCalendar !== undefined))
      ) {
        const token = cookies.read("session", request.rawHeaders);
        const session = token === null ? null : await resolveSession(token);
        if (session === null) return reply(response, 401);
        if (request.url !== status) {
          const reader =
            request.url === localDemoSeriesPath
              ? readSeries
              : request.url === demoMoviesPath
                ? readMovies
                : request.url === demoLibraryWorksPath
                  ? readWorks
                  : request.url === demoMissingFilmsPath
                    ? readMissingFilms
                    : request.url === demoMissingEpisodesPath
                      ? readMissingEpisodes
                      : request.url === demoCalendarPath
                        ? readCalendar
                        : readLibrary;
          const data = await reader?.(session.userId);
          return data == null
            ? reply(response, 404)
            : reply(response, 200, undefined, data);
        }
        return reply(response, 204);
      }
      if (
        request.method !== "POST" ||
        (request.url !== start &&
          request.url !== confirm &&
          !(recoveryEnabled && request.url === recovery) &&
          !(
            loginEnrollmentEnabled &&
            (request.url === loginEnrollmentBeginPath ||
              request.url === loginEnrollmentConfirmPath)
          ) &&
          !(passwordOnlyEnabled && request.url === passwordOnlyPath) &&
          !(
            passkeyEnabled &&
            (request.url === passkeyOptionsPath ||
              request.url === passkeyLoginPath)
          ))
      )
        return reply(response, 404);
      const admittedClient = transport.mutationClient(request);
      if (admittedClient === null) return reply(response, 403);

      if (request.url === start) {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          extendedEnabled ? prolongedPasswordInput : passwordInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const old = cookies.read("challenge", request.rawHeaders);
        if (old !== null) await login.cancelBrowser(old);
        const challenge = await login.beginBrowser({
          peerIp: admittedClient,
          ...body.value,
        });
        if (challenge === null)
          return reply(response, 401, cookies.expire("challenge"));
        if (response.destroyed)
          return void (await login.cancelBrowser(challenge.token));
        if (
          loginEnrollmentEnabled &&
          (challenge.enrollmentDisposition === "enrollment-required" ||
            challenge.enrollmentDisposition === "password-only-permitted")
        )
          response.setHeader(
            "X-ArrPilot-Enrollment",
            challenge.enrollmentDisposition,
          );
        if (passwordOnlyEnabled && challenge.passwordOnlyAllowed === true)
          response.setHeader("X-ArrPilot-Password-Only", "allowed");
        return reply(
          response,
          204,
          cookies.set("challenge", challenge.token, challenge.remainingSeconds),
        );
      }

      const token = cookies.read("challenge", request.rawHeaders);
      if (token === null) return reply(response, 401);
      if (loginEnrollmentEnabled && request.url === loginEnrollmentBeginPath) {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          z.strictObject({}),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const result = await login.beginFirstFactorBrowser!(
          admittedClient,
          token,
        );
        const checked = z
          .strictObject({
            setupUri: z.string().max(1024).startsWith("otpauth://totp/"),
          })
          .safeParse(result);
        if (!checked.success || response.destroyed) {
          await login.cancelBrowser(token);
          if (response.destroyed) return;
          return reply(response, 401, cookies.expire("challenge"));
        }
        return reply(response, 200, undefined, checked.data);
      }
      if (
        loginEnrollmentEnabled &&
        request.url === loginEnrollmentConfirmPath
      ) {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          z.strictObject({ code: z.string().regex(/^\d{6}$/u) }),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const committed = await login.confirmFirstFactorBrowser!(
          admittedClient,
          token,
          body.value.code,
        );
        if (response.destroyed) return;
        return reply(
          response,
          committed ? 204 : 401,
          cookies.expire("challenge"),
        );
      }
      if (passwordOnlyEnabled && request.url === passwordOnlyPath) {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          z.strictObject({}),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const session = await login.completePasswordOnlyBrowser!(
          admittedClient,
          token,
        );
        if (!session) return reply(response, 401);
        const remaining = await options.readSessionCookieLifetime!(
          session.token,
        );
        if (
          remaining === null ||
          !Number.isSafeInteger(remaining) ||
          remaining < 1 ||
          remaining > 30 * 86400
        )
          return reply(response, 503, cookies.expire("challenge"));
        return reply(response, 204, cookies.promote(session.token, remaining));
      }
      if (passkeyEnabled && request.url === passkeyOptionsPath) {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          maxBody,
          z.strictObject({}),
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const options = await login.beginPasskeyBrowser!(admittedClient, token);
        return options
          ? reply(response, 200, undefined, options)
          : reply(response, 401);
      }
      if (passkeyEnabled && request.url === passkeyLoginPath) {
        const body = await readBoundedLocalJson(
          request.rawHeaders,
          request,
          32768,
          passkeyAssertionInput,
        );
        if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
        if (response.destroyed) return;
        const { userHandle, ...authenticator } = body.value.response;
        const credential = {
          ...body.value,
          response: { ...authenticator, ...(userHandle ? { userHandle } : {}) },
        } as AuthenticationResponseJSON;
        const session = await login.completePasskeyBrowser!(
          admittedClient,
          token,
          credential,
        );
        if (!session) return reply(response, 401);
        const remaining = await options.readSessionCookieLifetime!(
          session.token,
        );
        if (
          remaining === null ||
          !Number.isSafeInteger(remaining) ||
          remaining < 1 ||
          remaining > 30 * 86400
        )
          return reply(response, 503, cookies.expire("challenge"));
        return reply(response, 204, cookies.promote(session.token, remaining));
      }
      const body = await readBoundedLocalJson(
        request.rawHeaders,
        request,
        maxBody,
        request.url === recovery ? recoveryInput : totpInput,
      );
      if (body.kind !== "ok") return reply(response, bodyStatus(body.kind));
      if (response.destroyed) return;
      const session =
        request.url === recovery
          ? await login.completeRecoveryBrowser!(
              admittedClient,
              token,
              body.value.code,
            )
          : await login.completeBrowser(admittedClient, token, body.value.code);
      if (session === null) return reply(response, 401);
      // Production uses the actual committed session's remaining absolute
      // lifetime. Local rehearsals retain the historical 15-minute cookie.
      const remaining = extendedEnabled
        ? await options.readSessionCookieLifetime!(session.token)
        : 900;
      if (
        remaining === null ||
        !Number.isSafeInteger(remaining) ||
        remaining < 1 ||
        remaining > 30 * 86400
      )
        return reply(response, 503, cookies.expire("challenge"));
      return reply(response, 204, cookies.promote(session.token, remaining));
    } catch {
      return reply(response, 503);
    }
  };
}

function readCalendarBearer(headers: readonly string[]): string | null {
  let supplied: string | undefined;
  for (let i = 0; i < headers.length; i += 2) {
    if (headers[i]?.toLowerCase() !== "authorization") continue;
    if (supplied !== undefined) return null;
    supplied = headers[i + 1];
  }
  return /^Bearer ([A-Za-z0-9_-]{43})$/iu.exec(supplied ?? "")?.[1] ?? null;
}

function matchesDraftCsrf(
  headers: readonly string[],
  expected: string,
): boolean {
  let supplied: string | undefined;
  for (let i = 0; i < headers.length; i += 2) {
    if (headers[i]?.toLowerCase() !== "x-arrpilot-csrf") continue;
    if (supplied !== undefined) return false;
    supplied = headers[i + 1];
  }
  return (
    supplied !== undefined &&
    /^[A-Za-z0-9_-]{43}$/u.test(supplied) &&
    timingSafeEqual(
      Buffer.from(supplied, "ascii"),
      Buffer.from(expected, "ascii"),
    )
  );
}

function bodyStatus(
  reason: "invalid" | "too_large" | "unsupported_media",
): number {
  return reason === "too_large"
    ? 413
    : reason === "unsupported_media"
      ? 415
      : 400;
}
