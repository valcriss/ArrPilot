export const demoFinaleTypes = ["midseason", "season", "series"] as const;
export type DemoFinaleType = (typeof demoFinaleTypes)[number];

export const demoSeasonFileStates = [
  "complete",
  "missing",
  "unconfirmed",
] as const;
export type DemoSeasonFileState = (typeof demoSeasonFileStates)[number];

export const demoCalendarMilestones = ["premiere", ...demoFinaleTypes] as const;
export type DemoCalendarMilestone = (typeof demoCalendarMilestones)[number];

export function isDemoFinaleType(value: unknown): value is DemoFinaleType {
  return demoFinaleTypes.some((type) => type === value);
}

type Episode = Readonly<{
  season: number;
  episode: number;
  hasFile: boolean;
  finaleType?: DemoFinaleType;
}>;

/** An explicit whole-season finale defines the upper bound. Only a
 * contiguous, unambiguous single-source inventory can prove completeness. */
export function projectDemoSeasonFiles(episodes: readonly Episode[]) {
  const seasons = new Map<number, Episode[]>();
  for (const episode of episodes) {
    if (episode.season < 1) continue;
    const current = seasons.get(episode.season);
    if (current) current.push(episode);
    else seasons.set(episode.season, [episode]);
  }
  const states = new Map<number, DemoSeasonFileState>();
  for (const [season, rows] of seasons) {
    const finales = rows.filter(
      ({ finaleType }) => finaleType === "season" || finaleType === "series",
    );
    if (finales.length === 0) continue;
    const positions = new Set(rows.map(({ episode }) => episode));
    const last = finales[0]?.episode;
    const completeInventory =
      finales.length === 1 &&
      last !== undefined &&
      positions.size === rows.length &&
      last === rows.length &&
      rows.every(
        ({ episode }) =>
          Number.isInteger(episode) && episode >= 1 && episode <= last,
      );
    states.set(
      season,
      !completeInventory
        ? "unconfirmed"
        : rows.every(({ hasFile }) => hasFile)
          ? "complete"
          : "missing",
    );
  }
  return states;
}
