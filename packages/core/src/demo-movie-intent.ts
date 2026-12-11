const intentFlags = {
  "monitor-and-search": { monitored: true, initialSearch: true },
  "manual-later": { monitored: true, initialSearch: false },
  "monitor-only": { monitored: true, initialSearch: false },
  unmonitored: { monitored: false, initialSearch: false },
} as const;

export type DemoMovieIntent = keyof typeof intentFlags;
export const demoMovieIntents = [
  "monitor-and-search",
  "manual-later",
  "monitor-only",
  "unmonitored",
] as const satisfies readonly DemoMovieIntent[];

/** A description of a fictional scenario, not an instruction to an Arr instance. */
export function describeDemoMovieIntent(mode: DemoMovieIntent | undefined) {
  return mode === undefined ? null : { mode, ...intentFlags[mode] };
}
