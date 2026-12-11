import {
  demoDestinationFixtureDefaults,
  demoFilmMinimums,
  demoMovieMatches,
  describeDemoMovieIntent,
  type DemoMovieIntent,
  type DemoMovieTagChoice,
  previewDemoMovieTags,
  previewDemoDestination,
  previewDemoDestinationSettings,
  type DemoHealthResult,
  summarizeDemoMoviePreparation,
  type DemoMovieSettingsFacts,
} from "@arrpilot/core";
import type { DemoMovieRegistrationReader } from "./demo-movie-registration.js";
import { projectArrDefaultReferences } from "./arr-default-references.js";

type Choice = {
  movieId: string;
  source?: string;
  intent?: DemoMovieIntent;
  minimumAvailability?: (typeof demoFilmMinimums)[number];
  tagChoice?: DemoMovieTagChoice;
};

/** Read-only over an account-filtered demo snapshot and an exact fixture source.
 * Provides no approval, mutation, provider lookup, or executable payload. */
export function createDemoMoviePreview(
  readHealth: () => Promise<DemoHealthResult | null>,
  readReferences: (source: string) => Promise<unknown>,
  readRegistration?: DemoMovieRegistrationReader,
  readTags?: (source: string) => Promise<unknown>,
) {
  return async ({
    movieId,
    source,
    intent,
    minimumAvailability,
    tagChoice,
  }: Choice) => {
    const before = await readHealth().catch(() => null);
    if (before === null) return null;
    const movie = demoMovieMatches.find(({ id }) => id === movieId);
    if (movie === undefined) return { state: "unknown-film" } as const;

    const choice = {
      kind: "radarr",
      ...(source === undefined ? {} : { explicit: source }),
    } as const;
    function summarize(snapshot: DemoHealthResult) {
      const selection = previewDemoDestination(snapshot.sources, choice);
      if (selection.state === "selected") return selection;
      return selection.state === "choose"
        ? ({
            state: "choose-destination",
            movie,
            choices: snapshot.sources
              .filter(
                (row) => row.kind === "radarr" && row.state === "available",
              )
              .map(({ id }) => id),
          } as const)
        : ({ state: "destination-unavailable", movie } as const);
    }
    const selected = summarize(before);
    if (selected.state !== "selected") return selected;
    const [raw, registration] = await Promise.all([
      readReferences(selected.id).catch(() => null),
      readRegistration?.(movie.id, selected.id).catch(() => null),
    ]);
    // The local account lease admits one read at a time. The registration
    // and tag readers must not compete for it.
    const rawTags = await readTags?.(selected.id).catch(() => null);
    const after = await readHealth().catch(() => null);
    if (after === null) return null;
    const confirmed = summarize(after);
    if (confirmed.state !== "selected") return confirmed;
    if (confirmed.id !== selected.id)
      return { state: "destination-unavailable", movie } as const;

    if (registration === null)
      return { state: "destination-unavailable", movie } as const;
    const destination = selected.id;
    const tagPreview =
      readTags === undefined && tagChoice === undefined
        ? undefined
        : previewDemoMovieTags(destination, rawTags, tagChoice);
    const tagFields = tagPreview === undefined ? {} : { tagPreview };
    function summaryFields(settings: DemoMovieSettingsFacts) {
      return registration == null
        ? {}
        : {
            registration,
            summary: summarizeDemoMoviePreparation({
              registration,
              settings,
              intent: intent !== undefined,
              minimumAvailability: minimumAvailability !== undefined,
              tagsResolved:
                tagPreview === undefined ||
                tagPreview.state === "not-requested" ||
                tagPreview.state === "selected",
            }),
          };
    }
    const refs = projectArrDefaultReferences(raw);
    if (refs === null)
      return {
        state: "settings-unavailable",
        movie,
        destination,
        ...summaryFields(null),
        ...tagFields,
      } as const;
    const defaults = demoDestinationFixtureDefaults;
    const decisions = previewDemoDestinationSettings(
      destination,
      {
        source: destination,
        profiles: refs.profiles.map(({ id, name }) => ({ id, label: name })),
        folders: refs.folders.map(({ id, path }) => ({ id, label: path })),
      },
      {
        profile: {
          instanceDefault: { source: destination, id: defaults.profile },
        },
        folder: {
          instanceDefault: { source: destination, id: defaults.folder },
        },
      },
    );
    if (decisions.state !== "preview")
      return {
        state: "settings-unavailable",
        movie,
        destination,
        ...summaryFields(null),
        ...tagFields,
      } as const;
    const profile =
      decisions.profile.state === "selected" ? decisions.profile.option : null;
    const folder =
      decisions.folder.state === "selected" ? decisions.folder.option : null;
    if (profile === null || folder === null)
      return {
        state: "settings-incomplete",
        movie,
        destination,
        profile,
        folder,
        ...tagFields,
        ...summaryFields({
          profile: profile !== null,
          folder: folder !== null,
        }),
      } as const;
    return {
      state: "preview",
      movie,
      destination,
      profile,
      folder,
      intent: describeDemoMovieIntent(intent),
      minimumAvailability: minimumAvailability ?? null,
      ...summaryFields({ profile: true, folder: true }),
      ...tagFields,
    } as const;
  };
}

export type DemoMoviePreviewReader = ReturnType<typeof createDemoMoviePreview>;
