import {
  demoEpisodePositionKey,
  type DemoEpisodePosition,
  type DemoEpisodeMonitoringMode,
  type DemoSonarrIntentPreview,
  type DemoSonarrIntentRequest,
  type DemoSeriesSelection,
} from "@arrpilot/core";
import { useEffect, useId, useState } from "react";
import { DemoEpisodeReleaseComparison } from "./demo-episode-release-comparison";
import { fetchDemoSeriesEpisodes } from "./demo-series-client";
import {
  DemoSonarrIntentFields,
  DemoSonarrIntentSummary,
} from "./demo-sonarr-intent-fields";
import type { Copy } from "./i18n";

function episodeLabel({ season, episode }: DemoEpisodePosition) {
  return (
    "S" +
    String(season).padStart(2, "0") +
    "E" +
    String(episode).padStart(2, "0")
  );
}

export function DemoEpisodeScopeForm({
  t,
  selection,
  onHidden,
}: {
  t: Copy;
  selection: DemoSeriesSelection;
  onHidden: () => void;
}) {
  type Response = Awaited<ReturnType<typeof fetchDemoSeriesEpisodes>>;
  type Request = {
    positions?: readonly DemoEpisodePosition[] | undefined;
    intent: DemoSonarrIntentRequest;
    monitoringMode?: DemoEpisodeMonitoringMode | undefined;
    monitoringSeasons?: readonly number[] | undefined;
  };
  const [monitoringMode, setMonitoringMode] =
    useState<DemoEpisodeMonitoringMode>();
  const [bySeason, setBySeason] = useState(false);
  const [chosenSeasons, setChosenSeasons] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const [intent, setIntent] = useState<DemoSonarrIntentRequest>({});
  const [request, setRequest] = useState<Request>({ intent: {} });
  const [record, setRecord] = useState<{ request: Request; value: Response }>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [showPreview, setShowPreview] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetchDemoSeriesEpisodes(
      selection,
      controller.signal,
      request.positions,
      request.intent,
      request.monitoringMode,
      request.monitoringSeasons,
    ).then(
      (value) => {
        if (controller.signal.aborted) return;
        setRecord({ request, value });
        if (
          value.observation !== "observed" ||
          (value.preview !== undefined && value.preview.state !== "resolved")
        )
          setSelected(new Set());
        if (
          value.observation !== "observed" ||
          value.monitoringPreview?.state === "unknown-season"
        )
          setChosenSeasons(new Set());
      },
      () => {
        if (!controller.signal.aborted) onHidden();
      },
    );
    return () => controller.abort();
  }, [selection, onHidden, request]);
  const rowPrefix = useId();
  const result = record?.value;
  const pending = record?.request !== request;
  const comparesSeasons = bySeason && monitoringMode !== undefined;
  const seasonNumbers = [
    ...new Set(result?.episodes?.map(({ season }) => season)),
  ];
  const ready = comparesSeasons
    ? chosenSeasons.size > 0
    : selected.size > 0 ||
      (monitoringMode === undefined &&
        (intent.monitor !== undefined || intent.search !== undefined));
  const comparison = showPreview ? result?.monitoringPreview : undefined;
  const preview = showPreview ? result?.preview : undefined;
  const intentPreview: DemoSonarrIntentPreview | undefined = showPreview
    ? result?.intentPreview
    : undefined;
  const status = pending
    ? t("sonarrFixtureLoading")
    : preview?.positions
      ? t("demoEpisodeScopeResolved", {
          episodes: preview.positions.map(episodeLabel).join(", "),
        })
      : preview?.state === "unknown-episode"
        ? t("demoEpisodeScopeUnknown")
        : result?.observation === "empty"
          ? t("demoEpisodeScopeEmpty")
          : result?.observation === "unavailable"
            ? t("demoEpisodeScopeUnavailable")
            : "";
  return (
    <form
      className="demo-source-filter"
      aria-label={t("demoEpisodeScopeForm")}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || !ready || !result) return;
        const positions = comparesSeasons
          ? []
          : (result.episodes?.filter((position) =>
              selected.has(demoEpisodePositionKey(position)),
            ) ?? []);
        const seasons = comparesSeasons
          ? seasonNumbers.filter((n) => chosenSeasons.has(n))
          : undefined;
        if (
          comparesSeasons
            ? seasons?.length !== chosenSeasons.size
            : positions.length !== selected.size
        )
          return;
        setShowPreview(true);
        setRequest({
          positions: positions.length === 0 ? undefined : positions,
          intent: monitoringMode === undefined ? intent : {},
          monitoringMode,
          monitoringSeasons: seasons,
        });
      }}
    >
      {!comparesSeasons && result?.observation === "observed" && (
        <fieldset disabled={pending}>
          <legend>{t("demoEpisodeScopeLegend")}</legend>
          {result.episodes?.map((position, index) => {
            const key = demoEpisodePositionKey(position);
            const title = episodeLabel(position);
            const facts = pending
              ? undefined
              : result.observations?.episodes[index];
            const detailId = `${rowPrefix}-${index}`;
            return (
              <div key={key}>
                <label>
                  <input
                    type="checkbox"
                    aria-describedby={
                      facts === undefined ? undefined : detailId
                    }
                    checked={selected.has(key)}
                    onChange={(event) => {
                      const next = new Set(selected);
                      if (event.target.checked) next.add(key);
                      else next.delete(key);
                      setSelected(next);
                      setShowPreview(false);
                    }}
                  />{" "}
                  {position.season === 0
                    ? t("demoEpisodeScopeSpecial", { title })
                    : title}
                </label>
                {facts !== undefined && (
                  <small id={detailId} className="demo-episode-facts">
                    {t(
                      !facts.monitored
                        ? "demoEpisodeNotMonitored"
                        : facts.effectivelyMonitored
                          ? "demoEpisodeMonitored"
                          : "demoEpisodeSeriesPaused",
                    )}
                    {" · "}
                    {t(
                      facts.hasFile
                        ? "demoEpisodeFilePresent"
                        : "demoEpisodeNoFile",
                    )}
                  </small>
                )}
                {facts?.fileComparisonAvailable && (
                  <DemoEpisodeReleaseComparison
                    scope={{
                      source: selection.source,
                      seriesId: selection.seriesId,
                      season: position.season,
                      episode: position.episode,
                    }}
                    t={t}
                  />
                )}
              </div>
            );
          })}
        </fieldset>
      )}
      {comparesSeasons && result?.observation === "observed" && (
        <fieldset disabled={pending}>
          <legend>{t("demoEpisodeMonitoringChooseSeasons")}</legend>
          {seasonNumbers.map((number) => (
            <div key={number}>
              <label>
                <input
                  type="checkbox"
                  checked={chosenSeasons.has(number)}
                  onChange={(event) => {
                    const next = new Set(chosenSeasons);
                    if (event.target.checked) next.add(number);
                    else next.delete(number);
                    setChosenSeasons(next);
                    setShowPreview(false);
                  }}
                />{" "}
                {number === 0
                  ? t("demoSeasonScopeSpecials")
                  : t("demoEpisodeMonitoringSeasonNumber", { number })}
              </label>
            </div>
          ))}
        </fieldset>
      )}
      <label>
        {t("demoEpisodeMonitoringMode")}{" "}
        <select
          value={monitoringMode ?? ""}
          onChange={(event) => {
            const value = event.target.value;
            setMonitoringMode(
              value === "additive" || value === "exclusive" ? value : undefined,
            );
            setShowPreview(false);
          }}
        >
          <option value="">{t("demoEpisodeMonitoringUnset")}</option>
          <option value="additive">
            {t(
              comparesSeasons
                ? "demoEpisodeMonitoringAdditiveSeasons"
                : "demoEpisodeMonitoringAdditive",
            )}
          </option>
          <option value="exclusive">
            {t(
              comparesSeasons
                ? "demoEpisodeMonitoringExclusiveSeasons"
                : "demoEpisodeMonitoringExclusive",
            )}
          </option>
        </select>
      </label>
      {monitoringMode !== undefined && (
        <label>
          {t("demoEpisodeMonitoringScope")}{" "}
          <select
            value={comparesSeasons ? "seasons" : "episodes"}
            onChange={(event) => {
              setBySeason(event.target.value === "seasons");
              setChosenSeasons(new Set());
              setShowPreview(false);
            }}
          >
            <option value="episodes">
              {t("demoEpisodeMonitoringByEpisode")}
            </option>
            <option value="seasons">
              {t("demoEpisodeMonitoringBySeason")}
            </option>
          </select>
        </label>
      )}
      {monitoringMode === undefined && (
        <DemoSonarrIntentFields
          t={t}
          intent={intent}
          onChange={(value) => {
            setIntent(value);
            setShowPreview(false);
          }}
        />
      )}
      <button type="submit" disabled={pending || !ready}>
        {t("demoSeasonScopeSubmit")}
      </button>
      {(status !== "" ||
        intentPreview !== undefined ||
        comparison !== undefined) && (
        <div role="status">
          {status !== "" && <p>{status}</p>}
          {!pending && comparison !== undefined && (
            <>
              {comparison.state === "unavailable" ? (
                <p>{t("demoEpisodeMonitoringUnavailable")}</p>
              ) : comparison.state === "unknown-season" ? (
                <p>{t("demoSeasonScopeUnknown")}</p>
              ) : comparison.effects === null ? (
                <p>{t("demoEpisodeMonitoringNeedsSelection")}</p>
              ) : (
                <>
                  <p>{t("demoEpisodeMonitoringObservedOnly")}</p>
                  {comparison.seasons !== undefined && (
                    <p>
                      {t("demoEpisodeMonitoringSeasonsSelected", {
                        episodes: comparison.seasons
                          .map((n) => "S" + String(n).padStart(2, "0"))
                          .join(", "),
                      })}{" "}
                      {!comparison.seasons.includes(0) &&
                        t("demoEpisodeMonitoringSpecialsPreserved")}
                    </p>
                  )}
                  {result?.observations?.seriesMonitored === false && (
                    <p>{t("demoEpisodeMonitoringSeriesInactive")}</p>
                  )}
                  <ul>
                    {comparison.effects.map((row) => (
                      <li key={demoEpisodePositionKey(row)}>
                        {t(
                          row.effect === "enable"
                            ? "demoEpisodeMonitoringEnable"
                            : row.effect === "keep"
                              ? "demoEpisodeMonitoringKeep"
                              : "demoEpisodeMonitoringDisable",
                          { episode: episodeLabel(row) },
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
          {!pending && intentPreview !== undefined && (
            <DemoSonarrIntentSummary t={t} preview={intentPreview} />
          )}
        </div>
      )}
    </form>
  );
}
