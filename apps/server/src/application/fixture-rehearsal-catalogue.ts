import { createHash } from "node:crypto";
import { z } from "zod";
import { fixtureDestinationChoiceSchema } from "./fixture-destination-preview.js";

export const fixtureRehearsedFilm = z.strictObject({
  tmdbId: z.int().positive().max(2_147_483_647),
  title: z.string().trim().min(1).max(160),
  year: z.int().min(1800).max(9999).nullable(),
  collectionId: z.int().positive().max(2_147_483_647),
  profile: fixtureDestinationChoiceSchema.shape.profile,
  folder: fixtureDestinationChoiceSchema.shape.folder,
});

export const maxFixtureRehearsedFilms = 64;
export const fixtureRehearsalRows = z
  .array(fixtureRehearsedFilm)
  .max(maxFixtureRehearsedFilms);
export type FixtureRehearsedFilm = z.infer<typeof fixtureRehearsedFilm>;

export type FixtureRehearsalCatalogue = {
  read(namespace: string): FixtureRehearsedFilm[] | null;
  record(
    namespace: string,
    rows: readonly FixtureRehearsedFilm[],
  ): "recorded" | "duplicate" | "unavailable";
};

/** Same authenticated account and approved revision across transports.
 * No token, key, URL, or user ID stored in the catalogue. */
export function fixtureRehearsalNamespace(
  actor: string,
  target: string,
  revision: string,
) {
  return createHash("sha256")
    .update(JSON.stringify([actor, target, revision]))
    .digest("hex");
}
