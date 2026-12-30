import { productVersion } from "@arrpilot/core";
import {
  registerLocalPrivateCataloguePageTool,
  type ReadPage,
} from "./local-mcp-private-catalogue-endpoint.js";
import {
  isolatedReceiptHistoryRequest,
  isolatedReceiptHistoryResult,
  type IsolatedReceiptHistoryRequest,
  type IsolatedReceiptHistoryResult,
  isolatedNativeHistoryRequest,
  isolatedNativeHistoryResult,
  type IsolatedNativeHistoryRequest,
  type IsolatedNativeHistoryResult,
} from "../application/isolated-arr-history.js";
import { z } from "zod";
import {
  isolatedReleasePage,
  isolatedReleasePageRequest,
  type IsolatedReleasePage,
  type IsolatedReleasePageRequest,
} from "../application/isolated-arr-release-pages.js";
import {
  demoReadInterruptionSchema,
  type DemoAdmitted,
} from "../application/demo-read-admission.js";
import {
  privateMcpMonitoringReviewInput,
  privateMonitoringListInput,
  privateMonitoringListOutput,
  type createPrivateMcpMonitoringList,
  privateMonitoringReviewOutput,
  type createPrivateMcpMonitoringReview,
} from "../application/private-monitoring-review.js";
import {
  fixtureSeriesRehearsalRead,
  fixtureSeriesRehearsalReadResult,
} from "../application/fixture-series-rehearsal.js";
import {
  fixtureMovieCollectionInput,
  fixtureMovieCollectionResult,
} from "../application/fixture-movie-collection.js";
import {
  fixtureTitleDestinationInput,
  fixtureTitleDestinationResult,
} from "../application/fixture-title-destination.js";
import {
  fixtureTitlePresenceInput,
  fixtureTitlePresenceResult,
} from "../application/fixture-title-presence.js";
import {
  fixtureTitlePagedSearchInput,
  fixtureTitlePagedResult,
  fixtureTitlePageInput,
  fixtureTitleSessionDetailInput,
  fixtureTitleSessionPreviewInput,
} from "../application/fixture-title-search-sessions.js";
import {
  fixtureTitleBatchRehearsalInput,
  fixtureTitleBatchRehearsalResult,
} from "../application/fixture-title-batch-rehearsal.js";
import {
  fixtureTitleBatchInput,
  fixtureTitleBatchResult,
  fixtureTitleBatchTimeoutMs,
} from "../application/fixture-title-discovery-batch.js";
import {
  fixtureTitleDetailResult,
  fixtureTitlePreviewResult,
} from "../application/fixture-title-discovery-preview.js";
import {
  privateCatalogueSearchInput,
  privateCatalogueSearchResult,
  privateCatalogueSelectionInput,
  privateCatalogueSelectionResult,
} from "../application/private-arr-catalogue-selection.js";
import {
  privateAdditionSimulationRequest,
  privateAdditionSimulationResult,
} from "../application/private-arr-draft-simulation.js";
import {
  localArrDiagnosticSelection,
  localArrDiagnosticSnapshot,
} from "../application/local-arr-source-diagnostics.js";
import {
  localFixtureAdditionOptionsQuery,
  localFixtureAdditionOptionsResult,
  type createLocalMcpOAuthAdditionOptions,
  type createLocalMcpOAuthAdditionPreview,
} from "../application/local-mcp-oauth-addition-preview.js";
import {
  fixtureAdditionChoiceSchema,
  fixtureAdditionPreviewSchema,
} from "../application/fixture-addition-preview.js";
import type {
  createLocalMcpPrivateArrAddition,
  createLocalMcpPrivateArrRead,
} from "../application/local-mcp-private-arr.js";
import type { createLocalMcpOAuthAccountView } from "../application/local-mcp-oauth-account-library.js";
import { createLocalMcpLibraryBrowse } from "../application/local-mcp-library-browse.js";
import {
  createMcpHandler,
  McpServer,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import {
  registerDemoFixtureAdditionBatch,
  registerDemoLibrarySourcesReadTool,
  registerDemoSeriesReadTool,
  registerDemoMissingEpisodesTool,
  registerDemoMissingFilmsTool,
  registerLocalOAuthLibraryBrowseTool,
  registerLocalOAuthPrivateSourceTool,
} from "./demo-series-mcp.js";
import { registerDemoAgenda } from "./demo-calendar-mcp.js";
import { createLocalMcpOAuthResource } from "./local-mcp-oauth-resource.js";

/** Only mounted by a dedicated local test harness. The regular server and
 * the Web demo retain their existing auth and capabilities. */
export function createLocalMcpOAuthCatalogue(options: {
  resourceOrigin: string;
  issuer: string;
  verifier: OAuthTokenVerifier;
  readIsolatedNativeHistory?: (
    auth: AuthInfo,
    input: IsolatedNativeHistoryRequest,
    signal?: AbortSignal,
  ) => Promise<DemoAdmitted<IsolatedNativeHistoryResult>>;
  readIsolatedReceiptHistory?: (
    auth: AuthInfo,
    input: IsolatedReceiptHistoryRequest,
    signal?: AbortSignal,
  ) => Promise<DemoAdmitted<IsolatedReceiptHistoryResult>>;
  readIsolatedReleasePage?: (
    auth: AuthInfo,
    input: IsolatedReleasePageRequest,
    signal: AbortSignal,
  ) => Promise<DemoAdmitted<IsolatedReleasePage>>;
  listPrivateMonitoringRules?: ReturnType<
    typeof createPrivateMcpMonitoringList
  >;
  readPrivateMonitoringRule?: ReturnType<
    typeof createPrivateMcpMonitoringReview
  >;
  privateAddition?: ReturnType<typeof createLocalMcpPrivateArrAddition>;
  readPrivateSource?: ReturnType<typeof createLocalMcpPrivateArrRead>;
  readPrivateCataloguePage?: ReadPage;
  readAccountView?: ReturnType<typeof createLocalMcpOAuthAccountView>;
  previewAdditionBatch?: ReturnType<typeof createLocalMcpOAuthAdditionPreview>;
  readAdditionOptions?: ReturnType<typeof createLocalMcpOAuthAdditionOptions>;
}) {
  const readView = options.readAccountView;
  const readPrivateSource = options.readPrivateSource;
  const previewBatch = options.previewAdditionBatch;
  const readAccountLibrary = async (auth: AuthInfo) =>
    (await readView?.(auth))?.library ?? null;
  const browse = readView
    ? createLocalMcpLibraryBrowse(readAccountLibrary)
    : undefined;
  const transport = createMcpHandler(
    ({ authInfo }) => {
      const server = new McpServer({
        name: "arrpilot-oauth-fixture-reader",
        version: productVersion,
      });
      const nativeHistory = options.readIsolatedNativeHistory;
      if (nativeHistory) {
        server.registerTool(
          "read_isolated_arr_native_history",
          {
            description:
              "Consult native history for one catalogue item in an isolated fixture. It never proves a receipt link or file presence.",
            inputSchema: isolatedNativeHistoryRequest,
            outputSchema: z.union([
              isolatedNativeHistoryResult,
              demoReadInterruptionSchema,
            ]),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const result = authInfo
              ? await nativeHistory(authInfo, input, ctx.mcpReq.signal)
              : { status: "unavailable" as const };
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      }
      const receiptHistory = options.readIsolatedReceiptHistory;
      if (receiptHistory) {
        server.registerTool(
          "read_isolated_arr_receipt_history",
          {
            description:
              "Consult an existing synthetic receipt in an isolated fixture. A separate fixture-file observation, if present, only describes a test marker. It does not verify a real media file or start a transfer.",
            inputSchema: isolatedReceiptHistoryRequest,
            outputSchema: z.union([
              isolatedReceiptHistoryResult,
              demoReadInterruptionSchema,
            ]),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const result = authInfo
              ? await receiptHistory(authInfo, input, ctx.mcpReq.signal)
              : { status: "unavailable" as const };
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      }
      const releasePage = options.readIsolatedReleasePage;
      if (releasePage) {
        server.registerTool(
          "read_isolated_arr_release_page",
          {
            description:
              "Read one page of release evidence from a disposable fixture. Reuse its session for filtering or pagination. An empty response does not verify feed health. No transfer.",
            inputSchema: isolatedReleasePageRequest,
            outputSchema: z.union([
              isolatedReleasePage,
              demoReadInterruptionSchema,
            ]),
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input, ctx) => {
            const result = authInfo
              ? await releasePage(authInfo, input, ctx.mcpReq.signal)
              : { status: "unavailable" as const };
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      }
      const reviewRule = options.readPrivateMonitoringRule;
      if (reviewRule) {
        server.registerTool(
          "review_local_suspended_monitoring_rule",
          {
            description:
              "Explain a fictional rule’s suspension and saved condition for its owner. No external verification, changes, or permission to resume.",
            inputSchema: privateMcpMonitoringReviewInput,
            outputSchema: privateMonitoringReviewOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input) => {
            const result =
              authInfo === undefined
                ? { state: "not-visible" as const }
                : await reviewRule(authInfo, input);
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      }
      const listRules = options.listPrivateMonitoringRules;
      if (listRules) {
        server.registerTool(
          "list_local_suspended_monitoring_rules",
          {
            description:
              "List local fictional suspended rules for one authorized source. Use the returned next anchor with the same source. No external verification or changes.",
            inputSchema: privateMonitoringListInput,
            outputSchema: privateMonitoringListOutput,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (input) => {
            const result =
              authInfo === undefined
                ? { state: "not-visible" as const }
                : await listRules(authInfo, input);
            return {
              content: [{ type: "text", text: JSON.stringify(result) }],
              structuredContent: result,
            };
          },
        );
      }
      if (options.readPrivateCataloguePage)
        registerLocalPrivateCataloguePageTool(
          server,
          authInfo,
          options.readPrivateCataloguePage,
        );
      if (readPrivateSource) {
        registerLocalOAuthPrivateSourceTool(server, (source, signal) =>
          authInfo === undefined
            ? Promise.resolve(null)
            : readPrivateSource(authInfo, source, signal),
        );
        const review = options.privateAddition;
        if (review) {
          const annotations = {
            readOnlyHint: true,
            destructiveHint: false,
            openWorldHint: false,
          };
          const reply = (result: Record<string, unknown> | null) =>
            result === null
              ? {
                  isError: true,
                  content: [
                    {
                      type: "text" as const,
                      text: "Private fixture preview unavailable.",
                    },
                  ],
                }
              : {
                  content: [
                    { type: "text" as const, text: JSON.stringify(result) },
                  ],
                  structuredContent: result,
                };
          const discovery = review.discovery;
          if (discovery) {
            server.registerTool(
              "rehearse_disposable_arr_title_batch",
              {
                description:
                  "Explicitly rehearse an observed batch after user confirmation. No media or Arr state changes; repeats only recover the same eligible receipt.",
                inputSchema: fixtureTitleBatchRehearsalInput,
                outputSchema: fixtureTitleBatchRehearsalResult,
                annotations: {
                  ...annotations,
                  readOnlyHint: false,
                  idempotentHint: true,
                },
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.rehearse(
                        authInfo,
                        input,
                        AbortSignal.timeout(fixtureTitleBatchTimeoutMs),
                      ),
                ),
            );
            server.registerTool(
              "preview_disposable_arr_title_batch",
              {
                description:
                  "Recheck up to eight explicitly selected fixture titles and destinations; reports each row separately and never adds or downloads media.",
                inputSchema: fixtureTitleBatchInput,
                outputSchema: fixtureTitleBatchResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.batch(
                        authInfo,
                        input,
                        AbortSignal.timeout(fixtureTitleBatchTimeoutMs),
                      ),
                ),
            );
            server.registerTool(
              "search_disposable_arr_titles",
              {
                description:
                  "Search the isolated test metadata fixture by title and optional year. No external provider is contacted.",
                inputSchema: fixtureTitlePagedSearchInput,
                outputSchema: fixtureTitlePagedResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.search(
                        authInfo,
                        input,
                        AbortSignal.timeout(6000),
                      ),
                ),
            );
            server.registerTool(
              "page_disposable_arr_title_search",
              {
                description:
                  "Read a numbered page from an authorized fixture search, holding the same observation for up to 30 minutes.",
                inputSchema: fixtureTitlePageInput,
                outputSchema: fixtureTitlePagedResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.page(
                        authInfo,
                        input,
                        AbortSignal.timeout(6000),
                      ),
                ),
            );
            server.registerTool(
              "read_disposable_arr_title_detail",
              {
                description:
                  "Read observed details for an exact, previously shown fixture result. Missing fields are null; no external provider or image is loaded.",
                inputSchema: fixtureTitleSessionDetailInput,
                outputSchema: fixtureTitleDetailResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.detail(
                        authInfo,
                        input,
                        AbortSignal.timeout(6000),
                      ),
                ),
            );
            server.registerTool(
              "compare_disposable_arr_title_presence",
              {
                description:
                  "Compare an exact previously shown title across up to eight requested test sources of the same kind. Hidden sources are omitted. No changes or downloads.",
                inputSchema: fixtureTitlePresenceInput,
                outputSchema: fixtureTitlePresenceResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.presence(
                        authInfo,
                        input,
                        AbortSignal.timeout(fixtureTitleBatchTimeoutMs),
                      ),
                ),
            );
            if (discovery.seriesRehearsalAvailable)
              server.registerTool(
                "read_disposable_arr_series_rehearsal",
                {
                  description:
                    "Read series confirmed in a private rehearsal catalogue for the authorized Sonarr fixture. Rows are not native Sonarr registrations. No changes or downloads.",
                  inputSchema: fixtureSeriesRehearsalRead,
                  outputSchema: fixtureSeriesRehearsalReadResult,
                  annotations,
                },
                async (input) =>
                  reply(
                    authInfo === undefined
                      ? null
                      : await discovery.seriesRehearsal(
                          authInfo,
                          input,
                          AbortSignal.timeout(6000),
                        ),
                  ),
              );
            server.registerTool(
              "preview_disposable_arr_movie_collection",
              {
                description:
                  "Read an observed collection on an authorized Radarr test source. Use its revision and explicit member IDs to read destination references, review an exact profile and folder, then explicitly confirm a simulation with the returned review proof. Recorded rehearsal films, when present, are read-only and separate from observed Arr films. Never changes Arr.",
                inputSchema: fixtureMovieCollectionInput,
                outputSchema: fixtureMovieCollectionResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.movieCollection(
                        authInfo,
                        input,
                        AbortSignal.timeout(13000),
                      ),
                ),
            );
            server.registerTool(
              "prepare_disposable_arr_title_on_destination",
              {
                description:
                  "Read another authorized test destination for this exact search result, then preview only its explicit profile and folder with the returned proof. Never changes Arr.",
                inputSchema: fixtureTitleDestinationInput,
                outputSchema: fixtureTitleDestinationResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.destination(
                        authInfo,
                        input,
                        AbortSignal.timeout(13000),
                      ),
                ),
            );
            server.registerTool(
              "preview_disposable_arr_title_selection",
              {
                description:
                  "Preview the selected fixture title with current registration, profile, folder and observed seasons. No addition or download.",
                inputSchema: fixtureTitleSessionPreviewInput,
                outputSchema: fixtureTitlePreviewResult,
                annotations,
              },
              async (input) =>
                reply(
                  authInfo === undefined
                    ? null
                    : await discovery.preview(
                        authInfo,
                        input,
                        AbortSignal.timeout(6000),
                      ),
                ),
            );
          }
          server.registerTool(
            "list_private_arr_fixture_addition_options",
            {
              description:
                "See synthetic title choices and observed profiles and folders for this approved test draft. No catalogue lookup or writes.",
              inputSchema: localFixtureAdditionOptionsQuery,
              outputSchema: localFixtureAdditionOptionsResult,
              annotations,
            },
            async (input) =>
              reply(
                authInfo === undefined
                  ? null
                  : await review.options(
                      authInfo,
                      input,
                      AbortSignal.timeout(6000),
                    ),
              ),
          );
          server.registerTool(
            "preview_private_arr_fixture_addition",
            {
              description:
                "Recheck the chosen synthetic title, profile, folder and season intent on the same approved draft. Nothing is added or downloaded.",
              inputSchema: fixtureAdditionChoiceSchema,
              outputSchema: fixtureAdditionPreviewSchema,
              annotations,
            },
            async (input) =>
              reply(
                authInfo === undefined
                  ? null
                  : await review.preview(
                      authInfo,
                      input,
                      AbortSignal.timeout(6000),
                    ),
              ),
          );
          server.registerTool(
            "simulate_private_arr_fixture_addition",
            {
              description:
                "Rehearse the exact reviewed fixture preview only after explicit user confirmation. Supply a UUID request ID and the unmodified preview. No Arr write, search or download occurs. Repeat an identical request within ten minutes to retrieve the same rehearsal receipt.",
              inputSchema: privateAdditionSimulationRequest,
              outputSchema: privateAdditionSimulationResult,
              annotations: {
                ...annotations,
                readOnlyHint: false,
                idempotentHint: true,
              },
            },
            async (input) =>
              reply(
                authInfo === undefined
                  ? null
                  : await review.simulate(
                      authInfo,
                      input,
                      AbortSignal.timeout(6000),
                    ),
              ),
          );
          server.registerTool(
            "search_private_arr_fixture_catalogue",
            {
              description:
                "Search the existing approved local fixture catalogue by title or exact ID (tvdb:123 for Sonarr, tmdb:123 for Radarr), with an optional year. No external lookup, releases, or downloads.",
              inputSchema: privateCatalogueSearchInput,
              outputSchema: privateCatalogueSearchResult,
              annotations,
            },
            async (input) =>
              reply(
                authInfo === undefined
                  ? null
                  : await review.catalogueSearch(
                      authInfo,
                      input,
                      AbortSignal.timeout(6000),
                    ),
              ),
          );
          server.registerTool(
            "preview_private_arr_fixture_catalogue_selection",
            {
              description:
                "Recheck the exact selected library copy, its observed seasons and the chosen references. It does not modify the existing copy or simulate an addition.",
              inputSchema: privateCatalogueSelectionInput,
              outputSchema: privateCatalogueSelectionResult,
              annotations,
            },
            async (input) =>
              reply(
                authInfo === undefined
                  ? null
                  : await review.cataloguePreview(
                      authInfo,
                      input,
                      AbortSignal.timeout(6000),
                    ),
              ),
          );
        }
      } else if (!readView) {
        registerDemoSeriesReadTool(server);
      } else {
        registerDemoLibrarySourcesReadTool(server, async () =>
          authInfo === undefined ? null : readAccountLibrary(authInfo),
        );
        registerDemoMissingFilmsTool(server, async () =>
          authInfo === undefined
            ? null
            : ((await readView(authInfo))?.missingFilms ?? null),
        );
        registerDemoMissingEpisodesTool(server, async () =>
          authInfo === undefined
            ? null
            : ((await readView(authInfo))?.missingEpisodes ?? null),
        );
        registerDemoAgenda(server, async () =>
          authInfo === undefined
            ? null
            : ((await readView(authInfo))?.calendar ?? null),
        );
        server.registerTool(
          "get_demo_source_diagnostics",
          {
            description:
              "Consult an authorized local Arr fixture check. A responding API does not guarantee its catalogue or queue, and an unsupported observed version does not prove compatibility. Unknown or unapproved source IDs return no source details. No scheduled probes or configuration changes.",
            inputSchema: localArrDiagnosticSelection,
            outputSchema: localArrDiagnosticSnapshot,
            annotations: {
              readOnlyHint: true,
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async ({ source }) => {
            const snapshot =
              authInfo === undefined
                ? null
                : ((await readView(authInfo, source))?.diagnostics ?? null);
            return snapshot === null
              ? {
                  isError: true,
                  content: [
                    {
                      type: "text",
                      text: "Demo source diagnostics unavailable.",
                    },
                  ],
                }
              : {
                  content: [{ type: "text", text: JSON.stringify(snapshot) }],
                  structuredContent: snapshot,
                };
          },
        );
        const readOptions = options.readAdditionOptions;
        if (readOptions)
          server.registerTool(
            "list_demo_addition_options",
            {
              description:
                "Read synthetic candidate identities, seasons, quality profiles and root folders for one authorized test source. Pick a specific ID and year if titles match. Results are preview inputs, not an external catalogue lookup or an action.",
              inputSchema: localFixtureAdditionOptionsQuery,
              outputSchema: localFixtureAdditionOptionsResult,
              annotations: {
                readOnlyHint: true,
                destructiveHint: false,
                openWorldHint: false,
              },
            },
            async (input) => {
              const snapshot =
                authInfo === undefined
                  ? null
                  : await readOptions(authInfo, input);
              return snapshot === null
                ? {
                    isError: true,
                    content: [
                      {
                        type: "text",
                        text: "Demo addition options unavailable.",
                      },
                    ],
                  }
                : {
                    content: [{ type: "text", text: JSON.stringify(snapshot) }],
                    structuredContent: snapshot,
                  };
            },
          );
        if (previewBatch)
          registerDemoFixtureAdditionBatch(server, (input) =>
            authInfo === undefined
              ? Promise.resolve(null)
              : previewBatch(authInfo, input),
          );
        if (browse)
          registerLocalOAuthLibraryBrowseTool(server, async (query) =>
            authInfo === undefined
              ? { kind: "unavailable" }
              : browse(authInfo, query),
          );
      }
      return server;
    },
    { maxRequestBodySize: 256 * 1024 },
  );
  return {
    fetch: createLocalMcpOAuthResource({
      ...options,
      read: (request, authInfo) => {
        if (request.method !== "POST")
          return Promise.resolve(
            new Response(null, { status: 405, headers: { Allow: "POST" } }),
          );
        return transport.fetch(request, { authInfo });
      },
    }),
    close: transport.close,
  };
}
