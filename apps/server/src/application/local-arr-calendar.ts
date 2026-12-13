import {
  projectDemoCalendar,
  type DemoEpisodeFacts,
  type DemoFilmReleaseEvidence,
  type DemoLibraryResult,
  type DemoWorkCopy,
} from "@arrpilot/core";

type CalendarEpisode = NonNullable<
  Extract<DemoWorkCopy, { kind: "sonarr" }>["episodeEvidence"]
>[number];
type CalendarEpisodeFact = DemoEpisodeFacts &
  Partial<
    Pick<
      CalendarEpisode,
      "nativeId" | "announcedOn" | "broadcastAt" | "finaleType"
    >
  >;

function hasNativeId(
  value: CalendarEpisodeFact,
): value is CalendarEpisodeFact & { nativeId: number } {
  return (
    typeof value.nativeId === "number" &&
    Number.isSafeInteger(value.nativeId) &&
    value.nativeId > 0
  );
}

/** Project only the observations attached to copies in this already-filtered
 * snapshot. Unknown episode evidence stays partial and dates are not inferred. */
export function projectLocalArrCalendar(
  library: DemoLibraryResult,
  asOf: string,
  episodesFor: (
    source: string,
    id: number,
  ) => readonly CalendarEpisodeFact[] | undefined,
  filmFor: (source: string, id: number) => DemoFilmReleaseEvidence | undefined,
) {
  const copies: DemoWorkCopy[] = [];
  for (const source of library.sources) {
    if (source.status !== "available") continue;
    if (source.kind === "sonarr") {
      for (const media of source.library.series) {
        const records = episodesFor(source.id, media.id);
        const episodeEvidence = records?.every(hasNativeId)
          ? records
          : undefined;
        copies.push({
          kind: "sonarr",
          source: source.id,
          media,
          ...(episodeEvidence === undefined ? {} : { episodeEvidence }),
        });
      }
    } else {
      for (const media of source.library.movies) {
        const releaseEvidence = filmFor(source.id, media.id);
        copies.push({
          kind: "radarr",
          source: source.id,
          media,
          ...(releaseEvidence === undefined ? {} : { releaseEvidence }),
        });
      }
    }
  }
  return projectDemoCalendar(library, copies, asOf);
}
