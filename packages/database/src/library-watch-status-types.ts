export type LibraryWatchTarget =
  | { kind: "film" | "series"; canonicalId: number }
  | { kind: "season"; canonicalId: number; seasonNumber: number }
  | {
      kind: "episode";
      canonicalId: number;
      seasonNumber: number;
      episodeNumber: number;
    };
export const libraryWatchStatuses = [
  "unknown",
  "to-watch",
  "in-progress",
  "watched",
  "abandoned",
  "rewatch",
] as const;
export type LibraryWatchStatus = (typeof libraryWatchStatuses)[number];
export type LibraryWatchEntry = {
  target: LibraryWatchTarget;
  status: LibraryWatchStatus;
  version: number;
  updatedAtMs: number | null;
};
export type LibraryWatchAction = "read" | "save" | "read-series" | "read-batch";
export type LibraryWatchResult =
  | { state: "visible" | "saved"; entry: LibraryWatchEntry; canEdit: boolean }
  | {
      state: "series";
      canonicalId: number;
      entries: LibraryWatchEntry[];
      canEdit: boolean;
    }
  | { state: "batch"; entries: LibraryWatchEntry[] }
  | { state: "not-visible" | "invalid" | "unavailable" | "conflict" };
