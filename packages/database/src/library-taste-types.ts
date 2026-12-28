export const libraryTasteGenreKeys = [
  "action",
  "adventure",
  "animation",
  "biography",
  "children",
  "comedy",
  "crime",
  "documentary",
  "drama",
  "family",
  "fantasy",
  "film-noir",
  "game-show",
  "history",
  "horror",
  "music",
  "musical",
  "mystery",
  "news",
  "reality",
  "romance",
  "science-fiction",
  "short",
  "soap",
  "sport",
  "talk-show",
  "thriller",
  "war",
  "western",
] as const;
export type LibraryTasteGenre = (typeof libraryTasteGenreKeys)[number];
export type LibraryTasteFields = {
  likedGenres: LibraryTasteGenre[];
  excludedGenres: LibraryTasteGenre[];
  minimumRatingTenths: number | null;
  endedSeriesOnly: boolean;
};
export type LibraryTastePreference = LibraryTasteFields & {
  version: number;
  updatedAtMs: number | null;
};
export type LibraryTasteResult =
  | {
      state: "visible" | "saved";
      preference: LibraryTastePreference;
      canEdit: boolean;
    }
  | { state: "invalid" | "not-visible" | "unavailable" | "conflict" };
