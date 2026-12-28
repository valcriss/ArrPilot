export type LibraryListKind = "favorites" | "watch-later" | "custom";
export type LibraryListReference = {
  kind: "film" | "series";
  canonicalId: number;
};
export type LibraryListItem = LibraryListReference & {
  title: string | null;
  position: number;
  addedAtMs: number;
};
export type LibraryListSummary = {
  id: string;
  name: string;
  kind: LibraryListKind;
  version: number;
  createdAtMs: number;
  updatedAtMs: number;
  owned: boolean;
  canEdit: boolean;
  itemCount: number;
  shared: boolean;
};
export type LibraryListAction =
  | "list"
  | "read"
  | "create"
  | "rename"
  | "delete"
  | "add-item"
  | "remove-item"
  | "move-item"
  | "share"
  | "unshare";
export type LibraryListResult =
  | {
      state: "listed";
      page: number;
      total: number;
      nextPage: number | null;
      lists: LibraryListSummary[];
      canCreate: boolean;
    }
  | {
      state: "visible";
      list: LibraryListSummary;
      page: number;
      total: number;
      nextPage: number | null;
      items: LibraryListItem[];
      recipients: string[];
    }
  | { state: "saved"; list: LibraryListSummary }
  | { state: "deleted"; listId: string }
  | { state: "not-visible" | "invalid" | "unavailable" | "conflict" };
