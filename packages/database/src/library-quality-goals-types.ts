export type LibraryQualityGoalCriterion =
  | "declared-file"
  | "configured-quality-cutoff"
  | "configured-quality-and-format-target";
export type LibraryQualityGoalTarget =
  | { kind: "film"; movieId: number; tmdbId: number }
  | {
      kind: "episode";
      episodeId: number;
      seriesId: number;
      seasonNumber: number;
      episodeNumber: number;
    };
export type LibraryQualityGoalBinding = {
  source: string;
  activationId: string | null;
  sourceRevision: string;
  target: LibraryQualityGoalTarget;
  profileRevision: string | null;
};
export type LibraryQualityGoalGroupRef =
  | { kind: "sonarr-series"; source: string; seriesId: number; tvdbId: number }
  | {
      kind: "radarr-collection";
      source: string;
      collectionId: number;
      tmdbId: number;
    }
  | {
      kind: "sonarr-instance";
      source: string;
      series: { seriesId: number; tvdbId: number }[];
    }
  | {
      kind: "sonarr-personal-list";
      source: string;
      listId: string;
      series: { seriesId: number; tvdbId: number }[];
    }
  | {
      kind: "mixed-personal-list";
      filmSource: string;
      seriesSource: string;
      listId: string;
      series: { seriesId: number; tvdbId: number }[];
    }
  | { kind: "radarr-instance"; source: string }
  | { kind: "radarr-personal-list"; source: string; listId: string };
export type LibraryQualityGoalGroup = {
  reference: LibraryQualityGoalGroupRef;
  state: "reviewed" | "review-required";
  checkedAtMs: number;
};
export type LibraryQualityGoalDraft = {
  criterion: LibraryQualityGoalCriterion;
  dueOn: string | null;
  preparedAtMs: number;
  targets: LibraryQualityGoalBinding[];
  group?: LibraryQualityGoalGroupRef;
};
export type LibraryQualityGoalAuthorization =
  | { sessionDigest: Uint8Array }
  | {
      authorize: (
        actor: string,
        source: string,
        revision: string,
      ) => Uint8Array | null;
    };
/** Dedicated internal authority for the narrowly scoped production OAuth writer. */
export type ProductionGoalWriteAuth = {
  productionGoalWrite: import("./production-oauth-read-grant.mjs").ProductionGoalWriteAuthority;
};
/** Local Web mutation or explicitly scoped production singleton writer. */
export type LibraryQualityGoalMutationAuthorization =
  | ProductionGoalWriteAuth
  | LibraryQualityGoalAuthorization
  | {
      sessionDigest: Uint8Array;
      customRead: import("./web-business-role-contract.mjs").CustomWebSourceReadAuthorization;
    };
export type LibraryQualityGoalReadAuthorization =
  | LibraryQualityGoalAuthorization
  | {
      authorizeRead: (
        actor: string,
        source: string,
        revision: string,
      ) => boolean;
    }
  | {
      sessionDigest: Uint8Array;
      customRead: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization;
    }
  | {
      authorizeRead: (
        actor: string,
        source: string,
        revision: string,
      ) => boolean;
      customRead: import("./web-business-role-contract.mjs").CustomSourceReadAuthorization;
    };
export type LibraryQualityGoalProgress = {
  definitionVersion: number;
  evaluatedAtMs: number;
  total: number;
  met: number;
  notMet: number;
  unknown: number;
  profileChanged: number;
};
/** Internal definition, never pass directly to Web/MCP. */
export type LibraryQualityGoalDefinition = {
  id: string;
  status: "active" | "paused";
  canEdit: boolean;
  version: number;
  createdAtMs: number;
  updatedAtMs: number;
  criterion: LibraryQualityGoalCriterion;
  dueOn: string | null;
  targets: LibraryQualityGoalBinding[];
  progress: LibraryQualityGoalProgress | null;
  group?: LibraryQualityGoalGroup;
};
type Failed = { state: "not-visible" | "invalid" | "unavailable" | "conflict" };
export type LibraryQualityGoalCreatedResult =
  Failed | { state: "created"; goalId: string; version: 1 };
export type LibraryQualityGoalLoadedResult =
  Failed | { state: "loaded"; definition: LibraryQualityGoalDefinition };
export type LibraryQualityGoalListedResult =
  | Failed
  | {
      state: "listed";
      page: number;
      total: number;
      canEdit: boolean;
      definitions: LibraryQualityGoalDefinition[];
    };
export type LibraryQualityGoalRecordedResult =
  | Failed
  | { state: "recorded"; progress: LibraryQualityGoalProgress }
  | { state: "review-required" };
export type LibraryQualityGoalManagedResult =
  Failed | { state: "deleted" | "updated"; id: string; version: number };
export type LibraryQualityGoalHeader = {
  id: string;
  criterion: LibraryQualityGoalCriterion;
  dueOn: string | null;
  status: "active" | "paused";
  version: number;
};
export type LibraryQualityGoalHeadersResult =
  | Failed
  | {
      state: "headers";
      page: number;
      total: number;
      canEdit: boolean;
      headers: LibraryQualityGoalHeader[];
    };

/** Only local display metadata; claim IDs and private binding revisions never
 * belong to Web/MCP outputs. Version is independent of goal definition CAS. */
export type LibraryQualityGoalSchedule = {
  version: number;
  definitionVersion: number;
  intervalDays: 1 | 7;
  status: "enabled" | "disabled" | "suspended";
  reason:
    | "configured"
    | "disabled"
    | "authority-changed"
    | "goal-changed"
    | "profile-changed"
    | "restored"
    | "interrupted";
  nextDueAtMs: number | null;
};
export type LibraryQualityGoalScheduledClaim = {
  goalId: string;
  claimId: string;
};
export type LibraryQualityGoalScheduleResult =
  | Failed
  | { state: "configured"; schedule: LibraryQualityGoalSchedule }
  | { state: "schedule"; schedule: LibraryQualityGoalSchedule | null };
/** Internal capability, not a user-visible tool result. */
export type LibraryQualityGoalScheduleCycleResult =
  | Failed
  | {
      state:
        | "idle"
        | "busy"
        | "interrupted"
        | "suspended"
        | "finished"
        | "superseded";
    }
  | {
      state: "claimed";
      claim: LibraryQualityGoalScheduledClaim;
      actor: string;
      definition: LibraryQualityGoalDefinition;
    }
  | {
      state: "authorized";
      actor: string;
      definition: LibraryQualityGoalDefinition;
    };

export type LibraryQualityGoalNoticePreference = {
  mode: "none" | "internal";
  version: number;
};
export type LibraryQualityGoalNotice = {
  id: string;
  goalId: string;
  definitionVersion: number;
  code: "goal-met" | "profile-changed" | "group-changed";
  observedAtMs: number;
  readAtMs: number | null;
};
export type LibraryQualityGoalNoticeResult =
  | Failed
  | { state: "preference"; preference: LibraryQualityGoalNoticePreference }
  | {
      state: "notices";
      page: number;
      total: number;
      unread: number;
      notices: LibraryQualityGoalNotice[];
    }
  | { state: "marked"; id: string; readAtMs: number };

export type NotificationOverviewReadResult =
  | Failed
  | {
      state: "overview";
      observedAtMs: number;
      inboxes: import("./local-notification-types.js").NotificationInbox[];
      goals: Extract<LibraryQualityGoalNoticeResult, { state: "notices" }>;
    };
