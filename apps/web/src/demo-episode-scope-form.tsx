import {
  demoEpisodePositionKey,
  type DemoEpisodePosition,
  type DemoSonarrIntentPreview,
  type DemoSonarrIntentRequest,
  type DemoSeriesSelection,
} from "@arrpilot/core";
import { useEffect, useId, useState } from "react";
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
  };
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
    ).then(
      (value) => {
        if (controller.signal.aborted) return;
        setRecord({ request, value });
        if (
          value.observation !== "observed" ||
          (value.preview !== undefined && value.preview.state !== "resolved")
        )
          setSelected(new Set());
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
  const ready =
    selected.size > 0 ||
    intent.monitor !== undefined ||
    intent.search !== undefined;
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
        const positions =
          result.episodes?.filter((position) =>
            selected.has(demoEpisodePositionKey(position)),
          ) ?? [];
        if (positions.length !== selected.size) return;
        setShowPreview(true);
        setRequest({
          positions: positions.length === 0 ? undefined : positions,
          intent,
        });
      }}
    >
      {result?.observation === "observed" && (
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
              </div>
            );
          })}
        </fieldset>
      )}
      <DemoSonarrIntentFields
        t={t}
        intent={intent}
        onChange={(value) => {
          setIntent(value);
          setShowPreview(false);
        }}
      />
      <button type="submit" disabled={pending || !ready}>
        {t("demoSeasonScopeSubmit")}
      </button>
      {(status !== "" || intentPreview !== undefined) && (
        <div role="status">
          {status !== "" && <p>{status}</p>}
          {!pending && intentPreview !== undefined && (
            <DemoSonarrIntentSummary t={t} preview={intentPreview} />
          )}
        </div>
      )}
    </form>
  );
}
