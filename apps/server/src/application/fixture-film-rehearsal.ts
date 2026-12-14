import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { z } from "zod";
import { fixtureRehearsedFilm } from "./fixture-rehearsal-catalogue.js";
import { fixtureTitleSelectedReport } from "./fixture-title-discovery-preview.js";
import { fixtureTitleSessionPreviewInput } from "./fixture-title-search-sessions.js";

const source = fixtureTitleSessionPreviewInput.pick({ source: true }).extend({
  kind: z.literal("radarr"),
});
const selection = fixtureTitleSessionPreviewInput.extend({
  kind: z.literal("radarr"),
});
const proof = z.string().regex(/^[0-9a-f]{64}$/u);

export const fixtureFilmRehearsalRequest = z.discriminatedUnion("stage", [
  z.strictObject({ stage: z.literal("read"), source }),
  z.strictObject({ stage: z.literal("review"), selection }),
  z.strictObject({
    stage: z.literal("record"),
    selection,
    proof,
    confirmed: z.literal(true),
  }),
]);

const singleFilm = fixtureRehearsedFilm.extend({
  collectionId: z.null(),
  monitored: z.boolean(),
  initialSearch: z.boolean(),
});
export const fixtureFilmRecorded = source.extend({
  state: z.literal("film-recorded"),
  mode: z.literal("film-rehearsal"),
  row: singleFilm,
});

type Selection = z.infer<typeof selection>;

export function projectFilmRehearsal(choice: Selection, observation: unknown) {
  const result = fixtureTitleSelectedReport.safeParse(observation);
  if (!result.success || choice.intent?.kind !== "radarr") return null;
  const { candidate, registration, destination, intent } = result.data;
  if (
    result.data.kind !== "radarr" ||
    result.data.source !== choice.source ||
    candidate.service !== "tmdb" ||
    candidate.id !== choice.selected.id ||
    registration.state !== "not-observed" ||
    destination.state !== "confirmed" ||
    destination.profile.state !== "confirmed" ||
    destination.folder.state !== "confirmed" ||
    intent?.kind !== "radarr" ||
    intent.state !== "described"
  )
    return null;
  const row = singleFilm.safeParse({
    tmdbId: candidate.id,
    title: candidate.title,
    year: candidate.year,
    collectionId: null,
    profile: destination.profile.value,
    folder: destination.folder.value,
    monitored: intent.intent.monitored,
    initialSearch: intent.intent.initialSearch,
  });
  return row.success ? { row: row.data, observation: result.data } : null;
}

export function createFilmRehearsalProof() {
  const secret = randomBytes(32);
  return {
    sign(
      session: string,
      revision: string,
      selection: Selection,
      plan: NonNullable<ReturnType<typeof projectFilmRehearsal>>,
    ) {
      return createHmac("sha256", secret)
        .update(JSON.stringify([session, revision, selection, plan]))
        .digest("hex");
    },
    matches(expected: string, supplied: string) {
      return (
        proof.safeParse(supplied).success &&
        timingSafeEqual(
          Buffer.from(expected, "hex"),
          Buffer.from(supplied, "hex"),
        )
      );
    },
  };
}

export function filmRehearsalOperation(
  session: string,
  namespace: string,
  selection: Selection,
  proof: string,
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "single-film-rehearsal-v1",
        session,
        namespace,
        selection,
        proof,
      ]),
    )
    .digest("hex");
}
