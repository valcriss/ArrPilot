import {
  demoMixedMonitoringBatchPath,
  demoMonitoringHistoryIdPattern,
  demoMonitoringSimulationPath,
  demoMixedMonitoringItemKey,
  readDemoMixedMonitoringBatch,
  maxDemoMonitoringUndoBatch,
  type DemoMonitoringBatchRow,
  type DemoMonitoringBatchVisibleState,
  type DemoMixedMonitoringBatchItem,
  type DemoMixedMonitoringBatchRequest,
  type DemoSeriesMonitoringBatchResult,
} from "@arrpilot/core";
import { useState } from "react";
import type { Copy, Message } from "./i18n";
import { useDemoMonitoringPreview } from "./use-demo-monitoring-preview";

const labels = {
  "will-change": "demoMonitoringBatchWillChange",
  unchanged: "demoMonitoringBatchUnchanged",
  conflict: "demoMonitoringBatchConflict",
} as const satisfies Record<DemoMonitoringBatchVisibleState, Message>;

export function DemoSeriesMonitoringBatch({
  t,
  items,
  onRemove,
  onRemoveSource,
  recordSimulation = false,
  onReviewSimulation,
}: {
  t: Copy;
  items: readonly DemoMixedMonitoringBatchItem[];
  onRemove: (index: number) => void;
  onRemoveSource: (source: string) => void;
  recordSimulation?: boolean;
  onReviewSimulation?: (ids: readonly string[]) => void;
}) {
  const [target, setTarget] = useState<"" | "enable" | "disable">("");
  const { request, setRequest, current } = useDemoMonitoringPreview<
    DemoMixedMonitoringBatchRequest,
    DemoSeriesMonitoringBatchResult
  >(demoMixedMonitoringBatchPath, readDemoMixedMonitoringBatch);
  const pending = request !== undefined && current === undefined;
  const rows = current?.result?.rows;
  const [recording, setRecording] = useState(false);
  const [saved, setSaved] = useState<{
    request: DemoMixedMonitoringBatchRequest;
    outcome: "recorded" | "uncertain" | "rejected";
    eventIds: readonly string[] | undefined;
    retry: { nonce: string; issuedAt: string };
  }>();
  const canRecord =
    recordSimulation &&
    request !== undefined &&
    rows !== undefined &&
    rows.some(({ state }) => state === "will-change") &&
    rows.every(({ state }) => state === "unchanged" || state === "will-change");
  async function save(reviewed: DemoMixedMonitoringBatchRequest) {
    const retry =
      saved?.request === reviewed
        ? saved.retry
        : {
            nonce: globalThis.crypto.randomUUID().replaceAll("-", ""),
            issuedAt: new Date().toISOString(),
          };
    setRecording(true);
    let outcome: "recorded" | "uncertain" | "rejected" = "uncertain";
    let eventIds: readonly string[] | undefined;
    try {
      const response = await fetch(demoMonitoringSimulationPath, {
        method: "POST",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...reviewed, confirmed: true, retry }),
      });
      const result: unknown = response.ok ? await response.json() : null;
      if (typeof result === "object" && result !== null && "state" in result) {
        if (result.state === "recorded" && "eventIds" in result) {
          const ids: unknown = result.eventIds;
          const expected = rows?.filter(
            ({ state }) => state === "will-change",
          ).length;
          if (
            Array.isArray(ids) &&
            ids.length > 0 &&
            ids.length === expected &&
            ids.length <= maxDemoMonitoringUndoBatch &&
            new Set(ids).size === ids.length &&
            ids.every(
              (id: unknown): id is string =>
                typeof id === "string" &&
                demoMonitoringHistoryIdPattern.test(id),
            )
          ) {
            outcome = "recorded";
            eventIds = ids;
          }
        }
        if (result.state === "stale" || result.state === "no-changes")
          outcome = "rejected";
      }
    } catch {
      // The service may already have saved it; never retry a write automatically.
    } finally {
      setSaved({ request: reviewed, outcome, retry, eventIds });
      setRecording(false);
    }
  }
  const bySource = new Map<
    string,
    Extract<DemoMonitoringBatchRow, { observedMonitored: boolean }>[]
  >();
  // Only identify sources for rows that the server verified in the current snapshot.
  for (const row of rows ?? []) {
    const source = items[row.index]?.source;
    if (row.state === "unavailable" || source === undefined) continue;
    const group = bySource.get(source) ?? [];
    group.push(row);
    bySource.set(source, group);
  }
  const status = (
    monitored: boolean,
    kind: DemoMixedMonitoringBatchItem["kind"],
  ) =>
    kind === "movie"
      ? t(monitored ? "radarrFixtureMonitored" : "radarrFixtureUnmonitored")
      : t(monitored ? "sonarrFixtureMonitored" : "sonarrFixtureUnmonitored");
  return (
    <section
      className="demo-series-batch"
      aria-label={t("demoMonitoringBatchTitle")}
    >
      <h3>{t("demoMonitoringBatchTitle")}</h3>
      <p>{t("demoMonitoringBatchIntro")}</p>
      <ol>
        {items.map((item, index) => (
          <li key={demoMixedMonitoringItemKey(item)}>
            {t("demoSeriesBatchRow", { number: index + 1 })}{" "}
            {rows?.[index]?.state === "unavailable" && (
              <span>{t("demoSeriesBatchRowHidden")} </span>
            )}
            <button
              type="button"
              className="link"
              onClick={() => onRemove(index)}
            >
              {t("demoSeriesBatchRemove", { number: index + 1 })}
            </button>
          </li>
        ))}
      </ol>
      <form
        aria-label={t("demoMonitoringBatchTitle")}
        onSubmit={(event) => {
          event.preventDefault();
          if (target !== "")
            setRequest({ items, targetMonitored: target === "enable" });
        }}
      >
        <label>
          {t("demoMonitoringBatchTarget")}{" "}
          <select
            value={target}
            onChange={(event) => {
              const value = event.target.value;
              setRequest(undefined);
              setTarget(value === "enable" || value === "disable" ? value : "");
            }}
          >
            <option value="">{t("demoMonitoringBatchChoose")}</option>
            <option value="enable">{t("demoMonitoringBatchEnable")}</option>
            <option value="disable">{t("demoMonitoringBatchDisable")}</option>
          </select>
        </label>{" "}
        <button type="submit" disabled={target === "" || pending}>
          {t("demoMonitoringBatchSubmit")}
        </button>
      </form>
      {pending ? (
        <p role="status">{t("demoSeriesBatchLoading")}</p>
      ) : (
        current !== undefined && (
          <p role="status">
            {t(
              current.result === null
                ? "demoSeriesBatchFailed"
                : "demoMonitoringBatchComplete",
            )}
          </p>
        )
      )}
      {canRecord && request !== undefined && (
        <div>
          <button
            type="button"
            disabled={
              recording ||
              (saved?.request === request && saved.outcome !== "uncertain")
            }
            onClick={() => void save(request)}
          >
            {t(
              saved?.request === request && saved.outcome === "uncertain"
                ? "demoSimulationRetry"
                : "demoSimulationConfirm",
            )}
          </button>
          {saved?.request === request &&
            saved.eventIds &&
            onReviewSimulation && (
              <button
                type="button"
                onClick={() => {
                  if (saved.eventIds) onReviewSimulation(saved.eventIds);
                }}
              >
                {t("demoSimulationOpenReceipt")}
              </button>
            )}
          {saved?.request === request && (
            <p role="status">
              {t(
                saved.outcome === "recorded"
                  ? "demoSimulationSaved"
                  : saved.outcome === "uncertain"
                    ? "demoSimulationRetryAvailable"
                    : "demoSimulationNotConfirmed",
              )}
            </p>
          )}
        </div>
      )}
      {Array.from(bySource, ([source, group]) => (
        <article key={source} aria-label={source}>
          <h4>{source}</h4>
          <button
            type="button"
            className="link"
            onClick={() => onRemoveSource(source)}
          >
            {t("demoMonitoringBatchRemoveSource", { source })}
          </button>
          <p>
            {t("demoMonitoringBatchCounts", {
              change: group.filter((row) => row.state === "will-change").length,
              unchanged: group.filter((row) => row.state === "unchanged")
                .length,
              conflict: group.filter((row) => row.state === "conflict").length,
            })}
          </p>
          <ul>
            {group.map((row) => {
              const item = items[row.index];
              if (item === undefined) return null;
              return (
                <li key={row.index}>
                  <span>{t("demoSeriesReviewIdentity", item)}</span>{" "}
                  <span>
                    {t(
                      item.kind === "movie"
                        ? "demoMonitoringBatchFilm"
                        : "demoMonitoringBatchSeries",
                    )}
                  </span>{" "}
                  <strong>{t(labels[row.state])}</strong>
                  <p>
                    {t("demoPauseObserved", {
                      title: status(row.observedMonitored, item.kind),
                    })}
                  </p>
                  {row.simulatedMonitored !== null && (
                    <p>
                      {t("demoPauseSimulated", {
                        title: status(row.simulatedMonitored, item.kind),
                      })}
                    </p>
                  )}
                  {item.kind === "movie" &&
                  typeof row.filmHasFile === "boolean" ? (
                    <p>
                      {t(
                        row.filmHasFile
                          ? "demoMonitoringBatchFilmPresent"
                          : "demoMonitoringBatchFilmMissing",
                      )}
                    </p>
                  ) : row.episodeCounts === null ? (
                    <p>{t("demoMonitoringBatchEpisodesUnknown")}</p>
                  ) : (
                    <>
                      <p>
                        {t(
                          "demoMonitoringBatchEpisodeCounts",
                          row.episodeCounts,
                        )}
                      </p>
                      {row.episodeCounts.effectiveAfter !== null && (
                        <p>
                          {t("demoMonitoringBatchEpisodeAfter", {
                            count: row.episodeCounts.effectiveAfter,
                          })}
                        </p>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </article>
      ))}
    </section>
  );
}
