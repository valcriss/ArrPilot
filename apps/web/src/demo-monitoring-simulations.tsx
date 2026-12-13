import {
  demoMonitoringSimulationPath,
  demoMonitoringSimulationUndoPath,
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
          setRevision((value) => value + 1);
        }}
      >
        {t("demoMonitoringJournalRefresh")}
      </button>
      {history === undefined ? (
        <p role="status">{t("demoSeriesBatchLoading")}</p>
      ) : history === null || lost ? (
        <p role="status">{fallback}</p>
      ) : history.events.length === 0 ? (
        <p>{t("demoMonitoringJournalEmpty")}</p>
      ) : (
        <ol>
          {history.events.map((event) => (
            <li key={event.id}>
              <strong>{t("demoMonitoringJournalIdentity", event)}</strong>
              <p>
                {event.channel.toUpperCase()} ·{" "}
                <time dateTime={event.changedAt}>{event.changedAt}</time>
              </p>
              <p>
                {t("demoSimulationBefore", { title: status(event.before) })} ·{" "}
                {t("demoSimulationAfter", { title: status(event.after) })}
              </p>
              <button
                type="button"
                onClick={() => setRequest({ eventId: event.id })}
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
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
