import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import { useLayoutEffect, useRef, useState } from "react";
import type { Language } from "./read-only-app";
import {
  createPreparationModel,
  type PreparationKind,
  type PreparationSelection,
  type PreparationState,
} from "./preparation-model";
const labels = {
  fr: {
    movie: "Préparer un film",
    series: "Préparer une série",
    subtitle: "Prévisualisation consultative · aucun ajout",
    awaiting: "En attente d’une identité explicite…",
    loading: "Lecture des références et préparation…",
    unavailable:
      "Préparation indisponible ou non autorisée. Aucune ancienne donnée n’est réutilisée.",
    source: "Source sélectionnée",
    existing: "Déjà enregistré sur cette source",
    notObserved: "Enregistrement non observé",
    notGranted: "Aucune autorisation d’ajout",
    choose: "Choisir les réglages",
    prepared: "Prévisualisation obtenue",
    settingsUnavailable:
      "Réglages devenus indisponibles, relire les références.",
    blocked: "Plan non disponible ou non qualifié",
    metadata: "Métadonnées non résolues",
    conflict: "Enregistrement ambigu",
    excluded: "Film exclu selon la source",
    incompatible: "Source incompatible",
    profile: "Profil qualité",
    folder: "Dossier racine",
    tags: "Tags",
    select: "Sélectionner",
    mode: "Mode prévu si ajout ultérieur",
    availability: "Disponibilité minimale",
    announced: "Annoncé",
    inCinemas: "Au cinéma",
    released: "Sorti",
    auto: "Recherche automatique prévue",
    later: "Recherche manuelle ultérieure",
    monitor: "Surveiller seulement",
    unmonitored: "Non surveillé",
    seriesType: "Type de série",
    standard: "Standard",
    anime: "Anime",
    daily: "Quotidienne",
    seasonFolder: "Dossier par saison",
    seasons: "Saisons à surveiller",
    specials: "Spéciales (0)",
    future: "Saisons futures",
    preview: "Prévisualiser sans ajouter",
    notValid:
      "Choisir des références visibles et un mode cohérent avec les saisons.",
    missingSeasons: "Saisons non renseignées : aucune proposition sûre.",
    yes: "Oui",
    no: "Non",
    unknown: "Inconnu",
    search: "Recherche prévue si ajout",
    futureSearch: "Recherche automatique future possible",
    monitored: "Surveillance prévue",
    file: "Fichier déclaré",
    fallback:
      "Utilise la conversation si la prévisualisation interactive n’est pas disponible.",
    disclaimer:
      "Les références et le plan décrivent seulement une intention consultative. Aucun ajout, surveillance, téléchargement, recherche automatique ou commande n’est lancé. Pour prévisualiser, Arr peut relire ses métadonnées et ses réglages.",
  },
  en: {
    movie: "Prepare a movie",
    series: "Prepare a series",
    subtitle: "Consultative preview · no addition",
    awaiting: "Waiting for explicit identity…",
    loading: "Reading references and preparing…",
    unavailable:
      "Preparation unavailable or not authorized. Older data is not reused.",
    source: "Selected source",
    existing: "Already registered on this source",
    notObserved: "Registration not observed",
    notGranted: "No addition authorization",
    choose: "Choose settings",
    prepared: "Prepared preview",
    settingsUnavailable: "Settings unavailable; choose current references.",
    blocked: "Plan unavailable or not qualified",
    metadata: "Metadata unresolved",
    conflict: "Ambiguous registration",
    excluded: "Movie reported excluded",
    incompatible: "Incompatible source",
    profile: "Quality profile",
    folder: "Root folder",
    tags: "Tags",
    select: "Select",
    mode: "Planned mode if later added",
    availability: "Minimum availability",
    announced: "Announced",
    inCinemas: "In cinemas",
    released: "Released",
    auto: "Planned automatic search",
    later: "Manual search later",
    monitor: "Monitor only",
    unmonitored: "Unmonitored",
    seriesType: "Series type",
    standard: "Standard",
    anime: "Anime",
    daily: "Daily",
    seasonFolder: "Season folders",
    seasons: "Seasons to monitor",
    specials: "Specials (0)",
    future: "Future seasons",
    preview: "Preview without adding",
    notValid: "Choose visible references and a mode consistent with seasons.",
    missingSeasons: "Seasons not reported: no safe proposal.",
    yes: "Yes",
    no: "No",
    unknown: "Unknown",
    search: "Planned search if added",
    futureSearch: "Future automatic search possible",
    monitored: "Planned monitoring",
    file: "Reported file",
    fallback: "Use the conversation when interactive preview is unavailable.",
    disclaimer:
      "References and plan express a consultative intention only. No addition, monitoring change, download, automatic search or command is launched. Arr may reread metadata and settings for an explicit preview.",
  },
} as const;
type Ready = Extract<
  NonNullable<PreparationState["data"]>,
  { references: unknown }
>;
const modes = [
  "automatic-search",
  "manual-later",
  "monitor-only",
  "unmonitored",
] as const;
const modeText = {
  "automatic-search": "auto",
  "manual-later": "later",
  "monitor-only": "monitor",
  unmonitored: "unmonitored",
} as const;
function Form({
  kind,
  d,
  state,
  language,
  submit,
}: {
  kind: PreparationKind;
  d: Ready;
  state: PreparationState;
  language: Language;
  submit: (v: PreparationSelection) => void;
}) {
  const t = labels[language],
    previous = state.selection?.selection,
    series = "series" in d ? d.series : null;
  const priorSeries = previous && "seriesType" in previous ? previous : null,
    priorMovie =
      previous && "minimumAvailability" in previous ? previous : null;
  const [profile, setProfile] = useState(
    d.references.profiles.some((x) => x.id === previous?.profileId)
      ? String(previous?.profileId)
      : "",
  );
  const [folder, setFolder] = useState(
    d.references.folders.some((x) => x.id === previous?.folderId)
      ? String(previous?.folderId)
      : "",
  );
  const [tags, setTags] = useState(
    previous?.tagIds.filter((id) =>
      d.references.tags.some((x) => x.id === id),
    ) ?? [],
  );
  const [mode, setMode] = useState<PreparationSelection["mode"]>(
    previous?.mode ?? "unmonitored",
  );
  const [availability, setAvailability] = useState<
    "announced" | "inCinemas" | "released"
  >(priorMovie?.minimumAvailability ?? "released");
  const [type, setType] = useState<"standard" | "anime" | "daily">(
    priorSeries?.seriesType ?? series?.seriesType ?? "standard",
  );
  const [seasonFolder, setSeasonFolder] = useState(
    priorSeries?.seasonFolder ?? true,
  );
  const [picked, setPicked] = useState<number[]>(
    d.state === "prepared" && "plan" in d.settings
      ? d.settings.plan.selectedSeasons
      : priorSeries?.seasonSelection.kind === "exact"
        ? priorSeries.seasonSelection.seasons.filter((n) =>
            series?.seasons?.includes(n),
          )
        : [],
  );
  const [future, setFuture] = useState(priorSeries?.futureSeasons ?? false);
  const common = {
    profileId: Number(profile),
    folderId: Number(folder),
    tagIds: tags,
    mode,
  };
  const selection: PreparationSelection =
    kind === "movie"
      ? { ...common, minimumAvailability: availability }
      : {
          ...common,
          seriesType: type,
          seasonFolder,
          seasonSelection: picked.length
            ? { kind: "exact", seasons: [...picked].sort((a, b) => a - b) }
            : future
              ? { kind: "future-seasons-only" }
              : { kind: "none" },
          includeSpecials: picked.includes(0),
          futureSeasons: future,
        };
  const valid = createPreparationModel(kind).next(state, selection) !== null;
  return (
    <section aria-label={t.choose}>
      <h3>{t.choose}</h3>
      <div className="preparation-fields">
        <label>
          {t.profile}
          <select
            value={profile}
            onChange={(e) => setProfile(e.currentTarget.value)}
          >
            <option value="">{t.select}</option>
            {d.references.profiles.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t.folder}
          <select
            value={folder}
            onChange={(e) => setFolder(e.currentTarget.value)}
          >
            <option value="">{t.select}</option>
            {d.references.folders.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        {d.references.tags.length > 0 && (
          <label>
            {t.tags}
            <select
              multiple
              value={tags.map(String)}
              onChange={(e) =>
                setTags(
                  Array.from(e.currentTarget.selectedOptions, (x) =>
                    Number(x.value),
                  ),
                )
              }
            >
              {d.references.tags.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {t.mode}
          <select
            value={mode}
            onChange={(e) =>
              setMode(e.currentTarget.value as PreparationSelection["mode"])
            }
          >
            {modes.map((m) => (
              <option key={m} value={m}>
                {t[modeText[m]]}
              </option>
            ))}
          </select>
        </label>
        {kind === "movie" ? (
          <label>
            {t.availability}
            <select
              value={availability}
              onChange={(e) =>
                setAvailability(e.currentTarget.value as typeof availability)
              }
            >
              {(["announced", "inCinemas", "released"] as const).map((x) => (
                <option key={x} value={x}>
                  {t[x]}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <>
            <label>
              {t.seriesType}
              <select
                value={type}
                onChange={(e) => setType(e.currentTarget.value as typeof type)}
              >
                {(["standard", "anime", "daily"] as const).map((x) => (
                  <option key={x} value={x}>
                    {t[x]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={seasonFolder}
                onChange={(e) => setSeasonFolder(e.currentTarget.checked)}
              />
              {t.seasonFolder}
            </label>
            <fieldset>
              <legend>{t.seasons}</legend>
              {series?.seasons?.length ? (
                series.seasons.map((n) => (
                  <label key={n}>
                    <input
                      type="checkbox"
                      checked={picked.includes(n)}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        setPicked((old) =>
                          checked ? [...old, n] : old.filter((x) => x !== n),
                        );
                      }}
                    />
                    {n === 0 ? t.specials : n}
                  </label>
                ))
              ) : (
                <p>{t.missingSeasons}</p>
              )}
            </fieldset>
            <label>
              <input
                type="checkbox"
                checked={future}
                onChange={(e) => setFuture(e.currentTarget.checked)}
              />
              {t.future}
            </label>
          </>
        )}
      </div>
      {!valid && <p className="view-note">{t.notValid}</p>}
      <Button disabled={!valid} onClick={() => submit(selection)}>
        {t.preview}
      </Button>
    </section>
  );
}
export function PreparationView({
  kind,
  state,
  language,
  canNavigate,
  action,
}: {
  kind: PreparationKind;
  state: PreparationState;
  language: Language;
  canNavigate: boolean;
  action: (selection: PreparationSelection) => boolean;
}) {
  const t = labels[language],
    d = state.data;
  const statusRef = useRef<HTMLParagraphElement>(null),
    local = useRef<number | null>(null);
  const submit = (s: PreparationSelection) => {
    local.current = state.version + 1;
    if (!action(s)) local.current = null;
  };
  useLayoutEffect(() => {
    if (local.current === state.version) {
      local.current = null;
      statusRef.current?.focus();
    } else if (local.current !== null && local.current < state.version)
      local.current = null;
  }, [state.version]);
  const boolean = (v: boolean | null) =>
    v === null ? t.unknown : v ? t.yes : t.no;
  const entity =
    d && "movie" in d ? d.movie : d && "series" in d ? d.series : null;
  const resultLabel =
    d?.state === "metadata-not-resolved"
      ? t.metadata
      : d?.state === "registration-conflict"
        ? t.conflict
        : d?.state === "metadata-excluded"
          ? t.excluded
          : d?.state === "incompatible"
            ? t.incompatible
            : d?.state === "settings-unavailable"
              ? t.settingsUnavailable
              : d?.state === "selection-blocked"
                ? t.blocked
                : d?.state === "prepared"
                  ? t.prepared
                  : d?.state === "existing"
                    ? t.existing
                    : d?.state === "choose-settings"
                      ? t.choose
                      : t.unavailable;
  return (
    <main className="library-view" aria-label={t[kind]}>
      <h1>{t[kind]}</h1>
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
              : resultLabel}
      </p>
      {!canNavigate && <p className="view-note">{t.fallback}</p>}
      {d && (
        <Panel title={t.source} note={d.source}>
          {entity && (
            <h3 className="diagnostic-heading">
              {entity.title}
              {entity.year === null ? "" : " (" + entity.year + ")"}
            </h3>
          )}
          <p>
            {kind === "movie" && "tmdbId" in d
              ? "TMDB " + d.tmdbId
              : "tvdbId" in d
                ? "TVDB " + d.tvdbId
                : ""}
          </p>
          <StatusBadge>{t.notGranted}</StatusBadge>
          {d.state === "existing" && (
            <p>
              {t.existing} · {t.monitored}:{" "}
              {boolean("movie" in d ? d.movie.monitored : d.series.monitored)}
            </p>
          )}
          {"references" in d && (
            <>
              <p>{t.notObserved}</p>
              {d.state === "prepared" && (
                <section aria-label={t.prepared}>
                  <h3>{t.prepared}</h3>
                  <p>
                    {t.profile}: {d.settings.profile.label} · {t.folder}:{" "}
                    {d.settings.folder.label}
                  </p>
                  <p>
                    {t.tags}:{" "}
                    {d.settings.tags.map((x) => x.label).join(", ") ||
                      t.unknown}{" "}
                    · {t.mode}: {t[modeText[d.settings.mode]]}
                  </p>
                  {"minimumAvailability" in d.settings ? (
                    <p>
                      {t.availability}: {t[d.settings.minimumAvailability]} ·{" "}
                      {t.monitored}: {boolean(d.settings.monitored)} ·{" "}
                      {t.search}: {boolean(d.settings.searchForMovie)} ·{" "}
                      {t.futureSearch}:{" "}
                      {boolean(d.settings.futureAutomaticSearchPossible)}
                    </p>
                  ) : (
                    <>
                      <p>
                        {t.seriesType}: {t[d.settings.seriesType]} ·{" "}
                        {t.seasonFolder}: {boolean(d.settings.seasonFolder)}
                      </p>
                      <p>
                        {t.seasons}:{" "}
                        {d.settings.plan.selectedSeasons
                          .map((n) => (n === 0 ? t.specials : n))
                          .join(", ") || t.no}{" "}
                        · {t.future}:{" "}
                        {boolean(d.settings.plan.monitorNewItems === "all")} ·{" "}
                        {t.search}:{" "}
                        {boolean(d.settings.plan.searchForMissingEpisodes)}
                      </p>
                    </>
                  )}
                </section>
              )}
              {canNavigate && (
                <Form
                  key={state.version}
                  kind={kind}
                  d={d}
                  state={state}
                  language={language}
                  submit={submit}
                />
              )}
            </>
          )}
        </Panel>
      )}
      <p className="view-note">{t.disclaimer}</p>
    </main>
  );
}
