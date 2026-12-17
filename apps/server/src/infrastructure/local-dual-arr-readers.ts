import {
  isolatedReleaseLookup,
  isolatedReleaseTarget,
  type IsolatedReleaseLookup,
  type IsolatedReleaseTarget,
} from "../application/isolated-arr-release-projection.js";
import { requireLocalArrProbe } from "../application/local-arr-source-diagnostics.js";
import { projectDemoArrQueue } from "../application/demo-arr-queue.js";
import type { LocalDualArrAdmission } from "../application/local-dual-arr-library.js";
import { projectDemoSonarrEpisodes } from "../application/demo-sonarr-episodes.js";
import { projectDemoRadarrWorks } from "../application/demo-work-projection.js";
import {
  createLocalArrQueueFixture,
  createLocalArrReadFixture,
  createLocalArrReleaseFixture,
  createLocalArrNativeHistoryFixture,
  createLocalArrRequestHistoryProof,
  createLocalSonarrEpisodeFixture,
  type LocalArrOptions,
} from "./local-arr-read-fixture.js";
import { createLocalArrStatusFixture } from "./local-arr-status-fixture.js";
import { createLocalSonarrSeriesReader } from "./local-sonarr-series-reader.js";

type FixtureConnection = LocalArrOptions & {
  id: string;
  pinnedVersion: string;
};

async function requirePermission(permit: LocalDualArrAdmission) {
  permit.signal.throwIfAborted();
  if (!(await permit.canContinue()))
    throw new Error("Isolated Arr source unavailable");
  permit.signal.throwIfAborted();
}

async function observeQueue(
  read: (signal: AbortSignal) => Promise<ReadonlySet<string>>,
  permit: LocalDualArrAdmission,
) {
  await requirePermission(permit);
  try {
    return await read(permit.signal);
  } catch {
    // Unobserved queue is not proof of no transfers.
    return undefined;
  }
}

function addQueueEvidence(
  seriesId: number,
  episodes: NonNullable<ReturnType<typeof projectDemoSonarrEpisodes>>,
  queue: ReadonlySet<string> | undefined,
) {
  return episodes.map((row) => ({
    ...row,
    inProgress: queue?.has(seriesId + ":" + row.nativeId) ?? false,
  }));
}

/** Fixed GET-only adapters for separately configured local compatibility
 * processes. No runtime exposure or dependency from the production server. */
export function createLocalDualArrReaders({
  sonarr,
  radarr,
}: {
  sonarr: FixtureConnection;
  radarr: FixtureConnection;
}) {
  if (
    sonarr.port === radarr.port ||
    ![sonarr, radarr].every(({ pinnedVersion }) =>
      /^(?:\d{1,5}\.){3}\d{1,5}$/u.test(pinnedVersion),
    )
  ) {
    throw new Error("Invalid isolated dual Arr connection");
  }
  const sonarrProbe = createLocalArrStatusFixture("Sonarr", sonarr);
  const radarrProbe = createLocalArrStatusFixture("Radarr", radarr);
  const readSeries = createLocalSonarrSeriesReader(sonarr);
  const readFilms = createLocalArrReadFixture(
    "Radarr",
    (value) => projectDemoRadarrWorks(radarr.id, value),
    radarr,
  );
  const sonarrQueue = createLocalArrQueueFixture(
    "Sonarr",
    (value) => projectDemoArrQueue("sonarr", value),
    sonarr,
  );
  const radarrQueue = createLocalArrQueueFixture(
    "Radarr",
    (value) => projectDemoArrQueue("radarr", value),
    radarr,
  );
  const sonarrVersion = sonarr.pinnedVersion;
  const radarrVersion = radarr.pinnedVersion;
  const baseEpisodeOptions = { ...sonarr };
  const requireVersion = async (
    permit: LocalDualArrAdmission,
    probe: typeof sonarrProbe,
    expected: string,
  ) => {
    await requirePermission(permit);
    const status = await probe(permit.signal);
    const observed = requireLocalArrProbe(status, expected);
    await requirePermission(permit);
    return observed;
  };

  const unavailable = () => new Error("Isolated release target unavailable");
  async function resolveReleaseTarget(
    target: IsolatedReleaseLookup,
    permit: LocalDualArrAdmission,
  ): Promise<IsolatedReleaseTarget> {
    const selected = isolatedReleaseLookup.parse(target);
    const isEpisode = selected.kind === "episode";
    await requireVersion(
      permit,
      isEpisode ? sonarrProbe : radarrProbe,
      isEpisode ? sonarrVersion : radarrVersion,
    );
    await requirePermission(permit);
    if (selected.kind === "episode") {
      const { series } = await readSeries(permit.signal);
      if (!series.some(({ id }) => id === selected.seriesId))
        throw unavailable();
      await requirePermission(permit);
      const episodes = await createLocalSonarrEpisodeFixture(
        selected.seriesId,
        (value) => projectDemoSonarrEpisodes(selected.seriesId, value),
        sonarr,
      )(permit.signal);
      const hit = episodes.find(
        ({ season, episode }) =>
          season === selected.seasonNumber &&
          episode === selected.episodeNumber,
      );
      if (
        !hit ||
        (selected.episodeId !== undefined &&
          selected.episodeId !== hit.nativeId)
      )
        throw unavailable();
      await requirePermission(permit);
      return isolatedReleaseTarget.parse({
        ...selected,
        episodeId: hit.nativeId,
      });
    }
    const { copies } = await readFilms(permit.signal);
    const matches = copies.filter(({ media }) => media.id === selected.movieId);
    const found = matches[0]?.canonicalId;
    if (
      matches.length !== 1 ||
      found === undefined ||
      (selected.tmdbId !== undefined && selected.tmdbId !== found)
    )
      throw unavailable();
    await requirePermission(permit);
    return isolatedReleaseTarget.parse({ ...selected, tmdbId: found });
  }

  async function readReleases(
    target: IsolatedReleaseLookup,
    permit: LocalDualArrAdmission,
  ) {
    const exact = await resolveReleaseTarget(target, permit);
    const result = await createLocalArrReleaseFixture(
      exact,
      exact.kind === "episode" ? sonarr : radarr,
    )(permit.signal);
    // Supplying the exact identity makes the second read reject replacements.
    await resolveReleaseTarget(exact, permit);
    return result;
  }
  return {
    readReleases,
    async readNativeHistory(
      target: IsolatedReleaseLookup,
      permit: LocalDualArrAdmission,
    ) {
      const exact = await resolveReleaseTarget(target, permit);
      const result = await createLocalArrNativeHistoryFixture(
        exact.kind === "episode"
          ? {
              kind: "episode",
              seriesId: exact.seriesId,
              episodeId: exact.episodeId,
            }
          : { kind: "film", movieId: exact.movieId },
        exact.kind === "episode" ? sonarr : radarr,
      )(permit.signal);
      await resolveReleaseTarget(exact, permit);
      return result;
    },
    async readReceiptHistory(
      target: IsolatedReleaseLookup,
      downloadId: string,
      permit: LocalDualArrAdmission,
    ) {
      const exact = await resolveReleaseTarget(target, permit);
      const source = exact.kind === "episode" ? sonarr : radarr;
      const result = await createLocalArrRequestHistoryProof(
        {
          source: source.id,
          target:
            exact.kind === "episode"
              ? {
                  kind: "episode",
                  seriesId: exact.seriesId,
                  episodeId: exact.episodeId,
                }
              : { kind: "film", movieId: exact.movieId },
          downloadId,
        },
        source.id,
        source,
      )(permit.signal);
      await resolveReleaseTarget(exact, permit);
      return result;
    },
    resolveReleaseTarget,
    sonarr: {
      id: sonarr.id,
      async read(permit: LocalDualArrAdmission) {
        const observedVersion = await requireVersion(
          permit,
          sonarrProbe,
          sonarrVersion,
        );
        const catalogue = await readSeries(permit.signal);
        const queue = await observeQueue(sonarrQueue, permit);
        const observations = new Map<
          number,
          ReturnType<typeof addQueueEvidence>
        >();
        for (const { id } of catalogue.series) {
          try {
            await requirePermission(permit);
            const read = createLocalSonarrEpisodeFixture(
              id,
              (value) => projectDemoSonarrEpisodes(id, value),
              baseEpisodeOptions,
            );
            observations.set(
              id,
              addQueueEvidence(id, await read(permit.signal), queue),
            );
          } catch {
            // Omit unavailable evidence, never turn it into zero episodes.
            if (permit.signal.aborted) break;
          }
        }
        return {
          catalogue,
          observedVersion,
          queue:
            queue === undefined
              ? ("unavailable" as const)
              : ("observed" as const),
          episodes: observations,
        };
      },
    },
    radarr: {
      id: radarr.id,
      async read(permit: LocalDualArrAdmission) {
        const observedVersion = await requireVersion(
          permit,
          radarrProbe,
          radarrVersion,
        );
        const { catalogue, copies } = await readFilms(permit.signal);
        const queue = await observeQueue(radarrQueue, permit);
        return {
          catalogue,
          observedVersion,
          queue:
            queue === undefined
              ? ("unavailable" as const)
              : ("observed" as const),
          films: new Map(
            copies
              .filter((copy) => copy.kind === "radarr")
              .map(({ media, releaseEvidence }) => [
                media.id,
                {
                  ...releaseEvidence,
                  inProgress: queue?.has(String(media.id)) ?? false,
                },
              ]),
          ),
        };
      },
    },
  };
}
