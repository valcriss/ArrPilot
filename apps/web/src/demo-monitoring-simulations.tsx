import {
  demoMonitoringSimulationPath,
  demoMonitoringSimulationUndoPath,
  demoMonitoringSimulationUndoBatchPath,
  maxDemoMonitoringUndoBatch,
  type DemoMonitoringUndoBatchRequest,
  type DemoMonitoringUndoBatchResult,
  type DemoMonitoringUndoBatchRow,
  readDemoMonitoringHistory,
  type DemoMonitoringHistory,
  type DemoMonitoringUndoRequest,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import type { Copy } from "./i18n";
import { useDemoMonitoringPreview } from "./use-demo-monitoring-preview";

type Preview =
  | {
      state: "preview";
      simulatedFrom: boolean;
      simulatedTo: boolean;
      observedMonitored: boolean;
    }
  | { state: "unavailable" | "expired" | "conflict" };

function readPreview(value: unknown): Preview | null {
  if (!value || typeof value !== "object" || !("state" in value)) return null;
  if (
    value.state === "unavailable" ||
    value.state === "expired" ||
    value.state === "conflict"
  )
    return Object.keys(value).length === 1 ? { state: value.state } : null;
  if (
    value.state !== "preview" ||
    Object.keys(value).length !== 4 ||
    !(
      "simulatedTo" in value &&
      "simulatedFrom" in value &&
      "observedMonitored" in value
    ) ||
    typeof value.simulatedTo !== "boolean" ||
    value.simulatedFrom !== !value.simulatedTo ||
    value.observedMonitored !== value.simulatedTo
  )
    return null;
  return {
    state: "preview",
    simulatedTo: value.simulatedTo,
    simulatedFrom: value.simulatedFrom,
    observedMonitored: value.observedMonitored,
  };
}

function readBatch(
  value: unknown,
  request: DemoMonitoringUndoBatchRequest,
): DemoMonitoringUndoBatchResult | null {
  if (
    !value ||
    typeof value !== "object" ||
    !("rows" in value) ||
    Object.keys(value).length !== 1 ||
    !Array.isArray(value.rows) ||
    value.rows.length !== request.eventIds.length
  )
    return null;
  const rows: DemoMonitoringUndoBatchRow[] = [];
  for (const raw of value.rows as unknown[]) {
    if (
      raw &&
      typeof raw === "object" &&
      "state" in raw &&
      (raw.state === "superseded" || raw.state === "observed-change") &&
      Object.keys(raw).length === 1
    ) {
      rows.push({ state: raw.state });
      continue;
    }
    const row = readPreview(raw);
    if (!row || row.state === "conflict") return null;
    if (row.state === "unavailable" || row.state === "expired") {
      rows.push({ state: row.state });
      continue;
    }
    if (row.state !== "preview") return null;
    rows.push(row);
  }
  return { rows };
}

export function DemoMonitoringSimulations({ t }: { t: Copy }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoSimulationJournal")}</summary>
      {open && <SimulationJournal t={t} />}
    </details>
  );
}

function SimulationJournal({ t }: { t: Copy }) {
  const [revision, setRevision] = useState(0);
  const [receipt, setReceipt] = useState<{
    revision: number;
    history: DemoMonitoringHistory | null;
  }>();
  const { request, setRequest, current } = useDemoMonitoringPreview<
    DemoMonitoringUndoRequest,
    Preview
  >(demoMonitoringSimulationUndoPath, readPreview);
  const [picked, setPicked] = useState<readonly string[]>([]);
  const batch = useDemoMonitoringPreview<
    DemoMonitoringUndoBatchRequest,
    DemoMonitoringUndoBatchResult
  >(demoMonitoringSimulationUndoBatchPath, readBatch);
  function toggle(id: string) {
    setRequest(undefined);
    batch.setRequest(undefined);
    setPicked((ids) =>
      ids.includes(id)
        ? ids.filter((entry) => entry !== id)
        : ids.length < maxDemoMonitoringUndoBatch
          ? [...ids, id]
          : ids,
    );
  }
  useEffect(() => {
    const controller = new AbortController();
    function settle(history: DemoMonitoringHistory | null) {
      if (!controller.signal.aborted) setReceipt({ revision, history });
    }
    void (async () => {
      const response = await fetch(demoMonitoringSimulationPath, {
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      return response.ok
        ? readDemoMonitoringHistory(await response.json())
        : null;
    })().then(settle, () => settle(null));
    return () => controller.abort();
  }, [revision]);

  const status = (value: boolean) =>
    t(value ? "radarrFixtureMonitored" : "radarrFixtureUnmonitored");
  const history = receipt?.revision === revision ? receipt.history : undefined;
  const lost =
    current !== undefined &&
    (current.result === null || current.result.state === "unavailable");
  const batchRows = batch.current?.result?.rows;
  const batchObsolete =
    batch.current !== undefined &&
    (!batchRows ||
      batchRows.some((row, index) => {
        if (row.state === "unavailable") return true;
        if (row.state !== "preview") return false;
        const id = batch.current?.request.eventIds[index];
        const event = history?.events.find((entry) => entry.id === id);
        return (
          !event ||
          row.simulatedFrom !== event.after ||
          row.simulatedTo !== event.before
        );
      }));
  const ready = batchRows?.filter((row) => row.state === "preview").length ?? 0;
  const fallback = t("demoMonitoringJournalGone");
  return (
    <section
      className="demo-series-batch"
      aria-label={t("demoSimulationJournal")}
    >
      <p>{t("demoSimulationJournalDisclaimer")}</p>
      <button
        type="button"
        onClick={() => {
          setRequest(undefined);
          batch.setRequest(undefined);
          setPicked([]);
          setRevision((value) => value + 1);
        }}
      >
        {t("demoMonitoringJournalRefresh")}
      </button>
      {history === undefined ? (
        <p role="status">{t("demoSeriesBatchLoading")}</p>
      ) : batchObsolete ? (
        <p role="status">{t("demoMonitoringUndoBatchRefreshRequired")}</p>
      ) : history === null || lost ? (
        <p role="status">{fallback}</p>
      ) : history.events.length === 0 ? (
        <p>{t("demoMonitoringJournalEmpty")}</p>
      ) : (
        <>
          <p>
            {t("demoMonitoringUndoBatchSelectionCount", {
              count: picked.length,
              total: maxDemoMonitoringUndoBatch,
            })}
          </p>
          <button
            type="button"
            disabled={
              !picked.length ||
              (batch.request !== undefined && batch.current === undefined)
            }
            onClick={() => {
              setRequest(undefined);
              batch.setRequest({ eventIds: picked });
            }}
          >
            {t("demoMonitoringUndoBatchPreview")}
          </button>
          {batch.request && !batch.current && (
            <p role="status">{t("demoSeriesBatchLoading")}</p>
          )}
          {batchRows && (
            <p role="status">
              {t("demoMonitoringUndoBatchTotals", {
                count: ready,
                total: batchRows.length,
              })}
            </p>
          )}
          <ol>
            {history.events.map((event) => {
              const index = batch.request?.eventIds.indexOf(event.id) ?? -1;
              const row = batch.current?.result?.rows[index];
              return (
                <li key={event.id}>
                  <strong>{t("demoMonitoringJournalIdentity", event)}</strong>
                  <label>
                    <input
                      type="checkbox"
                      checked={picked.includes(event.id)}
                      disabled={
                        !picked.includes(event.id) &&
                        picked.length >= maxDemoMonitoringUndoBatch
                      }
                      onChange={() => toggle(event.id)}
                    />
                    {t("demoMonitoringUndoBatchSelect", { title: event.title })}
                  </label>
                  <p>
                    {event.channel.toUpperCase()} ·{" "}
                    <time dateTime={event.changedAt}>{event.changedAt}</time>
                  </p>
                  <p>
                    {t("demoSimulationBefore", { title: status(event.before) })}{" "}
                    · {t("demoSimulationAfter", { title: status(event.after) })}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      batch.setRequest(undefined);
                      setRequest({ eventId: event.id });
                    }}
                  >
                    {t("demoMonitoringJournalPreview")}
                  </button>
                  {request?.eventId === event.id && (
                    <p role="status">
                      {current === undefined
                        ? t("demoSeriesBatchLoading")
                        : current.result?.state === "preview" &&
                            current.result.simulatedFrom === event.after &&
                            current.result.simulatedTo === event.before
                          ? t("demoSimulationUndo", {
                              title: status(current.result.simulatedFrom),
                              source: status(current.result.simulatedTo),
                            })
                          : current.result?.state === "expired"
                            ? t("demoMonitoringJournalExpired")
                            : current.result?.state === "conflict"
                              ? t("demoMonitoringJournalConflict")
                              : fallback}
                    </p>
                  )}
                  {row && row.state !== "unavailable" && (
                    <p role="status">
                      {row.state === "preview"
                        ? t("demoSimulationUndo", {
                            title: status(row.simulatedFrom),
                            source: status(row.simulatedTo),
                          })
                        : row.state === "expired"
                          ? t("demoMonitoringJournalExpired")
                          : row.state === "superseded"
                            ? t("demoMonitoringUndoBatchSuperseded")
                            : t("demoMonitoringUndoBatchChanged")}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
