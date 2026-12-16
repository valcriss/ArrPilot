import { createHash } from "node:crypto";
import { z } from "zod";
import { fixtureDestinationChoiceSchema } from "./fixture-destination-preview.js";

export const fixtureRehearsedFilm = z.strictObject({
  tmdbId: z.int().positive().max(2_147_483_647),
  title: z.string().trim().min(1).max(160),
  year: z.int().min(1800).max(9999).nullable(),
  collectionId: z.int().positive().max(2_147_483_647).nullable(),
  profile: fixtureDestinationChoiceSchema.shape.profile,
  folder: fixtureDestinationChoiceSchema.shape.folder,
  monitored: z.boolean().optional(),
  initialSearch: z.boolean().optional(),
});

export const fixtureRehearsedSeries = fixtureRehearsedFilm
  .omit({ tmdbId: true, collectionId: true })
  .extend({
    tvdbId: z.int().positive().max(2_147_483_647),
    selection: z.enum(["all", "latest", "exact"]),
    seasons: z
      .array(z.int().min(0).max(9999))
      .min(1)
      .max(128)
      .refine((numbers) =>
        numbers.every(
          (number, index) => index === 0 || number > (numbers[index - 1] ?? -1),
        ),
      ),
    futureSeasons: z.boolean(),
    monitored: z.boolean(),
    initialSearch: z.boolean(),
  });

export type FixtureRehearsedSeries = z.infer<typeof fixtureRehearsedSeries>;

export const maxFixtureRehearsedRows = 64;
export const fixtureRehearsalRows = z
  .array(fixtureRehearsedFilm)
  .max(maxFixtureRehearsedRows);
export type FixtureRehearsedFilm = z.infer<typeof fixtureRehearsedFilm>;

export const fixtureRehearsedSeriesRows = z
  .array(fixtureRehearsedSeries)
  .max(maxFixtureRehearsedRows);

type FixtureRehearsalStore<Row> = {
  read(namespace: string): Row[] | null;
  record(
    namespace: string,
    rows: readonly Row[],
  ): "recorded" | "duplicate" | "unavailable";
};

export type FixtureRehearsalReplay<Row> =
  { state: "recorded"; row: Row } | { state: "absent" | "unavailable" };

export type FixtureRehearsalReplayStore<Row> = {
  replay(namespace: string, operation: string): FixtureRehearsalReplay<Row>;
  recordOnce(
    namespace: string,
    operation: string,
    row: Row,
  ): "recorded" | "duplicate" | "unavailable";
};

export type FixtureCollectionReplayStore = {
  replayCollection(
    namespace: string,
    operation: string,
  ): FixtureRehearsalReplay<unknown>;
  recordCollection(
    namespace: string,
    operation: string,
    rows: readonly FixtureRehearsedFilm[],
    receipt: unknown,
  ): "recorded" | "duplicate" | "unavailable";
};

export type FixtureRehearsalCatalogue =
  FixtureRehearsalStore<FixtureRehearsedFilm> &
    Partial<FixtureCollectionReplayStore> & {
      series?: FixtureRehearsalStore<FixtureRehearsedSeries> &
        FixtureRehearsalReplayStore<FixtureRehearsedSeries>;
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
