const dayMs = 86_400_000;
const dayPattern = /^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/u;
const windowDays = 31;
const eventLimit = 12_000;
export type AgendaSubscriptionHorizon = 30 | 90 | 180 | 365;
export type AgendaSubscriptionWindow = Readonly<{ from: string; to: string }>;

export function privateAgendaSubscriptionWindows(
  from: string,
  horizon: AgendaSubscriptionHorizon,
): readonly AgendaSubscriptionWindow[] | null {
  if (!dayPattern.test(from) || ![30, 90, 180, 365].includes(horizon))
    return null;
  const start = Date.parse(from + "T00:00:00.000Z");
  const format = (at: number) => new Date(at).toISOString().slice(0, 10);
  if (!Number.isFinite(start) || format(start) !== from) return null;
  if (!dayPattern.test(format(start + (horizon - 1) * dayMs))) return null;

  const windows: AgendaSubscriptionWindow[] = [];
  for (let offset = 0; offset < horizon; offset += windowDays) {
    windows.push({
      from: format(start + offset * dayMs),
      to: format(start + (Math.min(offset + windowDays, horizon) - 1) * dayMs),
    });
  }
  return windows;
}

type Snapshot<T> = Readonly<{ rows: T; revision: string }>;
type IdentifiedEvent = Readonly<{
  identity: string;
  event: Readonly<{ kind: "episode" | "movie-release" }>;
}>;

/** Internal bounded collection. Returns no data if either binding changed,
 * a read was incomplete or the request was cancelled. No I/O of its own. */
export async function collectPrivateAgendaSubscription<
  Movies,
  Event extends IdentifiedEvent,
>(
  from: string,
  horizon: AgendaSubscriptionHorizon,
  options: Readonly<{
    signal: AbortSignal;
    readMovies: () => Promise<Snapshot<Movies> | null>;
    readWindow: (
      window: AgendaSubscriptionWindow,
      movies: Movies,
    ) => Promise<Snapshot<readonly Event[]> | null>;
    isCurrent: (sonarr: string, radarr: string) => Promise<boolean>;
  }>,
): Promise<readonly Event[] | null> {
  const windows = privateAgendaSubscriptionWindows(from, horizon);
  if (windows === null || options.signal.aborted) return null;
  try {
    const movies = await options.readMovies();
    if (movies === null) return null;
    const entries: Event[] = [];
    const identities = new Set<string>();
    let seriesRevision: string | undefined;
    for (const window of windows) {
      if (options.signal.aborted) return null;
      const snapshot = await options.readWindow(window, movies.rows);
      if (
        snapshot === null ||
        options.signal.aborted ||
        (seriesRevision !== undefined &&
          seriesRevision !== snapshot.revision) ||
        entries.length + snapshot.rows.length > eventLimit
      )
        return null;
      seriesRevision = snapshot.revision;
      if (!(await options.isCurrent(seriesRevision, movies.revision)))
        return null;
      if (options.signal.aborted) return null;
      for (const entry of snapshot.rows) {
        const key = entry.event.kind + ":" + entry.identity;
        if (identities.has(key)) return null;
        identities.add(key);
        entries.push(entry);
      }
    }
    return entries;
  } catch {
    return null;
  }
}
