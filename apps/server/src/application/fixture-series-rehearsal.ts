import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { maxFixtureEntries } from "./fixture-addition-batch.js";
import { fixtureTitleSelectedReport } from "./fixture-title-discovery-preview.js";
import { fixtureTitleSessionPreviewInput } from "./fixture-title-search-sessions.js";
import { fixtureDestinationChoiceSchema } from "./fixture-destination-preview.js";
import {
  fixtureRehearsedSeries,
  fixtureRehearsedSeriesRows,
} from "./fixture-rehearsal-catalogue.js";

export const fixtureSeriesRehearsalRead = fixtureDestinationChoiceSchema
  .pick({
    source: true,
  })
  .extend({ kind: z.literal("sonarr") });

export const fixtureSeriesRehearsalReadResult =
  fixtureSeriesRehearsalRead.extend({
    state: z.literal("series-catalogue"),
    mode: z.literal("rehearsal-catalogue"),
    rows: fixtureRehearsedSeriesRows,
  });

const proof = z.string().regex(/^[0-9a-f]{64}$/u);
const selection = fixtureTitleSessionPreviewInput.extend({
  kind: z.literal("sonarr"),
});

const reviewCommand = z.strictObject({ stage: z.literal("review"), selection });
const recordCommand = z.strictObject({
  stage: z.literal("record"),
  selection,
  proof,
  confirmed: z.literal(true),
});

export const fixtureSeriesRehearsalRequest = z.discriminatedUnion("stage", [
  reviewCommand,
  recordCommand,
]);

export const fixtureSeriesBatchRehearsalRequest = z.discriminatedUnion(
  "stage",
  [
    z.strictObject({
      stage: z.literal("review"),
      items: z.array(reviewCommand).min(1).max(maxFixtureEntries),
    }),
    z.strictObject({
      stage: z.literal("record"),
      items: z.array(recordCommand).min(1).max(maxFixtureEntries),
    }),
  ],
);

type Selection = z.infer<typeof selection>;

export function projectSeriesRehearsal(
  choice: Selection,
  observation: unknown,
) {
  const parsed = fixtureTitleSelectedReport.safeParse(observation);
  const scope = choice.intent;
  if (
    !parsed.success ||
    scope?.kind !== "sonarr" ||
    scope.seasons === null ||
    scope.seasons.mode === "exact"
  )
    return null;
  const { candidate, registration, destination, intent } = parsed.data;
  if (
    parsed.data.kind !== "sonarr" ||
    parsed.data.source !== choice.source ||
    candidate.service !== "tvdb" ||
    candidate.id !== choice.selected.id ||
    candidate.seasons === null ||
    registration.state !== "not-observed" ||
    destination.state !== "confirmed" ||
    destination.profile.state !== "confirmed" ||
    destination.folder.state !== "confirmed" ||
    intent?.kind !== "sonarr" ||
    intent.state !== "described" ||
    intent.numbers.length === 0
  )
    return null;
  const row = fixtureRehearsedSeries.safeParse({
    tvdbId: candidate.id,
    title: candidate.title,
    year: candidate.year,
    profile: destination.profile.value,
    folder: destination.folder.value,
    selection: scope.seasons.mode,
    seasons: intent.numbers,
    futureSeasons: intent.futureSeasons,
    monitored: intent.intent.monitored,
    initialSearch: intent.intent.initialSearch,
  });
  return row.success ? { row: row.data, observation: parsed.data } : null;
}

/** Identifies an already approved command without keeping its session or proof.
 * It authenticates nothing on its own: a missing entry still needs live proof. */
export function seriesRehearsalOperation(
  session: string,
  namespace: string,
  choice: Selection,
  providedProof: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "series-rehearsal-v1",
        session,
        namespace,
        choice,
        providedProof,
      ]),
    )
    .digest("hex");
}

/** Binds a Web review to the actual session, search, source approval and
 * freshly observed references and season numbers. No credential is stored. */
export function createSeriesRehearsalProof() {
  const secret = randomBytes(32);
  function sign(
    session: string,
    revision: string,
    choice: Selection,
    plan: NonNullable<ReturnType<typeof projectSeriesRehearsal>>,
  ) {
    return createHmac("sha256", secret)
      .update(JSON.stringify([session, revision, choice, plan]))
      .digest("hex");
  }
  return {
    sign,
    matches(expected: string, provided: string) {
      return (
        proof.safeParse(provided).success &&
        timingSafeEqual(
          Buffer.from(expected, "hex"),
          Buffer.from(provided, "hex"),
        )
      );
    },
  };
}
