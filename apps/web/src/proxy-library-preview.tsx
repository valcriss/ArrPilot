import {
  demoLibraryPath,
  readDemoLibraryResult,
  type DemoLibraryResult,
} from "@arrpilot/core";
import { useEffect, useState } from "react";
import { readLocale, saveLocale } from "./i18n";

const messages = {
  fr: {
    title: "Catalogue privé",
    notice: "Recette HTTPS en lecture seule. Les données sont fictives.",
    refresh: "Actualiser",
    loading: "Chargement du catalogue…",
    failed: "Impossible de charger le catalogue.",
    noSources: "Aucune source accessible avec cette session.",
    unavailable: "Source indisponible.",
    empty: "Aucun titre dans cette source.",
    language: "Langue",
  },
  en: {
    title: "Private catalogue",
    notice: "Read-only HTTPS rehearsal. The data is fictional.",
    refresh: "Refresh",
    loading: "Loading catalogue…",
    failed: "Could not load the catalogue.",
    noSources: "No sources are accessible with this session.",
    unavailable: "Source unavailable.",
    empty: "No titles from this source.",
    language: "Language",
  },
};

type State =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; library: DemoLibraryResult };

export function ProxyLibraryPreview() {
  const [locale, setLocale] = useState(readLocale);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    document.documentElement.lang = locale;
    saveLocale(locale);
  }, [locale]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function read() {
      try {
        const response = await fetch(demoLibraryPath, {
          credentials: "same-origin",
          cache: "no-store",
          redirect: "error",
          signal,
          headers: { Accept: "application/json" },
        });
        if (signal.aborted) return;
        if (response.status === 401) {
          window.location.replace("/login");
          return;
        }
        const library = response.ok
          ? readDemoLibraryResult(await response.json())
          : null;
        if (!signal.aborted)
          setState(library ? { kind: "ready", library } : { kind: "error" });
      } catch {
        if (!signal.aborted) setState({ kind: "error" });
      }
    }
    void read();
    return () => controller.abort();
  }, [revision]);

  const t = messages[locale];
  return (
    <main className="proxy-library">
      <header className="proxy-library-header">
        <div>
          <p className="eyebrow">ArrPilot</p>
          <h1>{t.title}</h1>
          <p className="sub">{t.notice}</p>
        </div>
        <div className="proxy-library-controls">
          <label>
            {t.language}{" "}
            <select
              value={locale}
              onChange={(event) =>
                setLocale(event.target.value === "en" ? "en" : "fr")
              }
            >
              <option value="fr">Français</option>
              <option value="en">English</option>
            </select>
          </label>
          <button
            type="button"
            disabled={state.kind === "loading"}
            onClick={() => {
              setState({ kind: "loading" });
              setRevision((value) => value + 1);
            }}
          >
            {t.refresh}
          </button>
        </div>
      </header>
      {state.kind === "loading" && <p role="status">{t.loading}</p>}
      {state.kind === "error" && <p role="alert">{t.failed}</p>}
      {state.kind === "ready" && state.library.sources.length === 0 && (
        <p role="status">{t.noSources}</p>
      )}
      {state.kind === "ready" && (
        <div className="proxy-library-sources">
          {state.library.sources.map((source) => {
            const titles =
              source.status !== "available"
                ? null
                : source.kind === "sonarr"
                  ? source.library.series
                  : source.library.movies;
            return (
              <section key={source.id} className="proxy-library-source">
                <h2>{source.kind === "sonarr" ? "Sonarr" : "Radarr"}</h2>
                <p className="sub">{source.id}</p>
                {titles === null ? (
                  <p>{t.unavailable}</p>
                ) : titles.length === 0 ? (
                  <p>{t.empty}</p>
                ) : (
                  <ul>
                    {titles.map(({ id, title, year }) => (
                      <li key={id}>
                        {title}
                        {year ? " (" + year + ")" : ""}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </main>
  );
}
