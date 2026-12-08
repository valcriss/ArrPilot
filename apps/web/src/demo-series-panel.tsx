import { Panel, StatusBadge } from "@arrpilot/ui";
import type { DemoMovie, DemoSeries } from "@arrpilot/core";
import { useEffect, useState } from "react";
import {
  fetchDemoLibrary,
  fetchDemoMovies,
  fetchDemoSeries,
} from "./demo-series-client";
import type { Copy } from "./i18n";

type Row = (DemoSeries | DemoMovie) & { source?: string };

type State =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; media: Row[]; unavailable: string[] };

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
}: {
  t: Copy;
  query: string;
  kind: "series" | "movies";
  multisource?: boolean;
}) {
  const movies = kind === "movies";
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    const gone = () => {
      if (!controller.signal.aborted) setState({ kind: "error" });
    };
    if (multisource) {
      void fetchDemoLibrary(controller.signal).then((sources) => {
        if (controller.signal.aborted) return;
        const media: Row[] = [];
        const unavailable: string[] = [];
        for (const source of sources) {
          if (source.kind !== (movies ? "radarr" : "sonarr")) continue;
          if (source.status === "unavailable") {
            unavailable.push(source.id);
            continue;
          }
          const entries =
            source.kind === "sonarr"
              ? source.library.series
              : source.library.movies;
          for (const row of entries) media.push({ ...row, source: source.id });
        }
        setState({ kind: "ready", media, unavailable });
      }, gone);
    } else {
      void (movies ? fetchDemoMovies : fetchDemoSeries)(controller.signal).then(
        (media) => {
          if (!controller.signal.aborted)
            setState({ kind: "ready", media, unavailable: [] });
        },
        gone,
      );
    }
    return () => controller.abort();
  }, [movies, multisource]);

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
