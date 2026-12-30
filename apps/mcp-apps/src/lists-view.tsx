import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef } from "react";
import type { Language } from "./read-only-app";
import type { ListsAction, ListsState } from "./lists-model";
const labels = {
  fr: {
    title: "Listes personnelles",
    subtitle: "Listes propres ou partagées · lecture seule",
    awaiting: "En attente de la sélection…",
    loading: "Lecture des listes autorisées…",
    unavailable:
      "Lecture indisponible ou non autorisée. Aucune ancienne donnée n’est réutilisée.",
    fallback:
      "Utilise la réponse de la conversation si la vue ou la navigation est indisponible.",
    source: "Source d’autorisation sélectionnée",
    refresh: "Relire",
    back: "Retour aux listes",
    previous: "Page précédente",
    next: "Page suivante",
    page: "Page",
    count: "Éléments",
    listCount: "Listes",
    emptyLists: "Aucune liste visible sur cette page.",
    emptyItems: "Aucun élément sur cette page.",
    open: "Consulter la liste",
    owned: "Ma liste",
    shared: "Liste partagée",
    sharing: "Partage actif",
    favorites: "Favoris",
    "watch-later": "À regarder",
    custom: "Personnalisée",
    film: "Film",
    series: "Série",
    untitled: "Titre non renseigné",
    disclaimer:
      "Références déclarées uniquement. Une liste ne prouve ni présence dans Arr, ni fichier, ni visionnage, et son partage ne donne pas accès à une source. Aucune modification possible dans cette vue.",
  },
  en: {
    title: "Personal lists",
    subtitle: "Owned or shared lists · read only",
    awaiting: "Waiting for selection…",
    loading: "Reading authorized lists…",
    unavailable:
      "Read unavailable or not authorized. Older data is not reused.",
    fallback:
      "Use the conversational response if the view or navigation is unavailable.",
    source: "Selected authorization source",
    refresh: "Refresh",
    back: "Back to lists",
    previous: "Previous page",
    next: "Next page",
    page: "Page",
    count: "Items",
    listCount: "Lists",
    emptyLists: "No visible lists on this page.",
    emptyItems: "No items on this page.",
    open: "View list",
    owned: "My list",
    shared: "Shared list",
    sharing: "Sharing active",
    favorites: "Favorites",
    "watch-later": "Watch later",
    custom: "Custom",
    film: "Movie",
    series: "Series",
    untitled: "Title not provided",
    disclaimer:
      "Declared references only. A list does not prove Arr registration, a file or viewing, and sharing a list does not grant source access. No edits are available in this view.",
  },
} as const;
export function ListsView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: ListsState;
  language: Language;
  canNavigate: boolean;
  action: (action: ListsAction) => boolean;
}) {
  const t = labels[language],
    d = state.data,
    q = state.selection,
    n = new Intl.NumberFormat(language);
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const navigate = (a: ListsAction) => {
    local.current = state.version + 1;
    if (!action(a)) local.current = null;
  };
  useLayoutEffect(() => {
    if (local.current === state.version) {
      local.current = null;
      statusRef.current?.focus();
    } else if (local.current !== null && local.current < state.version)
      local.current = null;
  }, [state.version]);
  return (
    <main className="library-view" aria-label={t.title}>
      <h1>{t.title}</h1>
      <p className="view-note">{t.subtitle}</p>
      <p
        className="view-status"
        role="status"
        aria-live="polite"
        tabIndex={-1}
        ref={statusRef}
      >
        {state.status === "awaiting"
          ? t.awaiting
          : state.status === "loading"
            ? t.loading
            : state.status === "unavailable"
              ? t.unavailable
              : d
                ? t.page +
                  " " +
                  n.format(d.page) +
                  " · " +
                  (d.state === "listed" ? t.listCount : t.count) +
                  ": " +
                  n.format(d.total)
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {q &&
        canNavigate &&
        (state.status === "ready" || state.status === "unavailable") && (
          <div className="work-head">
            <Button onClick={() => navigate("refresh")}>{t.refresh}</Button>
            {q.operation.action === "read" && (
              <Button onClick={() => navigate("back")}>{t.back}</Button>
            )}
          </div>
        )}
      {q && d && (
        <Panel title={t.source} note={q.source}>
          {d.state === "listed" ? (
            d.lists.length === 0 ? (
              <p>{t.emptyLists}</p>
            ) : (
              <ul className="copies-list">
                {d.lists.map((l) => (
                  <li key={l.id}>
                    <div className="work-head">
                      <h3 className="diagnostic-heading">{l.name}</h3>
                      <StatusBadge>{l.owned ? t.owned : t.shared}</StatusBadge>
                    </div>
                    <p>
                      {t[l.kind]} · {t.count}: {n.format(l.itemCount)}
                      {l.owned && l.shared ? " · " + t.sharing : ""}
                    </p>
                    {canNavigate && (
                      <Button
                        onClick={() =>
                          navigate({ kind: "select", listId: l.id })
                        }
                        aria-label={t.open + ": " + l.name}
                      >
                        {t.open}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )
          ) : (
            <section aria-label={d.list.name}>
              <div className="work-head">
                <h3>{d.list.name}</h3>
                <StatusBadge>{d.list.owned ? t.owned : t.shared}</StatusBadge>
              </div>
              <p>
                {t[d.list.kind]} · {t.count}: {n.format(d.total)}
              </p>
              {d.items.length === 0 ? (
                <p>{t.emptyItems}</p>
              ) : (
                <ol start={(d.page - 1) * 20 + 1} className="copies-list">
                  {d.items.map((i) => (
                    <li key={i.kind + ":" + i.canonicalId}>
                      <h4 className="diagnostic-heading">
                        {n.format(i.position)}. {i.title ?? t.untitled}
                      </h4>
                      <p>
                        {t[i.kind]} · {i.kind === "film" ? "TMDB" : "TVDB"}{" "}
                        {i.canonicalId}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
          {canNavigate && (
            <div className="work-head">
              <Button
                disabled={d.page <= 1}
                onClick={() => navigate("previous")}
              >
                {t.previous}
              </Button>
              <Button
                disabled={d.nextPage === null}
                onClick={() => navigate("next")}
              >
                {t.next}
              </Button>
            </div>
          )}
        </Panel>
      )}
      <p className="view-note">{t.disclaimer}</p>
    </main>
  );
}
