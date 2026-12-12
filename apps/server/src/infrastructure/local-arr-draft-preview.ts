import type { DemoLibraryResult } from "@arrpilot/core";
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

type ReadBinding = (
  actorId: string,
  id: string,
  approvedUrl: string,
  keyDigest: Uint8Array,
) => Promise<Binding | null>;

type AvailableSource = Extract<
  DemoLibraryResult["sources"][number],
  { status: "available" }
>;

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
  readBinding: ReadBinding;
}) {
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

  return createBoundLocalArrFixturePreview({
    kind,
    sourceId,
    draftId,
    expectedBaseUrl,
    digest,
    pinnedVersion,
    readBinding,
    readStatus: ({ signal }) => status(signal),
    readCatalogue: async ({ signal }) =>
      readSeries
        ? { kind: "sonarr", library: await readSeries(signal) }
        : readMovies
          ? { kind: "radarr", library: await readMovies(signal) }
          : null,
  });
}

/** Internal composition for an already-approved disposable source.
 * The runner owns both readers and the exact saved binding. */
export function createBoundLocalArrFixturePreview({
  kind,
  sourceId,
  draftId,
  expectedBaseUrl,
  digest,
  pinnedVersion,
  readBinding,
  readStatus,
  readCatalogue,
}: {
  kind: Kind;
  sourceId: string;
  draftId: string;
  expectedBaseUrl: string;
  digest: Uint8Array;
  pinnedVersion: string;
  readBinding: ReadBinding;
  readStatus: (permit: Permit) => Promise<{ state: string; version?: string }>;
  readCatalogue: (
    permit: Permit,
  ) => Promise<
    | Omit<Extract<AvailableSource, { kind: "sonarr" }>, "id" | "status">
    | Omit<Extract<AvailableSource, { kind: "radarr" }>, "id" | "status">
    | null
  >;
}) {
  if (
    (kind !== "sonarr" && kind !== "radarr") ||
    !/^(?:[0-9]{1,5}[.]){3}[0-9]{1,5}$/u.test(pinnedVersion) ||
    digest.byteLength !== 32
  )
    throw new Error("Invalid isolated Arr draft source");

  async function probe(permit: Permit) {
    const { signal, canContinue } = permit;
    if (!(await canContinue()) || signal.aborted) return false;
    const observed = await readStatus(permit);
    return (
      observed.state === "reachable" &&
      observed.version === pinnedVersion &&
      !signal.aborted &&
      (await canContinue()) &&
      !signal.aborted
    );
  }

  async function readFixture(
    permit: Permit,
  ): Promise<DemoLibraryResult | null> {
    if (!(await probe(permit))) return null;
    const catalogue = await readCatalogue(permit);
    return catalogue?.kind === kind &&
      !permit.signal.aborted &&
      (await permit.canContinue()) &&
      !permit.signal.aborted
      ? { sources: [{ id: sourceId, status: "available", ...catalogue }] }
      : null;
  }
  const readAdminDraft = (actor: string, id: string) =>
    readBinding(actor, id, expectedBaseUrl, digest);
  const preview = createIsolatedArrDraftLibrary({
    fixture: {
      draftId,
      sourceId,
      kind,
      expectedBaseUrl,
      probe,
      read: readFixture,
    },
    readAdminDraft,
  });
  return {
    validate: preview.validate,
    read: preview.read,
    // These callbacks are only for the fixture composition. Transports use
    // redacted preview and publication states, never the binding.
    publication: {
      readFixture,
      readBinding: async (owner: string) => {
        const row = await readAdminDraft(owner, draftId);
        return row?.id === draftId &&
          row.kind === kind &&
          row.baseUrl === expectedBaseUrl
          ? row.revision
          : null;
      },
      readValidatedBinding: (owner: string) =>
        preview.readValidatedBinding(owner, draftId),
    },
  };
}
