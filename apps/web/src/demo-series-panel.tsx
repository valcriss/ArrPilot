import { Panel, StatusBadge } from "@arrpilot/ui";
import type { DemoSeries } from "@arrpilot/core";
import { useEffect, useState } from "react";
import { fetchDemoSeries } from "./demo-series-client";
import type { Copy } from "./i18n";

type State =
  { kind: "loading" | "error" } | { kind: "ready"; series: DemoSeries[] };

function normalize(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

export function DemoSeriesPanel({ t, query }: { t: Copy; query: string }) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    void fetchDemoSeries(controller.signal).then(
      (series) => {
        if (!controller.signal.aborted) setState({ kind: "ready", series });
      },
      () => {
        if (!controller.signal.aborted) setState({ kind: "error" });
      },
    );
    return () => controller.abort();
  }, []);

  const rows =
    state.kind === "ready"
      ? state.series.filter(({ title }) =>
          normalize(title).includes(normalize(query)),
        )
      : [];
  return (
    <Panel title={t("sonarrFixtureTitle")} note={t("sonarrFixtureNote")}>
      {state.kind === "loading" ? (
        <p className="empty" role="status">
          {t("sonarrFixtureLoading")}
        </p>
      ) : state.kind === "error" ? (
        <p className="empty" role="alert">
          {t("sonarrFixtureError")}
        </p>
      ) : rows.length === 0 ? (
        <p className="empty" role="status">
          {t("noMatch")}
        </p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">{t("content")}</th>
              <th scope="col">{t("status")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, title, year, monitored }) => (
              <tr key={id}>
                <td>
                  <strong>{title}</strong>
                  <small>{year}</small>
                </td>
                <td>
                  <StatusBadge tone={monitored ? "ok" : ""}>
                    {t(
                      monitored
                        ? "sonarrFixtureMonitored"
                        : "sonarrFixtureUnmonitored",
                    )}
                  </StatusBadge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
