import {
  isProductionNativeReleaseGroupAuthority,
  productionNativeReleaseGroupContext,
  type NativeReleaseGroupSelection,
} from "@arrpilot/database";
import {
  nativeCommandAccess,
  nativeCommandBinding,
  type NativeCommandAuthority,
  type NativeCommandStore,
} from "./native-command-access.js";
import { customPreferenceReadArgs } from "./custom-web-action-policy.js";
import { customCommandWebProof } from "./custom-web-action-policy.js";
import { createPrivateLookupPages } from "./private-lookup-pagination.js";
import {
  privateGroupedCalendarInput,
  projectPrivateGroupedCalendar,
  type SelectedGroupedCalendarObservation,
} from "./private-grouped-calendar.js";
import {
  privateDownloadDiagnosticsInput,
  projectPrivateDownloadDiagnostics,
} from "./private-download-diagnostics.js";
import {
  privateMonitoringSummaryInput,
  privateMonitoringSummaryOutput,
  projectPrivateMonitoringSummary,
  collectPrivateMonitoringCandidates,
  applyPrivateMonitoringPreferences,
  type PrivateMonitoringEpisodeSample,
} from "./private-monitoring-summary.js";
import { privateRadarrCollectionsInput } from "./private-radarr-collections.js";
import { privateSonarrSeriesPreparationInput } from "./private-sonarr-series-preparation.js";
import {
  privateSonarrLookupInput,
  type PrivateSonarrLookupOutput,
} from "./private-sonarr-title-lookup.js";
import { privateRadarrMoviePreparationInput } from "./private-radarr-movie-preparation.js";
import {
  privateRadarrLookupInput,
  type PrivateRadarrLookupOutput,
} from "./private-radarr-title-lookup.js";
import { privateQualityProfileInput } from "./private-arr-quality-profile.js";
import {
  privateWantedInput,
  privateWantedOutput,
  wantedQueueCoverage,
  attachPrivateWantedTriage,
  attachPrivateWantedSourceSummary,
  attachPrivateWantedSelection,
  otherWantedSourceBuckets,
  type PrivateWantedOutput,
} from "./private-arr-wanted.js";
import {
  createTargetedSearchPlans,
  wantedTargetKey,
  type SearchPersonalExclusion,
} from "./private-targeted-search-plan.js";
import type { NativeReleaseGrabIdentity } from "./private-release-grab-material.js";
import { createPreparedDuplicateReader } from "./private-arr-release-duplicate.js";
import {
  acquirePrivateReleaseSearch,
  acquirePrivateReleaseGrab,
  createPrivateReleasePages,
  privateReleaseSearchInput,
  privateReleasePageOutput,
  matchesPrivateReleasePage,
  privateReleaseSearchTimeoutMs,
  compareCurrentFile,
  type PrivateFileComparison,
} from "./private-arr-release-search.js";
import { createQueueComparison } from "./private-arr-queue-comparison.js";
import { createPrivateTransferLinker } from "./private-arr-transfer-links.js";
import {
  privateMediaEvidenceInput,
  privateMediaEvidenceOutput,
} from "./private-arr-media-evidence.js";
import { privateHistoryInput } from "./private-arr-history.js";
import {
  privateQueueInput,
  privateQueuePairInput,
  privateQueueOutput,
  projectPrivateQueuePair,
} from "./private-arr-queue.js";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { acquireStartupDatabase } from "@arrpilot/database";
import type { z } from "zod";
import {
  assessFixtureRegistration,
  type fixtureCandidateIdentity,
} from "./fixture-addition-registration.js";
import type { fixtureTitleSearchInput } from "./fixture-title-discovery-preview.js";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { summarizePrivateSonarrSeasons } from "./private-sonarr-season-coverage.js";
import {
  privatePersonalCalendarInput,
  projectPrivatePersonalCalendar,
  type PersonalCalendarManifest,
} from "./private-personal-calendar.js";
import {
  privateMixedAgendaInput,
  privateMixedAgendaExportEntries,
  projectPrivateMixedAgenda,
} from "./private-mixed-agenda.js";
import {
  privateWebRadarrPageInput,
  projectPrivateCataloguePage,
} from "./local-mcp-private-catalogue-page.js";
import { serializePrivateMixedAgendaIcs } from "./private-mixed-agenda-ics.js";
import {
  collectPrivateAgendaSubscription,
  type AgendaSubscriptionHorizon,
} from "./private-agenda-subscription.js";
import { privateSonarrCalendarWindow } from "./private-sonarr-calendar.js";
import { isPrivateSonarrSeriesId } from "./private-sonarr-episodes.js";
import { createProductionPrivateHttpArrReadChannel } from "../network/production-private-http-arr-read-channel.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedArrFixtureCatalogue,
  createVerifiedPrivateWebCatalogue,
  createVerifiedRadarrStreamProbe,
  createVerifiedArrFixtureReferences,
  createVerifiedArrFixtureRegistration,
  createVerifiedArrFixturePresence,
  createVerifiedArrStatus,
  createVerifiedPrivateCatalogueRows,
  createVerifiedPrivateSonarrEpisodeReader,
  createVerifiedPrivateSonarrMonitoringSampleReader,
  createVerifiedPrivateSonarrCalendarReader,
  createVerifiedPrivateQueueReader,
  createVerifiedPrivateHistoryReader,
  createVerifiedPrivateWantedReader,
  createVerifiedPrivateQualityProfileReader,
  createVerifiedPrivateQualityAssessmentReader,
  createVerifiedRelatedHistoryReader,
  createVerifiedPrivateMediaEvidenceReader,
  createVerifiedPrivateReleaseTargetReader,
  createVerifiedPrivateCurrentFileReader,
  createVerifiedPrivateReleaseReader,
  createVerifiedPrivateRadarrLookupReader,
  createVerifiedLookupPresenceReader,
  createVerifiedPrivateRadarrCollectionsReader,
  createVerifiedPrivateSonarrLookupReader,
  createVerifiedRadarrMoviePreparationReader,
  createVerifiedSonarrSeriesPreparationReader,
  type VerifiedArrConnect,
} from "./verified-arr-status.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readPrivateArrDraftBinding" | "readApprovedArrDraftKey"
> &
  Partial<
    Pick<
      Extract<
        Awaited<ReturnType<typeof acquireStartupDatabase>>,
        { status: "verified" }
      >,
      | "runArrCommandLedger"
      | "runPersonalMediaPreference"
      | "runProductionNativeCommandLedger"
      | "readProductionNativeCommandBinding"
      | "readProductionNativeCommandKey"
    >
  > &
  NativeCommandStore;

type Permission = Readonly<{
  customRead?: Parameters<Store["readPrivateArrDraftBinding"]>[5];
  productionCommandAuthority?: NativeCommandAuthority;
  productionGroupGoals?: true;
  productionSeriesAggregateGoalSchedules?: true;
  productionSeriesAggregateGoals?: true;
  productionSeriesGoals?: true;
  productionNamedFilmGoals?: true;
  productionNamedGoalSchedules?: true;
  signal: AbortSignal;
  selectionScope?: string;
  includeLibraryMetadata?: true;
  planPreferences?: true;
  planWriteEpoch?: string;
  targetedExecutionReview?: true;
  stillSignedIn: () => Promise<boolean>;
}>;

type PrivateReadOptions = {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: VerifiedArrConnect;
  productionPlainHttpRead?: true;
};

type ReadOptions = Parameters<typeof createVerifiedArrStatus>[0];
type ReadInput = Parameters<ReturnType<typeof createVerifiedArrStatus>>[0];
type ReadAdmission = NonNullable<
  Parameters<ReturnType<typeof createVerifiedArrStatus>>[1]
>;

/** Keep each group of observations on one exact stored draft revision. */
export function createPrivateRead({
  approval,
  store,
  openEnvelope,
  connect = createLocalVerifiedArrChannel(),
  productionPlainHttpRead,
}: PrivateReadOptions) {
  return async <T>(
    actor: string,
    draftId: string,
    permission: Permission,
    observe: (
      options: ReadOptions,
      input: ReadInput,
      permit: ReadAdmission,
      revision: string,
    ) => Promise<T | null>,
    budget:
      | "standard"
      | "interactive-release"
      | "interactive-metadata"
      | "interactive-preparation" = "standard",
  ) => {
    const selected = approval.find(draftId);
    const native = permission.productionCommandAuthority;
    const access = nativeCommandAccess(store, native);
    const nativeBinding = access?.identity;
    if (
      native !== undefined &&
      (!nativeBinding ||
        nativeBinding.actor !== actor ||
        nativeBinding.source !== draftId ||
        permission.customRead ||
        !selected ||
        selected.allowPlainHttp === true ||
        !selected.baseUrl.startsWith("https://") ||
        !access?.hasBinding ||
        !access.hasKey)
    )
      return { state: "not-approved" } as const;
    if (selected === null) return { state: "not-approved" } as const;
    const deadline = AbortSignal.timeout(
      budget === "interactive-release"
        ? privateReleaseSearchTimeoutMs
        : budget === "interactive-metadata"
          ? 12000
          : budget === "interactive-preparation"
            ? 25000
            : 6000,
    );
    const signal = AbortSignal.any([permission.signal, deadline]);
    const digest = Buffer.from(selected.keySha256, "hex");
    try {
      const binding = () =>
        nativeBinding && access
          ? access.binding(
              actor,
              draftId,
              selected.baseUrl,
              selected.address,
              digest,
              nativeBinding.operation,
              openEnvelope,
            )
          : store.readPrivateArrDraftBinding(
              actor,
              draftId,
              selected.baseUrl,
              digest,
              openEnvelope,
              ...(permission.customRead
                ? ([permission.customRead] as const)
                : []),
            );
      const snapshot = await binding();
      if (snapshot === null) return { state: "draft-changed" } as const;
      const stillAuthorized = async () =>
        !permission.signal.aborted &&
        (await permission.stillSignedIn()) &&
        (await binding())?.revision === snapshot.revision &&
        !permission.signal.aborted;
      const permit = {
        signal,
        async canContinue() {
          return (
            !signal.aborted && (await stillAuthorized()) && !signal.aborted
          );
        },
      };
      if (!(await stillAuthorized()))
        return { state: "draft-changed" } as const;
      if (deadline.aborted) return { state: "unavailable" } as const;
      const plain =
        productionPlainHttpRead === true && selected.allowPlainHttp === true;
      const options = {
        admit: approval.admit,
        connect: plain ? createProductionPrivateHttpArrReadChannel() : connect,
        ...(plain ? { productionPlainHttpRead: true as const } : {}),
        readKey: (id: string, readSignal: AbortSignal) =>
          id !== draftId || readSignal.aborted
            ? Promise.resolve(null)
            : nativeBinding && access
              ? access.key(
                  actor,
                  draftId,
                  selected.baseUrl,
                  selected.address,
                  digest,
                  nativeBinding.operation,
                  openEnvelope,
                  snapshot.revision,
                  nativeBinding.activationId,
                  nativeBinding.writeEpoch,
                )
              : store.readApprovedArrDraftKey(
                  actor,
                  draftId,
                  selected.baseUrl,
                  digest,
                  openEnvelope,
                  snapshot.revision,
                  ...(permission.customRead
                    ? ([permission.customRead] as const)
                    : []),
                ),
      };
      const input = {
        kind:
          snapshot.kind === "sonarr"
            ? ("Sonarr" as const)
            : ("Radarr" as const),
        instanceId: draftId,
        storedBaseUrl: snapshot.baseUrl,
        addresses: [selected.address],
      };
      const value = await observe(options, input, permit, snapshot.revision);
      if (!(await stillAuthorized()))
        return { state: "draft-changed" } as const;
      // A transport budget expiring on an unchanged, authorized draft is
      // an unavailable read, not a stale approval. Never return late data.
      if (deadline.aborted) return { state: "unavailable" } as const;
      return value === null
        ? ({ state: "unavailable" } as const)
        : ({ state: "available", value } as const);
    } catch {
      return { state: "unavailable" } as const;
    } finally {
      digest.fill(0);
    }
  };
}

/** Read-only, live inspection of an exact approved and still-disabled draft. */
export function createPrivateArrDraftInspection(
  options: PrivateReadOptions,
  contract: "fixture" | "private-web" = "fixture",
  optionsForPagedCatalogue: {
    streamRadarr?: boolean;
    queueComparisonClock?: () => number;
    /** Internal opt-in, not provided by a Web or MCP request. */
    releaseGrabStaging?: boolean;
    releaseGroupOnly?: true;
  } = {},
) {
  const withDraft = createPrivateRead(options);
  const proofKey = randomBytes(32);
  const releasePages = createPrivateReleasePages(
    undefined,
    undefined,
    optionsForPagedCatalogue.releaseGroupOnly === true,
  );
  const sonarrLookupPages = createPrivateLookupPages<
    Extract<
      PrivateSonarrLookupOutput,
      { state: "observed" }
    >["candidates"][number],
    Extract<PrivateSonarrLookupOutput, { state: "observed" }>
  >();
  const radarrLookupPages = createPrivateLookupPages<
    Extract<
      PrivateRadarrLookupOutput,
      { state: "observed" }
    >["candidates"][number],
    Extract<PrivateRadarrLookupOutput, { state: "observed" }>
  >();
  const targetedSearchPlans = createTargetedSearchPlans();
  const queueComparison = createQueueComparison(
    optionsForPagedCatalogue.queueComparisonClock,
  );
  const proofLifetimeMs = 5 * 60_000;
  function sign(
    actor: string,
    draftId: string,
    revision: string,
    issued: number,
  ) {
    return createHmac("sha256", proofKey)
      .update(JSON.stringify([actor, draftId, revision, issued]))
      .digest();
  }

  function signEpisodeSelection(
    actor: string,
    draftId: string,
    revision: string,
    seriesId: number,
    scope: string,
    issued: number,
  ) {
    return createHmac("sha256", proofKey)
      .update(
        JSON.stringify([
          "sonarr-episodes-v1",
          actor,
          draftId,
          revision,
          seriesId,
          scope,
          issued,
        ]),
      )
      .digest();
  }

  // Only public, fixed categories; never reflect peer, credentials, URL,
  // upstream response body, or an exception through a diagnostic.
  function statusFailure(state: string) {
    switch (state) {
      case "auth-rejected":
      case "key-unavailable":
        return "credentials" as const;
      case "unexpected-service":
        return "unexpected-service" as const;
      case "timeout":
        return "timeout" as const;
      case "peer-denied":
      case "target-denied":
      case "unavailable":
        return "connection-unverified" as const;
      default:
        return null;
    }
  }

  async function inspect(
    actor: string,
    draftId: string,
    permission: Permission,
    expectedKind?: "Sonarr" | "Radarr",
  ) {
    const scope = permission.selectionScope;
    const result = await withDraft(
      actor,
      draftId,
      permission,
      async (read, input, permit, revision) => {
        if (expectedKind !== undefined && input.kind !== expectedKind)
          return null;
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") {
          const reason = statusFailure(status.state);
          return contract === "private-web" && reason !== null
            ? { reason }
            : null;
        }
        const catalogue = await (async () => {
          if (contract !== "private-web")
            return createVerifiedArrFixtureCatalogue(read)(input, permit);
          if (!optionsForPagedCatalogue.streamRadarr || input.kind !== "Radarr")
            return createVerifiedPrivateWebCatalogue(
              read,
              permission.includeLibraryMetadata === true,
            )(input, permit);
          // Only a paged consumer may select this once for a verified private
          // source. Never retry a rejected stream using the buffered reader.
          const streamed = await createVerifiedRadarrStreamProbe(
            read,
            permission.includeLibraryMetadata === true,
          )(input, permit);
          return streamed.state === "movies-streamed"
            ? ({
                kind: "radarr",
                library: { movies: streamed.movies },
              } as const)
            : null;
        })();
        if (catalogue && "state" in catalogue)
          return { reason: catalogue.state };
        if (catalogue === null)
          return contract === "private-web"
            ? { reason: "catalogue-unreadable" as const }
            : null;
        const issued = Date.now();
        return {
          version: status.version,
          ...catalogue,
          ...(contract === "private-web" && catalogue.kind === "sonarr" && scope
            ? {
                episodeSelections: Object.fromEntries(
                  catalogue.library.series
                    .filter(({ id }) => isPrivateSonarrSeriesId(id))
                    .map(({ id }) => [
                      id,
                      issued +
                        "." +
                        signEpisodeSelection(
                          actor,
                          draftId,
                          revision,
                          id,
                          scope,
                          issued,
                        ).toString("hex"),
                    ]),
                ),
              }
            : {}),
          ...(contract === "private-web"
            ? {
                observation:
                  issued +
                  "." +
                  sign(actor, draftId, revision, issued).toString("hex"),
              }
            : {}),
        };
      },
    );
    if (result.state !== "available") return result;
    return result.value.reason !== undefined
      ? { state: "unavailable" as const, reason: result.value.reason }
      : { state: result.state, ...result.value };
  }

  // This checks the exact stored draft revision again without dialing Arr
  // or reading the catalogue. The proof never goes in the exported file.
  async function reviewObservations(
    actor: string,
    entries: readonly { draftId: string; observation: string }[],
    permission: Permission,
  ) {
    if (
      contract !== "private-web" ||
      entries.length < 1 ||
      entries.length > 4 ||
      new Set(entries.map(({ draftId }) => draftId)).size !== entries.length
    )
      return false;
    for (const { draftId, observation } of entries) {
      const match = /^(\d{13})[.]([a-f0-9]{64})$/u.exec(observation);
      if (match === null) return false;
      const issued = Number(match[1]);
      const age = Date.now() - issued;
      if (age < 0 || age >= proofLifetimeMs) return false;
      const supplied = Buffer.from(match[2]!, "hex");
      const checked = await withDraft(
        actor,
        draftId,
        permission,
        async (_read, _input, _permit, revision) =>
          timingSafeEqual(supplied, sign(actor, draftId, revision, issued))
            ? true
            : null,
      );
      if (
        checked.state !== "available" ||
        Date.now() - issued >= proofLifetimeMs
      )
        return false;
    }
    return !permission.signal.aborted && (await permission.stillSignedIn());
  }
  async function inspectSonarrEpisodes(
    actor: string,
    draftId: string,
    seriesId: number,
    selection: string,
    permission: Permission,
    includeFileDetails = false,
  ) {
    const scope = permission.selectionScope;
    const match = /^(\d{13})[.]([a-f0-9]{64})$/u.exec(selection);
    if (
      contract !== "private-web" ||
      !scope ||
      !isPrivateSonarrSeriesId(seriesId) ||
      !match
    )
      return { state: "selection-invalid" } as const;
    const issued = Number(match[1]);
    const fresh = () => {
      const age = Date.now() - issued;
      return age >= 0 && age < proofLifetimeMs;
    };
    if (!fresh()) return { state: "selection-invalid" } as const;
    const supplied = Buffer.from(match[2]!, "hex");
    const result = await withDraft(
      actor,
      draftId,
      permission,
      async (read, input, permit, revision) => {
        if (
          input.kind !== "Sonarr" ||
          !fresh() ||
          !timingSafeEqual(
            supplied,
            signEpisodeSelection(
              actor,
              draftId,
              revision,
              seriesId,
              scope,
              issued,
            ),
          )
        )
          return { state: "selection-invalid" } as const;
        const episodes = await createVerifiedPrivateSonarrEpisodeReader(read)(
          input,
          {
            signal: permit.signal,
            canContinue: async () =>
              fresh() && (await permit.canContinue()) && fresh(),
          },
          seriesId,
          includeFileDetails,
        );
        if (!fresh()) return { state: "selection-invalid" } as const;
        if (episodes === null) return null;
        const observedAt = Date.now();
        return {
          state: "available",
          episodes,
          observedAt,
          seasonCoverage: summarizePrivateSonarrSeasons(episodes, observedAt),
        } as const;
      },
    );
    return result.state === "available" ? result.value : result;
  }

  async function inspectMonitoringSummary(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const checked = privateMonitoringSummaryInput.safeParse(request);
    if (contract !== "private-web" || !checked.success) return null;
    const q = checked.data;
    const result = await withDraft(
      actor,
      q.source,
      permission,
      async (read, input, permit, revision) => {
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== q.kind)
          return null;
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable")
          return projectPrivateMonitoringSummary(q, null, [], Date.now());
        const catalogue = await (async () => {
          if (q.kind !== "radarr" || !optionsForPagedCatalogue.streamRadarr)
            return createVerifiedPrivateWebCatalogue(read)(input, permit);
          const streamed = await createVerifiedRadarrStreamProbe(read)(
            input,
            permit,
          );
          return streamed.state === "movies-streamed"
            ? { kind: "radarr" as const, library: { movies: streamed.movies } }
            : null;
        })();
        const observedAt = Date.now();
        if (catalogue === null || "state" in catalogue)
          return projectPrivateMonitoringSummary(q, catalogue, [], observedAt);
        const samples: PrivateMonitoringEpisodeSample[] = [];
        if (catalogue.kind === "sonarr") {
          const reader =
            createVerifiedPrivateSonarrMonitoringSampleReader(read);
          for (const selected of q.seriesSamples) {
            if (!(await permit.canContinue())) return null;
            if (
              !catalogue.library.series.some(
                (r) =>
                  r.id === selected.seriesId &&
                  "canonicalId" in r &&
                  r.canonicalId === selected.tvdbId,
              )
            )
              continue;
            const sample = await reader(
              input,
              permit,
              selected.seriesId,
              selected.tvdbId,
            );
            if (sample) samples.push(sample);
          }
        }
        const output = projectPrivateMonitoringSummary(
          q,
          catalogue,
          samples,
          observedAt,
        );
        if (!output || !(await permit.canContinue())) return null;
        if (output.state !== "observed" || !q.recommendations) return output;
        if (permission.planPreferences !== true)
          return {
            ...output,
            recommendations: { state: "preferences-not-authorized" as const },
          };
        const selection = collectPrivateMonitoringCandidates(
          q,
          catalogue,
          samples,
          observedAt,
        );
        if (!selection || !options.store.runPersonalMediaPreference)
          return output;
        const preferences =
          selection.candidates.length === 0
            ? { state: "page", entries: [] }
            : await options.store.runPersonalMediaPreference(
                actor,
                "page",
                {
                  source: q.source,
                  revision,
                  targets: selection.candidates.map((c) => c.target),
                },
                ...customPreferenceReadArgs(permission.customRead),
              );
        if (!(await permit.canContinue())) return null;
        return {
          ...output,
          recommendations: applyPrivateMonitoringPreferences(
            selection,
            preferences,
          ),
        };
      },
      "interactive-preparation",
    );
    const out = privateMonitoringSummaryOutput.safeParse(
      result.state === "available" ? result.value : null,
    );
    return out.success ? out.data : null;
  }

  async function inspectSonarrCalendar(
    actor: string,
    draftId: string,
    request: unknown,
    permission: Permission,
  ) {
    if (contract !== "private-web") return { state: "not-approved" } as const;
    const window = privateSonarrCalendarWindow.safeParse(request);
    if (!window.success) return { state: "window-invalid" } as const;
    const result = await withDraft(
      actor,
      draftId,
      permission,
      async (read, input, permit) => {
        if (input.kind !== "Sonarr") return { state: "not-sonarr" } as const;
        const rows = await createVerifiedPrivateSonarrCalendarReader(read)(
          input,
          permit,
          window.data,
        );
        return rows === null
          ? null
          : ({ state: "available", rows, observedAt: Date.now() } as const);
      },
    );
    return result.state === "available" ? result.value : result;
  }

  type AgendaSources = Readonly<{
    sonarr: { id: string; permission: Permission };
    radarr: { id: string; permission: Permission };
  }>;
  type AgendaSource = AgendaSources["sonarr"];
  function readAgendaSonarr(
    actor: string,
    source: AgendaSource,
    window: z.infer<typeof privateSonarrCalendarWindow>,
  ) {
    return withDraft(
      actor,
      source.id,
      source.permission,
      async (read, input, permit, revision) => {
        if (input.kind !== "Sonarr") return null;
        const rows = await createVerifiedPrivateSonarrCalendarReader(read)(
          input,
          permit,
          window,
        );
        return rows === null ? null : { rows, revision };
      },
    );
  }

  function readAgendaRadarr(actor: string, source: AgendaSource) {
    return withDraft(
      actor,
      source.id,
      source.permission,
      async (read, input, permit, revision) => {
        if (input.kind !== "Radarr") return null;
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const catalogue = await createVerifiedPrivateWebCatalogue(read)(
          input,
          permit,
        );
        return catalogue && "kind" in catalogue && catalogue.kind === "radarr"
          ? { rows: catalogue.library.movies, revision }
          : null;
      },
    );
  }

  async function agendaBindingCurrent(
    actor: string,
    source: AgendaSource,
    expectedRevision: string,
  ) {
    const current = await withDraft(
      actor,
      source.id,
      source.permission,
      async (_read, _input, _permit, revision) =>
        revision === expectedRevision ? true : null,
    );
    return current.state === "available";
  }

  async function readMixedAgenda(
    actor: string,
    sources: AgendaSources,
    request: unknown,
  ) {
    const query = privateMixedAgendaInput.safeParse(request);
    if (
      contract !== "private-web" ||
      !query.success ||
      sources.sonarr.id === sources.radarr.id
    )
      return null;

    const sonarr = await readAgendaSonarr(
      actor,
      sources.sonarr,
      query.data.window,
    );
    const radarr = await readAgendaRadarr(actor, sources.radarr);
    // The production startup database lease rejects overlapping operations.
    const sonarrCurrent =
      sonarr.state === "available" &&
      (await agendaBindingCurrent(
        actor,
        sources.sonarr,
        sonarr.value.revision,
      ));
    const radarrCurrent =
      radarr.state === "available" &&
      (await agendaBindingCurrent(
        actor,
        sources.radarr,
        radarr.value.revision,
      ));
    return {
      query: query.data,
      sonarr:
        sonarrCurrent &&
        sonarr.state === "available" &&
        !sources.sonarr.permission.signal.aborted
          ? { state: "observed" as const, rows: sonarr.value.rows }
          : { state: "unavailable" as const },
      radarr:
        radarrCurrent &&
        radarr.state === "available" &&
        !sources.radarr.permission.signal.aborted
          ? { state: "observed" as const, rows: radarr.value.rows }
          : { state: "unavailable" as const },
    };
  }

  async function readGroupedAgendaObservations(
    actor: string,
    sources: readonly (AgendaSource & { kind: "sonarr" | "radarr" })[],
    request: unknown,
  ) {
    const checked = privateGroupedCalendarInput.safeParse(request);
    if (
      contract !== "private-web" ||
      !checked.success ||
      sources.length !== checked.data.sources.length ||
      sources.some(
        (s, i) =>
          s.id !== checked.data.sources[i]!.source ||
          s.kind !== checked.data.sources[i]!.kind,
      )
    )
      return null;
    const q = checked.data;
    const strict =
      options.productionPlainHttpRead === true ||
      sources.some((s) => s.permission.customRead !== undefined);
    const expected = new Map<string, string>();
    // Production and delegated role requests must authorize every selected
    // source before opening even the first read channel. Distinguish an
    // upstream outage (partial) from a lost source/role grant (deny).
    if (strict) {
      for (const source of sources) {
        const stamp = await withDraft(
          actor,
          source.id,
          source.permission,
          async (_read, input, permit, revision) =>
            input.kind.toLowerCase() === source.kind &&
            (await permit.canContinue())
              ? revision
              : null,
        );
        if (stamp.state !== "available") return null;
        expected.set(source.id, stamp.value);
      }
    }
    const readings = [];
    // The local startup lease does not permit overlapping operations.
    for (const s of sources) {
      const available =
        !s.permission.signal.aborted && (await s.permission.stillSignedIn());
      if (s.kind === "sonarr") {
        const value = available
          ? await readAgendaSonarr(actor, s, q.window)
          : null;
        readings.push({ source: s, kind: "sonarr" as const, value });
      } else {
        const value = available ? await readAgendaRadarr(actor, s) : null;
        readings.push({ source: s, kind: "radarr" as const, value });
      }
    }
    if (
      strict &&
      readings.some(
        (r) =>
          r.value === null ||
          r.value.state === "not-approved" ||
          r.value.state === "draft-changed" ||
          (r.value.state === "available" &&
            r.value.value.revision !== expected.get(r.source.id)),
      )
    )
      return null;
    const observed: SelectedGroupedCalendarObservation[] = [];
    const revisions = new Map<string, string>();
    for (const r of readings) {
      const current =
        r.value?.state === "available" &&
        !r.source.permission.signal.aborted &&
        (await agendaBindingCurrent(actor, r.source, r.value.value.revision));
      const unavailable = { state: "unavailable" as const };
      if (current && r.value?.state === "available")
        revisions.set(r.source.id, r.value.value.revision);
      if (r.kind === "sonarr") {
        observed.push({
          source: r.source.id,
          kind: r.kind,
          observation:
            current && r.value?.state === "available"
              ? { state: "observed", rows: r.value.value.rows }
              : unavailable,
        });
      } else {
        observed.push({
          source: r.source.id,
          kind: r.kind,
          observation:
            current && r.value?.state === "available"
              ? { state: "observed", rows: r.value.value.rows }
              : unavailable,
        });
      }
    }
    // A grant can disappear while another source is being rechecked. Discard
    // such observations instead of returning a stale authorized copy.
    for (let i = 0; i < observed.length; i++) {
      const s = sources[i]!;
      if (
        observed[i]!.observation.state === "observed" &&
        (s.permission.signal.aborted || !(await s.permission.stillSignedIn()))
      ) {
        revisions.delete(s.id);
        observed[i] = {
          source: s.id,
          kind: s.kind,
          observation: { state: "unavailable" },
        };
      }
    }
    if (strict) {
      for (const source of sources) {
        const stamp = expected.get(source.id);
        if (!stamp || !(await agendaBindingCurrent(actor, source, stamp)))
          return null;
      }
    }
    return { query: q, observed, revisions };
  }
  async function inspectGroupedAgenda(
    actor: string,
    sources: readonly (AgendaSource & { kind: "sonarr" | "radarr" })[],
    request: unknown,
  ) {
    const value = await readGroupedAgendaObservations(actor, sources, request);
    return value
      ? projectPrivateGroupedCalendar(value.query, value.observed)
      : null;
  }

  async function inspectPersonalMixedAgenda(
    actor: string,
    sources: AgendaSources,
    request: unknown,
    manifest: PersonalCalendarManifest,
  ) {
    const input = privatePersonalCalendarInput.safeParse(request);
    if (!input.success) return null;
    const { listId, sonarrSource, radarrSource, ...query } = input.data;
    if (
      sonarrSource !== sources.sonarr.id ||
      radarrSource !== sources.radarr.id ||
      listId !== manifest.id
    )
      return null;
    const observed = await readMixedAgenda(actor, sources, query);
    return observed === null
      ? null
      : projectPrivatePersonalCalendar(
          { ...input.data, listId },
          manifest,
          observed.sonarr,
          observed.radarr,
        );
  }

  async function inspectMixedAgenda(
    actor: string,
    sources: AgendaSources,
    request: unknown,
  ) {
    const read = await readMixedAgenda(actor, sources, request);
    return read === null
      ? null
      : projectPrivateMixedAgenda(read.query, read.sonarr, read.radarr);
  }

  async function exportMixedAgenda(
    actor: string,
    sources: AgendaSources,
    request: unknown,
  ) {
    const read = await readMixedAgenda(actor, sources, request);
    if (read === null) return null;
    const entries = privateMixedAgendaExportEntries(
      read.query,
      read.sonarr,
      read.radarr,
    );
    return entries === null
      ? null
      : serializePrivateMixedAgendaIcs(
          entries,
          { sonarr: sources.sonarr.id, radarr: sources.radarr.id },
          new Date(),
        );
  }

  // Internal service only, deliberately not registered as a feed or route.
  async function collectMixedAgendaSubscription(
    actor: string,
    sources: AgendaSources,
    from: string,
    horizon: AgendaSubscriptionHorizon,
    filters: Readonly<{
      includeUnmonitored?: boolean;
      fileState?: z.infer<typeof privateMixedAgendaInput>["fileState"];
      eventKind?: z.infer<typeof privateMixedAgendaInput>["eventKind"];
      monitoring?: z.infer<typeof privateMixedAgendaInput>["monitoring"];
    }> = {},
  ) {
    if (contract !== "private-web" || sources.sonarr.id === sources.radarr.id)
      return null;
    const initial = privateMixedAgendaInput.safeParse({
      window: {
        from,
        to: from,
        includeUnmonitored: filters.includeUnmonitored,
      },
      fileState: filters.fileState,
      eventKind: filters.eventKind,
      monitoring: filters.monitoring,
    });
    if (!initial.success) return null;
    const signal = AbortSignal.any([
      sources.sonarr.permission.signal,
      sources.radarr.permission.signal,
    ]);
    return collectPrivateAgendaSubscription(from, horizon, {
      signal,
      readMovies: async () => {
        const read = await readAgendaRadarr(actor, sources.radarr);
        return read.state === "available" ? read.value : null;
      },
      readWindow: async (window, movies) => {
        const query = {
          ...initial.data,
          window: { ...initial.data.window, ...window },
        };
        const read = await readAgendaSonarr(
          actor,
          sources.sonarr,
          query.window,
        );
        if (read.state !== "available") return null;
        const entries = privateMixedAgendaExportEntries(
          query,
          { state: "observed", rows: read.value.rows },
          { state: "observed", rows: movies },
        );
        return entries === null
          ? null
          : { rows: entries, revision: read.value.revision };
      },
      isCurrent: async (sonarr, radarr) =>
        (await agendaBindingCurrent(actor, sources.sonarr, sonarr)) &&
        (await agendaBindingCurrent(actor, sources.radarr, radarr)),
    });
  }

  /** Verify both current approved bindings without opening a network connection.
   * The existing database reader checks the active account and its access. */
  async function checkMixedAgendaSubscriptionAccess(
    actor: string,
    pair: Readonly<{ sonarr: string; radarr: string }>,
    signal: AbortSignal,
  ): Promise<boolean> {
    if (
      contract !== "private-web" ||
      pair.sonarr === pair.radarr ||
      signal.aborted
    )
      return false;
    const permission: Permission = {
      signal,
      stillSignedIn: async () => !signal.aborted,
    };
    const sonarr = await withDraft(
      actor,
      pair.sonarr,
      permission,
      async (_read, input) => (input.kind === "Sonarr" ? true : null),
    );
    if (sonarr.state !== "available" || signal.aborted) return false;
    const radarr = await withDraft(
      actor,
      pair.radarr,
      permission,
      async (_read, input) => (input.kind === "Radarr" ? true : null),
    );
    return radarr.state === "available" && !signal.aborted;
  }

  async function checkApproval(
    actor: string,
    draftId: string,
    permission: Permission,
  ) {
    if (contract !== "private-web") return { state: "not-approved" } as const;
    const result = await withDraft(
      actor,
      draftId,
      permission,
      async () => true,
    );
    return result.state === "available"
      ? ({ state: "approval-matched" } as const)
      : result;
  }

  async function inspectReleases(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateReleaseSearchInput.safeParse(request),
      scope = permission.selectionScope;
    if (contract !== "private-web" || !query.success || !scope)
      return { status: "unavailable" } as const;
    const input = query.data;
    const result = await withDraft(
      actor,
      input.source,
      permission,
      async (read, approved, permit, revision) => {
        if ((approved.kind === "Radarr") !== (input.target.kind === "film"))
          return null;
        if (input.confirmPreparationRef !== undefined) {
          const selected = releasePages.readConfirmation(
            input,
            actor,
            scope,
            revision,
          );
          if (
            !selected ||
            selected.page.status === "busy" ||
            selected.page.status === "unavailable"
          )
            return null;
          const { prepared, target } = selected;
          // Retry of an existing local receipt is idempotent and never re-reads Arr.
          if (prepared.receipt)
            return { ...selected.page, confirmation: prepared.receipt };
          if (prepared.running) return { status: "busy" } as const;
          const release = acquirePrivateReleaseSearch(actor, input.source);
          if (release === null) return { status: "busy" } as const;
          prepared.running = true;
          const alive = () =>
            releasePages.readConfirmation(input, actor, scope, revision)
              ?.prepared === prepared;
          try {
            const status = await createVerifiedArrStatus(read)(
              approved,
              permit,
            );
            if (status.state !== "reachable" || !alive()) return null;
            const readTarget = createVerifiedPrivateReleaseTargetReader(read);
            if (
              !(await readTarget(approved, permit, target)) ||
              !(await permit.canContinue()) ||
              !alive()
            )
              return null;
            const exactEpisodeHistory =
              optionsForPagedCatalogue.releaseGrabStaging === true &&
              target.kind === "episode";
            const duplicate = createPreparedDuplicateReader(
              target,
              prepared.duplicateKeys,
              exactEpisodeHistory,
            );
            const nativeId =
              target.kind === "film" ? target.movieId : target.seriesId;
            const queue = await createVerifiedPrivateQueueReader(read)(
              approved,
              permit,
              1,
              nativeId,
              undefined,
              duplicate.queue,
            );
            if (!(await permit.canContinue()) || !alive()) return null;
            const history = await createVerifiedPrivateHistoryReader(read)(
              approved,
              permit,
              1,
              nativeId,
              undefined,
              duplicate.history,
              exactEpisodeHistory && target.kind === "episode"
                ? target.episodeId
                : undefined,
            );
            if (!(await permit.canContinue()) || !alive()) return null;
            if (
              !(await readTarget(approved, permit, target)) ||
              !(await permit.canContinue()) ||
              !alive()
            )
              return null;
            return releasePages.completeConfirmation(
              input,
              actor,
              scope,
              revision,
              prepared,
              duplicate.finish(queue, history),
            );
          } finally {
            prepared.running = false;
            release();
          }
        }
        if (input.prepareRank !== undefined) {
          const initial = releasePages.readPreparation(
            input,
            actor,
            scope,
            revision,
          );
          if (
            !initial ||
            initial.page.status === "busy" ||
            initial.page.status === "unavailable"
          )
            return null;
          const rank = input.prepareRank;
          if (initial.status !== "ready")
            return {
              ...initial.page,
              preparation: { status: initial.status, rank },
            };
          const release = acquirePrivateReleaseSearch(actor, input.source);
          if (release === null) return { status: "busy" } as const;
          try {
            if (
              !releasePages.invalidatePreparation(input, actor, scope, revision)
            )
              return null;
            const status = await createVerifiedArrStatus(read)(
              approved,
              permit,
            );
            if (status.state !== "reachable") return null;
            const readTarget = createVerifiedPrivateReleaseTargetReader(read);
            const target = await readTarget(approved, permit, initial.target);
            if (target === null || !(await permit.canContinue())) return null;
            // Do not continue an expired/evicted observation even if status just succeeded.
            const current = releasePages.readPreparation(
              input,
              actor,
              scope,
              revision,
            );
            if (
              current?.status !== "ready" ||
              current.candidate !== initial.candidate
            )
              return null;
            const observation = await createVerifiedPrivateReleaseReader(read)(
              approved,
              permit,
              target,
            );
            if (observation)
              releasePages.noteNativeObservation(
                input.source,
                revision,
                target,
                observation,
              );
            if (observation === null || !(await permit.canContinue()))
              return null;
            const stillSelected = releasePages.readPreparation(
              input,
              actor,
              scope,
              revision,
            );
            if (
              stillSelected?.status !== "ready" ||
              stillSelected.candidate !== initial.candidate
            )
              return null;
            const after = await readTarget(approved, permit, initial.target);
            if (after === null || !(await permit.canContinue())) return null;
            return releasePages.completePreparation(
              input,
              actor,
              scope,
              revision,
              initial.candidate,
              observation,
            );
          } finally {
            release();
          }
        }
        if (input.sessionId !== undefined) {
          if (input.compareFileRank === undefined)
            return releasePages.read(input, actor, scope, revision);
          const initial = releasePages.readFileCandidate(
            input,
            actor,
            scope,
            revision,
          );
          if (
            initial === null ||
            initial.page.status === "busy" ||
            initial.page.status === "unavailable"
          )
            return null;
          const rank = input.compareFileRank;
          const candidate = initial.candidate;
          if (candidate === undefined)
            return {
              ...initial.page,
              fileComparison: { status: "rank-unavailable", rank } as const,
            };
          if (candidate.scope === "pack")
            return {
              ...initial.page,
              fileComparison: { status: "pack", rank, candidate } as const,
            };
          // Bound explicit native file reads using the same account/source admission.
          const release = acquirePrivateReleaseSearch(actor, input.source);
          if (release === null) return { status: "busy" } as const;
          try {
            let compared: PrivateFileComparison = {
              status: "unavailable",
              rank,
              candidate,
            };
            const status = await createVerifiedArrStatus(read)(
              approved,
              permit,
            );
            if (status.state === "reachable") {
              const native = await createVerifiedPrivateCurrentFileReader(read)(
                approved,
                permit,
                initial.target,
              );
              if (native.state === "observed")
                compared = compareCurrentFile(
                  candidate,
                  native.file,
                  native.observedAt,
                );
              else
                compared = {
                  status:
                    native.state === "none"
                      ? "no-file"
                      : native.state === "shared"
                        ? "shared-file"
                        : native.state,
                  rank,
                  candidate,
                };
            }
            // Never serve a file observation if the release session has expired or
            // been evicted while the native file was being checked.
            const current = releasePages.readFileCandidate(
              input,
              actor,
              scope,
              revision,
            );
            if (
              !current ||
              current.candidate !== candidate ||
              current.page.status === "busy" ||
              current.page.status === "unavailable" ||
              !(await permit.canContinue())
            )
              return null;
            return { ...current.page, fileComparison: compared };
          } finally {
            release();
          }
        }
        const release = acquirePrivateReleaseSearch(actor, input.source);
        if (release === null) return { status: "busy" } as const;
        try {
          const status = await createVerifiedArrStatus(read)(approved, permit);
          if (status.state !== "reachable") return null;
          const target = await createVerifiedPrivateReleaseTargetReader(read)(
            approved,
            permit,
            input.target,
          );
          if (target === null || !(await permit.canContinue())) return null;
          const observation = await createVerifiedPrivateReleaseReader(read)(
            approved,
            permit,
            target,
          );
          if (observation)
            releasePages.noteNativeObservation(
              input.source,
              revision,
              target,
              observation,
            );
          if (observation === null || !(await permit.canContinue()))
            return null;
          return releasePages.save(
            input,
            actor,
            scope,
            revision,
            target,
            observation,
          );
        } finally {
          release();
        }
      },
      input.sessionId === undefined || input.prepareRank !== undefined
        ? "interactive-release"
        : "standard",
    );
    if (result.state !== "available") return { status: "unavailable" } as const;
    const output = privateReleasePageOutput.safeParse(result.value);
    return output.success && matchesPrivateReleasePage(output.data, input)
      ? output.data
      : ({ status: "unavailable" } as const);
  }

  /** Internal bridge only. The runtime has not enabled this capability.
   * The caller must independently verify a new explicit grab confirmation,
   * the dedicated grant and channel consent. The normal consultative reader
   * never invokes this method. No raw release identity leaves this closure. */
  async function readReleaseGroupSelection(
    actor: string,
    request: unknown,
    permission: Permission,
    selection: NativeReleaseGroupSelection,
  ) {
    const query = privateReleaseSearchInput.safeParse(request),
      scope = permission.selectionScope,
      credential = permission.productionCommandAuthority;
    if (
      contract !== "private-web" ||
      optionsForPagedCatalogue.releaseGroupOnly !== true ||
      !scope ||
      !query.success ||
      !isProductionNativeReleaseGroupAuthority(credential)
    )
      return null;
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (_read, _approved, permit, revision) =>
        (await permit.canContinue())
          ? releasePages.readGroupSelection(
              query.data,
              actor,
              scope,
              revision,
              credential,
              selection,
            )
          : null,
    );
    return result.state === "available" ? result.value : null;
  }

  async function stageReleaseGrab<T>(
    actor: string,
    request: unknown,
    permission: Permission,
    authority: {
      confirmedByUser: boolean;
      authorize: (revision: string) => Promise<boolean>;
    },
    execute: (
      cap: Readonly<NativeReleaseGrabIdentity>,
      stillCurrent: () => boolean,
      revision: string,
    ) => Promise<T>,
  ) {
    const denied = { state: "not-qualified" } as const;
    const query = privateReleaseSearchInput.safeParse(request),
      scope = permission.selectionScope;
    if (
      contract !== "private-web" ||
      optionsForPagedCatalogue.releaseGrabStaging !== true ||
      (permission.productionCommandAuthority !== undefined &&
        nativeCommandBinding(permission.productionCommandAuthority)
          ?.operation !== "release-grab") ||
      (optionsForPagedCatalogue.releaseGroupOnly === true) !==
        isProductionNativeReleaseGroupAuthority(
          permission.productionCommandAuthority,
        ) ||
      (isProductionNativeReleaseGroupAuthority(
        permission.productionCommandAuthority,
      ) &&
        productionNativeReleaseGroupContext(
          permission.productionCommandAuthority,
        )?.stage !== "child") ||
      authority.confirmedByUser !== true ||
      !scope ||
      !query.success ||
      !query.data.sessionId ||
      !query.data.confirmPreparationRef
    )
      return denied;
    const input = query.data;
    const result = await withDraft(
      actor,
      input.source,
      permission,
      async (read, approved, permit, revision) => {
        const selected = releasePages.readConfirmation(
          input,
          actor,
          scope,
          revision,
        );
        if (
          !selected ||
          selected.prepared.receipt?.status !== "selection-recorded" ||
          selected.prepared.running ||
          (approved.kind === "Radarr") !== (input.target.kind === "film") ||
          !(await authority.authorize(revision)) ||
          !(await permit.canContinue())
        )
          return denied;
        const { target, prepared } = selected;
        if (prepared.grabOperationId) {
          const grouped = productionNativeReleaseGroupContext(
            permission.productionCommandAuthority,
          );
          if (
            grouped &&
            (grouped.stage !== "child" ||
              grouped.childId !== prepared.grabOperationId ||
              grouped.selection.sessionId !== input.sessionId ||
              grouped.selection.preparationRef !==
                input.confirmPreparationRef ||
              grouped.selection.rank !== prepared.rank)
          )
            return denied;
          return {
            state: "already-staged" as const,
            operationId: prepared.grabOperationId,
          };
        }
        if (!releasePages.permitsGrabSelection(input, actor, scope, revision))
          return denied;
        const lock = acquirePrivateReleaseGrab(actor, input.source);
        if (!lock) return denied;
        let freshRaw: unknown,
          freshObservedAt = 0;
        const alive = () =>
          releasePages.readConfirmation(input, actor, scope, revision)
            ?.prepared === prepared;
        const canContinue = async () =>
          alive() &&
          !permit.signal.aborted &&
          (await authority.authorize(revision)) &&
          (await permit.canContinue()) &&
          alive();
        // These checks protect every subsequent native GET, not just the
        // final callback. They are additional to the exact binding checks.
        const scopedPermit = { ...permit, canContinue };
        try {
          const status = await createVerifiedArrStatus(read)(
            approved,
            scopedPermit,
          );
          if (status.state !== "reachable" || !(await canContinue()))
            return denied;
          const readTarget = createVerifiedPrivateReleaseTargetReader(read);
          const readFile = createVerifiedPrivateCurrentFileReader(read);
          if (
            !(await readTarget(approved, scopedPermit, target)) ||
            !(await canContinue()) ||
            (await readFile(approved, scopedPermit, target)).state !== "none" ||
            !(await canContinue())
          )
            return denied;
          const reobserved = await createVerifiedPrivateReleaseReader(read)(
            approved,
            scopedPermit,
            target,
            (raw, observedAt) => {
              freshRaw = raw;
              freshObservedAt = observedAt;
            },
          );
          if (reobserved)
            releasePages.noteNativeObservation(
              input.source,
              revision,
              target,
              reobserved,
            );
          if (!reobserved || !freshObservedAt || !(await canContinue()))
            return denied;
          const exactEpisodeHistory = target.kind === "episode";
          const duplicate = createPreparedDuplicateReader(
            target,
            prepared.duplicateKeys,
            exactEpisodeHistory,
          );
          const nativeId =
            target.kind === "film" ? target.movieId : target.seriesId;
          const queue = await createVerifiedPrivateQueueReader(read)(
            approved,
            scopedPermit,
            1,
            nativeId,
            undefined,
            duplicate.queue,
          );
          if (!(await canContinue())) return denied;
          const history = await createVerifiedPrivateHistoryReader(read)(
            approved,
            scopedPermit,
            1,
            nativeId,
            undefined,
            duplicate.history,
            exactEpisodeHistory ? target.episodeId : undefined,
          );
          if (
            !(await canContinue()) ||
            !(await readTarget(approved, scopedPermit, target)) ||
            !(await canContinue()) ||
            (await readFile(approved, scopedPermit, target)).state !== "none" ||
            !(await canContinue())
          )
            return denied;
          return await releasePages.withFreshNativeGrab(
            input,
            actor,
            scope,
            revision,
            {
              confirmedByUser: true,
              freshRaw,
              freshObservedAt,
              lease: lock.lease,
              duplicate: duplicate.finish(queue, history),
              ...(isProductionNativeReleaseGroupAuthority(
                permission.productionCommandAuthority,
              )
                ? { groupAuthority: permission.productionCommandAuthority }
                : {}),
            },
            (cap, stillCurrent) =>
              execute(
                cap,
                () => !permit.signal.aborted && stillCurrent(),
                revision,
              ),
          );
        } finally {
          lock.release();
        }
      },
      "interactive-release",
    );
    return result.state === "available" ? result.value : denied;
  }

  async function inspectMediaEvidence(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateMediaEvidenceInput.safeParse(request);
    if (contract !== "private-web" || !query.success) return null;
    const {
      source,
      kind,
      nativeId,
      queuePage,
      historyPage,
      queueFilters,
      historyFilters,
    } = query.data;
    const result = await withDraft(
      actor,
      source,
      permission,
      async (read, input, permit) => {
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind)
          return null;
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const media = await createVerifiedPrivateMediaEvidenceReader(read)(
          input,
          permit,
          nativeId,
        );
        if (!media || !(await permit.canContinue())) return null;
        // The real startup database lease admits one operation at a time.
        // Overlapping readers would race their binding/session/key checks;
        // the second could look unavailable even for a healthy source.
        const linker = createPrivateTransferLinker(input.kind, nativeId);
        try {
          const queue = await createVerifiedPrivateQueueReader(read)(
            input,
            permit,
            queuePage,
            nativeId,
            queueFilters,
            linker.queue,
          );
          if (!(await permit.canContinue())) return null;
          const history = await createVerifiedPrivateHistoryReader(read)(
            input,
            permit,
            historyPage,
            nativeId,
            historyFilters,
            linker.history,
          );
          const nativeTransferLinks = linker.finish(queue, history);
          const projected = privateMediaEvidenceOutput.safeParse({
            state:
              queue.state === "observed" && history.state === "observed"
                ? "observed"
                : "partial",
            source,
            media,
            queue,
            history,
            identity: "same-source-media-only",
            transferCorrelation: nativeTransferLinks?.links.length
              ? "native-page-links"
              : "not-established",
            ...(nativeTransferLinks ? { nativeTransferLinks } : {}),
            diskEvidence: "not-checked",
          });
          return projected.success ? projected.data : null;
        } finally {
          linker.dispose();
        }
      },
    );
    return result.state === "available" ? result.value : null;
  }

  async function inspectQualityProfiles(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateQualityProfileInput.safeParse(request);
    if (contract !== "private-web" || !query.success)
      return { state: "not-approved" } as const;
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (read, input, permit) => {
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const reader =
          query.data.target === undefined
            ? createVerifiedPrivateQualityProfileReader
            : createVerifiedPrivateQualityAssessmentReader;
        const profiles = await reader(read)(input, permit, query.data);
        return profiles.state === "observed" ? profiles : null;
      },
    );
    return result.state === "available" ? result.value : result;
  }
  async function inspectWanted(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateWantedInput.safeParse(request);
    if (
      contract !== "private-web" ||
      !query.success ||
      (query.data.targetedSearch && !permission.selectionScope)
    )
      return { state: "not-approved" } as const;
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (read, input, permit, revision) => {
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const wanted = await createVerifiedPrivateWantedReader(read)(
          input,
          permit,
          query.data,
        );
        if (wanted.state !== "observed") return null;
        let output: PrivateWantedOutput = wanted;
        let queueRaw: unknown;
        if (query.data.triage === true) {
          const queue = await createVerifiedPrivateQueueReader(read)(
            input,
            permit,
            1,
            undefined,
            undefined,
            (raw) => {
              queueRaw = raw;
            },
          );
          if (!(await permit.canContinue())) return null;
          output = attachPrivateWantedTriage(wanted, queueRaw, queue);
        }
        if (query.data.sourceTotals === true && output.state === "observed") {
          const observations: PrivateWantedOutput[] = [];
          // Sequential native reads under the same exact admission; do not
          // infer an empty list when an individual observation fails.
          for (const bucket of otherWantedSourceBuckets(query.data)) {
            if (!(await permit.canContinue())) return null;
            const observation = await createVerifiedPrivateWantedReader(read)(
              input,
              permit,
              bucket,
            );
            observations.push(observation);
          }
          if (!(await permit.canContinue())) return null;
          output = attachPrivateWantedSourceSummary(output, observations);
        }
        if (query.data.selection !== undefined && output.state === "observed")
          output = attachPrivateWantedSelection(output, query.data.selection);
        if (
          query.data.targetedSearch !== undefined &&
          output.state === "observed" &&
          query.data.selection
        ) {
          const targets = query.data.selection;
          // The local journal probe is read-only and owner-only; it never
          // substitutes for the atomic no-duplicate check at dispatch.
          const custom = customCommandWebProof(
            permission.customRead,
            "web",
            "targeted-search",
          );
          const journal =
            permission.productionCommandAuthority !== undefined
              ? await nativeCommandAccess(
                  options.store,
                  permission.productionCommandAuthority,
                )?.ledger(actor, "preflight", {
                  sourceId: query.data.source,
                  targets,
                })
              : custom === null
                ? null
                : await options.store.runArrCommandLedger?.(
                    actor,
                    "preflight",
                    { sourceId: query.data.source, targets },
                    ...(custom ? ([custom] as const) : []),
                  );
          if (!(await permit.canContinue())) return null;
          const conflicts =
            journal?.state === "preflight" &&
            journal.entries.length === targets.length &&
            journal.entries.every(
              (entry, i) =>
                wantedTargetKey(entry.target) ===
                  wantedTargetKey(targets[i]!) &&
                ["own-unresolved", "own-recent", "none-observed"].includes(
                  entry.conflict,
                ),
            )
              ? journal.entries.map((entry) => entry.conflict)
              : targets.map(() => "unavailable" as const);
          // Only visible exact Wanted identities; separate preference consent
          // is required for MCP, and ordinary library:read reveals nothing.
          const exclusions: SearchPersonalExclusion[] = targets.map(
            () => "not-checked",
          );
          if (permission.planPreferences === true) {
            const visible =
              output.selectionPreview?.items.flatMap((entry, i) =>
                entry.state === "reviewed"
                  ? [{ target: entry.target, index: i }]
                  : [],
              ) ?? [];
            if (visible.length) {
              const preferences =
                await options.store.runPersonalMediaPreference?.(
                  actor,
                  "page",
                  {
                    source: query.data.source,
                    revision,
                    targets: visible.map((v) => v.target),
                  },
                  ...customPreferenceReadArgs(permission.customRead),
                );
              if (!(await permit.canContinue())) return null;
              const valid =
                preferences?.state === "page" &&
                preferences.entries.length === visible.length &&
                preferences.entries.every(
                  (e, i) =>
                    wantedTargetKey(e.target) ===
                      wantedTargetKey(visible[i]!.target) &&
                    ["none", "ignored", "deferred"].includes(
                      e.effectiveExclusion,
                    ),
                );
              visible.forEach((v, i) => {
                exclusions[v.index] = valid
                  ? preferences.entries[i]!.effectiveExclusion
                  : "unavailable";
              });
            }
          }
          const plan = targetedSearchPlans(
            {
              actor,
              scope: permission.selectionScope!,
              source: query.data.source,
              revision,
              writeEpoch: permission.planWriteEpoch,
            },
            output,
            wantedQueueCoverage(output, queueRaw),
            conflicts,
            query.data.targetedSearch,
            exclusions,
            permission.targetedExecutionReview === true,
          );
          const checked = privateWantedOutput.safeParse({
            ...output,
            targetedSearchPlan: plan,
          });
          if (!checked.success || !(await permit.canContinue())) return null;
          output = checked.data;
        }
        return output.state === "observed" ? output : null;
      },
    );
    return result.state === "available" ? result.value : result;
  }
  async function inspectHistory(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateHistoryInput.safeParse(request);
    if (contract !== "private-web" || !query.success)
      return { state: "not-approved" } as const;
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (read, input, permit) => {
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const history = query.data.relatedTo
          ? await createVerifiedRelatedHistoryReader(read)(
              input,
              permit,
              query.data.page,
              query.data.relatedTo,
            )
          : await createVerifiedPrivateHistoryReader(read)(
              input,
              permit,
              query.data.page,
              undefined,
              query.data.filters,
            );
        return history.state === "observed" ? history : null;
      },
    );
    return result.state === "available" ? result.value : result;
  }

  async function inspectDownloadDiagnostics(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateDownloadDiagnosticsInput.safeParse(request);
    if (contract !== "private-web" || !query.success)
      return { state: "not-approved" } as const;
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (read, input, permit) => {
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        let queue: unknown = null;
        const history = await createVerifiedRelatedHistoryReader(read)(
          input,
          permit,
          1,
          query.data.anchor,
          (value) => {
            queue = value;
          },
        );
        if (permit.signal.aborted || !(await permit.canContinue())) return null;
        return projectPrivateDownloadDiagnostics(query.data, queue, history);
      },
    );
    return result.state === "available" ? result.value : result;
  }

  async function observeQueue(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateQueueInput.safeParse(request);
    if (contract !== "private-web" || !query.success)
      return { state: "not-approved" } as const;
    return withDraft(
      actor,
      query.data.source,
      permission,
      async (read, input, permit, revision) => {
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        let captured: ReturnType<typeof queueComparison.capture> | undefined;
        const comparison = query.data.comparison;
        const scope =
          comparison && permission.selectionScope
            ? JSON.stringify([
                "native-queue-comparison-v1",
                actor,
                query.data.source,
                revision,
                permission.selectionScope,
                query.data.page,
                query.data.filters?.nativeStatus ?? null,
                query.data.filters?.protocol ?? null,
              ])
            : null;
        const queue = await createVerifiedPrivateQueueReader(read)(
          input,
          permit,
          query.data.page,
          undefined,
          query.data.filters,
          scope === null
            ? undefined
            : (raw, value) => {
                if (value.state !== "observed") return;
                try {
                  captured = queueComparison.capture(input.kind, raw, value);
                } catch {
                  /* Fresh queue remains usable. */
                }
              },
        );
        if (queue.state !== "observed") return null;
        let diagnostic;
        if (scope !== null && captured !== undefined) {
          try {
            diagnostic = queueComparison.compare(
              captured,
              scope,
              comparison?.baseline,
            );
          } catch {
            /* Invalid or unavailable proof cannot prevent a fresh read. */
          }
        }
        const issued = Date.now();
        return {
          queue: diagnostic ? { ...queue, comparison: diagnostic } : queue,
          observation:
            issued +
            "." +
            sign(actor, query.data.source, revision, issued).toString("hex"),
        };
      },
    );
  }

  async function inspectQueue(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const result = await observeQueue(actor, request, permission);
    return result.state === "available" ? result.value.queue : result;
  }

  async function inspectQueuePair(
    actor: string,
    request: unknown,
    permission: (source: string) => Permission,
  ) {
    const query = privateQueuePairInput.safeParse(request);
    if (contract !== "private-web" || !query.success) return null;
    const { firstSource, secondSource, firstPage, secondPage, filters } =
      query.data;
    const firstPermission = permission(firstSource);
    const secondPermission = permission(secondSource);
    const unavailable = { state: "unavailable" } as const;
    const first = (await firstPermission.stillSignedIn())
      ? await observeQueue(
          actor,
          { source: firstSource, page: firstPage, filters },
          firstPermission,
        )
      : unavailable;
    const second = (await secondPermission.stillSignedIn())
      ? await observeQueue(
          actor,
          { source: secondSource, page: secondPage, filters },
          secondPermission,
        )
      : unavailable;
    const project = async (
      id: string,
      result: typeof first,
      permit: Permission,
    ) => {
      if (
        result.state !== "available" ||
        !(await reviewObservations(
          actor,
          [{ draftId: id, observation: result.value.observation }],
          permit,
        ))
      )
        return unavailable;
      const safe = privateQueueOutput.safeParse(result.value.queue);
      return safe.success ? safe.data : unavailable;
    };
    const left = await project(firstSource, first, firstPermission);
    const right = await project(secondSource, second, secondPermission);
    return projectPrivateQueuePair(
      (await firstPermission.stillSignedIn()) ? left : unavailable,
      (await secondPermission.stillSignedIn()) ? right : unavailable,
    );
  }

  async function inspectSonarrLookup(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateSonarrLookupInput.safeParse(request),
      scope = permission.selectionScope;
    if (contract !== "private-web" || !query.success || !scope)
      return {
        state: "unavailable" as const,
        source: query.success ? query.data.source : "",
      };
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (read, approved, permit, revision) => {
        if (approved.kind !== "Sonarr" || !(await permit.canContinue()))
          return null;
        if (query.data.sessionId !== undefined) {
          const page = sonarrLookupPages.read(
            query.data,
            actor,
            scope,
            revision,
          );
          const candidateId = query.data.verifyPresenceId;
          if (candidateId === undefined) return page;
          if (!page || !page.candidates.some((c) => c.tvdbId === candidateId))
            return null;
          const presenceCheck = await createVerifiedLookupPresenceReader(read)(
            approved,
            permit,
            candidateId,
          );
          return presenceCheck && (await permit.canContinue())
            ? { ...page, presenceCheck }
            : null;
        }
        const value = await createVerifiedPrivateSonarrLookupReader(read)(
          approved,
          permit,
          query.data,
          true,
        );
        if (!value || !(await permit.canContinue())) return null;
        if (value.state !== "observed") return value;
        return sonarrLookupPages.save(
          query.data,
          actor,
          scope,
          revision,
          value,
        );
      },
      query.data.sessionId === undefined ? "interactive-metadata" : "standard",
    );
    return result.state === "available"
      ? result.value
      : { state: "unavailable" as const, source: query.data.source };
  }
  async function inspectRadarrCollections(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateRadarrCollectionsInput.safeParse(request);
    if (
      contract !== "private-web" ||
      !query.success ||
      !permission.selectionScope
    )
      return null;
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      (read, approved, permit) =>
        createVerifiedPrivateRadarrCollectionsReader(read)(
          approved,
          permit,
          query.data,
        ),
      "interactive-metadata",
    );
    return result.state === "available"
      ? result.value
      : { state: "unavailable" as const, source: query.data.source };
  }

  async function inspectRadarrLookup(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateRadarrLookupInput.safeParse(request),
      scope = permission.selectionScope;
    if (contract !== "private-web" || !query.success || !scope)
      return {
        state: "unavailable" as const,
        source: query.success ? query.data.source : "",
      };
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (read, approved, permit, revision) => {
        if (approved.kind !== "Radarr" || !(await permit.canContinue()))
          return null;
        if (query.data.sessionId !== undefined) {
          const page = radarrLookupPages.read(
            query.data,
            actor,
            scope,
            revision,
          );
          const candidateId = query.data.verifyPresenceId;
          if (candidateId === undefined) return page;
          if (!page || !page.candidates.some((c) => c.tmdbId === candidateId))
            return null;
          const presenceCheck = await createVerifiedLookupPresenceReader(read)(
            approved,
            permit,
            candidateId,
          );
          return presenceCheck && (await permit.canContinue())
            ? { ...page, presenceCheck }
            : null;
        }
        const value = await createVerifiedPrivateRadarrLookupReader(read)(
          approved,
          permit,
          query.data,
          true,
        );
        if (!value || !(await permit.canContinue())) return null;
        if (value.state !== "observed") return value;
        return radarrLookupPages.save(
          query.data,
          actor,
          scope,
          revision,
          value,
        );
      },
      query.data.sessionId === undefined ? "interactive-metadata" : "standard",
    );
    return result.state === "available"
      ? result.value
      : { state: "unavailable" as const, source: query.data.source };
  }
  async function inspectSonarrSeriesPreparation(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const parsed = privateSonarrSeriesPreparationInput.safeParse(request);
    if (
      contract !== "private-web" ||
      !parsed.success ||
      !permission.selectionScope
    )
      return null;
    const result = await withDraft(
      actor,
      parsed.data.source,
      permission,
      (read, approved, permit) =>
        createVerifiedSonarrSeriesPreparationReader(read)(
          approved,
          permit,
          parsed.data,
        ),
      "interactive-preparation",
    );
    return result.state === "available"
      ? result.value
      : {
          state: "unavailable" as const,
          source: parsed.data.source,
          tvdbId: parsed.data.tvdbId,
        };
  }
  async function inspectRadarrMoviePreparation(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const parsed = privateRadarrMoviePreparationInput.safeParse(request);
    if (
      contract !== "private-web" ||
      !parsed.success ||
      !permission.selectionScope
    )
      return null;
    const result = await withDraft(
      actor,
      parsed.data.source,
      permission,
      (read, approved, permit) =>
        createVerifiedRadarrMoviePreparationReader(read)(
          approved,
          permit,
          parsed.data,
        ),
      "interactive-preparation",
    );
    return result.state === "available"
      ? result.value
      : {
          state: "unavailable" as const,
          source: parsed.data.source,
          tmdbId: parsed.data.tmdbId,
        };
  }
  async function inspectRadarrPage(
    actor: string,
    request: unknown,
    permission: Permission,
  ) {
    const query = privateWebRadarrPageInput.safeParse(request);
    if (contract !== "private-web" || !query.success)
      return { state: "not-approved" } as const;
    const result = await withDraft(
      actor,
      query.data.source,
      permission,
      async (read, input, permit) => {
        if (input.kind !== "Radarr") return null;
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const catalogue = await createVerifiedRadarrStreamProbe(
          read,
          query.data.includeStatistics === true,
        )(input, permit);
        if (catalogue.state !== "movies-streamed") return null;
        return projectPrivateCataloguePage(
          { kind: "radarr", library: { movies: catalogue.movies } },
          {
            ...query.data,
            includeFileCounts: true,
            includeReleaseDates: true,
            includeReportedResolution: true,
            includeNativeIds: true,
            includeReleaseCoverage: true,
          },
        );
      },
    );
    // No browser-visible page is issued until withDraft revalidates the
    // exact source binding and live session after projection.
    return result.state === "available" ? result.value : result;
  }

  return Object.assign(inspect, {
    inspectRadarrPage,
    inspectRadarrLookup,
    inspectRadarrCollections,
    inspectSonarrLookup,
    inspectRadarrMoviePreparation,
    inspectSonarrSeriesPreparation,
    inspectQueue,
    inspectHistory,
    inspectDownloadDiagnostics,
    inspectWanted,
    inspectQualityProfiles,
    inspectMediaEvidence,
    inspectReleases,
    readReleaseGroupSelection,
    stageReleaseGrab,
    inspectQueuePair,
    checkApproval,
    reviewObservations,
    inspectSonarrEpisodes,
    inspectMonitoringSummary,
    inspectSonarrCalendar,
    inspectMixedAgenda,
    inspectPersonalMixedAgenda,
    inspectGroupedAgenda,
    readGroupedAgendaObservations,
    exportMixedAgenda,
    collectMixedAgendaSubscription,
    checkMixedAgendaSubscriptionAccess,
  });
}

/** Preview-only observations: the same authority, key revision and current
 * permission guard protect all endpoints, with no external writes. */
export function createPrivateArrDraftAdditionEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return async (
    actor: string,
    source: string,
    kind: "sonarr" | "radarr",
    permission: Permission,
    includeRegistration = false,
  ) => {
    return withDraft(actor, source, permission, async (read, input, permit) => {
      if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind) return null;
      const references = await createVerifiedArrFixtureReferences(read)(
        input,
        permit,
      );
      if (references === null) return null;
      const rows = includeRegistration
        ? await createVerifiedArrFixtureRegistration(read)(input, permit)
        : null;
      return {
        references: { source, kind, ...references },
        registration: rows === null ? null : { source, kind, rows },
      };
    });
  };
}

export function createPrivateArrDraftCatalogueEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (
    actor: string,
    source: string,
    kind: "sonarr" | "radarr",
    permission: Permission,
    includeReferences = false,
  ) =>
    withDraft(actor, source, permission, async (read, input, permit) => {
      if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind) return null;
      const rows = await createVerifiedPrivateCatalogueRows(read)(
        input,
        permit,
      );
      if (rows === null) return null;
      const references = includeReferences
        ? await createVerifiedArrFixtureReferences(read)(input, permit)
        : null;
      return {
        rows,
        references:
          references === null ? null : { source, kind, ...references },
      };
    });
}

/** Publish no observation without the exact approved target revision. */
export function createPrivateArrDraftPresenceEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (
    actor: string,
    target: z.infer<typeof fixtureCandidateIdentity>,
    permission: Permission,
  ) =>
    withDraft(
      actor,
      target.source,
      permission,
      async (read, input, permit, revision) => {
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== target.kind)
          return null;
        const presence = await createVerifiedArrFixturePresence(read, target)(
          input,
          permit,
        );
        return {
          revision,
          presence: presence ?? { state: "unavailable" as const },
        };
      },
    );
}
/** Isolated Radarr registration snapshot shared by all collection members. */
export function createPrivateArrDraftMovieCollectionEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (actor: string, target: string, permission: Permission) =>
    withDraft(
      actor,
      target,
      permission,
      async (read, input, permit, revision) => {
        if (input.kind !== "Radarr") return null;
        const rows = await createVerifiedArrFixtureRegistration(read)(
          input,
          permit,
        );
        return { revision, rows };
      },
    );
}
export function createPrivateArrDraftMovieCollectionReferences(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (actor: string, target: string, permission: Permission) =>
    withDraft(
      actor,
      target,
      permission,
      async (read, input, permit, revision) => {
        if (input.kind !== "Radarr") return null;
        const refs = await createVerifiedArrFixtureReferences(read)(
          input,
          permit,
        );
        return {
          revision,
          references:
            refs === null
              ? null
              : { source: target, kind: "radarr" as const, ...refs },
        };
      },
    );
}
/** Capture registration, profiles and folders under one selected revision.
 * A duplicate or missing catalogue never triggers a settings read. */
export function createPrivateArrDraftDestinationEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (
    actor: string,
    target: z.infer<typeof fixtureCandidateIdentity>,
    permission: Permission,
  ) =>
    withDraft(
      actor,
      target.source,
      permission,
      async (read, input, permit, revision) => {
        const { source, kind } = target;
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind)
          return null;
        const rows = await createVerifiedArrFixtureRegistration(read)(
          input,
          permit,
        );
        const registration = rows === null ? null : { source, kind, rows };
        const seen =
          registration && assessFixtureRegistration(target, registration);
        const refs =
          seen?.state === "not-observed" && (await permit.canContinue())
            ? await createVerifiedArrFixtureReferences(read)(input, permit)
            : null;
        return {
          revision,
          registration,
          references: refs === null ? null : { source, kind, ...refs },
        };
      },
    );
}
/** Injectable observation for a disposable recipe only. The lookup payload
 * comes from this recipe, never from the approved instance or its credentials.
 * Registration and references remain bound to the same draft revision. */
export type DisposableTitleLookup = (
  request: z.infer<typeof fixtureTitleSearchInput>,
  signal: AbortSignal,
) => Promise<unknown>;

export function createPrivateArrDraftTitleDiscoveryEvidence(
  options: PrivateReadOptions,
  fixtureLookup: DisposableTitleLookup,
) {
  const withDraft = createPrivateRead(options);
  return async (
    actor: string,
    request: z.infer<typeof fixtureTitleSearchInput>,
    permission: Permission,
    preview: boolean,
  ) => {
    const { source, kind } = request;
    const evidence = await withDraft(
      actor,
      source,
      permission,
      async (read, input, permit) => {
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind)
          return null;
        const lookup = await fixtureLookup(request, permit.signal);
        if (!preview || !(await permit.canContinue()))
          return { lookup, references: null, registration: null };
        const references = await createVerifiedArrFixtureReferences(read)(
          input,
          permit,
        );
        if (references === null)
          return { lookup, references: null, registration: null };
        const rows = await createVerifiedArrFixtureRegistration(read)(
          input,
          permit,
        );
        return {
          lookup,
          references: { source, kind, ...references },
          registration: rows === null ? null : { source, kind, rows },
        };
      },
    );
    if (evidence.state === "available")
      return { state: "available" as const, ...evidence.value };
    return evidence.state === "unavailable"
      ? { state: "unavailable" as const }
      : { state: "hidden" as const };
  };
}

/** Reads only the exact authorized revision; never contacts an Arr service. */
export function createPrivateArrDraftTitleRevision(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return async (
    actor: string,
    source: string,
    kind: "sonarr" | "radarr",
    permission: Permission,
  ) => {
    const snapshot = await withDraft(
      actor,
      source,
      permission,
      async (_read, input, _permit, revision) =>
        (input.kind === "Sonarr" ? "sonarr" : "radarr") === kind
          ? revision
          : null,
    );
    return snapshot.state === "available" ? snapshot.value : null;
  };
}

export function createPrivateArrDraftTitleVisibility(
  options: PrivateReadOptions,
) {
  const revision = createPrivateArrDraftTitleRevision(options);
  return async (...input: Parameters<typeof revision>) => {
    const exact = await revision(...input);
    return exact === null
      ? null
      : async () => (await revision(...input)) === exact;
  };
}
