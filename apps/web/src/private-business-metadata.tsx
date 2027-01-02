import { NativeAddition } from "./private-business-native-addition";
import { useState } from "react";
import { Button, Panel } from "@arrpilot/ui";
import type {
  BusinessContext,
  BusinessSource,
} from "./private-business-context";
import { useBusinessRead, ReadStatus } from "./private-business-views";
import type { Copy, Locale } from "./i18n";
import {
  parseMetadataPage,
  parseMetadataPreparation,
  metadataModes,
  availabilities,
  seriesTypes,
  type MetadataQuery,
  type LookupRequest,
  type MetadataPage,
  type MetadataPreparation,
  type MetadataSelection,
  type MetadataMode,
  type SeasonSelection,
  type FilmSelection,
  type SeriesSelection,
} from "./private-business-metadata-contract";

const copy = {
  fr: {
    heading: "Rechercher de nouveaux médias",
    note: "Recherche de métadonnées via l’instance Arr sélectionnée, uniquement à ta demande. Aucun ajout ni téléchargement.",
    source: "Instance",
    mode: "Type de recherche",
    title: "Titre",
    year: "Année (facultative)",
    search: "Rechercher",
    previous: "Page précédente",
    next: "Page suivante",
    presence: "Vérifier la présence",
    prepare: "Préparer l’ajout",
    results: "Résultats de métadonnées",
    conflicts: "Identités conflictuelles écartées",
    none: "Aucun résultat dans cette observation. Ce n’est pas une preuve d’absence.",
    excluded: "Exclu par le fournisseur",
    registered: "Enregistré dans cette instance",
    notObserved: "Non retrouvé dans cette instance",
    unavailable:
      "Observation indisponible. Relancer explicitement la recherche.",
    incompatible: "Version de l’instance incompatible",
    metadataNotResolved: "Métadonnées exactes non résolues",
    registrationConflict: "Inscription conflictuelle",
    existing: "Déjà enregistré : aucun changement",
    settingsUnavailable: "Paramètres indisponibles",
    blocked: "Sélection non qualifiée ou incohérente",
    choose: "Choisir les paramètres du projet d’ajout",
    profile: "Profil qualité",
    folder: "Dossier (libellé uniquement)",
    tags: "Tags",
    availability: "Disponibilité minimale",
    monitor: "Mode de surveillance",
    seriesType: "Type de série",
    seasonFolder: "Dossiers par saison",
    seasonSelection: "Saisons à surveiller",
    specials: "Inclure les épisodes spéciaux",
    future: "Surveiller les futures saisons",
    lastN: "Nombre de saisons",
    exact: "Saisons exactes",
    preview: "Vérifier le plan",
    prepared: "Plan consultatif",
    yes: "Oui",
    no: "Non",
    plannedSearch: "Recherche automatique prévue",
    plannedMonitor: "Surveillance prévue",
    plannedFuture: "Surveillance future possible",
    plannedSeasons: "Saisons sélectionnées",
    notGranted:
      "Aucune autorisation d’ajout accordée. Aucun changement dans Arr.",
    chooseOption: "Sélectionner",
    noSource: "Aucune instance autorisée de ce type",
    unknown: "Inconnu",
    details: "Métadonnées",
    originalTitle: "Titre original",
    genres: "Genres",
    duration: "Durée",
    rating: "Note",
    votes: "votes",
    collection: "Collection",
    knownSeasons: "Saisons connues",
    airing: "Prochaine diffusion déclarée",
    synopsis: "Synopsis",
    fileReported: "Fichier signalé par Arr",
    fileNone: "Aucun fichier signalé",
    fileUnknown: "Fichier non vérifié",
    profileId: "Profil ID",
  },
  en: {
    heading: "Search for new media",
    note: "Metadata lookup through the selected Arr instance, only when requested. No addition or download.",
    source: "Instance",
    mode: "Search type",
    title: "Title",
    year: "Year (optional)",
    search: "Search",
    previous: "Previous page",
    next: "Next page",
    presence: "Check presence",
    prepare: "Prepare addition",
    results: "Metadata results",
    conflicts: "Conflicting identities excluded",
    none: "No results in this observation. This is not proof of absence.",
    excluded: "Excluded by provider",
    registered: "Registered on this instance",
    notObserved: "Not observed on this instance",
    unavailable: "Observation unavailable. Explicitly search again.",
    incompatible: "Incompatible instance version",
    metadataNotResolved: "Exact metadata not resolved",
    registrationConflict: "Conflicting registration",
    existing: "Already registered: no change",
    settingsUnavailable: "Settings unavailable",
    blocked: "Selection unqualified or inconsistent",
    choose: "Choose settings for the proposed addition",
    profile: "Quality profile",
    folder: "Folder (label only)",
    tags: "Tags",
    availability: "Minimum availability",
    monitor: "Monitoring mode",
    seriesType: "Series type",
    seasonFolder: "Season folders",
    seasonSelection: "Seasons to monitor",
    specials: "Include specials",
    future: "Monitor future seasons",
    lastN: "Number of seasons",
    exact: "Exact seasons",
    preview: "Review plan",
    prepared: "Consultative plan",
    yes: "Yes",
    no: "No",
    plannedSearch: "Planned automatic search",
    plannedMonitor: "Planned monitoring",
    plannedFuture: "Possible future monitoring",
    plannedSeasons: "Selected seasons",
    notGranted: "No addition authorization granted. No change in Arr.",
    chooseOption: "Select",
    noSource: "No authorized instance of this kind",
    unknown: "Unknown",
    details: "Metadata",
    originalTitle: "Original title",
    genres: "Genres",
    duration: "Runtime",
    rating: "Rating",
    votes: "votes",
    collection: "Collection",
    knownSeasons: "Known seasons",
    airing: "Next reported airing",
    synopsis: "Synopsis",
    fileReported: "File reported by Arr",
    fileNone: "No file reported",
    fileUnknown: "File not verified",
    profileId: "Profile ID",
  },
} as const;
type Labels = (typeof copy)[keyof typeof copy];
const modes: Record<MetadataMode, readonly [string, string]> = {
  "automatic-search": ["Recherche automatique", "Automatic search"],
  "manual-later": ["Recherche manuelle ultérieure", "Manual search later"],
  "monitor-only": ["Surveillance uniquement", "Monitor only"],
  unmonitored: ["Sans surveillance", "Unmonitored"],
};
const seasonKinds = [
  "all",
  "first",
  "last",
  "last-n",
  "exact",
  "future-seasons-only",
  "none",
] as const;
const seasonLabels: Record<
  (typeof seasonKinds)[number],
  readonly [string, string]
> = {
  all: ["Toutes", "All"],
  first: ["Première", "First"],
  last: ["Dernière", "Last"],
  "last-n": ["Dernières N", "Last N"],
  exact: ["Sélection exacte", "Exact selection"],
  "future-seasons-only": ["Saisons futures uniquement", "Future seasons only"],
  none: ["Aucune", "None"],
};
type Props = {
  context: BusinessContext;
  t: Copy;
  locale: Locale;
  kind: "film" | "series";
  onDenied: () => void;
  beginRead: () => () => void;
};
export function BusinessMetadata(props: Props) {
  const { context, kind, locale } = props,
    l = copy[locale === "fr" ? "fr" : "en"];
  const sources = context.items.filter(
    (s) => s.kind === (kind === "film" ? "radarr" : "sonarr"),
  );
  const [chosen, setChosen] = useState(sources[0]?.id ?? "");
  const source = sources.find((s) => s.id === chosen);
  return (
    <Panel title={l.heading} note={l.note}>
      {sources.length ? (
        <label>
          {l.source}
          <select value={chosen} onChange={(e) => setChosen(e.target.value)}>
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p role="status">{l.noSource}</p>
      )}
      {source && (
        <MetadataSource key={source.id} {...props} source={source} l={l} />
      )}
    </Panel>
  );
}
function MetadataSource({
  context,
  t,
  locale,
  source,
  l,
  onDenied,
  beginRead,
}: Props & { source: BusinessSource; l: Labels }) {
  const film = source.kind === "radarr",
    idMode = film ? "tmdb" : "tvdb";
  const [mode, setMode] = useState<"title" | "imdb" | "tmdb" | "tvdb">("title");
  const [term, setTerm] = useState(""),
    [year, setYear] = useState("");
  const [submitted, setSubmitted] = useState<LookupRequest | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const search = useBusinessRead<MetadataPage>(context, beginRead, onDenied);
  const prep = useBusinessRead<MetadataPreparation>(
    context,
    beginRead,
    onDenied,
  );
  const [prepEpoch, setPrepEpoch] = useState(0);
  function reset() {
    search.reset();
    prep.reset();
    setSubmitted(null);
    setSelected(null);
    setPrepEpoch((x) => x + 1);
  }
  function submit(req: LookupRequest) {
    prep.reset();
    setSelected(null);
    setSubmitted(req);
    search.start(
      {
        action: "review",
        review: source.kind + "-lookup",
        draftId: source.id,
        query: { source: source.id, ...req },
      },
      (raw) => parseMetadataPage(raw, source, req),
      true,
    );
  }
  function prepare(id: number) {
    setSelected(id);
    setPrepEpoch((x) => x + 1);
    prep.start(
      {
        action: "review",
        review: source.kind + "-prepare-addition",
        draftId: source.id,
        query: {
          source: source.id,
          [film ? "tmdbId" : "tvdbId"]: id,
        },
      },
      (raw) => parseMetadataPreparation(raw, source, id),
      true,
    );
  }
  const clean = term.trim();
  let query: MetadataQuery | null = null;
  if (
    mode === "title" &&
    clean.length >= 2 &&
    clean.length <= 100 &&
    !/[\p{C}\u2028\u2029]/u.test(clean) &&
    !/(?:https?:\/\/|(?:tmdb|imdb|tvdb)(?:id)?\s*:|(?:imdb\.com|themoviedb\.org)\/)/iu.test(
      clean,
    ) &&
    (!year || /^(18|19|[2-9][0-9])\d{2}$/u.test(year))
  )
    query = { mode, title: clean, ...(year ? { year: Number(year) } : {}) };
  else if (mode === "imdb" && /^tt[0-9]{7,12}$/u.test(clean))
    query = { mode, id: clean };
  else if (
    mode === idMode &&
    /^\d{1,10}$/u.test(clean) &&
    Number(clean) > 0 &&
    Number(clean) <= 2147483647
  )
    query = { mode, id: Number(clean) };
  const page = search.state.kind === "ready" ? search.state.value : null;
  const result = prep.state.kind === "ready" ? prep.state.value : null;
  const navigate = (p: number, presence?: number) => {
    if (!submitted || page?.state !== "observed") return;
    submit({
      query: submitted.query,
      page: p,
      pageSize: page.pageSize,
      sessionId: page.sessionId,
      ...(presence === undefined ? {} : { verifyPresenceId: presence }),
    });
  };
  return (
    <>
      <form
        className="business-filters business-metadata-filters"
        onSubmit={(e) => {
          e.preventDefault();
          if (query) submit({ query, page: 1, pageSize: 10 });
        }}
      >
        <label>
          {l.mode}
          <select
            value={mode}
            onChange={(e) => {
              setMode(e.target.value as typeof mode);
              setTerm("");
              setYear("");
              reset();
            }}
          >
            <option value="title">{l.title}</option>
            <option value={idMode}>{idMode.toUpperCase()}</option>
            <option value="imdb">IMDb</option>
          </select>
        </label>
        <label>
          {mode === "title" ? l.title : mode.toUpperCase()}
          <input
            maxLength={100}
            value={term}
            onChange={(e) => {
              setTerm(e.target.value);
              reset();
            }}
          />
        </label>
        {mode === "title" && (
          <label>
            {l.year}
            <input
              inputMode="numeric"
              maxLength={4}
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                reset();
              }}
            />
          </label>
        )}
        <Button
          type="submit"
          disabled={!query || search.state.kind === "loading"}
        >
          {l.search}
        </Button>
      </form>
      <ReadStatus state={search.state} t={t} />
      {page && page.state !== "observed" && (
        <p role="status">
          {page.state === "incompatible" ? l.incompatible : l.unavailable}
        </p>
      )}
      {page?.state === "observed" && (
        <section aria-label={l.results}>
          <p role="status">
            {l.results}: {page.total} · {l.conflicts}: {page.conflicting}
          </p>
          {!page.total && <p>{l.none}</p>}
          <ul className="business-results business-metadata-results">
            {page.candidates.map((c) => (
              <li key={c.id} className="line">
                <div>
                  <strong>{c.title}</strong>
                  <small>
                    {c.year ?? l.unknown} · {idMode.toUpperCase()} {c.id}
                    {c.status ? " · " + c.status : ""}
                  </small>
                  {c.excluded && <p>{l.excluded}</p>}
                  <details>
                    <summary>
                      {l.details}: {c.title}
                    </summary>
                    <p>
                      {l.originalTitle}: {c.originalTitle ?? l.unknown} · IMDb{" "}
                      {c.imdbId ?? l.unknown}
                    </p>
                    <p>
                      {l.synopsis}: {c.overview ?? l.unknown}
                    </p>
                    <p>
                      {l.genres}: {c.genres?.join(", ") || l.unknown} ·{" "}
                      {l.duration}:{" "}
                      {c.runtime === null ? l.unknown : c.runtime + " min"}
                    </p>
                    <p>
                      {l.rating}:{" "}
                      {c.rating
                        ? (c.rating.tenths / 10).toLocaleString(locale) +
                          " / 10 (" +
                          (c.rating.provider === "tmdb" ? "TMDB" : "Sonarr") +
                          ", " +
                          c.rating.votes +
                          " " +
                          l.votes +
                          ")"
                        : l.unknown}
                    </p>
                    {film ? (
                      <p>
                        {l.collection}:{" "}
                        {c.collection
                          ? c.collection.title +
                            " (TMDB " +
                            c.collection.id +
                            ")"
                          : l.unknown}
                      </p>
                    ) : (
                      <p>
                        {l.knownSeasons}: {c.seasons?.join(", ") || l.unknown} ·{" "}
                        {l.airing}:{" "}
                        {c.nextAiring
                          ? new Date(c.nextAiring).toLocaleString(locale)
                          : l.unknown}
                      </p>
                    )}
                  </details>
                  {page.presence?.id === c.id && (
                    <p role="status">
                      {page.presence.state === "registered"
                        ? l.registered
                        : page.presence.state === "not-observed"
                          ? l.notObserved
                          : l.unavailable}
                      {page.presence.state === "registered" && (
                        <>
                          {" "}
                          ·{" "}
                          {page.presence.fileState === "reported"
                            ? l.fileReported
                            : page.presence.fileState === "none"
                              ? l.fileNone
                              : l.fileUnknown}{" "}
                          · {l.profileId}:{" "}
                          {page.presence.profileId ?? l.unknown} ·{" "}
                          {page.presence.quality ?? l.unknown}
                        </>
                      )}
                    </p>
                  )}
                </div>
                <Button onClick={() => navigate(page.page, c.id)}>
                  {l.presence}: {c.title}
                </Button>
                <Button disabled={c.excluded} onClick={() => prepare(c.id)}>
                  {l.prepare}: {c.title}
                </Button>
              </li>
            ))}
          </ul>
          <div className="business-filters business-metadata-filters">
            <Button
              disabled={page.page <= 1}
              onClick={() => navigate(page.page - 1)}
            >
              {l.previous}
            </Button>
            <span>{page.page}</span>
            <Button
              disabled={page.nextPage === null}
              onClick={() => page.nextPage && navigate(page.nextPage)}
            >
              {l.next}
            </Button>
          </div>
        </section>
      )}
      {selected !== null && (
        <section aria-label={l.prepare}>
          <ReadStatus state={prep.state} t={t} />
          {result && "references" in result && (
            <PreparationSettings
              key={selected + ":" + prepEpoch}
              result={result}
              l={l}
              locale={locale}
              film={film}
              source={source}
              context={context}
              beginRead={beginRead}
              onDenied={onDenied}
              t={t}
            />
          )}
          {result && !("references" in result) && (
            <p role="status">
              {result.state === "existing"
                ? l.existing
                : result.state === "incompatible"
                  ? l.incompatible
                  : result.state === "metadata-excluded"
                    ? l.excluded
                    : result.state === "metadata-not-resolved"
                      ? l.metadataNotResolved
                      : result.state === "registration-conflict"
                        ? l.registrationConflict
                        : l.unavailable}{" "}
              · {l.notGranted}
            </p>
          )}
        </section>
      )}
    </>
  );
}
function PreparationSettings({
  result,
  l,
  locale,
  film,
  source,
  context,
  beginRead,
  onDenied,
  t,
}: {
  result: Extract<MetadataPreparation, { references: unknown }>;
  l: Labels;
  locale: Locale;
  film: boolean;
  source: BusinessSource;
  context: BusinessContext;
  beginRead: () => () => void;
  onDenied: () => void;
  t: Copy;
}) {
  const review = useBusinessRead<MetadataPreparation>(
    context,
    beginRead,
    onDenied,
  );
  const reviewed = review.state.kind === "ready" ? review.state.value : null;
  const onReview = (selection: MetadataSelection) =>
    review.start(
      {
        action: "review",
        review: source.kind + "-prepare-addition",
        draftId: source.id,
        query: {
          source: source.id,
          [film ? "tmdbId" : "tvdbId"]: result.id,
          selection,
        },
      },
      (raw) => parseMetadataPreparation(raw, source, result.id, selection),
      true,
    );
  const language = locale === "fr" ? 0 : 1;
  const [profile, setProfile] = useState(""),
    [folder, setFolder] = useState(""),
    [tagIds, setTags] = useState<number[]>([]);
  const [mode, setMode] = useState<MetadataMode>("unmonitored"),
    [availability, setAvailability] =
      useState<FilmSelection["minimumAvailability"]>("released");
  const [seriesType, setSeriesType] =
      useState<SeriesSelection["seriesType"]>("standard"),
    [seasonFolder, setSeasonFolder] = useState(true);
  const [seasonKind, setSeasonKind] = useState<SeasonSelection["kind"]>("none"),
    [lastN, setLastN] = useState("1");
  const [exact, setExact] = useState<number[]>([]),
    [specials, setSpecials] = useState(false),
    [future, setFuture] = useState(false);
  const toggle = (a: number[], n: number, on: boolean) =>
    on ? [...a, n] : a.filter((x) => x !== n);
  const common = {
    profileId: Number(profile),
    folderId: Number(folder),
    tagIds,
    mode,
  };
  const kind: SeasonSelection =
    seasonKind === "exact"
      ? { kind: seasonKind, seasons: specials ? [...exact, 0] : exact }
      : seasonKind === "last-n"
        ? { kind: seasonKind, count: Number(lastN) }
        : { kind: seasonKind };
  const selection: MetadataSelection = film
    ? { ...common, minimumAvailability: availability }
    : {
        ...common,
        seriesType,
        seasonFolder,
        seasonSelection: kind,
        includeSpecials: specials,
        futureSeasons: future,
      };
  const valid =
    result.references.profiles.some((x) => x.id === common.profileId) &&
    result.references.folders.some((x) => x.id === common.folderId) &&
    tagIds.every((n) => result.references.tags.some((x) => x.id === n)) &&
    tagIds.length <= 30 &&
    (film ||
      ((kind.kind !== "exact" ||
        (kind.seasons.length > 0 &&
          kind.seasons.every((n) => result.seasons?.includes(n)))) &&
        (kind.kind !== "last-n" ||
          (Number.isInteger(kind.count) &&
            kind.count >= 1 &&
            kind.count <= 128))));
  return (
    <>
      <h3>
        {result.title} {result.year ?? ""} · {l.choose}
      </h3>
      <p>{l.notGranted}</p>
      {result.state === "settings-unavailable" && (
        <p role="status">{l.settingsUnavailable}</p>
      )}
      <form
        className="business-filters business-metadata-filters"
        onChange={review.reset}
        onSubmit={(e) => {
          e.preventDefault();
          if (valid) onReview(selection);
        }}
      >
        <label>
          {l.profile}
          <select
            required
            value={profile}
            onChange={(e) => setProfile(e.target.value)}
          >
            <option value="">{l.chooseOption}</option>
            {result.references.profiles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {l.folder}
          <select
            required
            value={folder}
            onChange={(e) => setFolder(e.target.value)}
          >
            <option value="">{l.chooseOption}</option>
            {result.references.folders.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <fieldset>
          <legend>{l.tags}</legend>
          {result.references.tags.map((r) => (
            <label key={r.id}>
              <input
                type="checkbox"
                checked={tagIds.includes(r.id)}
                onChange={(e) =>
                  setTags(toggle(tagIds, r.id, e.target.checked))
                }
              />
              {r.label}
            </label>
          ))}
        </fieldset>
        <label>
          {l.monitor}
          <select
            value={mode}
            onChange={(e) => setMode(e.target.value as MetadataMode)}
          >
            {metadataModes.map((m) => (
              <option key={m} value={m}>
                {modes[m][language]}
              </option>
            ))}
          </select>
        </label>
        {film ? (
          <label>
            {l.availability}
            <select
              value={availability}
              onChange={(e) =>
                setAvailability(
                  e.target.value as FilmSelection["minimumAvailability"],
                )
              }
            >
              {availabilities.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              {l.seriesType}
              <select
                value={seriesType}
                onChange={(e) =>
                  setSeriesType(e.target.value as SeriesSelection["seriesType"])
                }
              >
                {seriesTypes.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={seasonFolder}
                onChange={(e) => setSeasonFolder(e.target.checked)}
              />
              {l.seasonFolder}
            </label>
            <label>
              {l.seasonSelection}
              <select
                value={seasonKind}
                onChange={(e) =>
                  setSeasonKind(e.target.value as SeasonSelection["kind"])
                }
              >
                {seasonKinds.map((a) => (
                  <option key={a} value={a}>
                    {seasonLabels[a][language]}
                  </option>
                ))}
              </select>
            </label>
            {seasonKind === "last-n" && (
              <label>
                {l.lastN}
                <input
                  type="number"
                  min={1}
                  max={128}
                  value={lastN}
                  onChange={(e) => setLastN(e.target.value)}
                />
              </label>
            )}
            {seasonKind === "exact" && (
              <fieldset>
                <legend>{l.exact}</legend>
                {result.seasons
                  ?.filter((n) => n > 0)
                  .map((n) => (
                    <label key={n}>
                      <input
                        type="checkbox"
                        checked={exact.includes(n)}
                        onChange={(e) =>
                          setExact(toggle(exact, n, e.target.checked))
                        }
                      />
                      {n}
                    </label>
                  ))}
              </fieldset>
            )}
            <label>
              <input
                type="checkbox"
                checked={specials}
                onChange={(e) => setSpecials(e.target.checked)}
              />
              {l.specials}
            </label>
            <label>
              <input
                type="checkbox"
                checked={future}
                onChange={(e) => setFuture(e.target.checked)}
              />
              {l.future}
            </label>
          </>
        )}
        <Button
          type="submit"
          disabled={!valid || review.state.kind === "loading"}
        >
          {l.preview}
        </Button>
      </form>
      {review.state.kind !== "idle" && (
        <ReadStatus state={review.state} t={t} />
      )}
      {reviewed && reviewed.state !== "prepared" && (
        <p role="alert">
          {reviewed.state === "selection-blocked"
            ? l.blocked
            : reviewed.state === "existing"
              ? l.existing
              : reviewed.state === "registration-conflict"
                ? l.registrationConflict
                : reviewed.state === "metadata-excluded"
                  ? l.excluded
                  : l.settingsUnavailable}
          . {l.notGranted}
        </p>
      )}
      {reviewed?.state === "prepared" && (
        <>
          <div role="status">
            <h4>{l.prepared}</h4>
            <p>
              {l.profile}: {reviewed.plan.profile.label} · {l.folder}:{" "}
              {reviewed.plan.folder.label} · {l.tags}:{" "}
              {reviewed.plan.tags.map((t) => t.label).join(", ") || l.no}
            </p>
            {reviewed.plan.minimumAvailability !== undefined && (
              <p>
                {l.availability}: {reviewed.plan.minimumAvailability}
              </p>
            )}
            {reviewed.plan.seriesType !== undefined && (
              <p>
                {l.seriesType}: {reviewed.plan.seriesType} · {l.seasonFolder}:{" "}
                {reviewed.plan.seasonFolder ? l.yes : l.no}
              </p>
            )}
            <p>
              {l.monitor}: {modes[reviewed.plan.mode][language]} ·{" "}
              {l.plannedMonitor}: {reviewed.plan.monitored ? l.yes : l.no} ·{" "}
              {l.plannedSearch}: {reviewed.plan.search ? l.yes : l.no} ·{" "}
              {l.plannedFuture}: {reviewed.plan.future ? l.yes : l.no}
            </p>
            {reviewed.plan.seasons !== null && (
              <p>
                {l.plannedSeasons}: {reviewed.plan.seasons.join(", ") || l.no}
              </p>
            )}
            <p>{l.notGranted}</p>
          </div>
          {(film
            ? context.capabilities.nativeMovieAddition
            : context.capabilities.nativeSeriesAddition) && (
            <NativeAddition
              key={JSON.stringify([reviewed.id, selection, reviewed.plan])}
              context={context}
              source={source}
              prepared={reviewed}
              selection={selection}
              locale={locale}
              beginRead={beginRead}
              onDenied={onDenied}
            />
          )}
        </>
      )}
    </>
  );
}
