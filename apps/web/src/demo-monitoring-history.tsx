import {
  demoMonitoringHistoryPath,
  demoMonitoringUndoDays,
  demoMonitoringUndoPreviewPath,
  readDemoMonitoringHistory,
  readDemoMonitoringUndo,
  type DemoMonitoringHistory,
  type DemoMonitoringUndoPreview,
  type DemoMonitoringUndoRequest,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import type { Copy, Message } from "./i18n";
import { useDemoMonitoringPreview } from "./use-demo-monitoring-preview";

const undoStatus = {
  unavailable: "demoMonitoringJournalGone",
  "no-observation": "demoMonitoringJournalNoObservation",
  expired: "demoMonitoringJournalExpired",
  conflict: "demoMonitoringJournalConflict",
} as const satisfies Record<
  Exclude<DemoMonitoringUndoPreview, { state: "preview" }>["state"],
  Message
>;

export function DemoMonitoringHistoryPanel({ t }: { t: Copy }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      className="demo-works"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>{t("demoMonitoringJournalOpen")}</summary>
      {open && <History t={t} />}
    </details>
  );
}

function History({ t }: { t: Copy }) {
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState<{
    revision: number;
    history: DemoMonitoringHistory | null;
  }>();
  const { request, setRequest, current } = useDemoMonitoringPreview<
    DemoMonitoringUndoRequest,
    DemoMonitoringUndoPreview
  >(demoMonitoringUndoPreviewPath, readDemoMonitoringUndo);
  useEffect(() => {
    const controller = new AbortController();
    const settle = (history: DemoMonitoringHistory | null) => {
      if (!controller.signal.aborted) setPage({ revision, history });
    };
    void (async () => {
      const response = await fetch(demoMonitoringHistoryPath, {
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      return response.ok
        ? readDemoMonitoringHistory(await response.json())
        : null;
    })().then(settle, () => settle(null));
    return () => controller.abort();
  }, [revision]);

  const history = page?.revision === revision ? page.history : undefined;
  const selected = history?.events.find(({ id }) => id === request?.eventId);
  const validPreview =
    current?.result?.state === "preview" &&
    selected !== undefined &&
    current.result.eventId === selected.id &&
    current.result.observedMonitored === selected.after &&
    current.result.simulatedMonitored === selected.before;
  const lost =
    current !== undefined &&
    (current.result === null ||
      current.result.state === "unavailable" ||
      (current.result.state === "preview" && !validPreview));
  const status = (kind: "series" | "movie", active: boolean) =>
    t(
      kind === "movie"
        ? active
          ? "radarrFixtureMonitored"
          : "radarrFixtureUnmonitored"
        : active
          ? "sonarrFixtureMonitored"
          : "sonarrFixtureUnmonitored",
    );
  return (
    <section
      className="demo-series-batch"
      aria-label={t("demoMonitoringJournalOpen")}
    >
      <p>
        {t("demoMonitoringJournalIntro", { count: demoMonitoringUndoDays })}
      </p>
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
      ) : history === null ? (
        <p role="status">{t("demoMonitoringJournalGone")}</p>
      ) : (
        !lost && (
          <>
            <p>
              {t("demoMonitoringJournalAsOf", {
                title: formatUtc(history.asOf),
              })}
            </p>
            {history.events.length === 0 ? (
              <p>{t("demoMonitoringJournalEmpty")}</p>
            ) : (
              <ol>
                {history.events.map((event) => (
                  <li key={event.id}>
                    <strong>{t("demoMonitoringJournalIdentity", event)}</strong>
                    <p>
                      {t(
                        event.actor === "operator"
                          ? "demoMonitoringJournalOperator"
                          : "demoMonitoringJournalAssistant",
                      )}
                      {" · "}
                      {event.channel.toUpperCase()}
                      {" · "}
                      <time dateTime={event.changedAt}>
                        {formatUtc(event.changedAt)}
                      </time>
                    </p>
                    <p>
                      {t("demoMonitoringJournalBefore", {
                        title: status(event.kind, event.before),
                      })}
                      {" · "}
                      {t("demoMonitoringJournalAfter", {
                        title: status(event.kind, event.after),
                      })}
                    </p>
                    <button
                      type="button"
                      onClick={() => setRequest({ eventId: event.id })}
                    >
                      {t("demoMonitoringJournalPreview")}
                    </button>
                    {request?.eventId === event.id && current === undefined && (
                      <p role="status">{t("demoSeriesBatchLoading")}</p>
                    )}
                    {request?.eventId === event.id &&
                      current?.result &&
                      current.result.state !== "unavailable" && (
                        <div role="status">
                          {current.result.state === "preview"
                            ? validPreview && (
                                <>
                                  <p>{t("demoMonitoringJournalPreviewNote")}</p>
                                  <p>
                                    {t("demoPauseObserved", {
                                      title: status(
                                        event.kind,
                                        current.result.observedMonitored,
                                      ),
                                    })}
                                  </p>
                                  <p>
                                    {t("demoPauseSimulated", {
                                      title: status(
                                        event.kind,
                                        current.result.simulatedMonitored,
                                      ),
                                    })}
                                  </p>
                                </>
                              )
                            : t(undoStatus[current.result.state])}
                        </div>
                      )}
                  </li>
                ))}
              </ol>
            )}
          </>
        )
      )}
      {lost && <p role="status">{t("demoMonitoringJournalGone")}</p>}
    </section>
  );
}

function formatUtc(value: string) {
  return value.slice(0, 10) + " " + value.slice(11, 16) + " UTC";
}
