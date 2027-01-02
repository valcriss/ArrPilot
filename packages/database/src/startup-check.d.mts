import type {
  ProductionOAuthReadGrantOptions,
  ProductionOAuthReadGrantStore,
  ProductionNativeMonitoringAuthority,
  ProductionNativeEpisodeModeAuthority,
  ProductionNativePolicyAuthority,
  ProductionNativeAdditionAuthority,
  ProductionNativeCommandAuthority,
  ProductionNativeTargetedBatchAuthority,
  ProductionNativeReleaseGroupAuthority,
  NativeCommandOperation,
} from "./production-oauth-read-grant.mjs";
import type {
  DurableOAuthReadConsent,
  DurableOAuthReadConsentOptions,
} from "./durable-oauth-read-consent.mjs";
import type {
  DurableOAuthProviderOptions,
  DurableOAuthProviderState,
} from "./durable-oauth-provider-state.mjs";

export type MovieMonitoringReceipt = {
  operationId: string;
  source: string | null;
  nativeMovieId: number;
  tmdbId: number;
  channel: "web" | "mcp";
  beforeMonitored: boolean;
  monitored: boolean;
  state:
    | "reserved"
    | "dispatching"
    | "reported"
    | "outcome-unknown"
    | "change-observed"
    | "refused";
  reason: string;
  createdAtMs: number;
  updatedAtMs: number;
  searchRequested: false;
  download: "not-verified";
};
export type SeriesMonitoringPolicyReceipt = {
  operationId: string;
  source: string | null;
  seriesId: number;
  tvdbId: number;
  channel: "web" | "mcp";
  policyKind: "series" | "future-seasons";
  beforeEnabled: boolean;
  enabled: boolean;
  state:
    | "reserved"
    | "dispatching"
    | "reported"
    | "outcome-unknown"
    | "change-observed"
    | "refused";
  reason: string;
  createdAtMs: number;
  updatedAtMs: number;
  searchRequested: false;
  download: "not-verified";
};
export type SeasonMonitoringPolicyReceipt = {
  operationId: string;
  source: string | null;
  seriesId: number;
  tvdbId: number;
  channel: "web" | "mcp";
  seasonNumber: number;
  beforeEnabled: boolean;
  enabled: boolean;
  state:
    | "reserved"
    | "dispatching"
    | "reported"
    | "outcome-unknown"
    | "change-observed"
    | "refused";
  reason: string;
  createdAtMs: number;
  updatedAtMs: number;
  searchRequested: false;
  download: "not-verified";
};
export type EpisodeMonitoringReceipt = {
  operationId: string;
  source: string | null;
  seriesId: number;
  tvdbId: number;
  operation: "add-only" | "remove-only";
  targets: readonly {
    id: number;
    tvdbId: number | null;
    seasonNumber: number;
    episodeNumber: number;
  }[];
  changedIds: readonly number[];
  state:
    | "reserved"
    | "dispatching"
    | "reported"
    | "outcome-unknown"
    | "change-observed"
    | "refused";
  reason: string;
  createdAtMs: number;
  updatedAtMs: number;
  searchRequested: false;
  seriesActivationRequested: false;
};
export type ActiveMovieAdditionBinding = Readonly<{
  id: string;
  kind: "radarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
export type MovieAdditionReceipt = {
  operationId: string;
  source: string | null;
  tmdbId: number;
  state:
    | "reserved"
    | "dispatching"
    | "accepted"
    | "outcome-unknown"
    | "registration-observed"
    | "refused";
  reason: string;
  nativeMovieId: number | null;
  createdAtMs: number;
  updatedAtMs: number;
  searchRequested: boolean;
  download: "not-verified";
};
export type ActiveSeriesAdditionBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
export type ActiveEpisodeMonitoringBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
export type ActiveMovieMonitoringBinding = Readonly<{
  id: string;
  kind: "radarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
export type ActiveSeriesMonitoringPolicyBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
export type ActiveSeasonMonitoringPolicyBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
export type SeriesAdditionReceipt = {
  operationId: string;
  source: string | null;
  tvdbId: number;
  state:
    | "reserved"
    | "dispatching"
    | "accepted"
    | "outcome-unknown"
    | "registration-observed"
    | "refused";
  reason: string;
  nativeSeriesId: number | null;
  createdAtMs: number;
  updatedAtMs: number;
  monitoring: "series-reported-unmonitored" | "not-verified";
  episodes: "not-verified";
  searchRequested: false;
  download: "not-verified";
};
type PrivateMonitoringSuspension = {
  state: "suspended";
  reason: "restored" | "operator";
  dueAt: string;
  suspensionObservedAt: string | null;
  initialMonitored: boolean;
  desiredMonitored: boolean;
  source: "enabled" | "disabled";
  access: "write-recorded" | "read-only-recorded";
  externalState: "not-checked";
};

type PrivateMonitoringCondition =
  | { state: "unavailable" }
  | {
      state: "recorded";
      mode: "files-present" | "profile-cutoff";
      positions: { season: number; episode: number }[];
    };

import type { Buffer } from "node:buffer";
import type {
  createSecretEnvelope,
  SecretEnvelopeContext,
} from "@arrpilot/security";
import type {
  AdminEnrollmentPasswordProof,
  WebLoginPasswordProof,
} from "./web-password-factor-contract.mjs";
import type { PendingTotpMaterial } from "./web-totp-factor.js";

export type InstallationSettings = Readonly<{
  locale: string;
  timeZone: string;
}>;

export type FirstAdminInput = Readonly<{
  token: string;
  emailNormalized: string;
  passwordHash: string;
}>;

export type WebSessionSnapshot = Readonly<{
  userId: string;
  accountActive: true;
  createdAtMs: bigint;
  lastActivityAtMs: bigint;
  absoluteExpiresAtMs: bigint;
  revokedAtMs: null;
}>;

export type ArrDraft = Readonly<{
  id: string;
  kind: "sonarr" | "radarr";
  name: string;
  state: "draft";
  hasApiKey: boolean;
}>;

export type ArrDemoDefaults = Readonly<{
  provenance: "local-fixture";
  profile: Readonly<{ id: number; name: string }>;
  folder: Readonly<{ id: number; path: string }>;
}>;
export type ArrDraftList = Readonly<{
  items: readonly Readonly<
    ArrDraft & { baseUrl: string | null; demoDefaults?: ArrDemoDefaults }
  >[];
  truncated: boolean;
}>;

export type ActiveArrSource = Readonly<{
  id: string;
  kind: "sonarr" | "radarr";
  name: string;
  version: string;
  state: "active-read-only" | "active-targeted-search";
  movieAdditionEnabled?: true;
  seriesAdditionEnabled?: true;
  episodeMonitoringEnabled?: true;
  movieMonitoringEnabled?: true;
  seriesMonitoringPolicyEnabled?: true;
  seasonMonitoringPolicyEnabled?: true;
  releaseGrabEnabled?: true;
}>;
export type PrivateArrDraftBinding = Readonly<{
  id: string;
  kind: "sonarr" | "radarr";
  baseUrl: string;
  revision: string;
}>;

export type ActiveArrWriteBinding = PrivateArrDraftBinding &
  Readonly<{ writeEpoch: string }>;
export type ProductionNativeCommandMaterial = ActiveArrWriteBinding &
  Readonly<{ activationId: string; operation: NativeCommandOperation }>;
export type CommandMigrationReview = Readonly<{
  state: "fresh" | "migration-review" | "migration-reviewed" | "restored";
  canConfirmEmptyMigration: boolean;
  reviewedAt: string | null;
}>;
export type TargetedSearchAccess = Readonly<{
  revision: string;
  writeEpoch: string | null;
  enabled: boolean;
}>;

export type CommandTarget =
  | { kind: "film"; movieId: number; tmdbId: number }
  | {
      kind: "episode";
      seriesId: number;
      episodeId: number;
      seasonNumber: number;
      episodeNumber: number;
    };
export type CommandState =
  | "reserved"
  | "dispatching"
  | "accepted"
  | "rejected"
  | "outcome-unknown"
  | "cancelled-before-dispatch";
export type CommandBatchLink = Readonly<{
  reference: string;
  position: number;
  size: number;
}>;
export type CommandReceipt = Readonly<{
  operationId: string;
  sourceId: string;
  sourceBinding?: "unknown" | "changed" | "current-activation";
  operation: "release-grab" | "targeted-search";
  channel: "web" | "mcp" | "scheduler";
  schedulerRunId?: string;
  target: CommandTarget;
  state: CommandState;
  reason: string;
  createdAt: string;
  updatedAt: string;
  dispatchAdmittedAt: string | null;
  nativeCommandId: number | null;
  batch?: CommandBatchLink;
  reconciliation?: Readonly<{
    status: "completed" | "failed" | "aborted" | "cancelled";
    queuedAt: string;
    observedAt: string;
    recordedAt: string;
    evidence: "current-activation-terminal-native-command";
  }>;
  transfer: "not-checked";
  file: "not-checked";
  events: readonly Readonly<{
    sequence: number;
    state: CommandState;
    reason: string;
    origin: "actor" | "scheduler" | "adapter" | "system";
    observedAt: string;
  }>[];
}>;
export type PersonalMediaPreference = Readonly<{
  priority: "low" | "normal" | "high";
  exclusion: "none" | "ignored" | "deferred";
  untilMs: number | null;
  reason: string | null;
  version: number;
  updatedAtMs: number | null;
  effectiveExclusion: "none" | "ignored" | "deferred";
  expired: boolean;
}>;
export type PersonalMediaPreferenceResult =
  | { state: "invalid" | "not-visible" | "unavailable" | "conflict" }
  | {
      state: "visible" | "saved";
      preference: PersonalMediaPreference;
      canEdit: boolean;
    }
  | {
      state: "page";
      entries: readonly {
        target: CommandTarget;
        priority: PersonalMediaPreference["priority"];
        exclusion: PersonalMediaPreference["exclusion"];
        effectiveExclusion: PersonalMediaPreference["effectiveExclusion"];
        expired: boolean;
      }[];
    };
export type CommandLedgerAction =
  | "reserve"
  | "read"
  | "read-release-evidence"
  | "list"
  | "preflight"
  | "claim"
  | "cancel"
  | "admit-dispatch"
  | "settle"
  | "reconcile-targeted";
export type CommandJournalCounts = {
  total: number;
  dispatchAdmitted: number;
  states: Record<
    | "reserved"
    | "dispatching"
    | "accepted"
    | "rejected"
    | "outcome-unknown"
    | "cancelled-before-dispatch",
    number
  >;
  sourceBindings: Record<"unknown" | "changed" | "current-activation", number>;
};
export type CommandJournalSummary = CommandJournalCounts & {
  scope: "owned-source-intents-created-in-window";
  operation: "all" | "release-grab" | "targeted-search";
  days: 7 | 30 | 90 | 365 | 730;
  from: string;
  through: string;
  grouping: "day" | "month";
  buckets: readonly (CommandJournalCounts & { period: string })[];
  transfer: "not-checked";
  file: "not-checked";
};
export type PersistedReleaseEvidenceFingerprint = Readonly<{
  version: 1;
  generation: string;
  scope: string;
  reference?: string;
  torrent?: string;
}>;
export type CommandLedgerResult =
  | {
      state:
        | "invalid"
        | "unavailable"
        | "not-visible"
        | "conflict"
        | "target-unresolved"
        | "invalid-target"
        | "not-claimable"
        | "invalid-result"
        | "evidence-unavailable"
        | "admitted";
    }
  | { state: "held"; reason: "migration-review" | "restored" }
  | {
      state: "release-evidence";
      activationId: string;
      fingerprint: PersistedReleaseEvidenceFingerprint;
    }
  | {
      state: "recorded" | "replayed" | "visible";
      receipt: CommandReceipt;
      releaseEvidenceRecorded?: true;
    }
  | { state: "claimed"; claimId: string; receipt: CommandReceipt }
  | {
      state: "preflight";
      entries: readonly {
        target: CommandTarget;
        conflict: "own-unresolved" | "own-recent" | "none-observed";
      }[];
    }
  | {
      state: "listed";
      next: { createdAtMs: number; operationId: string } | null;
      receipts: readonly CommandReceipt[];
      summary?: CommandJournalSummary;
    };

type VerifiedDatabase = {
  readonly status: "verified";
  readonly settings: InstallationSettings | null;
};

type BlockedDatabase = {
  readonly status: "blocked";
  readonly code:
    | "DATABASE_MAINTENANCE_LOCKED"
    | "DATABASE_SCHEMA_UNVERIFIED"
    | "DATABASE_SETTINGS_UNAVAILABLE"
    | "DATABASE_COMMAND_RECOVERY_UNAVAILABLE"
    | "DATABASE_LOCK_RELEASE_FAILED";
};

export type StartupDatabaseCheck = VerifiedDatabase | BlockedDatabase;

export function acquireStartupDatabase(
  databasePath: string,
  schedulerRealm?: "local" | "production",
  groupGoalSchedules?: boolean,
  namedGoalSchedules?: Readonly<{
    series: boolean;
    films: boolean;
    aggregates?: boolean;
  }>,
): Promise<
  | (VerifiedDatabase & {
      readonly release: () => Promise<void>;
      readonly validateLiveBackup: (
        options: Readonly<{
          archives: string;
          scratch: string;
          journal: string;
          timeZone: string;
          retention?: { daily: number; weekly: number; monthly: number };
        }>,
      ) => Promise<boolean>;
      readonly runLiveDailyBackup: (
        options: Readonly<{
          archives: string;
          scratch: string;
          journal: string;
          timeZone: string;
          retention?: { daily: number; weekly: number; monthly: number };
          now?: number;
          verifyExistingArchive?: boolean;
          loadArchiveKey: () =>
            | import("node:crypto").KeyObject
            | Promise<import("node:crypto").KeyObject>;
          loadVault: () =>
            | ReturnType<typeof createSecretEnvelope>
            | Promise<ReturnType<typeof createSecretEnvelope>>;
        }>,
      ) => Promise<import("./local-backup-status-types.js").LocalBackupStatus>;
      readonly readPendingBootstrapDeadline: () => Promise<number | null>;
      /** Internal write for an already authenticated web administrator. */
      readonly createArrDraft: (
        actorId: unknown,
        candidate: unknown,
        envelope: Pick<ReturnType<typeof createSecretEnvelope>, "seal">,
      ) => Promise<ArrDraft | null>;
      /** Production Web write: live administrator/MFA session verified inside the same transaction. */
      readonly createAuthenticatedArrDraft: (
        actorId: unknown,
        candidate: unknown,
        envelope: Pick<ReturnType<typeof createSecretEnvelope>, "seal">,
        digest: Uint8Array,
      ) => Promise<ArrDraft | null>;
      /** Bind a fresh encrypted key to an inactive draft's current address. */
      readonly addArrDraftKey: (
        actorId: unknown,
        candidate: unknown,
        envelope: Pick<ReturnType<typeof createSecretEnvelope>, "seal">,
      ) => Promise<"changed" | "stale" | "forbidden" | "invalid" | null>;
      /** Internal display-name change for a disabled local draft. */
      readonly renameArrDraft: (
        actorId: unknown,
        candidate: unknown,
      ) => Promise<"changed" | "stale" | "forbidden" | "invalid" | null>;
      /** Internal address change for a disabled local draft. */
      readonly changeArrDraftAddress: (
        actorId: unknown,
        candidate: unknown,
      ) => Promise<"changed" | "stale" | "forbidden" | "invalid" | null>;
      /** Internal startup admission: redacted aggregate flags, no account data. */
      readonly openProductionOAuthReadGrants: (
        options: ProductionOAuthReadGrantOptions,
      ) => Promise<
        Omit<
          ProductionOAuthReadGrantStore,
          | "nativeMonitoringAuthority"
          | "nativeEpisodeModeAuthority"
          | "nativePolicyAuthority"
          | "nativeAdditionAuthority"
          | "nativeCommandAuthority"
          | "nativeTargetedBatchAuthority"
          | "nativeReleaseGroupAuthority"
        > & {
          nativeMonitoringAuthority: (
            ...args: Parameters<
              ProductionOAuthReadGrantStore["nativeMonitoringAuthority"]
            >
          ) => Promise<ProductionNativeMonitoringAuthority | null>;
          nativeEpisodeModeAuthority: (
            ...args: Parameters<
              ProductionOAuthReadGrantStore["nativeEpisodeModeAuthority"]
            >
          ) => Promise<ProductionNativeEpisodeModeAuthority | null>;
          nativePolicyAuthority: (
            ...args: Parameters<
              ProductionOAuthReadGrantStore["nativePolicyAuthority"]
            >
          ) => Promise<ProductionNativePolicyAuthority | null>;
          nativeTargetedBatchAuthority: (
            ...args: Parameters<
              ProductionOAuthReadGrantStore["nativeTargetedBatchAuthority"]
            >
          ) => Promise<ProductionNativeTargetedBatchAuthority | null>;
          nativeReleaseGroupAuthority: (
            ...args: Parameters<
              ProductionOAuthReadGrantStore["nativeReleaseGroupAuthority"]
            >
          ) => Promise<ProductionNativeReleaseGroupAuthority | null>;
          nativeCommandAuthority: (
            ...args: Parameters<
              ProductionOAuthReadGrantStore["nativeCommandAuthority"]
            >
          ) => Promise<ProductionNativeCommandAuthority | null>;
          nativeAdditionAuthority: (
            ...args: Parameters<
              ProductionOAuthReadGrantStore["nativeAdditionAuthority"]
            >
          ) => Promise<ProductionNativeAdditionAuthority | null>;
        }
      >;
      readonly openDurableOAuthReadConsent: (
        options: DurableOAuthReadConsentOptions,
      ) => Promise<DurableOAuthReadConsent>;
      readonly openDurableOAuthProviderState: (
        options: DurableOAuthProviderOptions,
      ) => Promise<DurableOAuthProviderState>;
      readonly readInstallationAdmission: () => Promise<
        Readonly<{
          database: "verified" | "wal-required" | "unavailable";
          administrator:
            | "unchecked"
            | "missing"
            | "inactive"
            | "password-required"
            | "configured";
          secondFactor: "unchecked" | "missing" | "pending" | "confirmed";
        }>
      >;
      /** Redacted diagnostic and current role check under the same lease. */
      readonly readAdministratorInstallation: (actorId: unknown) => Promise<
        | Readonly<{ state: "forbidden" | "unavailable" }>
        | Readonly<{
            state: "available";
            report: Readonly<{
              database: "verified" | "wal-required";
              administrator:
                | "unchecked"
                | "missing"
                | "inactive"
                | "password-required"
                | "configured";
              secondFactor: "unchecked" | "missing" | "pending" | "confirmed";
            }>;
          }>
      >;
      /** Redacted local draft list for an already authenticated administrator. */
      readonly listArrDrafts: (
        actorId: unknown,
      ) => Promise<ArrDraftList | null>;
      /** Test-only settings, never consumed by Arr activation. */
      readonly saveArrDemoDefaults: (
        actorId: unknown,
        candidate: unknown,
      ) => Promise<ArrDemoDefaults | null>;
      readonly runDashboardLayout: (
        actor: unknown,
        action: import("./dashboard-layout-types.js").DashboardLayoutAction,
        input: unknown,
        sessionDigest: Uint8Array,
      ) => Promise<import("./dashboard-layout-types.js").DashboardLayoutResult>;
      /** Internal goal persistence. Definition includes binding revisions; never expose it directly. */
      readonly setLibraryQualityGoalNoticePreference: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalNoticeResult
      >;
      readonly readLibraryQualityGoalNoticePreference: (
        actor: unknown,
        id: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalReadAuthorization,
        sources: unknown,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalNoticeResult
      >;
      readonly readNotificationOverview: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalReadAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").NotificationOverviewReadResult
      >;
      readonly listLibraryQualityGoalNotices: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalReadAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalNoticeResult
      >;
      readonly markLibraryQualityGoalNotice: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalNoticeResult
      >;
      readonly configureLibraryQualityGoalSchedule: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalScheduleResult
      >;
      readonly readLibraryQualityGoalSchedule: (
        actor: unknown,
        id: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalReadAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalScheduleResult
      >;
      readonly claimLibraryQualityGoalSchedule: () => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalScheduleCycleResult
      >;
      readonly preflightLibraryQualityGoalSchedule: (
        claim: unknown,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalScheduleCycleResult
      >;
      readonly finishLibraryQualityGoalSchedule: (
        claim: unknown,
        result: unknown,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalScheduleCycleResult
      >;
      readonly suspendLibraryQualityGoalSchedule: (
        claim: unknown,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalScheduleCycleResult
      >;
      readonly readLibraryQualityGoalScheduleKey: (
        claim: unknown,
        source: unknown,
        url: unknown,
        address: unknown,
        digest: unknown,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<Buffer | null>;
      readonly listOwnedLibraryQualityGoalHeaders: (
        actor: unknown,
        input: unknown,
        authorization: { sessionDigest: Uint8Array },
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalHeadersResult
      >;
      readonly listLibraryQualityGoals: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalReadAuthorization,
        singleFilmOnly?: boolean,
        maxExplicitFilmTargets?: number,
        includeNamedSeries?: boolean,
        includeNamedFilms?: boolean,
        includeNamedSeriesAggregates?: boolean,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalListedResult
      >;
      readonly manageLibraryQualityGoal: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalMutationAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalManagedResult
      >;
      readonly createLibraryQualityGoal: (
        actor: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalMutationAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalCreatedResult
      >;
      readonly loadLibraryQualityGoal: (
        actor: unknown,
        id: unknown,
        authorization:
          | import("./library-quality-goals-types.js").LibraryQualityGoalReadAuthorization
          | import("./library-quality-goals-types.js").ProductionGoalWriteAuth,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalLoadedResult
      >;
      readonly recordLibraryQualityGoalProgress: (
        actor: unknown,
        id: unknown,
        input: unknown,
        authorization: import("./library-quality-goals-types.js").LibraryQualityGoalMutationAuthorization,
      ) => Promise<
        import("./library-quality-goals-types.js").LibraryQualityGoalRecordedResult
      >;
      readonly runLibraryWatchStatus: (
        actor: unknown,
        action: import("./library-watch-status-types.js").LibraryWatchAction,
        input: unknown,
        sessionDigest?: Uint8Array,
        authorizeOAuthWrite?: (
          actor: string,
          source: string,
          revision: string,
        ) => Uint8Array | null,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<
        import("./library-watch-status-types.js").LibraryWatchResult
      >;
      readonly runLibraryPersonalList: (
        actor: unknown,
        action: import("./library-personal-list-types.js").LibraryListAction,
        input: unknown,
        sessionDigest?: Uint8Array,
        authorizeOAuthWrite?: (
          actor: string,
          source: string,
          revision: string,
        ) => Uint8Array | null,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<
        import("./library-personal-list-types.js").LibraryListResult
      >;
      readonly runLibraryTastePreference: (
        actor: unknown,
        action: "read" | "save",
        input: unknown,
        sessionDigest?: Uint8Array,
        authorizeOAuthWrite?: (
          actor: string,
          source: string,
          revision: string,
        ) => Uint8Array | null,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<import("./library-taste-types.js").LibraryTasteResult>;
      readonly runCalendarSubscription: (
        actor: unknown,
        action: "create" | "list" | "rotate" | "revoke" | "resolve",
        input: unknown,
        authorization?: import("./arr-calendar-subscriptions-types.js").CalendarSubscriptionAuthorization,
      ) => Promise<
        import("./arr-calendar-subscriptions-types.js").CalendarSubscriptionResult
      >;
      readonly runPersonalMediaPreference: (
        actor: unknown,
        action: "read" | "save" | "page",
        input: unknown,
        sessionDigest?: Uint8Array,
        authorizeOAuthWrite?: (
          actor: string,
          source: string,
          revision: string,
        ) => Uint8Array | null,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
        productionWrite?: import("./production-oauth-read-grant.mjs").ProductionPreferenceWriteAuthority,
      ) => Promise<PersonalMediaPreferenceResult>;
      readonly activateArrConnection: (
        actor: string,
        input: unknown,
        sessionDigest: Uint8Array,
      ) => Promise<boolean>;
      readonly disableArrConnection: (
        actor: string,
        id: string,
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly listActiveArrSources: (
        actor: string,
      ) => Promise<readonly ActiveArrSource[] | null>;
      readonly readActiveArrBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        digest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<PrivateArrDraftBinding | null>;
      readonly readActiveArrKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        digest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<Buffer | null>;
      /** Internal write-specific active permit. Never substitute a read binding.
       * The application must additionally verify confirmation and write authorization. */
      readonly readActiveArrWriteBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        digest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        custom?: import("./custom-native-authority.mjs").CustomCommandWebProof,
      ) => Promise<ActiveArrWriteBinding | null>;
      readonly readActiveArrWriteKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        digest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        writeEpoch: unknown,
        custom?: import("./custom-native-authority.mjs").CustomCommandWebProof,
      ) => Promise<Buffer | null>;

      readonly readActiveMovieAdditionBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<ActiveMovieAdditionBinding | null>;
      readonly readActiveMovieAdditionKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<Buffer | null>;
      readonly readActiveSeriesAdditionBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<ActiveSeriesAdditionBinding | null>;
      readonly readActiveSeriesAdditionKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<Buffer | null>;
      readonly readProductionEpisodeMonitoringBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeMonitoringAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ActiveEpisodeMonitoringBinding | null>;
      readonly readProductionEpisodeMonitoringKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeMonitoringAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionEpisodeModeBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeEpisodeModeAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ActiveEpisodeMonitoringBinding | null>;
      readonly readProductionEpisodeModeKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeEpisodeModeAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionMovieMonitoringBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeMonitoringAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ActiveMovieMonitoringBinding | null>;
      readonly readProductionMovieMonitoringKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeMonitoringAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionSeasonMonitoringPolicyBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativePolicyAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ActiveSeasonMonitoringPolicyBinding | null>;
      readonly readProductionSeasonMonitoringPolicyKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativePolicyAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionSeriesMonitoringPolicyBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativePolicyAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ActiveSeriesMonitoringPolicyBinding | null>;
      readonly readProductionSeriesMonitoringPolicyKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativePolicyAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionNativeCommandBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeCommandAuthority,
        operation: NativeCommandOperation,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ProductionNativeCommandMaterial | null>;
      readonly readProductionNativeCommandKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeCommandAuthority,
        operation: NativeCommandOperation,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionNativeTargetedBatchBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeTargetedBatchAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ProductionNativeCommandMaterial | null>;
      readonly readProductionNativeTargetedBatchKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeTargetedBatchAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionNativeReleaseGroupBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeReleaseGroupAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ProductionNativeCommandMaterial | null>;
      readonly readProductionNativeReleaseGroupKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeReleaseGroupAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionSeriesAdditionBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeAdditionAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ActiveSeriesAdditionBinding | null>;
      readonly readProductionSeriesAdditionKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeAdditionAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readProductionMovieAdditionBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeAdditionAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<ActiveMovieAdditionBinding | null>;
      readonly readProductionMovieAdditionKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        credential: ProductionNativeAdditionAuthority,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
      ) => Promise<Buffer | null>;
      readonly readActiveEpisodeMonitoringBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<ActiveEpisodeMonitoringBinding | null>;
      readonly readActiveEpisodeMonitoringKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<Buffer | null>;
      readonly readActiveMovieMonitoringBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<ActiveMovieMonitoringBinding | null>;
      readonly readActiveMovieMonitoringKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<Buffer | null>;
      readonly readActiveSeriesMonitoringPolicyBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<ActiveSeriesMonitoringPolicyBinding | null>;
      readonly readActiveSeriesMonitoringPolicyKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<Buffer | null>;
      readonly readActiveSeasonMonitoringPolicyBinding: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<ActiveSeasonMonitoringPolicyBinding | null>;
      readonly readActiveSeasonMonitoringPolicyKey: (
        actor: unknown,
        id: unknown,
        url: unknown,
        address: string,
        keyDigest: Uint8Array,
        sessionDigest: Uint8Array,
        open: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        activationId: unknown,
        writeEpoch: unknown,
        customWrite?: import("./custom-native-authority.mjs").CustomNativeWebProof,
      ) => Promise<Buffer | null>;
      readonly readSchedulerReceipt: (
        operationId: string,
      ) => Promise<
        | import("./scheduled-search-runtime-types.js").SchedulerReceiptBinding
        | null
      >;
      readonly listSchedulerReceipts: (
        after: string | null,
      ) => Promise<readonly string[]>;
      readonly reconcileSchedulerReceipt: (
        evidence: import("./scheduled-search-runtime-types.js").SchedulerTerminalEvidence,
      ) => Promise<CommandLedgerResult>;
      readonly readSchedulerHealthBinding: (
        ruleId: string,
      ) => Promise<
        | import("./scheduled-search-runtime-types.js").SchedulerHealthBinding
        | null
      >;
      readonly createSchedulerMaintenance: (
        actor: string,
        input: import("./scheduled-search-runtime-types.js").SchedulerMaintenanceInput,
        digest: Uint8Array,
      ) => Promise<string | null>;
      readonly listHealthCollectorSources: () => Promise<readonly string[]>;
      readonly readHealthCollectorBinding: (
        source: string,
      ) => Promise<
        import("./arr-health-types.js").HealthCollectorBinding | null
      >;
      readonly claimCalendarObservationWindow: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
        window: import("./local-calendar-notification-types.js").CalendarObservationWindow,
      ) => Promise<boolean>;
      readonly recordCalendarObservation: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
        window: import("./local-calendar-notification-types.js").CalendarObservationWindow,
        observedAtMs: number,
        rows:
          | readonly import("./local-calendar-notification-types.js").CalendarNativeObservation[]
          | null,
      ) => Promise<
        | import("./local-calendar-notification-types.js").CalendarObservationStatus
        | "denied"
      >;
      readonly readServiceUpdateDue: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
      ) => Promise<boolean>;
      readonly recordHealthObservation: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
        sample: import("./arr-health-types.js").HealthObservationInput,
      ) => Promise<import("./arr-health-types.js").HealthRecordResult>;
      readonly recordMcpToolObservation: (
        input: import("./local-mcp-statistics-types.js").McpToolObservation,
      ) => Promise<boolean>;
      readonly recordProductionMcpToolObservation: (
        input: import("./local-mcp-statistics-types.js").McpToolObservation,
      ) => Promise<boolean>;
      readonly readLocalMcpStatistics: (
        actor: string,
        digest: Uint8Array,
        days: import("./local-mcp-statistics-types.js").McpStatisticsDays,
        mode?: "production",
      ) => Promise<
        import("./local-mcp-statistics-types.js").LocalMcpStatistics | null
      >;
      readonly readLocalReadiness: () => Promise<boolean>;
      readonly readLocalMetricsAggregate: (
        mode?: "production",
      ) => Promise<
        import("./local-system-health-types.js").LocalMetricsAggregate | null
      >;
      readonly reviewNotificationRoutes: (
        actor: string,
        digest: Uint8Array,
        routes: readonly import("./local-notification-delivery-types.js").DeliveryRouteBinding[],
      ) => Promise<
        | readonly import("./local-notification-delivery-types.js").DeliveryRouteReview[]
        | null
      >;
      readonly approveNotificationRoute: (
        actor: string,
        digest: Uint8Array,
        route: import("./local-notification-delivery-types.js").DeliveryRouteBinding,
      ) => Promise<boolean>;
      readonly requestNotificationRouteTest: (
        actor: string,
        digest: Uint8Array,
        route: import("./local-notification-delivery-types.js").DeliveryRouteBinding,
      ) => Promise<
        | import("./local-notification-delivery-types.js").DeliveryTestReceipt
        | null
      >;
      readonly disableNotificationRoute: (
        actor: string,
        digest: Uint8Array,
        id: string,
      ) => Promise<boolean>;
      readonly enqueueNotificationDeliveries: (
        routes: readonly import("./local-notification-delivery-types.js").DeliveryRouteBinding[],
      ) => Promise<number>;
      readonly claimNotificationDelivery: (
        routes: readonly import("./local-notification-delivery-types.js").DeliveryRouteBinding[],
        digest: Uint8Array,
      ) => Promise<
        import("./local-notification-delivery-types.js").DeliveryClaim | null
      >;
      readonly admitNotificationDelivery: (
        route: import("./local-notification-delivery-types.js").DeliveryRouteBinding,
        id: string,
        digest: Uint8Array,
      ) => Promise<
        import("./local-notification-delivery-types.js").DeliveryPayload | null
      >;
      readonly checkNotificationDispatch: (
        route: import("./local-notification-delivery-types.js").DeliveryRouteBinding,
        id: string,
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly finishNotificationDelivery: (
        id: string,
        digest: Uint8Array,
        result: import("./local-notification-delivery-types.js").DeliveryResult,
      ) => Promise<boolean>;
      readonly readAccountSecurityNotifications: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<
        | import("./local-account-security-events.js").AccountSecurityHistory
        | null
      >;
      readonly redeemWebPasswordReset: (
        token: unknown,
        password: unknown,
        code: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<boolean>;
      readonly createWebInvitationRedemption: (
        signal: AbortSignal,
      ) => Promise<
        | import("./offline-invitation-redemption-contract.mjs").OfflineInvitationRedemption
        | null
      >;
      readonly readWebRoleAdministrationSnapshot: (
        actor: string,
        digest: Uint8Array,
        page: number,
      ) => Promise<
        | import("./web-custom-role-admin-contract.mjs").CustomRoleAdminSnapshot
        | null
      >;
      readonly administerWebCustomRole: (
        actor: string,
        digest: Uint8Array,
        command: unknown,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<
        | import("./web-custom-role-admin-contract.mjs").CustomRoleAdminResult
        | null
      >;
      readonly readWebAdminInvitations: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<
        | import("./web-account-administration-contract.mjs").PendingAccountInvitation[]
        | null
      >;
      readonly administerWebAccount: (
        actor: string,
        digest: Uint8Array,
        command: unknown,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<
        | import("./web-account-administration-contract.mjs").AdminAccountResult
        | null
      >;
      readonly readOwnAdminMfaPolicy: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<import("./mfa-policy-contract.mjs").MfaPolicyView | null>;
      readonly changeAdminMfaPolicy: (
        actor: string,
        digest: Uint8Array,
        next: unknown,
        revision: unknown,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<import("./mfa-policy-contract.mjs").MfaPolicyChange | null>;
      readonly readWebBusinessRoleProof: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<
        import("./web-business-role-contract.mjs").WebBusinessRoleProof | null
      >;
      readonly readOwnMfaView: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<import("./own-mfa-contract.mjs").OwnMfaView | null>;
      readonly beginOwnFirstFactorEnrollment: (
        actor: string,
        digest: Uint8Array,
        password: unknown,
        signal: AbortSignal,
      ) => Promise<
        import("./own-mfa-contract.mjs").FirstFactorEnrollment | null
      >;
      readonly removeOwnMfa: (
        actor: string,
        digest: Uint8Array,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<boolean>;
      readonly changeOwnPasswordOnly: (
        actor: string,
        digest: Uint8Array,
        current: unknown,
        next: unknown,
        repeat: unknown,
        signal: AbortSignal,
      ) => Promise<boolean>;
      readonly countOwnWebRecoveryCodes: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<
        import("./web-recovery-code-contract.mjs").OwnRecoveryCodeCount | null
      >;
      readonly generateOwnWebRecoveryCodes: (
        actor: string,
        digest: Uint8Array,
        password: unknown,
        code: unknown,
        confirmed: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<readonly string[] | null>;
      readonly prepareOwnWebPasskeyEnrollment: (
        actor: string,
        digest: Uint8Array,
        password: unknown,
        code: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        rp: import("./web-passkey-contract.mjs").PasskeyRelyingParty,
        signal: AbortSignal,
      ) => Promise<
        import("./web-passkey-contract.mjs").WebPasskeyEnrollment | null
      >;
      readonly revokeOwnWebPasskey: (
        actor: string,
        digest: Uint8Array,
        recordId: string,
        password: unknown,
        code: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<boolean>;
      readonly listOwnWebPasskeys: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<import("./web-passkey-contract.mjs").WebPasskeyList | null>;
      readonly changeOwnWebPassword: (
        actor: string,
        digest: Uint8Array,
        current: unknown,
        next: unknown,
        code: unknown,
        open: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        signal: AbortSignal,
      ) => Promise<boolean>;
      readonly touchLocalWebSession: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly readLocalWebSessions: (
        actor: string,
        digest: Uint8Array,
        page: number,
      ) => Promise<
        | import("./local-web-session-management-contract.mjs").LocalWebSessionList
        | null
      >;
      readonly revokeLocalWebSessions: (
        actor: string,
        digest: Uint8Array,
        target: import("./local-web-session-management-contract.mjs").LocalWebSessionTarget,
      ) => Promise<
        | import("./local-web-session-management-contract.mjs").LocalWebSessionRevocation
        | null
      >;
      readonly readLocalAccountDirectory: (
        actor: string,
        digest: Uint8Array,
        page: number,
      ) => Promise<
        | import("./local-account-directory-contract.mjs").LocalAccountDirectory
        | null
      >;
      readonly maintainNotificationRetention: () => Promise<number | null>;
      readonly recordSecurityNotification: (
        code: import("./local-notification-types.js").SecurityNotificationCode,
      ) => Promise<boolean>;
      readonly recordBackupNotifications: (
        status: import("./local-backup-status-types.js").LocalBackupStatus,
      ) => Promise<boolean>;
      readonly markSourceNotification: (
        actor: string,
        source: string,
        id: string,
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly setSourceNotificationPreference: (
        actor: string,
        source: string,
        category: "health" | "version" | "calendar",
        mode: import("./local-notification-types.js").NotificationMode,
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly setDownloadNotificationPreference: (
        actor: string,
        source: string,
        channel: import("./local-calendar-notification-types.js").CalendarNotificationChannel,
        mode: import("./local-notification-types.js").NotificationMode,
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly setCalendarNotificationPreference: (
        actor: string,
        source: string,
        code: import("./local-calendar-notification-types.js").CalendarNotificationCode,
        channel: import("./local-calendar-notification-types.js").CalendarNotificationChannel,
        mode:
          import("./local-notification-types.js").NotificationMode | "inherit",
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly readLocalSystemHealth: (
        actor: string,
        digest: Uint8Array,
      ) => Promise<
        import("./local-system-health-types.js").LocalDatabaseHealth | null
      >;
      readonly recordScheduledDiagnostic: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
        cycleStartedAt: number,
      ) => Promise<number | null>;
      readonly maintainHealthRollups: () => Promise<{
        hoursFinalized: number;
        rawDeleted: number | bigint;
        hoursDeleted: number | bigint;
        daysDeleted: number | bigint;
      } | null>;
      readonly readHealthHistory: (
        actor: string,
        source: string,
        days: import("./arr-health-types.js").HealthHistoryDays,
        trendPage?: number,
      ) => Promise<import("./arr-health-types.js").HealthHistory | null>;
      readonly libraryDailyObservationDue: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
      ) => Promise<boolean>;
      readonly recordLibraryDailyObservation: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
        sample: import("./arr-library-daily-types.js").LibraryDailySample,
      ) => Promise<import("./arr-health-types.js").HealthRecordResult>;
      readonly readLibraryDailyGrowth: (
        actor: string,
        source: string,
        months: import("./arr-library-daily-types.js").LibraryGrowthMonths,
        page: number,
      ) => Promise<
        import("./arr-library-daily-types.js").LibraryDailyGrowth | null
      >;
      readonly recordDownloadObservation: (
        binding: import("./arr-health-types.js").HealthCollectorBinding,
        sample: import("./arr-download-types.js").DownloadObservationSample,
        tracking?: import("./arr-download-types.js").DownloadStagnationInput,
        transferTracking?: import("./arr-download-types.js").DownloadTransferTracking,
      ) => Promise<import("./arr-health-types.js").HealthRecordResult>;
      readonly readDownloadObservations: (
        actor: string,
        source: string,
        days: 1 | 7,
      ) => Promise<
        import("./arr-download-types.js").DownloadObservationReport | null
      >;
      readonly readScopedSourceNotifications: (
        actor: string,
        source: string,
        category: "health" | "download" | "calendar",
        days: 1 | 7 | 30 | 365,
        page: number,
        digest: Uint8Array,
        custom?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<
        | import("./local-notification-types.js").ScopedSourceNotificationInbox
        | null
      >;
      readonly readSourceIncidents: (
        actor: string,
        source: string,
        days: 1 | 7 | 30 | 365,
        filter?: import("./arr-incident-centre-types.js").SourceIncidentFilter,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<
        import("./arr-incident-centre-types.js").SourceIncidentReport | null
      >;
      readonly acknowledgeSourceIncident: (
        actor: string,
        source: string,
        id: string,
        digest: Uint8Array,
      ) => Promise<boolean>;
      readonly readSourceDiagnosticReport: (
        actor: string,
        source: string,
        days: 1 | 7,
      ) => Promise<{
        current: {
          health: import("./arr-health-types.js").HealthHistory;
          downloads: import("./arr-download-types.js").DownloadObservationReport;
        };
        period: {
          health: import("./arr-health-types.js").HealthHistory;
          downloads: import("./arr-download-types.js").DownloadObservationReport;
        };
        incidents: import("./arr-incident-centre-types.js").SourceIncidentReport;
        scheduled: import("./arr-scheduled-diagnostics-types.js").ScheduledDiagnostics;
      } | null>;
      readonly readSourceDiagnosticEvidenceGroup: (
        actor: string,
        sources: readonly string[],
      ) => Promise<{
        observedAtMs: number;
        items: Array<{
          source: string;
          evidence: {
            health: import("./arr-health-types.js").HealthHistory;
            downloads: import("./arr-download-types.js").DownloadObservationReport;
          };
        }>;
      } | null>;
      readonly readSourceDiagnosticEvidence: (
        actor: string,
        source: string,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<{
        health: import("./arr-health-types.js").HealthHistory;
        downloads: import("./arr-download-types.js").DownloadObservationReport;
      } | null>;
      readonly readSchedulerInventory: (
        actor: string,
        source: string,
      ) => Promise<
        import("./scheduled-search-runtime-types.js").SchedulerInventory | null
      >;
      readonly listSchedulerMaintenance: (
        actor: string,
        source: string,
        digest: Uint8Array,
      ) => Promise<
        | readonly import("./scheduled-search-runtime-types.js").SchedulerMaintenanceSummary[]
        | null
      >;
      readonly cancelSchedulerMaintenance: (
        actor: string,
        id: string,
        digest: Uint8Array,
        source?: string,
      ) => Promise<boolean>;
      readonly readSchedulerApproval: (
        actor: string,
        draftId: string,
        sessionDigest: Uint8Array,
      ) => Promise<
        | import("./scheduled-search-runtime-types.js").ScheduledRuleApprovalPreview
        | null
      >;
      readonly approveSchedulerRule: (
        actor: string,
        draftId: string,
        configurationDigest: string,
        sessionDigest: Uint8Array,
      ) => Promise<
        | import("./scheduled-search-runtime-types.js").ScheduledRuleSummary
        | null
      >;
      readonly cancelSchedulerRule: (
        actor: string,
        ruleId: string,
        sessionDigest: Uint8Array,
      ) => Promise<boolean>;
      readonly listSchedulerRules: (
        actor: string,
        sourceId: string,
        digest: Uint8Array,
      ) => Promise<
        | readonly import("./scheduled-search-runtime-types.js").ScheduledRuleSummary[]
        | null
      >;
      readonly listDueSchedulerRules: () => Promise<
        readonly import("./scheduled-search-runtime-types.js").ScheduledDueRule[]
      >;
      readonly claimSchedulerRun: (
        ruleId: string,
        observation: import("./scheduled-search-runtime-types.js").SchedulerObservation,
      ) => Promise<
        import("./scheduled-search-runtime-types.js").ScheduledClaimResult
      >;
      readonly readSchedulerRun: (
        runId: string,
        claimId: string,
      ) => Promise<
        import("./scheduled-search-runtime-types.js").SchedulerRunBinding | null
      >;
      readonly finishSchedulerRun: (
        runId: string,
        claimId: string,
        outcome: import("./scheduled-search-runtime-types.js").RunOutcome,
      ) => Promise<boolean>;
      readonly runSchedulerCommand: (
        runId: string,
        claimId: string,
        action: import("./scheduled-search-runtime-types.js").WorkerAction,
        request: import("./scheduled-search-runtime-types.js").WorkerRequest,
        observation?: import("./scheduled-search-runtime-types.js").SchedulerObservation,
      ) => Promise<CommandLedgerResult>;
      readonly readProductionQualityUpgradeDraftBinding: (
        actor: string,
        source: string,
        authority: import("./production-oauth-read-grant.mjs").ProductionUpgradeDraftAuthority,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraftBinding | null
      >;
      readonly createProductionQualityUpgradeDraft: (
        actor: string,
        input: unknown,
        authority: import("./production-oauth-read-grant.mjs").ProductionUpgradeDraftAuthority,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraft | null
      >;
      readonly readProductionQualityUpgradeDraft: (
        actor: string,
        source: string,
        id: string,
        authority: import("./production-oauth-read-grant.mjs").ProductionUpgradeDraftAuthority,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraft | null
      >;
      readonly listProductionQualityUpgradeDrafts: (
        actor: string,
        source: string,
        authority: import("./production-oauth-read-grant.mjs").ProductionUpgradeDraftAuthority,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraftList | null
      >;
      readonly readScheduledSearchDraftBinding: (
        actor: string,
        id: string,
        sessionDigest: Uint8Array,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraftBinding | null
      >;
      readonly createScheduledSearchDraft: (
        actor: string,
        input: unknown,
        sessionDigest: Uint8Array,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraft | null
      >;
      readonly readScheduledSearchDraft: (
        actor: string,
        id: string,
        sessionDigest: Uint8Array,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraft | null
      >;
      readonly listScheduledSearchDrafts: (
        actor: string,
        sourceId: string,
        sessionDigest: Uint8Array,
      ) => Promise<
        import("./scheduled-search-draft.js").ScheduledSearchDraftList | null
      >;
      readonly cancelScheduledSearchDraft: (
        actor: string,
        id: string,
        sessionDigest: Uint8Array,
      ) => Promise<boolean>;
      readonly readCommandMigrationReview: (
        actor: string,
        sessionDigest: Uint8Array,
      ) => Promise<CommandMigrationReview | null>;
      readonly confirmEmptyCommandMigrationReview: (
        actor: string,
        sessionDigest: Uint8Array,
      ) => Promise<boolean>;
      readonly readReleaseGrabAccess: (
        actor: string,
        id: string,
        sessionDigest: Uint8Array,
        custom?: import("./custom-native-authority.mjs").CustomCommandWebProof,
      ) => Promise<{
        id: string;
        revision: string;
        activationId: string;
        writeEpoch: string | null;
        enabled: boolean;
        writeHeld: boolean;
      } | null>;
      readonly changeReleaseGrabAccess: (
        actor: string,
        input: unknown,
        sessionDigest: Uint8Array,
      ) => Promise<boolean>;
      readonly readActiveReleaseGrabKey: (
        actor: string,
        id: string,
        url: string,
        address: string,
        keyDigest: Uint8Array,
        open: (
          encoded: string,
          context: import("@arrpilot/security").SecretEnvelopeContext,
        ) => Buffer | null,
        revision: string,
        activationId: string,
        writeEpoch: string,
        sessionDigest: Uint8Array,
        custom?: import("./custom-native-authority.mjs").CustomCommandWebProof,
      ) => Promise<Buffer | null>;
      readonly readTargetedSearchAccess: (
        actor: string,
        id: string,
      ) => Promise<TargetedSearchAccess | null>;
      readonly changeTargetedSearchAccess: (
        actor: string,
        input: unknown,
        sessionDigest: Uint8Array,
      ) => Promise<boolean>;
      /** Private stamp only. The caller must supply its server-approved address. */
      readonly readPrivateArrDraftBinding: (
        actorId: unknown,
        draftId: unknown,
        approvedBaseUrl: unknown,
        approvedKeyDigest: Uint8Array,
        openEnvelope: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<PrivateArrDraftBinding | null>;
      /** Transport-only key material for the exact private approval and current revision. */
      readonly readApprovedArrDraftKey: (
        actorId: unknown,
        draftId: unknown,
        approvedBaseUrl: unknown,
        approvedKeyDigest: Uint8Array,
        openEnvelope: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
        customRead?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<Buffer | null>;
      /** Isolated recipe only: exact disabled draft and explicit read grant. */
      readonly readFixtureGrantedDraftBinding: (
        actorId: unknown,
        draftId: unknown,
        approvedBaseUrl: unknown,
        approvedKeyDigest: Uint8Array,
        openEnvelope: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<PrivateArrDraftBinding | null>;
      /** Isolated recipe transport: exact revision and current explicit read grant. */
      readonly readFixtureGrantedDraftKey: (
        actorId: unknown,
        draftId: unknown,
        approvedBaseUrl: unknown,
        approvedKeyDigest: Uint8Array,
        openEnvelope: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        revision: unknown,
      ) => Promise<Buffer | null>;
      /** Redacted local evidence, never authority to resume a rule. */
      readonly readPrivateMonitoringRule: (
        subjectId: unknown,
        ruleId: unknown,
        sourceId?: unknown,
      ) => Promise<
        | { state: "not-visible" }
        | { state: "unavailable" }
        | (PrivateMonitoringSuspension & {
            condition?: PrivateMonitoringCondition;
          })
      >;
      /** Bounded source-specific inventory using the same redacted snapshot. */
      readonly listPrivateMonitoringRules: (
        subjectId: unknown,
        sourceId: unknown,
        after?: { dueMs: number; ruleId: string },
      ) => Promise<
        | { state: "not-visible" }
        | { state: "unavailable" }
        | {
            state: "listed";
            next: { dueMs: number; ruleId: string } | null;
            rules: (PrivateMonitoringSuspension & { ruleId: string })[];
          }
      >;
      /** Internal command journal only; caller authenticates scope and confirmation.
       * No adapter, network action, or URL can be supplied. Claim ID stays internal. */
      readonly readOwnedCommandJournal: (
        actor: string,
        candidate: unknown,
        digest: Uint8Array,
        custom?: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization,
      ) => Promise<CommandLedgerResult>;
      readonly runArrCommandLedger: (
        actorId: unknown,
        action: CommandLedgerAction,
        candidate: unknown,
        custom?: import("./custom-native-authority.mjs").CustomCommandWebProof,
      ) => Promise<CommandLedgerResult>;
      readonly runProductionNativeCommandLedger: (
        actor: unknown,
        action: CommandLedgerAction,
        candidate: unknown,
        credential: ProductionNativeCommandAuthority,
      ) => Promise<CommandLedgerResult>;
      readonly runProductionNativeTargetedBatchLedger: (
        actor: unknown,
        action: CommandLedgerAction,
        candidate: unknown,
        credential: ProductionNativeTargetedBatchAuthority,
      ) => Promise<CommandLedgerResult>;
      readonly runProductionNativeReleaseGroupLedger: (
        actor: unknown,
        action: CommandLedgerAction,
        candidate: unknown,
        credential: ProductionNativeReleaseGroupAuthority,
      ) => Promise<CommandLedgerResult>;
      /** Internal TMDB addition journal. Separate source grant and exact confirmed review required upstream; no transport is accepted. */
      readonly runArrMovieAdditionLedger: (
        actor: unknown,
        action:
          | "access"
          | "grant"
          | "revoke"
          | "reserve"
          | "claim"
          | "admit"
          | "settle"
          | "read"
          | "reconcile"
          | "reconcile-check",
        value: unknown,
        token: unknown,
      ) => Promise<
        | {
            state: "reconcile-ready";
            tmdbId: number;
            activationId: string;
            revision: string;
          }
        | {
            state: "access";
            enabled: boolean;
            activationId: string;
            revision: string;
            writeEpoch: string | null;
            writeHeld: boolean;
          }
        | {
            state:
              | "invalid"
              | "unavailable"
              | "denied"
              | "conflict"
              | "revoked"
              | "admitted";
          }
        | {
            state: "granted" | "replayed";
            activationId: string;
            writeEpoch: string;
          }
        | {
            state: "reserved" | "replayed" | "recorded" | "observed";
            receipt: MovieAdditionReceipt;
          }
        | { state: "claimed"; claimId: string; receipt: MovieAdditionReceipt }
      >;
      readonly runArrSeriesAdditionLedger: (
        actor: unknown,
        action:
          | "access"
          | "grant"
          | "revoke"
          | "reserve"
          | "claim"
          | "admit"
          | "settle"
          | "read"
          | "reconcile"
          | "reconcile-check",
        value: unknown,
        token: unknown,
      ) => Promise<
        | {
            state: "reconcile-ready";
            tvdbId: number;
            activationId: string;
            revision: string;
          }
        | {
            state: "access";
            enabled: boolean;
            activationId: string;
            revision: string;
            writeEpoch: string | null;
            writeHeld: boolean;
          }
        | {
            state:
              | "invalid"
              | "unavailable"
              | "denied"
              | "conflict"
              | "revoked"
              | "admitted";
          }
        | {
            state: "granted" | "replayed";
            activationId: string;
            writeEpoch: string;
          }
        | {
            state: "reserved" | "replayed" | "recorded" | "observed";
            receipt: SeriesAdditionReceipt;
          }
        | { state: "claimed"; claimId: string; receipt: SeriesAdditionReceipt }
      >;
      readonly runMonitoringAutomationWorker: (
        action:
          | "claim-due"
          | "preflight"
          | "reserve"
          | "admit"
          | "settle"
          | "observe"
          | "defer"
          | "suspend",
        value: unknown,
      ) => Promise<
        | {
            state:
              | "invalid"
              | "unavailable"
              | "not-authorized"
              | "idle"
              | "authorized"
              | "maintenance"
              | "revoked"
              | "conflict"
              | "admitted"
              | "reported";
          }
        | {
            state: "claimed";
            runId: string;
            claimId: string;
            rule: unknown;
            phase: unknown;
          }
        | { state: "reserved"; operationId: string }
        | {
            state:
              "observed" | "unknown" | "refused" | "deferred" | "suspended";
            reason: string;
          }
      >;
      readonly readMonitoringAutomationWorkerKey: (
        raw: unknown,
        baseUrl: string,
        address: string,
        keyDigest: Uint8Array,
        openEnvelope: (
          encoded: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<Buffer | null>;
      readonly runMonitoringAutomation: (
        actor: unknown,
        action:
          | "review-authority"
          | "register"
          | "replace"
          | "read"
          | "cancel"
          | "list"
          | "pause",
        value: unknown,
        token: unknown,
      ) => Promise<
        | { state: "invalid" | "unavailable" | "not-authorized" | "conflict" }
        | { state: "review-authorized"; decisionFence: string }
        | MonitoringAutomationRuleSummary
        | {
            state: "rule-list";
            counts?: {
              scheduled: number;
              suspended: number;
              completed: number;
              cancelled: number;
            };
            source: string;
            targetKind: "radarr-movie" | "sonarr-series";
            entries: MonitoringAutomationRuleSummary[];
            next: { approvedAtMs: number; ruleId: string } | null;
          }
      >;
      readonly runArrEpisodeMonitoringLedger: (
        actor: unknown,
        action:
          | "access"
          | "grant"
          | "revoke"
          | "reserve"
          | "claim"
          | "admit"
          | "settle"
          | "read"
          | "reconcile"
          | "reconcile-check"
          | "history"
          | "undo-check"
          | "mode-fence",
        value: unknown,
        token: unknown,
      ) => Promise<
        | {
            state:
              | "invalid"
              | "unavailable"
              | "denied"
              | "conflict"
              | "revoked"
              | "admitted";
          }
        | {
            state: "access";
            enabled: boolean;
            activationId: string;
            revision: string;
            writeEpoch: string | null;
            writeHeld: boolean;
          }
        | { state: "granted"; activationId: string; writeEpoch: string }
        | { state: "mode-fence"; digest: string }
        | {
            state: "reserved" | "replayed" | "recorded" | "observed";
            receipt: EpisodeMonitoringReceipt;
          }
        | {
            state: "claimed";
            claimId: string;
            receipt: EpisodeMonitoringReceipt;
          }
        | {
            state: "history";
            source: string;
            entries: {
              actor: string;
              channel: "web" | "mcp";
              receipt: EpisodeMonitoringReceipt;
              undoOf: string | null;
              events: {
                observedAtMs: number;
                state: EpisodeMonitoringReceipt["state"];
                reason: string;
              }[];
            }[];
            next: { createdAtMs: number; operationId: string } | null;
          }
        | {
            state: "undo-ready";
            receipt: EpisodeMonitoringReceipt;
            expectedObservationDigest: string;
          }
        | {
            state: "observation-ready";
            intent: unknown;
            expectedObservationDigest: string;
          }
      >;
      readonly runArrMovieMonitoringLedger: (
        actor: unknown,
        action:
          | "access"
          | "grant"
          | "revoke"
          | "reserve"
          | "claim"
          | "admit"
          | "settle"
          | "read"
          | "reconcile"
          | "reconcile-check"
          | "history"
          | "undo-check",
        value: unknown,
        token: unknown,
      ) => Promise<
        | {
            state:
              | "invalid"
              | "unavailable"
              | "denied"
              | "conflict"
              | "revoked"
              | "admitted";
          }
        | {
            state: "access";
            enabled: boolean;
            activationId: string;
            revision: string;
            writeEpoch: string | null;
            writeHeld: boolean;
          }
        | { state: "granted"; activationId: string; writeEpoch: string }
        | {
            state: "reserved" | "replayed" | "recorded" | "observed";
            receipt: MovieMonitoringReceipt;
          }
        | {
            state: "claimed";
            claimId: string;
            receipt: MovieMonitoringReceipt;
          }
        | {
            state: "history";
            source: string;
            entries: {
              actor: string;
              receipt: MovieMonitoringReceipt;
              undoOf: string | null;
              events: {
                observedAtMs: number;
                state: MovieMonitoringReceipt["state"];
                reason: string;
              }[];
            }[];
            next: { createdAtMs: number; operationId: string } | null;
          }
        | {
            state: "undo-ready";
            receipt: MovieMonitoringReceipt;
            expectedObservationDigest: string;
          }
        | {
            state: "observation-ready";
            intent: unknown;
            expectedObservationDigest: string;
          }
      >;
      readonly runArrSeriesMonitoringPolicyLedger: (
        actor: unknown,
        action:
          | "access"
          | "grant"
          | "revoke"
          | "reserve"
          | "claim"
          | "admit"
          | "settle"
          | "read"
          | "reconcile"
          | "reconcile-check"
          | "history"
          | "undo-check",
        value: unknown,
        token: unknown,
      ) => Promise<
        | {
            state:
              | "invalid"
              | "unavailable"
              | "denied"
              | "conflict"
              | "revoked"
              | "admitted";
          }
        | {
            state: "access";
            enabled: boolean;
            activationId: string;
            revision: string;
            writeEpoch: string | null;
            writeHeld: boolean;
          }
        | { state: "granted"; activationId: string; writeEpoch: string }
        | {
            state: "reserved" | "replayed" | "recorded" | "observed";
            receipt: SeriesMonitoringPolicyReceipt;
          }
        | {
            state: "claimed";
            claimId: string;
            receipt: SeriesMonitoringPolicyReceipt;
          }
        | {
            state: "history";
            source: string;
            entries: {
              actor: string;
              receipt: SeriesMonitoringPolicyReceipt;
              undoOf: string | null;
              events: {
                observedAtMs: number;
                state: SeriesMonitoringPolicyReceipt["state"];
                reason: string;
              }[];
            }[];
            next: { createdAtMs: number; operationId: string } | null;
          }
        | {
            state: "undo-ready";
            receipt: SeriesMonitoringPolicyReceipt;
            expectedObservationDigest: string;
          }
        | {
            state: "observation-ready";
            intent: unknown;
            expectedObservationDigest: string;
          }
      >;
      readonly runArrSeasonMonitoringPolicyLedger: (
        actor: unknown,
        action:
          | "access"
          | "grant"
          | "revoke"
          | "reserve"
          | "claim"
          | "admit"
          | "settle"
          | "read"
          | "reconcile"
          | "reconcile-check"
          | "history"
          | "undo-check",
        value: unknown,
        token: unknown,
      ) => Promise<
        | {
            state:
              | "invalid"
              | "unavailable"
              | "denied"
              | "conflict"
              | "revoked"
              | "admitted";
          }
        | {
            state: "access";
            enabled: boolean;
            activationId: string;
            revision: string;
            writeEpoch: string | null;
            writeHeld: boolean;
          }
        | { state: "granted"; activationId: string; writeEpoch: string }
        | {
            state: "reserved" | "replayed" | "recorded" | "observed";
            receipt: SeasonMonitoringPolicyReceipt;
          }
        | {
            state: "claimed";
            claimId: string;
            receipt: SeasonMonitoringPolicyReceipt;
          }
        | {
            state: "history";
            source: string;
            entries: {
              actor: string;
              receipt: SeasonMonitoringPolicyReceipt;
              undoOf: string | null;
              events: {
                observedAtMs: number;
                state: SeasonMonitoringPolicyReceipt["state"];
                reason: string;
              }[];
            }[];
            next: { createdAtMs: number; operationId: string } | null;
          }
        | {
            state: "undo-ready";
            receipt: SeasonMonitoringPolicyReceipt;
            expectedObservationDigest: string;
          }
        | {
            state: "observation-ready";
            intent: unknown;
            expectedObservationDigest: string;
          }
      >;
      /** Read-only snapshot for an already authenticated subject. */
      readonly readArrReadScope: (
        userId: unknown,
      ) => Promise<readonly string[] | null>;
      readonly readWebSession: (
        digest: unknown,
      ) => Promise<WebSessionSnapshot | null>;
      /** Revoke only the authenticated subject's exact session under lease. */
      readonly revokeOwnWebSession: (
        userId: unknown,
        digest: unknown,
      ) => Promise<boolean>;
      readonly checkWebPasswordFactor: (
        normalizedEmail: string | null,
        password: unknown,
      ) => Promise<{ userId: string } | null>;
      /** Password factor only; not a session or authorization to mutate. */
      readonly issueWebLoginPasswordProof: (
        attempt: object,
        normalizedEmail: string | null,
        password: unknown,
        prolonged?: boolean,
      ) => Promise<WebLoginPasswordProof | null>;
      readonly recheckWebLoginPasswordProof: (
        attempt: object,
        proof: WebLoginPasswordProof,
      ) => Promise<{ userId: string; roleKey: string } | null>;
      /** Atomically consumes an accepted TOTP step and creates one default session. */
      readonly webLoginFirstFactorDisposition: (
        attempt: object,
        proof: import("./web-password-factor-contract.mjs").WebLoginPasswordProof,
      ) => Promise<"enrollment-required" | "password-only-permitted" | null>;
      readonly beginWebLoginFirstFactor: (
        attempt: object,
        proof: import("./web-password-factor-contract.mjs").WebLoginPasswordProof,
      ) => Promise<
        import("./own-mfa-contract.mjs").FirstFactorEnrollment | null
      >;
      readonly webLoginPasswordOnlyAllowed: (
        attempt: object,
        proof: WebLoginPasswordProof,
      ) => Promise<boolean>;
      readonly completeWebLoginPasswordOnly: (
        attempt: object,
        proof: WebLoginPasswordProof,
      ) => Promise<{ token: string } | null>;
      readonly beginWebLoginPasskey: (
        attempt: object,
        proof: WebLoginPasswordProof,
        rp: import("./web-passkey-contract.mjs").PasskeyRelyingParty,
      ) => Promise<
        | import("./web-passkey-contract.mjs").PublicKeyCredentialRequestOptionsJSON
        | null
      >;
      readonly completeWebLoginPasskey: (
        attempt: object,
        proof: WebLoginPasswordProof,
        response: import("./web-passkey-contract.mjs").AuthenticationResponseJSON,
      ) => Promise<{ token: string } | null>;
      readonly completeWebLoginTotp: (
        attempt: object,
        proof: WebLoginPasswordProof,
        code: unknown,
        openEnvelope: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<{ token: string } | null>;
      readonly completeWebLoginRecoveryCode: (
        attempt: object,
        proof: WebLoginPasswordProof,
        code: unknown,
      ) => Promise<{ token: string } | null>;
      readonly cancelWebLoginPasswordProof: (attempt: object) => Promise<void>;
      /** Private lease-scoped proof, never an HTTP credential. */
      readonly issueAdminEnrollmentPasswordProof: (
        ceremony: object,
        normalizedEmail: string | null,
        password: unknown,
      ) => Promise<AdminEnrollmentPasswordProof | null>;
      /** Read-only; a write must revalidate inside its own operation. */
      readonly recheckAdminEnrollmentPasswordProof: (
        ceremony: object,
        proof: AdminEnrollmentPasswordProof,
      ) => Promise<{ userId: string } | null>;
      readonly discardAdminEnrollmentPasswordProof: (
        ceremony: object,
        proof: AdminEnrollmentPasswordProof,
      ) => Promise<void>;
      /** Persists only an encrypted pending factor for the live local proof. */
      readonly stageAdminTotpFactor: (
        ceremony: object,
        proof: AdminEnrollmentPasswordProof,
        input: PendingTotpMaterial,
        openEnvelope: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<boolean>;
      readonly consumeWebTotpFactor: (
        userId: string,
        code: unknown,
        openEnvelope: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
        now?: () => number,
      ) => Promise<boolean>;
      /** Confirms only the exact pending factor staged by the same live local proof. */
      readonly confirmPendingAdminTotpFactor: (
        ceremony: object,
        proof: AdminEnrollmentPasswordProof,
        code: unknown,
        openEnvelope: (
          envelope: string,
          context: SecretEnvelopeContext,
        ) => Buffer | null,
      ) => Promise<boolean>;
      readonly hasPendingBootstrapProof: (token: unknown) => Promise<boolean>;
      readonly commitFirstAdministrator: (
        input: FirstAdminInput,
      ) => Promise<{ id: string } | null>;
    })
  | BlockedDatabase
>;

export type MonitoringAutomationRuleSummary = {
  state: "rule-recorded";
  ruleId: string;
  source: string;
  target: unknown;
  channel: "web" | "mcp";
  status: "scheduled" | "suspended" | "cancelled" | "completed";
  reason: string;
  initialMonitored: boolean;
  desiredMonitored: boolean;
  startAtMs: number;
  finalPolicy: unknown;
  nextCheckMs: number | null;
  approvedAtMs: number;
  updatedAtMs: number;
  runs: {
    phase: "start" | "restore";
    operationId: string | null;
    state: string;
    reason: string;
    claimedAtMs: number;
    finishedAtMs: number | null;
    origin: "scheduler";
  }[];
  runsTruncated: boolean;
  supersedes?: string;
  supersededBy?: string;
};
