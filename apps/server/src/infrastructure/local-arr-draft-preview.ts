import { createHash } from "node:crypto";
import { createIsolatedArrDraftLibrary } from "../application/isolated-arr-draft-library.js";
import {
  requireLocalArrFixtureOptions,
  type LocalArrOptions,
} from "./local-arr-read-fixture.js";
import { createLocalArrStatusFixture } from "./local-arr-status-fixture.js";
import { createLocalRadarrMoviesReader } from "./local-radarr-movies-reader.js";
import { createLocalSonarrSeriesReader } from "./local-sonarr-series-reader.js";

type Kind = "sonarr" | "radarr";
type Binding = Readonly<{
  id: string;
  kind: Kind;
  baseUrl: string;
  revision: string;
}>;

type Permit = Readonly<{
  signal: AbortSignal;
  canContinue: () => Promise<boolean>;
}>;

/**
 * Test-harness composition only. Connection settings and key are provided
 * by an already-started disposable source, never by a Web or MCP request.
 */
export function createLocalArrDraftPreview({
  kind,
  sourceId,
  draftId,
  connection,
  pinnedVersion,
  readBinding,
}: {
  kind: Kind;
  sourceId: string;
  draftId: string;
  connection: LocalArrOptions;
  pinnedVersion: string;
  readBinding: (
    actorId: string,
    id: string,
    approvedUrl: string,
    keyDigest: Uint8Array,
  ) => Promise<Binding | null>;
}) {
  if (
    (kind !== "sonarr" && kind !== "radarr") ||
    !/^(?:[0-9]{1,5}[.]){3}[0-9]{1,5}$/u.test(pinnedVersion)
  )
    throw new Error("Invalid isolated Arr draft source");
  const product = kind === "sonarr" ? "Sonarr" : "Radarr";
  const config = requireLocalArrFixtureOptions(product, connection);
  const expectedBaseUrl =
    "http://127.0.0.1:" + config.port + (config.basePath || "/");
  const digest = createHash("sha256").update(config.key, "ascii").digest();
  const status = createLocalArrStatusFixture(product, config);
  const readSeries =
    kind === "sonarr" ? createLocalSonarrSeriesReader(config) : null;
  const readMovies =
    kind === "radarr" ? createLocalRadarrMoviesReader(config) : null;

  async function probe({ signal, canContinue }: Permit) {
    if (!(await canContinue()) || signal.aborted) return false;
    const observed = await status(signal);
    return (
      observed.state === "reachable" &&
      observed.version === pinnedVersion &&
      !signal.aborted &&
      (await canContinue()) &&
      !signal.aborted
    );
  }

  return createIsolatedArrDraftLibrary({
    fixture: {
      draftId,
      sourceId,
      kind,
      expectedBaseUrl,
      probe,
      async read(permit) {
        if (!(await probe(permit))) return null;
        if (readSeries)
          return {
            sources: [
              {
                id: sourceId,
                kind: "sonarr",
                status: "available",
                library: await readSeries(permit.signal),
              },
            ],
          };
        return readMovies === null
          ? null
          : {
              sources: [
                {
                  id: sourceId,
                  kind: "radarr",
                  status: "available",
                  library: await readMovies(permit.signal),
                },
              ],
            };
      },
    },
    readAdminDraft: (actor, id) =>
      readBinding(actor, id, expectedBaseUrl, digest),
  });
}
