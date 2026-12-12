import { Panel, StatusBadge } from "@arrpilot/ui";
import {
  maxDemoSeriesReviewBatch,
  type DemoSeriesBatchItem,
  type DemoSeriesMonitoringBatchItem,
  type DemoMixedMonitoringBatchItem,
} from "@arrpilot/core";
import type {
  DemoLibraryPage,
  DemoMovie,
  DemoSeries,
  DemoSeriesSeasons,
  DemoSeriesSelection as ExactSeries,
} from "@arrpilot/core";
import { useCallback, useEffect, useState } from "react";
import {
  searchDemoLibrary,
  fetchDemoSeriesSeasons,
  fetchDemoMovies,
  fetchDemoSeries,
} from "./demo-series-client";
import { DemoSeasonScopeForm } from "./demo-season-scope-form";
import { DemoEpisodeScopeForm } from "./demo-episode-scope-form";
import { DemoSeriesMonitoringActivation } from "./demo-series-monitoring-activation";
import { DemoSeriesMonitoringPause } from "./demo-series-monitoring-pause";
import { DemoSeriesBatchPanel } from "./demo-series-batch-panel";
import { DemoSeriesSettingsForm } from "./demo-series-settings-form";
import type { Copy, Message } from "./i18n";

export type DemoSeriesSelection = { source: string; seriesId: number };

type Row = (DemoSeries | DemoMovie) & { source?: string };

type State =
  | { kind: "loading" }
  | { kind: "error" }
  | {
      kind: "ready";
      media: Row[];
      unavailable: string[];
      nextCursor: string | null;
    };

function normalize(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function DemoCataloguePanel({
  t,
  query,
  kind,
  multisource = false,
  onMissingEpisodes,
  onOpenAgenda,
  monitoringSelection,
}: {
  t: Copy;
  query: string;
  kind: "series" | "movies";
  multisource?: boolean;
  monitoringSelection?:
    | {
        items: readonly DemoMixedMonitoringBatchItem[];
        add: (item: DemoMixedMonitoringBatchItem) => void;
      }
    | undefined;
  onOpenAgenda?: ((selection: DemoSeriesSelection) => void) | undefined;
  onMissingEpisodes?: ((selection: DemoSeriesSelection) => void) | undefined;
}) {
  const movies = kind === "movies";
  const [record, setRecord] = useState<{ key: string; state: State }>();
  const [source, setSource] = useState("");
  const [yearText, setYearText] = useState("");
  const year = /^[1-9][0-9]{3}$/.test(yearText) ? Number(yearText) : undefined;
  const [choice, setChoice] = useState<{
    key: string;
    selection: ExactSeries;
    attempt: number;
    expectedMonitored: boolean;
  }>();
  const monitoringBatch = monitoringSelection?.items ?? [];
  const monitoringBatchFull =
    monitoringBatch.length >= maxDemoSeriesReviewBatch;
  const [batch, setBatch] = useState<readonly DemoSeriesBatchItem[]>([]);
  const [batchFeedback, setBatchFeedback] = useState<Message>();
  function addBatchItem(item: DemoSeriesBatchItem) {
    if (
      batch.some(
        ({ source, seriesId }) =>
          source === item.source && seriesId === item.seriesId,
      )
    ) {
      setBatchFeedback("demoSeriesBatchDuplicate");
      return;
    }
    if (batch.length >= maxDemoSeriesReviewBatch) {
      setBatchFeedback("demoSeriesBatchLimit");
      return;
    }
    setBatch([...batch, item]);
    setBatchFeedback(undefined);
  }
  const [sources, setSources] = useState<DemoLibraryPage["sources"]>([]);
  const serverQuery = multisource ? query : "";
  const scope = JSON.stringify([source, serverQuery, yearText]);
  const [nav, setNav] = useState<{ scope: string; history: string[] }>({
    scope: "",
    history: [],
  });
  if (nav.scope !== scope) setNav({ scope, history: [] });
  const history = nav.scope === scope ? nav.history : [];
  const cursor = history.at(-1);
  const requestKey = multisource ? JSON.stringify([scope, cursor]) : "";
  const state: State =
    record?.key === requestKey ? record.state : { kind: "loading" };
  if (choice !== undefined && choice.key !== requestKey) setChoice(undefined);
  const pageNumber = history.length + 1;
  const selected = choice?.key === requestKey ? choice : undefined;

  useEffect(() => {
    const controller = new AbortController();
    const update = (state: State) => {
      if (!controller.signal.aborted) setRecord({ key: requestKey, state });
    };
    const gone = () => update({ kind: "error" });
    if (multisource) {
      void searchDemoLibrary(
        {
          kind: movies ? "radarr" : "sonarr",
          ...(source === "" ? {} : { source }),
          ...(cursor === undefined ? {} : { after: cursor }),
          title: serverQuery,
          ...(year === undefined ? {} : { year }),
          limit: 3,
        },
        controller.signal,
      ).then(({ rows, sources, nextCursor }) => {
        if (controller.signal.aborted) return;
        setSources(sources);
        update({
          kind: "ready",
          media: rows.map(({ media, source }) => ({ ...media, source })),
          unavailable: sources
            .filter(
              ({ id, status }) =>
                status === "unavailable" && (source === "" || source === id),
            )
            .map(({ id }) => id),
          nextCursor,
        });
      }, gone);
    } else {
      void (movies ? fetchDemoMovies : fetchDemoSeries)(controller.signal).then(
        (media) =>
          update({ kind: "ready", media, unavailable: [], nextCursor: null }),
        gone,
      );
    }
    return () => controller.abort();
  }, [movies, multisource, requestKey, source, serverQuery, cursor, year]);

  const rows =
    state.kind === "ready"
      ? multisource
        ? state.media
        : state.media.filter(({ title }) =>
            normalize(title).includes(normalize(query)),
          )
      : [];
  return (
    <Panel
      title={t(movies ? "radarrFixtureTitle" : "sonarrFixtureTitle")}
      note={t("sonarrFixtureNote")}
    >
      {multisource && !movies && (
        <label className="demo-source-filter">
          {t("demoSeriesSearchYear")}
          <input
            type="text"
            inputMode="numeric"
            value={yearText}
            maxLength={4}
            onChange={(event) => {
              setChoice(undefined);
              setYearText(event.target.value.replace(/[^0-9]/g, ""));
            }}
          />
        </label>
      )}
      {multisource && (
        <label className="demo-source-filter">
          {t("demoSource")}
          <select
            value={source}
            onChange={(event) => {
              setChoice(undefined);
              setSource(event.target.value);
              setNav({ scope: "", history: [] });
            }}
            disabled={sources.length === 0}
          >
            <option value="">{t("demoAllSources")}</option>
            {sources.map(({ id, status }) => (
              <option value={id} key={id}>
                {id}
                {status === "unavailable"
                  ? " (" + t("demoUnavailable") + ")"
                  : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {state.kind === "ready" && state.unavailable.length > 0 && (
        <p role="status">
          {t("demoUnavailableSources")} {state.unavailable.join(", ")}
        </p>
      )}
      {state.kind === "loading" ? (
        <p className="empty" role="status">
          {t(movies ? "radarrFixtureLoading" : "sonarrFixtureLoading")}
        </p>
      ) : state.kind === "error" ? (
        <p className="empty" role="alert">
          {t(movies ? "radarrFixtureError" : "sonarrFixtureError")}
        </p>
      ) : rows.length === 0 ? (
        <p className="empty" role="status">
          {t(
            state.unavailable.length > 0 ? "demoNoAvailableResults" : "noMatch",
          )}
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">{t("content")}</th>
              <th scope="col">{t("status")}</th>
              {movies && <th scope="col">{t("radarrFixtureFile")}</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.source ? row.source + ":" + row.id : row.id}>
                <td>
                  <strong>{row.title}</strong>
                  <small>{row.year}</small>
                  {row.source && <small>{row.source}</small>}
                  {movies &&
                    row.source !== undefined &&
                    monitoringSelection !== undefined &&
                    (() => {
                      const queued = monitoringBatch.some(
                        (item) =>
                          item.kind === "movie" &&
                          item.source === row.source &&
                          item.movieId === row.id,
                      );
                      return (
                        <button
                          type="button"
                          className="link demo-series-shortcut"
                          disabled={queued || monitoringBatchFull}
                          onClick={() => {
                            if (row.source !== undefined)
                              monitoringSelection.add({
                                kind: "movie",
                                source: row.source,
                                movieId: row.id,
                                title: row.title,
                                year: row.year,
                                expectedMonitored: row.monitored,
                              });
                          }}
                        >
                          {t(
                            queued
                              ? "demoMonitoringBatchQueued"
                              : monitoringBatchFull
                                ? "demoSeriesBatchLimit"
                                : "demoMonitoringBatchAdd",
                          )}
                        </button>
                      );
                    })()}
                  {!movies && row.source !== undefined && onMissingEpisodes && (
                    <button
                      className="link demo-series-shortcut"
                      type="button"
                      aria-label={t("demoSeriesShowSeasonsOf", {
                        title:
                          row.title + " · " + row.year + " · " + row.source,
                      })}
                      onClick={() => {
                        if (row.source === undefined) return;
                        const selection = {
                          source: row.source,
                          seriesId: row.id,
                          title: row.title,
                          year: row.year,
                        };
                        setChoice((previous) => ({
                          key: requestKey,
                          selection,
                          expectedMonitored: row.monitored,
                          attempt: (previous?.attempt ?? 0) + 1,
                        }));
                      }}
                    >
                      {t("demoSeriesShowSeasons")}
                    </button>
                  )}
                  {!movies && row.source !== undefined && onOpenAgenda && (
                    <button
                      className="link demo-series-shortcut"
                      type="button"
                      aria-label={t("demoCalendarSeriesShortcutLabel", {
                        title: row.title + " · " + row.source + " · #" + row.id,
                      })}
                      onClick={() => {
                        if (row.source !== undefined)
                          onOpenAgenda({
                            source: row.source,
                            seriesId: row.id,
                          });
                      }}
                    >
                      {t("demoCalendarSeriesShortcut")}
                    </button>
                  )}
                  {row.source !== undefined && onMissingEpisodes && (
                    <button
                      className="link demo-series-shortcut"
                      type="button"
                      aria-label={t("demoMissingSeriesShortcutLabel", {
                        title: row.title + " · " + row.source + " · #" + row.id,
                      })}
                      onClick={() => {
                        if (row.source !== undefined)
                          onMissingEpisodes({
                            source: row.source,
                            seriesId: row.id,
                          });
                      }}
                    >
                      {t("demoMissingSeriesShortcut")}
                    </button>
                  )}
                </td>
                <td>
                  <StatusBadge tone={row.monitored ? "ok" : ""}>
                    {t(
                      movies
                        ? row.monitored
                          ? "radarrFixtureMonitored"
                          : "radarrFixtureUnmonitored"
                        : row.monitored
                          ? "sonarrFixtureMonitored"
                          : "sonarrFixtureUnmonitored",
                    )}
                  </StatusBadge>
                </td>
                {movies && "hasFile" in row && (
                  <td>
                    {t(
                      row.hasFile
                        ? "radarrFixtureAvailable"
                        : "radarrFixtureMissing",
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {selected &&
        rows.some(
          (row) =>
            row.source === selected.selection.source &&
            row.id === selected.selection.seriesId &&
            row.title === selected.selection.title &&
            row.year === selected.selection.year,
        ) && (
          <ExactSeasons
            key={JSON.stringify([selected.selection, selected.attempt])}
            t={t}
            selection={selected.selection}
            onQueueReview={addBatchItem}
            onQueueMonitoring={
              monitoringSelection
                ? (item) => monitoringSelection.add({ ...item, kind: "series" })
                : undefined
            }
            monitoringBatchFull={monitoringBatchFull}
            monitoringQueued={monitoringBatch.some(
              (item) =>
                item.kind === "series" &&
                item.source === selected.selection.source &&
                item.seriesId === selected.selection.seriesId,
            )}

            expectedMonitored={selected.expectedMonitored}
          />
        )}
      {multisource && !movies && (
        <DemoSeriesBatchPanel
          t={t}
          items={batch}
          feedback={batchFeedback}
          onRemove={(index) => {
            setBatch(batch.filter((_, n) => n !== index));
            setBatchFeedback(undefined);
          }}
        />
      )}
      {multisource && (
        <nav className="demo-pagination" aria-label={t("demoPagination")}>
          <button
            type="button"
            disabled={history.length === 0}
            onClick={() => {
              setChoice(undefined);
              setNav({ scope, history: history.slice(0, -1) });
            }}
          >
            {t("demoPrevious")}
          </button>
          <span>{t("demoPage", { value: pageNumber })}</span>
          <button
            type="button"
            disabled={state.kind !== "ready" || state.nextCursor === null}
            onClick={() => {
              setChoice(undefined);
              if (state.kind === "ready" && state.nextCursor !== null) {
                setNav({ scope, history: [...history, state.nextCursor] });
              }
            }}
          >
            {t("demoNext")}
          </button>
        </nav>
      )}
    </Panel>
  );
}

function ExactSeasons({
  expectedMonitored,
  t,
  selection,
  onQueueReview,
  onQueueMonitoring,
  monitoringQueued,
  monitoringBatchFull,
}: {
  t: Copy;
  selection: ExactSeries;
  expectedMonitored: boolean;
  onQueueReview: (item: DemoSeriesBatchItem) => void;
  onQueueMonitoring:
    ((item: DemoSeriesMonitoringBatchItem) => void) | undefined;
  monitoringQueued: boolean;
  monitoringBatchFull: boolean;
}) {
  const [result, setResult] = useState<DemoSeriesSeasons | "hidden">();
  const [panel, setPanel] = useState<"seasons" | "episodes" | "settings">(
    "seasons",
  );
  const episodes = panel === "episodes";
  const onEpisodeHidden = useCallback(() => setResult("hidden"), []);

  useEffect(() => {
    const controller = new AbortController();
    void fetchDemoSeriesSeasons(selection, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setResult(value);
      },
      () => {
        if (!controller.signal.aborted) setResult("hidden");
      },
    );
    return () => controller.abort();
  }, [selection]);
  return (
    <>
      <div role="status">
        {result === undefined ? (
          t("sonarrFixtureLoading")
        ) : result === "hidden" ? (
          t("demoSeriesSelectionNoLongerAvailable")
        ) : (
          <>
            <strong>
              {t("demoSeriesSeasonsFor", {
                title: selection.title,
                year: selection.year,
                source: selection.source,
              })}
            </strong>
            {result.observation === "observed" ? (
              <ul>
                {result.seasons.map((number) => (
                  <li key={number}>
                    {number === 0
                      ? t("demoSeriesSpecials")
                      : t("demoSeriesSeasonNumber", { number })}
                  </li>
                ))}
              </ul>
            ) : (
              <p>
                {t(
                  result.observation === "empty"
                    ? "demoSeriesNoSeasons"
                    : "demoSeriesSeasonsUnavailable",
                )}
              </p>
            )}
          </>
        )}
      </div>
      {result !== undefined && result !== "hidden" && (
        <>
          <DemoSeriesMonitoringPause
            t={t}
            selection={selection}
            expectedMonitored={expectedMonitored}
          />
          {!expectedMonitored && (
            <DemoSeriesMonitoringActivation t={t} selection={selection} />
          )}
          {onQueueMonitoring !== undefined && (
            <button
              type="button"
              className="link"
              disabled={monitoringQueued || monitoringBatchFull}
              onClick={() =>
                onQueueMonitoring({ ...selection, expectedMonitored })
              }
            >
              {t(
                monitoringQueued
                  ? "demoMonitoringBatchQueued"
                  : monitoringBatchFull
                    ? "demoSeriesBatchLimit"
                    : "demoMonitoringBatchAdd",
              )}
            </button>
          )}
          {result.observation === "observed" && (
            <button
              type="button"
              className="link"
              aria-expanded={episodes}
              onClick={() => setPanel(episodes ? "seasons" : "episodes")}
            >
              {t(episodes ? "demoEpisodeScopeReturn" : "demoEpisodeScopeOpen")}
            </button>
          )}
          <button
            type="button"
            className="link"
            aria-expanded={panel === "settings"}
            onClick={() =>
              setPanel(panel === "settings" ? "seasons" : "settings")
            }
          >
            {t(
              panel === "settings"
                ? "demoEpisodeScopeReturn"
                : "demoSeriesSettingsOpen",
            )}
          </button>
          {panel === "settings" ? (
            <DemoSeriesSettingsForm
              t={t}
              selection={selection}
              onHidden={onEpisodeHidden}
              onQueueReview={onQueueReview}
            />
          ) : episodes && result.observation === "observed" ? (
            <DemoEpisodeScopeForm
              t={t}
              selection={selection}
              onHidden={onEpisodeHidden}
            />
          ) : (
            <DemoSeasonScopeForm
              t={t}
              selection={selection}
              canChooseObserved={result.observation === "observed"}
              onSnapshot={setResult}
            />
          )}
        </>
      )}
    </>
  );
}
