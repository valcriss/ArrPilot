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
export type LibraryQualityGoalDraft = {
  criterion: LibraryQualityGoalCriterion;
  dueOn: string | null;
  preparedAtMs: number;
  targets: LibraryQualityGoalBinding[];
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
export type LibraryQualityGoalReadAuthorization =
  | LibraryQualityGoalAuthorization
  | {
      authorizeRead: (
        actor: string,
        source: string,
        revision: string,
      ) => boolean;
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
  Failed | { state: "recorded"; progress: LibraryQualityGoalProgress };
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
