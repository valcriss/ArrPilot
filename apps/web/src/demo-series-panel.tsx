import { Panel, StatusBadge } from "@arrpilot/ui";
import type { DemoMovie, DemoSeries } from "@arrpilot/core";
import { useEffect, useState } from "react";
import { fetchDemoMovies, fetchDemoSeries } from "./demo-series-client";
import type { Copy } from "./i18n";

type State =
  | { kind: "loading" | "error" }
  | { kind: "ready"; media: (DemoSeries | DemoMovie)[] };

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
}: {
  t: Copy;
  query: string;
  kind: "series" | "movies";
}) {
  const movies = kind === "movies";
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    void (movies ? fetchDemoMovies : fetchDemoSeries)(controller.signal).then(
      (media) => {
        if (!controller.signal.aborted) setState({ kind: "ready", media });
      },
      () => {
        if (!controller.signal.aborted) setState({ kind: "error" });
      },
    );
    return () => controller.abort();
  }, [movies]);

  const rows =
    state.kind === "ready"
      ? state.media.filter(({ title }) =>
          normalize(title).includes(normalize(query)),
        )
      : [];
  return (
    <Panel
      title={t(movies ? "radarrFixtureTitle" : "sonarrFixtureTitle")}
      note={t("sonarrFixtureNote")}
    >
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
          {t("noMatch")}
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
              <tr key={row.id}>
                <td>
                  <strong>{row.title}</strong>
                  <small>{row.year}</small>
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
    </Panel>
  );
}
