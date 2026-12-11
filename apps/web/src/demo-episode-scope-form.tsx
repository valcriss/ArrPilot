import {
  demoEpisodePositionKey,
  type DemoEpisodePosition,
  type DemoSeriesEpisodes,
  type DemoSeriesSelection,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import { fetchDemoSeriesEpisodes } from "./demo-series-client";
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
  const [result, setResult] = useState<DemoSeriesEpisodes>();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [request, setRequest] = useState<readonly DemoEpisodePosition[]>();
  const [showPreview, setShowPreview] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetchDemoSeriesEpisodes(selection, controller.signal, request).then(
      (value) => {
        if (controller.signal.aborted) return;
        setResult(value);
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
  const pending =
    result === undefined ||
    (request !== undefined && result.preview === undefined);
  const preview = showPreview ? result?.preview : undefined;
  const status = pending
    ? t("sonarrFixtureLoading")
    : preview?.positions
      ? t("demoEpisodeScopeResolved", {
          episodes: preview.positions.map(episodeLabel).join(", "),
        })
      : preview?.state === "unknown-episode"
        ? t("demoEpisodeScopeUnknown")
        : result.observation === "empty"
          ? t("demoEpisodeScopeEmpty")
          : result.observation === "unavailable"
            ? t("demoEpisodeScopeUnavailable")
            : "";
  return (
    <form
      className="demo-source-filter"
      aria-label={t("demoEpisodeScopeForm")}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || result.episodes === null || selected.size === 0) return;
        const positions = result.episodes.filter((position) =>
          selected.has(demoEpisodePositionKey(position)),
        );
        if (positions.length !== selected.size) return;
        setResult({
          observation: result.observation,
          episodes: result.episodes,
        });
        setShowPreview(true);
        setRequest(positions);
      }}
    >
      {result?.observation === "observed" && (
        <fieldset disabled={pending}>
          <legend>{t("demoEpisodeScopeLegend")}</legend>
          {result.episodes?.map((position) => {
            const key = demoEpisodePositionKey(position);
            const title = episodeLabel(position);
            return (
              <div key={key}>
                <label>
                  <input
                    type="checkbox"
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
              </div>
            );
          })}
        </fieldset>
      )}
      <button type="submit" disabled={pending || selected.size === 0}>
        {t("demoSeasonScopeSubmit")}
      </button>
      {status !== "" && <p role="status">{status}</p>}
    </form>
  );
}
