import {
  demoSourceIdPattern,
  maxDemoSources,
  type DemoMoviesResult,
  type DemoSeriesResult,
  type DemoSourceResult,
} from "@arrpilot/core";

type SourceId = string;
type Source<T, K extends string> = Readonly<{
  id: SourceId;
  kind: K;
  read: (signal: AbortSignal) => Promise<T>;
}>;

type DemoSource =
  Source<DemoSeriesResult, "sonarr"> | Source<DemoMoviesResult, "radarr">;

const maxParallelReaders = 2;

async function readSource(
  source: DemoSource,
  signal: AbortSignal,
): Promise<DemoSourceResult> {
  const { id, kind } = source;
  try {
    signal.throwIfAborted();
    if (source.kind === "sonarr") {
      const library = await source.read(signal);
      signal.throwIfAborted();
      return { id, kind: source.kind, status: "available", library };
    }
    const library = await source.read(signal);
    signal.throwIfAborted();
    return { id, kind: source.kind, status: "available", library };
  } catch {
    return { id, kind, status: "unavailable" };
  }
}

/** Snapshot from trusted, separately scoped local fixtures only. Readers must
 * honor the signal. Never reuse this as an authorization filter on real data. */
export async function collectDemoLibraries(
  sources: readonly DemoSource[],
): Promise<DemoSourceResult[]> {
  if (sources.length > maxDemoSources)
    throw new Error("Too many local demo sources");
  const ordered = [...sources].sort((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const ids = new Set<string>();
  for (const { id } of ordered) {
    if (!demoSourceIdPattern.test(id) || ids.has(id))
      throw new Error("Invalid local demo source id");
    ids.add(id);
  }
  const signal = AbortSignal.timeout(3000);
  const snapshots: DemoSourceResult[] = [];
  let next = 0;
  await Promise.all(
    Array.from(
      { length: Math.min(maxParallelReaders, ordered.length) },
      async () => {
        for (;;) {
          const index = next++;
          const source = ordered[index];
          if (source === undefined) return;
          snapshots[index] = await readSource(source, signal);
        }
      },
    ),
  );
  return snapshots;
}
