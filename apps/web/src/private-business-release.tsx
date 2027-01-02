import { BusinessReleaseGrab } from "./private-business-release-grab";
import { useEffect, useRef, useState } from "react";
import { Button } from "@arrpilot/ui";
import type {
  BusinessContext,
  BusinessSource,
} from "./private-business-context";
import type { Locale } from "./i18n";
import {
  parseReleaseReview,
  type ReleaseFilter,
  type ReleasePage,
  type ReleaseQuery,
  type ReleaseRow,
  type ReleaseTarget,
} from "./private-business-release-contract";

const copy = {
  fr: {
    heading: "Comparer les versions disponibles",
    note: "Recherche interactive consultative. Aucun téléchargement, ajout ou changement de surveillance.",
    season: "Saison",
    episode: "Épisode",
    search: "Rechercher les versions",
    busy: "Recherche en cours…",
    pending: "Instance occupée, réessayer explicitement.",
    error:
      "Observation indisponible ou expirée. Relancer explicitement la recherche.",
    partial: "Résultats partiels. La santé de l’indexeur n’est pas vérifiée.",
    empty: "Aucun résultat dans cette observation.",
    filter: "Filtre",
    compatible: "Compatibles",
    all: "Toutes",
    rejected: "Refusées",
    pack: "Packs plus larges",
    previous: "Page précédente",
    next: "Page suivante",
    approved: "Compatible selon Arr",
    temporary: "Refus temporaire",
    unverified: "Non vérifié",
    denied: "Refusée par Arr",
    broader: "Pack : couvre plus que l’épisode sélectionné",
    quality: "Qualité déclarée",
    score: "Score natif",
    size: "Taille déclarée",
    resolution: "Résolution déclarée",
    indexer: "Indexeur",
    protocol: "Protocole",
    languages: "Langues déclarées",
    formats: "Formats personnalisés",
    qualitySource: "Source vidéo déclarée",
    published: "Publication déclarée",
    age: "Âge (jours)",
    group: "Groupe",
    measuredResolution: "Résolution du fichier déclarée par Arr",
    difference: "Différence du deuxième résultat par rapport au premier",
    fileDifference: "Différence de la release par rapport au fichier",
    observed: "Observation du",
    fileStates: {
      "rank-unavailable": "Résultat absent de cette observation",
      pack: "Comparaison impossible : pack plus large",
      "shared-file": "Fichier partagé par plusieurs épisodes",
      "no-file": "Aucun fichier signalé",
      ambiguous: "Fichier non identifié de façon unique",
      changed: "Fichier modifié pendant la vérification",
      unavailable: "Fichier indisponible",
    },
    reasons: "Motifs de rejet",
    unknown: "Inconnu",
    compareFile: "Comparer avec le fichier déclaré",
    file: "Fichier déclaré par Arr",
    warning:
      "Une amélioration native pourrait remplacer un fichier existant ; aucune modification ici.",
    select: "Sélectionner pour comparer",
    comparison: "Comparaison des deux résultats",
    notVerified:
      "Métadonnées de release, pas caractéristiques vérifiées d’un fichier.",
  },
  en: {
    heading: "Compare available releases",
    note: "Consultative interactive search. No download, addition or monitoring change.",
    season: "Season",
    episode: "Episode",
    search: "Search releases",
    busy: "Searching…",
    pending: "Source busy, explicitly try again.",
    error: "Observation unavailable or expired. Explicitly search again.",
    partial: "Partial results. Indexer health has not been verified.",
    empty: "No results in this observation.",
    filter: "Filter",
    compatible: "Compatible",
    all: "All",
    rejected: "Rejected",
    pack: "Broader packs",
    previous: "Previous page",
    next: "Next page",
    approved: "Compatible according to Arr",
    temporary: "Temporarily rejected",
    unverified: "Unverified",
    denied: "Rejected by Arr",
    broader: "Pack: covers more than the selected episode",
    quality: "Reported quality",
    score: "Native score",
    size: "Reported size",
    resolution: "Reported resolution",
    indexer: "Indexer",
    protocol: "Protocol",
    languages: "Reported languages",
    formats: "Custom formats",
    qualitySource: "Reported video source",
    published: "Reported publication",
    age: "Age (days)",
    group: "Release group",
    measuredResolution: "File resolution reported by Arr",
    difference: "Difference of the second result from the first",
    fileDifference: "Difference of the release from the file",
    observed: "Observed on",
    fileStates: {
      "rank-unavailable": "Result not present in this observation",
      pack: "Comparison unavailable: broader pack",
      "shared-file": "File shared across several episodes",
      "no-file": "No file reported",
      ambiguous: "File not uniquely identified",
      changed: "File changed during verification",
      unavailable: "File unavailable",
    },
    reasons: "Rejection reasons",
    unknown: "Unknown",
    compareFile: "Compare to reported file",
    file: "File reported by Arr",
    warning:
      "A native upgrade might replace an existing file; nothing is changed here.",
    select: "Select to compare",
    comparison: "Compare two results",
    notVerified: "Release metadata, not verified file attributes.",
  },
} as const;
const rejectionFr: Readonly<Record<string, string>> = Object.freeze({
  "Has same torrent hash as a grabbed and imported release":
    "Même empreinte torrent qu’une release déjà récupérée et importée",
  "Has same release name as a grabbed and imported release":
    "Même nom qu’une release déjà récupérée et importée",
  "Release is blocklisted": "Release bloquée",
  "Full season release rejected. All episodes haven't aired yet.":
    "Saison complète refusée : certains épisodes n’ont pas encore été diffusés",
  "Multi-season releases are not supported":
    "Packs de plusieurs saisons non pris en charge",
  Sample: "Échantillon",
  "Usenet is not enabled for this series": "Usenet non activé pour cette série",
  "Torrent is not enabled for this series":
    "Torrent non activé pour cette série",
  "Usenet is not enabled for this movie": "Usenet non activé pour ce film",
  "Torrent is not enabled for this movie": "Torrent non activé pour ce film",
  "Existing file and the Quality profile does not allow upgrades":
    "Fichier existant et profil qualité interdisant les améliorations",
  "Raw Bluray/DVD release": "Blu-ray/DVD brut",
  "Raw DVD release": "DVD brut",
  "Raw Bluray release": "Blu-ray brut",
});
function delta(a: number | null, b: number | null) {
  return a === null || b === null || !Number.isSafeInteger(b - a)
    ? null
    : b - a;
}
function coordinate(text: string, min: number) {
  return /^\d{1,10}$/u.test(text) &&
    Number.isSafeInteger(Number(text)) &&
    Number(text) >= min &&
    Number(text) <= 2147483647
    ? Number(text)
    : null;
}
export function BusinessRelease({
  context,
  source,
  kind,
  nativeId,
  canonicalId,
  title,
  locale,
  beginRead,
  onDenied,
}: {
  context: BusinessContext;
  source: BusinessSource;
  kind: "film" | "series";
  nativeId: number;
  canonicalId: number | null;
  title: string;
  locale: Locale;
  beginRead: () => () => void;
  onDenied: () => void;
}) {
  const l = copy[locale],
    [open, setOpen] = useState(false),
    [season, setSeason] = useState("1"),
    [episode, setEpisode] = useState("1"),
    [page, setPage] = useState<ReleasePage | null>(null),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState<"busy" | "unavailable" | null>(null),
    [selected, setSelected] = useState<number[]>([]);
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      request.current = null;
    },
    [],
  );
  const cancel = () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
    setPage(null);
    setSelected([]);
    setNotice(null);
  };
  const nSeason = coordinate(season, 0),
    nEpisode = coordinate(episode, 1);
  const target: ReleaseTarget | null =
    kind === "film" && canonicalId !== null
      ? { kind: "film", movieId: nativeId, tmdbId: canonicalId }
      : kind === "series" && nSeason !== null && nEpisode !== null
        ? {
            kind: "episode",
            seriesId: nativeId,
            seasonNumber: nSeason,
            episodeNumber: nEpisode,
          }
        : null;
  async function search(q: ReleaseQuery) {
    if (request.current) return;
    const c = new AbortController();
    request.current = c;
    setBusy(true);
    setNotice(null);
    setSelected([]);
    const finish = beginRead();
    setPage(null);
    try {
      const r = await fetch("/api/v1/local/active-arr-review", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: c.signal,
        headers: {
          "Content-Type": "application/json",
          "X-ArrPilot-Csrf": context.csrf,
        },
        body: JSON.stringify({
          action: "review",
          review: "releases",
          draftId: source.id,
          query: q,
        }),
      });
      if (c.signal.aborted) return;
      if (r.status === 401) {
        window.location.replace("/login");
        return;
      }
      if (r.status === 403 || r.status === 404) {
        onDenied();
        return;
      }
      if (r.status === 429) {
        setNotice("busy");
        return;
      }
      const raw: unknown = r.ok ? await r.json() : null;
      if (c.signal.aborted) return;
      if (
        raw &&
        typeof raw === "object" &&
        "state" in raw &&
        raw.state === "denied"
      ) {
        onDenied();
        return;
      }
      const parsed = parseReleaseReview(raw, q);
      if (!parsed || !("rows" in parsed)) {
        setNotice(parsed?.status === "busy" ? "busy" : "unavailable");
        return;
      }
      setPage(parsed);
    } catch {
      if (!c.signal.aborted) setNotice("unavailable");
    } finally {
      finish();
      if (request.current === c) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  function follow(
    part: Partial<Pick<ReleaseQuery, "page" | "filter" | "compareFileRank">>,
  ) {
    if (!page) return;
    void search({
      source: source.id,
      target: page.target,
      sessionId: page.sessionId,
      page: page.page,
      pageSize: 10,
      filter: page.filter,
      ...part,
    });
  }
  const format = (value: number | null) =>
    value === null ? l.unknown : new Intl.NumberFormat(locale).format(value);
  const bytes = (value: number | null, signed = false) => {
    if (value === null) return l.unknown;
    const units =
      locale === "fr"
        ? ["o", "Ko", "Mo", "Go", "To"]
        : ["B", "KB", "MB", "GB", "TB"];
    const power = Math.min(
      4,
      Math.max(0, Math.floor(Math.log10(Math.max(1, Math.abs(value))) / 3)),
    );
    return (
      new Intl.NumberFormat(locale, {
        maximumFractionDigits: 2,
        signDisplay: signed ? "exceptZero" : "auto",
      }).format(value / 1000 ** power) +
      " " +
      units[power]
    );
  };
  const signedNumber = (value: number | null) =>
    value === null
      ? l.unknown
      : new Intl.NumberFormat(locale, { signDisplay: "exceptZero" }).format(
          value,
        );
  const date = (value: string | null) =>
    value === null
      ? l.unknown
      : new Intl.DateTimeFormat(locale, {
          dateStyle: "medium",
          timeStyle: "short",
        }).format(new Date(value));
  const compare = (
    base: Pick<ReleaseRow, "size" | "score" | "resolution">,
    second: Pick<ReleaseRow, "size" | "score" | "resolution">,
  ) => (
    <dl>
      <dt>{l.size}</dt>
      <dd>{bytes(delta(base.size, second.size), true)}</dd>
      <dt>{l.score}</dt>
      <dd>{signedNumber(delta(base.score, second.score))}</dd>
      <dt>{l.resolution}</dt>
      <dd>{signedNumber(delta(base.resolution, second.resolution))}</dd>
    </dl>
  );
  const compared =
    page && selected.length === 2
      ? selected.map((rank) => page.rows.find((r) => r.rank === rank))
      : [];
  const fileCandidate = page?.file
    ? page.rows.find((r) => r.rank === page.file?.rank)
    : undefined;
  const details = (r: ReleaseRow) => (
    <dl>
      <dt>{l.quality}</dt>
      <dd>{r.quality ?? l.unknown}</dd>
      <dt>{l.resolution}</dt>
      <dd>{format(r.resolution)}</dd>
      <dt>{l.score}</dt>
      <dd>{format(r.score)}</dd>
      <dt>{l.size}</dt>
      <dd>{bytes(r.size)}</dd>
      <dt>{l.indexer}</dt>
      <dd>{r.indexer ?? l.unknown}</dd>
      <dt>{l.protocol}</dt>
      <dd>{r.protocol ?? l.unknown}</dd>
      <dt>{l.languages}</dt>
      <dd>{r.languages?.join(", ") || l.unknown}</dd>
      <dt>{l.formats}</dt>
      <dd>{r.formats?.join(", ") || l.unknown}</dd>
      <dt>{l.qualitySource}</dt>
      <dd>{r.qualitySource ?? l.unknown}</dd>
      <dt>{l.published}</dt>
      <dd>{date(r.publishedAt)}</dd>
      <dt>{l.age}</dt>
      <dd>{format(r.age)}</dd>
      <dt>{l.group}</dt>
      <dd>{r.group ?? l.unknown}</dd>
    </dl>
  );
  if (kind === "film" && canonicalId === null) return null;
  return (
    <section
      className="business-release-review"
      aria-label={l.heading + ": " + title}
    >
      <Button
        onClick={() => {
          if (open) cancel();
          setOpen(!open);
        }}
      >
        {l.heading}
      </Button>
      {open && (
        <>
          <p>{l.note}</p>
          {kind === "series" && (
            <div className="business-release-coordinates">
              <label>
                {l.season}
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={season}
                  onChange={(e) => {
                    cancel();
                    setSeason(e.target.value);
                  }}
                />
              </label>
              <label>
                {l.episode}
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={episode}
                  onChange={(e) => {
                    cancel();
                    setEpisode(e.target.value);
                  }}
                />
              </label>
            </div>
          )}
          <Button
            disabled={busy || !target}
            onClick={() => {
              if (target)
                void search({
                  source: source.id,
                  target,
                  page: 1,
                  pageSize: 10,
                  filter: "compatible",
                });
            }}
          >
            {l.search}
          </Button>
          {busy && <p role="status">{l.busy}</p>}
          {notice && (
            <p role="alert">{notice === "busy" ? l.pending : l.error}</p>
          )}
          {page && (
            <>
              {page.status === "partial" && <p role="status">{l.partial}</p>}
              <p>{l.notVerified}</p>
              <p>
                {l.observed} {date(page.observedAt)}
              </p>
              <p role="status">
                {l.compatible}: {page.compatible} · {l.rejected}:{" "}
                {page.rejected} · {l.pack}: {page.packs}
              </p>
              <label>
                {l.filter}
                <select
                  value={page.filter}
                  onChange={(e) =>
                    follow({ page: 1, filter: e.target.value as ReleaseFilter })
                  }
                >
                  {(["compatible", "all", "rejected", "pack"] as const).map(
                    (f) => (
                      <option key={f} value={f}>
                        {l[f]}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {page.rows.length === 0 ? (
                <p role="status">{l.empty}</p>
              ) : (
                <ul className="business-release-results">
                  {page.rows.map((r) => (
                    <li key={r.rank}>
                      <strong>
                        #{r.rank} {r.title ?? l.unknown}
                      </strong>
                      <p>
                        {r.decision === "rejected" ? l.denied : l[r.decision]}
                      </p>
                      {r.scope === "pack" && (
                        <p className="notice">
                          {l.broader} {r.episodes?.join(", ")}
                        </p>
                      )}
                      {details(r)}
                      {r.rejectionCount !== null && r.rejectionCount > 0 && (
                        <p>
                          {l.reasons}:{" "}
                          {r.reasons
                            ?.map((reason) =>
                              locale === "fr" &&
                              Object.hasOwn(rejectionFr, reason)
                                ? rejectionFr[reason] + " (" + reason + ")"
                                : reason,
                            )
                            .join("; ") || l.unknown}{" "}
                          ({r.rejectionCount})
                        </p>
                      )}
                      <label>
                        <input
                          type="checkbox"
                          checked={selected.includes(r.rank)}
                          disabled={
                            selected.length >= 2 && !selected.includes(r.rank)
                          }
                          onChange={(e) =>
                            setSelected((s) =>
                              e.target.checked
                                ? [...s, r.rank]
                                : s.filter((n) => n !== r.rank),
                            )
                          }
                        />
                        {l.select} #{r.rank}
                      </label>
                      <Button
                        onClick={() => follow({ compareFileRank: r.rank })}
                      >
                        {l.compareFile}
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              {context.capabilities.nativeReleaseGrab && (
                <BusinessReleaseGrab
                  key={page.sessionId + ":" + page.page + ":" + page.filter}
                  context={context}
                  page={page}
                  locale={locale}
                  beginRead={beginRead}
                  onDenied={onDenied}
                  disabled={busy}
                />
              )}
              {selected.length === 2 && (
                <section aria-label={l.comparison}>
                  <h5>{l.comparison}</h5>
                  {selected.map((rank) => {
                    const r = page.rows.find((v) => v.rank === rank);
                    return r ? (
                      <div key={rank}>
                        <strong>
                          #{rank} {r.title ?? l.unknown}
                        </strong>
                        {details(r)}
                      </div>
                    ) : null;
                  })}
                  {compared[0] && compared[1] && (
                    <>
                      <h6>{l.difference}</h6>
                      {compare(compared[0], compared[1])}
                    </>
                  )}
                </section>
              )}
              {page.file && (
                <section aria-label={l.file}>
                  <h5>
                    {l.file} · #{page.file.rank}
                  </h5>
                  {page.file.status === "observed" ? (
                    <dl>
                      <dt>{l.quality}</dt>
                      <dd>{page.file.quality ?? l.unknown}</dd>
                      <dt>{l.size}</dt>
                      <dd>{bytes(page.file.size)}</dd>
                      <dt>{l.score}</dt>
                      <dd>{format(page.file.score)}</dd>
                      <dt>{l.resolution}</dt>
                      <dd>{format(page.file.resolution)}</dd>
                      <dt>{l.measuredResolution}</dt>
                      <dd>{page.file.actualResolution ?? l.unknown}</dd>
                      <dt>{l.languages}</dt>
                      <dd>{page.file.languages?.join(", ") || l.unknown}</dd>
                    </dl>
                  ) : (
                    <p>
                      {l.fileStates[
                        page.file.status as keyof typeof l.fileStates
                      ] ?? l.unknown}
                    </p>
                  )}
                  {page.file.status === "observed" && fileCandidate && (
                    <>
                      <h6>{l.fileDifference}</h6>
                      {compare(page.file, fileCandidate)}
                    </>
                  )}
                  <p>{l.warning}</p>
                </section>
              )}
              {page.page > 1 && (
                <Button onClick={() => follow({ page: page.page - 1 })}>
                  {l.previous}
                </Button>
              )}
              {page.nextPage !== null && (
                <Button onClick={() => follow({ page: page.nextPage! })}>
                  {l.next}
                </Button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
