import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef, useState } from "react";
import type { Language } from "./read-only-app";
import type { ReleaseAction, ReleaseRow, ReleaseState } from "./release-model";
const labels = {
  fr: {
    title: "Releases observées",
    subtitle: "Observation native bornée · comparaison en lecture seule",
    awaiting: "En attente d’une recherche explicite…",
    loading: "Lecture de l’observation…",
    unavailable:
      "Observation indisponible, expirée ou non autorisée. Aucune ancienne donnée n’est réutilisée.",
    source: "Source sélectionnée",
    observed: "Observé le",
    page: "Page",
    results: "Résultats",
    omitted: "Lignes écartées",
    truncated: "Observation tronquée à 120 lignes natives.",
    compatible: "Compatibles signalées",
    all: "Toutes",
    rejected: "Rejetées",
    pack: "Packs",
    approved: "Compatible signalée",
    temporary: "Rejet temporaire",
    unverified: "Non vérifiée",
    film: "Film",
    episode: "Épisode",
    unknown: "Inconnu",
    size: "Taille annoncée",
    score: "Score de format",
    quality: "Qualité déclarée",
    select: "Sélectionner pour comparer",
    compare: "Comparer deux releases",
    comparison: "Comparaison native (seconde moins première)",
    comparisonUnavailable: "Comparaison non disponible.",
    previous: "Page précédente",
    next: "Page suivante",
    empty: "Aucun résultat dans cette vue.",
    rank: "Rang natif",
    reasons: "Motifs statiques signalés",
    group: "Groupe",
    languages: "Langues signalées",
    days: "Âge (jours)",
    published: "Publication",
    hiddenReasons: "Motifs non exposés",
    unknownReasons: "Candidats sans nombre de motifs connu",
    fallback: "Utilise la conversation si la navigation n’est pas disponible.",
    disclaimer:
      "Les pages et comparaisons utilisent uniquement la session observée. Aucune relance indexeur, préparation, commande, sélection de téléchargement ni preuve de fichier ou de santé indexeur. Une compatibilité signalée n’est pas une autorisation de téléchargement.",
  },
  en: {
    title: "Observed releases",
    subtitle: "Bounded native observation · read-only comparison",
    awaiting: "Waiting for explicit search…",
    loading: "Reading observation…",
    unavailable:
      "Observation unavailable, expired or not authorized. Older data is not reused.",
    source: "Selected source",
    observed: "Observed at",
    page: "Page",
    results: "Results",
    omitted: "Omitted rows",
    truncated: "Observation capped at 120 native rows.",
    compatible: "Reported compatible",
    all: "All",
    rejected: "Rejected",
    pack: "Packs",
    approved: "Reported compatible",
    temporary: "Temporarily rejected",
    unverified: "Unverified",
    film: "Movie",
    episode: "Episode",
    unknown: "Unknown",
    size: "Reported size",
    score: "Format score",
    quality: "Reported quality",
    select: "Select to compare",
    compare: "Compare two releases",
    comparison: "Native comparison (second minus first)",
    comparisonUnavailable: "Comparison unavailable.",
    previous: "Previous page",
    next: "Next page",
    empty: "No results in this view.",
    rank: "Native rank",
    reasons: "Reported static reasons",
    group: "Group",
    languages: "Reported languages",
    days: "Age (days)",
    published: "Published",
    hiddenReasons: "Unexposed reasons",
    unknownReasons: "Candidates with unknown reason count",
    fallback: "Use the conversation when navigation is unavailable.",
    disclaimer:
      "Pages and comparisons use only the observed session. No indexer refresh, preparation, command, download selection, file proof or indexer health proof. Reported compatibility is not download authorization.",
  },
} as const;
const frenchReasons: Readonly<Record<string, string>> = {
  "Has same torrent hash as a grabbed and imported release":
    "Même empreinte torrent qu’une release récupérée et importée",
  "Has same release name as a grabbed and imported release":
    "Même nom qu’une release récupérée et importée",
  "Release is blocklisted": "Release sur liste de blocage",
  "Full season release rejected. All episodes haven't aired yet.":
    "Pack saison rejeté : tous les épisodes ne sont pas encore diffusés",
  "Multi-season releases are not supported":
    "Packs multisaisons non pris en charge",
  Sample: "Échantillon",
  "Usenet is not enabled for this series": "Usenet non activé pour cette série",
  "Torrent is not enabled for this series":
    "Torrent non activé pour cette série",
  "Usenet is not enabled for this movie": "Usenet non activé pour ce film",
  "Torrent is not enabled for this movie": "Torrent non activé pour ce film",
  "Existing file and the Quality profile does not allow upgrades":
    "Fichier existant, améliorations interdites par le profil qualité",
  "Raw Bluray/DVD release": "Blu-ray/DVD brut",
  "Raw DVD release": "DVD brut",
  "Raw Bluray release": "Blu-ray brut",
};
export function ReleaseView({
  state,
  language,
  canNavigate,
  action,
}: {
  state: ReleaseState;
  language: Language;
  canNavigate: boolean;
  action: (action: ReleaseAction) => boolean;
}) {
  const t = labels[language],
    d = state.data,
    n = new Intl.NumberFormat(language);
  const [picked, setPicked] = useState<{ version: number; ranks: number[] }>({
    version: -1,
    ranks: [],
  });
  const ranks = picked.version === state.version ? picked.ranks : [];
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const navigate = (a: ReleaseAction) => {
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
  const choose = (r: number) =>
    setPicked({
      version: state.version,
      ranks: ranks.includes(r)
        ? ranks.filter((x) => x !== r)
        : ranks.length < 2
          ? [...ranks, r]
          : ranks,
    });
  const reasonLabel = (reason: string) =>
    language === "fr" ? (frenchReasons[reason] ?? reason) : reason;
  const fmt = (v: number | null) => (v === null ? t.unknown : n.format(v));
  const summary = (r: ReleaseRow) => (
    <>
      <div className="work-head">
        <h4 className="diagnostic-heading">
          {t.rank} {r.rank}: {r.title ?? t.unknown}
        </h4>
        <StatusBadge tone={r.decision === "approved" ? "" : "warn"}>
          {t[r.decision]}
        </StatusBadge>
      </div>
      <p>
        {t[r.scope]} · {r.protocol ?? t.unknown} · {r.indexer ?? t.unknown}
      </p>
      <p>
        {t.quality}: {r.qualityName ?? t.unknown} · {t.size}: {fmt(r.sizeBytes)}{" "}
        B · {t.score}: {fmt(r.customFormatScore)}
      </p>
      <p>
        {t.group}: {r.releaseGroup ?? t.unknown} · {t.languages}:{" "}
        {r.languageNames?.join(", ") || t.unknown} · {t.days}: {fmt(r.ageDays)}
      </p>
      {r.publishedAt && (
        <p>
          {t.published}: <time dateTime={r.publishedAt}>{r.publishedAt}</time>
        </p>
      )}
      {r.knownRejections && r.knownRejections.length > 0 && (
        <p>
          {t.reasons}: {r.knownRejections.map(reasonLabel).join("; ")}
        </p>
      )}
    </>
  );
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
                  t.results +
                  ": " +
                  n.format(d.total)
                : ""}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {d && (
        <Panel title={t.source} note={d.source}>
          <p>
            {d.target.kind === "film"
              ? "TMDB " + d.target.tmdbId
              : "Sonarr " +
                d.target.seriesId +
                " / S" +
                d.target.seasonNumber +
                " E" +
                d.target.episodeNumber}{" "}
            · {t.observed}:{" "}
            <time dateTime={d.observedAt}>
              {new Date(d.observedAt).toLocaleString(language)}
            </time>
          </p>
          <p>
            {t.compatible}: {d.compatible} · {t.rejected}: {d.rejected} ·{" "}
            {t.pack}: {d.packs} · {t.omitted}: {d.omitted}
          </p>
          {d.truncated && <p className="view-note">{t.truncated}</p>}
          {d.rejectionSummary && (
            <section aria-label={t.reasons}>
              <p>
                {t.hiddenReasons}: {d.rejectionSummary.unexposedReasonEntries} ·{" "}
                {t.unknownReasons}:{" "}
                {d.rejectionSummary.reasonCountUnknownCandidates}
              </p>
            </section>
          )}
          {canNavigate && (
            <div className="work-head">
              {(["compatible", "all", "rejected", "pack"] as const).map((f) => (
                <Button
                  key={f}
                  disabled={d.filter === f}
                  onClick={() => navigate({ kind: "filter", filter: f })}
                >
                  {t[f]}
                </Button>
              ))}
            </div>
          )}
          {d.rows.length === 0 ? (
            <p>{t.empty}</p>
          ) : (
            <ul className="copies-list">
              {d.rows.map((r) => (
                <li key={r.rank}>
                  {summary(r)}
                  {canNavigate && (
                    <Button
                      aria-pressed={ranks.includes(r.rank)}
                      aria-label={t.select + " " + r.rank}
                      disabled={ranks.length === 2 && !ranks.includes(r.rank)}
                      onClick={() => choose(r.rank)}
                    >
                      {t.select}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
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
              <Button
                disabled={ranks.length !== 2}
                onClick={() => {
                  if (ranks.length === 2)
                    navigate({
                      kind: "compare",
                      ranks: [ranks[0]!, ranks[1]!],
                    });
                }}
              >
                {t.compare}
              </Button>
            </div>
          )}
          {d.comparison && (
            <section aria-label={t.comparison}>
              <h3>{t.comparison}</h3>
              {d.comparison.status === "unavailable" ? (
                <p>{t.comparisonUnavailable}</p>
              ) : (
                <>
                  <div className="copies-list">
                    {summary(d.comparison.first)}
                    {summary(d.comparison.second)}
                  </div>
                  <p>
                    {t.size}: {fmt(d.comparison.difference.sizeBytes)} B ·{" "}
                    {t.score}: {fmt(d.comparison.difference.customFormatScore)}{" "}
                    · {t.quality}: {fmt(d.comparison.difference.resolution)}p
                  </p>
                </>
              )}
            </section>
          )}
        </Panel>
      )}
      <p className="view-note">{t.disclaimer}</p>
    </main>
  );
}
