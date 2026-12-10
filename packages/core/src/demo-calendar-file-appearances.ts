import type { DemoCalendar } from "./demo-calendar.js";

export type DemoCalendarFileAppearance = {
  source: string;
  kind: "episode" | "film";
  mediaId: number;
  title: string;
  season: number | null;
  episode: number | null;
  nativeEpisodeId: number | null;
};

function key(row: DemoCalendarFileAppearance) {
  return [
    row.source,
    row.kind,
    row.mediaId,
    row.season,
    row.episode,
    row.nativeEpisodeId,
  ].join(":");
}

/** Release kinds are deliberately absent from the file key: cinema and
 * digital dates from one film copy are not two file appearances. */
function inventory(calendar: DemoCalendar) {
  const available = new Set(
    calendar.sources
      .filter(({ status }) => status === "available")
      .map(({ id }) => id),
  );
  const files = new Map<
    string,
    { row: DemoCalendarFileAppearance; hasFile: boolean } | null
  >();
  for (const event of calendar.events) {
    for (const {
      source,
      mediaId,
      title,
      hasFile,
      nativeEpisodeId,
    } of event.copies) {
      if (
        !available.has(source) ||
        (event.kind === "broadcast" && nativeEpisodeId === undefined)
      )
        continue;
      const row = {
        source,
        mediaId,
        title,
        season: event.season,
        episode: event.episode,
        kind: event.kind === "broadcast" ? "episode" : "film",
        nativeEpisodeId: nativeEpisodeId ?? null,
      } satisfies DemoCalendarFileAppearance;
      const id = key(row);
      const old = files.get(id);
      if (old === null) continue;
      if (old === undefined) files.set(id, { row, hasFile });
      else if (old.hasFile !== hasFile || old.row.title !== title)
        files.set(id, null);
    }
  }
  return files;
}

/** Only an absent-to-present edge across consecutive complete reads. */
export function detectDemoCalendarFiles(
  previous: DemoCalendar,
  current: DemoCalendar,
) {
  const before = inventory(previous);
  return [...inventory(current)]
    .flatMap(([id, next]) =>
      next?.hasFile === true && before.get(id)?.hasFile === false
        ? [next.row]
        : [],
    )
    .sort((left, right) => key(left).localeCompare(key(right), "en"));
}

export function shownDemoCalendarFiles(
  reported: readonly DemoCalendarFileAppearance[],
  selection: DemoCalendar,
) {
  const current = inventory(selection);
  return reported.filter((row) => {
    const item = current.get(key(row));
    return item?.hasFile === true && item.row.title === row.title;
  });
}
