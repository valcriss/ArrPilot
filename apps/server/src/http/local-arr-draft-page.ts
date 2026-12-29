import {
  dashboardGlobalWidgets,
  dashboardSourceWidgets,
} from "@arrpilot/database";
import { libraryGenreKeys } from "../application/private-library-metadata.js";
import {
  runtimeBands,
  maxLanguageBuckets,
} from "../application/private-library-detail-statistics.js";
import {
  videoCodecs,
  audioCodecs,
  dynamicRanges,
} from "../application/private-library-file-metadata.js";
import {
  maxPrivateSonarrCalendarDays,
  maxPrivateSonarrCalendarRows,
} from "../application/private-sonarr-calendar.js";
import {
  maxPrivateReleaseWindowDays,
  privateMovieReleaseKinds,
} from "../application/private-movie-release-dates.js";
import { summarizePrivateEpisodeFiles } from "../application/private-sonarr-episode-file-statistics.js";
import { classifyPrivateEpisodeFile } from "../application/private-sonarr-episode-file-filter.js";
import { indexPrivateWorkKeys } from "../application/private-work-identity.js";
import { maxPrivateCatalogueRows } from "../application/private-arr-catalogue-limits.js";
import { maxFixtureEntries } from "../application/fixture-addition-batch.js";
import { fixtureAdditionCandidates } from "../application/fixture-addition-preview.js";
import { createHash } from "node:crypto";
import {
  maxPrivateCatalogueIdentity,
  privateCatalogueIdentityPattern,
  privateCatalogueIdentityPrefix,
} from "../application/private-catalogue-identity.js";

export const activeArrConnectionsPath = "/api/v1/local/active-arr-connections";
export const activeArrReviewPath = "/api/v1/local/active-arr-review";
export const activePersonalPreferencePath =
  "/api/v1/local/personal-media-preference";

export const privateWebQueuePairPath =
  "/api/v1/demo/instance-drafts/private-queue-pair";
export const privateWebReleaseSearchPath =
  "/api/v1/demo/instance-drafts/private-release-search";
export const privateWebMediaEvidencePath =
  "/api/v1/demo/instance-drafts/private-media-evidence";
export const privateWebQualityProfilesPath =
  "/api/v1/demo/instance-drafts/private-quality-profiles";
export const privateWebWantedPath =
  "/api/v1/demo/instance-drafts/private-wanted";
export const privateWebHistoryPath =
  "/api/v1/demo/instance-drafts/private-history";
export const privateWebQueuePath = "/api/v1/demo/instance-drafts/private-queue";
export const privateWebRadarrPagePath =
  "/api/v1/demo/instance-drafts/private-radarr-page";
const privateWebRadarrLookupPath = "/local/private-radarr-title-lookup";
const privateWebSonarrLookupPath = "/local/private-sonarr-title-lookup";
const privateWebRadarrPreparePath = "/local/private-radarr-movie-preparation";
export const privateArrDraftReadPath =
  "/api/v1/demo/instance-drafts/private-read";
export const privateArrDraftSonarrCalendarPath =
  "/api/v1/demo/instance-drafts/private-sonarr-calendar";
export const privateArrDraftMixedAgendaPath =
  "/api/v1/demo/instance-drafts/private-mixed-agenda";
export const privateArrDraftMixedAgendaExportPath =
  "/api/v1/demo/instance-drafts/private-mixed-agenda-export";
export const privateArrDraftEpisodesPath =
  "/api/v1/demo/instance-drafts/private-episodes";
export const privateArrDraftExportCheckPath =
  "/api/v1/demo/instance-drafts/private-export-check";
export const privateArrDraftDestinationPath =
  "/api/v1/demo/instance-drafts/private-destination";
export const privateArrDraftAdditionPath =
  "/api/v1/demo/instance-drafts/private-addition";
export const localArrDraftPagePath = "/configuration/instances";
export const localArrDraftApiPath = "/api/v1/demo/instance-drafts";
export const localArrDraftProbePath =
  "/api/v1/demo/instance-drafts/test-connection";

export const localArrDraftKeyPath = "/api/v1/demo/instance-drafts/key";
export const fixtureDraftLibraryPath =
  "/api/v1/demo/instance-drafts/library-preview";
export const fixtureDraftPublicationPath =
  "/api/v1/demo/instance-drafts/library-publication";
export const localArrDraftAddressPath = "/api/v1/demo/instance-drafts/address";
export const localArrDraftRenamePath = "/api/v1/demo/instance-drafts/rename";

export const localDemoObserverAccessPath = "/api/v1/demo/observer-access";

const sonarrCalendarCopy = {
  fr: {
    title: "Agenda Sonarr",
    from: "Début (UTC)",
    to: "Fin (UTC)",
    unmonitored: "Inclure les épisodes ou séries non surveillés",
    read: "Lire l’agenda",
    note: "Période inclusive, 31 jours maximum. Dates signalées par Sonarr, sans confirmation de diffusion.",
    invalid: "Choisis une période chronologique de 1 à 31 jours.",
    reading: "Lecture de l’agenda…",
    count: "Épisodes signalés : ",
    empty: "Aucun épisode signalé sur cette période.",
    unavailable: "Agenda indisponible sur cette source.",
    denied: "L’approbation ou la session n’est plus disponible.",
  },
  en: {
    title: "Sonarr calendar",
    from: "Start (UTC)",
    to: "End (UTC)",
    unmonitored: "Include unmonitored episodes or series",
    read: "Read calendar",
    note: "Inclusive period, up to 31 days. Dates reported by Sonarr are not confirmed broadcasts.",
    invalid: "Choose an ordered period of 1 to 31 days.",
    reading: "Reading calendar…",
    count: "Reported episodes: ",
    empty: "No episodes reported in this period.",
    unavailable: "Calendar unavailable on this source.",
    denied: "Approval or session is no longer available.",
  },
};

const publicationCopy = {
  fr: {
    title: "Source de test dans la bibliothèque",
    hint: "Cette source de test est en lecture seule. Le brouillon reste désactivé.",
    publish: "Ajouter à la bibliothèque de test",
    grant: "Autoriser la lecture pour l’observateur",
    revoke: "Retirer l’accès à l’observateur",
    withdraw: "Retirer de la bibliothèque de test",
    validate:
      "Teste à nouveau le brouillon approuvé avant d’ajouter la source ou d’accorder un accès.",
    stale: "Les accès ont changé. Vérifie l’état actualisé avant de réessayer.",
    unavailable:
      "État de la source indisponible. Recharge la page pour réessayer.",
    private: "Source ajoutée. Accès réservé à l’administrateur.",
    shared: "Source ajoutée. Accès de l’observateur accordé pour ce brouillon.",
    absent: "Source non ajoutée. Teste le brouillon pour pouvoir l’ajouter.",
  },
  en: {
    title: "Test source in the library",
    hint: "This test source is read-only. The draft stays disabled.",
    publish: "Add to the test library",
    grant: "Grant read access to the observer",
    revoke: "Revoke observer access",
    withdraw: "Remove from the test library",
    validate:
      "Test the approved draft again before adding the source or granting access.",
    stale: "Access has changed. Check the updated state before trying again.",
    unavailable:
      "Test source status is unavailable. Reload the page to try again.",
    private: "Source added. Only the administrator has access.",
    shared: "Source added. The observer has read access for this draft.",
    absent: "Source not added. Test the draft before adding it.",
  },
};

const referenceCopy = {
  fr: {
    title: "Références de destination de test",
    refresh: "Lire les profils et les dossiers",
    profiles: "Profils de qualité",
    folders: "Dossiers racines",
    empty: "Aucune référence configurée.",
    unavailable: "Lecture indisponible.",
    hidden: "Source non ajoutée ou accès indisponible.",
    loading: "Lecture en cours…",
    choose: "Choisir…",
    preview: "Vérifier cette destination",
    candidate: "Film ou série de test",
    addition: "Prévisualiser l’ajout",
    simulate: "Simuler cette demande",
    simulated: "Simulation enregistrée. Rien n’a été ajouté ni téléchargé.",
    repeated: "Même simulation retrouvée. Aucun nouveau résultat enregistré.",
    recheck:
      "Le choix n’est plus valide. Relis les références et refais l’aperçu.",
    capacity: "Trop de simulations récentes. Réessaie dans quelques minutes.",
    existing: "Déjà présent sur cette source.",
    conflicting: "Plusieurs identités correspondent. Aucun choix automatique.",
    indeterminate: "Catalogue incomplet. Impossible de conclure.",
    "not-observed": "Aucune copie observée sur cette source.",
    confirmed: "Référence confirmée.",
    changed: "Référence modifiée depuis la lecture.",
    missing: "Référence absente.",
    "needs-review": "Choix à revoir.",
    notice: "Aperçu de test uniquement, aucun réglage enregistré.",
  },
  en: {
    title: "Test destination references",
    refresh: "Read profiles and folders",
    profiles: "Quality profiles",
    folders: "Root folders",
    empty: "No references configured.",
    unavailable: "Read unavailable.",
    hidden: "Source not added or access unavailable.",
    loading: "Reading…",
    choose: "Select…",
    preview: "Check this destination",
    candidate: "Test film or series",
    addition: "Preview addition",
    simulate: "Rehearse this request",
    simulated: "Rehearsal recorded. Nothing was added or downloaded.",
    repeated: "Same rehearsal found. No new result was recorded.",
    recheck:
      "This selection is no longer valid. Read the references and preview again.",
    capacity: "Too many recent rehearsals. Try again in a few minutes.",
    existing: "Already present on this source.",
    conflicting: "Conflicting identities. No automatic selection.",
    indeterminate: "Incomplete catalogue. Cannot determine.",
    "not-observed": "No copy observed on this source.",
    confirmed: "Reference confirmed.",
    changed: "Reference changed since it was read.",
    missing: "Reference not found.",
    "needs-review": "Review your selection.",
    notice: "Test preview only. No settings are saved.",
  },
};

const seriesRehearsalCopy = {
  fr: {
    title: "Catalogue de séries de recette",
    empty: "Aucune série enregistrée en recette.",
    refresh: "Relire les séries de recette",
    review: "Vérifier l’inscription en recette",
    confirm: "Confirmer cette inscription de recette",
    record: "Inscrire la série en recette",
    recorded: "Série inscrite en recette. Sonarr n’a pas été modifié.",
    unknown:
      "Pas de réponse confirmée. Tu peux vérifier en renvoyant le même choix.",
    retry: "Vérifier cette inscription",
    duplicate: "Cette série est déjà inscrite en recette.",
    stale: "Le choix ou la source a changé. Vérifie de nouveau le parcours.",
    notReady:
      "Impossible de vérifier le périmètre ou la destination. Rien n’a été inscrit.",
    all: "Toutes les saisons observées",
    latest: "Saisons récentes observées",
    exact: "Saisons précises observées",
    futureYes: "Saisons futures : souhaitées (non appliqué)",
    futureNo: "Saisons futures : exclues",
    searchYes: "Recherche initiale : souhaitée (non lancée)",
    searchNo: "Sans recherche initiale",
  },
  en: {
    title: "Series rehearsal catalogue",
    empty: "No series recorded in rehearsal.",
    refresh: "Reload rehearsed series",
    review: "Review rehearsal registration",
    confirm: "Confirm this rehearsal registration",
    record: "Record series in rehearsal",
    recorded: "Series recorded in rehearsal. Sonarr was not changed.",
    unknown:
      "No confirmed response. You can check by resending the same selection.",
    retry: "Check this registration",
    duplicate: "This series is already recorded in rehearsal.",
    stale: "The selection or source changed. Review it again.",
    notReady:
      "The scope or destination could not be verified. Nothing was recorded.",
    all: "All observed seasons",
    latest: "Recent observed seasons",
    exact: "Exact observed seasons",
    futureYes: "Future seasons: requested (not applied)",
    futureNo: "Future seasons: excluded",
    searchYes: "Initial search: requested (not run)",
    searchNo: "No initial search",
  },
};

const filmRehearsalCopy = {
  fr: {
    title: "Catalogue de films seuls de recette",
    empty: "Aucun film seul enregistré en recette.",
    refresh: "Relire les films seuls de recette",
    review: "Vérifier l’inscription du film en recette",
    confirm: "Confirmer l’inscription de ce film en recette",
    record: "Inscrire le film en recette",
    recorded: "Film inscrit en recette. Radarr n’a pas été modifié.",
    unknown:
      "Pas de réponse confirmée pour le film. Tu peux renvoyer le même choix.",
    retry: "Vérifier cette inscription de film",
    duplicate: "Ce film est déjà inscrit en recette.",
    stale:
      "Le choix ou la destination a changé. Vérifie de nouveau le parcours.",
    notReady: "Impossible de vérifier le film ou la destination.",
    monitored: "Surveillance souhaitée (non appliquée)",
    unmonitored: "Sans surveillance",
    searchYes: "Recherche souhaitée (non lancée)",
    searchNo: "Sans recherche initiale",
  },
  en: {
    title: "Individual film rehearsal catalogue",
    empty: "No individual film recorded in rehearsal.",
    refresh: "Reload individual films in rehearsal",
    review: "Review film registration in rehearsal",
    confirm: "Confirm this film registration in rehearsal",
    record: "Record film in rehearsal",
    recorded: "Film recorded in rehearsal. Radarr was not changed.",
    unknown:
      "No confirmed response for the film. You can resend the same selection.",
    retry: "Check this film registration",
    duplicate: "This film is already recorded in rehearsal.",
    stale: "The selection or destination changed. Review it again.",
    notReady: "Could not verify the film or destination.",
    monitored: "Monitoring requested (not applied)",
    unmonitored: "No monitoring",
    searchYes: "Search requested (not started)",
    searchNo: "No initial search",
  },
};

const seriesBatchCopy = {
  fr: {
    review: "Vérifier le lot de séries de recette",
    confirm: "Confirmer l’inscription des séries vérifiées uniquement",
    record: "Inscrire le lot en recette",
    retry: "Vérifier le résultat du même lot",
    unknown:
      "Pas de réponse confirmée pour tout le lot. Tu peux reprendre les mêmes choix.",
    done: "Résultat par série de recette. Sonarr n’a pas été modifié.",
    ready: "Vérifiée",
    recorded: "Inscrite en recette",
    duplicate: "Déjà inscrite",
    conflict: "Choix présent plusieurs fois",
    stale: "Choix ou source modifiés",
    unavailable: "Résultat indisponible",
    blocked: "Non inscrite",
  },
  en: {
    review: "Review rehearsal series batch",
    confirm: "Confirm registration of reviewed series only",
    record: "Record batch in rehearsal",
    retry: "Check the same batch result",
    unknown:
      "No confirmed response for the full batch. You can resend the same selections.",
    done: "Rehearsal result per series. Sonarr was not changed.",
    ready: "Reviewed",
    recorded: "Recorded in rehearsal",
    duplicate: "Already recorded",
    conflict: "Selection repeated in the batch",
    stale: "Selection or source changed",
    unavailable: "Result unavailable",
    blocked: "Not recorded",
  },
};

const privateCatalogueCopy = {
  fr: {
    title: "Rechercher une copie dans le catalogue",
    hint: "Recherche dans cette source uniquement, par titre ou identifiant exact (tvdb:123 pour Sonarr, tmdb:123 pour Radarr).",
    phrase: "Titre ou identifiant",
    search: "Rechercher la copie",
    unavailable: "Catalogue indisponible.",
    empty: "Aucune copie ne correspond à la recherche.",
    omitted:
      "Certains résultats sans identifiant ne peuvent pas être sélectionnés.",
    more: "Affichage limité aux 20 premiers résultats.",
    choose: "Copie trouvée",
    unknownYear: "année inconnue",
    review: "Vérifier cette copie",
    present: "Copie présente. Rien n’a été modifié.",
    changed: "La copie a changé. Relance la recherche.",
    conflict: "Identités en conflit. Rien n’a été modifié.",
    unseen: "Saisons non renseignées.",
    noSeasons: "Aucune saison observée.",
    seasons: "Saisons observées : ",
  },
  en: {
    title: "Find a copy in the catalogue",
    hint: "Search this source only by title or exact ID (tvdb:123 for Sonarr, tmdb:123 for Radarr).",
    phrase: "Title or ID",
    search: "Find the copy",
    unavailable: "Catalogue unavailable.",
    empty: "No copy matches the search.",
    omitted: "Some results without an identifier cannot be selected.",
    more: "Only the first 20 results are shown.",
    choose: "Observed copy",
    unknownYear: "unknown year",
    review: "Check this copy",
    present: "Copy present. Nothing was changed.",
    changed: "The copy changed. Search again.",
    conflict: "Conflicting identities. Nothing was changed.",
    unseen: "Seasons not provided.",
    noSeasons: "No seasons observed.",
    seasons: "Observed seasons: ",
  },
};

const disposableTitleCopy = {
  fr: {
    title: "Rechercher un nouveau titre de test",
    hint: "Métadonnées fictives, même pour les titres absents de la bibliothèque. Aucun service externe n’est interrogé.",
    phrase: "Titre de test à rechercher",
    year: "Année (facultative)",
    format: "Par titre ou identifiant, par exemple tvdb:912 ou tmdb:913.",
    previous: "Page précédente",
    next: "Page suivante",
    page: "Page",
    expired: "Recherche expirée ou modifiée. Relance la recherche.",
    search: "Chercher le titre de test",
    choose: "Titre de test trouvé",
    review: "Prévisualiser ce titre",
    detail: "Voir la fiche du titre",
    detailTitle: "Fiche de test",
    compare: "Vérifier la présence par source",
    prepareElsewhere: "Préparer sur",
    collectionLabel: "Collection de films",
    collectionTarget: "Source Radarr pour la collection",
    collectionRead: "Consulter la collection",
    collectionPartial:
      "Métadonnées de collection incomplètes : seuls les titres connus sont affichés.",
    collectionPreview: "Prévisualiser la sélection",
    collectionSelectAll: "Sélectionner tous les films connus",
    collectionClear: "Vider la sélection",
    collectionProfile: "Profil qualité du lot",
    collectionFolder: "Dossier racine du lot",
    collectionReview: "Vérifier la destination du lot",
    collectionConfirm: "Je confirme la simulation de ce lot",
    collectionSimulate: "Simuler la préparation",
    collectionSimulated: "Simulation terminée. Aucun film n’a été ajouté.",
    collectionRecord: "Inscrire dans le catalogue de recette",
    collectionRecorded:
      "Catalogue de recette mis à jour. Aucun film ajouté dans Radarr.",
    collectionRecordConfirm:
      "Je confirme ce lot pour le catalogue de recette uniquement",
    collectionRehearsal: "Catalogue de recette",
    collectionRehearsalEmpty:
      "Aucun film de cette collection enregistré en recette.",

    collectionNote: "Aucun film ajouté et aucune surveillance activée.",
    collectionStates: {
      "rehearsal-duplicate":
        "Un film de ce lot figure déjà dans le catalogue de recette. Aucun film ajouté.",
      collectionRecordUnknown:
        "Pas de réponse confirmée. Tu peux vérifier en renvoyant le même lot.",
      collectionRecordRetry: "Vérifier cette inscription de collection",
      "rehearsal-unavailable": "Catalogue de recette indisponible.",
      "review-stale":
        "Le lot ou sa destination a changé. Vérifie à nouveau la sélection.",
      "destination-unavailable":
        "Profil ou dossier indisponible sur cette source de recette.",

      "not-in-collection": "Ce film n’appartient à aucune collection.",
      "collection-unconfirmed":
        "Collection non confirmée par la source de recette.",
      "selection-stale":
        "Les informations ont changé. Consultez à nouveau la collection.",
      "selection-invalid":
        "Un titre sélectionné n’appartient pas à cette collection.",
    },
    collectionAvailability: {
      future: "à venir",
      released: "sorti",
      unknown: "sortie inconnue",
    },
    collectionPreparation: {
      eligible: "peut être préparé",
      simulated: "préparation simulée",
      "already-present": "déjà présent",
      future: "à venir",
      unconfirmed: "à vérifier",
    },

    otherDestination: "Préparation sur une autre source",
    reviewDestination: "Vérifier cette destination",
    destinationReady: "Profil et dossier confirmés. Rien n’a été ajouté.",
    queueDestination: "Ajouter cette destination au lot de test",
    destinationIncomplete:
      "Profil ou dossier absent ou indisponible sur cette destination.",
    destinationChanged:
      "Le profil ou le dossier a changé. Relis les choix de cette source.",
    "target-changed": "La destination a changé. Relance la préparation.",

    chooseSources: "Brouillons à vérifier (8 maximum)",
    results: "Présence par source de test",
    noneVisible: "Aucune source sélectionnée consultable.",
    fewerVisible: "Certaines sources sélectionnées ne sont pas consultables.",
    hasFile: "fichier observé",
    noFile: "aucun fichier observé",
    unknownFile: "fichier non vérifiable",
    presenceStates: {
      existing: "Déjà enregistré",
      "not-observed": "Non enregistré",
      indeterminate: "Catalogue partiellement identifiable",
      conflicting: "Identités en conflit",
      unavailable: "Source indisponible",
    },
    knownSeasons: "Saisons connues",
    originalTitle: "Titre original",
    synopsis: "Synopsis",
    genres: "Genres",
    status: "État",
    runtime: "Durée",
    unknown: "Non renseigné",
    noGenres: "Aucun genre indiqué",
    minutes: "min",
    statuses: {
      continuing: "En cours",
      ended: "Terminée",
      upcoming: "À venir",
      announced: "Annoncé",
      inCinemas: "En salles",
      released: "Sorti",
      deleted: "Retiré",
    },
    unavailable:
      "Source de métadonnées de test indisponible. Relance la recherche pour réessayer.",
    empty: "Aucun titre de test ne correspond.",
    omitted: "Certains résultats ont des identifiants en conflit.",
    changed: "Le titre a changé. Relance la recherche.",
    present: "Aperçu de test uniquement. Rien n’a été ajouté.",
  },
  en: {
    title: "Find a new test title",
    hint: "Fictional metadata, even for titles outside the library. No external service is contacted.",
    phrase: "Test title to search",
    year: "Year (optional)",
    format: "Search by title or identifier, e.g. tvdb:912 or tmdb:913.",
    previous: "Previous page",
    next: "Next page",
    page: "Page",
    expired: "Search expired or changed. Search again.",
    search: "Find test title",
    choose: "Observed test title",
    review: "Preview this title",
    detail: "View title details",
    detailTitle: "Test title details",
    compare: "Check presence by source",
    prepareElsewhere: "Prepare on",
    collectionLabel: "Movie collection",
    collectionTarget: "Radarr source for the collection",
    collectionRead: "View collection",
    collectionPartial:
      "Incomplete collection metadata: only known titles are shown.",
    collectionPreview: "Preview selection",
    collectionSelectAll: "Select all known movies",
    collectionClear: "Clear selection",
    collectionProfile: "Batch quality profile",
    collectionFolder: "Batch root folder",
    collectionReview: "Review batch destination",
    collectionConfirm: "Confirm this batch simulation",
    collectionSimulate: "Simulate preparation",
    collectionSimulated: "Simulation complete. No movie has been added.",
    collectionRecord: "Record in rehearsal catalogue",
    collectionRecorded:
      "Rehearsal catalogue updated. No movie added in Radarr.",
    collectionRecordConfirm:
      "Confirm this batch for the rehearsal catalogue only",
    collectionRehearsal: "Rehearsal catalogue",
    collectionRehearsalEmpty:
      "No films from this collection have been recorded in rehearsal.",

    collectionNote:
      "No film has been added and monitoring has not been enabled.",
    collectionStates: {
      "rehearsal-duplicate":
        "A film in this batch already exists in the rehearsal catalogue. No film added.",
      collectionRecordUnknown:
        "No confirmed response. You can resend the same collection.",
      collectionRecordRetry: "Check this collection registration",
      "rehearsal-unavailable": "Rehearsal catalogue unavailable.",
      "review-stale":
        "The batch or destination changed. Review the selection again.",
      "destination-unavailable":
        "The profile or folder is unavailable on this test source.",

      "not-in-collection": "This movie does not belong to a collection.",
      "collection-unconfirmed":
        "The collection is not confirmed by the test source.",
      "selection-stale": "Information has changed. View the collection again.",
      "selection-invalid":
        "A selected title does not belong to this collection.",
    },
    collectionAvailability: {
      future: "upcoming",
      released: "released",
      unknown: "unknown release status",
    },
    collectionPreparation: {
      eligible: "eligible for preparation",
      simulated: "preparation simulated",
      "already-present": "already present",
      future: "upcoming",
      unconfirmed: "needs verification",
    },

    otherDestination: "Prepare on another source",
    reviewDestination: "Check this destination",
    destinationReady: "Profile and folder confirmed. Nothing was added.",
    queueDestination: "Add this destination to the test batch",
    destinationIncomplete:
      "Profile or folder missing or unavailable on this destination.",
    destinationChanged:
      "The profile or folder has changed. Read the choices from this source again.",
    "target-changed": "The destination has changed. Start preparation again.",

    chooseSources: "Draft sources to check (8 at most)",
    results: "Presence by test source",
    noneVisible: "None of the selected sources can be read.",
    fewerVisible: "Some selected sources cannot be read.",
    hasFile: "file observed",
    noFile: "no file observed",
    unknownFile: "file not verifiable",
    presenceStates: {
      existing: "Already registered",
      "not-observed": "Not registered",
      indeterminate: "Catalogue identities incomplete",
      conflicting: "Conflicting identities",
      unavailable: "Source unavailable",
    },
    knownSeasons: "Known seasons",
    originalTitle: "Original title",
    synopsis: "Synopsis",
    genres: "Genres",
    status: "Status",
    runtime: "Runtime",
    unknown: "Not provided",
    noGenres: "No genres listed",
    minutes: "min",
    statuses: {
      continuing: "Continuing",
      ended: "Ended",
      upcoming: "Upcoming",
      announced: "Announced",
      inCinemas: "In cinemas",
      released: "Released",
      deleted: "Removed",
    },
    unavailable:
      "Test metadata source unavailable. Run the search again to retry.",
    empty: "No test title matches.",
    omitted: "Some results have conflicting identifiers.",
    changed: "The title changed. Search again.",
    present: "Test preview only. Nothing was added.",
  },
};

const intentCopy = {
  fr: {
    mode: "Mode de surveillance (facultatif)",
    modes: {
      "monitor-only": "Surveiller sans recherche initiale",
      "monitor-and-search": "Surveiller avec recherche initiale simulée",
      "manual-later": "Surveiller, recherche manuelle plus tard",
      unmonitored: "Ne pas surveiller",
    },
    scope: "Saisons à inclure",
    scopes: {
      none: "Aucune saison déjà connue",
      all: "Toutes les saisons connues",
      latest: "Dernières saisons connues",
      exact: "Saisons précises (par numéro)",
    },
    latest: "Nombre de saisons",
    exact: "Numéros de saisons, séparés par des virgules",
    specials: "Inclure les épisodes spéciaux (S00)",
    future: "Inclure les saisons futures dans le scénario",
    invalid: "Saisis un nombre valide ou des numéros distincts.",
    "existing-unchanged": "Copie existante : sa surveillance reste inchangée.",
    "registration-unconfirmed":
      "Surveillance non décrite tant que la présence est incertaine.",
    "destination-unconfirmed":
      "Surveillance non décrite tant que la destination n’est pas confirmée.",
    "scope-required":
      "Choisis des saisons déjà connues ou un scénario futur sans recherche initiale.",
    incompatible: "Impossible de sélectionner des saisons sans surveillance.",
    "scope-unresolved": "Le périmètre demandé n’est pas confirmé.",
    reasons: {
      unavailable: "Métadonnées indisponibles.",
      "no-known-seasons": "Pas de saison connue.",
      "unknown-season": "Saison non connue dans le catalogue de test.",
      "not-enough-seasons": "Pas assez de saisons connues.",
    },
    known: "Saisons retenues",
    none: "Aucune saison connue retenue.",
    futureNote: "Saisons futures : intention seulement.",
    noAction: "Rien n’a été lancé.",
  },
  en: {
    mode: "Monitoring mode (optional)",
    modes: {
      "monitor-only": "Monitor without initial search",
      "monitor-and-search": "Monitor with simulated initial search",
      "manual-later": "Monitor, search manually later",
      unmonitored: "Do not monitor",
    },
    scope: "Seasons to include",
    scopes: {
      none: "No currently known seasons",
      all: "All known seasons",
      latest: "Latest known seasons",
      exact: "Specific season numbers",
    },
    latest: "Number of seasons",
    exact: "Season numbers, separated by commas",
    specials: "Include specials (S00)",
    future: "Include future seasons in the scenario",
    invalid: "Enter a valid count or distinct season numbers.",
    "existing-unchanged": "Existing copy: monitoring stays unchanged.",
    "registration-unconfirmed":
      "Monitoring not described while registration is uncertain.",
    "destination-unconfirmed":
      "Monitoring not described while the destination is unconfirmed.",
    "scope-required":
      "Select known seasons or a future-only scenario without an initial search.",
    incompatible: "Season selection requires monitoring.",
    "scope-unresolved": "The requested season scope is unconfirmed.",
    reasons: {
      unavailable: "Metadata unavailable.",
      "no-known-seasons": "No known seasons.",
      "unknown-season": "Unknown season in the test catalogue.",
      "not-enough-seasons": "Not enough known seasons.",
    },
    known: "Selected seasons",
    none: "No known seasons selected.",
    futureNote: "Future seasons: intent only.",
    noAction: "Nothing was started.",
  },
};

const batchCopy = {
  fr: {
    title: "Lot d’ajouts de test",
    add: "Ajouter au lot de test",
    preview: "Prévisualiser le lot",
    remove: "Retirer la ligne",
    empty: "Aucune demande dans le lot.",
    full: "Le lot est plein.",
    queued: "Demande ajoutée au lot de test.",
    pending: "Vérification du lot…",
    duplicate: "Demande en double, non prévisualisée.",
    unavailable: "Source ou lecture indisponible.",
    notice: "Lot temporaire. Aucun ajout ni recherche ne sera exécuté.",
  },
  en: {
    title: "Test addition batch",
    add: "Add to test batch",
    preview: "Preview batch",
    remove: "Remove row",
    empty: "No requests in the batch.",
    full: "The batch is full.",
    queued: "Request added to the test batch.",
    pending: "Checking the batch…",
    duplicate: "Duplicate request, not previewed.",
    unavailable: "Source or read unavailable.",
    notice: "Temporary batch. No additions or searches will be started.",
  },
};

const disposableBatchCopy = {
  fr: {
    title: "Lot de titres de test",
    add: "Ajouter ce titre au lot",
    preview: "Prévisualiser les titres du lot",
    changed: "Titre modifié, relance la recherche.",
    conflict: "Identité du titre en conflit.",
    expired: "Recherche expirée, sélectionne à nouveau le titre.",
    "not-visible": "Source non visible ou autorisation retirée.",
    rehearse: "Confirmer la simulation du lot",
    done: "Simulation du lot enregistrée.",
    repeated: "Même reçu de simulation retrouvé.",
    simulated: "Simulé, sans ajout.",
    ready: "Vérifié mais non simulé.",
    "not-ready": "Conditions de simulation non remplies.",
    "request-conflict": "Demande différente : refais l’aperçu.",
    capacity: "Trop de reçus en mémoire. Réessaie plus tard.",
  },
  en: {
    title: "Test title batch",
    add: "Add this title to the batch",
    preview: "Preview titles in the batch",
    changed: "Title changed; search again.",
    conflict: "Conflicting title identity.",
    expired: "Search expired; select the title again.",
    "not-visible": "Source not visible or permission withdrawn.",
    rehearse: "Confirm batch rehearsal",
    done: "Batch rehearsal recorded.",
    repeated: "Same rehearsal receipt recovered.",
    simulated: "Rehearsed without addition.",
    ready: "Checked but not rehearsed.",
    "not-ready": "Rehearsal conditions are not met.",
    "request-conflict": "Request differs; preview again.",
    capacity: "Too many receipts in memory. Try again later.",
  },
};

const script = `
const form = document.querySelector("form");
const summary = document.querySelector("#summary");
const status = document.querySelector("#status");
const rows = document.querySelector("#draft-rows");
const privateReadGroupHost = document.createElement("div");
rows.before(privateReadGroupHost);
const batchHost = document.querySelector("#fixture-addition-batch");
let additionBatch;
let disposableTitleBatch;
const submit = document.querySelector("button[type=submit]");
const probe = document.querySelector("#probe");
const probeStatus = document.querySelector("#probe-status");
const kindField = document.querySelector("#kind");
const defaults = document.querySelector("#default-references");
const profileField = document.querySelector("#default-profile");
const folderField = document.querySelector("#default-folder");
const preview = document.querySelector("#preview-defaults");
const defaultsStatus = document.querySelector("#defaults-status");
const draftTarget = document.querySelector("#defaults-target");
const save = document.querySelector("#save-defaults");
const saveSection = document.querySelector("#save-section");
const guidedStatus = document.querySelector("#guided-draft");
const cancelGuide = document.querySelector("#cancel-guide");
let localDrafts = [];
let canSave = false;
let guidedDraftId = "";
let fixtureBusy = false;
let fixtureRevision = 0;
const guidedDraft = () => localDrafts.find((draft) =>
  draft.id === guidedDraftId && draft.baseUrl && draft.hasApiKey);
function showGuidedDraft() {
  const target = guidedDraft();
  guidedStatus.hidden = !guidedDraftId;
  cancelGuide.hidden = !guidedDraftId;
  cancelGuide.disabled = fixtureBusy;
  guidedStatus.textContent = target
    ? "Réglages pour : " + target.name + " (" + (target.kind === "radarr" ? "Radarr" : "Sonarr") + ")."
    : "Ce brouillon n’est plus disponible pour les réglages. Choisis-en un autre.";
}
function updateTargets() {
  const prior = guidedDraftId || draftTarget.value;
  draftTarget.replaceChildren(new Option("Choisir un brouillon", ""));
  for (const draft of localDrafts.filter((item) =>
    item.kind === referencesKind && (!guidedDraftId || item.id === guidedDraft()?.id)))
    draftTarget.add(new Option(draft.name, draft.id));
  if (Array.from(draftTarget.options).some((item) => item.value === prior))
    draftTarget.value = prior;
  saveSection.hidden = !canSave;
  showGuidedDraft();
  updateButtons();
}
function updateButtons() {
  const unavailable = Boolean(guidedDraftId) && !guidedDraft();
  probe.disabled = fixtureBusy || unavailable;
  cancelGuide.disabled = fixtureBusy;
  for (const button of rows.querySelectorAll(".guide-defaults")) button.disabled = fixtureBusy;
  draftTarget.disabled = fixtureBusy || Boolean(guidedDraftId);
  profileField.disabled = fixtureBusy || unavailable;
  folderField.disabled = fixtureBusy || unavailable;
  preview.disabled = fixtureBusy || unavailable || !referencesKind ||
    !profileField.value || !folderField.value;
  save.disabled = preview.disabled || !canSave || !draftTarget.value ||
    (Boolean(guidedDraftId) && draftTarget.value !== guidedDraftId);
}
draftTarget.addEventListener("change", updateButtons);
let referencesKind = "";
function clearReferences() {
  referencesKind = "";
  defaults.hidden = true;
  preview.disabled = true;
  save.disabled = true;
  draftTarget.replaceChildren();
  profileField.replaceChildren();
  folderField.replaceChildren();
  defaultsStatus.textContent = "";
}
function populate(select, items, label, key) {
  select.add(new Option(label, ""));
  for (const item of items) select.add(new Option(item[key], String(item.id)));
}
function updatePreview() {
  updateButtons();
  defaultsStatus.textContent = "";
}
function resetFixtureSelection() {
  fixtureRevision++;
  clearReferences();
  probeStatus.textContent = "";
  updateTargets();
}
function selectGuide(id) {
  if (fixtureBusy) return;
  guidedDraftId = id;
  resetFixtureSelection();
  if (id) probe.focus();
}
cancelGuide.addEventListener("click", () => {
  selectGuide("");
  probe.focus();
});
kindField.addEventListener("change", () => {
  if (!guidedDraftId) resetFixtureSelection();
});
profileField.addEventListener("change", updatePreview);
folderField.addEventListener("change", updatePreview);
const key = document.querySelector("#api-key");
let csrf = "";
function referenceMessage(state) {
  switch (state) {
    case "profile-unavailable": return "Le profil de qualité n’est plus disponible. Relance le test et choisis un autre profil.";
    case "folder-unavailable": return "Le dossier racine n’est plus disponible. Relance le test et choisis un autre dossier.";
    case "reference-unavailable": return "Le profil et le dossier ne sont plus disponibles. Relance le test et choisis de nouveaux réglages.";
    case "unavailable": return "Serveur de test indisponible. Les réglages enregistrés n’ont pas été modifiés.";
    default: return "";
  }
}
async function checkReadiness(item, button, output, nextVerification) {
  if (!csrf || button.disabled) return;
  button.disabled = true;
  if (nextVerification) nextVerification.hidden = false;
  output.textContent = "Vérification des réglages enregistrés…";
  try {
    const response = await fetch("${localArrDraftProbePath}", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({ action: "readiness", draftId: item.id }),
    });
    if (!response.ok) throw new Error("unavailable");
    const result = await response.json();
    const messages = {
      incomplete: "Aucun réglage de démonstration enregistré. Choisis un profil et un dossier.",
      "fixture-verified": "Profil et dossier vérifiés sur le serveur de test. L’instance réelle n’a pas été vérifiée.",
      "reference-changed": "Un réglage enregistré a changé sur le serveur de test. Relance le test et vérifie ton choix.",
    };
    output.textContent = referenceMessage(result.state) || messages[result.state] || "Vérification non confirmée. Réessaie.";
    if (nextVerification && result.state === "fixture-verified") nextVerification.hidden = true;
  } catch {
    output.textContent = "Vérification non confirmée. Recharge la page et réessaie.";
  } finally {
    button.disabled = false;
  }
}
const accessSection = document.querySelector("#observer-access");
const accessRows = document.querySelector("#access-rows");
const accessStatus = document.querySelector("#access-status");
let accessBusy = false;
function showAccess(items) {
  accessRows.replaceChildren();
  for (const item of items) {
    const row = document.createElement("li");
    const verb = item.allowed ? "Retirer" : "Accorder";
    row.textContent = item.label + " : " + (item.allowed ? "lecture autorisée" : "aucun accès") + " ";
    const edit = document.createElement("button");
    edit.type = "button";
    edit.textContent = verb + " l’accès : " + item.label;
    const confirmation = document.createElement("div");
    confirmation.hidden = true;
    const explain = document.createElement("p");
    explain.textContent = "Confirmer le changement pour l’observateur de démonstration ?";
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.textContent = "Confirmer : " + verb.toLowerCase() + " l’accès à " + item.label;
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "Annuler";
    edit.addEventListener("click", () => { edit.hidden = true; confirmation.hidden = false; confirm.focus(); });
    cancel.addEventListener("click", () => { confirmation.hidden = true; edit.hidden = false; edit.focus(); });
    confirm.addEventListener("click", async () => {
      if (accessBusy || !csrf) return;
      accessBusy = true;
      confirm.disabled = true;
      accessStatus.textContent = "";
      try {
        const response = await fetch("${localDemoObserverAccessPath}", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
          body: JSON.stringify({ sourceId: item.id, expected: item.allowed, allow: !item.allowed }),
        });
        if (!response.ok) {
          accessStatus.textContent = "Changement refusé. Vérifie les droits affichés avant de réessayer.";
        } else {
          accessStatus.textContent = "Accès mis à jour pour l’observateur de démonstration.";
        }
        await loadAccess();
        accessStatus.focus();
      } catch {
        accessRows.replaceChildren();
        accessStatus.textContent = "Résultat non confirmé. Recharge la page pour relire les droits.";
        accessStatus.focus();
      } finally {
        accessBusy = false;
        confirm.disabled = false;
      }
    });
    confirmation.append(explain, confirm, cancel);
    row.append(edit, confirmation);
    accessRows.append(row);
  }
}
async function loadAccess() {
  const result = await fetch("${localDemoObserverAccessPath}", { cache: "no-store" });
  if (!result.ok) throw new Error("unavailable");
  showAccess((await result.json()).items);
}
const renameStatus = document.querySelector("#rename-status");
let renameBusy = false;
function attachDraftEdit(row, item, address = false) {
  const prior = address ? item.baseUrl ?? "" : item.name;
  const title = address ? "Modifier l’adresse" : "Renommer";
  const edit = document.createElement("button");
  edit.type = "button";
  edit.textContent = title;
  edit.setAttribute("aria-label", title + " : " + item.name);
  const renameForm = document.createElement("form");
  renameForm.hidden = true;
  const label = document.createElement("label");
  label.textContent = address ? "Nouvelle adresse" : "Nouveau nom";
  const input = document.createElement("input");
  input.value = prior;
  input.maxLength = address ? 2048 : 120;
  input.required = !address;
  label.append(input);
  const submitRename = document.createElement("button");
  submitRename.type = "submit";
  submitRename.textContent = address ? "Enregistrer l’adresse" : "Enregistrer le nom";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Annuler";
  edit.addEventListener("click", () => {
    renameStatus.textContent = "";
    edit.hidden = true;
    renameForm.hidden = false;
    input.focus();
    input.select();
  });
  cancel.addEventListener("click", () => {
    input.value = prior;
    renameForm.hidden = true;
    edit.hidden = false;
    edit.focus();
  });
  renameForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (renameBusy || !csrf || (!address && !input.value.trim())) return;
    renameBusy = true;
    submitRename.disabled = true;
    cancel.disabled = true;
    try {
      const response = await fetch(address ? "${localArrDraftAddressPath}" : "${localArrDraftRenamePath}", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify(address ? {
          draftId: item.id, expectedBaseUrl: item.baseUrl, baseUrl: input.value.trim(),
        } : {
          draftId: item.id, expectedName: item.name, name: input.value.trim(),
        }),
      });
      if (response.status === 204 || response.status === 409) {
        await load();
        renameStatus.textContent = response.status === 204
          ? (address ? "Adresse du brouillon enregistrée." : "Nom du brouillon mis à jour.")
          : (address
            ? "Le brouillon a changé. Vérifie l’adresse affichée avant de réessayer."
            : "Le brouillon a changé. Vérifie le nom affiché avant de réessayer.");
        renameStatus.focus();
      } else {
        renameStatus.textContent = address
          ? "Adresse non enregistrée. Vérifie l’adresse ou recharge la page."
          : "Nom non enregistré. Vérifie le nom ou recharge la page.";
      }
    } catch {
      renameStatus.textContent = "Résultat non confirmé. Recharge la page pour relire le brouillon.";
    } finally {
      submitRename.disabled = false;
      cancel.disabled = false;
      renameBusy = false;
    }
  });
  renameForm.append(label);
  if (address) {
    const hint = document.createElement("p");
    hint.textContent = "Si l’adresse change, la clé enregistrée sera retirée. Aucune connexion ne sera lancée.";
    renameForm.append(hint);
  }
  renameForm.append(submitRename, cancel);
  row.append(document.createElement("br"), edit, renameForm);
}
function attachDraftKey(row, item) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Ajouter une clé";
  button.setAttribute("aria-label", "Ajouter une clé : " + item.name);
  const localForm = document.createElement("form");
  localForm.hidden = true;
  const hint = document.createElement("p");
  hint.textContent = "Adresse du brouillon : " + item.baseUrl +
    ". Utilise une clé fictive : aucune connexion ne sera lancée.";
  const label = document.createElement("label");
  label.textContent = "Nouvelle clé de test";
  const input = document.createElement("input");
  input.type = "password";
  input.autocomplete = "new-password";
  input.maxLength = 256;
  input.required = true;
  label.append(input);
  const save = document.createElement("button");
  save.type = "submit";
  save.textContent = "Enregistrer la clé";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Annuler";
  button.addEventListener("click", () => {
    renameStatus.textContent = "";
    button.hidden = true;
    localForm.hidden = false;
    input.focus();
  });
  cancel.addEventListener("click", () => {
    input.value = "";
    localForm.hidden = true;
    button.hidden = false;
    button.focus();
  });
  localForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (renameBusy || !csrf || !input.value) return;
    renameBusy = true;
    save.disabled = true;
    cancel.disabled = true;
    try {
      const pending = fetch("${localArrDraftKeyPath}", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({
          draftId: item.id, expectedBaseUrl: item.baseUrl, apiKey: input.value,
        }),
      });
      input.value = "";
      const result = await pending;
      if (result.status === 204 || result.status === 409) {
        await load();
        renameStatus.textContent = result.status === 204
          ? "Clé de brouillon enregistrée."
          : "Le brouillon a changé. Vérifie son adresse et l’état de sa clé.";
        renameStatus.focus();
      } else {
        renameStatus.textContent = "Clé non enregistrée. Vérifie la saisie ou recharge la page.";
      }
    } catch {
      renameStatus.textContent = "Résultat non confirmé. Recharge la page pour relire le brouillon.";
    } finally {
      input.value = "";
      save.disabled = false;
      cancel.disabled = false;
      renameBusy = false;
    }
  });
  localForm.append(hint, label, save, cancel);
  row.append(document.createElement("br"), button, localForm);
}
function attachFixtureLibraryPreview(row, path = "${fixtureDraftLibraryPath}") {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Tester le brouillon et afficher sa bibliothèque";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const list = document.createElement("ul");
  list.setAttribute("aria-label", "Bibliothèque du brouillon de test");
  list.hidden = true;
  button.addEventListener("click", async () => {
    if (!csrf || button.disabled) return;
    button.disabled = true;
    list.replaceChildren();
    list.hidden = true;
    status.textContent = "Vérification du brouillon sur le serveur de test…";
    try {
      const validation = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: "{}",
      });
      if (!validation.ok) throw new Error("unavailable");
      const verified = await validation.json();
      if (verified.state === "not-validated") {
        status.textContent = "Ce brouillon ne correspond plus à la connexion de test approuvée.";
        return;
      }
      if (verified.state !== "validated") throw new Error("unavailable");
      const response = await fetch(path, { cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      const result = await response.json();
      if (result.state === "not-validated") {
        status.textContent = "Aperçu expiré ou configuration modifiée. Relance le test.";
        return;
      }
      const source = result.library?.sources?.[0];
      if (result.state !== "available" || source?.id !== verified.sourceId)
        throw new Error("unavailable");
      const media = source.library.series ?? source.library.movies ?? [];
      for (const item of media) {
        const entry = document.createElement("li");
        entry.textContent = item.title + " (" + item.year + ")";
        list.append(entry);
      }
      list.hidden = media.length === 0;
      status.textContent = media.length === 0
        ? "Bibliothèque de test accessible et vide. Le brouillon reste désactivé."
        : "Aperçu disponible en lecture seule. Le brouillon reste désactivé.";
    } catch {
      status.textContent = "Bibliothèque de test indisponible. Aucun réglage modifié.";
    } finally {
      button.disabled = false;
    }
  });
  row.append(document.createElement("br"), button, status, list);
}
function fixtureLocale() {
  try {
    return localStorage.getItem("arrpilot.preview.locale") === "en" ? "en" : "fr";
  } catch {
    return "fr";
  }
}
function attachFixturePublication(row, path = "${fixtureDraftPublicationPath}") {
  const locale = fixtureLocale();
  const copy = ${JSON.stringify(publicationCopy)}[locale];
  const panel = document.createElement("section");
  panel.lang = locale;
  panel.setAttribute("aria-label", copy.title);
  const hint = document.createElement("p");
  hint.textContent = copy.hint;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.tabIndex = -1;
  const choices = ["publish", "grant", "revoke", "withdraw"];
  let generation = null;
  let busy = false;
  const buttons = choices.map((action) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = copy[action];
    button.hidden = true;
    button.addEventListener("click", async () => {
      if (!generation || !csrf || busy || button.hidden) return;
      const hadFocus = document.activeElement === button;
      busy = true;
      additionBatch?.invalidate();
      disposableTitleBatch?.invalidate();
      for (const control of buttons) control.disabled = true;
      try {
        const response = await fetch(path, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
          body: JSON.stringify({ action, expectedGeneration: generation }),
        });
        if (response.ok) {
          show(await response.json());
        } else if (response.status === 409) {
          const result = await response.json();
          await refresh();
          status.textContent = result.state === "validation-required"
            ? (action === "grant" ? copy.changed : copy.validate)
            : copy.stale;
        } else {
          throw new Error("unavailable");
        }
      } catch {
        unavailable();
      } finally {
        busy = false;
        for (const control of buttons) control.disabled = false;
        if (hadFocus && button.hidden && (document.activeElement === button || document.activeElement === document.body)) status.focus();
      }
    });
    return button;
  });
  function unavailable() {
    generation = null;
    for (const button of buttons) button.hidden = true;
    status.textContent = copy.unavailable;
  }
  function show(state) {
    if (state.state !== "available" || typeof state.generation !== "string")
      throw new Error("unavailable");
    generation = state.generation;
    buttons[0].hidden = state.published;
    buttons[1].hidden = !state.published || state.viewerAllowed;
    buttons[2].hidden = !state.published || !state.viewerAllowed;
    buttons[3].hidden = !state.published;
    status.textContent = !state.published
      ? copy.absent
      : state.viewerAllowed
        ? copy.shared
        : copy.private;
  }
  async function refresh() {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) throw new Error("unavailable");
    show(await response.json());
  }
  panel.append(hint, status, ...buttons);
  row.append(panel);
  void refresh().catch(unavailable);
}
function makeFixtureIntentControls(kind, locale, changed, emptyChoice) {
  const copy = ${JSON.stringify(intentCopy)}[locale];
  const root = document.createElement("div");
  function field(parent, title, input) {
    const label = document.createElement("label");
    label.textContent = title + " ";
    label.append(input);
    parent.append(label);
    return label;
  }
  function select(parent, title, items, placeholder) {
    const input = document.createElement("select");
    const options = placeholder ? [["", placeholder], ...Object.entries(items)] : Object.entries(items);
    for (const [value, text] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = text;
      input.append(option);
    }
    field(parent, title, input);
    return input;
  }
  function check(parent, title) {
    const input = document.createElement("input");
    input.type = "checkbox";
    field(parent, title, input);
    return input;
  }
  const mode = select(root, copy.mode, copy.modes, emptyChoice);
  const scopeBox = document.createElement("div");
  let scope, count, exact, specials, future, countLabel, exactLabel, specialsLabel;
  if (kind === "sonarr") {
    scope = select(scopeBox, copy.scope, copy.scopes);
    count = document.createElement("input");
    count.type = "text";
    count.inputMode = "numeric";
    count.maxLength = 2;
    countLabel = field(scopeBox, copy.latest, count);
    exact = document.createElement("input");
    exact.type = "text";
    exact.maxLength = 100;
    exactLabel = field(scopeBox, copy.exact, exact);
    specials = check(scopeBox, copy.specials);
    specialsLabel = specials.parentElement;
    future = check(scopeBox, copy.future);
    root.append(scopeBox);
  }
  function sync() {
    if (scope) {
      scopeBox.hidden = !mode.value;
      countLabel.hidden = scope.value !== "latest";
      exactLabel.hidden = scope.value !== "exact";
      specialsLabel.hidden = scope.value !== "all" && scope.value !== "latest";
    }
  }
  function reset() {
    mode.value = "";
    if (scope) {
      scope.value = "none";
      count.value = "";
      exact.value = "";
      specials.checked = false;
      future.checked = false;
    }
    sync();
  }
  root.addEventListener("change", () => { sync(); changed(); });
  root.addEventListener("input", () => { sync(); changed(); });
  reset();
  function choice() {
    const value = mode.value;
    if (!value) return undefined;
    if (!scope) return { kind, mode: value };
    let seasons = null;
    if (scope.value === "all")
      seasons = { mode: "all", includeSpecials: specials.checked };
    if (scope.value === "latest") {
      const n = Number(count.value);
      if (!/^[1-9][0-9]?$/u.test(count.value) || n > 20) return null;
      seasons = { mode: "latest", count: n, includeSpecials: specials.checked };
    }
    if (scope.value === "exact") {
      const cells = exact.value.split(",").map(value => value.trim());
      const numbers = cells.map(Number);
      if (cells.length > 20 || cells.some(cell => !/^(?:0|[1-9][0-9]{0,3})$/u.test(cell)) ||
          new Set(numbers).size !== numbers.length) return null;
      seasons = { mode: "exact", numbers };
    }
    return { kind, mode: value, seasons, futureSeasons: future.checked };
  }
  function describe(plan) {
    if (plan.state !== "described") {
      const reason = plan.state === "scope-unresolved" ? " " + copy.reasons[plan.reason] : "";
      return copy[plan.state] + reason + " " + copy.noAction;
    }
    let text = copy.modes[plan.intent.mode] + ".";
    if (plan.kind === "sonarr") {
      text += " " + (plan.numbers.length
        ? copy.known + " : " + plan.numbers.map(n => "S" + String(n).padStart(2, "0")).join(", ") + "."
        : copy.none);
      if (plan.futureSeasons) text += " " + copy.futureNote;
    }
    return text + " " + copy.noAction;
  }
  return { root, reset, choice, describe, invalid: copy.invalid };
}

function makeFixtureAdditionBatch(disposable = false, seriesEnabled = false) {
  const locale = fixtureLocale();
  const copy = {
    ...${JSON.stringify(batchCopy)}[locale],
    ...(disposable ? ${JSON.stringify(disposableBatchCopy)}[locale] : {}),
  };
  const references = ${JSON.stringify(referenceCopy)}[locale];
  const intent = makeFixtureIntentControls("sonarr", locale, () => {}, references.choose);
  const title = document.createElement("h2");
  title.textContent = copy.title;
  const notice = document.createElement("p");
  notice.textContent = copy.notice;
  const queue = document.createElement("ol");
  queue.setAttribute("aria-label", copy.title);
  const preview = document.createElement("button");
  preview.type = "button";
  preview.textContent = copy.preview;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const results = document.createElement("ol");
  results.setAttribute("aria-live", "polite");
  const rehearse = document.createElement("button");
  rehearse.type = "button";
  rehearse.textContent = copy.rehearse || "";
  const rehearsalResults = document.createElement("ol");
  rehearsalResults.setAttribute("aria-live", "polite");
  const seriesBatch = ${JSON.stringify(seriesBatchCopy)}[locale];
  const checkSeries = document.createElement("button");
  checkSeries.type = "button";
  checkSeries.textContent = seriesBatch.review;
  const seriesGroup = document.createElement("div");
  let reviewedSeries = [];
  let pendingSeries;
  let pending;
  const drafts = [];
  let version = 0;
  let busy = false;
  function invalidate() {
    version += 1;
    results.replaceChildren();
    rehearsalResults.replaceChildren();
    seriesGroup.replaceChildren();
    reviewedSeries = [];
    pendingSeries = undefined;
    checkSeries.hidden = true;
    pending = undefined;
    rehearse.hidden = true;
    status.textContent = drafts.length ? "" : copy.empty;
  }
  function draw() {
    queue.replaceChildren();
    drafts.forEach((item, index) => {
      const row = document.createElement("li");
      row.textContent = item.label + " ";
      const remove = document.createElement("button");
      remove.type = "button";
      remove.disabled = busy;
      remove.textContent = copy.remove + " " + (index + 1);
      remove.addEventListener("click", () => {
        drafts.splice(index, 1);
        invalidate();
        draw();
      });
      row.append(remove);
      queue.append(row);
    });
    preview.disabled = drafts.length === 0 || busy;
    checkSeries.disabled = busy || reviewedSeries.length === 0;
    rehearse.disabled = busy || !pending;
  }
  function add(choice, label) {
    if (busy) return copy.pending;
    if (drafts.length >= ${maxFixtureEntries}) return copy.full;
    drafts.push({ choice, label });
    invalidate();
    draw();
    return copy.queued;
  }
  rehearse.addEventListener("click", async () => {
    if (busy || !pending) return;
    const observed = version;
    const input = pending;
    busy = true;
    draw();
    rehearsalResults.replaceChildren();
    status.textContent = copy.pending;
    try {
      const response = await fetch("${privateArrDraftAdditionPath}", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({ kind: "rehearseTitleBatch", input }),
      });
      if (!rehearse.isConnected || observed !== version) return;
      if (!response.ok) {
        if (response.status < 500) { pending = undefined; rehearse.hidden = true; }
        throw new Error();
      }
      const result = await response.json();
      if (!rehearse.isConnected || observed !== version) return;
      if (result.mode !== "simulation-only" || result.items.length !== input.choice.items.length) throw new Error();
      for (const item of result.items) {
        const row = document.createElement("li");
        row.textContent = item.ordinal + ". " + (copy[item.state] || copy.unavailable);
        rehearsalResults.append(row);
      }
      if (result.state === "simulated") {
        status.textContent = (result.repeated ? copy.repeated : copy.done) + " " + result.receipt;
      } else {
        status.textContent = copy[result.state] || copy.unavailable;
        if (result.state !== "capacity") { pending = undefined; rehearse.hidden = true; }
      }
    } catch {
      if (rehearse.isConnected && observed === version) status.textContent = copy.unavailable;
    } finally {
      busy = false;
      if (rehearse.isConnected) draw();
    }
  });
  async function sendSeriesBatch(stage, items) {
    const response = await fetch("${privateArrDraftAdditionPath}", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({ kind: "seriesBatchRehearsal", input: { stage, items } }),
    });
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (result.mode !== "series-batch-rehearsal" || !Array.isArray(result.items) ||
        result.items.length !== items.length ||
        !result.items.every((item, index) => item.ordinal === index + 1))
      throw new Error();
    return result.items;
  }
  function showSeriesBatch(items, labels) {
    const list = document.createElement("ol");
    list.setAttribute("aria-live", "polite");
    let uncertain = false;
    items.forEach((item, index) => {
      const row = document.createElement("li");
      const report = item.report;
      const state = report?.state;
      const statusText = state === "series-review" ? seriesBatch.ready
        : state === "series-recorded" ? seriesBatch.recorded
        : state === "series-duplicate" ? seriesBatch.duplicate
        : state === "series-stale" ? seriesBatch.stale
        : item.state === "duplicate-choice" ? seriesBatch.conflict
        : state === "series-not-ready" ? seriesBatch.blocked
        : seriesBatch.unavailable;
      if (statusText === seriesBatch.unavailable) uncertain = true;
      const details = state === "series-review" || state === "series-recorded"
        ? " · TVDB " + report.row.tvdbId + " · " + report.row.profile.name + " · " +
          report.row.folder.path + " · S " + report.row.seasons.join(", ")
        : "";
      row.textContent = labels[index] + " : " + statusText + details;
      list.append(row);
    });
    return { list, uncertain };
  }
  checkSeries.addEventListener("click", async () => {
    if (busy || reviewedSeries.length === 0) return;
    const generation = version;
    const choices = reviewedSeries;
    const active = () => checkSeries.isConnected && generation === version;
    pendingSeries = undefined;
    seriesGroup.replaceChildren();
    busy = true;
    draw();
    status.textContent = copy.pending;
    try {
      const items = await sendSeriesBatch("review", choices.map(({ selection }) => ({ stage: "review", selection })));
      if (!active()) return;
      const labels = choices.map(({ label }) => label);
      const { list } = showSeriesBatch(items, labels);
      seriesGroup.replaceChildren(list);
      const commands = [];
      const names = [];
      items.forEach(({ report }, index) => {
        if (report?.state !== "series-review") return;
        commands.push({ stage: "record", confirmed: true, proof: report.proof, selection: choices[index].selection });
        names.push(choices[index].label);
      });
      status.textContent = "";
      if (!commands.length) return;
      pendingSeries = { commands, names };
      const label = document.createElement("label");
      const confirm = document.createElement("input");
      confirm.type = "checkbox";
      label.append(confirm, " " + seriesBatch.confirm);
      const record = document.createElement("button");
      record.type = "button";
      record.textContent = seriesBatch.record;
      record.disabled = true;
      confirm.addEventListener("change", () => { record.disabled = !confirm.checked; });
      const outcomes = document.createElement("div");
      record.addEventListener("click", async () => {
        if (!active() || busy || !confirm.checked || !pendingSeries) return;
        const submitted = pendingSeries;
        busy = confirm.disabled = record.disabled = true;
        draw();
        status.textContent = copy.pending;
        try {
          const saved = await sendSeriesBatch("record", submitted.commands);
          if (!active()) return;
          const { list, uncertain } = showSeriesBatch(saved, submitted.names);
          outcomes.replaceChildren(list);
          if (uncertain) {
            status.textContent = seriesBatch.unknown;
            record.textContent = seriesBatch.retry;
            record.disabled = false;
          } else {
            pendingSeries = undefined;
            status.textContent = seriesBatch.done;
          }
        } catch {
          if (active()) {
            status.textContent = seriesBatch.unknown;
            record.textContent = seriesBatch.retry;
            record.disabled = false;
          }
        } finally {
          busy = false;
          if (checkSeries.isConnected) draw();
        }
      });
      seriesGroup.append(label, record, outcomes);
    } catch {
      if (active()) status.textContent = copy.unavailable;
    } finally {
      busy = false;
      if (checkSeries.isConnected) draw();
    }
  });
  preview.addEventListener("click", async () => {
    if (preview.disabled) return;
    invalidate();
    const observed = version;
    const items = drafts.map(({ choice }) => choice);
    busy = true;
    draw();
    status.textContent = copy.pending;
    try {
      const response = await fetch(disposable
        ? "${privateArrDraftAdditionPath}" : "${localArrDraftApiPath}/addition-batch-preview", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify(disposable ? { kind: "titleBatch", input: { items } } : { items }),
      });
      if (!response.ok) throw new Error("unavailable");
      const data = await response.json();
      if (!preview.isConnected || observed !== version) return;
      if (data.mode !== "preview-only" || data.items.length !== items.length)
        throw new Error("unavailable");
      for (const result of data.items) {
        const row = document.createElement("li");
        if (result.state !== "preview") row.textContent =
          (disposable ? result.ordinal + ". " : "") + copy[result.state];
        else {
          const report = result.report;
          row.textContent = drafts[result.ordinal - 1].label + " : " +
            references[report.registration.state] + " " +
            references.profiles + " : " + references[report.destination.profile.state] + " " +
            references.folders + " : " + references[report.destination.folder.state] +
            (report.intent ? " " + intent.describe(report.intent) : "");
        }
        results.append(row);
      }
      if (disposable && data.items.some(({ state, report }) =>
          state === "preview" && report.destination.state === "confirmed" &&
          report.registration.state === "not-observed" && report.intent?.state === "described")) {
        pending = { requestId: globalThis.crypto.randomUUID(), confirmed: true, choice: { items }, observed: data };
        rehearse.hidden = false;
      }
      if (seriesEnabled) {
        reviewedSeries = drafts.filter(({ choice }) => choice.kind === "sonarr" &&
          ["all", "latest", "exact"].includes(choice.intent?.seasons?.mode))
          .map(({ choice, label }) => ({ selection: choice, label }));
        checkSeries.hidden = reviewedSeries.length === 0;
      }
      status.textContent = "";
    } catch {
      if (preview.isConnected && observed === version) {
        results.replaceChildren();
        status.textContent = copy.unavailable;
      }
    } finally {
      busy = false;
      if (preview.isConnected) draw();
    }
  });
  invalidate();
  draw();
  batchHost.setAttribute("aria-label", copy.title);
  batchHost.replaceChildren(title, notice, status, queue, preview, results);
  if (disposable) batchHost.append(rehearse, rehearsalResults);
  if (seriesEnabled) batchHost.append(checkSeries, seriesGroup);
  batchHost.hidden = false;
  return { add, invalidate, addLabel: copy.add };
}

function attachPrivateCatalogueSearch(selection, source, copy, request, getDestination, locale, discover = false, filmEnabled = false) {
  const cat = {
    ...${JSON.stringify(privateCatalogueCopy)}[locale],
    ...(discover ? ${JSON.stringify(disposableTitleCopy)}[locale] : {}),
  };
  const panel = document.createElement("section");
  panel.setAttribute("aria-label", cat.title);
  const title = document.createElement("h3");
  title.textContent = cat.title;
  const note = document.createElement("p");
  note.textContent = cat.hint;
  const searchLabel = document.createElement("label");
  searchLabel.textContent = cat.phrase + " ";
  const query = document.createElement("input");
  query.type = "search";
  query.maxLength = 100;
  searchLabel.append(query);
  const yearLabel = document.createElement("label");
  yearLabel.textContent = (cat.year || "") + " ";
  const year = document.createElement("input");
  year.type = "number";
  year.min = "1800";
  year.max = "9999";
  year.step = "1";
  yearLabel.append(year);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = cat.search;
  const choiceLabel = document.createElement("label");
  choiceLabel.textContent = cat.choose + " ";
  const choices = document.createElement("select");
  choiceLabel.append(choices);
  const review = document.createElement("button");
  review.type = "button";
  review.textContent = cat.review;
  const detail = discover ? document.createElement("button") : null;
  const detailPanel = discover ? document.createElement("section") : null;
  if (detail && detailPanel) {
    detail.type = "button";
    detail.textContent = cat.detail;
    detailPanel.setAttribute("aria-label", cat.detailTitle);
    detailPanel.setAttribute("aria-live", "polite");
  }
  const add = discover && disposableTitleBatch ? document.createElement("button") : null;
  if (add) {
    add.type = "button";
    add.textContent = disposableTitleBatch.addLabel;
  }
  const summary = document.createElement("p");
  summary.setAttribute("role", "status");
  const check = document.createElement("p");
  check.setAttribute("role", "status");
  const previous = document.createElement("button");
  const next = document.createElement("button");
  const pager = document.createElement("span");
  previous.type = next.type = "button";
  previous.textContent = cat.previous || "";
  next.textContent = cat.next || "";
  pager.setAttribute("role", "status");
  let currentPage;
  let rows = [];
  let observedQuery;
  let revision = 0;
  let checkRevision = 0;
  let detailRevision = 0;
  const clearDetail = () => { detailRevision++; detailPanel?.replaceChildren(); };
  const singleFilm = discover && filmEnabled && source.kind === "radarr";
  const mediaKind = singleFilm ? "film" : "series";
  const rehearsedSeries = discover && (singleFilm || source.kind === "sonarr")
    ? document.createElement("section") : null;
  const seriesAction = rehearsedSeries ? document.createElement("div") : null;
  const seriesCopy = (singleFilm ? ${JSON.stringify(filmRehearsalCopy)} : ${JSON.stringify(seriesRehearsalCopy)})[locale];
  rehearsedSeries?.setAttribute("aria-label", seriesCopy.title);
  let seriesAvailable = false;
  let seriesReadRevision = 0;
  let seriesRecording = false;
  function showSeries(row) {
    if (singleFilm) return row.title + " · TMDB " + row.tmdbId + " · " +
      row.profile.name + " · " + row.folder.path + " · " +
      (row.monitored ? seriesCopy.monitored : seriesCopy.unmonitored) + " · " +
      (row.initialSearch ? seriesCopy.searchYes : seriesCopy.searchNo);
    return row.title + " · TVDB " + row.tvdbId + " · " +
      row.profile.name + " · " + row.folder.path + " · " +
      seriesCopy[row.selection] + " : " + row.seasons.join(", ") + " · " +
      (row.futureSeasons ? seriesCopy.futureYes : seriesCopy.futureNo) + " · " +
      (row.initialSearch ? seriesCopy.searchYes : seriesCopy.searchNo);
  }
  async function loadRehearsedSeries() {
    if (!rehearsedSeries) return;
    const generation = ++seriesReadRevision;
    try {
      const response = singleFilm
        ? await request("filmRehearsal", { stage: "read", source })
        : await request("seriesRehearsalRead", source);
      const report = response.ok ? await response.json() : null;
      if (!rehearsedSeries.isConnected || generation !== seriesReadRevision) return;
      if (report?.state !== (mediaKind + "-catalogue")) throw new Error();
      const heading = document.createElement("h4");
      heading.textContent = seriesCopy.title;
      const refresh = document.createElement("button");
      refresh.type = "button";
      refresh.textContent = seriesCopy.refresh;
      refresh.addEventListener("click", loadRehearsedSeries);
      const items = document.createElement("ul");
      for (const row of report.rows) {
        const item = document.createElement("li");
        item.textContent = showSeries(row);
        items.append(item);
      }
      const empty = document.createElement("p");
      empty.textContent = seriesCopy.empty;
      rehearsedSeries.replaceChildren(heading, refresh, report.rows.length ? items : empty);
      seriesAvailable = true;
    } catch {
      if (generation === seriesReadRevision) {
        rehearsedSeries.replaceChildren();
        seriesAction?.replaceChildren();
        seriesAvailable = false;
      }
    }
  }
  function showSeriesReview(input, generation) {
    if (!seriesAvailable || !seriesAction || (singleFilm
          ? input.intent?.kind !== "radarr"
          : !["all", "latest", "exact"].includes(input.intent?.seasons?.mode))) return;
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = seriesCopy.review;
    const active = () => seriesAction.isConnected && generation === checkRevision;
    const describe = (result) => result?.state === (mediaKind + "-duplicate") ? seriesCopy.duplicate
      : result?.state === (mediaKind + "-stale") ? seriesCopy.stale : seriesCopy.notReady;
    async function perform(command) {
      try {
        const response = await request(singleFilm ? "filmRehearsal" : "seriesRehearsal", { ...command, selection: input });
        return response.ok ? await response.json() : null;
      } catch {
        return null;
      }
    }
    button.addEventListener("click", async () => {
      if (!active() || button.disabled || seriesRecording) return;
      button.disabled = true;
      const observed = await perform({ stage: "review" });
      if (!active()) return;
      const summary = document.createElement("p");
      summary.setAttribute("role", "status");
      if (observed?.state !== (mediaKind + "-review")) {
        summary.textContent = describe(observed);
        seriesAction.replaceChildren(summary);
        return;
      }
      summary.textContent = showSeries(observed.row);
      const label = document.createElement("label");
      const confirm = document.createElement("input");
      confirm.type = "checkbox";
      label.append(confirm, " " + seriesCopy.confirm);
      const record = document.createElement("button");
      record.type = "button";
      record.textContent = seriesCopy.record;
      record.disabled = true;
      confirm.addEventListener("change", () => { record.disabled = !confirm.checked; });
      record.addEventListener("click", async () => {
        if (!active() || !confirm.checked || seriesRecording) return;
        seriesRecording = confirm.disabled = record.disabled = true;
        const result = await perform({ stage: "record", confirmed: true, proof: observed.proof });
        seriesRecording = false;
        if (result?.state === (mediaKind + "-recorded")) void loadRehearsedSeries();
        if (!active()) return;
        if (result === null || result.state === (mediaKind + "-unavailable")) {
          summary.textContent = seriesCopy.unknown;
          record.textContent = seriesCopy.retry;
          record.disabled = false;
          return;
        }
        summary.textContent = result?.state === (mediaKind + "-recorded")
          ? seriesCopy.recorded : describe(result);
        seriesAction.replaceChildren(summary);
      });
      seriesAction.replaceChildren(summary, label, record);
    });
    seriesAction.replaceChildren(button);
  }
  const clearCheck = () => { checkRevision++; check.textContent = ""; seriesAction?.replaceChildren(); };
  const intent = discover ? makeFixtureIntentControls(source.kind, locale, clearCheck, copy.choose) : null;
  function sync() {
    button.disabled = query.value.trim().length < 2 || !year.validity.valid;
    previous.hidden = next.hidden = !currentPage || currentPage.pages < 2;
    previous.disabled = !currentPage || selection.disabled || currentPage.page <= 1;
    next.disabled = !currentPage || selection.disabled || currentPage.page >= currentPage.pages;
    pager.textContent = currentPage ? cat.page + " " + currentPage.page + "/" + currentPage.pages : "";
    choiceLabel.hidden = rows.length === 0;
    review.hidden = rows.length === 0;
    review.disabled = choices.value === "" || !getDestination();
    if (detail) {
      detail.hidden = rows.length === 0;
      detail.disabled = selection.disabled || choices.value === "";
    }
    if (add) {
      add.hidden = rows.length === 0;
      add.disabled = review.disabled;
    }
  }
  function reset() {
    revision++;
    rows = [];
    observedQuery = undefined;
    currentPage = undefined;
    choices.replaceChildren();
    summary.textContent = "";
    clearCheck();
    clearDetail();
    sync();
  }
  query.addEventListener("input", reset);
  year.addEventListener("input", reset);
  choices.addEventListener("change", () => { clearCheck(); clearDetail(); sync(); });
  selection.addEventListener("change", (event) => {
    if (detailPanel?.contains(event.target) || seriesAction?.contains(event.target)) return;
    clearCheck(); clearDetail(); sync();
  });
  button.addEventListener("click", async () => {
    if (selection.disabled || button.disabled) return;
    reset();
    selection.disabled = true;
    summary.textContent = copy.loading;
    const searchRevision = revision;
    const term = { title: query.value.trim(), ...(discover && year.value ? { year: Number(year.value) } : {}) };
    try {
      const result = await request(discover ? "titleSearch" : "catalogueSearch", { ...source, ...term });
      if (!selection.isConnected || revision !== searchRevision) return;
      if (!result.ok) throw new Error();
      const report = await result.json();
      if (revision !== searchRevision) return;
      if (report.state !== "observed") throw new Error();
      observedQuery = term;
      drawResults(report);
    } catch {
      if (revision === searchRevision) summary.textContent = cat.unavailable;
    } finally {
      selection.disabled = false;
      sync();
    }
  });
  function drawResults(report) {
      rows = discover ? report.candidates : report.rows;
      currentPage = discover ? report : undefined;
      choices.replaceChildren();
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = copy.choose;
      choices.append(empty);
      rows.forEach((row, i) => {
        const option = document.createElement("option");
        option.value = String(i);
        option.textContent = row.title + " (" + (row.year ?? cat.unknownYear) + ") · " +
          (discover ? row.service.toUpperCase() + " " + row.id :
            row.provider.toUpperCase() + " " + row.canonicalId + " · #" + row.nativeId);
        choices.append(option);
      });
      const omitted = discover ? report.conflicting : report.unidentified;
      summary.textContent = (rows.length === 0 && !omitted ? cat.empty : "") +
        (omitted ? cat.omitted : "") + (report.truncated ? " " + cat.more : "");
  }
  async function goToPage(index) {
    if (!currentPage || selection.disabled) return;
    const searchId = currentPage.searchId;
    const observed = revision;
    selection.disabled = true;
    clearCheck();
    clearDetail();
    sync();
    try {
      const response = await request("titlePage", { ...source, searchId, page: index });
      if (!selection.isConnected || revision !== observed) return;
      if (!response.ok) throw new Error();
      const page = await response.json();
      if (revision !== observed) return;
      if (page.state !== "observed") {
        reset();
        summary.textContent = cat[page.state] || cat.unavailable;
        return;
      }
      drawResults(page);
    } catch {
      if (revision === observed) { reset(); summary.textContent = cat.unavailable; }
    } finally {
      selection.disabled = false;
      sync();
    }
  }
  previous.addEventListener("click", () => void goToPage(currentPage?.page - 1));
  next.addEventListener("click", () => void goToPage(currentPage?.page + 1));
  function appendPresenceControls(input, active) {
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = cat.chooseSources;
    group.append(legend);
    const candidates = localDrafts.filter((item) => item.kind === source.kind && item.baseUrl && item.hasApiKey);
    const checkboxes = [];
    for (const draft of candidates) {
      const field = document.createElement("input");
      field.type = "checkbox";
      field.checked = draft.id === source.source;
      const label = document.createElement("label");
      label.append(field, " " + draft.name);
      const row = document.createElement("div");
      row.append(label);
      group.append(row);
      checkboxes.push({ field, draft });
    }
    const compare = document.createElement("button");
    compare.type = "button";
    compare.textContent = cat.compare;
    const output = document.createElement("section");
    output.setAttribute("aria-label", cat.results);
    output.setAttribute("aria-live", "polite");
    const preparation = document.createElement("section");
    preparation.setAttribute("aria-label", cat.otherDestination);
    preparation.setAttribute("aria-live", "polite");
    let running = false;
    let version = 0;
    const selected = () => checkboxes.filter(({ field }) => field.checked).map(({ draft }) => draft.id);
    function syncCompare() {
      const count = selected().length;
      compare.disabled = running || count === 0;
      for (const { field } of checkboxes) field.disabled = running || (!field.checked && count >= 8);
    }
    group.addEventListener("change", () => {
      version++;
      output.replaceChildren();
      preparation.replaceChildren();
      syncCompare();
    });
    function applyBusy(busy) {
      running = busy;
      selection.disabled = busy;
      syncCompare();
      sync();
    }
    function destinationMessage(report) {
      return report.state === "blocked"
        ? (cat.presenceStates[report.registration.state] || cat.unavailable)
        : cat[report.state] || cat.unavailable;
    }
    async function prepare(draft) {
      if (!active() || selection.disabled) return;
      const requestedIntent = intent?.choice();
      if (requestedIntent === null) {
        preparation.textContent = intent.invalid;
        return;
      }
      const requestVersion = ++version;
      const current = () => active() && version === requestVersion;
      applyBusy(true);
      preparation.textContent = copy.loading;
      const anchor = { ...input, target: draft.id, ...(requestedIntent ? { intent: requestedIntent } : {}) };
      try {
        const response = await request("titleDestination", anchor);
        if (!current()) return;
        if (!response.ok) throw new Error();
        const report = await response.json();
        if (!current()) return;
        if (report.state !== "references") {
          preparation.textContent = destinationMessage(report);
          return;
        }
        const { profiles, folders } = report.references;
        const heading = document.createElement("h4");
        heading.textContent = cat.otherDestination + " : " + draft.name;
        const status = document.createElement("p");
        status.setAttribute("role", "status");
        const choose = (labelText, values, field) => {
          const label = document.createElement("label");
          label.textContent = labelText + " ";
          const control = document.createElement("select");
          const empty = document.createElement("option");
          empty.textContent = copy.choose;
          empty.value = "";
          control.append(empty);
          for (const [index, item] of values.entries()) {
            const option = document.createElement("option");
            option.value = String(index);
            option.textContent = item[field];
            control.append(option);
          }
          label.append(control);
          return { label, control };
        };
        const profileRows = profiles.state === "available" ? profiles.rows : [];
        const folderRows = folders.state === "available" ? folders.rows : [];
        if (profileRows.length === 0 || folderRows.length === 0) {
          status.textContent = cat.destinationIncomplete;
          preparation.replaceChildren(heading, status);
          return;
        }
        const profile = choose(copy.profiles, profileRows, "name");
        const folder = choose(copy.folders, folderRows, "path");
        const review = document.createElement("button");
        review.type = "button";
        review.textContent = cat.reviewDestination;
        let queueDestination;
        const clearQueue = () => { queueDestination?.remove(); queueDestination = undefined; };
        const syncReview = () => {
          review.disabled = running || profile.control.value === "" || folder.control.value === "";
          profile.control.disabled = folder.control.disabled = running;
          if (queueDestination) queueDestination.disabled = running;
        };
        for (const { control } of [profile, folder]) control.addEventListener("change", () => {
          clearQueue();
          status.textContent = "";
          syncReview();
        });
        review.addEventListener("click", async () => {
          if (!current() || review.disabled || selection.disabled) return;
          clearQueue();
          const choice = {
            proof: report.proof,
            profile: profileRows[Number(profile.control.value)],
            folder: folderRows[Number(folder.control.value)],
          };
          applyBusy(true);
          syncReview();
          status.textContent = copy.loading;
          try {
            const checked = await request("titleDestination", { ...anchor, choice });
            if (!current()) return;
            if (!checked.ok) throw new Error();
            const result = await checked.json();
            if (!current()) return;
            if (result.state !== "preview") {
            status.textContent = destinationMessage(result);
            return;
          }
          status.textContent = (result.destination.state === "confirmed" ? cat.destinationReady : cat.destinationChanged) +
            (requestedIntent && result.intent ? " " + intent.describe(result.intent) : "");
            if (disposableTitleBatch && requestedIntent?.kind === "sonarr" &&
                requestedIntent.seasons?.mode === "exact" && result.intent?.state === "described" &&
                result.destination.state === "confirmed") {
              const queue = document.createElement("button");
              queue.type = "button";
              queue.textContent = cat.queueDestination;
              queueDestination = queue;
              queue.addEventListener("click", async () => {
                if (!current() || !queue.isConnected || running || selection.disabled) return;
                applyBusy(true);
                syncReview();
                status.textContent = copy.loading;
                try {
                  const response = await request("titleDestination", { ...anchor, choice, prepareBatch: true });
                  if (!current() || !queue.isConnected) return;
                  if (!response.ok) throw new Error();
                  const result = await response.json();
                  if (!current() || !queue.isConnected) return;
                  if (result.state !== "batch-choice" || result.selection.source !== draft.id) {
                    status.textContent = destinationMessage(result);
                    clearQueue();
                    return;
                  }
                  const item = result.selection;
                  const label = item.selected.title + " · TVDB " + item.selected.id + " · " +
                    draft.name + " · " + item.profile.name + " · " + item.folder.path;
                  status.textContent = disposableTitleBatch.add(item, label);
                  clearQueue();
                } catch {
                  if (current() && queue.isConnected) status.textContent = cat.unavailable;
                } finally {
                  applyBusy(false);
                  syncReview();
                }
              });
              preparation.append(queue);
            }
          } catch {
            if (current()) status.textContent = cat.unavailable;
          } finally {
            applyBusy(false);
            syncReview();
          }
        });
        preparation.replaceChildren(heading, profile.label, folder.label, review, status);
        applyBusy(false);
        syncReview();
      } catch {
        if (current()) preparation.textContent = cat.unavailable;
      } finally {
        applyBusy(false);
        const review = preparation.querySelector("button");
        // Both explicit destination selections start empty.
        if (review) review.disabled = true;
      }
    }
    compare.addEventListener("click", async () => {
      if (compare.disabled || !active() || selection.disabled) return;
      const targets = selected();
      const requestVersion = ++version;
      const current = () => active() && version === requestVersion;
      applyBusy(true);
      preparation.replaceChildren();
      output.textContent = copy.loading;
      try {
        const response = await request("titlePresence", { ...input, targets });
        if (!current()) return;
        if (!response.ok) throw new Error();
        const report = await response.json();
        if (!current()) return;
        if (report.state !== "compared") {
          output.textContent = cat[report.state] || cat.unavailable;
          return;
        }
        const list = document.createElement("ul");
        for (const item of report.items) {
          const draft = candidates.find(({ id }) => id === item.source);
          const { presence } = item;
          if (!draft || !Object.hasOwn(cat.presenceStates, presence.state)) continue;
          const row = document.createElement("li");
          const file = presence.state !== "existing" ? "" :
            " · " + (presence.fileObserved === null ? cat.unknownFile :
              presence.fileObserved ? cat.hasFile : cat.noFile);
          row.textContent = draft.name + " : " + cat.presenceStates[presence.state] + file;
          if (item.source !== source.source && presence.state === "not-observed") {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = cat.prepareElsewhere + " " + draft.name;
            button.addEventListener("click", () => void prepare(draft));
            row.append(" ", button);
          }
          list.append(row);
        }
        const shown = list.children.length;
        output.textContent = shown === 0 ? cat.noneVisible : shown < targets.length ? cat.fewerVisible : "";
        if (shown) output.append(list);
      } catch {
        if (current()) output.textContent = cat.unavailable;
      } finally {
        applyBusy(false);
      }
    });
    group.append(compare);
    detailPanel.append(group, output, preparation);
    syncCompare();
  }
  function appendCollectionControls(input, active) {
    const group = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = cat.collectionLabel;
    const label = document.createElement("label");
    label.textContent = cat.collectionTarget + " ";
    const target = document.createElement("select");
    const candidates = localDrafts.filter((item) => item.kind === "radarr" && item.baseUrl && item.hasApiKey);
    for (const draft of candidates) {
      const option = document.createElement("option");
      option.value = draft.id;
      option.textContent = draft.name;
      target.append(option);
    }
    target.value = source.source;
    label.append(target);
    const open = document.createElement("button");
    open.type = "button";
    open.textContent = cat.collectionRead;
    open.disabled = !target.value;
    const result = document.createElement("div");
    const status = document.createElement("div");
    status.setAttribute("role", "status");
    let version = 0;
    async function read(data, pending) {
      status.textContent = copy.loading;
      try {
        const operation = data.preparation?.stage === "record"
          ? "movieCollectionRecord" : "movieCollection";
        const response = await request(operation, data);
        if (!active() || pending !== version) return null;
        if (!response.ok) throw new Error();
        const report = await response.json();
        if (!active() || pending !== version) return null;
        status.textContent = "";
        return report;
      } catch {
        if (active() && pending === version) status.textContent = cat.unavailable;
        return null;
      }
    }
    const showState = (report) => {
      if (report) status.textContent = cat.collectionStates[report.state] || cat[report.state] || cat.unavailable;
    };
    target.addEventListener("change", () => {
      version++;
      status.textContent = "";
      result.replaceChildren();
      open.disabled = !target.value;
    });
    open.addEventListener("click", async () => {
      const pending = ++version;
      const data = { ...input, target: target.value };
      result.replaceChildren();
      const report = await read(data, pending);
      if (!active() || pending !== version || !report) return;
      if (report.state !== "collection-observed") { showState(report); return; }
      const heading = document.createElement("h5");
      heading.textContent = report.collection.title;
      result.append(heading);
      if (report.collection.completeness === "partial") {
        const warning = document.createElement("p");
        warning.textContent = cat.collectionPartial;
        result.append(warning);
      }
      const availableForRecording = Array.isArray(report.rehearsal);
      const rehearsalPanel = document.createElement("section");
      const rehearsalFilms = availableForRecording ? [...report.rehearsal] : [];
      function drawRehearsal() {
        if (!availableForRecording) return;
        const heading = document.createElement("h6");
        heading.textContent = cat.collectionRehearsal;
        rehearsalPanel.replaceChildren(heading);
        if (!rehearsalFilms.length) {
          const note = document.createElement("p");
          note.textContent = cat.collectionRehearsalEmpty;
          rehearsalPanel.append(note);
          return;
        }
        const entries = document.createElement("ul");
        for (const film of rehearsalFilms) {
          const item = document.createElement("li");
          item.textContent = film.title + " · " + film.profile.name + " · " + film.folder.path;
          entries.append(item);
        }
        rehearsalPanel.append(entries);
      }
      if (availableForRecording) {
        rehearsalPanel.setAttribute("aria-label", cat.collectionRehearsal);
        drawRehearsal();
        result.append(rehearsalPanel);
      }
      const list = document.createElement("ul");
      const fields = [];
      const selectAll = document.createElement("button");
      selectAll.type = "button";
      selectAll.textContent = cat.collectionSelectAll;
      const clear = document.createElement("button");
      clear.type = "button";
      clear.textContent = cat.collectionClear;
      clear.disabled = true;
      const review = document.createElement("button");
      review.type = "button";
      review.textContent = cat.collectionPreview;
      review.disabled = true;
      const preview = document.createElement("section");
      preview.setAttribute("aria-label", cat.collectionPreview);
      let checking = false;
      for (const film of report.collection.members) {
        const row = document.createElement("li");
        const field = document.createElement("input");
        field.type = "checkbox";
        fields.push({ field, id: film.tmdbId });
        const title = document.createElement("label");
        title.append(field, " " + film.title + " (" + (film.year ?? cat.unknownYear) + ") · TMDB " + film.tmdbId);
        row.append(title, " · " + cat.collectionAvailability[film.availability] + " · " +
          (cat.presenceStates[film.presence.state] || cat.unavailable));
        list.append(row);
      }
      function syncReview() {
        const count = fields.filter(({ field }) => field.checked).length;
        review.disabled = checking || count === 0;
        clear.disabled = review.disabled;
        selectAll.disabled = checking || count === fields.length;
        for (const { field } of fields) field.disabled = checking;
      }
      list.addEventListener("change", () => {
        preview.replaceChildren();
        syncReview();
      });
      function selectKnown(checked) {
        if (checking) return;
        for (const { field } of fields) field.checked = checked;
        preview.replaceChildren();
        syncReview();
      }
      selectAll.addEventListener("click", () => selectKnown(true));
      clear.addEventListener("click", () => selectKnown(false));
      const activeView = () => active() && pending === version;
      async function perform(payload) {
        if (checking || !activeView()) return null;
        checking = true;
        syncReview();
        const checked = await read(payload, pending);
        if (!activeView()) return null;
        checking = false;
        syncReview();
        return checked;
      }
      function drawSelected(outcome, items) {
        outcome.replaceChildren();
        const rows = document.createElement("ul");
        for (const film of items) {
          const row = document.createElement("li");
          row.textContent = film.title + " : " + cat.collectionPreparation[film.preparation];
          rows.append(row);
        }
        const note = document.createElement("p");
        note.textContent = cat.collectionNote;
        outcome.append(rows, note);
      }
      function drawDestination(payload, references, outcome) {
        const { profiles, folders } = references;
        if (profiles.state !== "available" || folders.state !== "available" ||
            !profiles.rows.length || !folders.rows.length) {
          const warning = document.createElement("p");
          warning.textContent = cat.destinationIncomplete;
          preview.append(warning);
          return;
        }
        const panel = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = cat.collectionReview;
        function makeChoices(labelText, rows, key) {
          const label = document.createElement("label");
          label.textContent = labelText + " ";
          const control = document.createElement("select");
          const empty = document.createElement("option");
          empty.textContent = copy.choose;
          empty.value = "";
          control.append(empty);
          for (const [index, item] of rows.entries()) {
            const option = document.createElement("option");
            option.value = String(index);
            option.textContent = item[key];
            control.append(option);
          }
          label.append(control);
          return { control, label };
        }
        const profile = makeChoices(cat.collectionProfile, profiles.rows, "name");
        const folder = makeChoices(cat.collectionFolder, folders.rows, "path");
        const check = document.createElement("button");
        check.type = "button";
        check.textContent = cat.collectionReview;
        const final = document.createElement("div");
        let busy = false;
        function syncDestination() {
          check.disabled = busy || !profile.control.value || !folder.control.value;
          profile.control.disabled = busy;
          folder.control.disabled = busy;
        }
        function changeDestination() {
          final.replaceChildren();
          syncDestination();
        }
        for (const select of [profile.control, folder.control])
          select.addEventListener("change", changeDestination);
        check.addEventListener("click", async () => {
          if (busy || checking || check.disabled || !panel.isConnected) return;
          const values = {
            profile: profiles.rows[Number(profile.control.value)],
            folder: folders.rows[Number(folder.control.value)],
          };
          busy = true;
          final.replaceChildren();
          syncDestination();
          const checked = await perform({ ...payload, preparation: { stage: "review", ...values } });
          busy = false;
          syncDestination();
          if (!activeView() || !panel.isConnected) return;
          if (checked?.state !== "destination-review") { showState(checked); return; }
          const summary = document.createElement("p");
          if (checked.destination.state !== "confirmed" || !checked.proof) {
            summary.textContent = cat.destinationChanged;
            final.append(summary);
            return;
          }
          summary.textContent = cat.destinationReady;
          const confirm = document.createElement("input");
          confirm.type = "checkbox";
          const caption = document.createElement("label");
          caption.append(confirm, " " + (availableForRecording ? cat.collectionRecordConfirm : cat.collectionConfirm));
          const simulate = document.createElement("button");
          simulate.type = "button";
          simulate.textContent = availableForRecording ? cat.collectionRecord : cat.collectionSimulate;
          simulate.disabled = true;
          confirm.addEventListener("change", () => { simulate.disabled = !confirm.checked; });
          simulate.addEventListener("click", async () => {
            if (busy || checking || !confirm.checked || !simulate.isConnected) return;
            busy = true;
            syncDestination();
            confirm.disabled = true;
            simulate.disabled = true;
            const simulated = await perform({ ...payload, preparation: {
              stage: availableForRecording ? "record" : "simulate", ...values, confirmed: true, proof: checked.proof,
            } });
            busy = false;
            syncDestination();
            if (!activeView() || !simulate.isConnected) return;
            if (availableForRecording &&
                (simulated === null || simulated.state === "rehearsal-unavailable")) {
              summary.textContent = cat.collectionStates.collectionRecordUnknown;
              simulate.textContent = cat.collectionStates.collectionRecordRetry;
              simulate.disabled = false;
              return;
            }
            const expected = availableForRecording ? "collection-recorded" : "collection-simulated";
            if (simulated?.state !== expected) {
              showState(simulated);
              final.replaceChildren();
              return;
            }
            drawSelected(outcome, simulated.selected);
            if (availableForRecording) {
              for (const film of simulated.rehearsal) {
                if (!rehearsalFilms.some((previous) => previous.tmdbId === film.tmdbId))
                  rehearsalFilms.push(film);
              }
              drawRehearsal();
            }
            summary.textContent = availableForRecording ? cat.collectionRecorded : cat.collectionSimulated;
            final.replaceChildren(summary);
          });
          final.append(summary, caption, simulate);
        });
        syncDestination();
        panel.append(legend, profile.label, folder.label, check, final);
        preview.append(panel);
      }
      review.addEventListener("click", async () => {
        const ids = fields.filter(({ field }) => field.checked).map(({ id }) => id);
        if (checking || !ids.length) return;
        preview.replaceChildren();
        const payload = { ...data, selection: { revision: report.revision, ids } };
        const checked = await perform({ ...payload, preparation: { stage: "references" } });
        if (!activeView()) return;
        if (checked?.state !== "selection-preview" && checked?.state !== "destination-references") {
          showState(checked);
          return;
        }
        const outcome = document.createElement("div");
        drawSelected(outcome, checked.selected);
        preview.append(outcome);
        if (checked.state === "destination-references") drawDestination(payload, checked.references, outcome);
      });
      result.append(selectAll, clear, list, review, preview);
    });
    group.append(legend, label, open, status, result);
    detailPanel.append(group);
  }
  detail?.addEventListener("click", async () => {
    if (!detailPanel || detail.disabled || !currentPage || !observedQuery) return;
    const input = {
      ...source,
      query: observedQuery,
      selected: rows[Number(choices.value)],
      searchId: currentPage.searchId,
    };
    const requestRevision = ++detailRevision;
    const active = () => selection.isConnected && requestRevision === detailRevision;
    selection.disabled = true;
    sync();
    detailPanel.textContent = copy.loading;
    try {
      const response = await request("titleDetail", input);
      if (!active()) return;
      if (!response.ok) throw new Error();
      const report = await response.json();
      if (!active()) return;
      if (report.state !== "selected") {
        detailPanel.textContent = cat[report.state] || cat.unavailable;
        return;
      }
      const { candidate, details } = report;
      const heading = document.createElement("h4");
      heading.textContent = candidate.title + " (" + (candidate.year ?? cat.unknownYear) + ") · " +
        candidate.service.toUpperCase() + " " + candidate.id;
      const list = document.createElement("dl");
      list.style.overflowWrap = "anywhere";
      const field = (label, value) => {
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = label;
        description.textContent = value ?? cat.unknown;
        list.append(term, description);
      };
      field(cat.originalTitle, candidate.originalTitle);
      field(cat.synopsis, details.synopsis);
      field(cat.genres, details.genres === null ? null : details.genres.join(", ") || cat.noGenres);
      field(cat.status, Object.hasOwn(cat.statuses, details.status) ? cat.statuses[details.status] : null);
      if (source.kind === "sonarr") {
        field(cat.knownSeasons, candidate.seasons === null ? null : candidate.seasons.join(", ") || cat.noSeasons);
      }
      field(cat.runtime, details.runtimeMinutes === null ? null : details.runtimeMinutes + " " + cat.minutes);
      detailPanel.replaceChildren(heading, list);
      appendPresenceControls(input, active);
      if (source.kind === "radarr") appendCollectionControls(input, active);
    } catch {
      if (active()) detailPanel.textContent = cat.unavailable;
    } finally {
      selection.disabled = false;
      sync();
    }
  });
  function selectedInput() {
    const destination = getDestination();
    if (selection.disabled || review.disabled || !destination || !observedQuery) return null;
    const requestedIntent = intent?.choice();
    if (requestedIntent === null) {
      check.textContent = intent.invalid;
      return null;
    }
    return {
      ...destination,
      selected: rows[Number(choices.value)],
      ...(discover ? { query: observedQuery, searchId: currentPage.searchId, ...(requestedIntent ? { intent: requestedIntent } : {}) } : {}),
    };
  }
  add?.addEventListener("click", () => {
    const input = selectedInput();
    if (!input) return;
    const c = input.selected;
    const label = c.title + " (" + (c.year ?? cat.unknownYear) + ") · " +
      c.service.toUpperCase() + " " + c.id + " · " +
      input.profile.name + " · " + input.folder.path;
    check.textContent = disposableTitleBatch.add(input, label);
  });
  review.addEventListener("click", async () => {
    const input = selectedInput();
    if (!input) return;
    const previewRevision = ++checkRevision;
    seriesAction?.replaceChildren();
    selection.disabled = true;
    check.textContent = copy.loading;
    try {
      const result = await request(discover ? "titlePreview" : "cataloguePreview", input);
      if (!selection.isConnected || previewRevision !== checkRevision) return;
      if (!result.ok) throw new Error();
      const report = await result.json();
      if (previewRevision !== checkRevision) return;
      if (report.state !== (discover ? "selected" : "present")) {
        check.textContent = cat[report.state] || cat.unavailable;
        return;
      }
      const media = discover ? report.candidate : report.copy;
      check.textContent = cat.present +
        (discover ? " " + copy[report.registration.state] : "") +
        " " + copy.profiles + " : " + copy[report.destination.profile.state] +
        " " + copy.folders + " : " + copy[report.destination.folder.state] +
        (source.kind === "sonarr" ? " " + (media.seasons === null ? cat.unseen :
          media.seasons.length ? cat.seasons + media.seasons.join(", ") : cat.noSeasons) : "") +
        (intent && report.intent ? " " + intent.describe(report.intent) : "");
      if (report.intent?.state === "described" && (singleFilm || report.intent.numbers?.length))
        showSeriesReview(input, previewRevision);
    } catch {
      if (previewRevision === checkRevision) check.textContent = cat.unavailable;
    } finally {
      selection.disabled = false;
      sync();
    }
  });
  panel.append(title, note, searchLabel);
  if (discover) panel.append(yearLabel);
  panel.append(button, summary);
  if (discover) {
    const format = document.createElement("p");
    format.textContent = cat.format;
    panel.append(format, previous, pager, next);
  }
  panel.append(choiceLabel);
  if (detail && detailPanel) panel.append(detail, detailPanel);
  if (intent) panel.append(intent.root);
  panel.append(review);
  if (add) panel.append(add);
  panel.append(check);
  if (seriesAction && rehearsedSeries) panel.append(seriesAction, rehearsedSeries);
  selection.append(panel);
  if (rehearsedSeries) void loadRehearsedSeries();
  sync();
}

function attachFixtureReferences(row, path, additionAvailable, privateSource, disposableTitleDiscovery = false, filmEnabled = false) {
  const locale = fixtureLocale();
  const copy = ${JSON.stringify(referenceCopy)}[locale];
  const panel = document.createElement("section");
  panel.lang = locale;
  panel.setAttribute("aria-label", copy.title);
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = copy.refresh;
  function privateRequest(kind, input) {
    return fetch(path, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({ kind, input }),
    });
  }
  const results = document.createElement("div");
  results.setAttribute("aria-live", "polite");
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    button.disabled = true;
    additionBatch?.invalidate();
      disposableTitleBatch?.invalidate();
    results.textContent = copy.loading;
    try {
      const response = privateSource
        ? await privateRequest("references", { source: privateSource.id, kind: privateSource.kind })
        : await fetch(path + "/destination-references", { cache: "no-store" });
      if (!response.ok) {
        results.textContent = copy.hidden;
        return;
      }
      const report = await response.json();
      results.replaceChildren();
      for (const [collection, field] of [["profiles", "name"], ["folders", "path"]]) {
        const container = document.createElement("div");
        const heading = document.createElement("strong");
        heading.textContent = copy[collection];
        const list = document.createElement("ul");
        list.setAttribute("aria-label", copy[collection]);
        const group = report[collection];
        const labels = group?.state !== "available"
          ? [copy.unavailable]
          : group.rows.length === 0
            ? [copy.empty]
            : group.rows.map(item => item[field]);
        for (const text of labels) {
          const item = document.createElement("li");
          item.textContent = text;
          list.append(item);
        }
        container.append(heading, list);
        results.append(container);
      }

      if (!report.profiles?.rows?.length || !report.folders?.rows?.length) return;
      const selection = document.createElement("fieldset");
      selection.className = "fixture-destination";
      const legend = document.createElement("legend");
      legend.textContent = copy.preview;
      const note = document.createElement("p");
      note.textContent = copy.notice;
      selection.append(legend, note);
      function addPicker(group, field) {
        const label = document.createElement("label");
        label.textContent = copy[group] + " ";
        const select = document.createElement("select");
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = copy.choose;
        select.append(placeholder);
        report[group].rows.forEach((value, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          option.textContent = value[field];
          select.append(option);
        });
        select.value = "";
        label.append(select);
        selection.append(label);
        return select;
      }
      const profile = addPicker("profiles", "name");
      const folder = addPicker("folders", "path");
      const preview = document.createElement("button");
      preview.type = "button";
      preview.textContent = copy.preview;
      const output = document.createElement("p");
      output.setAttribute("role", "status");
      const candidates = additionAvailable
        ? ${JSON.stringify(fixtureAdditionCandidates)}[report.kind]
        : [];
      let candidateField;
      let addition;
      let queueAddition;
      let intentControls;
      let pendingSimulation;
      const simulate = privateSource ? document.createElement("button") : null;
      if (simulate) {
        simulate.type = "button";
        simulate.textContent = copy.simulate;
        simulate.hidden = true;
      }
      if (candidates.length) {
        const label = document.createElement("label");
        label.textContent = copy.candidate + " ";
        candidateField = document.createElement("select");
        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = copy.choose;
        candidateField.append(placeholder);
        candidates.forEach(({ title, year, service, id }, index) => {
          const option = document.createElement("option");
          option.value = String(index);
          option.textContent = title + " (" + year + ") · " + service.toUpperCase() + " " + id;
          candidateField.append(option);
        });
        label.append(candidateField);
        selection.append(label);
        intentControls = makeFixtureIntentControls(report.kind, locale, selectionChanged, copy.choose);
        selection.append(intentControls.root);
        addition = document.createElement("button");
        addition.type = "button";
        addition.textContent = copy.addition;
        if (additionBatch) {
          queueAddition = document.createElement("button");
          queueAddition.type = "button";
          queueAddition.textContent = additionBatch.addLabel;
        }
      }
      function syncButtons() {
        preview.disabled = selection.disabled || profile.value === "" || folder.value === "";
        if (addition) addition.disabled = preview.disabled || candidateField.value === "";
        if (queueAddition) queueAddition.disabled = addition.disabled;
      }
      function clearSimulation() {
        pendingSimulation = undefined;
        if (simulate) simulate.hidden = true;
      }
      function selectionChanged() {
        clearSimulation();
        output.textContent = "";
        syncButtons();
      }
      profile.addEventListener("change", selectionChanged);
      folder.addEventListener("change", selectionChanged);
      candidateField?.addEventListener("change", () => {
        intentControls.reset();
        selectionChanged();
      });
      function selectChoice(isAddition) {
        const chosen = {
          source: report.source,
          kind: report.kind,
          profile: report.profiles.rows[Number(profile.value)],
          folder: report.folders.rows[Number(folder.value)],
        };
        if (isAddition) {
          const { service, id } = candidates[Number(candidateField.value)];
          chosen.candidate = { service, id };
          const intent = intentControls.choice();
          if (intent === null) {
            output.textContent = intentControls.invalid;
            return null;
          }
          if (intent) chosen.intent = intent;
        }
        return chosen;
      }
      queueAddition?.addEventListener("click", () => {
        if (queueAddition.disabled) return;
        const chosen = selectChoice(true);
        if (!chosen) return;
        const candidate = candidates[Number(candidateField.value)];
        output.textContent = additionBatch.add(chosen,
          candidate.title + " (" + candidate.year + ") · " +
          (report.kind === "sonarr" ? "Sonarr" : "Radarr"));
      });
      async function verify(isAddition) {
        if ((isAddition ? addition : preview).disabled) return;
        const chosen = selectChoice(isAddition);
        if (!chosen) return;
        clearSimulation();
        selection.disabled = true;
        syncButtons();
        output.textContent = copy.loading;
        try {
          const route = isAddition ? "/addition-preview" : "/destination-preview";
          const response = privateSource
            ? await privateRequest(isAddition ? "addition" : "destination", chosen)
            : await fetch(path + route, {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
            body: JSON.stringify(chosen),
          });
          if (!selection.isConnected) return;
          if (!response.ok) {
            results.textContent = copy.hidden;
            return;
          }
          const check = await response.json();
          if (!selection.isConnected) return;
          const destination = isAddition ? check.destination : check;
          output.textContent =
            (isAddition ? copy[check.registration.state] + " " : "") +
            (destination.state === "needs-review" ? copy["needs-review"] + " " : "") +
            copy.profiles + " : " + copy[destination.profile.state] + " " +
            copy.folders + " : " + copy[destination.folder.state] +
            (isAddition && check.intent ? " " + intentControls.describe(check.intent) : "");
          if (simulate && isAddition && check.mode === "preview-only" &&
            check.destination.state === "confirmed" &&
            check.registration.state === "not-observed" &&
            check.intent?.state === "described") {
            pendingSimulation = {
              confirmed: true, requestId: globalThis.crypto.randomUUID(),
              choice: chosen, observed: check,
            };
            simulate.hidden = false;
          }
        } catch {
          output.textContent = copy.unavailable;
        } finally {
          selection.disabled = false;
          syncButtons();
        }
      }
      simulate?.addEventListener("click", async () => {
        if (selection.disabled || !pendingSimulation) return;
        selection.disabled = true;
        syncButtons();
        output.textContent = copy.loading;
        try {
          const response = await privateRequest("simulate", pendingSimulation);
          if (!selection.isConnected) return;
          if (!response.ok) {
            if (response.status < 500) clearSimulation();
            output.textContent = response.status < 500 ? copy.hidden : copy.unavailable;
            return;
          }
          const result = await response.json();
          if (!selection.isConnected) return;
          if (result.mode !== "simulation-only") throw new Error();
          if (result.state === "simulated") {
            output.textContent = result.repeated ? copy.repeated : copy.simulated;
          } else if (result.state === "capacity") {
            output.textContent = copy.capacity;
          } else {
            clearSimulation();
            output.textContent = copy.recheck;
          }
        } catch {
          output.textContent = copy.unavailable;
        } finally {
          selection.disabled = false;
          syncButtons();
        }
      });
      preview.addEventListener("click", () => void verify(false));
      addition?.addEventListener("click", () => void verify(true));
      selection.append(preview);
      if (addition) selection.append(addition);
      if (simulate) selection.append(simulate);
      if (queueAddition) selection.append(queueAddition);
      selection.append(output);
      if (privateSource) attachPrivateCatalogueSearch(
        selection, { source: report.source, kind: report.kind }, copy, privateRequest,
        () => profile.value && folder.value ? selectChoice(false) : null, locale,
      );
      if (privateSource && disposableTitleDiscovery) attachPrivateCatalogueSearch(
        selection, { source: report.source, kind: report.kind }, copy, privateRequest,
        () => profile.value && folder.value ? selectChoice(false) : null, locale, true, filmEnabled,
      );
      syncButtons();
      results.append(selection);
    } catch {
      results.textContent = copy.unavailable;
    } finally {
      button.disabled = false;
    }
  });
  panel.append(button, results);
  row.append(panel);
}
function appendDraftNextStep(row, item, capabilities) {
  let instruction;
  if (!item.baseUrl && capabilities.canChangeAddress) {
    instruction = "Renseigner l’adresse du brouillon.";
  } else if (item.baseUrl && !item.hasApiKey && capabilities.canAddKey) {
    instruction = "Ajouter une clé de test pour cette adresse.";
  } else if (item.baseUrl && item.hasApiKey && !item.demoDefaults && capabilities.canSaveDemoDefaults) {
    instruction = "Choisir un profil et un dossier avec le test de démonstration.";
  } else if (item.baseUrl && item.hasApiKey && item.demoDefaults && capabilities.canCheckDemoReadiness) {
    instruction = "Vérifier le profil et le dossier sur le serveur de test.";
  }
  if (!instruction) return;
  const next = document.createElement("p");
  next.className = "draft-next-step";
  const label = document.createElement("strong");
  label.textContent = "Prochaine étape : ";
  next.append(label, instruction);
  row.append(next);
  return item.baseUrl && item.hasApiKey && item.demoDefaults ? next : null;
}
function attachApprovalStarter(row, item) {
  const section = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Préparer l’approbation locale";
  const hint = document.createElement("p");
  hint.textContent = "Modèle incomplet. Vérifie indépendamment l’adresse privée et calcule l’empreinte de la clé hors de cette page. Ne saisis pas la clé ici. Afficher ce modèle n’approuve pas la source et ne la contacte pas.";
  const label = document.createElement("label");
  const snippet = document.createElement("textarea");
  snippet.readOnly = true;
  snippet.rows = 7;
  snippet.spellcheck = false;
  snippet.setAttribute("aria-label", "Objet d’approbation à compléter : " + item.name);
  snippet.value = JSON.stringify({
    draftId: item.id,
    baseUrl: item.baseUrl,
    address: "",
    keySha256: "",
  }, null, 2);
  label.append("Objet à copier dans la liste sources du fichier privé", snippet);
  section.append(summary, hint, label);
  row.append(section);
}
// The same identity rule is used by the private server projections.
const privateWorkKeys = ${indexPrivateWorkKeys.toString()};
const episodeFileCriterion = ${classifyPrivateEpisodeFile.toString()};
const episodeFileStatistics = ${summarizePrivateEpisodeFiles.toString()};
function makePrivateEpisodeLookup(host, entry, clearers, onSessionUnavailable) {
  if (!entry.episodeRead) return;
  const { draftId, selection, deadline } = entry.episodeRead;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Lire les saisons et épisodes";
  const files = document.createElement("input");
  files.type = "checkbox";
  const fileLabel = document.createElement("label");
  fileLabel.append(files, " Inclure les caractéristiques déclarées du fichier");
  button.setAttribute("aria-label", button.textContent + " : " + entry.title +
    (entry.sourceLabel ? " · " + entry.sourceLabel : ""));
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const content = document.createElement("div");
  let operation = null, expiry;
  function clear() {
    clearTimeout(expiry);
    operation?.abort();
    operation = null;
    content.replaceChildren();
    button.disabled = false;
    status.textContent = "";
  }
  clearers.add(clear);
  files.addEventListener("change", clear);
  const disclosure = host.closest("details");
  disclosure?.addEventListener("toggle", () => { if (!disclosure.open) clear(); });
  function expire() {
    clear();
    button.disabled = true;
    status.textContent = "Lecture expirée. Relis la source pour consulter les épisodes.";
  }
  function show(episodes, seasonCoverage, observedAt) {
    if (!episodes.length) {
      status.textContent = "Sonarr ne signale aucun épisode pour cette série.";
      return;
    }
    const seasons = new Map();
    for (const episode of episodes) {
      const current = seasons.get(episode.seasonNumber);
      if (current) current.push(episode);
      else seasons.set(episode.seasonNumber, [episode]);
    }
    const label = document.createElement("label");
    const selector = document.createElement("select");
    label.append("Saison à consulter ", selector);
    const availabilityLabel = document.createElement("label");
    const availability = document.createElement("select");
    availabilityLabel.append("Disponibilité des épisodes ", availability);
    for (const [value, label] of [
      ["", "Tous les épisodes"],
      ["noFileAired", "Date passée, sans fichier signalé"],
      ["noFileFuture", "À venir, sans fichier signalé"],
      ["noFileDateUnknown", "Sans fichier signalé, diffusion inconnue"],
      ["unknown", "État du fichier inconnu"],
      ["reported", "Fichier signalé"],
    ]) availability.add(new Option(label, value));
    for (const season of seasons.keys()) {
      selector.add(new Option(season === 0 ? "Épisodes spéciaux" : "Saison " + season, String(season)));
    }
    const fileFilters = document.createElement("details");
    fileFilters.hidden = !files.checked;
    const fileFilterTitle = document.createElement("summary");
    fileFilterTitle.textContent = "Filtrer les fichiers déclarés des épisodes";
    const fileFilterNote = document.createElement("p");
    fileFilterNote.textContent = "Les filtres portent uniquement sur les fichiers exacts signalés par cette série. Les informations inconnues sont exclues des correspondances; les attributs audio doivent être présents sur une même piste.";
    const filterCounts = document.createElement("p");
    filterCounts.setAttribute("role", "status");
    const fileFields = [];
    function addFileField(key, caption, values, numeric = false) {
      const field = document.createElement("select");
      field.add(new Option("Tous", ""));
      for (const value of [...new Set(values.filter(v => v !== null && v !== undefined))].sort(numeric ? (a,b)=>a-b : undefined)) {
        field.add(new Option(String(value), String(value)));
      }
      const label = document.createElement("label");
      label.append(caption + " ", field);
      fileFields.push({ key, field, numeric });
      fileFilters.append(label);
      return field;
    }
    const declaredFiles = files.checked ? episodes.filter(e=>e.hasFile===true&&e.declaredFile).map(e=>e.declaredFile) : [];
    const audioTracks = declaredFiles.flatMap(f=>f.technical?.audioTracks||[]);
    fileFilters.append(fileFilterTitle, fileFilterNote);
    addFileField("videoCodec", "Codec vidéo épisode", ${JSON.stringify(videoCodecs)});
    addFileField("dynamicRange", "HDR épisode", ${JSON.stringify(dynamicRanges)});
    addFileField("audioCodec", "Codec audio épisode", ${JSON.stringify(audioCodecs)});
    addFileField("audioLanguage", "Langue audio épisode", audioTracks.map(a=>a.language));
    addFileField("audioChannels", "Canaux audio épisode", audioTracks.map(a=>a.channels), true);
    const audioSummaries = declaredFiles.map(f=>f.audioSummary).filter(Boolean);
    if(audioSummaries.length){
      const summaryNote=document.createElement("p");
      summaryNote.textContent="Audio global Sonarr : ces trois critères sont indépendants et ne confirment pas une même piste.";
      fileFilters.append(summaryNote);
      addFileField("reportedAudioCodec", "Codec audio global déclaré", ${JSON.stringify(audioCodecs)});
      addFileField("reportedAudioChannels", "Canaux audio globaux déclarés", audioSummaries.map(a=>a.channels), true);
      addFileField("reportedAudioLanguage", "Langue audio globale déclarée", audioSummaries.flatMap(a=>a.languages||[]));
    }
    addFileField("subtitleLanguage", "Langue sous-titres épisode", declaredFiles.flatMap(f=>f.technical?.subtitleLanguages||[]));
    addFileField("fileQualityId", "Qualité locale épisode", declaredFiles.map(f=>f.quality?.qualityId), true);
    addFileField("customFormatId", "Format local épisode", declaredFiles.flatMap(f=>f.quality?.customFormatIds||[]), true);
    const scores=declaredFiles.map(f=>f.quality?.customFormatScore);
    const minScore=addFileField("minCustomFormatScore", "Score minimal épisode", scores, true);
    const maxScore=addFileField("maxCustomFormatScore", "Score maximal épisode", scores, true);
    const resetFileFilters = document.createElement("button");
    resetFileFilters.type = "button";
    resetFileFilters.textContent = "Réinitialiser les filtres fichier";
    function resetFileFields() { for (const { field } of fileFields) field.value = ""; }
    resetFileFilters.addEventListener("click", () => { resetFileFields(); page=0; render(); });
    fileFilters.append(resetFileFilters, filterCounts);
    const coverage = document.createElement("details");
    const coverageSummary = document.createElement("summary");
    coverageSummary.textContent = "Disponibilité par saison";
    const coverageNote = document.createElement("p");
    coverageNote.textContent = "Selon les épisodes lus sur cette source, pas selon les fichiers du disque. Les épisodes à venir ne sont pas comptés comme manquants.";
    const coverageList = document.createElement("ul");
    if (Array.isArray(seasonCoverage)) {
      for (const row of seasonCoverage) {
        const season = document.createElement("li");
        const choose = document.createElement("button");
        choose.type = "button";
        choose.textContent = row.seasonNumber === 0 ? "Épisodes spéciaux" : "Saison " + row.seasonNumber;
        choose.addEventListener("click", () => {
          selector.value = String(row.seasonNumber);
          page = 0;
          render();
          selector.focus();
        });
        const summary = document.createElement("small");
        summary.textContent = row.reported + "/" + row.total + " avec fichier signalé" +
          " · Date passée sans fichier : " + row.noFileAired +
          " · À venir sans fichier : " + row.noFileFuture +
          " · Sans fichier, diffusion inconnue : " + row.noFileDateUnknown +
          " · État fichier inconnu : " + row.unknown + ".";
        season.append(choose, document.createElement("br"), summary);
        if (row.noFileAired > 0) {
          const missing = document.createElement("button");
          missing.type = "button";
          missing.textContent = "Voir les épisodes diffusés sans fichier (" + row.noFileAired + ")";
          missing.setAttribute("aria-label", choose.textContent + " : " + missing.textContent);
          missing.addEventListener("click", () => {
            selector.value = String(row.seasonNumber);
            availability.value = "noFileAired";
            resetFileFields();
            page = 0;
            render();
            availability.focus();
          });
          season.append(document.createElement("br"), missing);
        }
        coverageList.append(season);
      }
    }
    coverage.hidden = !coverageList.childElementCount;
    coverage.append(coverageSummary, coverageNote, coverageList);
    const preview = document.createElement("details");
    const previewTitle = document.createElement("summary");
    previewTitle.textContent = "Prévisualiser les saisons";
    const mode = document.createElement("select");
    mode.add(new Option("Toutes les saisons observées", "all-observed"));
    mode.add(new Option("Dernières saisons observées", "latest"));
    mode.add(new Option("Choisir les saisons", "exact"));
    const modeLabel = document.createElement("label");
    modeLabel.append("Périmètre ", mode);
    const count = document.createElement("input");
    count.type = "number";
    count.min = "1";
    count.max = "20";
    count.step = "1";
    count.value = "2";
    const countLabel = document.createElement("label");
    countLabel.append(" Nombre de saisons ", count);
    const specials = document.createElement("input");
    specials.type = "checkbox";
    const specialsLabel = document.createElement("label");
    specialsLabel.append(specials, " Inclure les épisodes spéciaux");
    const exact = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = "Saisons à retenir";
    exact.append(legend);
    const choices = [];
    for (const season of seasons.keys()) {
      const field = document.createElement("input");
      field.type = "checkbox";
      field.value = String(season);
      const item = document.createElement("label");
      item.append(field, season === 0 ? " Épisodes spéciaux" : " Saison " + season);
      choices.push(field);
      exact.append(item, " ");
    }
    const previewButton = document.createElement("button");
    previewButton.type = "button";
    previewButton.textContent = "Voir l’aperçu";
    const previewOutput = document.createElement("p");
    previewOutput.setAttribute("role", "status");
    function resetPreview() {
      countLabel.hidden = mode.value !== "latest";
      specialsLabel.hidden = mode.value === "exact" || !seasons.has(0);
      exact.hidden = mode.value !== "exact";
      previewOutput.textContent = "";
    }
    preview.addEventListener("change", resetPreview);
    resetPreview();
    previewButton.addEventListener("click", async () => {
      if (previewButton.disabled || operation === null) return;
      const selectedSeasons = choices.filter((field) => field.checked).map((field) => Number(field.value));
      if (mode.value === "exact" && (selectedSeasons.length < 1 || selectedSeasons.length > 20)) {
        previewOutput.textContent = "Choisis entre 1 et 20 saisons.";
        return;
      }
      if (mode.value === "latest" && (!count.value || !count.checkValidity())) {
        previewOutput.textContent = "Indique un nombre entier de 1 à 20.";
        return;
      }
      const choice = mode.value === "exact"
        ? { mode: "exact", seasons: selectedSeasons }
        : mode.value === "latest"
          ? { mode: "latest", count: count.valueAsNumber, includeSpecials: specials.checked }
          : { mode: "all-observed", includeSpecials: specials.checked };
      const controls = [mode, count, specials, previewButton, ...choices];
      for (const control of controls) control.disabled = true;
      previewOutput.textContent = "Prévisualisation en cours…";
      try {
        await read(choice, previewOutput);
      } finally {
        for (const control of controls) control.disabled = false;
      }
    });
    const previewNote = document.createElement("p");
    previewNote.textContent = "Aucun changement dans Sonarr. L’aperçu repose sur les épisodes signalés par cette source.";
    preview.append(previewTitle, previewNote, modeLabel, countLabel, specialsLabel, exact, previewButton, previewOutput);
    const list = document.createElement("ul");
    const overview = document.createElement("p");
    const statistics = document.createElement("details");
    statistics.hidden = !files.checked;
    const statisticsTitle=document.createElement("summary");
    statisticsTitle.textContent="Statistiques des épisodes filtrés";
    const statisticsBody=document.createElement("div");
    statistics.append(statisticsTitle,statisticsBody);
    const nav = document.createElement("nav");
    nav.setAttribute("aria-label", "Pages des épisodes");
    const previous = document.createElement("button");
    const next = document.createElement("button");
    previous.type = next.type = "button";
    previous.textContent = "Épisodes précédents";
    next.textContent = "Épisodes suivants";
    nav.append(previous, next);
    const pageSize = 20;
    const dateFormat = new Intl.DateTimeFormat("fr-FR", { dateStyle: "medium", timeZone: "UTC" });
    let page = 0;
    function render() {
      const seasonRows = seasons.get(Number(selector.value)) || [];
      const candidates = availability.value === "" ? seasonRows : seasonRows.filter(
        (episode) => episode.availability === availability.value
      );
      const activeFilters = files.checked ? Object.fromEntries(fileFields.filter(({field})=>field.value!=="").map(({key,field,numeric})=>[key,numeric?Number(field.value):field.value])) : {};
      let unknownFiles=0, excludedFiles=0;
      const invalidBounds=minScore.value!==""&&maxScore.value!==""&&Number(minScore.value)>Number(maxScore.value);
      const rows = invalidBounds ? [] : Object.keys(activeFilters).length===0 ? candidates :
        candidates.filter(row=>{
          const verdict=episodeFileCriterion(row,activeFilters);
          if(verdict===null)unknownFiles++;else if(verdict===false)excludedFiles++;
          return verdict===true;
        });
      filterCounts.textContent=invalidBounds ? "Le score minimal ne peut pas dépasser le score maximal." : Object.keys(activeFilters).length ?
          rows.length+" correspondance(s) sur "+candidates.length+" épisodes · Exclus : "+excludedFiles+" · Informations inconnues : "+unknownFiles+".": "";
      if(files.checked){
        statisticsBody.replaceChildren();
        const stats=episodeFileStatistics(rows);
        const note=document.createElement("p");
        note.textContent=stats.reportedFileEpisodes+"/"+stats.episodes+" épisodes avec fichier signalé, "+stats.exactDeclarationEpisodes+" déclarations exactes. Les mêmes fichiers peuvent être liés à plusieurs épisodes; aucun comptage de fichiers uniques ni stockage physique.";
        const dl=document.createElement("dl");
        for(const [key,label] of Object.entries({
          videoCodecs:"Codecs vidéo",dynamicRanges:"HDR",dimensions:"Dimensions",
          trackAudioCodecs:"Codecs audio par piste",trackAudioLanguages:"Langues audio par piste",
          reportedAudioCodecs:"Codecs audio globaux",reportedAudioLanguages:"Langues audio globales",
          subtitleLanguages:"Langues de sous-titres",qualityIds:"Qualités locales",customFormatIds:"Formats locaux",scoreSigns:"Signes du score déclaré",
        })){
          const value=stats.distributions[key];
          const title=document.createElement("dt");title.textContent=label;
          const detail=document.createElement("dd");
          detail.textContent=(value.buckets.map(b=>b.value+": "+b.count).join(" · ")||"Aucune valeur connue")+
            " · Inconnus : "+value.unknownEpisodes+" · Vides : "+value.emptyEpisodes+
            (value.partialEpisodes?" · Partiels : "+value.partialEpisodes:"")+
            (value.omittedMemberships?" · Appartenances non affichées : "+value.omittedMemberships:"");
          dl.append(title,detail);
        }
        statisticsBody.append(note,dl);
      }
      const start = page * pageSize;
      const end = Math.min(rows.length, start + pageSize);
      const reported = rows.filter(({ hasFile }) => hasFile === true).length;
      const unknown = rows.filter(({ hasFile }) => hasFile === null).length;
      overview.textContent = rows.length === 0
        ? "Aucun épisode ne correspond à ce filtre dans cette saison."
        : "Épisodes " + (start + 1) + " à " + end + " sur " + rows.length +
          " · Fichier signalé : " + reported + " · Aucun fichier signalé : " + (rows.length - reported - unknown) +
          " · Information fichier inconnue : " + unknown + ".";
      list.replaceChildren();
      for (const episode of rows.slice(start, end)) {
        const item = document.createElement("li");
        const title = document.createElement("strong");
        title.textContent = "Épisode " + episode.episodeNumber + " : " + (episode.title || "titre inconnu");
        const detail = document.createElement("small");
        const airAt = Date.parse(episode.airDateUtc || "");
        const airing = Number.isFinite(airAt)
          ? (airAt > observedAt ? "Diffusion prévue le " : "Diffusion indiquée le ") + dateFormat.format(airAt) + " (UTC)"
          : episode.airDate ? "Date annoncée : " + episode.airDate + " · Heure inconnue" : "Date de diffusion inconnue";
        detail.textContent = [
          airing,
          episode.monitored === true ? "Suivi" : episode.monitored === false ? "Non suivi" : "Suivi inconnu",
          episode.hasFile === true ? "Fichier signalé" : episode.hasFile === false ? "Aucun fichier signalé" : "Information fichier inconnue",
        ].join(" · ");
        const declared = episode.declaredFile;
        if (files.checked && episode.hasFile === true && declared) {
          const metadata = [
            typeof declared.resolution === "string" && /^[1-9][0-9]{0,4}x[1-9][0-9]{0,4}$/.test(declared.resolution)
              ? declared.resolution.replace("x", " × ") : "",
            Number.isSafeInteger(declared.sizeBytes) && declared.sizeBytes > 0
              ? new Intl.NumberFormat("fr-FR").format(declared.sizeBytes) + " octets" : "",
          ].filter(Boolean);
          const t=declared.technical,q=declared.quality,lang=v=>typeof v==="string"&&/^(?!(?:und|mul|zxx|mis)(?:-|$))[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?$/.test(v),channels=v=>typeof v==="number"&&v>0&&v<=32&&Number.isInteger(v*10),localId=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
          if(t&&typeof t==="object"&&(t.videoCodec===null||${JSON.stringify(videoCodecs)}.includes(t.videoCodec))&&(t.dynamicRange===null||${JSON.stringify(dynamicRanges)}.includes(t.dynamicRange))&&(t.audioTracks===null||(Array.isArray(t.audioTracks)&&t.audioTracks.length<=16&&t.audioTracks.every(a=>a&&(a.codec===null||${JSON.stringify(audioCodecs)}.includes(a.codec))&&(a.language===null||lang(a.language))&&(a.channels===null||channels(a.channels)))))&&(t.subtitleLanguages===null||(Array.isArray(t.subtitleLanguages)&&t.subtitleLanguages.length<=32&&t.subtitleLanguages.every(v=>v===null||lang(v))))){
            if(t.videoCodec!==null)metadata.push("Vidéo : "+t.videoCodec);if(t.dynamicRange!==null)metadata.push("HDR : "+t.dynamicRange);
            if(t.audioTracks!==null)metadata.push("Audio : "+(t.audioTracks.length?t.audioTracks.map(a=>[a.codec??"?",a.language??"?",a.channels??"?"].join(" / ")).join(" ; "):"aucune piste déclarée"));
            if(t.subtitleLanguages!==null)metadata.push("Sous-titres : "+(t.subtitleLanguages.length?t.subtitleLanguages.map(v=>v??"?").join(", "):"aucun déclaré"));
          }
          const a=declared.audioSummary;
          if(a&&typeof a==="object"&&(a.codec===null||${JSON.stringify(audioCodecs)}.includes(a.codec))&&(a.channels===null||channels(a.channels))&&(a.streamCount===null||(Number.isInteger(a.streamCount)&&a.streamCount>0&&a.streamCount<=64))&&(a.languages===null||(Array.isArray(a.languages)&&a.languages.length<=64&&a.languages.every(v=>v===null||lang(v))))){
            const parts=[a.codec??"",a.channels===null?"":String(a.channels),a.streamCount===null?"":String(a.streamCount)+" flux",a.languages===null?"":a.languages.map(v=>v??"?").join(", ")].filter(Boolean);
            if(parts.length)metadata.push("Audio global (sans association par piste) : "+parts.join(" / "));
          }
          if(q&&typeof q==="object"&&(q.qualityId===null||localId(q.qualityId))&&(q.customFormatIds===null||(Array.isArray(q.customFormatIds)&&q.customFormatIds.length<=64&&q.customFormatIds.every((v,i)=>localId(v)&&(i===0||v>q.customFormatIds[i-1]))))&&(q.customFormatScore===null||(Number.isSafeInteger(q.customFormatScore)&&q.customFormatScore>=-2147483648&&q.customFormatScore<=2147483647))){
            if(q.qualityId!==null)metadata.push("Qualité locale : "+q.qualityId);if(q.customFormatIds!==null)metadata.push("Formats locaux : "+(q.customFormatIds.length?q.customFormatIds.join(", "):"aucun déclaré"));if(q.customFormatScore!==null)metadata.push("Score déclaré : "+q.customFormatScore);
          }
          if (metadata.length) detail.textContent += " · Fichier déclaré : " + metadata.join(", ");
        }
        item.append(title, document.createElement("br"), detail);
        list.append(item);
      }
      nav.hidden = rows.length <= pageSize;
      previous.disabled = page === 0;
      next.disabled = end >= rows.length;
    }
    for (const field of [selector, availability, ...fileFields.map(f=>f.field)]) {
      field.addEventListener("change", () => { page = 0; render(); });
    }
    previous.addEventListener("click", () => { if (!previous.disabled) { page--; render(); } });
    next.addEventListener("click", () => { if (!next.disabled) { page++; render(); } });
    status.textContent = "Épisodes lus sur cette source, sans vérification des fichiers sur disque.";
    content.replaceChildren(coverage, preview, label, availabilityLabel, fileFilters, statistics, overview, list, nav);
    render();
  }
  async function read(choice, previewOutput) {
    if (!button.isConnected || (!choice && button.disabled) || !csrf) return;
    if (deadline <= performance.now()) return expire();
    const request = new AbortController();
    operation = request;
    button.disabled = true;
    clearTimeout(expiry);
    expiry = setTimeout(expire, Math.max(0, deadline - performance.now()));
    if (!choice) status.textContent = "Lecture privée des épisodes…";
    const current = () => operation === request && button.isConnected && performance.now() < deadline;
    try {
      const response = await fetch("${privateArrDraftEpisodesPath}", {
        method: "POST", cache: "no-store", signal: request.signal,
        headers: { "content-type": "application/json", "x-arrpilot-csrf": csrf },
        body: JSON.stringify({ draftId, seriesId: entry.id, selection, ...(!choice && files.checked ? { includeFileDetails: true } : {}), ...(choice ? { seasonChoice: choice } : {}) }),
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        clear();
        onSessionUnavailable?.();
        return;
      }
      const result = response.ok ? await response.json() : null;
      if (!current()) return;
      if (choice && result?.state === "available") {
        const plan = result.seasonPreview;
        const seasonName = (number) => number === 0 ? "Épisodes spéciaux" : "Saison " + number;
        if (plan?.state === "observed" && Array.isArray(plan.rows)) {
          previewOutput.textContent = plan.rows.length
            ? plan.rows.map((row) => seasonName(row.seasonNumber) + " : " + row.reported + "/" + row.total + " avec fichier signalé").join(" · ")
            : "Aucune saison observée dans cette sélection.";
        } else if (plan?.state === "not-observed" && Array.isArray(plan.seasons)) {
          previewOutput.textContent = "Sélection non confirmée. Non observées : " + plan.seasons.map(seasonName).join(", ") + ".";
        } else {
          previewOutput.textContent = "Aperçu indisponible.";
        }
        return;
      }
      if (result?.state === "available" && Array.isArray(result.episodes) &&
          result.episodes.length <= 1500) {
        show(result.episodes, result.seasonCoverage, result.observedAt);
        return;
      }
      if (result?.state === "selection-invalid" || result?.state === "draft-changed" || result?.state === "not-approved") return expire();
      if (choice) {
        previewOutput.textContent = response.status === 429
          ? "Une lecture est déjà en cours. Réessaie dans un instant."
          : "Aperçu indisponible.";
        return;
      }
      status.textContent = response.status === 429
        ? "Une lecture est déjà en cours. Réessaie dans un instant."
        : "Épisodes indisponibles pour cette source.";
      button.disabled = false;
    } catch {
      if (!current()) return;
      if (choice) {
        previewOutput.textContent = "Aperçu indisponible.";
        return;
      }
      status.textContent = "Épisodes indisponibles pour cette source.";
      button.disabled = false;
    } finally {
      if (operation === request && !button.disabled) clearTimeout(expiry);
    }
  }
  button.addEventListener("click", () => { void read(); });
  host.append(document.createElement("br"), fileLabel, " ", button, status, content);
}
function makePrivateCataloguePanel(panelName, pagesName, grouped = false, beforeExport, onSessionUnavailable, onMediaEvidence) {
  const panel = document.createElement("section");
  panel.hidden = true;
  panel.setAttribute("aria-label", panelName);
  const label = document.createElement("label");
  const filter = document.createElement("input");
  filter.type = "search";
  filter.maxLength = 100;
  filter.autocomplete = "off";
  filter.placeholder = "Titre, tvdb:123 ou tmdb:123";
  label.append("Filtrer les titres lus ", filter);
  const yearLabel = document.createElement("label");
  const yearFilter = document.createElement("select");
  yearLabel.append("Année des titres lus ", yearFilter);
  const monitoringLabel = document.createElement("label");
  const monitoringFilter = document.createElement("select");
  monitoringFilter.add(new Option("Tous", ""));
  monitoringFilter.add(new Option("Suivis", "monitored"));
  monitoringFilter.add(new Option("Non suivis", "unmonitored"));
  monitoringLabel.append("Suivi des titres lus ", monitoringFilter);
  const filesLabel = document.createElement("label");
  const filesFilter = document.createElement("select");
  filesFilter.add(new Option("Tous", ""));
  filesFilter.add(new Option("Fichier signalé", "reported"));
  filesFilter.add(new Option("Aucun fichier signalé", "none"));
  filesFilter.add(new Option("Information non fournie", "unknown"));
  filesLabel.append("Fichiers des titres lus ", filesFilter);
  const note = document.createElement("p");
  note.textContent = "États signalés par la source. ArrPilot ne vérifie pas les fichiers sur le disque.";
  const sourceLabel = document.createElement("label");
  const sourceFilter = document.createElement("select");
  sourceLabel.append("Source des titres lus ", sourceFilter);
  const kindLabel = document.createElement("label");
  const kindFilter = document.createElement("select");
  kindFilter.add(new Option("Films et séries", ""));
  kindFilter.add(new Option("Films", "radarr"));
  kindFilter.add(new Option("Séries", "sonarr"));
  kindLabel.append("Type de titre ", kindFilter);
  const resolutionLabel = document.createElement("label");
  const resolutionFilter = document.createElement("select");
  for (const value of ["", "480", "576", "720", "1080", "2160", "unknown"]) {
    resolutionFilter.add(new Option(value === "" ? "Toutes" : value === "unknown" ? "Fichier signalé, résolution inconnue" : value + "p", value));
  }
  resolutionLabel.append("Résolution du fichier Radarr ", resolutionFilter);
  const copiesLabel = document.createElement("label");
  const copiesFilter = document.createElement("select");
  copiesFilter.add(new Option("Tous les titres", ""));
  copiesFilter.add(new Option("Plusieurs exemplaires lus", "multiple"));
  copiesFilter.add(new Option("Un seul exemplaire identifié", "single"));
  copiesFilter.add(new Option("Identité non confirmée", "unresolved"));
  copiesLabel.append("Exemplaires observés ", copiesFilter);
  const workFilesLabel = document.createElement("label");
  const workFilesFilter = document.createElement("select");
  workFilesFilter.add(new Option("Tous les titres", ""));
  workFilesFilter.add(new Option("Au moins un fichier signalé", "reported"));
  workFilesFilter.add(new Option("Aucun fichier signalé", "none"));
  workFilesFilter.add(new Option("Information insuffisante", "unknown"));
  workFilesLabel.append("Fichiers par titre identifié ", workFilesFilter);
  const releaseFilters = document.createElement("details");
  const releaseSummary = document.createElement("summary");
  releaseSummary.textContent = "Filtrer les sorties Radarr par période";
  const releaseFrom = document.createElement("input");
  const releaseTo = document.createElement("input");
  releaseFrom.type = releaseTo.type = "date";
  releaseFrom.min = releaseTo.min = "0001-01-01";
  releaseFrom.max = releaseTo.max = "9999-12-31";
  const fromLabel = document.createElement("label");
  const toLabel = document.createElement("label");
  fromLabel.append("Sorties du ", releaseFrom);
  toLabel.append("Sorties au ", releaseTo);
  const releaseKind = document.createElement("select");
  for (const [value, label] of [["", "Toutes"], ["theatricalOn", "Cinéma"], ["digitalOn", "Numérique"], ["physicalOn", "Disque"]])
    releaseKind.add(new Option(label, value));
  const releaseKindLabel = document.createElement("label");
  releaseKindLabel.append("Type de sortie ", releaseKind);
  const clearReleases = document.createElement("button");
  clearReleases.type = "button";
  clearReleases.textContent = "Effacer la période";
  const releaseHelp = document.createElement("p");
  releaseHelp.textContent = "Deux dates incluses, 366 jours maximum. Seules les sorties déclarées dans la lecture actuelle sont filtrées.";
  const releaseCoverage = document.createElement("p");
  releaseCoverage.setAttribute("aria-live", "polite");
  releaseCoverage.hidden = true;
  releaseFilters.append(releaseSummary, fromLabel, toLabel, releaseKindLabel, clearReleases, releaseHelp, releaseCoverage);
  const overview = document.createElement("section");
  overview.setAttribute("aria-label", "Bilan de la lecture filtrée");
  const overviewTitle = document.createElement("h3");
  overviewTitle.textContent = "Bilan de la lecture filtrée";
  const overviewCoverage = document.createElement("p");
  const overviewCounts = document.createElement("p");
  const overviewFiles = document.createElement("p");
  const overviewWorkFiles = document.createElement("p");
  overview.append(overviewTitle, overviewCoverage, overviewCounts, overviewFiles, overviewWorkFiles);
  const count = document.createElement("p");
  count.setAttribute("role", "status");
  const results = document.createElement("ul");
  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", pagesName);
  const previous = document.createElement("button");
  const next = document.createElement("button");
  previous.type = next.type = "button";
  previous.textContent = "Page précédente";
  next.textContent = "Page suivante";
  nav.append(previous, next);
  panel.append(label, yearLabel, monitoringLabel, filesLabel);
  if (grouped) panel.append(sourceLabel, kindLabel, copiesLabel, workFilesLabel);
  panel.append(resolutionLabel, note, releaseFilters);
  if (grouped) panel.append(overview);
  panel.append(count, results, nav);
  const exportCsv = document.createElement("button");
  const exportJson = document.createElement("button");
  const exportFeedback = document.createElement("p");
  exportCsv.type = exportJson.type = "button";
  exportCsv.textContent = "Exporter les résultats filtrés en CSV";
  exportJson.textContent = "Exporter les résultats filtrés en JSON";
  exportFeedback.setAttribute("role", "status");
  if (beforeExport) panel.append(exportCsv, exportJson, exportFeedback);
  const pageSize = 20;
  const episodeClearers = new Set();
  let exportBusy = false;
  let exportState = null;
  let viewVersion = 0;
  let page = 0;
  let entries = [];
  let workKeys = new Map();
  let workSizes = new Map();
  function fold(value) {
    return value.normalize("NFD").replace(/[\\u0300-\\u036f]/g, "").toLowerCase();
  }
  function resetYears() {
    yearFilter.replaceChildren(new Option("Toutes les années", ""));
    const years = [...new Set(entries.map((entry) => entry.year))].sort((a, b) => b - a);
    for (const year of years) {
      yearFilter.add(new Option(year === 0 ? "Année inconnue" : String(year), String(year)));
    }
  }
  function reportedFiles(entry) {
    if (entry.kind === "radarr") return entry.hasFile === true ? "reported" : entry.hasFile === false ? "none" : "unknown";
    if (!Number.isSafeInteger(entry.reportedEpisodeFiles) || entry.reportedEpisodeFiles < 0) return "unknown";
    return entry.reportedEpisodeFiles === 0 ? "none" : "reported";
  }
  function reportedMonitoring(entry) {
    return entry.monitored === true ? "monitored" : entry.monitored === false ? "unmonitored" : "unknown";
  }
  function fileText(entry) {
    const status = reportedFiles(entry);
    if (status === "unknown") return "Information sur les fichiers non fournie";
    if (entry.kind === "radarr") return status === "reported" ? "Fichier signalé par Radarr" : "Aucun fichier signalé par Radarr";
    if (status === "none") return "Aucun fichier d’épisode signalé par Sonarr";
    const count = entry.reportedEpisodeFiles;
    return count + (count === 1 ? " fichier d’épisode signalé" : " fichiers d’épisodes signalés") + " par Sonarr";
  }
  function resolutionOf(entry) {
    return entry.kind === "radarr" && reportedFiles(entry) === "reported" &&
      [480, 576, 720, 1080, 2160].includes(entry.reportedResolution)
      ? entry.reportedResolution : null;
  }
  function matchesResolution(entry) {
    const filter = resolutionFilter.value;
    if (filter === "") return true;
    if (entry.kind !== "radarr" || reportedFiles(entry) !== "reported") return false;
    const resolution = resolutionOf(entry);
    return filter === "unknown" ? resolution === null : String(resolution) === filter;
  }
  const releaseKinds = ${JSON.stringify(privateMovieReleaseKinds)};
  function currentReleaseWindow() {
    const from = releaseFrom.value;
    const to = releaseTo.value;
    const kind = releaseKind.value;
    if (!from && !to && !kind) return null;
    const valid = [from, to].every((day) => /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) &&
      Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day);
    if (!valid || from > to || Date.parse(to) - Date.parse(from) >= ${maxPrivateReleaseWindowDays} * 86400000) return false;
    return { from, to, kind };
  }
  function releaseDatesInWindow(entry, window) {
    if (entry.kind !== "radarr") return {};
    return Object.fromEntries(releaseKinds.flatMap((kind) => {
      const day = entry.releaseDates?.[kind];
      return typeof day === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day) &&
        (!window || (day >= window.from && day <= window.to && (!window.kind || window.kind === kind)))
        ? [[kind, day]] : [];
    }));
  }
  function workFileState(copies) {
    const states = copies.map(reportedFiles);
    return states.includes("reported") ? "reported" :
      states.includes("unknown") ? "unknown" : "none";
  }
  function matchingRows() {
    const releaseWindow = currentReleaseWindow();
    const input = filter.value.trim();
    const prefix = new RegExp(${JSON.stringify(privateCatalogueIdentityPrefix.source)}, "iu");
    const pattern = new RegExp(${JSON.stringify(privateCatalogueIdentityPattern.source)}, "iu");
    const identity = pattern.exec(input);
    const id = identity ? Number(identity[2]) : null;
    const malformed = prefix.test(input) && (id === null || id > ${maxPrivateCatalogueIdentity});
    const query = fold(input);
    const year = yearFilter.value;
    const monitoring = monitoringFilter.value;
    const files = filesFilter.value;
    const source = sourceFilter.value;
    const kind = kindFilter.value;
    const copiesFilterValue = copiesFilter.value;
    function matchesObservedCopies(entry) {
      if (copiesFilterValue === "") return true;
      const key = workKeys.get(entry);
      if (key === undefined) return copiesFilterValue === "unresolved";
      const size = workSizes.get(key);
      return copiesFilterValue === (size > 1 ? "multiple" : "single");
    }
    const candidates = entries.filter((entry) =>
      (year === "" || String(entry.year) === year) &&
      (monitoring === "" || reportedMonitoring(entry) === monitoring) &&
      (files === "" || reportedFiles(entry) === files) &&
      (source === "" || entry.source === source) &&
      (kind === "" || entry.kind === kind) &&
      matchesObservedCopies(entry) && matchesResolution(entry) &&
      !malformed && (identity
        ? entry.kind === (identity[1].toLowerCase() === "tvdb" ? "sonarr" : "radarr") && entry.canonicalId === id
        : fold(entry.title).includes(query))
    );
    const dated = new Map();
    const coverage = { films: 0, missing: 0, outside: 0 };
    if (releaseWindow) {
      for (const entry of candidates) {
        if (entry.kind !== "radarr") continue;
        coverage.films++;
        const reported = releaseDatesInWindow(entry, null);
        const hasDate = releaseWindow.kind ? reported[releaseWindow.kind] !== undefined : Object.keys(reported).length > 0;
        if (!hasDate) { coverage.missing++; continue; }
        const first = Object.values(releaseDatesInWindow(entry, releaseWindow)).sort()[0];
        if (first === undefined) { coverage.outside++; continue; }
        dated.set(entry, first);
      }
    }
    const matches = releaseWindow === false ? [] : releaseWindow === null ? candidates :
      [...dated.keys()].sort((a, b) => dated.get(a).localeCompare(dated.get(b)));
    const works = new Map();
    for (const entry of matches) {
      // Unidentified or contradictory entries stay separate, even when titles match.
      const key = workKeys.get(entry) || entry;
      const copies = works.get(key);
      if (copies === undefined) works.set(key, [entry]);
      else copies.push(entry);
    }
    const rows = [...works.values()].filter((copies) => workFilesFilter.value === "" ||
      (workKeys.has(copies[0]) && workFileState(copies) === workFilesFilter.value));
    const matchingCopies = rows.reduce((total, copies) => total + copies.length, 0);
    return { rows, matchingCopies, beforeWorkFileFilter: matches.length, malformed, releaseWindow, coverage };
  }
  function exportControls(size) {
    exportCsv.disabled = exportJson.disabled =
      !exportState || size === 0 || exportBusy;
  }
  function renderOverview(rows, matchingCopies) {
    overview.hidden = !grouped || !exportState;
    if (overview.hidden) {
      overviewCoverage.textContent = overviewCounts.textContent = overviewFiles.textContent = overviewWorkFiles.textContent = "";
      return;
    }
    const selected = exportState.sources.length;
    const available = exportState.sources.filter(({ receivedAt }) => receivedAt !== null).length;
    overviewCoverage.textContent = available + " / " + selected + " sources lues" +
      (available === selected ? "." : " · Bilan partiel, sources non lues exclues.");
    let confirmed = 0, films = 0;
    const fileStates = { reported: 0, none: 0, unknown: 0 };
    const workFileStates = { reported: 0, none: 0, unknown: 0 };
    for (const copies of rows) {
      const first = copies[0];
      if (first.kind === "radarr") films++;
      const states = copies.map(reportedFiles);
      for (const state of states) fileStates[state]++;
      if (!workKeys.has(first)) continue;
      confirmed++;
      workFileStates[workFileState(copies)]++;
    }
    overviewCounts.textContent = "Titres uniques identifiés : " + confirmed +
      " · Identités non confirmées : " + (rows.length - confirmed) +
      " · Films : " + films + " · Séries : " + (rows.length - films) +
      " · Exemplaires correspondants : " + matchingCopies + ".";
    overviewFiles.textContent = "Exemplaires avec fichier signalé : " + fileStates.reported +
      " · Aucun fichier signalé : " + fileStates.none +
      " · Information non fournie : " + fileStates.unknown + ".";
    overviewWorkFiles.textContent = "Titres identifiés : fichier signalé sur au moins un exemplaire filtré : " +
      workFileStates.reported + " · Aucun fichier signalé sur les exemplaires filtrés : " +
      workFileStates.none + " · Information insuffisante : " + workFileStates.unknown + ".";
  }
  function renderEntries() {
    const { rows, matchingCopies, beforeWorkFileFilter, malformed, releaseWindow, coverage } = matchingRows();
    releaseCoverage.hidden = !releaseWindow || malformed;
    releaseCoverage.textContent = releaseCoverage.hidden ? "" :
      "Exemplaires Radarr considérés : " + coverage.films +
      " · Dans la période : " + beforeWorkFileFilter +
      " · Hors période : " + coverage.outside +
      " · Date non renseignée pour ce filtre : " + coverage.missing + ".";

    exportControls(rows.length);
    if (grouped) renderOverview(rows, matchingCopies);
    const pages = Math.ceil(rows.length / pageSize);
    const start = page * pageSize;
    const end = Math.min(start + pageSize, rows.length);
    for (const clear of episodeClearers) clear();
    episodeClearers.clear();
    results.replaceChildren();
    count.textContent = releaseWindow === false
      ? "Indique deux dates dans l’ordre, sur 366 jours maximum."
      : malformed
      ? "Identifiant incorrect. Utilise tvdb:123 pour une série ou tmdb:123 pour un film."
      : rows.length === 0
        ? (releaseWindow ? "Aucune sortie correspondante dans cette lecture." : "Aucun titre correspondant dans cette lecture.")
      : "Titres " + (start + 1) + " à " + end + " sur " + rows.length +
        " · Page " + (page + 1) + " sur " + pages + "." +
        (rows.length === matchingCopies ? "" : " " + matchingCopies + " exemplaires correspondants.");
    nav.hidden = pages < 2;
    previous.disabled = page === 0;
    next.disabled = page + 1 >= pages;
    function caption(entry) {
      return entry.year === 0 ? entry.title : entry.title + " (" + entry.year + ")";
    }
    function appendCopy(result, entry) {
      const detail = document.createElement("small");
      const labels = { monitored: "Suivi", unmonitored: "Non suivi", unknown: "Suivi non renseigné" };
      detail.textContent = labels[reportedMonitoring(entry)] + " · " + fileText(entry);
      result.append(detail);
      if (entry.kind === "radarr" && reportedFiles(entry) === "reported") {
        const resolution = resolutionOf(entry);
        const size = entry.reportedFileBytes;
        const metrics = document.createElement("small");
        const values = [resolution === null ? "Résolution non renseignée" : resolution + "p déclaré"];
        if (Number.isSafeInteger(size) && size > 0) {
          const formatted = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 });
          const units = size >= 1073741824 ? [1073741824, " Gio"] : size >= 1048576 ? [1048576, " Mio"] : size >= 1024 ? [1024, " Kio"] : [1, " octets"];
          values.push(formatted.format(size / units[0]) + units[1] + " déclaré(s)");
        }
        metrics.textContent = values.join(" · ");
        result.append(document.createElement("br"), metrics);
      }
      if (entry.kind === "radarr") {
        const dates = releaseDatesInWindow(entry, releaseWindow);
        const release = document.createElement("small");
        const values = [];
        for (const [field, label] of [["theatricalOn", "Cinéma"], ["digitalOn", "Numérique"], ["physicalOn", "Disque"]]) {
          const day = dates?.[field];
          if (typeof day === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) {
            const time = document.createElement("time");
            time.dateTime = day;
            time.textContent = day.split("-").reverse().join("/");
            values.push([label, time]);
          }
        }
        if (values.length === 0) {
          release.textContent = "Dates de sortie non renseignées";
        } else {
          release.append("Dates de sortie déclarées : ");
          for (const [index, [label, time]] of values.entries()) {
            release.append(index === 0 ? label + " " : " · " + label + " ", time);
          }
        }
        result.append(document.createElement("br"), release);
      }
      if (!grouped && Number.isSafeInteger(entry.id) && entry.id>0 && entry.id<=2147483647) {
        const nativeId=document.createElement("small");
        nativeId.textContent=(fixtureLocale()==="fr"?"Identifiant natif : ":"Native ID: ")+entry.id;
        result.append(document.createElement("br"),nativeId);
        if(onMediaEvidence){
          const follow=document.createElement("button");follow.type="button";
          follow.textContent=fixtureLocale()==="fr"?"Choisir ce média":"Select this media";
          follow.addEventListener("click",()=>onMediaEvidence(entry.id));
          result.append(" ",follow);
        }
      }
      if (grouped) {
        const origin = document.createElement("small");
        origin.textContent = (entry.kind === "sonarr" ? "Série" : "Film") + " · " + entry.sourceLabel;
        result.append(document.createElement("br"), origin);
      }
    }
    const observedBySource = new Map((exportState?.sources || []).map(({ source, receivedAt }) => [source, receivedAt]));
    const receivedTime = grouped ? new Intl.DateTimeFormat("fr-FR", {
      dateStyle: "short", timeStyle: "medium",
    }) : null;
    function appendObservation(target, copy) {
      const row = document.createElement("small");
      const receivedAt = observedBySource.get(copy.source);
      if (receivedAt instanceof Date && receivedTime) {
        const time = document.createElement("time");
        time.dateTime = receivedAt.toISOString();
        time.textContent = receivedTime.format(receivedAt);
        row.append("Lecture reçue le ", time);
      } else {
        row.textContent = "Heure de réception non renseignée";
      }
      target.append(document.createElement("br"), row);
      if (copy.kind === "radarr" && reportedFiles(copy) === "reported" &&
          !(Number.isSafeInteger(copy.reportedFileBytes) && copy.reportedFileBytes > 0)) {
        const size = document.createElement("small");
        size.textContent = "Taille non renseignée";
        target.append(document.createElement("br"), size);
      }
    }
    for (const copies of rows.slice(start, end)) {
      const [entry] = copies;
      const result = document.createElement("li");
      const title = document.createElement("span");
      title.textContent = caption(entry);
      result.append(title, document.createElement("br"));
      if (copies.length === 1) appendCopy(result, entry);
      if (grouped || copies.length > 1 || entry.episodeRead) {
        const versions = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = copies.length === 1 ? "Fiche du titre" : copies.length + " exemplaires";
        summary.setAttribute("aria-label", "Fiche de " + caption(entry) + " · " + summary.textContent);
        const identity = document.createElement("p");
        const key = workKeys.get(entry);
        const n = key === undefined ? 1 : workSizes.get(key);
        const provider = entry.kind === "sonarr" ? "TVDB" : "TMDB";
        identity.textContent = key === undefined
          ? "Identité non confirmée : cet exemplaire n’est pas regroupé."
          : provider + " " + entry.canonicalId + " · " + copies.length + " sur " + n + " exemplaire(s) de la lecture dans les filtres.";
        versions.append(summary);
        if (grouped) versions.append(identity);
        if ([...observedBySource.values()].some((value) => value === null)) {
          const partial = document.createElement("p");
          partial.textContent = "Lecture partielle : les sources non lues ne sont pas représentées dans cette fiche.";
          versions.append(partial);
        }
        if (copies.length === 1) {
          if (grouped) appendObservation(versions, entry);
          makePrivateEpisodeLookup(versions, entry, episodeClearers, onSessionUnavailable);
        } else {
          const list = document.createElement("ul");
          versions.append(list);
          for (const copy of copies) {
            const item = document.createElement("li");
            if (caption(copy) !== caption(entry)) {
              const alias = document.createElement("span");
              alias.textContent = caption(copy);
              item.append(alias, document.createElement("br"));
            }
            appendCopy(item, copy);
            appendObservation(item, copy);
            list.append(item);
            makePrivateEpisodeLookup(item, copy, episodeClearers, onSessionUnavailable);
          }
        }
        result.append(versions);
      }
      results.append(result);
    }
  }
  function exportDocument(rows, observation) {
    const numberOrNull = (number) => Number.isSafeInteger(number) && number > 0 ? number : null;
    const sourceSlots = observation.sources.map(({ source, kind, receivedAt }) => ({
      slot: Number(source), kind: kind === "sonarr" ? "series" : "movie",
      receivedAt: receivedAt instanceof Date ? receivedAt.toISOString() : null,
    }));
    return {
      format: "arrpilot-private-library-v1",
      partial: sourceSlots.some(({ receivedAt }) => receivedAt === null),
      sources: sourceSlots,
      works: rows.map((copies) => {
        const first = copies[0];
        const kind = first.kind === "sonarr" ? "series" : "movie";
        return {
          kind, title: first.title, year: numberOrNull(first.year),
          canonicalId: workKeys.has(first) ? numberOrNull(first.canonicalId) : null,
          copies: copies.map((entry) => ({
            sourceSlot: Number(entry.source),
            title: entry.title,
            year: numberOrNull(entry.year),
            monitoring: reportedMonitoring(entry),
            files: reportedFiles(entry),
            episodeFiles: entry.kind === "sonarr" && reportedFiles(entry) !== "unknown" ? entry.reportedEpisodeFiles : null,
            resolution: resolutionOf(entry),
            bytes: entry.kind === "radarr" && reportedFiles(entry) === "reported" ? numberOrNull(entry.reportedFileBytes) : null,
          })),
        };
      }),
    };
  }
  function encodeCsv(document) {
    function cell(value) {
      let text = value === null ? "" : String(value);
      // Spreadsheet importers may ignore spaces or control characters
      // before a formula. Quote every cell and force these cells to text.
      if (/^[\\p{White_Space}\\p{Cc}\\p{Cf}]*[=+@-]/u.test(text) ||
          /^[\\t\\r\\n]/u.test(text)) text = "'" + text;
      return '"' + text.replaceAll('"', '""') + '"';
    }
    const rows = [["type", "work_title", "work_year", "canonical_id", "copy_title",
      "copy_year", "source_slot", "source_received_at", "partial", "monitoring",
      "files", "episode_files", "radarr_resolution", "radarr_bytes"]];
    const times = new Map(document.sources.map(({ slot, receivedAt }) => [slot, receivedAt]));
    for (const work of document.works) for (const copy of work.copies) {
      rows.push([work.kind, work.title, work.year, work.canonicalId, copy.title, copy.year,
        copy.sourceSlot, times.get(copy.sourceSlot) ?? null, document.partial,
        copy.monitoring, copy.files, copy.episodeFiles, copy.resolution, copy.bytes]);
    }
    return "\\uFEFF" + rows.map((row) => row.map(cell).join(",")).join("\\r\\n") + "\\r\\n";
  }
  async function saveExport(format) {
    const observation = exportState;
    const version = viewVersion;
    const { rows } = matchingRows();
    if (!observation || exportBusy || rows.length === 0) return;
    exportBusy = true;
    exportControls(rows.length);
    exportFeedback.textContent = "Vérification de la lecture avant export…";
    try {
      const current = await beforeExport(observation);
      if (!panel.isConnected || version !== viewVersion || observation !== exportState) return;
      if (!current) {
        exportFeedback.textContent = "Export indisponible pour cette lecture.";
        return;
      }
      const data = exportDocument(rows, observation);
      const csv = format === "csv";
      const file = new Blob([csv ? encodeCsv(data) : JSON.stringify(data, null, 2) + "\\n"], {
        type: csv ? "text/csv;charset=utf-8" : "application/json;charset=utf-8",
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "arrpilot-mediatheque." + format;
      document.body.append(link);
      try { link.click(); }
      finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      exportFeedback.textContent = data.works.length + " titre(s) exporté(s).";
    } catch {
      if (version === viewVersion) exportFeedback.textContent = "Export indisponible.";
    } finally {
      exportBusy = false;
      exportControls(matchingRows().rows.length);
    }
  }
  exportCsv.addEventListener("click", () => void saveExport("csv"));
  exportJson.addEventListener("click", () => void saveExport("json"));
  function applyFilters() {
    page = 0;
    viewVersion++;
    exportFeedback.textContent = "";
    renderEntries();
  }
  filter.addEventListener("input", applyFilters);
  yearFilter.addEventListener("change", applyFilters);
  monitoringFilter.addEventListener("change", applyFilters);
  filesFilter.addEventListener("change", applyFilters);
  sourceFilter.addEventListener("change", applyFilters);
  kindFilter.addEventListener("change", applyFilters);
  copiesFilter.addEventListener("change", applyFilters);
  workFilesFilter.addEventListener("change", applyFilters);
  resolutionFilter.addEventListener("change", applyFilters);
  releaseFrom.addEventListener("input", applyFilters);
  releaseTo.addEventListener("input", applyFilters);
  releaseKind.addEventListener("change", applyFilters);
  clearReleases.addEventListener("click", () => {
    releaseFrom.value = releaseTo.value = releaseKind.value = "";
    applyFilters();
  });

  previous.addEventListener("click", () => { if (!previous.disabled) { page--; renderEntries(); } });
  next.addEventListener("click", () => { if (!next.disabled) { page++; renderEntries(); } });
  function show(nextEntries, sources = [], observed = null) {
    viewVersion++;
    exportState = observed;
    exportFeedback.textContent = "";
    entries = nextEntries;
    workKeys = grouped ? privateWorkKeys(entries) : new Map();
    workSizes = new Map();
    for (const key of workKeys.values()) workSizes.set(key, (workSizes.get(key) || 0) + 1);
    kindFilter.value = copiesFilter.value = resolutionFilter.value = workFilesFilter.value = "";
    resolutionLabel.hidden = !entries.some((entry) => entry.kind === "radarr");
    releaseFilters.hidden = resolutionLabel.hidden;
    releaseFilters.open = false;
    releaseFrom.value = releaseTo.value = releaseKind.value = "";

    page = 0;
    filter.value = monitoringFilter.value = filesFilter.value = "";
    sourceFilter.replaceChildren(new Option("Toutes les sources lues", ""));
    for (const { source, label } of sources) sourceFilter.add(new Option(label, source));
    resetYears();
    panel.hidden = entries.length === 0 && !(grouped && sources.length > 0);
    renderEntries();
  }
  return { panel, show, clear: () => show([]) };
}
function privateReadMessage({ state, entries, reason }) {
  if (state === "available") return entries.length === 0
    ? "Catalogue consultable, mais vide."
    : "Catalogue consultable : " + entries.length + " résultat(s).";
  if (state === "unavailable") {
    switch (reason) {
      case "credentials":
        return "Lecture refusée. Vérifie la clé API du brouillon et son approbation locale.";
      case "unexpected-service":
        return "Service non reconnu. Vérifie que le brouillon vise le bon Sonarr ou Radarr et son chemin de base.";
      case "timeout":
        return "La source n’a pas répondu dans le délai. Vérifie qu’elle est joignable depuis ArrPilot, puis réessaie.";
      case "connection-unverified":
        return "Connexion à la source non confirmée. Vérifie que le service tourne, qu’il est joignable depuis ArrPilot et que son certificat est approuvé.";
      case "catalogue-too-large":
        return "Catalogue trop volumineux pour cet essai : limite de 512 titres et 1 Mio par source. Aucun résultat partiel affiché.";
      case "catalogue-unreadable":
        return "Le service a répondu, mais le catalogue n’a pas pu être lu. Vérifie les droits et la version de la source.";
    }
  }
  return {
    "not-approved": "Aucune approbation locale ne correspond à ce brouillon.",
    "draft-changed": "L’adresse, la clé ou le droit a changé. Vérifie le brouillon et son approbation.",
    unavailable: "Source approuvée indisponible. Aucun ancien catalogue affiché.",
    "session-unavailable": "Session non vérifiée. Reconnecte-toi pour relire les sources.",
  }[state] || "Lecture privée indisponible.";
}
function appendPrivateReadTime(target, result) {
  if (result.state !== "available") return;
  const time = document.createElement("time");
  time.dateTime = result.receivedAt.toISOString();
  time.textContent = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "short", timeStyle: "medium",
  }).format(result.receivedAt);
  target.append(" · Reçu le ", time);
}
function makePrivateDestinationPanel(item, group) {
  const panel = document.createElement("details");
  const heading = document.createElement("summary");
  heading.textContent = "Prévisualiser une destination par identifiant";
  const provider = item.kind === "sonarr" ? "tvdb" : "tmdb";
  const note = document.createElement("p");
  note.textContent = "L’identifiant est fourni par toi, pas vérifié chez le fournisseur. Aucun titre ne sera ajouté.";
  const id = document.createElement("input");
  id.type = "number";
  id.min = "1";
  id.max = "2147483647";
  id.step = "1";
  id.required = true;
  const label = document.createElement("label");
  label.append("Identifiant " + provider.toUpperCase() + " ", id);
  const check = document.createElement("button");
  check.type = "button";
  check.textContent = "Vérifier sur cette source";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const options = document.createElement("div");
  let active;
  function reset() {
    active?.abort();
    active = undefined;
    check.disabled = false;
    options.replaceChildren();
    status.textContent = "";
  }
  async function read(candidate, choice) {
    if (active || !panel.isConnected || group?.blocked() || !csrf) return;
    const controller = new AbortController();
    active = controller;
    check.disabled = true;
    options.replaceChildren();
    status.textContent = "Vérification en cours…";
    const current = () => active === controller && panel.isConnected;
    try {
      const response = await fetch("${privateArrDraftDestinationPath}", {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({source: item.id, kind: item.kind, candidate, ...(choice ? { choice } : {})}),
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        group?.sessionUnavailable();
        status.textContent = "Session privée indisponible.";
        return;
      }
      const result = response.ok ? await response.json() : null;
      if (!current() || group?.blocked()) return;
      if (result?.source !== item.id || result?.kind !== item.kind ||
          result?.candidate?.id !== candidate.id || result?.candidate?.service !== provider) {
        status.textContent = "Aperçu indisponible pour cette source.";
      } else if (result.state === "blocked") {
        status.textContent = result.registration?.state === "existing"
          ? "Ce titre existe déjà sur cette source."
          : "Impossible de confirmer que ce titre est absent sur cette source.";
      } else if (result.state === "selection-changed") {
        status.textContent = "La sélection ou la source a changé. Relance la vérification.";
      } else if (result.state === "preview") {
        const d = result.destination;
        status.textContent = d?.state === "confirmed"
          ? "Destination confirmée : " + d.profile.value.name + " · " + d.folder.value.path + ". Aucun ajout effectué."
          : "Le profil ou le dossier n’est plus confirmé. Relance la vérification.";
      } else if (result.state === "references" && typeof result.proof === "string") {
        const profiles = result.references?.profiles?.rows;
        const folders = result.references?.folders?.rows;
        if (!Array.isArray(profiles) || !profiles.length || !Array.isArray(folders) || !folders.length) {
          status.textContent = "Aucun profil ou dossier utilisable n’a été observé.";
          return;
        }
        const profile = document.createElement("select"), folder = document.createElement("select");
        profile.add(new Option("Choisir un profil", ""));
        folder.add(new Option("Choisir un dossier", ""));
        profiles.forEach((value, i) => profile.add(new Option(value.name, String(i))));
        folders.forEach((value, i) => folder.add(new Option(value.path, String(i))));
        const profileLabel = document.createElement("label"), folderLabel = document.createElement("label");
        profileLabel.append("Profil ", profile);
        folderLabel.append("Dossier ", folder);
        const confirm = document.createElement("button");
        confirm.type = "button";
        confirm.textContent = "Voir la destination";
        function sync() { confirm.disabled = !profile.value || !folder.value; }
        profile.addEventListener("change", sync);
        folder.addEventListener("change", sync);
        sync();
        confirm.addEventListener("click", () => {
          if (!confirm.disabled) void read(candidate, {
            proof: result.proof,
            profile: profiles[Number(profile.value)],
            folder: folders[Number(folder.value)],
          });
        });
        status.textContent = "Aucun exemplaire de cet identifiant observé sur cette source.";
        options.append(profileLabel, " ", folderLabel, " ", confirm);
      } else status.textContent = "Aperçu indisponible.";
    } catch {
      if (current()) status.textContent = "Aperçu indisponible.";
    } finally {
      if (active === controller) {
        active = undefined;
        check.disabled = false;
      }
    }
  }
  id.addEventListener("input", reset);
  panel.addEventListener("toggle", () => { if (!panel.open) reset(); });
  check.addEventListener("click", () => {
    if (!id.checkValidity()) {
      status.textContent = "Saisis un identifiant entier valide.";
      return;
    }
    void read({ service: provider, id: id.valueAsNumber });
  });
  panel.append(heading, note, label, " ", check, status, options);
  return panel;
}
function attachPrivateSonarrCalendar(row, item) {
  const locale = fixtureLocale();
  const copy = ${JSON.stringify(sonarrCalendarCopy)}[locale];
  const section = document.createElement("details");
  section.setAttribute("aria-label", copy.title + " : " + item.name);
  const title = document.createElement("summary");
  title.textContent = copy.title;
  const note = document.createElement("p");
  note.textContent = copy.note;
  const form = document.createElement("form");
  const field = (name, type) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = type;
    if (type === "date") input.required = true;
    label.append(input, " " + name);
    form.append(label, " ");
    return input;
  };
  const from = field(copy.from, "date");
  const to = field(copy.to, "date");
  const include = field(copy.unmonitored, "checkbox");
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.textContent = copy.read;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const results = document.createElement("ul");
  form.append(submit);
  section.append(title, note, form, status, results);
  row.append(section);
  let current = null;
  let expiration;
  function clear() {
    current?.abort();
    current = null;
    clearTimeout(expiration);
    submit.disabled = false;
    status.textContent = "";
    results.replaceChildren();
  }
  form.addEventListener("input", clear);
  section.addEventListener("toggle", () => { if (!section.open) clear(); });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!csrf || !row.isConnected || submit.disabled) return;
    clear();
    const window = { from: from.value, to: to.value, includeUnmonitored: include.checked };
    const start = Date.parse(window.from), end = Date.parse(window.to);
    if (!/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(window.from) ||
        !/^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$/.test(window.to) ||
        !Number.isFinite(start) || !Number.isFinite(end) || end < start ||
        end - start >= ${maxPrivateSonarrCalendarDays} * 86_400_000) {
      status.textContent = copy.invalid;
      return;
    }
    const stop = new AbortController();
    current = stop;
    submit.disabled = true;
    status.textContent = copy.reading;
    const valid = () => current === stop && row.isConnected && section.open;
    try {
      const response = await fetch("${privateArrDraftSonarrCalendarPath}", {
        method: "POST", cache: "no-store", signal: stop.signal,
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({ draftId: item.id, window }),
      });
      if (!valid()) return;
      if (response.status === 401 || response.status === 403) {
        status.textContent = copy.denied;
        return;
      }
      if (!response.ok) throw new Error("unavailable");
      const data = await response.json();
      if (!valid()) return;
      if (data.state === "not-approved" || data.state === "draft-changed") {
        status.textContent = copy.denied;
        return;
      }
      if (data.state !== "available" || !Array.isArray(data.rows) ||
          data.rows.length > ${maxPrivateSonarrCalendarRows}) throw new Error("unavailable");
      const lines = document.createDocumentFragment();
      const formatter = new Intl.DateTimeFormat(locale, {
        dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
      });
      for (const episode of data.rows) {
        const entry = document.createElement("li");
        const time = document.createElement("time");
        time.dateTime = episode.airDateUtc;
        time.textContent = formatter.format(new Date(episode.airDateUtc)) + " UTC";
        entry.append(time, " · " + episode.seriesTitle + " · S" + episode.seasonNumber +
          " E" + episode.episodeNumber + (episode.episodeTitle ? " · " + episode.episodeTitle : ""));
        lines.append(entry);
      }
      results.replaceChildren(lines);
      status.textContent = data.rows.length ? copy.count + data.rows.length : copy.empty;
      expiration = setTimeout(clear, 5 * 60_000);
    } catch {
      if (valid()) status.textContent = copy.unavailable;
    } finally {
      if (current === stop) {
        submit.disabled = false;
        current = null;
      }
    }
  });
}
// Shared source-statistics projection. Return text only after checking coverage;
// never interpret an absent declaration as zero or a native string as markup.
function libraryDetailStatisticsLines(r,l){
  const valid=(n,max=r.titles)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
  const rt=r.runtime, bands=${JSON.stringify(runtimeBands)};
  if(!rt||rt.basis!=="source-declared-title-runtime-minutes"||!valid(rt.unknownTitles)||!Array.isArray(rt.buckets)||rt.buckets.length!==bands.length||rt.buckets.some((b,i)=>!b||b.band!==bands[i]||!valid(b.count))||rt.buckets.reduce((n,b)=>n+b.count,rt.unknownTitles)!==r.titles)return null;
  const lines=[l("Durée déclarée (minutes) : ","Declared runtime (minutes): ")+rt.buckets.map(b=>b.band+" : "+b.count).join(" · ")+l(" · inconnue : "," · unknown: ")+rt.unknownTitles];
  if(r.kind==="radarr"){
    const t=r.technical, n=r.files.reported, languages=v=>typeof v==="string"&&/^(?!(?:und|mul|zxx|mis)(?:-|$))[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?$/.test(v);
    if(!t||t.basis!=="reported-movie-file-memberships-not-physical-or-track-counts")return null;
    for(const [m,title,values,maxValues,maxMemberships,canOmit] of [
      [t.videoCodecs,l("Codecs vidéo","Video codecs"),${JSON.stringify(videoCodecs)},${videoCodecs.length},1,false],
      [t.dynamicRanges,l("Plages dynamiques","Dynamic ranges"),${JSON.stringify(dynamicRanges)},${dynamicRanges.length},1,false],
      [t.audioCodecs,l("Codecs audio","Audio codecs"),${JSON.stringify(audioCodecs)},${audioCodecs.length},16,false],
      [t.audioLanguages,l("Langues audio","Audio languages"),null,${maxLanguageBuckets},16,true],
      [t.subtitleLanguages,l("Langues des sous-titres","Subtitle languages"),null,${maxLanguageBuckets},32,true]]){
      if(!m||![m.taggedFiles,m.emptyFiles,m.unknownFiles,m.partialFiles].every(v=>valid(v,n))||m.taggedFiles+m.emptyFiles+m.unknownFiles!==n||m.partialFiles>m.taggedFiles||!valid(m.omittedMemberships,n*32)||(!canOmit&&m.omittedMemberships!==0)||!Array.isArray(m.buckets)||m.buckets.length>maxValues||(m.omittedMemberships>0&&m.buckets.length!==maxValues)||m.buckets.some(b=>!b||!(values?values.includes(b.value):languages(b.value))||!valid(b.count,m.taggedFiles)||b.count<1)||new Set(m.buckets.map(b=>b.value)).size!==m.buckets.length||(maxMemberships===1&&(m.partialFiles!==0||m.emptyFiles!==0)))return null;
      const memberships=m.buckets.reduce((sum,b)=>sum+b.count,m.omittedMemberships);
      if(memberships<m.taggedFiles||memberships>m.taggedFiles*maxMemberships)return null;
      lines.push(title+l(" (fichiers avec déclaration, plusieurs valeurs possibles) : "," (files with declaration, multiple values possible): ")+m.buckets.map(b=>b.value+" : "+b.count).join(" · ")+l(" · renseignés : "," · tagged: ")+m.taggedFiles+"/"+n+l(" · sans piste déclarée : "," · explicitly empty: ")+m.emptyFiles+l(" · inconnus : "," · unknown: ")+m.unknownFiles+l(" · partiellement renseignés : "," · partial: ")+m.partialFiles+l(" · autres appartenances : "," · other memberships: ")+m.omittedMemberships);
    }
    const quality=r.quality,signs=quality?.scoreSigns;
    if(!quality||quality.basis!=="source-local-reported-movie-file-quality-not-cross-profile"||!signs||![signs.negative,signs.zero,signs.positive,signs.unknown].every(v=>valid(v,n))||signs.negative+signs.zero+signs.positive+signs.unknown!==n)return null;
    for(const [m,title,max] of [[quality.qualityIds,l("Qualités déclarées (ID local)","Declared qualities (local ID)"),1],[quality.customFormatIds,l("Formats personnalisés (ID local)","Custom formats (local ID)"),64]]){
      if(!m||![m.taggedFiles,m.emptyFiles,m.unknownFiles].every(v=>valid(v,n))||m.taggedFiles+m.emptyFiles+m.unknownFiles!==n||!valid(m.omittedMemberships,n*64)||!Array.isArray(m.buckets)||m.buckets.length>64||(m.omittedMemberships>0&&m.buckets.length!==64)||m.buckets.some(b=>!b||!valid(b.id,2147483647)||b.id===0||!valid(b.count,m.taggedFiles)||b.count===0)||new Set(m.buckets.map(b=>b.id)).size!==m.buckets.length||(max===1&&m.emptyFiles!==0))return null;
      const total=m.buckets.reduce((sum,b)=>sum+b.count,m.omittedMemberships);if(total<m.taggedFiles||total>m.taggedFiles*max)return null;
      lines.push(title+" : "+m.buckets.map(b=>b.id+" : "+b.count).join(" · ")+l(" · renseignés : "," · tagged: ")+m.taggedFiles+"/"+n+l(" · explicitement vides : "," · explicitly empty: ")+m.emptyFiles+l(" · inconnus : "," · unknown: ")+m.unknownFiles+l(" · autres appartenances : "," · other memberships: ")+m.omittedMemberships);
    }
    lines.push(l("Scores de formats déclarés : négatifs ","Declared format scores: negative ")+signs.negative+l(" · nuls "," · zero ")+signs.zero+l(" · positifs "," · positive ")+signs.positive+l(" · inconnus "," · unknown ")+signs.unknown+l(". Non comparables entre profils.",". Not comparable across profiles."));
  }else if(r.kind==="sonarr"){
    const s=r.seriesStructure,c=s?.declaredCoverage,seasons=s?.seasonDeclarations,episodes=s?.episodeDeclarations;
    const declared=(x,max)=>x&&valid(x.knownSeries)&&valid(x.unknownSeries)&&x.knownSeries+x.unknownSeries===r.titles&&(x.knownSeries===0?x.declaredCount===(r.titles>0?null:"0"):typeof x.declaredCount==="string"&&/^(0|[1-9][0-9]{0,20})$/.test(x.declaredCount)&&BigInt(x.declaredCount)<=BigInt(x.knownSeries)*BigInt(max));
    if(!s||s.basis!=="source-declared-series-structure-not-unique-or-physical"||!declared(seasons,512)||!declared(episodes,2147483647)||!valid(seasons.seriesWithSpecials,seasons.knownSeries)||(seasons.declaredCount===null?seasons.seriesWithSpecials!==0:BigInt(seasons.declaredCount)<BigInt(seasons.seriesWithSpecials))||!c||![c.equal,c.below,c.empty,c.unknown].every(v=>valid(v))||c.equal+c.below+c.empty+c.unknown!==r.titles||c.equal+c.below+c.empty>Math.min(episodes.knownSeries,r.files.reported+r.files.none))return null;
    const subtotal=(x)=> (x.declaredCount??l("Inconnu","Unknown"))+l(" · séries renseignées : "," · known series: ")+x.knownSeries+"/"+r.titles;
    lines.push(l("Saisons déclarées (sous-total par exemplaire) : ","Declared seasons (copy subtotal): ")+subtotal(seasons)+l(" · séries avec saison spéciale : "," · series with specials: ")+seasons.seriesWithSpecials);
    lines.push(l("Épisodes déclarés (sous-total par exemplaire) : ","Declared episodes (copy subtotal): ")+subtotal(episodes));
    lines.push(l("Comparaison des comptes déclarés : égaux ","Declared count comparison: equal ")+c.equal+l(" · inférieurs "," · below ")+c.below+l(" · total nul "," · empty ")+c.empty+l(" · inconnus "," · unknown ")+c.unknown+l(". Ne prouve pas la complétude physique.",". Does not verify physical completeness."));
  }else return null;
  return lines;
}
function makePrivateRadarrPagePanel(row, item, group, onMediaEvidence, fetchRead=fetch) {
  const panel = document.createElement("details");
  const french = fixtureLocale() === "fr";
  const label = (fr, en) => french ? fr : en;
  const summary = document.createElement("summary");
  summary.textContent = label("Parcourir le catalogue Radarr", "Browse Radarr catalogue");
  const form = document.createElement("form");
  const field = document.createElement("label");
  const filter = document.createElement("input");
  filter.type = "search";
  filter.maxLength = 100;
  field.append(label("Titre ou identifiant TMDB ", "Title or TMDB ID "), filter);
  function numberField(fr, en, max) {
    const field = document.createElement("label");
    const input = document.createElement("input");
    input.type = "number";
    input.min = "1";
    input.max = String(max);
    input.step = "1";
    field.append(label(fr, en) + " ", input);
    return { field, input };
  }
  function selectField(fr, en, options) {
    const field = document.createElement("label");
    const input = document.createElement("select");
    for (const [value, frText, enText] of options) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label(frText, enText);
      input.append(option);
    }
    field.append(label(fr, en) + " ", input);
    return { field, input };
  }
  const year = numberField("Année", "Year", 9999);
  const monitoring = selectField("Suivi", "Monitoring", [
    ["", "Tous les films", "All movies"],
    ["monitored", "Suivis", "Monitored"],
    ["unmonitored", "Non suivis", "Unmonitored"],
  ]);
  const file = selectField("État du fichier", "File status", [
    ["", "Tous les états", "All states"],
    ["reported", "Fichier signalé", "File reported"],
    ["none", "Aucun fichier signalé", "No file reported"],
    ["unknown", "État inconnu", "Unknown status"],
  ]);
  const resolution = selectField("Résolution du fichier", "File resolution", [
    ["", "Toutes les résolutions", "All resolutions"],
    ...[480, 576, 720, 1080, 2160].map((n) => [String(n), n + "p", n + "p"]),
    ["unknown", "Fichier signalé, résolution inconnue", "File reported, resolution unknown"],
  ]);
  function dateField(fr, en) {
    const field = document.createElement("label");
    const input = document.createElement("input");
    input.type = "date";
    input.min = "0001-01-01";
    input.max = "9999-12-31";
    field.append(label(fr, en), " ", input);
    return { field, input };
  }
  const from = dateField("Début de période", "Period start");
  const to = dateField("Fin de période", "Period end");
  const release = selectField("Type de sortie", "Release type", [
    ["", "Toutes les sorties", "All releases"],
    ["theatricalOn", "Cinéma", "Theatrical"],
    ["digitalOn", "Numérique", "Digital"],
    ["physicalOn", "Disque", "Physical"],
  ]);
  const releaseLabels = {
    theatricalOn: label("Cinéma", "Theatrical"),
    digitalOn: label("Numérique", "Digital"),
    physicalOn: label("Disque", "Physical"),
  };
  const statisticsLabel = document.createElement("label");
  const statisticsInput = document.createElement("input");
  statisticsInput.type = "checkbox";
  statisticsLabel.append(statisticsInput, " ", label("Statistiques des résultats", "Result statistics"));
  const statisticsPanel = document.createElement("details");
  statisticsPanel.hidden = true;
  const statisticsHeading = document.createElement("summary");
  statisticsHeading.textContent = label("Statistiques de cette source", "Statistics for this source");
  const statisticsContent = document.createElement("div");
  statisticsPanel.append(statisticsHeading, statisticsContent);
  function showStatistics(data, total, fileCounts) {
    if (!data || data.kind !== "radarr" || data.scope !== "filtered-source-copies" ||
        data.source !== item.id || data.titles !== total || !fileCounts ||
        !data.monitoring || !data.years || !data.resolution || !data.storage ||
        typeof data.observedAt !== "string" ||
        !Number.isFinite(Date.parse(data.observedAt))) return false;
    const validCount = (n) => Number.isSafeInteger(n) && n >= 0 && n <= total;
    const validCounts = (values, target) => values.every(validCount) &&
      values.reduce((sum, n) => sum + n, 0) === target;
    const { monitored, unmonitored } = data.monitoring;
    const { buckets: years, unknown: unknownYear, omittedTitles } = data.years;
    const { buckets: resolutions, unknownReportedFiles: unknownResolution } = data.resolution;
    const { knownReportedFiles, unknownReportedFiles, declaredBytes, basis } = data.storage;
    const genre=data.genres;
    if(!genre || genre.basis!=="multiple-genre-memberships-closed-vocabulary" || !validCounts([genre.taggedTitles,genre.emptyTitles,genre.unknownTitles],total)||!Array.isArray(genre.buckets)||genre.buckets.length>${libraryGenreKeys.length}||new Set(genre.buckets.map(b=>b.genre)).size!==genre.buckets.length||genre.buckets.some(b=>!${JSON.stringify(libraryGenreKeys)}.includes(b.genre)||!validCount(b.count)||b.count<1||b.count>genre.taggedTitles)||genre.buckets.reduce((n,b)=>n+b.count,0)<genre.taggedTitles)return false;
    const nFiles = fileCounts.reported;
    if (!validCount(nFiles) ||
        !validCounts([monitored, unmonitored], total) ||
        !data.files || ["reported", "none", "unknown"].some((key) => data.files[key] !== fileCounts[key]) ||
        !Array.isArray(years) || years.length > 128 ||
        years.some((row) => !row || !Number.isSafeInteger(row.year) || row.year < 1800 || row.year > 9999) ||
        new Set(years.map((row) => row.year)).size !== years.length ||
        !validCounts([...years.map((row) => row.count), unknownYear, omittedTitles], total) ||
        !Array.isArray(resolutions) || resolutions.length !== 5 ||
        resolutions.some((row) => !row || ![480,576,720,1080,2160].includes(row.resolution)) ||
        new Set(resolutions.map((row) => row.resolution)).size !== 5 ||
        !validCounts([...resolutions.map((row) => row.count), unknownResolution], nFiles) ||
        !validCounts([knownReportedFiles, unknownReportedFiles], nFiles) ||
        basis !== "source-declared-not-physical-or-deduplicated" ||
        (declaredBytes === null ? knownReportedFiles !== 0 || nFiles === 0 :
          typeof declaredBytes !== "string" || !/^(0|[1-9][0-9]{0,20})$/.test(declaredBytes) ||
          (knownReportedFiles === 0 && declaredBytes !== "0"))) return false;
    const detailLines=libraryDetailStatisticsLines(data,label);if(!detailLines)return false;
    const append = (value) => {
      const row = document.createElement("p"); row.textContent = value; statisticsContent.append(row);
    };
    append(label("Film(s) suivis : ", "Monitored movies: ") + monitored +
      label(" · non suivis : ", " · unmonitored: ") + unmonitored);
    append(label("Résolutions des fichiers signalés : ", "Reported file resolutions: ") +
      resolutions.map((row) => row.resolution + "p : " + row.count).join(" · ") +
      label(" · inconnues : ", " · unknown: ") + unknownResolution);
    const exactBytes = declaredBytes === null ? label("inconnue", "unknown") :
      new Intl.NumberFormat(fixtureLocale() === "fr" ? "fr-FR" : "en-GB").format(BigInt(declaredBytes)) +
      label(" octets", " bytes");
    append(label("Taille déclarée (sous-total connu) : ", "Declared size (known subtotal): ") + exactBytes +
      label(" · fichiers avec taille : ", " · files with known size: ") + knownReportedFiles +
      label(" · taille inconnue : ", " · unknown size: ") + unknownReportedFiles);
    append(label("Valeurs par source, uniquement pour les films filtrés. Ni occupation physique du disque, ni déduplication des volumes ou hardlinks.",
      "Per-source values for filtered movies only. Neither physical disk usage nor deduplicated volumes or hardlinks."));
    append(label("Genres (plusieurs par titre) : ","Genres (multiple per title): ")+genre.buckets.map(b=>b.genre+" : "+b.count).join(" · ")+label(" · titres avec genres : "," · tagged titles: ")+genre.taggedTitles+label(" · aucun genre déclaré : "," · empty: ")+genre.emptyTitles+label(" · inconnus : "," · unknown: ")+genre.unknownTitles);
    append(label("Années : ", "Years: ") +
      years.map((row) => row.year + " : " + row.count).join(" · ") +
      label(" · inconnues : ", " · unknown: ") + unknownYear +
      label(" · autres années non affichées : ", " · other years not shown: ") + omittedTitles);
    append(label("Lecture reçue : ", "Observation received: ") +
      new Date(data.observedAt).toLocaleString(fixtureLocale() === "fr" ? "fr-FR" : "en-GB"));
    for(const line of detailLines)append(line);
    statisticsPanel.hidden = false;
    statisticsPanel.open = true;
    return true;
  }
  const search = document.createElement("button");
  search.type = "submit";
  search.textContent = label("Rechercher", "Search");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const fileSummary = document.createElement("p");
  fileSummary.setAttribute("role", "status");
  const releaseSummary = document.createElement("p");
  releaseSummary.setAttribute("role", "status");
  const list = document.createElement("ul");
  function showReleaseSummary(counts, total) {
    if (!counts) return;
    const { considered, outside, missing } = counts;
    if ([considered, outside, missing].some((n) => !Number.isSafeInteger(n) || n < 0 || n > 10000) ||
        total + outside + missing !== considered) return;
    releaseSummary.textContent =
      label("Pour cette période : ", "For this period: ") +
      total + label(" dans la période · ", " within range · ") +
      outside + label(" hors période · ", " outside range · ") +
      missing + label(" sans date de sortie connue", " with unknown release date");
  }
  function fileLabel(state) {
    if (state === "reported") return label("Fichier signalé par Radarr", "File reported by Radarr");
    if (state === "none") return label("Aucun fichier signalé par Radarr", "No file reported by Radarr");
    return label("État du fichier inconnu", "Unknown file status");
  }
  function showFileSummary(counts, total) {
    if (!counts || total === 0) return;
    const values = [counts.reported, counts.none, counts.unknown];
    if (values.some((count) => !Number.isSafeInteger(count) || count < 0 || count > total) ||
        values.reduce((sum, count) => sum + count, 0) !== total) return;
    fileSummary.textContent =
      label("Fichiers pour l’ensemble des résultats : signalés ", "Files across all results: reported ") +
      values[0] + label(" · non signalés ", " · not reported ") +
      values[1] + label(" · état inconnu ", " · unknown ") + values[2];
  }
  const previous = document.createElement("button");
  previous.type = "button";
  previous.textContent = label("Page précédente", "Previous page");
  const next = document.createElement("button");
  next.type = "button";
  next.textContent = label("Page suivante", "Next page");
  const jumpForm = document.createElement("form");
  const target = numberField("Numéro de page", "Page number", 1);
  target.input.required = true;
  const jump = document.createElement("button");
  jump.type = "submit";
  jump.textContent = label("Aller à la page", "Go to page");
  let pages = 0;
  let active;
  let expiration;
  let page = 1;
  let nextPage = null;
  function reset() {
    active?.abort();
    active = undefined;
    clearTimeout(expiration);
    list.replaceChildren();
    fileSummary.textContent = "";
    releaseSummary.textContent = "";
    statisticsContent.replaceChildren();
    statisticsPanel.hidden = true;
    statisticsPanel.open = false;
    previous.disabled = next.disabled = true;
    target.input.disabled = jump.disabled = true;
    target.input.value = "";
    target.input.max = "1";
    pages = 0;
    search.disabled = false;
    page = 1;
    nextPage = null;
    status.textContent = "";
  }
  async function load(requestedPage) {
    if (!csrf || !row.isConnected || group?.blocked() || !panel.open || !form.checkValidity()) return;
    reset();
    const hasPeriod = Boolean(from.input.value || to.input.value || release.input.value);
    const start = from.input.valueAsNumber, end = to.input.valueAsNumber;
    if (hasPeriod && (!Number.isFinite(start) || !Number.isFinite(end) ||
        start > end || end - start >= 366 * 86400000)) {
      status.textContent = label(
        "Choisis une période chronologique de 1 à 366 jours.",
        "Choose an ordered period of 1 to 366 days.",
      );
      return;
    }
    const controller = new AbortController();
    active = controller;
    search.disabled = true;
    const current = () => active === controller && row.isConnected &&
      !group?.blocked() && panel.open && !controller.signal.aborted;
    status.textContent = label("Chargement…", "Loading…");
    const unavailable = () => {
      if (current()) status.textContent = label("Catalogue indisponible.", "Catalogue unavailable.");
    };
    try {
      const title = filter.value.trim();
      const response = await fetchRead("${privateWebRadarrPagePath}", {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({
          source: item.id,
          page: requestedPage,
          ...(statisticsInput.checked ? {includeStatistics: true} : {}),
          ...(title ? {title} : {}),
          ...(year.input.value ? {year: year.input.valueAsNumber} : {}),
          ...(monitoring.input.value ? {monitoring: monitoring.input.value} : {}),
          ...(file.input.value ? {fileState: file.input.value} : {}),
          ...(resolution.input.value ? {resolution: resolution.input.value === "unknown"
            ? "unknown" : Number(resolution.input.value)} : {}),
          ...(hasPeriod ? {releaseWindow: {
            from: from.input.value, to: to.input.value,
            ...(release.input.value ? {kind: release.input.value} : {}),
          }} : {}),
        }),
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        group?.sessionUnavailable();
        reset();
        status.textContent = label("Accès à vérifier de nouveau.", "Check access again.");
        return;
      }
      if (!response.ok) return unavailable();
      const data = await response.json();
      if (!current()) return;
      if (data.state !== "observed" || data.kind !== "radarr" ||
          data.page !== requestedPage || !Number.isSafeInteger(data.totalMatches) ||
          data.totalMatches < 0 ||
          !Array.isArray(data.rows) || data.rows.length > 20 ||
          (data.nextPage !== null && data.nextPage !== requestedPage + 1)) return unavailable();
      page = data.page;
      nextPage = data.nextPage;
      status.textContent = data.totalMatches === 0
        ? label("Aucun film ne correspond.", "No matching films.")
        : label("Page ", "Page ") + page + " · " + data.totalMatches + label(" films", " films");
      showFileSummary(data.fileCounts, data.totalMatches);
      if (statisticsInput.checked && !showStatistics(data.statistics, data.totalMatches, data.fileCounts)) {
        statisticsContent.textContent = label("Statistiques indisponibles pour cette lecture.", "Statistics unavailable for this read.");
        statisticsPanel.hidden = false; statisticsPanel.open = true;
      }
      if (hasPeriod) showReleaseSummary(data.releaseCoverage, data.totalMatches);
      for (const film of data.rows) {
        const li = document.createElement("li");
        const title = document.createElement("span");
        const fileStatus = document.createElement("small");
        title.textContent = film.title + (film.year > 0 ? " (" + film.year + ")" : "");
        fileStatus.textContent = fileLabel(film.files);
        li.append(title, " · ", fileStatus);
        if(Number.isSafeInteger(film.nativeId)&&film.nativeId>0&&film.nativeId<=2147483647){
          li.append(" · "+label("Identifiant natif : ","Native ID: ")+film.nativeId);
          if(onMediaEvidence){
            const follow=document.createElement("button");follow.type="button";
            follow.textContent=label("Choisir ce média","Select this media");
            follow.addEventListener("click",()=>onMediaEvidence(film.nativeId));
            li.append(" ",follow);
          }
        }
        if (film.files === "reported") {
          const quality = document.createElement("small");
          quality.textContent = [480, 576, 720, 1080, 2160].includes(film.reportedResolution)
            ? label("Résolution déclarée : ", "Reported resolution: ") + film.reportedResolution + "p"
            : label("Résolution inconnue", "Unknown resolution");
          li.append(" · ", quality);
        }
        for (const [kind, caption] of Object.entries(releaseLabels)) {
          const day = film.releaseDates?.[kind];
          if (typeof day !== "string" || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(day)) continue;
          const time = document.createElement("time");
          time.dateTime = day;
          time.textContent = day;
          li.append(" · " + caption + " : ", time);
        }
        list.append(li);
      }
      pages = Math.ceil(data.totalMatches / 20);
      if (page > pages && pages > 0) {
        status.textContent = label(
          "Le catalogue a changé. Choisis une page entre 1 et ",
          "The catalogue changed. Choose a page between 1 and ",
        ) + pages + ".";
      }
      previous.disabled = page <= 1 || pages === 0;
      next.disabled = nextPage === null;
      if (pages > 1 || page > pages && pages > 0) {
        target.input.max = String(pages);
        target.input.value = String(Math.min(page, pages));
        target.input.disabled = jump.disabled = false;
      }
      expiration = setTimeout(reset, 60_000);
    } catch {
      unavailable();
    } finally {
      if (active === controller) {
        active = undefined;
        search.disabled = false;
      }
    }
  }
  form.addEventListener("submit", (event) => { event.preventDefault(); void load(1); });
  filter.addEventListener("input", reset);
  year.input.addEventListener("input", reset);
  monitoring.input.addEventListener("change", reset);
  file.input.addEventListener("change", reset);
  resolution.input.addEventListener("change", reset);
  from.input.addEventListener("input", reset);
  to.input.addEventListener("input", reset);
  release.input.addEventListener("change", reset);
  statisticsInput.addEventListener("change", reset);
  jumpForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const requested = target.input.valueAsNumber;
    if (Number.isSafeInteger(requested) && requested >= 1 && requested <= pages) void load(requested);
  });
  panel.addEventListener("toggle", () => { if (!panel.open) reset(); });
  previous.addEventListener("click", () => {
    if (page > 1 && pages > 0) void load(Math.min(page - 1, pages));
  });
  next.addEventListener("click", () => { if (nextPage !== null) void load(nextPage); });
  form.append(field, " ", year.field, " ", monitoring.field, " ", file.field,
    " ", resolution.field, " ", from.field, " ", to.field, " ", release.field, " ", statisticsLabel, " ", search);
  jumpForm.append(target.field, " ", jump);
  panel.append(summary, form, status, fileSummary, releaseSummary, statisticsPanel, list, previous, " ", next, jumpForm);
  reset();
  return { panel, reset, show: () => { panel.open = true; search.focus(); } };
}
function privateQueueStateLabels(label) {
  return {
    queued:label("En attente","Queued"),delayed:label("Délai signalé","Delay reported"),downloading:label("Téléchargement signalé","Downloading reported"),
    paused:label("En pause signalée","Paused reported"),"import-blocked":label("Importation bloquée signalée","Import blocked reported"),
    "import-pending":label("Importation en attente","Import pending"),importing:label("Importation signalée","Importing reported"),
    "import-reported":label("Importation signalée terminée","Import reported complete"),
    "transfer-reported-complete":label("Transfert signalé terminé","Transfer reported complete"),
    "failure-pending":label("Échec en attente signalé","Failure pending reported"),failure:label("Échec signalé","Failure reported"),
    ignored:label("Téléchargement ignoré signalé","Download ignored reported"),
    "client-unavailable":label("Client indisponible signalé","Client unavailable reported"),
    warning:label("Avertissement signalé","Warning reported"),fallback:label("Repli signalé","Fallback reported"),
    unknown:label("État inconnu","Unknown state"),
  };
}
function privateHistoryEventLabels(label) {
  return {
    "grab-recorded":label("Demande de téléchargement enregistrée","Grab recorded"),
    "import-recorded":label("Importation enregistrée","Import recorded"),
    "failure-recorded":label("Échec enregistré","Failure recorded"),
    "ignored-recorded":label("Téléchargement ignoré signalé","Download ignored recorded"),
    "file-removal-recorded":label("Suppression de fichier enregistrée","File removal recorded"),
    "file-rename-recorded":label("Renommage enregistré","Rename recorded"),
    "folder-import-recorded":label("Importation de dossier enregistrée","Folder import recorded"),
    unknown:label("Événement inconnu","Unknown event"),
  };
}
function privateNativeBytes(n,label,french){
  if(!Number.isSafeInteger(n)||n<0)return null;
  const number=new Intl.NumberFormat(french?"fr-FR":"en",{maximumFractionDigits:2});
  return n>=1024**3?number.format(n/1024**3)+label(" Gio"," GiB"):n>=1024**2?number.format(n/1024**2)+label(" Mio"," MiB"):number.format(n)+label(" octets"," bytes");
}
function privateNativeUtc(value,french){
  if(typeof value!=="string")return null;
  const date=new Date(value);
  if(!Number.isFinite(date.getTime()))return null;
  const time=document.createElement("time");time.dateTime=date.toISOString();
  time.textContent=new Intl.DateTimeFormat(french?"fr-FR":"en",{dateStyle:"short",timeStyle:"medium",timeZone:"UTC"}).format(date)+" UTC";
  return time;
}
function appendPrivateQueueObservation(li,entry,label,french){
  const names=privateQueueStateLabels(label);
  const title=document.createElement("span");
  title.textContent=typeof entry.label==="string"?entry.label:label("Libellé inconnu","Unknown label");
  const currentState=Object.hasOwn(names,entry.state)?names[entry.state]:names.unknown;
  const progress=Number.isSafeInteger(entry.progress)&&entry.progress>=0&&entry.progress<=100?entry.progress+"%":label("Progression inconnue","Unknown progress");
  li.append(title," · ",currentState," · ",progress);
  const size=privateNativeBytes(entry.sizeBytes,label,french);
  if(size!==null&&entry.sizeBytes>0){
    li.append(" · "+label("Taille déclarée : ","Reported size: ")+size);
    const remaining=privateNativeBytes(entry.remainingBytes,label,french);
    if(remaining!==null&&entry.remainingBytes<=entry.sizeBytes)li.append(" · "+label("Restant : ","Remaining: ")+remaining);
  }
  const telemetry=entry.telemetry;if(!telemetry)return;
  if(telemetry.protocol==="torrent"||telemetry.protocol==="usenet")li.append(" · "+(telemetry.protocol==="torrent"?"Torrent":"Usenet"));
  if([480,576,720,1080,2160].includes(telemetry.reportedResolution))li.append(" · "+label("Résolution déclarée : ","Reported resolution: ")+telemetry.reportedResolution+"p");
  const added=privateNativeUtc(telemetry.addedAt,french);
  if(added)li.append(" · "+label("Ajout déclaré : ","Reported added: "),added);
  const estimate=telemetry.estimateProvenance==="native"?privateNativeUtc(telemetry.estimatedCompletionAt,french):null;
  if(estimate)li.append(" · "+label("Fin estimée par Arr : ","Arr estimated completion: "),estimate);
  else li.append(" · "+label("Fin estimée inconnue","Unknown completion estimate"));
  if(telemetry.attention==="warning"||telemetry.attention==="error")li.append(" · "+(telemetry.attention==="warning"?label("Avertissement natif","Native warning"):label("Erreur native","Native error")));
  if(telemetry.nativeMessageReported===true)li.append(" · "+label("Message disponible dans Arr, non reproduit ici","Message available in Arr, not reproduced here"));
}
function appendPrivatePageSummary(target,data,isQueue,label,french){
  target.textContent="";
  const sum=data.pageSummary;
  const scope=isQueue?"current-page-entries-not-deduplicated":"current-page-events";
  if(!sum||sum.scope!==scope||!Number.isSafeInteger(sum.entries)||sum.entries<0||sum.entries!==data.rows.length)return;
  const counts=isQueue?sum.states:sum.events;
  const names=isQueue?privateQueueStateLabels(label):privateHistoryEventLabels(label);
  if(!counts||typeof counts!=="object")return;
  const parts=[];
  let total=0;
  for(const [key,name] of Object.entries(names)){
    const count=counts[key];
    if(!Number.isSafeInteger(count)||count<0||count>25)return;
    total+=count;if(count)parts.push(name+" : "+count);
  }
  if(total!==sum.entries)return;
  target.textContent=label("Sur cette page uniquement : ","On this page only: ")+sum.entries+
    (isQueue?(sum.entries===1?label(" entrée (non dédupliquée)"," entry (not deduplicated)"):label(" entrées (non dédupliquées)"," entries (not deduplicated)")):
      sum.entries===1?label(" événement"," event"):label(" événements"," events"))+
    (parts.length?" · "+parts.join(" · "):"");
  if(isQueue){
    for(const [count,value,caption] of [[sum.sizeKnownEntries,sum.sizeBytes,label("Volume déclaré","Reported volume")],[sum.remainingKnownEntries,sum.remainingBytes,label("Restant déclaré","Reported remaining")]]){
      if(!Number.isSafeInteger(count)||count<0||count>sum.entries)continue;
      const size=privateNativeBytes(value,label,french);
      target.append(" · "+caption+" : "+(size??label("inconnu","unknown"))+" ("+count+"/"+sum.entries+")");
    }
  }else if(Number.isSafeInteger(sum.datedEntries)&&sum.datedEntries>=0&&sum.datedEntries<=sum.entries){
    const first=privateNativeUtc(sum.earliestOccurredAt,french),last=privateNativeUtc(sum.latestOccurredAt,french);
    target.append(" · "+sum.datedEntries+"/"+sum.entries+label(" événements datés"," dated events"));
    if(first&&last)target.append(" · "+label("Dates observées : ","Observed dates: "),first," — ",last);
  }
}

function privateNativeQueueFilterControls(label,onChange){
  function field(fr,en,choices){
    const wrapper=document.createElement("label"),select=document.createElement("select");
    for(const [value,name] of choices)select.add(new Option(name,value));
    wrapper.append(label(fr,en)," ",select);select.addEventListener("change",onChange);return {wrapper,select};
  }
  const status=field("Statut natif","Native status",[
    ["",label("Tous les statuts","All statuses")],["unknown",label("Inconnu","Unknown")],["queued",label("En attente","Queued")],
    ["delay",label("Délai","Delay")],["downloading",label("Téléchargement","Downloading")],["paused",label("En pause","Paused")],
    ["completed",label("Terminé","Completed")],["failed",label("Échec","Failed")],["warning",label("Avertissement","Warning")],
    ["downloadClientUnavailable",label("Client indisponible","Client unavailable")],["fallback",label("Repli","Fallback")],
  ]);
  const protocol=field("Protocole natif","Native protocol",[["",label("Tous les protocoles","All protocols")],["torrent","Torrent"],["usenet","Usenet"]]);
  return {nodes:[status.wrapper," ",protocol.wrapper],value:()=>{
    const nativeStatus=status.select.value,kind=protocol.select.value;
    return nativeStatus||kind?{...(nativeStatus?{nativeStatus}:{}),...(kind?{protocol:kind}:{})}:undefined;
  }};
}
function privateNativeHistoryFilterControls(label,onChange){
  const wrapper=document.createElement("label"),select=document.createElement("select");
  select.add(new Option(label("Tous les événements","All events"),""));
  for(const [value,name] of Object.entries(privateHistoryEventLabels(label))){
    if(value!=="unknown")select.add(new Option(name,value));
  }
  wrapper.append(label("Type d’événement natif","Native event type")," ",select);
  select.addEventListener("change",onChange);
  return {nodes:[wrapper],value:()=>select.value?{event:select.value}:undefined};
}
function matchesPrivateNativeFilters(data,requested,isQueue){
  const applied=data.appliedFilters;
  return isQueue?applied?.nativeStatus===requested?.nativeStatus&&applied?.protocol===requested?.protocol:
    applied?.event===requested?.event;
}

function makePrivateQueuePairPanel(items, group) {
  const section = document.createElement("section");
  const french = fixtureLocale() === "fr";
  const label = (fr, en) => french ? fr : en;
  section.setAttribute("aria-label", label("Files de téléchargement sélectionnées", "Selected download queues"));
  const heading = document.createElement("h2");
  heading.textContent = section.getAttribute("aria-label");
  const hint = document.createElement("p");
  hint.textContent = label("Choisis deux sources. Le total compte les entrées signalées, pas les transferts uniques. Chaque page est une nouvelle lecture des deux sources. Les filtres sont appliqués par Arr avant pagination.",
    "Select two sources. Totals count reported entries, not unique transfers. Each page is a new read of both sources. Filters are applied by Arr before pagination.");
  function choice(fr, en) {
    const field = document.createElement("label");
    const select = document.createElement("select");
    const empty = document.createElement("option");
    empty.value = ""; empty.textContent = label("Choisir une source", "Select source");
    select.append(empty);
    for (const item of items) {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.name + " (" + (item.kind === "sonarr" ? "Sonarr" : "Radarr") + ")";
      select.append(option);
    }
    field.append(label(fr,en), " ", select);
    return {field, select};
  }
  const first = choice("Première source", "First source");
  const second = choice("Deuxième source", "Second source");
  const filters=privateNativeQueueFilterControls(label,()=>clear());
  const read = document.createElement("button");
  read.type = "button"; read.textContent = label("Lire les deux files", "Read both queues");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  function side(fr, en) {
    const panel = document.createElement("section");
    panel.setAttribute("aria-label", label(fr,en));
    const title = document.createElement("h3"); title.textContent = panel.getAttribute("aria-label");
    const note = document.createElement("p"); note.setAttribute("role", "status");
    const pageSummary = document.createElement("p");
    const rows = document.createElement("ul");
    const previous = document.createElement("button"); previous.type = "button";
    previous.textContent = label("Page précédente", "Previous page");
    const next = document.createElement("button"); next.type = "button";
    next.textContent = label("Page suivante", "Next page");
    panel.append(title,note,pageSummary,rows,previous," ",next);
    return {panel,note,pageSummary,rows,previous,next,page:1, nextPage:null};
  }
  const left = side("File de la première source", "First source queue");
  const right = side("File de la deuxième source", "Second source queue");
  let currentRequest, expiry;
  function valid() { return first.select.value && second.select.value &&
    first.select.value !== second.select.value && !group?.blocked(); }
  function clear() {
    currentRequest?.abort(); currentRequest = undefined; clearTimeout(expiry);
    status.textContent = "";
    for (const slot of [left,right]) {
      slot.page = 1; slot.nextPage = null; slot.note.textContent = slot.pageSummary.textContent = "";
      slot.rows.replaceChildren(); slot.previous.disabled = slot.next.disabled = true;
    }
    read.disabled = !valid();
  }
  function render(slot, observation, expectedPage, selected, requestedFilters) {
    const kind = items.find(({id}) => id === selected)?.kind;
    if (observation?.state !== "observed" || observation.kind !== kind ||
        observation.page !== expectedPage || !matchesPrivateNativeFilters(observation,requestedFilters,true) || !Number.isSafeInteger(observation.totalRecords) ||
        observation.totalRecords < 0 || !Array.isArray(observation.rows) ||
        observation.rows.length > 25 ||
        (observation.nextPage !== null && observation.nextPage !== expectedPage + 1)) {
      slot.note.textContent = label("Source indisponible.", "Source unavailable.");
      return null;
    }
    slot.page = expectedPage; slot.nextPage = observation.nextPage;
    const date = new Date(observation.observedAt);
    slot.note.textContent = label("Page ", "Page ") + expectedPage + " · " +
      observation.totalRecords + label(" entrées signalées", " reported entries");
    if (Number.isFinite(date.getTime())) {
      const time = document.createElement("time");
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat(french ? "fr-FR" : "en", {dateStyle:"short", timeStyle:"medium", timeZone:"UTC"}).format(date) + " UTC";
      slot.note.append(" · ",time);
    }
    if(requestedFilters)slot.note.append(" · "+label("filtré par Arr","filtered by Arr"));
    if (observation.beyondPageLimit) slot.note.append(" · " + label("Limite de 100 pages.", "100-page limit."));
    appendPrivatePageSummary(slot.pageSummary,observation,true,label,french);
    for(const row of observation.rows){
      const li=document.createElement("li");appendPrivateQueueObservation(li,row,label,french);slot.rows.append(li);
    }
    slot.previous.disabled = expectedPage <= 1;
    slot.next.disabled = slot.nextPage === null;
    return observation.totalRecords;
  }
  async function load(firstPage, secondPage) {
    if (!csrf || !section.isConnected || !valid()) return;
    clear(); const request = new AbortController(); currentRequest = request;
    read.disabled = true;
    const firstSource = first.select.value, secondSource = second.select.value, requestedFilters=filters.value();
    status.textContent = label("Lecture en cours…", "Reading…");
    const current = () => currentRequest === request && section.isConnected && !group?.blocked() && !request.signal.aborted;
    const unavailable = () => { if (current()) status.textContent = label("Files indisponibles.", "Queues unavailable."); };
    try {
      const response = await fetch("${privateWebQueuePairPath}", {
        method:"POST", cache:"no-store", signal: request.signal,
        headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},
        body: JSON.stringify({firstSource,secondSource,firstPage,secondPage,...(requestedFilters?{filters:requestedFilters}:{})}),
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        group?.sessionUnavailable(); clear();
        status.textContent = label("Accès à vérifier de nouveau.", "Check access again.");
        return;
      }
      if (!response.ok) return unavailable();
      const data = await response.json();
      if (!current()) return;
      const count = [render(left,data.first,firstPage,firstSource,requestedFilters),render(right,data.second,secondPage,secondSource,requestedFilters)].filter(n => n !== null);
      const total = count.reduce((sum,n) => sum+n,0);
      status.textContent = count.length === 0 ? label("Aucune source lisible.", "No readable source.")
        : count.length + label(" / 2 sources lues · ", " / 2 sources read · ") + total +
          (total === 1 ? label(" entrée signalée (non dédupliquée).", " reported entry (not deduplicated).") : label(" entrées signalées (non dédupliquées).", " reported entries (not deduplicated)."));
      expiry = setTimeout(clear,60000);
    } catch { unavailable(); }
    finally { if (currentRequest === request) { currentRequest = undefined; read.disabled = !valid(); } }
  }
  first.select.addEventListener("change",clear);
  second.select.addEventListener("change",clear);
  read.addEventListener("click",() => void load(1,1));
  left.previous.addEventListener("click",() => void load(Math.max(1,left.page-1),right.page));
  right.previous.addEventListener("click",() => void load(left.page,Math.max(1,right.page-1)));
  left.next.addEventListener("click",() => {if (left.nextPage !== null) void load(left.nextPage,right.page);});
  right.next.addEventListener("click",() => {if (right.nextPage !== null) void load(left.page,right.nextPage);});
  section.append(heading,hint,first.field," ",second.field," ",...filters.nodes," ",read,status,left.panel,right.panel);
  clear();
  return {section,clear};
}

function makePrivateQueuePanel(row, item, group, showHistory, fetchRead=fetch, enableDiagnosis=false) {
  const panel = document.createElement("details");
  const french = fixtureLocale() === "fr";
  const label = (fr, en) => french ? fr : en;
  const summary = document.createElement("summary");
  summary.textContent = label("File de téléchargement", "Download queue");
  const hint = document.createElement("p");
  hint.textContent = label("État signalé par cette source, sans accès au client de téléchargement. Une disparition de la file ne prouve pas une importation. Les filtres natifs s’appliquent avant pagination.",
    "Reported by this source, without access to the download client. Queue disappearance does not prove import. Native filters apply before pagination.");
  const filters=privateNativeQueueFilterControls(label,()=>reset());
  const search = document.createElement("button");
  search.type = "button";
  search.textContent = label("Lire la file", "Read queue");
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const pageSummary = document.createElement("p"), baselineStatus=document.createElement("p"), comparisonStatus=document.createElement("p");
  baselineStatus.setAttribute("aria-label",label("Référence de comparaison","Comparison baseline"));
  comparisonStatus.setAttribute("aria-label",label("Diagnostic de progression","Progress diagnostic"));
  const capture=document.createElement("button"), compare=document.createElement("button"), forget=document.createElement("button");
  capture.type=compare.type=forget.type="button";
  capture.textContent=label("Prendre une référence","Capture baseline");
  compare.textContent=label("Comparer avec la référence","Compare with baseline");
  forget.textContent=label("Oublier la référence","Forget baseline");
  const list = document.createElement("ul");
  const previous = document.createElement("button");
  previous.type = "button";
  previous.textContent = label("Page précédente", "Previous page");
  const next = document.createElement("button");
  next.type = "button";
  next.textContent = label("Page suivante", "Next page");
  let active, expiration, page = 1, nextPage = null, baseline, activeDiagnosis;
  const diagnosisStatus=document.createElement("p"), diagnosisList=document.createElement("ul");
  diagnosisStatus.setAttribute("role","status");diagnosisList.setAttribute("aria-label",label("Constats du transfert","Transfer findings"));
  function clearDiagnosis(){activeDiagnosis?.abort();activeDiagnosis=undefined;diagnosisStatus.textContent="";diagnosisList.replaceChildren();diagnosisStatus.remove();diagnosisList.remove();}
  function showBaseline(){
    const blocked=group?.blocked()??false;
    baselineStatus.textContent=baseline?label("Référence conservée pour cette page : ","Baseline retained for this page: ")+baseline.observedAt+label(" · comparaison manuelle"," · manual comparison"):"";
    capture.disabled=blocked||!!active;compare.disabled=blocked||!!active||!baseline;forget.disabled=blocked||!!active||!baseline;
  }
  function reset(clearBaseline = true) {
    active?.abort();
    active = undefined;clearDiagnosis();
    clearTimeout(expiration);
    list.replaceChildren();
    status.textContent = pageSummary.textContent = comparisonStatus.textContent = "";
    if(clearBaseline)baseline=undefined;
    previous.disabled = next.disabled = true;
    search.disabled = group?.blocked() ?? false;
    page = baseline?.page??1;
    nextPage = null;
    showBaseline();
  }
  function checkComparison(data,mode){
    const proof=data.comparison;
    if(!proof||proof.scope!=="two-observed-queue-pages"||proof.stagnationThresholdSeconds!==7200||typeof proof.observationRef!=="string"||proof.observationRef.length>8192||!/^qobs1[.][A-Za-z0-9_-]{16}[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]{22}$/.test(proof.observationRef)||!Array.isArray(proof.rows))return null;
    if(proof.state!=="compared")return proof.rows.length===0&&proof.baselineObservedAt===null&&proof.intervalMilliseconds===null&&((mode==="capture"&&proof.state==="baseline-captured")||(mode==="compare"&&proof.state==="baseline-unavailable"))?proof:null;
    if(mode!=="compare"||!baseline||proof.baselineObservedAt!==baseline.observedAt||!Number.isSafeInteger(proof.intervalMilliseconds)||proof.intervalMilliseconds<1000||Date.parse(proof.baselineObservedAt)>=Date.parse(data.observedAt)||proof.rows.length!==data.rows.length)return null;
    const byId=new Map(data.rows.map(row=>[row.queueId,row])),seen=new Set();
    const otherStates=new Set(["identity-unknown","identity-ambiguous","not-observed-in-baseline","attempt-uncertain","not-active","size-inconsistent","counter-reset"]);
    if(byId.size!==data.rows.length)return null;
    for(const result of proof.rows){
      const current=byId.get(result?.queueId);if(!current||seen.has(result.queueId))return null;seen.add(result.queueId);
      if(otherStates.has(result.state)){
        if(result.bytesMoved!==null||result.averageBytesPerSecond!==null||result.estimatedRemainingSeconds!==null)return null;
        continue;
      }
      if(current.state!=="downloading"||current.telemetry?.nativeStatus!=="downloading"||current.telemetry?.nativeTrackedState!=="downloading"||current.telemetry?.attention!=="ok"||typeof current.telemetry?.addedAt!=="string"||!Number.isSafeInteger(current.sizeBytes)||!Number.isSafeInteger(current.remainingBytes)||current.remainingBytes<=0||current.remainingBytes>current.sizeBytes)return null;
      if(result.state==="progress-observed"){
        if(!Number.isSafeInteger(result.bytesMoved)||result.bytesMoved<=0||result.bytesMoved>current.sizeBytes-current.remainingBytes)return null;
        const elapsed=BigInt(proof.intervalMilliseconds),delta=BigInt(result.bytesMoved),rate=delta*1000n/elapsed,denominator=delta*1000n,eta=(BigInt(current.remainingBytes)*elapsed+denominator-1n)/denominator,limit=BigInt(Number.MAX_SAFE_INTEGER);
        if(result.averageBytesPerSecond!==(rate>0n&&rate<=limit?Number(rate):null)||result.estimatedRemainingSeconds!==(eta<=limit?Number(eta):null))return null;
      }else if(result.state==="unchanged"||result.state==="possible-stagnation"){
        if(result.bytesMoved!==0||(result.state==="possible-stagnation")!==(proof.intervalMilliseconds>=7200000)||result.averageBytesPerSecond!==null||result.estimatedRemainingSeconds!==null)return null;
      }else return null;
    }
    return proof;
  }
  function showDiagnostic(li,entry){
    const captions={"identity-unknown":label("Identité native inconnue","Unknown native identity"),"identity-ambiguous":label("Identité ambiguë","Ambiguous native identity"),"not-observed-in-baseline":label("Non observé dans la référence","Not observed in baseline"),"attempt-uncertain":label("Tentative incertaine","Uncertain attempt"),"not-active":label("Pas actif aux deux observations","Not active at both observations"),"size-inconsistent":label("Taille incohérente ou inconnue","Inconsistent or unknown size"),"counter-reset":label("Compteur augmenté ou réinitialisé","Counter increased or reset"),"unchanged":label("Aucun progrès net observé","No net progress observed"),"possible-stagnation":label("Risque de stagnation : aucun progrès net aux deux observations séparées d’au moins 2 h","Possible stagnation: no net progress at two observations at least 2 h apart")};
    const line=document.createElement("p");
    if(entry.state==="progress-observed"){
      line.textContent=label("Progression nette observée : ","Observed net progress: ")+privateNativeBytes(entry.bytesMoved,label,french);
      if(entry.averageBytesPerSecond!==null)line.append(" · ",label("Débit moyen estimé : ","Estimated average rate: ")+privateNativeBytes(entry.averageBytesPerSecond,label,french)+"/s");
      if(entry.estimatedRemainingSeconds!==null)line.append(" · ",label("Restant estimé au même débit : ","Estimated remaining at the same rate: ")+entry.estimatedRemainingSeconds+" s");
    }else line.textContent=captions[entry.state];
    li.append(line);
  }
  async function diagnose(anchor,button){
    if(!csrf||!row.isConnected||!panel.open||group?.blocked()||active)return;
    clearDiagnosis();panel.append(diagnosisStatus,diagnosisList);const controller=new AbortController();activeDiagnosis=controller;button.disabled=true;
    const current=()=>activeDiagnosis===controller&&!controller.signal.aborted&&row.isConnected&&button.isConnected&&panel.open&&!group?.blocked();
    diagnosisStatus.textContent=label("Diagnostic du transfert en cours…","Diagnosing transfer…");
    const states=privateQueueStateLabels(label),events=privateHistoryEventLabels(label),recommendations={"none":"","check-arr-queue":label("Vérifier la file dans Arr","Review the queue in Arr"),"check-arr-history":label("Consulter l’historique dans Arr","Review history in Arr"),"check-arr-client":label("Vérifier le client signalé par Arr","Review the client reported by Arr"),"wait-for-observation":label("Attendre une observation","Wait for an observation")};
    const captions={"queue-native-attention":label("Alerte native signalée","Native attention reported"),"queue-message-reported":label("Message natif signalé (détail non exposé)","Native message reported (detail not exposed)"),"queue-progress-unknown":label("Progression inconnue","Progress unknown"),"history-unavailable":label("Historique lié indisponible","Linked history unavailable"),"history-empty":label("Aucun événement lié signalé","No linked event reported"),"history-page-limited":label("Historique : première page limitée","History: bounded first page")};
    try {
      const response=await fetchRead("/local/private-download-diagnostics",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,anchor})});
      if(!current())return;if(response.status===401||response.status===403){group?.sessionUnavailable();clearDiagnosis();status.textContent=label("Accès à vérifier de nouveau.","Check access again.");return;}if(!response.ok)throw Error("unavailable");const d=await response.json();if(!current())return;
      if(d.source!==item.id||d.kind!==item.kind||d.anchor?.page!==anchor.page||d.anchor?.queueId!==anchor.queueId||d.anchor?.filters?.nativeStatus!==anchor.filters?.nativeStatus||d.anchor?.filters?.protocol!==anchor.filters?.protocol||d.basis!=="fresh-queue-anchor-and-exact-native-history-page"||!["observed","partial"].includes(d.evidenceState)||!["linked-page","unavailable"].includes(d.history)||!Array.isArray(d.findings)||!d.findings.length||d.findings.length>16||!Number.isFinite(Date.parse(d.observedAt)))throw Error("unavailable");
      for(const f of d.findings){
        if(!["information","warning","error"].includes(f.severity)||!["reported","derived","unknown"].includes(f.certainty)||!Object.hasOwn(recommendations,f.recommendation))throw Error("unavailable");
        let caption;
        if(f.code==="queue-state"&&Object.hasOwn(states,f.queueState))caption=label("État signalé : ","Reported state: ")+states[f.queueState];
        else if(f.code==="history-event-reported"&&Object.hasOwn(events,f.event)&&Number.isSafeInteger(f.count)&&f.count>=1&&f.count<=25)caption=events[f.event]+" : "+f.count;
        else if(Object.hasOwn(captions,f.code))caption=captions[f.code];
        else throw Error("unavailable");
        const line=document.createElement("li");line.textContent=caption+" · "+({information:label("Information","Information"),warning:label("Avertissement","Warning"),error:label("Erreur","Error")})[f.severity]+" · "+({reported:label("Fait déclaré","Reported fact"),derived:label("Dérivé","Derived"),unknown:label("Inconnu","Unknown")})[f.certainty]+(recommendations[f.recommendation]?" · "+recommendations[f.recommendation]:"");diagnosisList.append(line);
      }
      diagnosisStatus.textContent=label("Transfert n°","Transfer #")+anchor.queueId+" · "+new Date(d.observedAt).toISOString()+" · "+(d.evidenceState==="partial"?label("Preuves partielles","Partial evidence"):label("Observations disponibles","Observations available"))+" · "+label("Ni état final, durée, causalité ni fichier prouvés.","No proven final state, duration, cause or file.");
    } catch {if(current()){diagnosisList.replaceChildren();diagnosisStatus.textContent=label("Diagnostic du transfert indisponible.","Transfer diagnosis unavailable.");}}
    finally{if(activeDiagnosis===controller)activeDiagnosis=undefined;if(button.isConnected)button.disabled=false;}
  }
  async function load(requestedPage, mode="normal") {
    if (!csrf || !row.isConnected || group?.blocked() || !panel.open) return;
    if(mode==="compare"&&(!baseline||baseline.page!==requestedPage))return;
    if(baseline&&baseline.page!==requestedPage)baseline=undefined;
    reset(false);
    const requestedFilters=filters.value();
    const controller = new AbortController();
    active = controller;
    search.disabled = true;showBaseline();
    status.textContent = label("Lecture en cours…", "Reading…");
    const current = () => active === controller && row.isConnected &&
      panel.open && !group?.blocked() && !controller.signal.aborted;
    const unavailable = () => {
      if (current()) status.textContent = label("File indisponible.", "Queue unavailable.");
    };
    try {
      const response = await fetchRead("${privateWebQueuePath}", {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({source: item.id, page: requestedPage,...(requestedFilters?{filters:requestedFilters}:{}),...(mode==="normal"?{}:{comparison:mode==="capture"?{}:{baseline:baseline.reference}})}),
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        group?.sessionUnavailable();
        reset();
        status.textContent = label("Accès à vérifier de nouveau.", "Check access again.");
        return;
      }
      if (!response.ok) return unavailable();
      const data = await response.json();
      if (!current()) return;
      if (data.state !== "observed" || data.kind !== item.kind || data.page !== requestedPage || !matchesPrivateNativeFilters(data,requestedFilters,true) ||
          !Number.isSafeInteger(data.totalRecords) || data.totalRecords < 0 ||
          !Array.isArray(data.rows) || data.rows.length > 25 ||
          (data.nextPage !== null && data.nextPage !== requestedPage + 1)) return unavailable();
      if(mode==="normal"&&data.comparison!==undefined)return unavailable();
      let diagnostics=new Map();
      if(mode!=="normal"){
        const proof=checkComparison(data,mode);
        if(!proof||proof.state==="baseline-unavailable"){
          baseline=undefined;
          comparisonStatus.textContent=label("Référence indisponible ou invalide ; lecture fraîche affichée.","Baseline unavailable or invalid; fresh read shown.");
        }else if(proof.state==="baseline-captured"){
          baseline={reference:proof.observationRef,page:requestedPage,observedAt:data.observedAt};
          comparisonStatus.textContent=label("Référence prise, aucune comparaison pour l’instant.","Baseline captured, no comparison yet.");
        }else{
          diagnostics=new Map(proof.rows.map(entry=>[entry.queueId,entry]));
          comparisonStatus.textContent=label("Deux observations espacées de ","Two observations separated by ")+Math.floor(proof.intervalMilliseconds/1000)+label(" s. Continuité inconnue ; aucun résultat déduit des entrées disparues."," s. Continuity unknown; no outcome inferred for entries no longer shown.");
        }
        showBaseline();
      }
      page = data.page;
      nextPage = data.nextPage;
      status.textContent = data.totalRecords === 0
        ? label("Aucun transfert signalé.", "No transfers reported.")
        : label("Page ", "Page ") + page + " · " + data.totalRecords + label(" entrées signalées", " reported entries");
      const observed = new Date(data.observedAt);
      if (Number.isFinite(observed.getTime())) {
        const time = document.createElement("time");
        time.dateTime = observed.toISOString();
        time.textContent = new Intl.DateTimeFormat(french ? "fr-FR" : "en", {
          dateStyle: "short", timeStyle: "medium", timeZone: "UTC",
        }).format(observed) + " UTC";
        status.append(" · ", time);
      }
      if(requestedFilters)status.append(" · "+label("filtré par Arr","filtered by Arr"));
      if (data.beyondPageLimit) status.append(" · " + label("Au-delà de 100 pages : lecture limitée.", "Beyond 100 pages: bounded read."));
      appendPrivatePageSummary(pageSummary,data,true,label,french);
      for(const entry of data.rows){
        const li=document.createElement("li");appendPrivateQueueObservation(li,entry,label,french);if(diagnostics.has(entry.queueId))showDiagnostic(li,diagnostics.get(entry.queueId));
        if(showHistory&&Number.isSafeInteger(entry.queueId)&&entry.queueId>0&&entry.queueId<=2147483647){
          const detail=document.createElement("button");detail.type="button";detail.textContent=label("Voir l’historique de ce transfert","View transfer history");
          detail.addEventListener("click",()=>showHistory({page:requestedPage,queueId:entry.queueId,...(requestedFilters?{filters:requestedFilters}:{})}));
          li.append(" ",detail);
        }
        if(enableDiagnosis&&Number.isSafeInteger(entry.queueId)&&entry.queueId>0&&entry.queueId<=2147483647){
          const button=document.createElement("button");button.type="button";button.textContent=label("Diagnostiquer ce transfert","Diagnose this transfer");
          button.addEventListener("click",()=>void diagnose({page:requestedPage,queueId:entry.queueId,...(requestedFilters?{filters:requestedFilters}:{})},button));li.append(" ",button);
        }
        list.append(li);
      }
      previous.disabled = page <= 1;
      next.disabled = nextPage === null;
      expiration = setTimeout(()=>reset(false), 60_000);
    } catch { unavailable(); }
    finally { if (active === controller) { active = undefined; search.disabled = false;showBaseline(); } }
  }
  search.addEventListener("click", () => void load(baseline?.page??1));
  capture.addEventListener("click",()=>void load(page,"capture"));
  compare.addEventListener("click",()=>{if(baseline)void load(baseline.page,"compare");});
  forget.addEventListener("click",()=>reset());
  previous.addEventListener("click", () => { if (page > 1) void load(page - 1); });
  next.addEventListener("click", () => { if (nextPage !== null) void load(nextPage); });
  panel.addEventListener("toggle", () => { if (!panel.open) reset(); });
  panel.append(summary, hint, ...filters.nodes, " ", search," ",capture," ",compare," ",forget,baselineStatus,comparisonStatus,status, pageSummary, list, previous, " ", next);
  reset();
  return { panel, reset };
}

// Only render groups whose references and summary belong to this visible page.
function checkedNativeHistoryGroups(data) {
  const proof=data.nativeEventGroups;
  if(proof===undefined)return {groups:[],eligibleEvents:0,identityKnownEvents:0,singletonIdentityEvents:0,absent:true};
  if(proof?.scope!=="current-history-page"||!Array.isArray(proof.groups)||proof.groups.length>12||!Array.isArray(data.rows)||data.rows.length>25)return null;
  const kinds=["grab-recorded","import-recorded","failure-recorded","ignored-recorded"],eligible=data.rows.filter(row=>kinds.includes(row.event));
  const mediaKey=row=>{
    const m=row.media, valid=n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;
    if(data.kind==="radarr"&&m?.kind==="movie"&&valid(m.movieId))return "movie:"+m.movieId;
    if(data.kind==="sonarr"&&m?.kind==="episode"&&valid(m.seriesId)&&valid(m.episodeId))return "episode:"+m.seriesId+":"+m.episodeId;
    return null;
  };
  const byId=new Map(eligible.map(row=>[row.eventId,row])),seen=new Set();
  const numbers=[proof.eligibleEvents,proof.identityKnownEvents,proof.singletonIdentityEvents];
  if(byId.size!==eligible.length||!numbers.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=25)||proof.eligibleEvents!==eligible.length||proof.identityKnownEvents>eligible.filter(row=>mediaKey(row)!==null).length)return null;
  for(const g of proof.groups){
    if(!Array.isArray(g?.eventIds)||g.eventIds.length<2||g.eventIds.length>25||!Array.isArray(g.evidence))return null;
    const members=[];
    for(const id of g.eventIds){
      const row=byId.get(id);if(!row||seen.has(id))return null;seen.add(id);members.push(row);
    }
    const identities=new Set(members.map(mediaKey));if(identities.size!==1||identities.has(null))return null;
    const evidence=kinds.filter(k=>members.some(row=>row.event===k));
    const dates=members.flatMap(row=>typeof row.occurredAt==="string"&&Number.isFinite(Date.parse(row.occurredAt))?[row.occurredAt]:[]).sort();
    const first=dates[0]??null,last=dates.at(-1)??null,span=first!==null&&last!==null&&dates.length===members.length?Math.floor((Date.parse(last)-Date.parse(first))/1000):null;
    if(evidence.length!==g.evidence.length||evidence.some((k,i)=>k!==g.evidence[i])||g.multipleReportedOutcomes!==(evidence.filter(k=>k!=="grab-recorded").length>1)||g.datedEvents!==dates.length||g.earliestOccurredAt!==first||g.latestOccurredAt!==last||g.eventSpanSeconds!==span)return null;
  }
  return proof.identityKnownEvents===seen.size+proof.singletonIdentityEvents?proof:null;
}
function appendNativeHistoryGroups(host, proof, events, label) {
  host.replaceChildren();if(proof.absent)return;
  const summary=document.createElement("p");
  summary.textContent=label("Identités natives sur cette page : ","Native identities on this page: ")+proof.identityKnownEvents+"/"+proof.eligibleEvents+label(" événements éligibles · groupes liés : "," eligible events · linked groups: ")+proof.groups.length;
  host.append(summary);
  for(const g of proof.groups){
    const p=document.createElement("p");
    p.textContent=label("Événements liés : ","Linked events: ")+g.eventIds.map(id=>"#"+id).join(", ")+" · "+g.evidence.map(e=>events[e]).join(" · ");
    p.append(" · ",g.eventSpanSeconds===null?label("Intervalle entre événements inconnu","Interval between events unknown"):label("Écart entre événements : ","Interval between events: ")+g.eventSpanSeconds+" s");
    if(g.multipleReportedOutcomes)p.append(" · ",label("Plusieurs résultats signalés ; état final non déduit.","Multiple reported outcomes; final state not inferred."));
    host.append(p);
  }
  if(proof.groups.length){const limits=document.createElement("p");limits.textContent=label("Identité native concordante, pas durée de transfert, état actuel ni nombre global de transferts.","Matching native identity, not transfer duration, current state or global transfer count.");host.append(limits);}
}

function makePrivateQualityProfilesPanel(row,item,group, fetchRead=fetch){
  const panel=document.createElement("details"),french=fixtureLocale()==="fr",label=(fr,en)=>french?fr:en;
  const heading=document.createElement("summary");heading.textContent=label("Profils de qualité natifs","Native quality profiles");
  const hint=document.createElement("p");hint.textContent=label("Ordre, groupes et scores natifs. L’analyse d’un média compare son fichier déclaré au profil assigné. Aucun accès disque, recherche ni modification.","Native order, groups and scores. Media review compares its declared file to its assigned profile. No disk access, search or modification.");
  const listButton=document.createElement("button"),detailButton=document.createElement("button"),choice=document.createElement("select"),field=document.createElement("label");
  listButton.type=detailButton.type="button";listButton.textContent=label("Lire les profils","Read profiles");detailButton.textContent=label("Lire le détail","Read details");field.append(label("Profil","Profile")," ",choice);
  const status=document.createElement("p"),details=document.createElement("div");status.setAttribute("role","status");
  let active,expiry;
  function reset(){active?.abort();active=undefined;clearTimeout(expiry);status.textContent="";details.replaceChildren();choice.replaceChildren(new Option(label("Choisir un profil","Choose a profile"),""));choice.disabled=detailButton.disabled=true;listButton.disabled=group?.blocked()??false;}
  const pos=x=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
  function textLine(value,host=details){const p=document.createElement("p");p.textContent=value;host.append(p);}
  const allow=x=>x?label("Autorisé","Allowed"):label("Non autorisé","Not allowed");
  function score(x){return Number.isSafeInteger(x)?String(x):label("Inconnu","Unknown");}
  async function load(profileId,target){
    if(!csrf||!row.isConnected||group?.blocked()||!panel.open)return;
    reset();const controller=new AbortController();active=controller;listButton.disabled=true;status.textContent=label("Lecture en cours…","Reading…");
    const current=()=>active===controller&&row.isConnected&&panel.open&&!group?.blocked()&&!controller.signal.aborted;
    const unavailable=()=>{if(current()){details.replaceChildren();choice.replaceChildren(new Option(label("Choisir un profil","Choose a profile"),""));choice.disabled=detailButton.disabled=true;status.textContent=label("Profils indisponibles.","Profiles unavailable.");}};
    try{
      const response=await fetchRead("${privateWebQualityProfilesPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,...(target?{target}:profileId===undefined?{}:{profileId})})});
      if(!current())return;if(response.status===401||response.status===403){group?.sessionUnavailable();reset();return;}
      if(!response.ok)return unavailable();const data=await response.json();if(!current())return;
      if(data.state!=="observed"||data.kind!==item.kind||data.provenance!=="source-native-profile-order"||data.compliance!==(target?"declared-file-axes":"not-evaluated")||!Array.isArray(data.profiles)||data.profiles.length>64)return unavailable();
      const ids=new Set();
      for(const p of data.profiles){if(!pos(p.id)||typeof p.name!=="string"||typeof p.upgradeAllowed!=="boolean"||ids.has(p.id))return unavailable();ids.add(p.id);}
      const selected=data.selected,review=data.assessment;
      if(target){
        if(!review||review.source!==item.id||review.diskEvidence!=="not-checked"||review.actionability!=="not-established"||!pos(review.profileId)||typeof review.monitored!=="boolean")return unavailable();
        const t=review.target;
        if(t?.kind!==target.kind||(target.kind==="film"?t.movieId!==target.movieId:(t.seriesId!==target.seriesId||t.episodeId!==target.episodeId||t.seasonNumber!==target.seasonNumber||t.episodeNumber!==target.episodeNumber)))return unavailable();
        profileId=review.profileId;
      }else if(review!==undefined)return unavailable();
      if(profileId===undefined?selected?.state!=="not-requested":selected?.state==="observed"?selected.profile?.id!==profileId:!["not-observed","detail-unavailable"].includes(selected?.state)||selected.profileId!==profileId)return unavailable();
      for(const p of data.profiles)choice.add(new Option(p.name+" (#"+p.id+")",String(p.id)));
      choice.disabled=false;choice.value=ids.has(profileId)?String(profileId):"";detailButton.disabled=!choice.value;
      status.textContent=label("Profils déclarés : ","Reported profiles: ")+data.profiles.length;
      if(selected.state==="not-observed"||selected.state==="detail-unavailable")textLine(label("Profil non observé ou détail non vérifiable.","Profile not observed or details unavailable."));
      if(selected.state==="observed"){
        const p=selected.profile, listed=data.profiles.find(x=>x.id===p.id);
        if(!listed||listed.name!==p.name||listed.upgradeAllowed!==p.upgradeAllowed||listed.cutoffId!==p.cutoffId||!Array.isArray(p.orderedItems)||p.orderedItems.length>80||p.cutoff?.id!==p.cutoffId)return unavailable();
        textLine(p.name+" (#"+p.id+") · "+(p.upgradeAllowed?label("Améliorations autorisées","Upgrades allowed"):label("Améliorations désactivées","Upgrades disabled")));
        textLine(label("Cible native : ","Native cutoff: ")+(p.cutoff.kind==="unknown"?label("Identité non résolue","Unresolved identity"):p.cutoff.name+" (#"+p.cutoff.id+")"));
        textLine(label("Score minimal : ","Minimum score: ")+score(p.minFormatScore)+" · "+label("Score cible : ","Target score: ")+score(p.cutoffFormatScore)+" · "+label("Score minimal amélioration : ","Minimum upgrade score: ")+score(p.minUpgradeFormatScore));
        const ranks=document.createElement("ol");ranks.setAttribute("aria-label",label("Ordre natif","Native order"));
        for(const entry of p.orderedItems){
          const li=document.createElement("li");if(entry.kind==="group"&&Array.isArray(entry.qualities)&&entry.qualities.length<=80){li.textContent=entry.name+" · "+allow(entry.allowed);const children=document.createElement("ul");for(const q of entry.qualities){const line=document.createElement("li");line.textContent=q.name+" · "+allow(q.allowed);children.append(line);}li.append(children);}
          else if(entry.kind==="quality"&&entry.quality){li.textContent=entry.quality.name+" · "+allow(entry.quality.allowed);}
          else return unavailable();ranks.append(li);
        }
        details.append(ranks);
        if(p.formatScores===null)textLine(label("Scores de formats non vérifiables.","Format scores unavailable."));
        else if(Array.isArray(p.formatScores)&&p.formatScores.length<=128){const formats=document.createElement("ul");formats.setAttribute("aria-label",label("Formats personnalisés","Custom formats"));for(const f of p.formatScores){const line=document.createElement("li");line.textContent=f.name+" : "+score(f.score);formats.append(line);}details.append(formats);}
        else return unavailable();
      }
      if(review){
        const f=review.file,a=review.axes;
        if(!f||!["observed","none","ambiguous","shared","unavailable"].includes(f.state)||!a||
          !["allowed","not-allowed","unknown"].includes(a.qualityAllowed)||
          !["configuredQualityCutoff","effectiveQualityCutoff","minimumFormatScore","configuredFormatTarget","effectiveFormatTarget"].every(key=>["met","below","unknown"].includes(a[key])))return unavailable();
        const result=document.createElement("section"),title=document.createElement("h4");
        title.textContent=label("Analyse du fichier déclaré","Declared file review");result.append(title);
        textLine((review.target.kind==="film"?label("Film n°","Movie #")+review.target.movieId:label("Épisode n°","Episode #")+review.target.episodeId)+" · "+(review.monitored?label("Surveillé","Monitored"):label("Non surveillé","Unmonitored")),result);
        const states={none:label("Aucun fichier déclaré","No declared file"),shared:label("Fichier partagé, comparaison non établie","Shared file, comparison not established"),ambiguous:label("Identité du fichier ambiguë","Ambiguous file identity"),unavailable:label("Fichier non vérifiable","File unavailable")};
        if(f.state==="observed"){if(!pos(f.file?.fileId))return unavailable();textLine(label("Fichier déclaré n°","Declared file #")+f.file.fileId+" · "+label("Qualité : ","Quality: ")+(f.file.qualityName??label("Inconnue","Unknown"))+" · "+label("Score : ","Score: ")+score(f.file.customFormatScore),result);}
        else textLine(states[f.state],result);
        const axis=x=>x==="met"?label("Atteint","Met"):x==="below"?label("Sous la cible","Below target"):label("Indéterminé","Unknown");
        textLine(label("Qualité autorisée : ","Quality allowed: ")+(a.qualityAllowed==="allowed"?label("Oui","Yes"):a.qualityAllowed==="not-allowed"?label("Non","No"):label("Indéterminée","Unknown")),result);
        textLine(label("Cible qualité configurée : ","Configured quality cutoff: ")+axis(a.configuredQualityCutoff),result);
        textLine(label("Cible qualité effective : ","Effective quality cutoff: ")+axis(a.effectiveQualityCutoff),result);
        textLine(label("Score minimal : ","Minimum format score: ")+axis(a.minimumFormatScore),result);
        textLine(label("Score cible configuré : ","Configured format target: ")+axis(a.configuredFormatTarget),result);
        textLine(label("Score cible effectif : ","Effective format target: ")+axis(a.effectiveFormatTarget),result);
        textLine(label("Les cibles effectives tiennent compte de l’autorisation d’amélioration. Aucune possibilité de téléchargement ni présence physique confirmée.","Effective targets reflect the upgrade setting. No download eligibility or physical file presence confirmed."),result);
        if(data.diagnosis){
          const d=data.diagnosis,labels={
            "effective-monitoring-off":["Surveillance effective désactivée","Effective monitoring disabled"],
            "series-monitoring-off":["Surveillance globale de la série désactivée","Series monitoring disabled"],
            "episode-monitoring-off":["Surveillance de cet épisode désactivée","Episode monitoring disabled"],
            "future-air-instant":["Diffusion future signalée (instant)","Reported future air instant"],
            "future-air-day":["Diffusion future signalée (jour)","Reported future air day"],
            "future-theatrical-day":["Date cinéma future signalée","Reported future theatrical day"],
            "future-digital-day":["Date numérique future signalée","Reported future digital day"],
            "future-physical-day":["Date physique future signalée","Reported future physical day"],
            "declared-file-present":["Fichier déclaré par Arr","File declared by Arr"],
            "declared-file-missing":["Absence de fichier déclaré","No file declared"],
            "declared-file-shared":["Fichier partagé entre épisodes","Shared file between episodes"],
            "declared-file-ambiguous":["Identité fichier ambiguë","Ambiguous file identity"],
            "declared-file-unavailable":["Déclaration de fichier indisponible","File declaration unavailable"],
            "profile-unavailable":["Détail du profil indisponible","Profile detail unavailable"],
            "upgrades-disabled":["Le profil désactive les améliorations","Profile disables upgrades"],
            "quality-not-allowed":["Qualité du fichier non autorisée","File quality not allowed"],
            "quality-cutoff-configured-below":["Sous la cible qualité configurée","Below configured quality cutoff"],
            "quality-cutoff-effective-below":["Sous la cible qualité effective","Below effective quality cutoff"],
            "format-minimum-below":["Score sous le minimum du profil","Score below profile minimum"],
            "format-target-configured-below":["Score sous la cible configurée","Score below configured target"],
            "format-target-effective-below":["Score sous la cible effective","Score below effective target"],
            "quality-axes-unknown":["Certains axes non vérifiables","Some axes unverifiable"]
          },certainty={reported:["Fait remonté","Reported fact"],derived:["Dérivé","Derived"],unknown:["Inconnu","Unknown"]},
          severity={information:["Information","Information"],warning:["Avertissement","Warning"]},
          advice={none:["Aucune action proposée","No action proposed"],"review-monitoring-in-arr":["Consulter le suivi dans Arr","Review monitoring in Arr"],"review-calendar-in-arr":["Consulter le calendrier dans Arr","Review calendar in Arr"],"review-file-in-arr":["Consulter le fichier dans Arr","Review file in Arr"],"review-profile-in-arr":["Consulter le profil dans Arr","Review profile in Arr"]};
          if(d.basis!=="exact-stable-assignment-native-file-and-profile"||!Array.isArray(d.findings)||d.findings.length<1||d.findings.length>21||new Set(d.findings.map(f=>f.code)).size!==d.findings.length)return unavailable();
          const diagnosticList=document.createElement("ul");diagnosticList.setAttribute("aria-label",label("Constats du diagnostic qualité","Quality diagnosis findings"));
          for(const f of d.findings){
            const get=(o,k)=>Object.hasOwn(o,k)?o[k]:null,c=get(labels,f.code),s=get(severity,f.severity),v=get(certainty,f.certainty),r=get(advice,f.recommendation);
            if(!c||!s||!v||!r)return unavailable();
            const line=document.createElement("li"),date=typeof f.declaredDate==="string"&&f.declaredDate.length<=40&&Number.isFinite(Date.parse(f.declaredDate))?" · "+f.declaredDate:"";
            line.textContent=label(...s)+" · "+label(...c)+date+" · "+label(...v)+" · "+label(...r);diagnosticList.append(line);
          }
          textLine(label("Diagnostic explicable : constats indépendants, aucune cause certaine ni éligibilité à une release.","Explainable diagnosis: independent findings, no causal or candidate-eligibility proof."),result);result.append(diagnosticList);
        }
        details.prepend(result);
      }
      expiry=setTimeout(reset,60000);
    }catch{unavailable();}finally{if(active===controller){active=undefined;listButton.disabled=false;}}
  }
  choice.addEventListener("change",()=>{details.replaceChildren();detailButton.disabled=!choice.value;});
  listButton.addEventListener("click",()=>void load());detailButton.addEventListener("click",()=>{const id=Number(choice.value);if(pos(id))void load(id);});
  panel.addEventListener("toggle",()=>{if(!panel.open)reset();});panel.append(heading,hint,listButton," ",field," ",detailButton,status,details);reset();return {panel,reset,showProfile(id){if(!pos(id)||!row.isConnected||group?.blocked())return;panel.open=true;void load(id);heading.focus();},showTarget(target){if(!row.isConnected||group?.blocked())return;panel.open=true;void load(undefined,target);heading.focus();}};
}

function makeScheduledDraftPanel(row,item,group,selectionSnapshot){
  const panel=document.createElement("section"),title=document.createElement("h4"),hint=document.createElement("p"),form=document.createElement("div");
  const french=fixtureLocale()==="fr",phrase=(fr,en)=>french?fr:en;
  title.textContent=phrase("Règles de recherche planifiée (brouillons)","Scheduled search rules (drafts)");
  hint.textContent=phrase("Enregistre une configuration inactive depuis la sélection exacte de la page. Aucun lancement, aucune activation et aucun téléchargement.","Save a disabled configuration from the exact selected page items. No dispatch, activation or download.");
  const fields={};
  function numberField(key,fr,en,min,max,value){
    const l=document.createElement("label"),i=document.createElement("input");i.type="number";i.min=String(min);i.max=String(max);i.step="1";i.value=String(value);i.style.width="6em";l.append(phrase(fr,en)," ",i);form.append(l," ");fields[key]=i;
  }
  numberField("intervalDays","Tous les (jours)","Every (days)",1,365,1);
  numberField("perRun","Maximum par exécution","Maximum per run",1,10,10);
  numberField("perDay","Maximum sur 24 h","Maximum per 24 h",1,50,50);
  numberField("cooldownDays","Délai par contenu (jours)","Per-item cooldown (days)",1,365,1);
  numberField("priority","Priorité (0–100)","Priority (0–100)",0,100,50);
  const prepare=document.createElement("button"),save=document.createElement("button"),discard=document.createElement("button"),listButton=document.createElement("button"),status=document.createElement("p"),details=document.createElement("ul"),stored=document.createElement("ul");
  for(const b of [prepare,save,discard,listButton])b.type="button";
  prepare.textContent=phrase("Préparer un brouillon planifié","Prepare a scheduled draft");
  save.textContent=phrase("Enregistrer le brouillon désactivé","Save disabled draft");
  discard.textContent=phrase("Annuler l’aperçu","Discard preview");
  listButton.textContent=phrase("Mes brouillons planifiés","My scheduled drafts");
  status.setAttribute("role","status");details.setAttribute("aria-label",phrase("Aperçu de configuration","Configuration preview"));
  stored.setAttribute("aria-label",phrase("Brouillons enregistrés","Saved drafts"));
  form.hidden=item.state!=="active-targeted-search";prepare.hidden=form.hidden;
  const activate=document.createElement("button"),active=document.createElement("ul");
  activate.type="button";activate.textContent=phrase("Autoriser les recherches automatiques","Authorize automatic searches");activate.hidden=true;
  active.setAttribute("aria-label",phrase("Règles planifiées autorisées","Authorized scheduled rules"));
  let proof=null,deadline=0,controller=null,busy=false,ruleProof=null,ruleDeadline=0,ruleDraft=null;

  const uuid=x=>typeof x==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(x);
  function reset(){
    controller?.abort();controller=null;proof=null;deadline=0;busy=false;save.hidden=discard.hidden=activate.hidden=true;ruleProof=null;ruleDeadline=0;ruleDraft=null;details.replaceChildren();sync();
  }
  function sync(){
    const snapshot=selectionSnapshot();
    prepare.disabled=busy||group?.blocked()||!snapshot;
    listButton.disabled=busy||group?.blocked();save.disabled=busy||group?.blocked()||!proof;activate.disabled=busy||group?.blocked()||!ruleProof;
    for(const i of Object.values(fields))i.disabled=busy;
  }
  for(const i of Object.values(fields))i.addEventListener("input",reset);
  async function request(action,extra={},signal){
    const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,...extra})});
    if(response.status===401||response.status===403){group?.sessionUnavailable();throw Error("unavailable");}
    if(!response.ok)throw Error("unavailable");return response.json();
  }
  function targetLabel(t){return t?.kind==="film"?phrase("Film","Movie")+" #"+t.movieId+" · TMDb "+t.tmdbId:phrase("Épisode","Episode")+" #"+t.episodeId+" · S"+t.seasonNumber+" E"+t.episodeNumber;}
  function showStored(d){
    if(d?.status!=="draft"||d.execution!=="not-attempted"||!Array.isArray(d.targets))return;
    status.textContent=phrase("Brouillon inactif : ","Disabled draft: ")+d.targets.length+phrase(" élément(s), tous les "," item(s), every ")+(d.intervalMs/86400000)+phrase(" jours, plafond "," days, limit ")+d.perRun+"/"+d.perDay;
    details.replaceChildren();for(const t of d.targets){const li=document.createElement("li");li.textContent=targetLabel(t.target)+" · "+phrase("priorité ","priority ")+t.priority;details.append(li);}
  }
  function getFields(){
    const cfg={};for(const [k,i] of Object.entries(fields)){if(!i.value||!i.checkValidity()||!Number.isSafeInteger(Number(i.value)))return null;cfg[k]=Number(i.value);}
    return cfg.perDay>=cfg.perRun?cfg:null;
  }
  async function refresh(){
    stored.replaceChildren();active.replaceChildren();
    const res=await request("scheduled-draft-list");
    let scheduler={available:false,rules:[]};
    try{const r=await request("scheduled-rule-list");if(r.state==="scheduled-rules"&&Array.isArray(r.rules))scheduler=r;}catch{}
    for(const r of scheduler.rules){
      if(!uuid(r.ruleId)||!uuid(r.draftId)||!["enabled","suspended","cancelled","completed"].includes(r.status))continue;
      const li=document.createElement("li"),cancel=document.createElement("button");
      const labels={enabled:phrase("Activée","Enabled"),suspended:phrase("Suspendue","Suspended"),cancelled:phrase("Annulée","Cancelled"),completed:phrase("Terminée","Completed")};
      li.textContent=labels[r.status]+(r.nextRunMs===null?"":" · "+new Date(r.nextRunMs).toLocaleString(french?"fr-FR":"en"));
      cancel.type="button";cancel.textContent=phrase("Désactiver la règle","Cancel scheduled rule");cancel.hidden=!["enabled","suspended"].includes(r.status);
      cancel.addEventListener("click",async()=>{reset();cancel.disabled=true;try{const v=await request("scheduled-rule-cancel",{ruleId:r.ruleId});if(v.state!=="scheduled-rule-cancelled")throw Error("unavailable");await refresh();status.textContent=phrase("Règle annulée. Les commandes déjà acceptées ne sont pas annulées.","Rule cancelled. Previously accepted commands are not cancelled.");}catch{cancel.disabled=false;status.textContent=phrase("Annulation non confirmée.","Cancellation not confirmed.");}});
      li.append(" ",cancel);active.append(li);
    }

    if(res.state!=="scheduled-drafts"||!Array.isArray(res.rules))throw Error("unavailable");
    for(const d of res.rules){
      if(!uuid(d.id)||!["current","stale"].includes(d.visibility))continue;
      const li=document.createElement("li"),view=document.createElement("button"),cancel=document.createElement("button");
      li.textContent=new Date(d.createdAtMs).toLocaleString(french?"fr-FR":"en")+" · "+phrase(d.visibility==="stale"?"Autorisation modifiée":"Brouillon désactivé",d.visibility==="stale"?"Authorization changed":"Disabled draft");
      view.type=cancel.type="button";view.textContent=phrase("Voir le brouillon","Review draft");cancel.textContent=phrase("Annuler le brouillon","Cancel draft");view.disabled=d.visibility!=="current";
      view.addEventListener("click",async()=>{try{reset();const v=await request("scheduled-draft-read",{ruleId:d.id});if(v.state!=="scheduled-draft")throw Error("unavailable");showStored(v.draft);}catch{status.textContent=phrase("Brouillon indisponible.","Draft unavailable.");}});
      cancel.addEventListener("click",async()=>{cancel.disabled=true;try{reset();const v=await request("scheduled-draft-cancel",{ruleId:d.id});if(v.state!=="scheduled-draft-cancelled")throw Error("unavailable");status.textContent=phrase("Brouillon annulé. Aucune commande envoyée.","Draft cancelled. No command sent.");await refresh();}catch{cancel.disabled=false;status.textContent=phrase("Annulation non confirmée.","Cancellation not confirmed.");}});
      const enable=document.createElement("button");enable.type="button";enable.textContent=phrase("Préparer l’activation","Review activation");
      enable.hidden=!scheduler.available||d.visibility!=="current"||scheduler.rules.some(r=>r.draftId===d.id);
      enable.addEventListener("click",async()=>{
        reset();busy=true;sync();const c=new AbortController();controller=c;
        try{
          const v=await request("scheduled-rule-prepare",{ruleId:d.id},c.signal);
          if(controller!==c||c.signal.aborted||!row.isConnected)return;
          if(v.state!=="scheduled-rule-preview"||v.effect!=="separate-durable-scheduler-consent"||v.draftId!==d.id||v.sourceId!==item.id||!uuid(v.proof)||!Array.isArray(v.items)||!Number.isSafeInteger(v.expiresInMs)||v.expiresInMs<=0||v.expiresInMs>120000)throw Error("unavailable");
          ruleProof=v.proof;ruleDraft=d.id;ruleDeadline=performance.now()+v.expiresInMs;activate.hidden=discard.hidden=false;
          status.textContent=phrase("Consentement distinct : autoriser des recherches récurrentes, susceptibles de lancer des téléchargements via Arr. Prochaine échéance : ","Separate consent: authorize recurring searches, which may trigger downloads through Arr. Next due: ")+new Date(v.nextRunMs).toLocaleString(french?"fr-FR":"en")+phrase(" · Plafond par exécution / 24 h : "," · Limit per run / 24 h: ")+v.perRun+"/"+v.perDay+phrase(" · Délai par contenu : "," · Per-item cooldown: ")+(v.cooldownMs/86400000)+phrase(" jours"," days");
          for(const e of v.items){const n=document.createElement("li");n.textContent=targetLabel(e.target)+" · "+phrase("Profil ","Profile ")+e.profileId+" · "+phrase("priorité ","priority ")+e.priority;details.append(n);}
        }catch{if(controller===c)status.textContent=phrase("Activation indisponible : vérifie la source et les profils.","Activation unavailable: check source and profiles.");}
        finally{if(controller===c){controller=null;busy=false;sync();}}
      });
      li.append(" ",view," ",cancel," ",enable);stored.append(li);
    }
    if(!stored.children.length)status.textContent=phrase("Aucun brouillon enregistré.","No saved drafts.");
  }
  prepare.addEventListener("click",async()=>{
    reset();const snap=selectionSnapshot(),cfg=getFields();if(!snap||!cfg){status.textContent=phrase("Vérifie la sélection et les limites.","Check the selection and limits.");return;}
    const {priority,...limits}=cfg,c=new AbortController();controller=c;busy=true;sync();status.textContent=phrase("Vérification des profils natifs…","Checking native profiles…");
    try{
      const data=await request("scheduled-draft-prepare",{mode:snap.mode,selection:snap.targets.map(target=>({target,priority})),...limits},c.signal);
      if(controller!==c||c.signal.aborted||!row.isConnected)return;
      if(data.state!=="scheduled-draft-preview"||data.effect!=="save-disabled-draft-only"||data.execution!=="not-attempted"||!uuid(data.proof)||!Array.isArray(data.items)||data.items.length!==snap.targets.length||data.mode!==snap.mode||!Number.isSafeInteger(data.expiresInMs)||data.expiresInMs<=0||data.expiresInMs>120000)throw Error("unavailable");
      const key=t=>t?.kind==="film"?JSON.stringify(["film",t.movieId,t.tmdbId]):JSON.stringify(["episode",t?.seriesId,t?.episodeId,t?.seasonNumber,t?.episodeNumber]);for(let j=0;j<data.items.length;j++){if(key(data.items[j].target)!==key(snap.targets[j]))throw Error("changed");}
      proof=data.proof;deadline=performance.now()+data.expiresInMs;save.hidden=discard.hidden=false;
      status.textContent=phrase("Aperçu : configuration inactive, aucun consentement à l’exécution.","Preview: disabled configuration only, no execution consent.")+" · "+new Date(data.nextRunMs).toLocaleString(french?"fr-FR":"en");
      for(const entry of data.items){const li=document.createElement("li");li.textContent=targetLabel(entry.target)+" · "+phrase("Profil ","Profile ")+entry.profileId+" · "+phrase("priorité ","priority ")+entry.priority;details.append(li);}
    }catch{if(controller===c)status.textContent=phrase("Aperçu indisponible : vérifie la source et les profils.","Preview unavailable: check source and profiles.");}
    finally{if(controller===c){controller=null;busy=false;sync();}}
  });
  save.addEventListener("click",async()=>{
    if(!proof||performance.now()>=deadline||group?.blocked()){reset();return;}
    const token=proof;reset();busy=true;sync();
    try{const res=await request("scheduled-draft-save",{proof:token});if(res.state!=="scheduled-draft-saved"||res.execution!=="not-attempted"||res.status!=="draft"||!uuid(res.ruleId))throw Error("unavailable");await refresh();status.textContent=phrase("Brouillon enregistré et désactivé. Aucune commande envoyée.","Draft saved and disabled. No command sent.");}
    catch{status.textContent=phrase("Enregistrement non confirmé. Consulte les brouillons avant de réessayer.","Save not confirmed. Check drafts before trying again.");}finally{busy=false;sync();}
  });
  activate.addEventListener("click",async()=>{
    if(!ruleProof||!ruleDraft||performance.now()>=ruleDeadline||group?.blocked()){reset();return;}
    const token=ruleProof,id=ruleDraft;reset();busy=true;sync();
    try{const res=await request("scheduled-rule-confirm",{proof:token,ruleId:id});if(res.state!=="scheduled-rule-enabled"||res.rule?.status!=="enabled"||res.rule?.draftId!==id)throw Error("unavailable");await refresh();status.textContent=phrase("Règle activée. Les recherches seront déclenchées selon la cadence et les garde-fous.","Rule enabled. Searches will run according to schedule and safeguards.");}
    catch{status.textContent=phrase("Activation non confirmée. Consulte les règles avant de réessayer.","Activation not confirmed. Check rules before retrying.");}finally{busy=false;sync();}
  });
  discard.addEventListener("click",()=>{reset();status.textContent=phrase("Aperçu annulé.","Preview discarded.");});
  listButton.addEventListener("click",async()=>{busy=true;sync();try{await refresh();}catch{status.textContent=phrase("Liste indisponible.","List unavailable.");}finally{busy=false;sync();}});
  const maintenance=document.createElement("details"),mt=document.createElement("summary"),mh=document.createElement("p"),mf=document.createElement("div"),ml=document.createElement("ul"),ms=document.createElement("p");
  mt.textContent=phrase("Fenêtres de maintenance","Maintenance windows");
  mh.textContent=phrase("Les recherches automatiques sont suspendues pendant ces fenêtres. La santé reste consultable. Les répétitions sont des intervalles UTC fixes.","Automatic searches are paused during these windows. Health remains readable. Recurrences use fixed UTC intervals.");
  ms.setAttribute("role","status");
  function maintenanceField(input,label){const l=document.createElement("label");l.append(label," ",input);mf.append(l," ");}
  const starts=document.createElement("input"),duration=document.createElement("input"),repeat=document.createElement("select"),ends=document.createElement("input");
  starts.type=ends.type="datetime-local";duration.type="number";duration.min="1";duration.max="1440";duration.value="60";duration.step="1";
  for(const [value,name]of [[0,phrase("Ponctuelle","Once")],[86400000,phrase("Chaque 24 h UTC","Every 24 h UTC")],[604800000,phrase("Chaque 7 jours UTC","Every 7 days UTC")]]){const o=document.createElement("option");o.value=String(value);o.textContent=name;repeat.append(o);}
  maintenanceField(starts,phrase("Début (heure locale)","Start (local time)"));
  maintenanceField(duration,phrase("Durée (minutes)","Duration (minutes)"));
  maintenanceField(repeat,phrase("Répétition","Recurrence"));
  maintenanceField(ends,phrase("Fin de répétition (heure locale)","Recurrence end (local time)"));
  ends.disabled=true;repeat.addEventListener("change",()=>{ends.disabled=repeat.value==="0";});
  const msave=document.createElement("button"),mread=document.createElement("button");
  msave.type=mread.type="button";msave.textContent=phrase("Enregistrer la maintenance","Save maintenance");mread.textContent=phrase("Voir les maintenances","View maintenance windows");
  async function refreshMaintenance(){
    const r=await request("scheduled-maintenance-list");if(r.state!=="scheduled-maintenance-windows"||!Array.isArray(r.windows))throw Error("unavailable");
    ml.replaceChildren();
    for(const w of r.windows){
      if(!uuid(w.id)||!Number.isSafeInteger(w.startsAtMs)||!Number.isSafeInteger(w.endsAtMs))continue;
      const li=document.createElement("li"),cancel=document.createElement("button");
      li.textContent=new Date(w.startsAtMs).toLocaleString(french?"fr-FR":"en")+" · "+(w.durationMs/60000)+phrase(" min · "," min · ")+(w.repeatMs?phrase("jusqu’au ","until ")+new Date(w.endsAtMs).toLocaleString(french?"fr-FR":"en"):phrase("ponctuelle","once"))+(w.active?phrase(" · En cours"," · Active"):"")+(w.cancelledAtMs!==null?phrase(" · Annulée"," · Cancelled"):"");
      cancel.type="button";cancel.textContent=phrase("Annuler la maintenance","Cancel maintenance");cancel.hidden=w.cancelledAtMs!==null||w.endsAtMs<=Date.now();
      cancel.addEventListener("click",async()=>{cancel.disabled=true;try{const v=await request("scheduled-maintenance-cancel",{windowId:w.id});if(v.state!=="scheduled-maintenance-cancelled")throw Error("unavailable");await refreshMaintenance();ms.textContent=phrase("Maintenance annulée.","Maintenance cancelled.");}catch{cancel.disabled=false;ms.textContent=phrase("Annulation non confirmée.","Cancellation not confirmed.");}});
      li.append(" ",cancel);ml.append(li);
    }
    if(!ml.children.length)ms.textContent=phrase("Aucune fenêtre enregistrée.","No saved windows.");
  }
  mread.addEventListener("click",async()=>{try{await refreshMaintenance();}catch{ms.textContent=phrase("Liste indisponible.","List unavailable.");}});
  msave.addEventListener("click",async()=>{
    const startsAtMs=Date.parse(starts.value),durationMs=Number(duration.value)*60000,repeatMs=Number(repeat.value),endsAtMs=repeatMs===0?startsAtMs+durationMs:Date.parse(ends.value);
    if(!starts.value||startsAtMs<Date.now()||!duration.checkValidity()||!Number.isSafeInteger(durationMs)||!Number.isSafeInteger(endsAtMs)||endsAtMs<startsAtMs+durationMs){ms.textContent=phrase("Vérifie les dates et la durée.","Check dates and duration.");return;}
    msave.disabled=true;try{const r=await request("scheduled-maintenance-create",{startsAtMs,durationMs,repeatMs,endsAtMs});if(r.state!=="scheduled-maintenance-created")throw Error("unavailable");await refreshMaintenance();ms.textContent=phrase("Maintenance enregistrée.","Maintenance saved.");}catch{ms.textContent=phrase("Enregistrement non confirmé.","Save not confirmed.");}finally{msave.disabled=false;}
  });
  maintenance.append(mt,mh,mf,msave," ",mread,ms,ml);
  panel.append(title,hint,form,prepare," ",save," ",discard,status,details,activate,listButton,stored,active,maintenance);reset();return {panel,reset,sync};
}
function makePrivateWantedPanel(row,item,group,showProfile,showTarget, fetchRead=fetch,showPreference){
  const panel=document.createElement("details"),french=fixtureLocale()==="fr",label=(fr,en)=>french?fr:en;
  const heading=document.createElement("summary");heading.textContent=label("Manquants et qualité cible","Missing and cutoff");
  const hint=document.createElement("p");hint.textContent=label("Listes signalées par Arr. Un fichier sous la qualité cible n’est pas manquant. La file est vérifiée uniquement si tu demandes l’analyse de la première page. Présence physique et possibilité de recherche non établies.","Lists reported by Arr. A file below cutoff is not missing. The queue is reviewed only when explicitly requested. Physical file and actionability are not established.");
  const mode=document.createElement("select"),scope=document.createElement("select");
  mode.add(new Option(label("Fichiers manquants","Missing files"),"missing"));mode.add(new Option(label("Qualité cible non atteinte","Cutoff unmet"),"cutoff"));
  scope.add(new Option(label("Surveillés","Monitored"),"true"));scope.add(new Option(label("Non surveillés","Unmonitored"),"false"));
  const modeLabel=document.createElement("label"),scopeLabel=document.createElement("label");modeLabel.append(label("Liste native","Native list")," ",mode);scopeLabel.append(label("Surveillance","Monitoring")," ",scope);
  const read=document.createElement("button"),prev=document.createElement("button"),next=document.createElement("button");read.type=prev.type=next.type="button";read.textContent=label("Lire la liste","Read list");prev.textContent=label("Page précédente","Previous page");next.textContent=label("Page suivante","Next page");
  const status=document.createElement("p"),counts=document.createElement("p"),list=document.createElement("ul");status.setAttribute("role","status");
  const totalsCheck=document.createElement("input"),totalsLabel=document.createElement("label"),totalsSummary=document.createElement("p");totalsCheck.type="checkbox";totalsLabel.append(totalsCheck," ",label("Synthèse des quatre listes de cette source","Totals for all four lists on this source"));
  const triageCheck=document.createElement("input"),triageLabel=document.createElement("label"),triageFilter=document.createElement("select"),triageFilterLabel=document.createElement("label"),triageSummary=document.createElement("p");
  triageCheck.type="checkbox";triageLabel.append(triageCheck," ",label("Analyser aussi la première page de la file","Also review first queue page"));
  triageFilter.add(new Option(label("Toutes les entrées","All rows"),"all"));triageFilter.add(new Option(label("Candidats selon les métadonnées","Metadata candidates"),"candidate"));triageFilter.add(new Option(label("Candidats sans lien observé ici","Candidates with no link on this page"),"candidate-unlinked"));triageFilter.add(new Option(label("Entrées signalées dans la file","Reported queue links"),"queue"));triageFilter.add(new Option(label("Autres situations","Other situations"),"other"));
  triageFilterLabel.append(label("Filtre de triage","Triage filter")," ",triageFilter);
  const triageNames={
    unmonitored:label("Non surveillé","Unmonitored"),"quality-upgrade":label("Amélioration de qualité","Quality upgrade"),special:label("Spécial à vérifier","Special to review"),future:label("À venir","Future"),"not-available":label("Disponibilité non signalée","Availability not reported"),unknown:label("Disponibilité inconnue","Unknown availability"),"eligible-metadata":label("Candidat selon métadonnées","Metadata candidate")
  };
  const transferNames={
    "reported-exact":label("Entrée exacte signalée dans la file","Exact queue entry reported"),"reported-series-only":label("Entrée de série non attribuable à cet épisode","Series queue entry not attributable to this episode"),"not-observed-first-page":label("Aucun lien observé sur la première page (pas une preuve d’absence)","No link on first page (not proof of absence)"),unavailable:label("File indisponible","Queue unavailable")
  };
  let triageMap=new Map();
  const preferenceOrder=document.createElement("select"),preferenceFilter=document.createElement("select"),preferenceNote=document.createElement("p");
  const orderLabel=document.createElement("label"),filterLabel=document.createElement("label");
  preferenceOrder.add(new Option(label("Ordre natif","Native order"),"native"));preferenceOrder.add(new Option(label("Priorité personnelle","Personal priority"),"priority"));
  preferenceFilter.add(new Option(label("Toutes les entrées","All entries"),"all"));preferenceFilter.add(new Option(label("Masquer les exclusions actives","Hide active exclusions"),"hide"));preferenceFilter.add(new Option(label("Exclusions actives uniquement","Active exclusions only"),"excluded"));
  orderLabel.append(label("Tri de cette page","Sort this page")," ",preferenceOrder);filterLabel.append(label("Préférences de cette page","Preferences on this page")," ",preferenceFilter);
  const selected=new Map(),selectionCount=document.createElement("p"),prepareSelection=document.createElement("button"),planSelection=document.createElement("button"),selectionResult=document.createElement("section");
  prepareSelection.type="button";prepareSelection.textContent=label("Préparer la sélection (lecture seule)","Review selected items (read-only)");selectionResult.setAttribute("aria-label",label("Préparation des manquants","Wanted selection review"));
  planSelection.type="button";planSelection.textContent=label("Préparer une recherche ciblée (sans lancement)","Prepare targeted search (no dispatch)");
  let pageData,personalMap=new Map(),localObserved=false;
  let active,expiry,page=1,nextPage=null;
  const scheduled=item.state==="active-targeted-search"||item.state==="active-read-only"?makeScheduledDraftPanel(row,item,group,()=>pageData?.monitored===true&&selected.size>0&&!active&&!group?.blocked()?{mode:pageData.mode==="missing"?"missing":"upgrade",targets:[...selected.values()]}:null):null;
  function reset(){scheduled?.reset();selected.clear();selectionResult.replaceChildren();syncSelection();active?.abort();active=undefined;clearTimeout(expiry);status.textContent=counts.textContent=preferenceNote.textContent=triageSummary.textContent=totalsSummary.textContent="";triageMap.clear();triageFilter.value="all";triageFilter.disabled=true;list.replaceChildren();pageData=undefined;personalMap.clear();localObserved=false;preferenceFilter.disabled=preferenceOrder.disabled=true;page=1;nextPage=null;prev.disabled=next.disabled=true;read.disabled=group?.blocked()??false;}
  const pos=x=>Number.isSafeInteger(x)&&x>0&&x<=2147483647;
  const date=x=>typeof x==="string"&&Number.isFinite(Date.parse(x))?new Intl.DateTimeFormat(french?"fr-FR":"en",{dateStyle:"short",timeZone:"UTC"}).format(new Date(x)):label("Date inconnue","Unknown date");
  const targetKey=t=>t?.kind==="film"&&pos(t.movieId)&&pos(t.tmdbId)?JSON.stringify(["film",t.movieId,t.tmdbId]):t?.kind==="episode"&&pos(t.seriesId)&&pos(t.episodeId)&&Number.isSafeInteger(t.seasonNumber)&&t.seasonNumber>=0&&pos(t.episodeNumber)?JSON.stringify(["episode",t.seriesId,t.episodeId,t.seasonNumber,t.episodeNumber]):null;
  const mediaKey=m=>targetKey(m.kind==="movie"?{kind:"film",movieId:m.movieId,tmdbId:m.tmdbId}:m);
  const exactTarget=m=>m.kind==="movie"?{kind:"film",movieId:m.movieId,tmdbId:m.tmdbId}:{kind:"episode",seriesId:m.seriesId,episodeId:m.episodeId,seasonNumber:m.seasonNumber,episodeNumber:m.episodeNumber};
  function syncSelection(){selectionCount.textContent=selected.size?selected.size+label(" éléments sélectionnés"," items selected"):"";prepareSelection.disabled=planSelection.disabled=selected.size===0||!!active||!!group?.blocked();scheduled?.sync();}
  function reviewSelection(data,targets){
    const p=data.selectionPreview;
    if(!p||p.scope!=="explicit-selection-on-current-wanted-page"||p.execution!=="not-authorized"||!Array.isArray(p.items)||p.items.length!==targets.length)return false;
    const valid=p.items.every((r,i)=>{
      const key=targetKey(targets[i]);
      if(!key||targetKey(r.target)!==key)return false;
      const wanted=data.rows.find(row=>mediaKey(row.media)===key);
      if(!wanted)return r.state==="not-visible-on-page";
      const m=wanted.media,t=triageMap.get(m.kind==="movie"?m.movieId:m.episodeId);
      return r.state==="reviewed"&&t&&r.eligibility===t.eligibility&&r.queueRelation===t.queueRelation&&r.declaredFile===wanted.declaredFile;
    });
    if(!valid)return false;
    const heading=document.createElement("h4"),note=document.createElement("p"),results=document.createElement("ol");
    heading.textContent=label("Préparation des manquants","Wanted selection review");
    note.textContent=label("Sélection réobservée : aucune recherche ou autre commande autorisée. Un lien absent sur cette page n’est pas une preuve d’absence de transfert.","Selection re-observed: no search or command authorized. No link on this page is not proof of no transfer.");
    for(const entry of p.items){
      const li=document.createElement("li"),target=entry.target;
      const identity=target.kind==="film"?label("Film n°","Film #")+target.movieId:label("Série n°","Series #")+target.seriesId+" S"+target.seasonNumber+" E"+target.episodeNumber;
      const current=data.rows.find(r=>mediaKey(r.media)===targetKey(target));
      const title=current?(current.media.kind==="movie"?current.media.title:current.media.seriesTitle+" · "+current.media.episodeTitle):identity;
      li.textContent=title+" · "+(entry.state==="not-visible-on-page"?label("Identité non retrouvée sur cette page ; aucune substitution","Identity not observed on this page; no substitution"):triageNames[entry.eligibility]+" · "+transferNames[entry.queueRelation]);
      if(showPreference&&current){const pref=personalMap.get(mediaKey(current.media));if(pref?.effectiveExclusion&&pref.effectiveExclusion!=="none")li.append(" · ",label("Exclusion personnelle active","Active personal exclusion"));else if(!pref)li.append(" · ",label("Préférence personnelle non vérifiée","Personal preference not verified"));}
      results.append(li);
    }
    selectionResult.append(heading,note,results);
    return true;
  }
  function reviewTargetedPlan(data,targets,request){
    const p=data.targetedSearchPlan;
    if(!p||p.scope!=="explicit-targeted-search-review"||p.operation!=="targeted-search"||p.execution!=="not-authorized"||p.globalConflicts!=="not-checked"||!["not-checked","owner-observed","unavailable"].includes(p.personalExclusions)||p.nativeCommand!==(item.kind==="radarr"?"MoviesSearch":"EpisodeSearch")||!Array.isArray(p.items)||p.items.length!==targets.length)return false;
    const queueLabels={"complete-identities":label("identités complètes de la file observée","complete observed queue identities"),partial:label("file partielle","partial queue"),ambiguous:label("identités de file ambiguës","ambiguous queue identities"),unavailable:label("file indisponible","queue unavailable")};
    const reasons={"not-visible":label("identité non retrouvée","identity not observed"),"not-monitored":label("non surveillé","not monitored"),"not-missing":label("fichier déclaré présent","file declared present"),"not-eligible":label("métadonnées non éligibles","ineligible metadata"),"quality-profile-unknown":label("profil qualité inconnu","unknown quality profile"),"queue-link":label("lien de file détecté","queue link found"),"queue-incomplete":label("identités de file incomplètes","incomplete queue identities"),"recent-native-search":label("recherche native dans les dernières 24 h","native search within 24 hours"),"native-search-clock-conflict":label("date de recherche future incohérente","inconsistent future search date"),"own-command-unresolved":label("commande personnelle non résolue","unresolved own command"),"recent-local-search":label("recherche locale dans les dernières 24 h","local search within 24 hours"),"journal-unavailable":label("journal indisponible","journal unavailable"),"personal-excluded":label("exclusion personnelle active","active personal exclusion"),"personal-check-unavailable":label("préférences personnelles indisponibles","personal preferences unavailable")};
    if(!Object.hasOwn(queueLabels,p.queueCoverage)||!p.items.every((r,i)=>targetKey(r.target)===targetKey(targets[i])&&["own-unresolved","own-recent","none-observed","unavailable"].includes(r.localConflict)&&["none","ignored","deferred","not-checked","unavailable"].includes(r.personalExclusion)&&(r.qualityProfileId===null||pos(r.qualityProfileId))&&(r.lastSearchAt===null||Number.isFinite(Date.parse(r.lastSearchAt)))&&Array.isArray(r.reasons)&&r.reasons.every(x=>Object.hasOwn(reasons,x))&&new Set(r.reasons).size===r.reasons.length))return false;
    const blocked=p.items.some(r=>r.reasons.length);
    if(request.stage==="prepare"?!(p.state==="prepared"&&!blocked||p.state==="blocked"&&blocked):!["confirmed-preview","changed","expired"].includes(p.state)||p.state==="confirmed-preview"&&(blocked||p.preparationRef!==request.preparationRef))return false;
    const exp=Date.parse(p.expiresAt),hasRef=p.state==="prepared"||p.state==="confirmed-preview";
    if(hasRef&&(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(p.preparationRef)||!Number.isFinite(exp)))return false;
    const h=document.createElement("h4"),warning=document.createElement("p"),itemsList=document.createElement("ol");
    h.textContent=label("Plan de recherche ciblée","Targeted search plan")+" · "+p.nativeCommand;
    warning.textContent=label("Cette préparation ne déclenche aucune recherche. Après un futur lancement, Arr pourrait rechercher et télécharger selon ses propres profils. Conflits globaux non vérifiés. File : ","This preparation starts no search. A future dispatch could make Arr search and download under its own profiles. Global conflicts not checked. Queue: ")+queueLabels[p.queueCoverage]+". "+(p.personalExclusions==="owner-observed"?label("Préférences personnelles observées pour les identités visibles.","Personal preferences observed for visible identities."):p.personalExclusions==="unavailable"?label("Préférences personnelles indisponibles.","Personal preferences unavailable."):label("Exclusions personnelles non vérifiées.","Personal exclusions not checked."));
    for(const entry of p.items){
      const li=document.createElement("li"),target=entry.target;
      li.textContent=(target.kind==="film"?label("Film n°","Film #")+target.movieId:label("Épisode n°","Episode #")+target.episodeId)+" · "+(entry.reasons.length?entry.reasons.map(x=>reasons[x]).join(" · "):label("Candidat à confirmer, non autorisé à exécuter","Candidate for review, not authorized for dispatch"))+" · "+label("Dernière recherche native : ","Native last search: ")+(entry.lastSearchAt?date(entry.lastSearchAt):label("inconnue","unknown"));
      itemsList.append(li);
    }
    selectionResult.append(h,warning,itemsList);
    const statusLine=document.createElement("p");
    statusLine.textContent=p.state==="prepared"?label("Prêt pour confirmer uniquement ce plan de lecture.","Ready to confirm this read-only plan only."):p.state==="confirmed-preview"?label("Plan réobservé et confirmé, aucune commande envoyée.","Plan re-observed and confirmed, no command sent."):p.state==="blocked"?label("Plan bloqué : revoir les motifs avant de préparer une nouvelle sélection.","Plan blocked: review the reasons before preparing a new selection."):label("Plan changé ou expiré : préparer une nouvelle sélection.","Plan changed or expired: prepare a new selection.");
    selectionResult.append(statusLine);
    if(p.state==="prepared"){
      const confirm=document.createElement("button"),deadline=performance.now()+Math.max(0,Math.min(300000,exp-Date.now()));
      confirm.type="button";confirm.textContent=label("Confirmer cette préparation (sans lancer)","Confirm this preparation (no dispatch)");
      confirm.addEventListener("click",()=>{if(!row.isConnected||group?.blocked()||active||performance.now()>=deadline){confirm.disabled=true;return;}confirm.disabled=true;void load(page,targets,{stage:"confirm",preparationRef:p.preparationRef});});
      selectionResult.append(confirm);
    }
    if(p.state==="confirmed-preview"&&item.state==="active-targeted-search"&&targets.length>=1&&targets.length<=25&&p.personalExclusions==="owner-observed"&&p.items.every(r=>r.personalExclusion==="none")){
      const launch=document.createElement("button"),result=document.createElement("p"),deadline=performance.now()+Math.max(0,Math.min(300000,exp-Date.now()));
      launch.type="button";launch.textContent=targets.length===1?label("Lancer maintenant la recherche ciblée","Launch targeted search now"):label("Lancer la recherche groupée (","Launch batch search (")+targets.length+label(" éléments)"," items)");
      result.setAttribute("role","status");
      launch.addEventListener("click",async()=>{
        if(!row.isConnected||group?.blocked()||active||performance.now()>=deadline){launch.disabled=true;return;}
        launch.disabled=true;
        const controller=new AbortController();active=controller;read.disabled=true;syncSelection();
        result.textContent=label("Vérification finale puis envoi éventuel…","Final verification and possible dispatch…");
        try{
          const q={source:item.id,mode:data.mode,monitored:data.monitored,page:data.page,triage:true,selection:targets,targetedSearch:{stage:"confirm",preparationRef:p.preparationRef}};
          const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:targets.length===1?"targeted-search-execute":"targeted-batch-execute",draftId:item.id,query:q})});
          if(!row.isConnected||active!==controller||controller.signal.aborted)return;
          if(!response.ok){result.textContent=label("Résultat non confirmé : consulte le journal avant toute nouvelle recherche.","Result unconfirmed: consult the journal before any new search.");return;}
          const outcome=await response.json();if(active!==controller||controller.signal.aborted)return;
          if(outcome.state==="not-submitted"){result.textContent=label("Recherche non lancée : la confirmation ou le droit a changé.","Search not submitted: confirmation or access changed.");return;}
          if(targets.length>1){
            const outcomes={"accepted":label("Acceptée","Accepted"),"rejected":label("Rejetée","Rejected"),"outcome-unknown":label("Résultat incertain","Unknown outcome"),"not-attempted":label("Non tentée","Not attempted"),"skipped":label("Ignorée après vérification","Skipped after check"),"not-submitted":label("Non envoyée","Not submitted")};
            if(outcome.state!=="batch-result"||outcome.source!==item.id||outcome.batchRef!==p.preparationRef||outcome.entries?.length!==targets.length||outcome.transfer!=="not-checked"||outcome.file!=="not-checked"||!outcome.entries.every((e,i)=>targetKey(e.target)===targetKey(targets[i])&&Object.hasOwn(outcomes,e.outcome)&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(e.operationId)&&(e.outcome==="accepted"?pos(e.nativeCommandId):e.nativeCommandId===undefined))){
              result.textContent=label("Résultat groupé non confirmé. Consulte le journal avec la référence ","Batch outcome unverified. Consult the journal using reference ")+p.preparationRef;return;
            }
            result.textContent=label("Lot terminé ou arrêté · référence ","Batch finished or stopped · reference ")+p.preparationRef+label(" · Aucun téléchargement ni fichier confirmé. Les éléments non tentés ne sont jamais repris automatiquement."," · No download or file confirmed. Unattempted items are never resumed automatically.");
            const summary=document.createElement("ol");
            for(const e of outcome.entries){const line=document.createElement("li");line.textContent=(e.target.kind==="film"?label("Film n°","Film #")+e.target.movieId:label("Épisode n°","Episode #")+e.target.episodeId)+" · "+outcomes[e.outcome]+(e.nativeCommandId?label(" · Commande n° "," · Command #")+e.nativeCommandId:"");summary.append(line);}
            selectionResult.append(summary);return;
          }
          const r=outcome.result;
          if(outcome.state==="journal-result"&&r?.receipt?.state==="accepted"&&Number.isSafeInteger(r.receipt.nativeCommandId)&&r.receipt.nativeCommandId>0)
            result.textContent=label("Commande acceptée par Arr : n° ","Command accepted by Arr: #")+r.receipt.nativeCommandId+label(". Aucun téléchargement ni fichier confirmé.",". No download or file confirmed.");
          else if(outcome.state==="journal-result"&&["target-unresolved","held","not-visible","conflict"].includes(r?.state))
            result.textContent=label("Recherche non lancée : conflit, permission ou journal bloquant.","Search not submitted: conflict, access, or journal hold.");
          else result.textContent=label("Résultat incertain ou déjà enregistré : consulte le journal, ne relance pas.","Uncertain or already recorded result: consult the journal, do not retry.");
        }catch{if(active===controller&&!controller.signal.aborted)result.textContent=label("Résultat non confirmé : consulte le journal avant toute nouvelle recherche.","Result unconfirmed: consult the journal before any new search.");}
        finally{if(active===controller){active=undefined;read.disabled=false;syncSelection();}}
      });
      const caution=document.createElement("p");caution.textContent=targets.length===1?label("Ce bouton envoie une commande native. Arr peut rechercher et télécharger selon ses propres profils et réglages.","This button submits a native command. Arr may search and download under its own profiles and settings."):label("Recherche groupée en série, arrêt en cas d’incertitude ou autorisation retirée, résultat partiel possible. Arr peut télécharger selon ses profils. Référence du lot : ","Sequential batch search; stops on uncertain outcome or revoked approval. Partial result possible. Arr may download under its profiles. Batch reference: ")+p.preparationRef;
      selectionResult.append(caution,launch,result);
    }
    return true;
  }
  const validPreference=p=>p&&["low","normal","high"].includes(p.priority)&&["none","ignored","deferred"].includes(p.exclusion)&&["none","ignored","deferred"].includes(p.effectiveExclusion)&&typeof p.expired==="boolean"&&(p.expired?p.exclusion==="deferred"&&p.effectiveExclusion==="none":p.exclusion===p.effectiveExclusion);
  function setPersonal(data){
    personalMap.clear();localObserved=false;
    const local=data.personalPreferences,keys=new Set(data.rows.map(r=>mediaKey(r.media)).filter(Boolean));
    if(showPreference&&local?.state==="observed"&&Array.isArray(local.entries)&&local.entries.length<=keys.size){
      const seen=new Set();
      for(const p of local.entries){
        const key=targetKey(p.target);
        if(!key||!keys.has(key)||seen.has(key)||!validPreference(p)){personalMap.clear();return;}
        seen.add(key);personalMap.set(key,p);
      }
      localObserved=seen.size===keys.size;
      if(!localObserved)personalMap.clear();
    }
  }
  function setTriage(data){
    triageMap.clear();const t=data.triage;
    if(!t||t.scope!=="wanted-page-and-first-queue-page"||!Array.isArray(t.rows)||t.rows.length!==data.rows.length)return false;
    const available=data.transferEvidence==="first-queue-page-checked";
    if(available?(!Number.isSafeInteger(t.queueTotalRecords)||t.queueTotalRecords<0||t.queueRowsObserved!==Math.min(25,t.queueTotalRecords)||!Number.isFinite(Date.parse(t.queueObservedAt))):(data.transferEvidence!=="queue-page-unavailable"||t.queueTotalRecords!==null||t.queueRowsObserved!==null||t.queueObservedAt!==null))return false;
    const countEligibility=Object.fromEntries(Object.keys(triageNames).map(k=>[k,0])),countQueue=Object.fromEntries(Object.keys(transferNames).map(k=>[k,0]));
    for(let i=0;i<t.rows.length;i++){
      const e=t.rows[i],m=data.rows[i].media,n=m.kind==="movie"?m.movieId:m.episodeId;
      if(e.nativeId!==n||!Object.hasOwn(triageNames,e.eligibility)||!Object.hasOwn(transferNames,e.queueRelation)||(e.daysSinceAir!==null&&(!Number.isSafeInteger(e.daysSinceAir)||e.daysSinceAir<0))||(available?e.queueRelation==="unavailable":e.queueRelation!=="unavailable")){triageMap.clear();return false;}
      triageMap.set(n,e);countEligibility[e.eligibility]++;countQueue[e.queueRelation]++;
    }
    if(!Object.keys(countEligibility).every(k=>t.eligibilityCounts?.[k]===countEligibility[k])||!Object.keys(countQueue).every(k=>t.queueCounts?.[k]===countQueue[k])){triageMap.clear();return false;}
    triageFilter.disabled=false;
    triageSummary.textContent=label("Analyse de cette page : ","Review of this page: ")+countEligibility["eligible-metadata"]+label(" candidats selon métadonnées · "," metadata candidates · ")+countQueue["reported-exact"]+label(" liens exacts · "," exact links · ")+countQueue["reported-series-only"]+label(" liens de série ambigus. "," ambiguous series links. ")+(available?label("File : première page, ","Queue: first page, ")+t.queueRowsObserved+" / "+t.queueTotalRecords:label("File indisponible.","Queue unavailable."))+label(" Aucun résultat ne prouve la possibilité de recherche."," No result establishes search actionability.");
    return true;
  }
  function setTotals(data){
    const t=data.sourceSummary,expected=[["missing",true],["missing",false],["cutoff",true],["cutoff",false]];
    if(!t||t.scope!=="source-native-list-counts"||!Array.isArray(t.buckets)||t.buckets.length!==4)return false;
    const valid=t.buckets.every((b,i)=>b.mode===expected[i][0]&&b.monitored===expected[i][1]&&(b.totalRecords===null?b.observedAt===null:Number.isSafeInteger(b.totalRecords)&&b.totalRecords>=0&&Number.isFinite(Date.parse(b.observedAt))));
    const own=t.buckets.find(b=>b.mode===data.mode&&b.monitored===data.monitored);
    if(!valid||own?.totalRecords!==data.totalRecords||own.observedAt!==data.observedAt||t.state!==(t.buckets.every(b=>b.totalRecords!==null)?"observed":"partial"))return false;
    totalsSummary.textContent=label("Totaux natifs de cette source (observations successives, non dédupliqués) : ","Native totals for this source (sequential observations, not deduplicated): ")+t.buckets.map(b=>(b.mode==="missing"?label("Manquants","Missing"):label("Qualité cible","Cutoff"))+" ("+(b.monitored?label("surveillés","monitored"):label("non surveillés","unmonitored"))+") : "+(b.totalRecords===null?label("indisponible","unavailable"):b.totalRecords)).join(" · ");
    return true;
  }
  function renderRows(){
    if(!pageData||group?.blocked())return;
    const data=pageData;
    list.replaceChildren();
    preferenceFilter.disabled=preferenceOrder.disabled=!localObserved;
    let visible=[...data.rows];
    if(data.triage&&triageFilter.value!=="all"){const f=triageFilter.value;visible=visible.filter(entry=>{const m=entry.media,r=triageMap.get(m.kind==="movie"?m.movieId:m.episodeId);return f==="candidate"?r?.eligibility==="eligible-metadata":f==="candidate-unlinked"?r?.eligibility==="eligible-metadata"&&r?.queueRelation==="not-observed-first-page":f==="queue"?r?.queueRelation==="reported-exact"||r?.queueRelation==="reported-series-only":r?.eligibility!=="eligible-metadata";});}
    if(showPreference&&localObserved){
      const wanted=preferenceFilter.value;
      if(wanted!=="all")visible=visible.filter(entry=>{const p=personalMap.get(mediaKey(entry.media));return wanted==="hide"?(!p||p.effectiveExclusion==="none"):!!p&&p.effectiveExclusion!=="none";});
      if(preferenceOrder.value==="priority"){const ranks={high:0,normal:1,low:2};visible.sort((a,b)=>(ranks[personalMap.get(mediaKey(a.media))?.priority]??3)-(ranks[personalMap.get(mediaKey(b.media))?.priority]??3));}
      const unknown=data.rows.filter(r=>!personalMap.has(mediaKey(r.media))).length;
      preferenceNote.textContent=label("Affichées sur cette page : ","Shown on this page: ")+visible.length+" / "+data.rows.length+(unknown?label(" · préférences non vérifiables : "," · preferences unavailable: ")+unknown:"");
    }else if(showPreference)preferenceNote.textContent=label("Préférences de la page indisponibles ; aucun filtre personnel appliqué.","Page preferences unavailable; no personal filter applied.");
      const visibleKeys=new Set(visible.map(e=>mediaKey(e.media)).filter(Boolean));
      for(const key of selected.keys())if(!visibleKeys.has(key))selected.delete(key);
      syncSelection();
      for(const entry of visible){
        const m=entry.media,li=document.createElement("li");li.textContent=m.kind==="movie"?m.title+" (#"+m.movieId+")":m.seriesTitle+" · S"+m.seasonNumber+" E"+m.episodeNumber+" · "+m.episodeTitle+" (#"+m.episodeId+")";
        const identity=exactTarget(m),key=targetKey(identity);
        if(key){const cb=document.createElement("input"),cbLabel=document.createElement("label");cb.type="checkbox";cb.checked=selected.has(key);cb.setAttribute("aria-label",label("Sélectionner ","Select ")+(m.kind==="movie"?m.title:m.seriesTitle+" S"+m.seasonNumber+" E"+m.episodeNumber));cb.addEventListener("change",()=>{scheduled?.reset();selectionResult.replaceChildren();if(cb.checked){if(selected.size>=25){cb.checked=false;return;}selected.set(key,identity);}else selected.delete(key);syncSelection();});cbLabel.append(cb," ",label("Sélectionner","Select"));li.prepend(cbLabel," · ");}
        li.append(" · ",entry.declaredFile==="absent"?label("Fichier déclaré absent","Declared missing file"):label("Qualité cible non atteinte selon Arr","Cutoff unmet per Arr"));
        if(m.kind==="movie")li.append(" · ",m.availability==="reported-available"?label("Disponibilité native oui","Native available"):m.availability==="reported-not-available"?label("Disponibilité native non","Native unavailable"):label("Disponibilité inconnue","Availability unknown"));
        else li.append(" · ",m.airing==="aired"?label("Diffusé","Aired"):m.airing==="future"?label("À venir","Future"):label("Diffusion inconnue","Air date unknown")," · ",date(m.airAt),m.seasonNumber===0?label(" · spécial"," · special"):"");
        if(data.triage){const t=triageMap.get(m.kind==="movie"?m.movieId:m.episodeId);if(t){li.append(" · ",triageNames[t.eligibility]," · ",transferNames[t.queueRelation]);if(t.daysSinceAir!==null)li.append(" · ",label("Depuis diffusion : ","Since air date: ")+t.daysSinceAir+label(" j"," days"));}}
        if(showPreference){
          const p=personalMap.get(mediaKey(m));
          li.append(" · ",p?label("Priorité : ","Priority: ")+({high:label("Haute","High"),normal:label("Normale","Normal"),low:label("Basse","Low")})[p.priority]+" · "+(p.expired?label("Report expiré","Deferral expired"):p.effectiveExclusion==="ignored"?label("Ignoré personnellement","Personally ignored"):p.effectiveExclusion==="deferred"?label("Différé personnellement","Personally deferred"):label("Aucune exclusion personnelle","No personal exclusion")):label("Préférence non vérifiable","Preference unavailable"));
        }
        if(pos(m.qualityProfileId)){li.append(" · "+label("Profil n°","Profile #")+m.qualityProfileId);
          const profile=document.createElement("button");profile.type="button";profile.textContent=label("Voir le profil de qualité","View quality profile");profile.addEventListener("click",()=>showProfile(m.qualityProfileId));li.append(" ",profile);}
        if(m.kind==="movie"||m.episodeNumber>0){const review=document.createElement("button");review.type="button";review.textContent=label("Analyser la qualité","Review quality");review.addEventListener("click",()=>showTarget(m.kind==="movie"?{kind:"film",movieId:m.movieId,...(pos(m.tmdbId)?{tmdbId:m.tmdbId}:{})}:{kind:"episode",seriesId:m.seriesId,episodeId:m.episodeId,seasonNumber:m.seasonNumber,episodeNumber:m.episodeNumber}));li.append(" ",review);}
        if(showPreference&&(m.kind==="movie"||m.episodeNumber>0)){
          const preference=document.createElement("button");preference.type="button";preference.textContent=label("Priorité et exclusion","Priority and exclusion");preference.addEventListener("click",()=>showPreference(m.kind==="movie"?{kind:"film",movieId:m.movieId,...(pos(m.tmdbId)?{tmdbId:m.tmdbId}:{})}:{kind:"episode",seriesId:m.seriesId,episodeId:m.episodeId,seasonNumber:m.seasonNumber,episodeNumber:m.episodeNumber}));li.append(" ",preference);
        }
        if(entry.lastSearchAt!==null)li.append(" · "+label("Dernière recherche déclarée : ","Reported last search: ")+date(entry.lastSearchAt));
        list.append(li);
      }
  }
  function updatePreference(target,preference){
    if(!pageData||!showPreference||group?.blocked())return;
    selectionResult.replaceChildren();
    const key=targetKey(target);
    if(!key||!pageData.rows.some(entry=>mediaKey(entry.media)===key))return;
    if(validPreference(preference))personalMap.set(key,{priority:preference.priority,exclusion:preference.exclusion,effectiveExclusion:preference.effectiveExclusion,expired:preference.expired});
    else {personalMap.delete(key);localObserved=false;}
    renderRows();
  }
  async function load(requestedPage,targets,searchRequest){
    if(!csrf||!row.isConnected||group?.blocked()||!panel.open)return;
    const requestedMode=mode.value,monitored=scope.value==="true",triage=triageCheck.checked||!!targets,sourceTotals=totalsCheck.checked&&!searchRequest;reset();const controller=new AbortController();active=controller;read.disabled=true;status.textContent=label("Lecture en cours…","Reading…");
    const current=()=>active===controller&&row.isConnected&&panel.open&&!group?.blocked()&&!controller.signal.aborted;
    const unavailable=()=>{if(current())status.textContent=label("Liste indisponible.","List unavailable.");};
    try {
      const response=await fetchRead("${privateWebWantedPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,mode:requestedMode,monitored,page:requestedPage,...(triage?{triage:true}:{}),...(sourceTotals?{sourceTotals:true}:{}),...(targets?{selection:targets}:{}),...(searchRequest?{targetedSearch:searchRequest}:{})})});
      if(!current())return;if(response.status===401||response.status===403){group?.sessionUnavailable();reset();return;}
      if(!response.ok)return unavailable();const data=await response.json();if(!current())return;
      if(data.state!=="observed"||data.kind!==item.kind||data.page!==requestedPage||data.mode!==requestedMode||data.monitored!==monitored||(triage?!["first-queue-page-checked","queue-page-unavailable"].includes(data.transferEvidence):data.transferEvidence!=="not-checked"||data.triage!==undefined)||data.diskEvidence!=="not-checked"||data.actionability!=="not-established"||!Array.isArray(data.rows)||!Number.isSafeInteger(data.totalRecords)||data.totalRecords<0||data.rows.length!==Math.min(25,Math.max(0,data.totalRecords-(requestedPage-1)*25))||data.nextPage!==(requestedPage<100&&requestedPage*25<data.totalRecords?requestedPage+1:null))return unavailable();
      const ids=new Set();
      for(const entry of data.rows){
        const m=entry.media;if(entry.monitored!==monitored||entry.declaredFile!==(requestedMode==="missing"?"absent":"present")||entry.evidence!==(requestedMode==="missing"?"native-missing":"native-cutoff-unmet"))return unavailable();
        if(item.kind==="radarr"){
          if(m?.kind!=="movie"||!pos(m.movieId)||typeof m.title!=="string"||!["reported-available","reported-not-available","unknown"].includes(m.availability)||ids.has(m.movieId))return unavailable();ids.add(m.movieId);
        }else{
          if(m?.kind!=="episode"||!pos(m.episodeId)||!pos(m.seriesId)||typeof m.seriesTitle!=="string"||typeof m.episodeTitle!=="string"||!Number.isSafeInteger(m.seasonNumber)||m.seasonNumber<0||!Number.isSafeInteger(m.episodeNumber)||m.episodeNumber<0||typeof m.seriesMonitored!=="boolean"||typeof m.episodeMonitored!=="boolean"||(m.seriesMonitored&&m.episodeMonitored)!==monitored||!["aired","future","unknown"].includes(m.airing)||ids.has(m.episodeId))return unavailable();ids.add(m.episodeId);
        }
      }
      const future=data.rows.filter(r=>r.media.kind==="episode"&&r.media.airing==="future").length,specials=data.rows.filter(r=>r.media.kind==="episode"&&r.media.seasonNumber===0).length,unknown=data.rows.filter(r=>r.media.kind==="episode"?r.media.airing==="unknown":r.media.availability==="unknown").length;
      status.textContent=label("Page ","Page ")+requestedPage+" · "+data.totalRecords+label(" entrées signalées par cette source"," entries reported by this source")+" · "+date(data.observedAt);
      counts.textContent=label("Cette page : ","This page: ")+data.rows.length+label(" entrées · futurs : "," entries · future: ")+future+label(" · spéciaux : "," · specials: ")+specials+label(" · disponibilité inconnue : "," · availability unknown: ")+unknown;
      if(triage&&!setTriage(data))return unavailable();if(sourceTotals?!setTotals(data):data.sourceSummary!==undefined)return unavailable();pageData=data;setPersonal(data);if(targets?!reviewSelection(data,targets):data.selectionPreview!==undefined)return unavailable();if(searchRequest?!reviewTargetedPlan(data,targets,searchRequest):data.targetedSearchPlan!==undefined)return unavailable();renderRows();
      page=requestedPage;nextPage=data.nextPage;prev.disabled=page<=1;next.disabled=nextPage===null;expiry=setTimeout(reset,60000);
    }catch{unavailable();}finally{if(active===controller){active=undefined;read.disabled=false;syncSelection();}}
  }
  mode.addEventListener("change",reset);scope.addEventListener("change",reset);read.addEventListener("click",()=>void load(1));prev.addEventListener("click",()=>{if(page>1)void load(page-1);});next.addEventListener("click",()=>{if(nextPage!==null)void load(nextPage);});panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  preferenceOrder.addEventListener("change",renderRows);preferenceFilter.addEventListener("change",renderRows);triageCheck.addEventListener("change",reset);totalsCheck.addEventListener("change",reset);triageFilter.addEventListener("change",renderRows);
  panel.append(heading,hint,modeLabel," ",scopeLabel," ",triageLabel," ",totalsLabel," ",read,status,counts,totalsSummary,triageSummary,triageFilterLabel);
  if(showPreference)panel.append(orderLabel," ",filterLabel,preferenceNote);
  prepareSelection.addEventListener("click",()=>{if(selected.size&&pageData&&!group?.blocked()){const targets=[...selected.values()];triageCheck.checked=true;void load(page,targets);}});
  planSelection.addEventListener("click",()=>{if(selected.size&&pageData&&!group?.blocked()){const targets=[...selected.values()];triageCheck.checked=true;totalsCheck.checked=false;void load(page,targets,{stage:"prepare"});}});
  panel.append(list,selectionCount,prepareSelection," ",planSelection,selectionResult,prev," ",next);if(scheduled)panel.append(scheduled.panel);reset();return {panel,reset,updatePreference};
}

function makePrivateHistoryPanel(row, item, group, fetchRead=fetch) {
  const panel = document.createElement("details");
  const french = fixtureLocale() === "fr";
  const label = (fr,en) => french?fr:en;
  const summary=document.createElement("summary");
  summary.textContent=label("Historique des téléchargements","Download history");
  const hint=document.createElement("p");
  hint.textContent=label("Événements natifs signalés par Arr, sans preuve de fichier actuel ni lien établi avec une commande ArrPilot. Filtre natif appliqué avant pagination.",
    "Native events reported by Arr, not proof of a current file or correlation with an ArrPilot command. Native filter applies before pagination.");
  const filters=privateNativeHistoryFilterControls(label,()=>reset());
  const filterSelect=filters.nodes[0].querySelector("select");
  const search=document.createElement("button"); search.type="button"; search.textContent=label("Lire l’historique","Read history");
  const back=document.createElement("button");back.type="button";back.textContent=label("Retour à l’historique général","Back to general history");back.hidden=true;
  const status=document.createElement("p"); status.setAttribute("role","status");
  const pageSummary=document.createElement("p"),identityGroups=document.createElement("div");
  identityGroups.setAttribute("aria-label",label("Rapprochements dans l’historique","History identity groups"));
  const list=document.createElement("ul");
  const previous=document.createElement("button");previous.type="button";previous.textContent=label("Page précédente","Previous page");
  const next=document.createElement("button");next.type="button";next.textContent=label("Page suivante","Next page");
  const events=privateHistoryEventLabels(label);
  let active, expiry, page=1, nextPage=null, related;
  function reset(){
    active?.abort();active=undefined;clearTimeout(expiry);list.replaceChildren();status.textContent=pageSummary.textContent="";identityGroups.replaceChildren();
    previous.disabled=next.disabled=true;search.disabled=group?.blocked()??false;page=1;nextPage=null;related=undefined;back.hidden=true;filterSelect.disabled=false;
  }
  function time(value){
    const datetime=new Date(typeof value==="string"?value:"invalid");
    if(!Number.isFinite(datetime.getTime()))return label("Date inconnue","Unknown date");
    const node=document.createElement("time");node.dateTime=datetime.toISOString();
    node.textContent=new Intl.DateTimeFormat(french?"fr-FR":"en",{dateStyle:"short",timeStyle:"medium",timeZone:"UTC"}).format(datetime)+" UTC";
    return node;
  }
  const id=(value)=>Number.isSafeInteger(value)&&value>0?String(value):"?";
  function mediaName(media){
    if(media?.kind==="movie")return typeof media.title==="string"?media.title:label("Film #","Movie #")+id(media.movieId);
    if(media?.kind==="episode")return (typeof media.seriesTitle==="string"?media.seriesTitle:label("Série #","Series #")+id(media.seriesId))+
      " · "+(typeof media.episodeTitle==="string"?media.episodeTitle:label("Épisode #","Episode #")+id(media.episodeId));
    return label("Média inconnu","Unknown media");
  }
  async function load(requestedPage, anchor){
    if(!csrf||!row.isConnected||group?.blocked()||!panel.open)return;
    reset();related=anchor;back.hidden=!anchor;filterSelect.disabled=!!anchor;const requestedFilters=anchor?undefined:filters.value();const controller=new AbortController();active=controller;search.disabled=true;
    status.textContent=label("Lecture en cours…","Reading…");
    const current=()=>active===controller&&row.isConnected&&panel.open&&!group?.blocked()&&!controller.signal.aborted;
    const unavailable=()=>{if(current())status.textContent=label("Historique indisponible.","History unavailable.");};
    try {
      const response=await fetchRead("${privateWebHistoryPath}",{
        method:"POST",cache:"no-store",signal:controller.signal,
        headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},
        body:JSON.stringify({source:item.id,page:requestedPage,...(requestedFilters?{filters:requestedFilters}:{}),...(anchor?{relatedTo:anchor}:{})}),
      });
      if(!current())return;
      if(response.status===401||response.status===403){group?.sessionUnavailable();reset();status.textContent=label("Accès à vérifier de nouveau.","Check access again.");return;}
      if(!response.ok)return unavailable();
      const data=await response.json();
      if(!current())return;
      if(data.state!=="observed"||data.kind!==item.kind||data.page!==requestedPage||!matchesPrivateNativeFilters(data,requestedFilters,false)||
         !Number.isSafeInteger(data.totalRecords)||data.totalRecords<0||
         !Array.isArray(data.rows)||data.rows.length>25||
         (data.nextPage!==null&&data.nextPage!==requestedPage+1))return unavailable();
      const transfer=data.relatedHistory;
      if(anchor){
        if(!transfer||transfer.identity!=="same-source-native-transfer-and-media"||transfer.anchor?.page!==anchor.page)return unavailable();
        if(anchor.queueId!==undefined){
          if(transfer.anchor.queueId!==anchor.queueId||transfer.anchor.eventId!==undefined||transfer.anchor.filters?.nativeStatus!==anchor.filters?.nativeStatus||transfer.anchor.filters?.protocol!==anchor.filters?.protocol)return unavailable();
        }else if(transfer.anchor.eventId!==anchor.eventId||transfer.anchor.queueId!==undefined||transfer.anchor.filters?.event!==anchor.filters?.event)return unavailable();
        const media=transfer.media, positive=value=>Number.isSafeInteger(value)&&value>0&&value<=2147483647;
        if(!media||(item.kind==="radarr"?(media.kind!=="movie"||!positive(media.movieId)):(media.kind!=="episode"||!positive(media.seriesId)||!positive(media.episodeId))))return unavailable();
        if(data.rows.some(entry=>media.kind==="movie"?entry.media?.kind!=="movie"||entry.media.movieId!==media.movieId:entry.media?.kind!=="episode"||entry.media.seriesId!==media.seriesId||entry.media.episodeId!==media.episodeId))return unavailable();
      }else if(transfer!==undefined)return unavailable();
      const proof=checkedNativeHistoryGroups(data);if(proof===null)return unavailable();
      const groupedIds=new Set(proof.groups.flatMap(g=>g.eventIds));
      page=requestedPage;nextPage=data.nextPage;
      status.textContent=data.totalRecords===0?label("Aucun événement signalé.","No events reported."):
        label("Page ","Page ")+page+" · "+data.totalRecords+label(" événements signalés"," reported events");
      status.append(" · ",time(data.observedAt));
      if(anchor)status.append(" · "+(anchor.queueId!==undefined?label("Même transfert déclaré (file, entrée n°","Same reported transfer (queue entry #")+anchor.queueId:label("Même transfert déclaré (événement n°","Same reported transfer (event #")+anchor.eventId)+label("). Ni état final ni fichier prouvé.","). Neither final state nor file proven."));
      if(requestedFilters)status.append(" · "+label("filtré par Arr","filtered by Arr"));
      if(data.beyondPageLimit)status.append(" · "+label("Limite de 100 pages.","100-page limit."));
      appendPrivatePageSummary(pageSummary,data,false,label,french);
      appendNativeHistoryGroups(identityGroups,proof,events,label);
      for(const entry of data.rows){
        const li=document.createElement("li"),name=document.createElement("span");
        name.textContent=mediaName(entry.media);
        const event=Object.hasOwn(events,entry.event)?events[entry.event]:events.unknown;
        li.append(time(entry.occurredAt)," · ",name," · ",event);
        if([480,576,720,1080,2160].includes(entry.reportedResolution))
          li.append(" · "+label("Résolution déclarée : ","Reported resolution: ")+entry.reportedResolution+"p");
        if(groupedIds.has(entry.eventId))li.append(" · ",label("Événement n°","Event #")+entry.eventId);
        if(!anchor&&["grab-recorded","import-recorded","failure-recorded","ignored-recorded"].includes(entry.event)&&Number.isSafeInteger(entry.eventId)&&entry.eventId>0&&entry.eventId<=2147483647){
          const detail=document.createElement("button");detail.type="button";detail.textContent=label("Voir les événements de ce transfert","View events for this transfer");
          detail.addEventListener("click",()=>void load(1,{page:requestedPage,eventId:entry.eventId,...(requestedFilters?{filters:requestedFilters}:{})}));
          li.append(" ",detail);
        }
        list.append(li);
      }
      previous.disabled=page<=1;next.disabled=nextPage===null;expiry=setTimeout(reset,60000);
    }catch{unavailable();}
    finally{if(active===controller){active=undefined;search.disabled=false;}}
  }
  search.addEventListener("click",()=>void load(1));
  back.addEventListener("click",()=>void load(related?.queueId!==undefined?1:related?.page??1));
  previous.addEventListener("click",()=>{if(page>1)void load(page-1,related);});
  next.addEventListener("click",()=>{if(nextPage!==null)void load(nextPage,related);});
  panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  panel.append(summary,hint,...filters.nodes," ",search," ",back,status,pageSummary,identityGroups,list,previous," ",next);
  reset();return {panel,reset,showFromQueue(anchor){
    if(!row.isConnected||group?.blocked())return;
    panel.open=true;void load(1,anchor);summary.focus();
  }};
}

function makePrivateMediaEvidencePanel(row, item, group, fetchRead=fetch, activeSource=false) {
  const panel=document.createElement("details");
  const french=fixtureLocale()==="fr", label=(fr,en)=>french?fr:en;
  const summary=document.createElement("summary");
  summary.textContent=label("Suivi d’un média","Media download evidence");
  const hint=document.createElement("p");
  hint.textContent=label("Choisis un identifiant natif de cette source (pas TMDB/TVDB). Les observations concernent le même média. Les liens éventuels reposent sur une identité native exacte dans les deux pages, sans prouver une commande ArrPilot ni un fichier sur le disque.",
    "Enter a native ID from this source, not TMDB/TVDB. Observations refer to the same media. Any links use exact native identity on the two pages, not proof of an ArrPilot command or a file on disk.");
  const field=document.createElement("label"), input=document.createElement("input");
  field.textContent=item.kind==="radarr"?label("Identifiant natif du film","Native movie ID"):label("Identifiant natif de la série","Native series ID");
  input.type="number";input.min="1";input.max="2147483647";input.step="1";field.append(" ",input);
  const read=document.createElement("button"); read.type="button";read.textContent=label("Lire le suivi","Read evidence");
  const status=document.createElement("p");status.setAttribute("role","status");
  const diagnose=document.createElement("button"),diagnosticRows=document.createElement("ul");
  diagnose.type="button";diagnose.textContent=label("Diagnostiquer ce média","Diagnose this media");
  diagnosticRows.setAttribute("aria-label",label("Constats du diagnostic","Diagnosis findings"));
  const diagnosticLabels={
    "file-reported":["Fichier déclaré par Arr","File reported by Arr"],"file-none":["Aucun fichier déclaré","No file reported"],"file-unknown":["État fichier inconnu","Unknown file state"],
    "series-files-reported":["Fichiers d’épisodes déclarés","Episode files reported"],"series-files-none":["Aucun fichier d’épisode déclaré","No episode files reported"],"series-files-unknown":["Fichiers d’épisodes inconnus","Unknown episode files"],
    "monitoring-on":["Suivi global actif","Global monitoring enabled"],"monitoring-off":["Suivi global désactivé","Global monitoring disabled"],"monitoring-unknown":["Suivi global inconnu","Unknown global monitoring"],
    "profile-reported":["Identifiant de profil déclaré","Reported quality profile ID"],"profile-unknown":["Profil inconnu","Unknown profile"],
    "future-theatrical-date":["Date cinéma future déclarée","Reported future theatrical date"],"future-digital-date":["Date numérique future déclarée","Reported future digital date"],"future-physical-date":["Date physique future déclarée","Reported future physical date"],
    "queue-unavailable":["File indisponible","Queue unavailable"],"queue-partial":["File partielle","Partial queue"],"queue-empty":["File vide signalée","Empty queue reported"],"queue-active":["Éléments actifs ou en attente","Active or waiting items"],"queue-blocked":["Éléments bloqués ou en avertissement","Blocked or warning items"],"queue-failure":["Éléments en échec","Failed items"],"queue-paused":["Éléments en pause","Paused items"],
    "history-unavailable":["Historique indisponible","History unavailable"],"history-partial":["Historique partiel","Partial history"],"history-empty":["Historique vide signalé","Empty history reported"],"history-failures":["Échecs sur la page","Failures on page"],"history-imports":["Imports signalés sur la page","Imports reported on page"]
  };
  const certaintyLabels={reported:["Fait remonté","Reported fact"],derived:["Dérivé","Derived"],unknown:["Inconnu","Unknown"]};
  const severityLabels={information:["Information","Information"],warning:["Avertissement","Warning"],error:["Erreur","Error"]};
  const adviceLabels={none:["Aucune action proposée","No action proposed"],"check-monitoring":["Vérifier le suivi dans Arr","Check monitoring in Arr"],"check-profile":["Consulter le profil dans Arr","Check profile in Arr"],"check-arr-media":["Consulter le média dans Arr","Check media in Arr"],"check-arr-queue":["Consulter la file dans Arr","Check queue in Arr"],"check-arr-history":["Consulter l’historique dans Arr","Check history in Arr"],"wait-for-observation":["Attendre une observation","Wait for observation"]};
  const media=document.createElement("p"), links=document.createElement("p");
  links.setAttribute("aria-label",label("Liens entre file et historique","Queue and history links"));
  const id=()=>Number(input.value);
  const valid=()=>Number.isSafeInteger(id())&&id()>0&&id()<=2147483647&&!group?.blocked();
  let active,expiry;
  function section(fr,en) {
    const host=document.createElement("section"), h=document.createElement("h4"), state=document.createElement("p"), pageSummary=document.createElement("p"), identityGroups=document.createElement("div"), list=document.createElement("ul");
    h.textContent=label(fr,en);host.setAttribute("aria-label",h.textContent);
    const prev=document.createElement("button"),next=document.createElement("button");
    prev.type=next.type="button";prev.textContent=label("Page précédente","Previous page");next.textContent=label("Page suivante","Next page");
    host.append(h,state,pageSummary,identityGroups,list,prev," ",next);
    return {host,state,pageSummary,identityGroups,list,prev,next,page:1,nextPage:null};
  }
  const queue=section("File du média","Media queue"), history=section("Historique du média","Media history");
  const queueFilters=privateNativeQueueFilterControls(label,()=>reset()),historyFilters=privateNativeHistoryFilterControls(label,()=>reset());
  queue.host.prepend(...queueFilters.nodes);history.host.prepend(...historyFilters.nodes);

  function reset(){
    active?.abort();active=undefined;clearTimeout(expiry);status.textContent=media.textContent=links.textContent="";
    for(const part of [queue,history]){part.state.textContent=part.pageSummary.textContent="";part.list.replaceChildren();part.identityGroups.replaceChildren();part.page=1;part.nextPage=null;part.prev.disabled=part.next.disabled=true;}
    diagnosticRows.replaceChildren();read.disabled=diagnose.disabled=!valid();
  }
  function time(value){
    const datetime=new Date(typeof value==="string"?value:"invalid");
    if(!Number.isFinite(datetime.getTime()))return label("Date inconnue","Unknown date");
    const node=document.createElement("time");node.dateTime=datetime.toISOString();
    node.textContent=new Intl.DateTimeFormat(french?"fr-FR":"en",{dateStyle:"short",timeStyle:"medium",timeZone:"UTC"}).format(datetime)+" UTC";
    return node;
  }
  const events=privateHistoryEventLabels(label);
  function render(part,data,requestedPage,isQueue,requestedFilters,linkedIds) {
    if(data?.state!=="observed"||data.kind!==item.kind||data.page!==requestedPage||!matchesPrivateNativeFilters(data,requestedFilters,isQueue)||
      !Number.isSafeInteger(data.totalRecords)||data.totalRecords<0||!Array.isArray(data.rows)||data.rows.length>25||
      (data.nextPage!==null&&data.nextPage!==requestedPage+1)){
      part.state.textContent=label("Lecture indisponible.","Read unavailable.");return false;
    }
    if(!isQueue){
      const proof=checkedNativeHistoryGroups(data);
      if(proof===null){part.state.textContent=label("Lecture indisponible.","Read unavailable.");return false;}
      appendNativeHistoryGroups(part.identityGroups,proof,events,label);
      for(const g of proof.groups)for(const id of g.eventIds)linkedIds.add(id);
    }
    part.page=requestedPage;part.nextPage=data.nextPage;
    part.state.textContent=data.totalRecords===0?label("Aucune entrée signalée.","No entries reported."):
      label("Page ","Page ")+part.page+" · "+data.totalRecords+label(" entrées signalées"," reported entries");
    part.state.append(" · ",time(data.observedAt));
    if(requestedFilters)part.state.append(" · "+label("filtré par Arr","filtered by Arr"));
    if(data.beyondPageLimit)part.state.append(" · "+label("Limite de 100 pages.","100-page limit."));
    appendPrivatePageSummary(part.pageSummary,data,isQueue,label,french);
    for(const entry of data.rows){
      const li=document.createElement("li");
      if(isQueue){
        appendPrivateQueueObservation(li,entry,label,french);
      }else{
        const title=entry.media?.kind==="episode"&&typeof entry.media.episodeTitle==="string"?entry.media.episodeTitle:"";
        li.append(time(entry.occurredAt)," · ",Object.hasOwn(events,entry.event)?events[entry.event]:events.unknown,title?" · "+title:"");
      }
      const rowId=isQueue?entry.queueId:entry.eventId;
      if(linkedIds.has(rowId))li.append(" · ",label(isQueue?"File n°":"Événement n°",isQueue?"Queue #":"Event #")+rowId);
      part.list.append(li);
    }
    part.prev.disabled=requestedPage<=1;part.next.disabled=part.nextPage===null;return true;
  }
  function verifiedLinks(data) {
    const proof=data.nativeTransferLinks;
    if(proof===undefined)return data.transferCorrelation==="not-established"?[]:null;
    if(data.queue?.state!=="observed"||data.history?.state!=="observed"||proof?.scope!=="current-queue-and-history-pages"||
       !Array.isArray(proof.links)||proof.links.length>25||!Array.isArray(data.queue.rows)||!Array.isArray(data.history.rows))return null;
    const queueIds=new Set(data.queue.rows.map(row=>row.queueId)), events=new Map(data.history.rows.map(row=>[row.eventId,row.event]));
    const allowed=new Set(["grab-recorded","import-recorded","failure-recorded","ignored-recorded"]);
    const seen=new Set(),linkedQueue=new Set();
    for(const entry of proof.links){
      if(!Number.isSafeInteger(entry?.queueId)||!Number.isSafeInteger(entry?.eventId)||!queueIds.has(entry.queueId)||!allowed.has(events.get(entry.eventId))||seen.has(entry.eventId))return null;
      seen.add(entry.eventId);linkedQueue.add(entry.queueId);
    }
    const q=proof.linkableQueueEntries,h=proof.linkableHistoryEvents,a=proof.ambiguousQueueEntries;
    if(![q,h,a].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=25)||q>data.queue.rows.length||h>data.history.rows.length||a>q||a===1||linkedQueue.size>q-a||seen.size>h||
       data.transferCorrelation!==(proof.links.length?"native-page-links":"not-established"))return null;
    return proof.links;
  }
  async function load(queuePage,historyPage){
    if(!csrf||!row.isConnected||!panel.open||!valid())return;
    const nativeId=id(),requestedQueueFilters=queueFilters.value(),requestedHistoryFilters=historyFilters.value();reset();const controller=new AbortController();active=controller;read.disabled=diagnose.disabled=true;
    status.textContent=label("Lecture en cours…","Reading…");
    const current=()=>active===controller&&row.isConnected&&panel.open&&valid()&&id()===nativeId&&!controller.signal.aborted;
    const unavailable=()=>{if(current())status.textContent=label("Média indisponible.","Media unavailable.");};
    try{
      const response=await fetchRead("${privateWebMediaEvidencePath}",{method:"POST",cache:"no-store",signal:controller.signal,
        headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,kind:item.kind,nativeId,queuePage,historyPage,...(requestedQueueFilters?{queueFilters:requestedQueueFilters}:{}),...(requestedHistoryFilters?{historyFilters:requestedHistoryFilters}:{})})});
      if(!current())return;
      if(response.status===401||response.status===403){group?.sessionUnavailable();reset();status.textContent=label("Accès à vérifier de nouveau.","Check access again.");return;}
      if(!response.ok)return unavailable();
      const data=await response.json();if(!current())return;
      if(!["observed","partial"].includes(data.state)||data.source!==item.id||data.media?.kind!==item.kind||data.media.nativeId!==nativeId||typeof data.media.title!=="string"||
         data.identity!=="same-source-media-only"||data.diskEvidence!=="not-checked")return unavailable();
      const verified=verifiedLinks(data);if(verified===null)return unavailable();
      const file=data.media.fileState==="reported"?label("Fichier signalé par Arr","File reported by Arr"):
        data.media.fileState==="none"?label("Aucun fichier signalé","No file reported"):label("État du fichier inconnu","Unknown file state");
      media.textContent=data.media.title+" · "+file;
      if(Number.isSafeInteger(data.media.episodeFileCount)&&data.media.episodeFileCount>=0)
        media.append(" · "+data.media.episodeFileCount+label(" fichiers d’épisodes signalés"," reported episode files"));
      media.append(" · ",time(data.media.observedAt));
      const q=render(queue,data.queue,queuePage,true,requestedQueueFilters,new Set(verified.map(link=>link.queueId))), h=render(history,data.history,historyPage,false,requestedHistoryFilters,new Set(verified.map(link=>link.eventId)));
      if(q&&h&&data.nativeTransferLinks){
        links.textContent=verified.length?label("Identité native concordante sur ces pages : ","Matching native identity on these pages: ")+verified.map(link=>label("file n°","queue #")+link.queueId+" ↔ "+label("événement n°","event #")+link.eventId).join(" · "):label("Aucun lien établi sur ces pages ; cela ne prouve pas une absence de transfert.","No link established on these pages; this does not prove that no transfer exists.");
        if(data.nativeTransferLinks.ambiguousQueueEntries)links.append(" · ",label("Identités de file ambiguës non rapprochées : ","Ambiguous queue identities not linked: ")+data.nativeTransferLinks.ambiguousQueueEntries);
      }
      status.textContent=q&&h?label("Observations disponibles.","Observations available."):label("Observations partielles.","Partial observations.");
      expiry=setTimeout(reset,60000);
    }catch{unavailable();}
    finally{if(active===controller){active=undefined;read.disabled=diagnose.disabled=!valid();}}
  }
  async function loadDiagnosis(){
    if(!activeSource||!csrf||!row.isConnected||!panel.open||!valid())return;
    const nativeId=id();reset();const controller=new AbortController();active=controller;read.disabled=diagnose.disabled=true;
    const current=()=>active===controller&&row.isConnected&&panel.open&&valid()&&id()===nativeId&&!controller.signal.aborted;
    status.textContent=label("Diagnostic en cours…","Diagnosing…");
    try{
      const response=await fetchRead("/local/private-media-diagnostics",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,kind:item.kind,nativeId})});
      if(!current())return;
      if(response.status===401||response.status===403){group?.sessionUnavailable();reset();status.textContent=label("Accès à vérifier de nouveau.","Check access again.");return;}
      if(!response.ok)throw Error("unavailable");
      const data=await response.json();if(!current())return;
      if(data.source!==item.id||data.kind!==item.kind||data.nativeId!==nativeId||data.basis!=="exact-media-first-unfiltered-pages"||!["observed","partial"].includes(data.evidenceState)||!Array.isArray(data.findings)||data.findings.length<1||data.findings.length>25)throw Error("unavailable");
      for(const f of data.findings){
        const lookup=(o,k)=>Object.hasOwn(o,k)?o[k]:null,c=lookup(diagnosticLabels,f.code),s=lookup(severityLabels,f.severity),v=lookup(certaintyLabels,f.certainty),r=lookup(adviceLabels,f.recommendation);
        if(!c||!s||!v||!r)throw Error("unavailable");
        const line=document.createElement("li"),count=Number.isSafeInteger(f.count)&&f.count>=0?" ("+f.count+")":"",profile=Number.isSafeInteger(f.profileId)&&f.profileId>0?" #"+f.profileId:"",day=typeof f.reportedDay==="string"&&/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(f.reportedDay)?" · "+f.reportedDay:"";
        line.append(label(...s)+" · "+label(...c)+count+profile+day+" · "+label(...v)+" · ",time(f.observedAt)," · "+label(...r));diagnosticRows.append(line);
      }
      status.textContent=(data.evidenceState==="observed"?label("Observations disponibles","Observations available"):label("Preuves partielles","Partial evidence"))+" — "+label("Pages initiales sans filtre, aucune preuve de fichier sur disque, de compatibilité du profil ou de causalité. Aucun téléchargement, recherche de releases ou modification.","First unfiltered pages; no disk file, profile compatibility or causal proof. No download, release search or change.");
      expiry=setTimeout(reset,60000);
    }catch{if(current()){diagnosticRows.replaceChildren();status.textContent=label("Diagnostic indisponible.","Diagnosis unavailable.");}}
    finally{if(active===controller){active=undefined;read.disabled=diagnose.disabled=!valid();}}
  }
  input.addEventListener("input",reset);
  read.addEventListener("click",()=>void load(1,1));
  diagnose.addEventListener("click",()=>void loadDiagnosis());
  queue.prev.addEventListener("click",()=>{if(queue.page>1)void load(queue.page-1,history.page);});
  queue.next.addEventListener("click",()=>{if(queue.nextPage!==null)void load(queue.nextPage,history.page);});
  history.prev.addEventListener("click",()=>{if(history.page>1)void load(queue.page,history.page-1);});
  history.next.addEventListener("click",()=>{if(history.nextPage!==null)void load(queue.page,history.nextPage);});
  panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  panel.append(summary,hint,field,read,...(activeSource?[diagnose,diagnosticRows]:[]),status,media,links,queue.host,history.host);reset();
  function selectMedia(nativeId){
    if(!row.isConnected||group?.blocked()||!Number.isSafeInteger(nativeId)||nativeId<1||nativeId>2147483647)return;
    input.value=String(nativeId);reset();panel.open=true;read.focus();
  }
  return {panel,reset,selectMedia};
}

function makePrivateReleaseSearchPanel(row,item,group, fetchRead=fetch, activeSource=false){
  const panel=document.createElement("details"),french=fixtureLocale()==="fr",label=(fr,en)=>french?fr:en,film=item.kind==="radarr";
  const summary=document.createElement("summary");summary.textContent=label("Recherche interactive de releases","Interactive release search");
  const hint=document.createElement("p");hint.textContent=label("Recherche explicite via Arr, qui peut interroger ses indexeurs configurés. Aucun ajout, surveillance modifiée ni téléchargement. Les résultats restent une observation de recherche, pas une autorisation de télécharger.","Explicit search via Arr, which may query configured indexers. No addition, monitoring change or download. Results are search observations, not permission to download.");
  function numberField(fr,en,min){const field=document.createElement("label"),input=document.createElement("input");field.textContent=label(fr,en);input.type="number";input.min=String(min);input.max="2147483647";input.step="1";field.append(" ",input);return {field,input};}
  const media=film?numberField("Identifiant natif du film","Native movie ID",1):numberField("Identifiant natif de la série","Native series ID",1), season=numberField("Saison","Season",0),episode=numberField("Épisode","Episode",1);
  const filterLabel=document.createElement("label"),filter=document.createElement("select");filterLabel.textContent=label("Résultats affichés","Displayed results");filterLabel.append(" ",filter);
  for(const [value,name] of [["compatible",label("Compatibles","Compatible")],["all",label("Toutes","All")],["rejected",label("Rejetées ou refus temporaires","Rejected or temporary")],["pack",label("Packs","Packs")]]){const option=document.createElement("option");option.value=value;option.textContent=name;filter.append(option);}
  const search=document.createElement("button"),prev=document.createElement("button"),next=document.createElement("button");search.type=prev.type=next.type="button";
  search.textContent=label("Rechercher les releases","Search releases");prev.textContent=label("Page précédente","Previous page");next.textContent=label("Page suivante","Next page");
  const status=document.createElement("p"),counts=document.createElement("p"),list=document.createElement("ul");status.setAttribute("role","status");
  const comparison=document.createElement("section"),comparisonTitle=document.createElement("h4"),rankA=numberField("Premier rang natif","First native rank",1),rankB=numberField("Second rang natif","Second native rank",1),compare=document.createElement("button"),comparisonResult=document.createElement("div");
  comparisonTitle.textContent=label("Comparer deux releases de cette observation","Compare two releases from this observation");rankA.input.max=rankB.input.max="120";compare.type="button";compare.textContent=label("Comparer les rangs","Compare ranks");
  comparison.append(comparisonTitle,rankA.field," ",rankB.field," ",compare,comparisonResult);
  const fileComparison=document.createElement("section"),fileTitle=document.createElement("h4"),fileRank=numberField("Rang à comparer au fichier","Rank to compare with file",1),fileButton=document.createElement("button"),fileResult=document.createElement("div");
  fileTitle.textContent=label("Comparer au fichier actuel signalé par Arr","Compare with current file reported by Arr");fileRank.input.max="120";fileButton.type="button";fileButton.textContent=label("Comparer au fichier actuel","Compare with current file");
  fileComparison.append(fileTitle,fileRank.field," ",fileButton,fileResult);
  const preparation=document.createElement("section"),prepTitle=document.createElement("h4"),prepRank=numberField("Rang à préparer","Rank to prepare",1),prepButton=document.createElement("button"),prepResult=document.createElement("div"),prepHint=document.createElement("p"),confirmButton=document.createElement("button"),confirmResult=document.createElement("div");
  prepTitle.textContent=label("Préparer une sélection exacte","Prepare exact selection");prepRank.input.max="120";prepButton.type="button";prepButton.textContent=label("Rechercher à nouveau et préparer","Search again and prepare");
  prepHint.textContent=label("Une nouvelle recherche peut interroger les indexeurs. Aucun téléchargement : les droits d’écriture, la confirmation et les doublons restent à vérifier.","A fresh search may query indexers. No download: write permission, confirmation and duplicates still require verification.");
  prepResult.setAttribute("aria-live","polite");confirmResult.setAttribute("aria-live","polite");confirmButton.type="button";confirmButton.textContent=label("Confirmer cette sélection (sans télécharger)","Confirm this selection (no download)");
  preparation.append(prepTitle,prepHint,prepRank.field," ",prepButton,prepResult,confirmButton,confirmResult);
  const grabSection=document.createElement("section"),grabTitle=document.createElement("h4"),grabHint=document.createElement("p"),grantRead=document.createElement("button"),grantReview=document.createElement("button"),grantConfirm=document.createElement("button"),grantCancel=document.createElement("button"),grantStatus=document.createElement("p"),grabChoice=document.createElement("label"),grabCheck=document.createElement("input"),grabButton=document.createElement("button"),grabResult=document.createElement("p");
  grabTitle.textContent=label("Demande de téléchargement explicite","Explicit release grab");grabHint.textContent=label("Droit séparé et confirmation distincte de chaque demande. Arr doit revalider la release exacte, l’absence de fichier et de doublon. Une réponse acceptée ne prouve pas le transfert ni l’importation. Ne relance jamais une demande incertaine.","Separate source permission and confirmation for each request. Arr must revalidate the exact release, absence of an existing file and duplicate evidence. Acceptance proves neither transfer nor import. Never retry an uncertain request.");
  function button(b,fr,en){b.type="button";b.textContent=label(fr,en);}
  button(grantRead,"Vérifier le droit de téléchargement","Check release grab access");button(grantReview,"Préparer le changement de droit","Review permission change");button(grantConfirm,"Confirmer le changement de droit","Confirm permission change");button(grantCancel,"Annuler la revue du droit","Cancel permission review");button(grabButton,"Demander ce téléchargement","Request this grab");
  grantStatus.setAttribute("role","status");grabResult.setAttribute("role","status");grabCheck.type="checkbox";grabChoice.append(grabCheck," ",label("Je confirme la demande de téléchargement de la release exacte sélectionnée.","I confirm the grab of the exact selected release."));
  grabSection.append(grabTitle,grabHint,grantRead,grantReview,grantConfirm,grantCancel,grantStatus,grabChoice,grabButton,grabResult);
  let prepSelection,prepExpiry,grabSelection,grabAccess,grantProof,grantExpiry;
  function clearGrantProof(){clearTimeout(grantExpiry);grantProof=undefined;}
  function clearGrabSelection(){grabSelection=undefined;grabCheck.checked=false;}
  function clearPrepared(){clearTimeout(prepExpiry);prepSelection=undefined;clearGrabSelection();confirmResult.replaceChildren();prepResult.replaceChildren();}
  function grantCanReview(){return !!grabAccess&&(grabAccess.enabled||grabAccess.qualified&&!grabAccess.writeHeld);}
  function grabCanSubmit(){return !!grabAccess?.enabled&&grabAccess.qualified&&!grabAccess.writeHeld&&!!grabSelection&&!!prepSelection&&session===grabSelection.sessionId&&prepSelection.ref===grabSelection.preparationRef&&performance.now()<prepSelection.deadline;}
  function syncGrab(blocked){if(!activeSource)return;grantRead.disabled=blocked;grantReview.hidden=!grantCanReview();grantReview.disabled=blocked||!!grantProof;grantReview.textContent=grabAccess?.enabled?label("Préparer le retrait du droit","Review revocation"):label("Préparer l’autorisation","Review permission");grantConfirm.hidden=grantCancel.hidden=!grantProof;grantConfirm.disabled=blocked||!grantProof;grantCancel.disabled=blocked;grabChoice.hidden=grabButton.hidden=!grabCanSubmit();grabCheck.disabled=blocked||!grabCanSubmit();grabButton.disabled=blocked||!grabCanSubmit()||!grabCheck.checked;}
  function resetGrab(){clearGrantProof();clearGrabSelection();grabAccess=undefined;grantStatus.textContent=grabResult.textContent="";}


  function wantedPrepRank(){const value=number(prepRank.input,1);return value!==null&&value<=120?value:null;}
  function wantedFileRank(){const value=number(fileRank.input,1);return value!==null&&value<=120?value:null;}
  function wantedRanks(){const a=number(rankA.input,1),b=number(rankB.input,1);return a!==null&&b!==null&&a<=120&&b<=120&&a!==b?[a,b]:null;}
  let active,session,sessionObservedAt,expiresAt,page=1,nextPage=null,expiry;
  const number=(input,min)=>input.value!==""&&Number.isSafeInteger(Number(input.value))&&Number(input.value)>=min&&Number(input.value)<=2147483647?Number(input.value):null;
  function target(){const id=number(media.input,1);if(id===null)return null;if(film)return {kind:"film",movieId:id};const s=number(season.input,0),e=number(episode.input,1);return s===null||e===null?null:{kind:"episode",seriesId:id,seasonNumber:s,episodeNumber:e};}
  function sync(){const blocked=group?.blocked()??false;search.disabled=blocked||!!active||target()===null;prev.disabled=blocked||!!active||!session||page<=1;next.disabled=blocked||!!active||!session||nextPage===null;rankA.input.disabled=rankB.input.disabled=blocked||!!active||!session;compare.disabled=blocked||!!active||!session||!wantedRanks();fileRank.input.disabled=blocked||!!active||!session;fileButton.disabled=blocked||!!active||!session||wantedFileRank()===null;prepRank.input.disabled=blocked||!!active||!session;prepButton.disabled=blocked||!!active||!session||wantedPrepRank()===null;confirmButton.disabled=blocked||!!active||!session||!prepSelection||performance.now()>=prepSelection.deadline;syncGrab(blocked||!!active);}
  function reset(){active?.abort();active=undefined;session=undefined;sessionObservedAt=undefined;expiresAt=undefined;clearTimeout(expiry);page=1;nextPage=null;status.textContent=counts.textContent="";list.replaceChildren();comparisonResult.replaceChildren();fileResult.replaceChildren();clearPrepared();resetGrab();rankA.input.value=rankB.input.value=fileRank.input.value=prepRank.input.value="";sync();}
  function matchesTarget(data,wanted){return data?.kind===wanted.kind&&(film?data.movieId===wanted.movieId&&Number.isSafeInteger(data.tmdbId)&&data.tmdbId>0:data.seriesId===wanted.seriesId&&data.seasonNumber===wanted.seasonNumber&&data.episodeNumber===wanted.episodeNumber&&Number.isSafeInteger(data.episodeId)&&data.episodeId>0);}
  const uuid=value=>typeof value==="string"&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
  function validPage(data,wanted,requestedPage,requestedFilter,previousSession,ranks,wantedFile,wantedPrep,confirmRef){
    const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=120;
    if(!["observed","empty","partial"].includes(data?.status)||typeof data.observedAt!=="string"||!Number.isFinite(Date.parse(data.observedAt))||(previousSession&&data.observedAt!==sessionObservedAt)||data.source!==item.id||!matchesTarget(data.target,wanted)||data.feedHealth!=="unverified"||typeof data.sessionId!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(data.sessionId)||(previousSession&&previousSession!==data.sessionId)||data.page!==requestedPage||data.pageSize!==10||data.filter!==requestedFilter||!Array.isArray(data.rows)||data.rows.length>10||![data.total,data.observedRows,data.compatible,data.rejected,data.packs,data.omitted].every(valid)||!Number.isSafeInteger(data.nativeRows)||data.nativeRows<0||data.nativeRows>1048576||data.truncated!==(data.nativeRows>120))return false;
    if(data.observedRows+data.omitted!==Math.min(data.nativeRows,120)||data.compatible+data.rejected>data.observedRows||data.compatible+data.packs>data.observedRows||data.total!==(requestedFilter==="compatible"?data.compatible:requestedFilter==="rejected"?data.rejected:requestedFilter==="pack"?data.packs:data.observedRows)||data.rows.length!==Math.min(10,Math.max(0,data.total-(requestedPage-1)*10))||data.nextPage!==(requestedPage*10<data.total?requestedPage+1:null)||data.status!==(data.nativeRows===0?"empty":data.truncated||data.omitted>0?"partial":"observed"))return false;
    const c=data.comparison;
    if(ranks){
      if(!c||!Array.isArray(c.ranks)||c.ranks[0]!==ranks[0]||c.ranks[1]!==ranks[1]||c.ranks.length!==2||!["observed","unavailable"].includes(c.status))return false;
      if(c.status==="observed"){
        const fields=["sizeBytes","customFormatScore","reportedResolution"],keys=["sizeBytes","customFormatScore","resolution"];
        if(!c.first||!c.second||c.first.rank!==ranks[0]||c.second.rank!==ranks[1]||!c.difference||[c.first,c.second].some(r=>r.rank>Math.min(data.nativeRows,120)||![ "approved","rejected","temporary","unverified"].includes(r.decision)||(film?r.scope!=="film":!["episode","pack"].includes(r.scope))))return false;
        if(!fields.every((field,i)=>{const a=c.first[field],b=c.second[field],delta=Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&Number.isSafeInteger(b-a)?b-a:null;return c.difference[keys[i]]===delta;}))return false;
      }
    }else if(c!==undefined)return false;
    const fc=data.fileComparison;
    if(wantedFile!==undefined){
      if(!fc||fc.rank!==wantedFile||!["rank-unavailable","pack","shared-file","no-file","ambiguous","changed","unavailable","observed"].includes(fc.status))return false;
      if(fc.status!=="rank-unavailable"){
        const candidate=fc.candidate;
        if(!candidate||candidate.rank!==wantedFile||candidate.rank>Math.min(data.nativeRows,120)||!["approved","rejected","temporary","unverified"].includes(candidate.decision)||(film?candidate.scope!=="film":!["episode","pack"].includes(candidate.scope))||(fc.status==="pack")!==(candidate.scope==="pack")||(film&&fc.status==="shared-file"))return false;
        const shown=data.rows.find(r=>r.rank===wantedFile);if(shown&&JSON.stringify(shown)!==JSON.stringify(candidate))return false;
      }
      if(fc.status==="observed"){
        const fields=["sizeBytes","customFormatScore","reportedResolution"],keys=["sizeBytes","customFormatScore","resolution"];
        if(!fc.file||!Number.isSafeInteger(fc.file.fileId)||fc.file.fileId<1||!fc.difference||typeof fc.observedAt!=="string"||!Number.isFinite(Date.parse(fc.observedAt)))return false;
        if(!fields.every((field,i)=>{const a=fc.file[field],b=fc.candidate[field],delta=Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&Number.isSafeInteger(b-a)?b-a:null;return fc.difference[keys[i]]===delta;}))return false;
        const a=fc.candidate.languageNames,b=fc.file.languageNames,known=x=>Array.isArray(x)&&x.every(v=>typeof v==="string");
        if(known(a)&&known(b)){if(JSON.stringify(fc.difference.languagesOnlyInCandidate)!==JSON.stringify(a.filter(v=>!b.includes(v)))||JSON.stringify(fc.difference.languagesOnlyInFile)!==JSON.stringify(b.filter(v=>!a.includes(v))))return false;}
        else if(fc.difference.languagesOnlyInCandidate!==null||fc.difference.languagesOnlyInFile!==null)return false;
      }
    }else if(fc!==undefined)return false;
    const prep=data.preparation;
    if(wantedPrep!==undefined){
      if(!prep||prep.rank!==wantedPrep||!["rank-unavailable","ineligible","identity-unverified","ambiguous","missing","changed","rejected","unavailable","revalidated"].includes(prep.status))return false;
      if(prep.status==="revalidated"){
        if(!prep.candidate||prep.candidate.rank!==wantedPrep||prep.candidate.rank>Math.min(data.nativeRows,120)||prep.candidate.decision!=="approved"||prep.candidate.rejectionCount!==0||prep.candidate.scope!==(film?"film":"episode")||!Number.isSafeInteger(prep.currentRank)||prep.currentRank<1||prep.currentRank>120||!Number.isFinite(Date.parse(prep.observedAt))||!uuid(prep.preparationRef)||!Number.isFinite(Date.parse(prep.expiresAt))||Date.parse(prep.expiresAt)<=Date.parse(prep.observedAt)||Date.parse(prep.expiresAt)-Date.parse(prep.observedAt)>300100||prep.duplicateCheck!=="not-proven"||prep.execution!=="not-authorized")return false;
        const shown=data.rows.find(r=>r.rank===wantedPrep);if(shown&&JSON.stringify(shown)!==JSON.stringify(prep.candidate))return false;
      }
    }else if(prep!==undefined)return false;
    const cfm=data.confirmation;
    if(confirmRef!==undefined){
      if(!cfm||cfm.preparationRef!==confirmRef||!uuid(cfm.receiptId)||!prepSelection||performance.now()>=prepSelection.deadline||cfm.rank!==prepSelection.rank||cfm.candidate?.rank!==cfm.rank||cfm.candidate.decision!=="approved"||cfm.candidate.rejectionCount!==0||cfm.candidate.scope!==(film?"film":"episode")||!Number.isSafeInteger(cfm.currentRank)||cfm.currentRank<1||cfm.currentRank>120||!Number.isFinite(Date.parse(cfm.preparedAt))||!Number.isFinite(Date.parse(cfm.confirmedAt))||Date.parse(cfm.confirmedAt)<Date.parse(cfm.preparedAt)||cfm.decision!=="earlier-observation"||cfm.execution!=="not-authorized"||cfm.command!=="not-sent"||!["selection-recorded","blocked-matching-evidence"].includes(cfm.status))return false;
      const shown=data.rows.find(r=>r.rank===cfm.rank);if(shown&&JSON.stringify(shown)!==JSON.stringify(cfm.candidate))return false;
      const ev=cfm.duplicateEvidence;
      const validEvidence=(p,queue)=>p?.state==="unavailable"||(p?.state==="observed"&&Number.isFinite(Date.parse(p.observedAt))&&Number.isSafeInteger(p.examined)&&p.examined>=0&&p.examined<=25&&Number.isSafeInteger(p.totalRecords)&&p.totalRecords>=p.examined&&p.more===(p.totalRecords>25)&&Array.isArray(p.matches)&&p.matches.length<=p.examined&&new Set(p.matches.map(m=>m.rowId)).size===p.matches.length&&p.matches.every(m=>Number.isSafeInteger(m.rowId)&&m.rowId>0&&(m.basis==="torrent-hash"||(!queue&&m.basis==="reported-reference"))));
      if(!ev||ev.scope!=="first-queue-and-history-pages"||ev.nativeFilter!==(film?"movie":"series")||(ev.historyFilter!==undefined&&(film||ev.historyFilter!=="episode"))||!validEvidence(ev.queue,true)||!validEvidence(ev.history,false))return false;
      const count=(ev.queue.matches?.length??0)+(ev.history.matches?.length??0);
      if(ev.result!==(count?"matching-evidence":"not-proven")||cfm.status!==(count?"blocked-matching-evidence":"selection-recorded"))return false;
    }else if(cfm!==undefined)return false;
    return data.rows.every((r,i)=>Number.isSafeInteger(r?.rank)&&r.rank>0&&r.rank<=Math.min(data.nativeRows,120)&&(i===0||data.rows[i-1].rank<r.rank)&&["film","episode","pack"].includes(r.scope)&&["approved","rejected","temporary","unverified"].includes(r.decision)&&(film?r.scope==="film":r.scope!=="film")&&(requestedFilter==="compatible"?r.scope!=="pack"&&r.decision==="approved":requestedFilter==="rejected"?["rejected","temporary"].includes(r.decision):requestedFilter==="pack"?r.scope==="pack":true));
  }
  function render(data){
    counts.textContent=label("Sur l’observation limitée : compatibles ","On the bounded observation: compatible ")+data.compatible+label(" · rejetées/temporaires "," · rejected/temporary ")+data.rejected+label(" · packs "," · packs ")+data.packs+label(" · lignes omises "," · omitted rows ")+data.omitted+(data.truncated?label(" · réponse limitée aux 120 premières lignes"," · response limited to first 120 rows"):"");
    const decisions={approved:label("Approuvée par Arr","Approved by Arr"),rejected:label("Rejetée","Rejected"),temporary:label("Refus temporaire","Temporary rejection"),unverified:label("Compatibilité non confirmée","Compatibility unverified")};
    const reasons={
      "Has same torrent hash as a grabbed and imported release":"Même empreinte de transfert qu’une release déjà importée",
      "Has same release name as a grabbed and imported release":"Même nom qu’une release déjà importée",
      "Release is blocklisted":"Release sur liste de blocage",
      "Full season release rejected. All episodes haven't aired yet.":"Saison complète refusée : les épisodes ne sont pas tous diffusés",
      "Multi-season releases are not supported":"Packs multisaisons non pris en charge",
      "Sample":"Échantillon",
      "Usenet is not enabled for this series":"Usenet non activé pour cette série",
      "Torrent is not enabled for this series":"Torrent non activé pour cette série",
      "Usenet is not enabled for this movie":"Usenet non activé pour ce film",
      "Torrent is not enabled for this movie":"Torrent non activé pour ce film",
      "Existing file and the Quality profile does not allow upgrades":"Fichier existant : le profil qualité ne permet pas l’amélioration",
      "Raw Bluray/DVD release":"Release Blu-ray/DVD brute",
      "Raw DVD release":"Release DVD brute",
      "Raw Bluray release":"Release Blu-ray brute"
    };
    if(data.filter==="rejected"&&data.rejectionSummary){
      const r=data.rejectionSummary, bounded=n=>Number.isSafeInteger(n)&&n>=0&&n<=120;
      if(r.basis==="bounded-observation-not-indexer-health"&&[r.rejectedCandidates,r.temporaryCandidates,r.reasonCountUnknownCandidates,r.noReasonReportedCandidates].every(bounded)&&r.rejectedCandidates+r.temporaryCandidates===data.rejected&&r.reasonCountUnknownCandidates+r.noReasonReportedCandidates<=data.rejected&&Number.isSafeInteger(r.unexposedReasonEntries)&&r.unexposedReasonEntries>=0&&r.unexposedReasonEntries<=3840&&Array.isArray(r.known)&&r.known.length<=14&&new Set(r.known.map(x=>x.reason)).size===r.known.length&&r.known.every(x=>typeof x.reason==="string"&&Object.hasOwn(reasons,x.reason)&&bounded(x.candidates)&&x.candidates>0&&x.candidates<=data.rejected)){
        const explanation=document.createElement("span");explanation.style.display="block";explanation.textContent=label("Motifs sur toute l’observation limitée (des candidats peuvent avoir plusieurs motifs) : ","Reasons across the bounded observation (candidates may have several reasons): ")+r.known.map(x=>(french?reasons[x.reason]:x.reason)+" : "+x.candidates).join(" · ")+
          " · "+label("Motifs non exposés : ","Reasons not exposed: ")+r.unexposedReasonEntries+" · "+label("Nombre de motifs inconnu pour ","Reason count unknown for ")+r.reasonCountUnknownCandidates+label(" candidat(s)"," candidate(s)")+" · "+label("Aucun motif déclaré pour ","No reason reported for ")+r.noReasonReportedCandidates+label(" candidat(s). État des indexeurs non confirmé ; le résumé ne relance aucune recherche."," candidate(s). Indexer health unverified; the summary does not rerun the search.");
        counts.append(explanation);
      }
    }
    function renderRow(entry){const li=document.createElement("li");const title=document.createElement("strong");title.textContent="#"+entry.rank+" · "+(typeof entry.title==="string"?entry.title:label("Titre non renseigné","Title unavailable"));li.append(title," · ",decisions[entry.decision]);
      if(entry.scope==="pack")li.append(" · ",label("Pack : portée plus large, pas un épisode unique","Pack: wider scope, not a single episode"));
      if(entry.fullSeason===true)li.append(" · ",label("Saison complète signalée","Full season reported"));
      if(Array.isArray(entry.mappedEpisodeNumbers)&&entry.mappedEpisodeNumbers.every(Number.isSafeInteger))li.append(" · ",label("Épisodes : ","Episodes: ")+entry.mappedEpisodeNumbers.join(", "));
      if(typeof entry.qualityName==="string")li.append(" · ",entry.qualityName);
      if(typeof entry.qualitySource==="string")li.append(" · ",label("Source qualité signalée : ","Reported quality source: ")+entry.qualitySource);
      if(typeof entry.releaseGroup==="string")li.append(" · ",label("Groupe : ","Group: ")+entry.releaseGroup);
      if(typeof entry.publishedAt==="string"&&Number.isFinite(Date.parse(entry.publishedAt)))li.append(" · ",label("Publication : ","Published: ")+entry.publishedAt);
      if(Array.isArray(entry.languageNames)&&entry.languageNames.every(x=>typeof x==="string")&&entry.languageNames.length)li.append(" · ",label("Langues signalées : ","Reported languages: ")+entry.languageNames.join(", "));

      if([480,576,720,1080,2160].includes(entry.reportedResolution))li.append(" · ",entry.reportedResolution+"p");
      if(typeof entry.indexer==="string")li.append(" · ",label("Indexeur : ","Indexer: ")+entry.indexer);
      if(["torrent","usenet"].includes(entry.protocol))li.append(" · ",entry.protocol);
      if(Number.isSafeInteger(entry.ageDays)&&entry.ageDays>=0)li.append(" · ",entry.ageDays+label(" j"," d"));
      const size=privateNativeBytes(entry.sizeBytes,label,french);if(size)li.append(" · ",size);
      if(Number.isSafeInteger(entry.customFormatScore))li.append(" · ",label("Score : ","Score: ")+entry.customFormatScore);
      if(Array.isArray(entry.customFormatNames)&&entry.customFormatNames.every(x=>typeof x==="string")&&entry.customFormatNames.length)li.append(" · ",entry.customFormatNames.join(", "));
      if(Number.isSafeInteger(entry.rejectionCount)&&entry.rejectionCount>=0){
        li.append(" · ",label("Motifs signalés : ","Reported reasons: ")+entry.rejectionCount);
        const known=Array.isArray(entry.knownRejections)?entry.knownRejections.filter(reason=>typeof reason==="string"&&Object.hasOwn(reasons,reason)):[];
        for(const reason of known)li.append(" · ",french?reasons[reason]+" ("+reason+")":reason);
        if(known.length<entry.rejectionCount)li.append(" · ",label("Motifs non exposés : ","Reasons not exposed: ")+(entry.rejectionCount-known.length));
      }
      return li;
    }
    for(const entry of data.rows)list.append(renderRow(entry));
    const compared=data.comparison;
    if(compared?.status==="unavailable")comparisonResult.textContent=label("Au moins un rang est absent de cette observation.","At least one rank is absent from this observation.");
    if(compared?.status==="observed"){
      const heading=document.createElement("p"),items=document.createElement("ul"),delta=document.createElement("p");
      heading.textContent=label("Comparaison des métadonnées annoncées par Arr, pas de fichiers vérifiés. Aucune décision modifiée.","Comparison of metadata reported by Arr, not verified files. No decision changed.");
      items.append(renderRow(compared.first),renderRow(compared.second));
      const signed=v=>v===null?label("inconnu","unknown"):(v>0?"+":"")+String(v);
      delta.textContent=label("Second moins premier : taille (octets) ","Second minus first: size (bytes) ")+signed(compared.difference.sizeBytes)+label(" · score "," · score ")+signed(compared.difference.customFormatScore)+label(" · résolution (p) "," · resolution (p) ")+signed(compared.difference.resolution);
      comparisonResult.append(heading,items,delta);
    }
    const fileCompared=data.fileComparison;
    if(fileCompared){
      const messages={
        "rank-unavailable":label("Rang absent de cette observation.","Rank absent from this observation."),
        pack:label("Pack plus large : pas de comparaison avec un fichier individuel.","Wider pack: no comparison with an individual file."),
        "shared-file":label("Fichier partagé par plusieurs épisodes : comparaison individuelle indisponible.","File shared by multiple episodes: individual comparison unavailable."),
        "no-file":label("Arr ne signale aucun fichier actuel pour ce média.","Arr reports no current file for this media."),
        ambiguous:label("Identité du fichier non confirmée.","File identity unconfirmed."),
        changed:label("Le fichier signalé a changé pendant la lecture. Refaire la comparaison.","The reported file changed during the read. Compare again."),
        unavailable:label("Lecture actuelle du fichier indisponible.","Current file read unavailable.")
      };
      if(fileCompared.status!=="observed"){fileResult.textContent=messages[fileCompared.status];if(fileCompared.candidate){const items=document.createElement("ul");items.append(renderRow(fileCompared.candidate));fileResult.append(items);}}
      else {
        const heading=document.createElement("p"),items=document.createElement("ul"),file=document.createElement("p"),delta=document.createElement("p"),warning=document.createElement("p"),f=fileCompared.file;
        heading.textContent=label("Release annoncée, comparée au fichier déclaré par Arr. Aucun accès au disque.","Reported release compared with the file declared by Arr. No disk access.")+" "+label("Lecture du fichier : ","File read: ")+fileCompared.observedAt;
        items.append(renderRow(fileCompared.candidate));
        file.append(label("Fichier déclaré : ","Reported file: ")+(f.qualityName??label("qualité inconnue","unknown quality")));
        if([480,576,720,1080,2160].includes(f.reportedResolution))file.append(" · ",f.reportedResolution+"p");
        if(typeof f.qualitySource==="string")file.append(" · ",f.qualitySource);
        const size=privateNativeBytes(f.sizeBytes,label,french);if(size)file.append(" · ",size);
        if(Number.isSafeInteger(f.customFormatScore))file.append(" · ",label("Score : ","Score: ")+f.customFormatScore);
        if(Array.isArray(f.languageNames)&&f.languageNames.every(v=>typeof v==="string"))file.append(" · ",label("Langues signalées : ","Reported languages: ")+f.languageNames.join(", "));
        if(typeof f.mediaResolution==="string")file.append(" · ",label("Résolution du média signalée : ","Reported media resolution: ")+f.mediaResolution);
        const signed=v=>v===null?label("inconnu","unknown"):(v>0?"+":"")+String(v);
        delta.textContent=label("Release moins fichier : taille (octets) ","Release minus file: size (bytes) ")+signed(fileCompared.difference.sizeBytes)+label(" · score "," · score ")+signed(fileCompared.difference.customFormatScore)+label(" · résolution qualité (p) "," · quality resolution (p) ")+signed(fileCompared.difference.resolution);
        const langs=document.createElement("p");
        const languageText=values=>values===null?label("inconnu","unknown"):values.length?values.join(", "):label("aucune","none");
        langs.textContent=label("Langues seulement dans la release : ","Languages only in release: ")+languageText(fileCompared.difference.languagesOnlyInCandidate)+label(" · seulement dans le fichier : "," · only in file: ")+languageText(fileCompared.difference.languagesOnlyInFile);
        warning.textContent=label("Une amélioration native peut remplacer le fichier existant. La décision de la release provient de la recherche précédente, pas d’une nouvelle autorisation.","A native upgrade may replace the existing file. The release decision comes from the earlier search, not new authorization.");
        fileResult.append(heading,items,file,delta,langs,warning);
      }
    }
    const prepared=data.preparation;
    if(prepared){
      const messages={
        "rank-unavailable":label("Rang absent de cette observation.","Rank absent from this observation."),
        ineligible:label("Release non admissible : rejet, compatibilité inconnue ou pack.","Ineligible release: rejection, unknown compatibility or pack."),
        "identity-unverified":label("Identité native ou unicité non prouvée.","Native identity or uniqueness not proven."),
        ambiguous:label("Plusieurs lignes portent la même identité native.","Multiple rows carry the same native identity."),
        missing:label("La release exacte n’est plus retournée.","The exact release is no longer returned."),
        changed:label("Les métadonnées ou la portée ont changé. Nouvelle sélection nécessaire.","Metadata or scope has changed. Select again."),
        rejected:label("La release n’est plus admissible selon Arr.","Arr no longer reports the release as eligible."),
        unavailable:label("Revalidation indisponible.","Revalidation unavailable.")
      };
      if(prepared.status!=="revalidated")prepResult.textContent=messages[prepared.status];
      else {const title=document.createElement("p"),items=document.createElement("ul"),warning=document.createElement("p");title.textContent=label("Identité exacte retrouvée lors de la nouvelle recherche : rang ","Exact identity found in the fresh search: rank ")+prepared.currentRank+" · "+prepared.observedAt;items.append(renderRow(prepared.candidate));warning.textContent=label("Doublon non vérifié. Aucune exécution autorisée ni commande envoyée.","Duplicate check not proven. No execution authorized or command sent.");prepResult.append(title,items,warning);clearTimeout(prepExpiry);const duration=Math.min(300000,Date.parse(prepared.expiresAt)-Date.parse(prepared.observedAt));prepSelection={ref:prepared.preparationRef,rank:prepared.rank,deadline:Math.min(expiresAt,performance.now()+duration)};prepExpiry=setTimeout(()=>{clearPrepared();sync();},Math.max(0,prepSelection.deadline-performance.now()));}
    }
    const confirmed=data.confirmation;
    if(confirmed){
      const title=document.createElement("p"),receipt=document.createElement("p"),scopeText=document.createElement("p"),queue=document.createElement("p"),history=document.createElement("p"),basis=document.createElement("p"),warning=document.createElement("p"),ev=confirmed.duplicateEvidence;
      title.textContent=confirmed.status==="blocked-matching-evidence"?label("Sélection bloquée : indice de doublon natif.","Selection blocked: native duplicate evidence."):label("Sélection enregistrée pour cette session.","Selection recorded for this session.");
      receipt.textContent=label("Reçu de session : ","Session receipt: ")+confirmed.receiptId+" · "+confirmed.confirmedAt;
      function detail(p){if(p.state==="unavailable")return label("indisponible","unavailable");return p.examined+"/"+p.totalRecords+label(" lignes, correspondances : "," rows, matches: ")+p.matches.length+(p.more?label(" · autres pages non vérifiées"," · other pages not checked"):"");}
      queue.textContent=label("File (première page) : ","Queue (first page): ")+detail(ev.queue);
      history.textContent=label("Historique (première page) : ","History (first page): ")+detail(ev.history);
      scopeText.textContent=ev.historyFilter==="episode"?label("File de la série ; historique filtré sur cet épisode exact.","Series queue; history filtered to this exact episode."):ev.nativeFilter==="series"?label("Pages de la série ; seules les correspondances de cet épisode sont comptées.","Series pages; only matches for this episode are counted."):label("Pages du film sélectionné.","Pages for the selected movie.");
      const observedMatches=[...(ev.queue.matches??[]),...(ev.history.matches??[])];
      if(observedMatches.length)basis.textContent=label("Indices : ","Evidence: ")+[...new Set(observedMatches.map(m=>m.basis==="torrent-hash"?label("empreinte torrent","torrent hash"):label("référence déclarée dans l’historique","reported history reference")))].join(", ");
      warning.textContent=label("La compatibilité est celle de la préparation précédente. L’absence de correspondance ne prouve pas l’absence de doublon. Aucune commande envoyée, aucun téléchargement autorisé.","Compatibility is from the earlier preparation. No match does not prove no duplicate. No command sent or download authorized.");
      const selectedItems=document.createElement("ul");selectedItems.append(renderRow(confirmed.candidate));prepResult.replaceChildren();confirmResult.replaceChildren(title,receipt,selectedItems,scopeText,queue,history,basis,warning);
      clearGrabSelection();
      if(activeSource&&confirmed.status==="selection-recorded"&&[ev.queue,ev.history].every(p=>p.state==="observed"&&p.totalRecords===0&&p.examined===0&&p.more===false&&p.matches.length===0)){
        const t=data.target,exact=film?{kind:"film",movieId:t.movieId,tmdbId:t.tmdbId}:{kind:"episode",seriesId:t.seriesId,seasonNumber:t.seasonNumber,episodeNumber:t.episodeNumber,episodeId:t.episodeId};
        grabSelection={source:item.id,target:exact,sessionId:data.sessionId,preparationRef:confirmed.preparationRef,confirmed:true};
      }


    }
  }
  async function load(requestedPage,again,ranks,wantedFile,wantedPrep,confirmRef){
    const wanted=target();if(!csrf||!row.isConnected||!panel.open||group?.blocked()||!wanted||(!again&&!session))return;
    if(!again&&(!Number.isFinite(expiresAt)||performance.now()>=expiresAt)){reset();return;}
    const previousSession=again?undefined:session,requestedFilter=filter.value;active?.abort();clearTimeout(expiry);list.replaceChildren();comparisonResult.replaceChildren();fileResult.replaceChildren();if(confirmRef===undefined)clearPrepared();else{clearGrabSelection();confirmResult.replaceChildren();}grabResult.textContent="";counts.textContent="";if(again){rankA.input.value=rankB.input.value=fileRank.input.value=prepRank.input.value="";session=undefined;sessionObservedAt=undefined;expiresAt=undefined;page=1;nextPage=null;}
    const controller=new AbortController();active=controller;sync();status.textContent=again||wantedPrep!==undefined?label("Recherche interactive en cours…","Interactive search in progress…"):label("Chargement de l’observation…","Loading observation…");
    const current=()=>active===controller&&row.isConnected&&panel.open&&!group?.blocked()&&JSON.stringify(target())===JSON.stringify(wanted)&&filter.value===requestedFilter&&!controller.signal.aborted;
    const unavailable=()=>{if(current()){session=undefined;nextPage=null;clearPrepared();status.textContent=label("Observation indisponible. Relance explicitement une recherche si nécessaire.","Observation unavailable. Explicitly search again if needed.");}};
    try{
      const response=await fetchRead("${privateWebReleaseSearchPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,target:wanted,page:requestedPage,pageSize:10,filter:requestedFilter,...(previousSession?{sessionId:previousSession}:{}),...(ranks?{compareRanks:ranks}:{}),...(wantedFile!==undefined?{compareFileRank:wantedFile}:{}),...(wantedPrep!==undefined?{prepareRank:wantedPrep}:{}),...(confirmRef!==undefined?{confirmPreparationRef:confirmRef}:{})})});
      if(!current())return;if(response.status===401||response.status===403){group?.sessionUnavailable();reset();status.textContent=label("Accès à vérifier de nouveau.","Check access again.");return;}
      if(!response.ok)return unavailable();const data=await response.json();if(!current())return;
      if(data?.status==="busy"){status.textContent=label("Limite de recherches simultanées atteinte. Réessayer si nécessaire.","Concurrent search limit reached. Retry if needed.");if(confirmRef!==undefined&&Number.isFinite(expiresAt)){expiry=setTimeout(reset,Math.max(0,expiresAt-performance.now()));}else{session=undefined;nextPage=null;clearPrepared();}return;}
      if(!validPage(data,wanted,requestedPage,requestedFilter,previousSession,ranks,wantedFile,wantedPrep,confirmRef))return unavailable();
      session=data.sessionId;sessionObservedAt=data.observedAt;page=data.page;nextPage=data.nextPage;if(again)expiresAt=performance.now()+15*60_000;
      status.textContent=data.status==="empty"?label("Aucune ligne renvoyée par Arr ; état des indexeurs non confirmé.","No rows returned by Arr; indexer health not confirmed."):label("Observation de recherche · page ","Search observation · page ")+page+" · "+data.total+label(" résultats filtrés · état des indexeurs non confirmé."," filtered results · indexer health not confirmed.");
      render(data);expiry=setTimeout(reset,Math.max(0,expiresAt-performance.now()));
    }catch{unavailable();}finally{if(active===controller){active=undefined;sync();}}
  }
  async function grabRequest(action,extra,controller){
    const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,...extra})});
    if(response.status===401||response.status===403){group?.sessionUnavailable();throw Error("unavailable");}
    if(!response.ok)throw Error("unavailable");return response.json();
  }
  function grabStart(){if(!activeSource||active||!csrf||!row.isConnected||!panel.open||group?.blocked())return null;const c=new AbortController();active=c;sync();return c;}
  function grabAlive(c){return active===c&&!c.signal.aborted&&row.isConnected&&panel.open&&!group?.blocked();}
  function grabFinish(c){if(active===c){active=undefined;sync();}}
  function showAccess(r){
    if(r?.state!=="release-grab-access-status"||typeof r.enabled!=="boolean"||typeof r.writeHeld!=="boolean"||typeof r.qualified!=="boolean")throw Error("unavailable");
    grabAccess={enabled:r.enabled,writeHeld:r.writeHeld,qualified:r.qualified};
    grantStatus.textContent=(r.enabled?label("Droit source autorisé.","Source permission enabled."):label("Droit source non autorisé.","Source permission not enabled."))+(r.qualified?"":" · "+label("Fonction non qualifiée.","Capability not qualified."))+(r.writeHeld?" · "+label("Écritures suspendues.","Writes held."):"");
  }
  grantRead.addEventListener("click",async()=>{clearGrantProof();grabAccess=undefined;const c=grabStart();if(!c)return;try{const r=await grabRequest("release-grab-access-status",{},c);if(grabAlive(c))showAccess(r);}catch{if(grabAlive(c))grantStatus.textContent=label("Droit de téléchargement indisponible.","Release grab permission unavailable.");}finally{grabFinish(c);}});
  grantReview.addEventListener("click",async()=>{if(!grantCanReview()||grantProof)return;const enable=!grabAccess.enabled,c=grabStart();if(!c)return;try{const r=await grabRequest("release-grab-access-prepare",{enable},c);if(!grabAlive(c))return;if(r?.state!=="release-grab-access-preview"||r.enable!==enable||!uuid(r.proof)||r.expiresInMs!==120000||r.effect!==(enable?"allow-explicit-release-grab-only":"revoke-release-grab-no-transfer-cancellation"))throw Error("unavailable");grantProof={ref:r.proof,enable,deadline:performance.now()+r.expiresInMs};grantStatus.textContent=enable?label("Autoriser uniquement les demandes exactes et confirmées. Aucun téléchargement maintenant.","Authorize exact, confirmed requests only. No grab now."):label("Retirer le droit ne stoppe aucun transfert déjà lancé.","Revoking does not cancel an already started transfer.");grantExpiry=setTimeout(()=>{clearGrantProof();grantStatus.textContent=label("Revue du droit expirée.","Permission review expired.");sync();},r.expiresInMs);}catch{if(grabAlive(c)){grabAccess=undefined;grantStatus.textContent=label("Revue du droit indisponible.","Permission review unavailable.");}}finally{grabFinish(c);}});
  grantCancel.addEventListener("click",()=>{clearGrantProof();grantStatus.textContent=label("Revue annulée, aucun changement.","Review cancelled, no change.");sync();});
  grantConfirm.addEventListener("click",async()=>{const p=grantProof;if(!p||performance.now()>=p.deadline||!grantCanReview()||p.enable===grabAccess.enabled){clearGrantProof();sync();return;}clearGrantProof();clearPrepared();grabAccess=undefined;const c=grabStart();if(!c)return;try{const r=await grabRequest("release-grab-access-confirm",{enable:p.enable,proof:p.ref},c);if(!grabAlive(c))return;if(r?.state!=="release-grab-access-changed"||r.enabled!==p.enable)throw Error("unavailable");grantStatus.textContent=label("Droit modifié. Vérifie le droit de nouveau et refais la sélection.","Permission changed. Check access again and select afresh.");}catch{if(grabAlive(c))grantStatus.textContent=label("Changement non confirmé. Vérifie le droit de nouveau.","Change unconfirmed. Check access again.");}finally{grabFinish(c);}});
  grabCheck.addEventListener("change",sync);
  grabButton.addEventListener("click",async()=>{if(!grabCanSubmit()||!grabCheck.checked)return;const q=grabSelection;clearPrepared();const c=grabStart();if(!c)return;grabResult.textContent=label("Demande en cours. Ne relance pas.","Request in progress. Do not retry.");try{const r=await grabRequest("release-grab-execute",{query:q},c);if(!grabAlive(c))return;if(r?.state==="not-qualified"){grabResult.textContent=label("Demande non qualifiée. Aucun accusé vérifié. Consulte le journal avant toute nouvelle sélection.","Request not qualified. No acknowledgment verified. Check the journal before any new selection.");return;}if(!uuid(r?.operationId))throw Error("unavailable");if(r.state==="already-staged"){grabResult.textContent=label("Demande déjà enregistrée. Consulte le journal, ne relance pas : ","Request already recorded. Check the journal; do not retry: ")+r.operationId;return;}if(r.state!=="staged"||r.transfer!=="not-checked"||r.file!=="not-checked"||!["accepted","not-submitted","cancelled-before-dispatch","rejected","needs-reconciliation"].includes(r.acknowledgment))throw Error("unavailable");const messages={accepted:label("Demande acceptée par Arr. Aucun transfert ni fichier vérifié.","Request accepted by Arr. No transfer or file verified."),"not-submitted":label("Demande non soumise.","Request not submitted."),"cancelled-before-dispatch":label("Demande annulée avant envoi.","Request cancelled before dispatch."),rejected:label("Demande refusée.","Request rejected."),"needs-reconciliation":label("Résultat incertain. Consulte le journal, ne relance pas.","Outcome uncertain. Check the journal; do not retry.")};grabResult.textContent=messages[r.acknowledgment]+" · "+label("Opération : ","Operation: ")+r.operationId;}catch{if(grabAlive(c))grabResult.textContent=label("Résultat indisponible. Consulte le journal des commandes avant toute nouvelle sélection ; ne relance pas.","Result unavailable. Check the command journal before any new selection; do not retry.");}finally{grabFinish(c);}});
  for(const field of [media,season,episode])field.input.addEventListener("input",reset);
  filter.addEventListener("change",()=>{if(session)void load(1,false);else reset();});
  for(const field of [rankA,rankB])field.input.addEventListener("input",()=>{comparisonResult.replaceChildren();sync();});
  compare.addEventListener("click",()=>{const ranks=wantedRanks();if(ranks)void load(page,false,ranks);});
  fileRank.input.addEventListener("input",()=>{fileResult.replaceChildren();sync();});
  fileButton.addEventListener("click",()=>{const rank=wantedFileRank();if(rank!==null)void load(page,false,undefined,rank);});
  prepRank.input.addEventListener("input",()=>{clearPrepared();sync();});
  prepButton.addEventListener("click",()=>{const rank=wantedPrepRank();if(rank!==null)void load(page,false,undefined,undefined,rank);});
  confirmButton.addEventListener("click",()=>{if(prepSelection&&performance.now()<prepSelection.deadline)void load(page,false,undefined,undefined,undefined,prepSelection.ref);});
  search.addEventListener("click",()=>void load(1,true));prev.addEventListener("click",()=>{if(page>1)void load(page-1,false);});next.addEventListener("click",()=>{if(nextPage!==null)void load(nextPage,false);});panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  panel.append(summary,hint,media.field,...(film?[]:[season.field,episode.field])," ",filterLabel," ",search,status,counts,list,prev," ",next,comparison,fileComparison,preparation,...(activeSource?[grabSection]:[]));reset();
  return {panel,reset,selectMedia(id){if(!Number.isSafeInteger(id)||id<1||id>2147483647)return;media.input.value=String(id);season.input.value=episode.input.value="";reset();}};
}

function attachPrivateRead(row, item, group) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Lire la source approuvée";
  button.setAttribute("aria-label", "Lire la source approuvée : " + item.name);
  const check = document.createElement("button");
  check.type = "button";
  check.textContent = "Vérifier l’approbation locale";
  check.setAttribute("aria-label", check.textContent + " : " + item.name);
  const approvalStatus = document.createElement("p");
  approvalStatus.setAttribute("role", "status");
  approvalStatus.textContent = "Approbation non vérifiée. Aucune lecture lancée.";
  const output = document.createElement("p");
  output.setAttribute("role", "status");
  const catalogue = makePrivateCataloguePanel("Titres lus : " + item.name, "Pages des titres lus : " + item.name, false, undefined, () => {
    if (group) group.sessionUnavailable();
    else display({ state: "session-unavailable" });
  }, (nativeId)=>{evidencePanel.selectMedia(nativeId);releasePanel.selectMedia(nativeId);});
  let busy = false;
  function sync() {
    check.disabled = button.disabled = busy || (group?.running() ?? false) || (group?.blocked() ?? false);
  }
  function display(result) {
    if (!row.isConnected || (group?.blocked() && result.state !== "session-unavailable")) return;
    approvalStatus.textContent = "";
    output.textContent = privateReadMessage(result);
    appendPrivateReadTime(output, result);
    catalogue.show(result.entries || []);
  }
  function prepare(expired = false) {
    catalogue.clear();
    output.textContent = expired ? "Dernière lecture expirée." : "En attente de lecture…";
  }
  async function read() {
    if (!row.isConnected || busy || !csrf) return { state: "failed" };
    busy = true;
    sync();
    group?.sync();
    catalogue.clear();
    output.textContent = "Vérification de la connexion privée…";
    const deadline = performance.now() + 5 * 60_000;
    try {
      const response = await fetch("${privateArrDraftReadPath}", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({ draftId: item.id }),
      });
      if (response.status === 401 || response.status === 403) return { state: "session-unavailable" };
      if (!response.ok) return { state: "failed" };
      const proof = await response.json();
      if (proof.state !== "available") return { state: proof.state, reason: proof.reason };
      if (proof.kind !== item.kind) return { state: "failed" };
      const titles = proof.kind === "sonarr" ? proof.library.series : proof.library.movies;
      if (!Array.isArray(titles) || titles.length > ${maxPrivateCatalogueRows}) return { state: "failed" };
      return { state: "available", receivedAt: new Date(), observation: proof.observation,
        entries: titles.map((entry) => {
          const selection = item.kind === "sonarr" && Number.isSafeInteger(entry.id)
            ? proof.episodeSelections?.[entry.id] : undefined;
          return { ...entry, kind: item.kind,
            ...(typeof selection === "string" && /^[0-9]{13}[.][a-f0-9]{64}$/.test(selection)
              ? { episodeRead: { draftId: item.id, selection, deadline } } : {}) };
        }) };
    } catch {
      return { state: "failed" };
    } finally {
      busy = false;
      sync();
      group?.sync();
    }
  }
  async function verifyApproval() {
    if (busy || !row.isConnected || !csrf || group?.blocked()) return false;
    busy = true;
    sync();
    group?.sync();
    approvalStatus.textContent = "Vérification locale de l’approbation…";
    try {
      const response = await fetch("${privateArrDraftReadPath}", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify({ draftId: item.id, checkApproval: true }),
      });
      if (!row.isConnected || group?.blocked()) return false;
      if (response.status === 401 || response.status === 403) {
        group?.sessionUnavailable();
        display({ state: "session-unavailable" });
        return false;
      }
      const result = response.ok ? await response.json() : null;
      if (!row.isConnected || group?.blocked()) return false;
      if (result?.state === "not-approved" || result?.state === "draft-changed") {
        group?.invalidate();
        radarrPage?.reset();
        queuePanel.reset();
        historyPanel.reset();
        evidencePanel.reset();releasePanel.reset();
        catalogue.clear();
        output.textContent = "";
        approvalStatus.textContent = privateReadMessage(result);
        return false;
      }
      const matched = result?.state === "approval-matched";
      approvalStatus.textContent = matched
        ? "Approbation locale vérifiée. Cette vérification ne contacte pas la source."
        : "Approbation locale non vérifiée. Réessaie.";
      return matched;
    } catch {
      if (row.isConnected && !group?.blocked())
        approvalStatus.textContent = "Approbation locale non vérifiée. Réessaie.";
      return false;
    } finally {
      busy = false;
      sync();
      group?.sync();
    }
  }
  check.addEventListener("click", () => {
    if (!check.disabled) void verifyApproval();
  });
  button.addEventListener("click", async () => {
    if (button.disabled) return;
    group?.invalidate();
    const result = await read();
    if (result.state === "session-unavailable") group?.sessionUnavailable();
    display(result);
  });
  const radarrPage = item.kind === "radarr" ? makePrivateRadarrPagePanel(row, item, group, (nativeId)=>{evidencePanel.selectMedia(nativeId);releasePanel.selectMedia(nativeId);}) : null;
  const qualityPanel = makePrivateQualityProfilesPanel(row,item,group);
  const wantedPanel = makePrivateWantedPanel(row,item,group,qualityPanel.showProfile,qualityPanel.showTarget);
  const historyPanel = makePrivateHistoryPanel(row,item,group);
  const queuePanel = makePrivateQueuePanel(row, item, group, historyPanel.showFromQueue);
  const evidencePanel = makePrivateMediaEvidencePanel(row,item,group);
  const releasePanel=makePrivateReleaseSearchPanel(row,item,group);
  group?.add(row, item, { read, verifyApproval, focusFirstRead: () => {
    if (!row.isConnected || group.blocked() || group.running()) return;
    if (radarrPage) radarrPage.show();
    else button.focus();
  }, prepare: (expired) => {
    radarrPage?.reset();wantedPanel.reset();qualityPanel.reset();
    evidencePanel.reset();releasePanel.reset();
    prepare(expired);
  }, display: (result) => {
    if (result.state === "session-unavailable") { radarrPage?.reset(); wantedPanel.reset(); qualityPanel.reset(); queuePanel.reset(); historyPanel.reset(); evidencePanel.reset();releasePanel.reset(); }
    display(result);
  }, sync, busy: () => busy });
  row.append(check, " ", button, approvalStatus, output, catalogue.panel, makePrivateDestinationPanel(item, group));
  if (radarrPage) row.append(radarrPage.panel);
  row.append(wantedPanel.panel,qualityPanel.panel,queuePanel.panel, historyPanel.panel, evidencePanel.panel,releasePanel.panel);
}
function makePrivateMixedAgenda(items, active=false) {
  const locale = fixtureLocale();
  const copy = locale === "fr" ? {
    title: active?"Agenda des sources actives":"Agenda Sonarr et Radarr", pick: "Choisir une source", start: "Début (UTC)",
    end: "Fin (UTC)", include: "Inclure les titres non surveillés",
    shortcuts: "Raccourcis de période (UTC)", today: "Aujourd’hui", tomorrow: "Demain",
    nextWeek: "7 jours, aujourd’hui inclus", nextMonth: "31 jours, aujourd’hui inclus",
    read: "Lire l’agenda commun", previous: "Page précédente", next: "Page suivante",
    help: active?"Choisis une source de chaque type ou regroupe une à quatre sources actives. Rien n’est lu avant ta demande.":"Choisis une source de chaque type. Rien n’est lu avant ta demande.",
    invalid: "Choisis une période chronologique de 1 à 31 jours.",
    reading: "Lecture de l’agenda…", denied: "L’approbation ou la session n’est plus disponible.",
    unavailable: "Agenda indisponible.", empty: "Aucun événement signalé sur cette période.",
    partial: "Résultat partiel. Source indisponible : ", count: "Événements : ", page: "Page ",
    export: "Exporter la période (.ics)", exported: "Fichier .ics préparé.",
    exportError: "Export indisponible : les deux sources doivent toujours être lisibles.",
    fileLabel: "État du fichier", allFiles: "Tous", files: {
      reported: "Fichier signalé", none: "Aucun fichier signalé", unknown: "État du fichier inconnu",
    },
    eventLabel: "Type d’événement", allEvents: "Tous les événements",
    events: { episode: "Épisodes", "movie-release": "Toutes les sorties de films",
      theatricalOn: "Sorties cinéma", digitalOn: "Sorties numériques", physicalOn: "Sorties sur disque" },
    kinds: { theatricalOn: "cinéma", digitalOn: "numérique", physicalOn: "disque" },
  } : {
    title: active?"Active source agenda":"Sonarr and Radarr agenda", pick: "Select a source", start: "Start (UTC)",
    end: "End (UTC)", include: "Include unmonitored titles",
    shortcuts: "Date shortcuts (UTC)", today: "Today", tomorrow: "Tomorrow",
    nextWeek: "7 days, including today", nextMonth: "31 days, including today",
    read: "Read combined agenda", previous: "Previous page", next: "Next page",
    help: active?"Choose one source of each type or group one to four active sources. Nothing is read until requested.":"Choose one source of each type. Nothing is read until requested.",
    invalid: "Choose an ordered period of 1 to 31 days.",
    reading: "Reading agenda…", denied: "Approval or session is no longer available.",
    unavailable: "Agenda unavailable.", empty: "No events reported in this period.",
    partial: "Partial result. Unavailable source: ", count: "Events: ", page: "Page ",
    export: "Export period (.ics)", exported: ".ics file prepared.",
    exportError: "Export unavailable: both sources must still be readable.",
    fileLabel: "File status", allFiles: "All", files: {
      reported: "File reported", none: "No file reported", unknown: "File status unknown",
    },
    eventLabel: "Event type", allEvents: "All events",
    events: { episode: "Episodes", "movie-release": "All movie releases",
      theatricalOn: "Cinema releases", digitalOn: "Digital releases", physicalOn: "Disc releases" },
    kinds: { theatricalOn: "cinema", digitalOn: "digital", physicalOn: "disc" },
  };
  const make = (tag, text) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    return node;
  };
  const section = make("details");
  section.setAttribute("aria-label", copy.title);
  const form = make("form");
  const field = (label, node) => {
    const row = make("p");
    const text = make("label", label + " ");
    text.append(node);
    row.append(text);
    form.append(row);
    return node;
  };
  const select = (kind, label) => {
    const node = make("select");
    node.setAttribute("aria-label", label);
    const placeholder = make("option", copy.pick);
    placeholder.value = "";
    node.append(placeholder);
    for (const item of items.filter((item) => item.kind === kind)) {
      const option = make("option", item.name);
      option.value = item.id;
      node.append(option);
    }
    node.required = true;
    return field(label, node);
  };
  const groupMode=make("input");groupMode.type="checkbox";
  const pairAvailable=items.some(x=>x.kind==="sonarr")&&items.some(x=>x.kind==="radarr");
  if(active){groupMode.checked=!pairAvailable;groupMode.disabled=!pairAvailable;field(locale==="fr"?"Regrouper plusieurs sources":"Group multiple sources",groupMode);}
  const sonarr = select("sonarr", "Sonarr");
  const radarr = select("radarr", "Radarr");
  const groupFields=make("fieldset"),groupChoices=[];
  groupFields.hidden=true;
  groupFields.append(make("legend",locale==="fr"?"Sources à regrouper (1–4)":"Sources to group (1–4)"));
  for(const item of items.filter(x=>["sonarr","radarr"].includes(x.kind))){
    const box=make("input");box.type="checkbox";
    const label=make("label",item.name+" ("+(item.kind==="sonarr"?"Sonarr":"Radarr")+") ");
    label.prepend(box);
    const row=make("p");row.append(label);groupFields.append(row);
    groupChoices.push({box,source:item.id,kind:item.kind});
    box.addEventListener("change",()=>{
      const count=groupChoices.filter(x=>x.box.checked).length;
      for(const choice of groupChoices)choice.box.disabled=!choice.box.checked&&count>=4;
    });
  }
  if(active)form.append(groupFields);
  const watchFilter=make("select"),watchScope=make("select");
  const watchLabels=locale==="fr"?{unknown:"Visionnage inconnu","to-watch":"À regarder","in-progress":"En cours",watched:"Regardé",abandoned:"Abandonné",rewatch:"À revoir"}:{unknown:"Unknown watch status","to-watch":"To watch","in-progress":"In progress",watched:"Watched",abandoned:"Abandoned",rewatch:"Rewatch"};
  watchFilter.add(new Option(locale==="fr"?"Tous les états":"All statuses",""));
  for(const [value,name] of Object.entries(watchLabels))watchFilter.add(new Option(name,value));
  watchScope.add(new Option(locale==="fr"?"Épisode ou film exact":"Exact episode or film","exact-item"));
  watchScope.add(new Option(locale==="fr"?"Série ou film (déclaration globale)":"Series or film (overall declaration)","series-or-film"));
  if(active){
    field(locale==="fr"?"Filtre de visionnage":"Watch filter",watchFilter);
    field(locale==="fr"?"Niveau de déclaration":"Declaration level",watchScope);
    watchFilter.parentElement.parentElement.hidden=true;watchScope.parentElement.parentElement.hidden=true;
    watchScope.disabled=true;
    watchFilter.addEventListener("change",()=>{watchScope.disabled=!watchFilter.value;});
  }
  const personalList = make("select");
  const personalLabel = locale==="fr"?"Liste personnelle":"Personal list";
  const personalAll = locale==="fr"?"Agenda complet (sans liste)":"Full calendar (no list)";
  personalList.add(new Option(personalAll,""));
  const personalLoad = make("button",locale==="fr"?"Charger mes listes":"Load my lists");
  personalLoad.type="button";
  const personalStatus=make("p");personalStatus.setAttribute("aria-live","polite");
  const personalPages=make("p");
  let listAbort=null,listSource="";
  function resetPersonalLists(){
    listAbort?.abort();listAbort=null;listSource="";
    personalList.replaceChildren(new Option(personalAll,""));
    personalStatus.textContent="";personalPages.replaceChildren();personalLoad.disabled=false;subscriptionClear();
  }
  async function loadPersonalLists(page=1){
    if(!csrf||!active||!sonarr.value||!section.open||!section.isConnected)return;
    clear();listAbort?.abort();
    const stop=new AbortController(),source=sonarr.value;
    listAbort=stop;personalLoad.disabled=true;
    personalList.replaceChildren(new Option(personalAll,""));personalPages.replaceChildren();subscriptionClear();
    personalStatus.textContent=copy.reading;
    const valid=()=>listAbort===stop&&section.open&&section.isConnected&&sonarr.value===source;
    try{
      const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:stop.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"lists-read",draftId:source,operation:{action:"list",page}})});
      if(!valid())return;
      if(!response.ok)throw Error("unavailable");
      const envelope=await response.json(),r=envelope.result;
      if(envelope.state!=="lists-read"||!r||r.state!=="listed"||r.page!==page||!Number.isSafeInteger(r.total)||r.total<0||r.total>20000||!Array.isArray(r.lists)||r.lists.length!==Math.max(0,Math.min(20,r.total-(page-1)*20))||r.nextPage!==(page*20<r.total?page+1:null))throw Error("unavailable");
      const seen=new Set();
      for(const row of r.lists){
        if(!row||typeof row.id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(row.id)||seen.has(row.id)||typeof row.name!=="string"||row.name.length<1||row.name.length>100||!["favorites","watch-later","custom"].includes(row.kind)||!Number.isSafeInteger(row.itemCount)||row.itemCount<0||row.itemCount>1000)throw Error("unavailable");
        seen.add(row.id);
        const option=new Option(row.name+" ("+row.itemCount+")",row.id);
        option.disabled=row.itemCount>100;personalList.add(option);
      }
      listSource=source;
      personalStatus.textContent=(locale==="fr"?"Listes visibles : ":"Visible lists: ")+r.total+". "+(locale==="fr"?"100 éléments maximum par liste.":"Up to 100 items per list.");
      const button=(label,p)=>{const b=make("button",label);b.type="button";b.addEventListener("click",()=>void loadPersonalLists(p));return b;};
      if(page>1)personalPages.append(button(copy.previous,page-1)," ");
      if(r.nextPage!==null)personalPages.append(button(copy.next,r.nextPage));
    }catch{if(valid()){resetPersonalLists();personalStatus.textContent=copy.unavailable;}}
    finally{if(listAbort===stop){listAbort=null;personalLoad.disabled=false;}}
  }
  if(active){
    field(personalLabel,personalList);form.append(personalLoad,personalStatus,personalPages);
    personalLoad.addEventListener("click",()=>void loadPersonalLists(1));
    sonarr.addEventListener("change",resetPersonalLists);
    radarr.addEventListener("change",resetPersonalLists);
    groupMode.addEventListener("change",syncGroupMode);
  }
  function syncGroupMode(){
    const grouped=groupMode.checked;
    sonarr.required=!grouped;radarr.required=!grouped;
    for(const element of [sonarr.parentElement.parentElement,radarr.parentElement.parentElement,...(active?[personalList.parentElement.parentElement,personalLoad,personalStatus,personalPages]:[])])element.hidden=grouped;
    groupFields.hidden=!grouped;
    if(active){
      watchFilter.parentElement.parentElement.hidden=!grouped;watchScope.parentElement.parentElement.hidden=!grouped;
      if(!grouped){watchFilter.value="";watchScope.value="exact-item";watchScope.disabled=true;}
    }
    resetPersonalLists();clear();
  }
  const date = (label) => {
    const input = make("input");
    input.type = "date";
    input.required = true;
    return field(label, input);
  };
  const from = date(copy.start);
  const to = date(copy.end);
  const shortcuts = make("fieldset");
  shortcuts.append(make("legend", copy.shortcuts));
  for (const [label, first, last] of [
    [copy.today, 0, 0], [copy.tomorrow, 1, 1],
    [copy.nextWeek, 0, 6], [copy.nextMonth, 0, 30],
  ]) {
    const button = make("button", label);
    button.type = "button";
    button.addEventListener("click", () => {
      const now = new Date();
      const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
      const iso = (offset) => new Date(midnight + offset * 86_400_000).toISOString().slice(0, 10);
      clear();
      from.value = iso(first);
      to.value = iso(last);
    });
    shortcuts.append(button);
  }
  form.append(shortcuts);
  const include = make("input");
  include.type = "checkbox";
  field(copy.include, include);
  const files = make("select");
  files.add(new Option(copy.allFiles, ""));
  for (const [value, label] of Object.entries(copy.files)) files.add(new Option(label, value));
  field(copy.fileLabel, files);
  const monitoring=make("select");
  if(active){
    for(const [value,name] of [["",locale==="fr"?"Selon la période et le suivi":"According to period and monitoring"],["monitored",locale==="fr"?"Surveillés":"Monitored"],["unmonitored",locale==="fr"?"Non surveillés":"Unmonitored"],["unknown",locale==="fr"?"Suivi inconnu":"Monitoring unknown"]])monitoring.add(new Option(name,value));
    field(locale==="fr"?"Filtre de surveillance":"Monitoring filter",monitoring);
    monitoring.addEventListener("change",()=>{if(monitoring.value==="unmonitored"||monitoring.value==="unknown")include.checked=true;clear();});
    include.addEventListener("change",()=>{if(!include.checked&&monitoring.value!=="monitored")monitoring.value="";clear();});
  }
  const eventTypes = make("select");
  eventTypes.add(new Option(copy.allEvents, ""));
  for (const [value, label] of Object.entries(copy.events)) eventTypes.add(new Option(label, value));
  field(copy.eventLabel, eventTypes);
  const submit = make("button", copy.read);
  submit.type = "submit";
  form.append(submit);
  const status = make("p");
  status.setAttribute("role", "status");
  const results = make("ul");
  const pages = make("p");
  const stats=make("p");stats.setAttribute("aria-live","polite");
  const save = make("button", copy.export);
  save.type = "button";
  save.disabled = true;
  const exportStatus = make("p");
  exportStatus.setAttribute("aria-live", "polite");
  section.append(make("summary", copy.title), make("p", copy.help), form, status, ...(active?[stats]:[]), results, pages, save, exportStatus);
  let subscriptionAbort = null;
  let subscriptionClear = () => {};
  if(active){
    const tr=(fr,en)=>locale==="fr"?fr:en;
    const subPanel=make("details"),subList=make("ul"),subStatus=make("p");
    subStatus.setAttribute("role","status");
    const horizon=make("select"),lifetime=make("input");
    for(const n of [30,90,180,365])horizon.add(new Option(String(n),String(n)));
    horizon.value="90";
    lifetime.type="number";lifetime.min="1";lifetime.max="365";lifetime.value="90";
    const labeled=(text,node)=>{const label=make("label",text+" ");label.append(node);return label;};
    const secret=make("input");secret.type="text";secret.readOnly=true;secret.autocomplete="off";secret.spellcheck=false;secret.hidden=true;
    secret.setAttribute("aria-label",tr("URL privée à copier","Private URL to copy"));
    secret.addEventListener("focus",()=>secret.select());
    const btn=(name,fn)=>{const b=make("button",name);b.type="button";b.addEventListener("click",fn);return b;};
    const clearSecret=()=>{secret.value="";secret.hidden=true;};
    const sourceName=id=>items.find(x=>x.id===id)?.name??tr("Source sélectionnée","Selected source");
    const validSub=s=>s&&typeof s.id==="string"&&/^[a-f0-9]{32}$/.test(s.id)&&[30,90,180,365].includes(s.horizon)&&Number.isSafeInteger(s.expiresAtMs)&&typeof s.sonarr==="string"&&typeof s.radarr==="string"&&typeof s.includeUnmonitored==="boolean";
    async function requestSub(input){
      if(!csrf||!section.open||!subPanel.open||!section.isConnected||subscriptionAbort)return null;
      clearSecret();const stop=new AbortController();subscriptionAbort=stop;
      subStatus.textContent=copy.reading;
      const valid=()=>subscriptionAbort===stop&&section.open&&subPanel.open&&section.isConnected;
      try{
        const r=await fetch("/api/v1/local/active-arr-connections",{method:"POST",cache:"no-store",signal:stop.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify(input)});
        if(!valid())return null;
        if(!r.ok)throw Error("unavailable");
        const data=await r.json();if(!valid())return null;return data;
      }catch{if(valid())subStatus.textContent=tr("Opération non confirmée. Relis la liste avant de réessayer.","Operation unconfirmed. Read the list before trying again.");return null;}
      finally{if(subscriptionAbort===stop)subscriptionAbort=null;}
    }
    const showIssued=data=>{
      if(!data||data.state!=="calendar-subscription-issued"||!validSub(data.subscription)||typeof data.feedPath!=="string")return false;
      const prefix="/api/v1/local/calendar-feed/";
      if(!data.feedPath.startsWith(prefix)||!data.feedPath.endsWith(".ics")||! /^[A-Za-z0-9_-]{43}$/.test(data.feedPath.slice(prefix.length,-4)))return false;
      secret.value=location.origin+data.feedPath;secret.hidden=false;
      subStatus.textContent=tr("URL affichée une seule fois : copie-la dans ton client calendrier. Toute personne qui la possède peut lire ce flux jusqu’à révocation ou expiration.","URL shown once: copy it into your calendar client. Anyone holding it can read this feed until revocation or expiry.");
      return true;
    };
    async function loadSubs(){
      const data=await requestSub({action:"calendar-subscriptions-list"});
      if(!data)return;
      if(data.state!=="calendar-subscriptions"||!Array.isArray(data.result)||data.result.length>5||!data.result.every(validSub)){subStatus.textContent=copy.denied;return;}
      subList.replaceChildren();
      for(const s of data.result){
        const selectedFilters=s.filters??{}, filterLabels=[copy.files[selectedFilters.fileState],copy.events[selectedFilters.eventKind],selectedFilters.monitoring==="monitored"?tr("Surveillés","Monitored"):selectedFilters.monitoring==="unmonitored"?tr("Non surveillés","Unmonitored"):selectedFilters.monitoring==="unknown"?tr("Suivi inconnu","Unknown monitoring"):null].filter(Boolean);
        const li=make("li",sourceName(s.sonarr)+" + "+sourceName(s.radarr)+" · "+s.horizon+" "+tr("jours","days")+" · "+new Date(s.expiresAtMs).toLocaleDateString(locale)+(filterLabels.length?" · "+filterLabels.join(" · "):""));
        li.append(" ",btn(tr("Régénérer l’URL","Rotate URL"),async()=>{
          if(!window.confirm(tr("Invalider l’ancienne URL et créer une nouvelle URL privée ?","Invalidate the previous URL and create a new private URL?")))return;
          const result=await requestSub({action:"calendar-subscription-rotate",id:s.id,confirmedByUser:true});
          if(!showIssued(result))subStatus.textContent=copy.denied;
        })," ",btn(tr("Révoquer","Revoke"),async()=>{
          if(!window.confirm(tr("Révoquer ce flux et rendre son URL inutilisable ?","Revoke this feed and invalidate its URL?")))return;
          const result=await requestSub({action:"calendar-subscription-revoke",id:s.id,confirmedByUser:true});
          if(result?.state==="calendar-subscription-revoked")await loadSubs();else subStatus.textContent=copy.denied;
        }));
        subList.append(li);
      }
      subStatus.textContent=data.result.length?String(data.result.length)+" "+tr("abonnement(s)","subscription(s)"):tr("Aucun abonnement visible.","No visible subscriptions.");
    }
    const create=btn(tr("Créer un abonnement privé","Create private subscription"),async()=>{
      const life=Number(lifetime.value);
      if(personalList.value||groupMode.checked){subStatus.textContent=tr("Reviens à l’agenda complet de deux sources pour créer un abonnement.","Return to the full two-source agenda to create a subscription.");return;}
      if(!sonarr.value||!radarr.value||!Number.isInteger(life)||life<1||life>365){subStatus.textContent=copy.invalid;return;}
      if(!window.confirm(tr("Créer une URL privée lecture seule, accessible à quiconque la possède jusqu’à révocation ou expiration ?","Create a private read-only URL accessible to anyone holding it until revocation or expiry?")))return;
      const data=await requestSub({action:"calendar-subscription-issue",query:{sonarr:sonarr.value,radarr:radarr.value,horizon:Number(horizon.value),lifetimeDays:life,includeUnmonitored:include.checked,filters:{...(files.value?{fileState:files.value}:{}),...(eventTypes.value?{eventKind:eventTypes.value}:{}),...(monitoring.value?{monitoring:monitoring.value}:{})}},confirmedByUser:true});
      if(!showIssued(data))subStatus.textContent=copy.denied;
    });
    subPanel.append(make("summary",tr("Abonnements calendrier privés","Private calendar subscriptions")),make("p",tr("Abonnement aux deux sources et filtres de l’agenda complet, hors listes personnelles et regroupement. Pas d’accès Arr en écriture. Les applications calendrier peuvent conserver des copies et choisir leur fréquence d’actualisation.","Subscription to the two selected sources and full calendar filters, excluding personal lists and grouping. No Arr write access. Calendar apps may retain copies and set their own refresh schedule.")),labeled(tr("Horizon (jours)","Horizon (days)"),horizon)," ",labeled(tr("Validité (jours)","Lifetime (days)"),lifetime)," ",create," ",btn(tr("Lister mes abonnements","List my subscriptions"),()=>void loadSubs()),subStatus,secret,subList);
    subscriptionClear=()=>{subscriptionAbort?.abort();subscriptionAbort=null;clearSecret();subList.replaceChildren();create.disabled=Boolean(personalList.value)||groupMode.checked;subStatus.textContent=create.disabled?tr("Reviens à l’agenda complet de deux sources pour créer un abonnement.","Return to the full two-source agenda to create a subscription."):"";};
    subPanel.addEventListener("toggle",()=>{if(!subPanel.open)subscriptionClear();});
    section.append(subPanel);
  }
  let current = null;
  let exportAbort = null;
  let selectedQuery = null;
  let expiration;
  function clear() {
    subscriptionClear();
    current?.abort();
    current = null;
    exportAbort?.abort();
    exportAbort = null;
    selectedQuery = null;
    save.disabled = true;
    exportStatus.textContent = "";
    clearTimeout(expiration);
    submit.disabled = false;
    status.textContent = "";
    stats.textContent="";
    results.replaceChildren();
    pages.replaceChildren();
  }
  function renderGrouped(data,query){
    const tr=(fr,en)=>locale==="fr"?fr:en, validCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=6144;
    if(!data||data.basis!=="canonical-source-declared-events-only"||data.page!==query.page||
      !Array.isArray(data.sources)||data.sources.length!==query.sources.length||
      !["observed","partial","unavailable"].includes(data.state)||!validCount(data.totalMatches)||!validCount(data.totalCopies)||!validCount(data.sourceOnlyGroups)||
      data.totalMatches>data.totalCopies||data.sourceOnlyGroups>data.totalMatches||!Array.isArray(data.groups)||
      data.groups.length!==Math.min(20,Math.max(0,data.totalMatches-(query.page-1)*20))||data.nextPage!==(query.page*20<data.totalMatches?query.page+1:null))throw Error("grouped result");
    const states=new Map(),unavailable=[];
    let sum=0;
    for(const [i,s] of data.sources.entries()){
      if(s.source!==query.sources[i].source||s.kind!==query.sources[i].kind||!["observed","unavailable"].includes(s.state)||
        (s.state==="unavailable"?s.events!==null:!validCount(s.events)))throw Error("grouped source");
      states.set(s.source,s);
      if(s.state==="unavailable")unavailable.push(items.find(x=>x.id===s.source)?.name??s.kind);else sum+=s.events;
    }
    const expected=unavailable.length===0?"observed":unavailable.length===data.sources.length?"unavailable":"partial";
    if(data.state!==expected||sum!==data.totalCopies)throw Error("grouped coverage");
    const formatter=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
    const lines=document.createDocumentFragment(),pageCounts=new Map();
    for(const group of data.groups){
      if(!group||!["canonical","source-only"].includes(group.identity)||!["episode","movie-release"].includes(group.kind)||!Array.isArray(group.copies)||group.copies.length<1||group.copies.length>4||
        (group.identity==="source-only"&&group.copies.length!==1)||new Set(group.copies.map(c=>c.source)).size!==group.copies.length)throw Error("grouped identity");
      const li=make("li"),label=make("p"),children=make("ul"),dates=[],instants=[];
      for(const c of group.copies){
        const src=states.get(c.source),e=c.event;
        if(!src||src.state!=="observed"||!e||e.kind!==group.kind||typeof e.day!=="string"||e.day<query.window.from||e.day>query.window.to||
          (src.kind==="sonarr")!==(e.kind==="episode")||![true,false,null].includes(e.monitored)||![true,false,null].includes(e.hasFile)||
          (!query.window.includeUnmonitored&&e.monitored!==true))throw Error("grouped copy");
        const reported=e.hasFile===null?"unknown":e.hasFile?"reported":"none",monitor=e.monitored===null?"unknown":e.monitored?"monitored":"unmonitored";
        if((query.fileState&&query.fileState!==reported)||(query.monitoring&&query.monitoring!==monitor)||(query.eventKind&&query.eventKind!==e.kind&&query.eventKind!==e.releaseKind))throw Error("grouped filter");
        const child=make("li"),time=make("time");
        let text;
        if(e.kind==="episode"){
          if(typeof e.seriesTitle!=="string"||!Number.isSafeInteger(e.seasonNumber)||!Number.isSafeInteger(e.episodeNumber)||typeof e.airDateUtc!=="string"||e.airDateUtc.slice(0,10)!==e.day||!Number.isFinite(Date.parse(e.airDateUtc)))throw Error("grouped episode");
          time.dateTime=e.airDateUtc;time.textContent=formatter.format(new Date(e.airDateUtc))+" UTC";
          text=e.seriesTitle+" · S"+e.seasonNumber+" E"+e.episodeNumber+(e.episodeTitle?" · "+e.episodeTitle:"");
        }else{
          if(typeof e.title!=="string"||!Object.hasOwn(copy.kinds,e.releaseKind)||typeof e.hasFile!=="boolean"||typeof e.monitored!=="boolean")throw Error("grouped movie");
          time.dateTime=e.day;time.textContent=e.day;text=e.title+" · "+copy.kinds[e.releaseKind];
        }
        const name=items.find(x=>x.id===c.source)?.name??src.kind;
        child.append(time," · "+name+" · "+text+" · "+copy.files[reported]+" · "+(monitor==="monitored"?tr("Surveillé","Monitored"):monitor==="unmonitored"?tr("Non surveillé","Unmonitored"):tr("Suivi inconnu","Unknown monitoring")));
        children.append(child);dates.push(e.day);instants.push(e.kind==="episode"?e.airDateUtc:e.day);
        pageCounts.set(c.source,(pageCounts.get(c.source)??0)+1);
      }
      const consistency=instants.length===1?"single-copy":new Set(instants).size===1?"same-declared-date":"different-declared-dates";
      if(group.day!==dates.sort()[0]||group.dateConsistency!==consistency)throw Error("grouped dates");
      label.textContent=group.day+" · "+group.copies.length+" "+tr("copie(s)","copy/copies")+(group.identity==="source-only"?" · "+tr("Identité non recoupée","Identity not matched"):"")+(consistency==="different-declared-dates"?" · "+tr("Dates déclarées différentes","Different declared dates"):"");
      li.append(label,children);lines.append(li);
    }
    for(const [id,n] of pageCounts)if(n>states.get(id).events)throw Error("grouped counts");
    results.replaceChildren(lines);
    stats.textContent=tr("Événements regroupés : ","Grouped events: ")+data.totalMatches+" · "+tr("Copies observées : ","Observed copies: ")+data.totalCopies+" · "+tr("Identités non recoupées : ","Unmatched identities: ")+data.sourceOnlyGroups+". "+tr("Déclarations Arr uniquement. Export et création d’abonnement disponibles pour l’agenda de deux sources.","Arr declarations only. Export and new subscriptions are available for the two-source agenda.");
    if(query.watchStatus){
      const w=data.watch;
      if(!w||w.basis!=="account-declared-watch-status"||w.status!==query.watchStatus||w.scope!==query.watchScope||!Array.isArray(w.sources)||w.sources.length!==data.sources.length)throw Error("watch coverage");
      let knownCandidates=0,unknownIdentity=0,unknownWatch=0,matched=0;
      for(const [i,s] of w.sources.entries()){
        const base=data.sources[i];
        if(s.source!==base.source||s.state!==base.state)throw Error("watch source");
        if(s.state==="unavailable"){
          if([s.candidates,s.unknownIdentity,s.unknownWatch,s.matched].some(v=>v!==null))throw Error("watch unavailable");continue;
        }
        if(![s.candidates,s.unknownIdentity,s.unknownWatch,s.matched].every(validCount)||s.unknownIdentity>s.candidates||s.unknownWatch>s.candidates-s.unknownIdentity||s.matched>s.candidates-s.unknownIdentity||s.matched!==base.events||
          query.watchStatus==="unknown"&&s.matched!==s.unknownWatch)throw Error("watch counts");
        knownCandidates+=s.candidates;unknownIdentity+=s.unknownIdentity;unknownWatch+=s.unknownWatch;matched+=s.matched;
      }
      stats.textContent+=" "+tr("Visionnage déclaré : ","Declared watch status: ")+watchLabels[w.status]+" · "+(w.scope==="series-or-film"?tr("série/film","series/film"):tr("épisode/film exact","exact episode/film"))+" · "+matched+"/"+knownCandidates+" "+tr("copies filtrées","matching copies")+". "+tr("Identité inconnue exclue : ","Unknown identity excluded: ")+unknownIdentity+" · "+tr("Visionnage inconnu : ","Watch status unknown: ")+unknownWatch+". "+tr("Aucun statut d’épisode déduit d’un fichier ou du statut de sa série.","No episode status inferred from a file or its series declaration.");
    }else if(data.watch!==undefined)throw Error("unexpected watch");
    status.textContent=(unavailable.length?copy.partial+unavailable.join(", ")+". ":"")+(data.totalMatches?copy.count+data.totalMatches:copy.empty);
    const button=(name,target)=>{const b=make("button",name);b.type="button";b.addEventListener("click",()=>void read(target));return b;};
    if(query.page>1)pages.append(button(copy.previous,query.page-1)," ");
    if(data.nextPage!==null)pages.append(button(copy.next,data.nextPage));
    expiration=setTimeout(clear,5*60_000);
  }
  async function read(page) {
    if (!csrf || !section.open || !section.isConnected || submit.disabled) return;
    clear();
    const window = { from: from.value, to: to.value, includeUnmonitored: include.checked };
    const fileState = files.value;
    const eventKind = eventTypes.value;
    const grouped=active&&groupMode.checked;
    const watchStatus=grouped?watchFilter.value:"";
    const selected=groupChoices.filter(x=>x.box.checked).map(x=>({source:x.source,kind:x.kind}));
    const listId=active&&!grouped?personalList.value:"";
    if(listId&&listSource!==sonarr.value){resetPersonalLists();status.textContent=copy.denied;return;}
    const filters={window,page,...(fileState?{fileState}:{}),...(eventKind?{eventKind}:{}),...(active&&monitoring.value?{monitoring:monitoring.value}:{})};
    const query=grouped?{sources:selected,...filters,...(watchStatus?{watchStatus,watchScope:watchScope.value}:{})}:{sonarrSource:sonarr.value,radarrSource:radarr.value,...filters,...(active?{includeStatistics:true,...(listId?{listId}:{})}:{})};
    const start = Date.parse(window.from), end = Date.parse(window.to);
    if ((grouped?selected.length<1||selected.length>4:!sonarr.value||!radarr.value) || !Number.isFinite(start) || !Number.isFinite(end) ||
        end < start || end - start >= ${maxPrivateSonarrCalendarDays} * 86_400_000 ||
        window.from.length !== 10 || window.to.length !== 10) {
      status.textContent = copy.invalid;
      return;
    }
    const stop = new AbortController();
    current = stop;
    submit.disabled = true;
    status.textContent = copy.reading;
    const valid = () => current === stop && section.open && section.isConnected;
    try {
      const response = await fetch(active?"${activeArrConnectionsPath}":"${privateArrDraftMixedAgendaPath}", {
        method: "POST", cache: "no-store", signal: stop.signal,
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify(active?{action:grouped?(watchStatus?"watch-calendar":"grouped-calendar"):listId?"personal-calendar":"calendar-overview",query}:query),
      });
      if (!valid()) return;
      if (response.status === 401 || response.status === 403) {
        status.textContent = copy.denied;
        return;
      }
      if (!response.ok) throw new Error("unavailable");
      const parsed = await response.json();
      if(grouped){if(parsed.state!==(watchStatus?"watch-calendar":"grouped-calendar")||!valid())throw Error("unavailable");renderGrouped(parsed.result,query);return;}
      const personal=active&&listId&&parsed.state==="personal-calendar"?parsed.result:null;
      if(listId&&(!personal||personal.basis!=="selected-visible-list-canonical-identity-only"||personal.list?.id!==listId||!Number.isSafeInteger(personal.list.version)||!Number.isSafeInteger(personal.list.items)||personal.list.items<0||personal.list.items>100||!["favorites","watch-later","custom"].includes(personal.list.kind)||!personal.unidentifiedSourceRows))throw Error("unavailable");
      const data=active?(listId?personal.agenda:parsed.state==="calendar-overview"?parsed.result:null):parsed;
      if(!data)throw Error("unavailable");
      if (!valid()) return;
      if (data.state === "unavailable") {
        status.textContent = copy.unavailable;
        return;
      }
      if (!["observed", "partial"].includes(data.state) || !Array.isArray(data.rows) ||
          data.rows.length > 20 || data.page !== page || !data.sources) throw new Error("unavailable");
      const lines = document.createDocumentFragment();
      const formatter = new Intl.DateTimeFormat(locale, {
        dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
      });
      for (const event of data.rows) {
        const li = make("li");
        const time = make("time");
        if (event.kind === "episode") {
          time.dateTime = event.airDateUtc;
          time.textContent = formatter.format(new Date(event.airDateUtc)) + " UTC";
          li.append(time, " · Sonarr · " + event.seriesTitle + " · S" + event.seasonNumber +
            " E" + event.episodeNumber + (event.episodeTitle ? " · " + event.episodeTitle : ""));
        } else if (event.kind === "movie-release" && Object.hasOwn(copy.kinds, event.releaseKind)) {
          time.dateTime = event.day;
          time.textContent = event.day;
          li.append(time, " · Radarr · " + event.title + " · " + copy.kinds[event.releaseKind]);
        } else throw new Error("unavailable");
        if (typeof event.hasFile !== "boolean" &&
            (event.kind !== "episode" || event.hasFile !== null)) throw new Error("unavailable");
        const reported = event.hasFile === null ? "unknown" : event.hasFile ? "reported" : "none";
        if (fileState && fileState !== reported) throw new Error("unavailable");
        if (eventKind && eventKind !== event.kind &&
            (event.kind !== "movie-release" || eventKind !== event.releaseKind)) throw new Error("unavailable");
        li.append(" · " + copy.files[reported]);
        lines.append(li);
      }
      if(active){
        const s=data.statistics,validCount=n=>Number.isSafeInteger(n)&&n>=0,sum=o=>Object.values(o).reduce((a,b)=>a+b,0);
        if(!s||s.basis!=="filtered-source-declared-events"||s.coverage!==data.state||!validCount(data.totalMatches)||!s.kinds||!s.fileState||!s.monitoring||!s.sourceEvents||![...Object.values(s.kinds),...Object.values(s.fileState),...Object.values(s.monitoring)].every(validCount)||![sum(s.kinds),sum(s.fileState),sum(s.monitoring)].every(n=>n===data.totalMatches)||s.sourceEvents.sonarr!==(data.sources.sonarr==="observed"?s.kinds.episode:null)||s.sourceEvents.radarr!==(data.sources.radarr==="observed"?s.kinds.theatricalOn+s.kinds.digitalOn+s.kinds.physicalOn:null))throw Error("statistics");
        const unknown=locale==="fr"?"indisponible":"unavailable";
        stats.textContent=(locale==="fr"?"Événements filtrés observés : ":"Observed filtered events: ")+data.totalMatches+" · Sonarr "+(s.sourceEvents.sonarr??unknown)+" · Radarr "+(s.sourceEvents.radarr??unknown)+" · "+(locale==="fr"?"Épisodes ":"Episodes ")+s.kinds.episode+" · "+copy.kinds.theatricalOn+" "+s.kinds.theatricalOn+" · "+copy.kinds.digitalOn+" "+s.kinds.digitalOn+" · "+copy.kinds.physicalOn+" "+s.kinds.physicalOn+" · "+copy.files.reported+" "+s.fileState.reported+" · "+copy.files.none+" "+s.fileState.none+" · "+copy.files.unknown+" "+s.fileState.unknown+". "+(locale==="fr"?"Déclarations Arr, pas de preuve de diffusion ni de fichier physique.":"Arr declarations, not proof of broadcast or physical file.");
      }
      if(personal){
        const counts=personal.unidentifiedSourceRows;
        for(const kind of ["sonarr","radarr"]){
          const n=counts[kind];
          if(data.sources[kind]==="unavailable"?n!==null:(!Number.isSafeInteger(n)||n<0))throw Error("unavailable");
        }
        stats.textContent+=" "+(locale==="fr"?"Liste sélectionnée, éléments : ":"Selected list, items: ")+personal.list.items+" · "+(locale==="fr"?"Lignes sans identité canonique exclues : ":"Rows without canonical identity excluded: ")+"Sonarr "+(counts.sonarr??"—")+" · Radarr "+(counts.radarr??"—")+". "+(locale==="fr"?"Export disponible uniquement pour l'agenda complet.":"Export available only for the full calendar.");
      }
      results.replaceChildren(lines);
      if (!listId && data.state === "observed" && data.sources.sonarr === "observed" && data.sources.radarr === "observed") {
        selectedQuery = { ...query, page: 1 };
        save.disabled = false;
      }
      status.textContent = (data.state === "partial"
        ? copy.partial + (data.sources.sonarr === "unavailable" ? "Sonarr" : "Radarr") + ". "
        : "") + (data.totalMatches ? copy.count + data.totalMatches : copy.empty);
      const pageButton = (label, target) => {
        const button = make("button", label);
        button.type = "button";
        button.addEventListener("click", () => void read(target));
        return button;
      };
      if (page > 1) pages.append(pageButton(copy.previous, page - 1), " ");
      if (page > 1 || data.nextPage === page + 1) pages.append(copy.page + page + " ");
      if (data.nextPage === page + 1) pages.append(pageButton(copy.next, page + 1));
      expiration = setTimeout(clear, 5 * 60_000);
    } catch {
      if (valid()) status.textContent = copy.unavailable;
    } finally {
      if (current === stop) {
        submit.disabled = false;
        current = null;
      }
    }
  }
  save.addEventListener("click", async () => {
    if (!selectedQuery || save.disabled || !section.open || !section.isConnected) return;
    const stop = new AbortController();
    exportAbort = stop;
    save.disabled = true;
    exportStatus.textContent = copy.reading;
    const valid = () => exportAbort === stop && section.open && section.isConnected;
    try {
      const response = await fetch(active?"${activeArrConnectionsPath}":"${privateArrDraftMixedAgendaExportPath}", {
        method: "POST", cache: "no-store", signal: stop.signal,
        headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
        body: JSON.stringify(active?{action:"calendar-export",query:selectedQuery}:selectedQuery),
      });
      if (!valid()) return;
      if (!response.ok)throw Error("unavailable");
      let blob;
      if(active){const r=await response.json();if(r.state!=="calendar-export"||typeof r.ics!=="string"||!r.ics.startsWith("BEGIN:VCALENDAR")||!r.ics.trimEnd().endsWith("END:VCALENDAR")||new TextEncoder().encode(r.ics).length>2*1024*1024)throw Error("unavailable");blob=new Blob([r.ics],{type:"text/calendar"});}
      else{if(!response.headers.get("Content-Type")?.startsWith("text/calendar"))throw Error("unavailable");blob=await response.blob();}
      if (!valid()) return;
      const url = URL.createObjectURL(blob);
      const file = make("a");
      file.href = url;
      file.download = "arrpilot-agenda.ics";
      section.append(file);
      try { file.click(); } finally { file.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      exportStatus.textContent = copy.exported;
    } catch {
      if (valid()) exportStatus.textContent = copy.exportError;
    } finally {
      if (exportAbort === stop) {
        exportAbort = null;
        save.disabled = !selectedQuery;
      }
    }
  });
  form.addEventListener("input", clear);
  section.addEventListener("toggle", () => { if (!section.open) {clear();resetPersonalLists();} });
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    void read(1);
  });
  if(active&&groupMode.checked)syncGroupMode();
  return { section, clear };
}
function makePrivateReadGroup() {
  const section = document.createElement("section");
  section.setAttribute("aria-label", "Lecture groupée des sources privées");
  const hint = document.createElement("p");
  const minSources = 2, maxSources = 4, concurrency = 2, observationMs = 5 * 60_000;
  hint.textContent = "Sélectionne de deux à quatre brouillons. Chaque approbation est vérifiée séparément.";
  const selectedCount = document.createElement("p");
  const verify = document.createElement("button");
  verify.type = "button";
  verify.textContent = "Vérifier les approbations sélectionnées";
  verify.disabled = true;
  const verificationStatus = document.createElement("p");
  verificationStatus.setAttribute("role", "status");
  const firstReads = document.createElement("div");
  firstReads.setAttribute("role", "group");
  firstReads.setAttribute("aria-label", "Accès à la première lecture par source");
  firstReads.hidden = true;
  let approvalExpiry;
  function clearFirstReads() {
    clearTimeout(approvalExpiry);
    firstReads.replaceChildren();
    firstReads.hidden = true;
  }
  const go = document.createElement("button");
  go.type = "button";
  go.textContent = "Lire les sources sélectionnées";
  go.disabled = true;
  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = "Relancer les sources en échec";
  retry.hidden = true;
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const reports = document.createElement("ul");
  reports.setAttribute("aria-label", "État des sources sélectionnées");
  const catalogue = makePrivateCataloguePanel("Bibliothèque des sources sélectionnées", "Pages de la bibliothèque groupée", true, async ({ run, sources }) => {
    if (!isFresh(run) || running || blocked) return false;
    const observed = sources.filter(({ receivedAt }) => receivedAt !== null);
    if (!observed.length || observed.some(({ observation }) => typeof observation !== "string")) {
      invalidate();
      status.textContent = "Relis les sources pour préparer un export.";
      sync();
      return false;
    }
    const response = await fetch("${privateArrDraftExportCheckPath}", {
      method: "POST", cache: "no-store",
      headers: { "content-type": "application/json", "x-arrpilot-csrf": csrf },
      body: JSON.stringify({ sources: observed.map(({ draftId, observation }) => ({ draftId, observation })) }),
    });
    if (!isFresh(run) || !section.isConnected || running || blocked) return false;
    if (response.status === 401 || response.status === 403) {
      sessionUnavailable();
      return false;
    }
    if (response.status !== 204) {
      invalidate();
      status.textContent = "La lecture n’a pas pu être vérifiée pour l’export. Relis les sources.";
      sync();
      return false;
    }
    return true;
  }, sessionUnavailable);
  section.append(hint, selectedCount, verify, go, verificationStatus, firstReads, retry, status, reports, catalogue.panel);
  const items = [];
  let running = false;
  let blocked = false;
  let observation = null;
  let expiration;
  function invalidate() {
    verificationStatus.textContent = "";
    clearFirstReads();
    clearTimeout(expiration);
    observation = null;
    retry.hidden = true;
    status.textContent = "";
    reports.replaceChildren();
    catalogue.clear();
  }
  function isFresh(run) {
    return observation === run && performance.now() < run.deadline;
  }
  function expire(run) {
    if (observation !== run) return;
    invalidate();
    for (const { control } of run.items) control.prepare(true);
    status.textContent = "La lecture groupée a expiré. Relis les sources pour afficher des résultats à jour.";
    sync();
  }
  function canRetry(result) {
    return result?.state === "unavailable" || result?.state === "failed";
  }
  function selected() {
    return items.filter(({ check }) => check.checked);
  }
  function sessionUnavailable() {
    blocked = true;
    mixedQueue?.clear();
    invalidate();
    status.textContent = privateReadMessage({ state: "session-unavailable" });
    for (const { control } of items) control.display({ state: "session-unavailable" });
    sync();
  }
  function sync() {
    const current = selected();
    selectedCount.textContent = current.length + " / " + Math.min(maxSources, items.length) + " sources sélectionnées.";
    const busy = items.some(({ control }) => control.busy());
    go.disabled = blocked || running || current.length < minSources || current.length > maxSources || busy;
    verify.disabled = go.disabled;
    retry.hidden = blocked || observation === null || !isFresh(observation) ||
      !observation.items.some((entry) => canRetry(observation.results.get(entry)));
    retry.disabled = running || busy;
    for (const { check, control } of items) {
      check.disabled = blocked || running || (!check.checked && current.length >= maxSources);
      control.sync();
    }
  }
  function render(run) {
    const entries = [];
    const sources = [];
    const snapshots = [];
    reports.replaceChildren();
    run.items.forEach((entry, index) => {
      const result = run.results.get(entry);
      const source = String(index + 1);
      const { item } = entry;
      const label = source + ". " + item.name + " (" + (item.kind === "sonarr" ? "Sonarr" : "Radarr") + ")";
      const line = document.createElement("li");
      line.textContent = label + " : " + privateReadMessage(result);
      appendPrivateReadTime(line, result);
      reports.append(line);
      snapshots.push({ source, kind: item.kind, draftId: item.id,
        receivedAt: result.state === "available" ? result.receivedAt : null,
        observation: result.observation });
      if (result.state !== "available") return;
      sources.push({ source, label });
      entries.push(...result.entries.map((entry) => ({ ...entry, source, sourceLabel: label })));
    });
    const order = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
    for (const entry of entries) if (entry.episodeRead) entry.episodeRead = { ...entry.episodeRead, deadline: run.deadline };
    entries.sort((a, b) => order.compare(a.title, b.title) || order.compare(a.source, b.source));
    const coverage = sources.length + " / " + run.items.length + " sources lues.";
    status.textContent = sources.length === 0
      ? "Lecture terminée. Aucune source n’a pu être lue."
      : sources.length < run.items.length
        ? "Lecture terminée. Résultat partiel : " + coverage
        : "Lecture terminée. " + coverage + (entries.length ? "" : " Tous les catalogues lus sont vides.");
    catalogue.show(entries, sources, { run, sources: snapshots });
  }
  async function readBatch(run, targets, isRetry = false) {
    running = true;
    sync();
    for (const { control } of targets) control.prepare();
    status.textContent = isRetry
      ? "Nouvelle tentative : " + targets.length + (targets.length === 1 ? " source…" : " sources…")
      : "Lecture de " + targets.length + " sources en cours…";
    try {
      // Keep at most two existing, independently authorized requests in
      // flight. If a batch loses the Web session, never start another.
      const updates = new Map();
      for (let offset = 0; offset < targets.length; offset += concurrency) {
        const batch = targets.slice(offset, offset + concurrency);
        const results = await Promise.all(batch.map(({ control }) => control.read()));
        if (!section.isConnected || blocked) return;
        if (results.some(({ state }) => state === "session-unavailable")) {
          sessionUnavailable();
          return;
        }
        if (!isFresh(run)) {
          expire(run);
          return;
        }
        batch.forEach((entry, index) => updates.set(entry, results[index]));
      }
      for (const [entry, result] of updates) {
        run.results.set(entry, result);
        entry.control.display(result);
      }
      render(run);
    } finally {
      running = false;
      sync();
    }
  }
  verify.addEventListener("click", async () => {
    if (verify.disabled || !section.isConnected) return;
    const current = selected();
    running = true;
    clearFirstReads();
    verificationStatus.textContent = "Vérification locale en cours…";
    sync();
    try {
      const matched = [];
      for (let offset = 0; offset < current.length; offset += concurrency) {
        const batch = current.slice(offset, offset + concurrency);
        const results = await Promise.all(batch.map(({ control }) => control.verifyApproval()));
        if (!section.isConnected || blocked) return;
        batch.forEach((entry, index) => { if (results[index]) matched.push(entry); });
      }
      verificationStatus.textContent = matched.length + " / " + current.length +
        " approbations vérifiées. Aucune source contactée.";
      for (const { item, control } of matched) {
        const jump = document.createElement("button");
        jump.type = "button";
        jump.textContent = (item.kind === "radarr"
          ? "Ouvrir la recherche Radarr : " : "Aller à la lecture Sonarr : ") + item.name;
        jump.addEventListener("click", control.focusFirstRead);
        firstReads.append(jump);
      }
      firstReads.hidden = matched.length === 0;
      if (matched.length) approvalExpiry = setTimeout(() => {
        if (!section.isConnected) return;
        clearFirstReads();
        verificationStatus.textContent = "Vérifie de nouveau les approbations avant de poursuivre.";
      }, observationMs);
    } finally {
      running = false;
      sync();
    }
  });
  go.addEventListener("click", async () => {
    if (go.disabled || !section.isConnected) return;
    const current = selected();
    if (current.length < minSources || current.length > maxSources) return;
    invalidate();
    const run = { items: current, results: new Map(), deadline: performance.now() + observationMs };
    observation = run;
    expiration = setTimeout(() => expire(run), observationMs);
    await readBatch(run, current);
  });
  retry.addEventListener("click", async () => {
    if (retry.hidden || retry.disabled || !section.isConnected || observation === null) return;
    const run = observation;
    if (!isFresh(run)) {
      expire(run);
      return;
    }
    const targets = run.items.filter((entry) => canRetry(run.results.get(entry)));
    if (targets.length > 0) await readBatch(run, targets, true);
  });
  return {
    section, sync, invalidate, sessionUnavailable, running: () => running, blocked: () => blocked,
    add(row, item, control) {
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.setAttribute("aria-label", "Sélectionner pour la lecture groupée : " + item.name);
      label.append(check, " Inclure dans la lecture groupée");
      check.addEventListener("change", () => { invalidate(); sync(); });
      items.push({ check, control, item });
      row.append(label);
    },
  };
}
let mixedAgenda;
let activeMixedAgenda;
let mixedQueue;
async function activeSourceRequest(action, draftId, proof, after, operationId, journalOptions, targetedAccess) {
  const request = await fetch("${activeArrConnectionsPath}", {
    method: "POST",
    headers: {"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},
    body: JSON.stringify({action,...(draftId ? {draftId} : {}),...(proof ? {proof} : {}),...(after ? {after} : {}),...(operationId ? {operationId} : {}),...(action==="journal"&&journalOptions?.operation?{operation:journalOptions.operation}:{}),...(action==="journal"&&journalOptions?.summaryDays?{summaryDays:journalOptions.summaryDays}:{}),...(targetedAccess!==undefined?{enable:targetedAccess}:{})}),
  });
  if (!request.ok) throw new Error("unavailable");
  return request.json();
}
function attachActiveActivation(row,item) {
  const panel=document.createElement("section");
  const test=document.createElement("button");
  const confirm=document.createElement("button");
  const result=document.createElement("p");
  test.type=confirm.type="button";
  test.textContent="Tester pour activer en lecture seule";
  confirm.textContent="Confirmer l’activation (lecture seule)";
  confirm.hidden=true;
  result.setAttribute("role","status");
  let proof=null;
  test.addEventListener("click",async()=>{
    test.disabled=true; confirm.hidden=true; proof=null;
    result.textContent="Vérification de la source…";
    try {
      const observed=await activeSourceRequest("test",item.id);
      if(observed.state!=="tested") {
        result.textContent="Test refusé ou source indisponible. Vérifie l’approbation locale.";
        return;
      }
      result.textContent=observed.kind+" "+observed.version+" · "+observed.profiles+" profils · "+observed.folders+" dossiers. Aucun droit d’écriture.";
      proof=observed.proof; confirm.hidden=false;
    } catch {result.textContent="Vérification indisponible.";}
    finally {test.disabled=false;}
  });
  confirm.addEventListener("click",async()=>{
    if(!proof) return;
    confirm.disabled=true; test.disabled=true;
    try {
      const observed=await activeSourceRequest("activate",item.id,proof);
      if(observed.state==="activated") {await load(); return;}
      result.textContent="Activation refusée : refais le test.";
    } catch {result.textContent="Activation non confirmée. Recharge la page.";}
    finally {proof=null; confirm.hidden=true; confirm.disabled=false;test.disabled=false;}
  });
  panel.append(test,confirm,result); row.append(panel);
}
function makeActivePersonalPreferencePanel(row,item,group,onChanged){
  const panel=document.createElement("details"),french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en,film=item.kind==="radarr";
  const heading=document.createElement("summary");heading.textContent=l("Priorités et exclusions personnelles","Personal priorities and exclusions");
  const hint=document.createElement("p");hint.textContent=l("Tes préférences locales, uniquement pour cette source et ce média. Elles ne changent ni la surveillance ni les profils Arr, et ne déclenchent aucune recherche.","Your local preferences for this source and media only. They do not change Arr monitoring or profiles, and do not trigger searches.");
  const numberField=(fr,en,min)=>{const label=document.createElement("label"),input=document.createElement("input");input.type="number";input.min=String(min);input.max="2147483647";input.step="1";label.append(l(fr,en)," ",input);return {label,input};};
  const media=numberField(film?"Identifiant film":"Identifiant série",film?"Movie ID":"Series ID",1),season=numberField("Saison","Season",0),episode=numberField("Épisode","Episode",1);
  const read=document.createElement("button");read.type="button";read.textContent=l("Lire mes préférences","Read my preferences");
  const priority=document.createElement("select"),exclusion=document.createElement("select"),until=document.createElement("input"),reason=document.createElement("input"),save=document.createElement("button"),status=document.createElement("p"),form=document.createElement("fieldset");
  status.setAttribute("role","status");save.type="button";save.textContent=l("Enregistrer mes préférences","Save my preferences");until.type="datetime-local";reason.type="text";reason.maxLength=160;
  for(const [key,fr,en] of [["normal","Normale","Normal"],["high","Haute","High"],["low","Basse","Low"]])priority.add(new Option(l(fr,en),key));
  for(const [key,fr,en] of [["none","Aucune","None"],["ignored","Ignoré","Ignored"],["deferred","Différé","Deferred"]])exclusion.add(new Option(l(fr,en),key));
  const field=(fr,en,node)=>{const label=document.createElement("label");label.append(l(fr,en)," ",node);return label;};
  form.append(field("Priorité","Priority",priority)," ",field("Exclusion locale","Local exclusion",exclusion)," ",field("Jusqu’au","Until",until)," ",field("Motif personnel facultatif","Optional personal reason",reason)," ",save);
  let active,loaded,version,originalUntil,originalDisplay,expiry,canEdit=false;
  const number=(node,min)=>node.value!==""&&Number.isSafeInteger(Number(node.value))&&Number(node.value)>=min&&Number(node.value)<=2147483647?Number(node.value):null;
  function target(){const id=number(media.input,1);if(id===null)return null;if(film)return {kind:"film",movieId:id};const s=number(season.input,0),e=number(episode.input,1);return s===null||e===null?null:{kind:"episode",seriesId:id,seasonNumber:s,episodeNumber:e};}
  const matching=(a,b)=>a?.kind===b.kind&&(b.kind==="film"?a.movieId===b.movieId&&Number.isSafeInteger(a.tmdbId)&&a.tmdbId>0&&(b.tmdbId===undefined||a.tmdbId===b.tmdbId):a.seriesId===b.seriesId&&a.seasonNumber===b.seasonNumber&&a.episodeNumber===b.episodeNumber&&Number.isSafeInteger(a.episodeId)&&a.episodeId>0&&(b.episodeId===undefined||a.episodeId===b.episodeId));
  function sync(){const blocked=group?.blocked()??false;read.disabled=blocked||!!active||target()===null;form.disabled=blocked||!!active||loaded===undefined||!canEdit;until.disabled=exclusion.value!=="deferred"||form.disabled;}
  function reset(){active?.abort();active=undefined;clearTimeout(expiry);loaded=undefined;version=undefined;canEdit=false;originalUntil=null;originalDisplay="";priority.value="normal";exclusion.value="none";until.value=reason.value="";status.textContent="";sync();}
  function displayDate(ms){if(ms===null)return "";const date=new Date(ms);return Number.isFinite(date.getTime())?new Date(ms-date.getTimezoneOffset()*60000).toISOString().slice(0,16):"";}
  async function run(action,requested,fields){
    if(!csrf||!row.isConnected||group?.blocked()||!panel.open||!requested)return;
    const controller=new AbortController();active=controller;sync();status.textContent=l("Lecture…","Reading…");
    const current=()=>active===controller&&row.isConnected&&panel.open&&!group?.blocked()&&!controller.signal.aborted;
    const fail=()=>{if(current()){reset();status.textContent=l("Préférences indisponibles. Relis le média.","Preferences unavailable. Read the media again.");}};
    try{
      const response=await fetch("${activePersonalPreferencePath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,source:item.id,target:requested,...(fields??{})})});
      if(!current())return;if(response.status===401||response.status===403){group?.sessionUnavailable();return;}if(!response.ok)return fail();
      const data=await response.json();if(!current())return;
      if(data.state==="conflict"){onChanged?.(loaded,undefined);reset();status.textContent=l("Ces préférences ont changé. Relis avant d’enregistrer.","Preferences changed. Read again before saving.");return;}
      if(data.state==="invalid"){status.textContent=l("La date ou le motif n’est pas valide.","The date or reason is invalid.");return;}
      const p=data.preference;
      if(data.state!==(action==="preference-save"?"saved":"visible")||data.effect!=="personal-local-only"||data.source!==item.id||typeof data.canEdit!=="boolean"||!matching(data.target,requested)||!p||!["low","normal","high"].includes(p.priority)||!["none","ignored","deferred"].includes(p.exclusion)||!["none","ignored","deferred"].includes(p.effectiveExclusion)||!Number.isSafeInteger(p.version)||p.version<0||typeof p.expired!=="boolean"||(p.reason!==null&&typeof p.reason!=="string"))return fail();
      loaded=data.target;version=p.version;canEdit=data.canEdit;onChanged?.(loaded,p);priority.value=p.priority;exclusion.value=p.exclusion;originalUntil=p.untilMs;originalDisplay=displayDate(p.untilMs);until.value=originalDisplay;reason.value=p.reason??"";
      const effect=p.effectiveExclusion==="ignored"?l("Ignoré","Ignored"):p.effectiveExclusion==="deferred"?l("Différé","Deferred"):l("Aucune exclusion effective","No effective exclusion");
      status.textContent=(action==="preference-save"?l("Préférences enregistrées. ","Preferences saved. "):l("Préférences personnelles. ","Personal preferences. "))+effect+(p.expired?l(" · report expiré"," · deferral expired"):"")+(!canEdit?l(" · lecture seule pour ce rôle"," · read-only for this role"):"");
      clearTimeout(expiry);expiry=setTimeout(reset,60000);
    }catch{fail();}finally{if(active===controller){active=undefined;sync();}}
  }
  read.addEventListener("click",()=>{const t=target();reset();if(t)void run("preference-read",t);});
  save.addEventListener("click",()=>{if(!loaded||!canEdit||!Number.isSafeInteger(version))return;const date=exclusion.value==="deferred"?(until.value===originalDisplay?originalUntil:new Date(until.value).getTime()):null;if(exclusion.value==="deferred"&&(!Number.isSafeInteger(date)||date<=Date.now())){status.textContent=l("Choisis une échéance future ou annule le report.","Choose a future expiry or clear the deferral.");return;}void run("preference-save",loaded,{expectedVersion:version,preference:{priority:priority.value,exclusion:exclusion.value,untilMs:date,reason:reason.value.trim()||null}});});
  for(const input of [media.input,season.input,episode.input])input.addEventListener("input",reset);
  exclusion.addEventListener("change",sync);panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  panel.append(heading,hint,media.label);if(!film)panel.append(season.label,episode.label);panel.append(" ",read,status,form);reset();
  return {panel,reset,showTarget(t){if(!row.isConnected||group?.blocked())return;reset();media.input.value=String(t.kind==="film"?t.movieId:t.seriesId);if(t.kind==="episode"){season.input.value=String(t.seasonNumber);episode.input.value=String(t.episodeNumber);}panel.open=true;void run("preference-read",t);heading.focus();}};
}
function makePrivateRadarrCollectionsPanel(row,item,group,fetchRead,onSelect){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en;
  const panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),read=document.createElement("button"),status=document.createElement("p"),results=document.createElement("ul"),members=document.createElement("ul");
  heading.textContent=l("Collections connues de Radarr","Collections known to Radarr");
  hint.textContent=l("Lecture locale uniquement. Les films recensés ne prouvent ni l’exhaustivité de la collection, ni la présence de fichiers. Le suivi et la recherche après ajout sont des réglages rapportés, aucun changement n’est effectué.","Local read only. Reported films do not establish collection completeness or file presence. Monitoring and search-on-add are reported settings; nothing is changed.");if(item.version==="7.0.3.10918")hint.textContent+=" "+l("Radarr ne surveille pas uniquement les futurs films d’une collection : il peut aussi inscrire des films connus absents. Utilise la sélection explicite des titres connus.","Radarr collection monitoring is not future-only: it can also register known missing movies. Select known titles explicitly.");
  read.type="button";read.textContent=l("Lire les collections connues","Read known collections");status.setAttribute("role","status");results.setAttribute("aria-label",l("Collections rapportées","Reported collections"));members.setAttribute("aria-label",l("Films connus de la collection","Known collection films"));
  const pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647,total=v=>Number.isSafeInteger(v)&&v>=0&&v<=200;
  let active=null,expiry,known=new Set();
  function sync(){read.disabled=!!active||group.blocked();}
  function reset(){active?.abort();active=null;clearTimeout(expiry);known=new Set();status.textContent="";results.replaceChildren();members.replaceChildren();sync();}
  function fail(){reset();status.textContent=l("Collections indisponibles. Aucune absence n’est établie.","Collections unavailable. Absence is not established.");}
  function validSummary(c){return c&&pos(c.nativeId)&&pos(c.tmdbId)&&typeof c.title==="string"&&c.title.length>0&&c.title.length<=200&&typeof c.monitored==="boolean"&&typeof c.searchOnAdd==="boolean"&&total(c.knownMemberCount)&&total(c.registeredCount)&&total(c.notRegisteredCount)&&total(c.excludedCount)&&c.knownMemberCount===c.registeredCount+c.notRegisteredCount&&c.excludedCount<=c.knownMemberCount&&c.metadataCompleteness==="not-established";}
  function description(c){return c.title+" · TMDB "+c.tmdbId+" · "+c.knownMemberCount+" "+l("films connus","known films")+" · "+c.registeredCount+" "+l("inscrits selon Radarr","reported registered")+" · "+c.notRegisteredCount+" "+l("non inscrits selon Radarr","reported not registered")+" · "+c.excludedCount+" "+l("exclus","excluded")+" · "+(c.monitored?l("collection surveillée","collection monitored"):l("collection non surveillée","collection unmonitored"))+" · "+(c.searchOnAdd?l("recherche à l’ajout activée","search-on-add enabled"):l("recherche à l’ajout désactivée","search-on-add disabled"));}
  function alive(controller){return active===controller&&!controller.signal.aborted&&row.isConnected&&panel.open&&!group.blocked();}
  function expire(){clearTimeout(expiry);expiry=setTimeout(()=>{reset();status.textContent=l("Observation expirée. Relis les collections.","Observation expired. Read collections again.");},60000);}
  async function observe(selection){
    if(active||group.blocked()||!row.isConnected||!panel.open||selection.mode==="tmdb"&&!known.has(selection.id))return;
    if(selection.mode==="known")reset();else members.replaceChildren();
    const controller=new AbortController();active=controller;sync();status.textContent=l("Lecture locale…","Reading local collections…");
    try{
      const response=await fetchRead("/local/private-radarr-collections",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,selection}),signal:controller.signal});
      if(!alive(controller))return;
      if(response.status===401||response.status===403){group.sessionUnavailable();return;}if(!response.ok)return fail();
      const data=await response.json();if(!alive(controller))return;
      if(data?.source!==item.id)return fail();
      if(data.state==="incompatible"){reset();status.textContent=l("Version Radarr non qualifiée pour cette lecture.","Radarr version not qualified for this read.");return;}
      if(data.version!=="7.0.3.10918"||data.catalogueScope!=="known-by-this-radarr"||data.fileEvidence!=="not-checked"||!Number.isSafeInteger(data.observedAtMs)||data.observedAtMs<=0)return fail();
      if(selection.mode==="known"){
        if(data.state!=="known"||!Array.isArray(data.collections)||data.collections.length>100||!data.collections.every(validSummary)||new Set(data.collections.map(c=>c.tmdbId)).size!==data.collections.length||new Set(data.collections.map(c=>c.nativeId)).size!==data.collections.length)return fail();
        known=new Set(data.collections.map(c=>c.tmdbId));for(const c of data.collections){const li=document.createElement("li"),label=document.createElement("p"),button=document.createElement("button");label.textContent=description(c);button.type="button";button.textContent=l("Voir les films connus","View known films")+" · "+c.title;button.addEventListener("click",()=>void observe({mode:"tmdb",id:c.tmdbId}));li.append(label,button);results.append(li);}
        status.textContent=data.collections.length?l("Collections connues rapportées. Sélectionne une collection.","Known collections reported. Select a collection."):l("Aucune collection rapportée par cette source, catalogue externe non vérifié.","No collection reported by this source; external catalogue not checked.");
      }else if(data.state==="not-reported"&&data.collectionTmdbId===selection.id){status.textContent=l("Cette collection n’est plus rapportée. Relis la liste.","This collection is no longer reported. Read the list again.");known.delete(selection.id);results.replaceChildren();known.clear();
      }else{
        const c=data.collection;if(data.state!=="detail"||!validSummary(c)||c.tmdbId!==selection.id||!Array.isArray(c.members)||c.members.length!==c.knownMemberCount||new Set(c.members.map(m=>m.tmdbId)).size!==c.members.length||!c.members.every(m=>pos(m.tmdbId)&&typeof m.title==="string"&&m.title.length>0&&m.title.length<=200&&(m.year===null||Number.isSafeInteger(m.year)&&m.year>=1800&&m.year<=9999)&&["tba","announced","inCinemas","released","deleted","unknown"].includes(m.releaseState)&&["reported-registered","reported-not-registered"].includes(m.registration)&&typeof m.excluded==="boolean"&&m.file==="not-checked")||c.members.filter(m=>m.registration==="reported-registered").length!==c.registeredCount||c.members.filter(m=>m.excluded).length!==c.excludedCount)return fail();
        const releaseLabels={tba:l("À annoncer","TBA"),announced:l("Annoncé","Announced"),inCinemas:l("Au cinéma","In cinemas"),released:l("Sorti selon Radarr","Reported released"),deleted:l("Retiré selon Radarr","Reported deleted"),unknown:l("Sortie inconnue","Release unknown")};
        for(const m of c.members){const li=document.createElement("li"),info=document.createElement("p");info.textContent=m.title+(m.year?" ("+m.year+")":"")+" · TMDB "+m.tmdbId+" · "+releaseLabels[m.releaseState]+" · "+(m.registration==="reported-registered"?l("Inscrit selon Radarr","Reported registered"):l("Non inscrit selon Radarr","Reported not registered"))+(m.excluded?" · "+l("Exclu","Excluded"):"")+" · "+l("Fichier non vérifié","File not checked");li.append(info);if(m.registration==="reported-not-registered"&&!m.excluded&&m.releaseState!=="deleted"){const prepare=document.createElement("button");prepare.type="button";prepare.textContent=l("Préparer cet ajout","Prepare this addition")+" · "+m.title;prepare.addEventListener("click",()=>{if(row.isConnected&&!group.blocked()&&known.has(c.tmdbId))onSelect(m.tmdbId);});li.append(prepare);}members.append(li);}
        status.textContent=description(c)+" · "+l("Exhaustivité inconnue.","Completeness unknown.");
      }
      expire();
    }catch{if(alive(controller))fail();}finally{if(active===controller){active=null;sync();}}
  }
  read.addEventListener("click",()=>void observe({mode:"known"}));panel.addEventListener("toggle",()=>{if(!panel.open)reset();});panel.append(heading,hint,read,status,results,members);sync();return {panel,reset};
}

// Interactive metadata lookup on an active Radarr source, not a local scan,
// release search or addition. The operator explicitly launches every query.
function makePrivateNativeLookupPanel(row,item,group,fetchRead,onSelect,onMonitor){
  const movie=item.kind==="radarr",provider=movie?"TMDB":"TVDB",idMode=provider.toLowerCase(),idKey=movie?"tmdbId":"tvdbId";
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en;
  const panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),modeLabel=document.createElement("label"),mode=document.createElement("select"),termLabel=document.createElement("label"),term=document.createElement("input"),yearLabel=document.createElement("label"),year=document.createElement("input"),search=document.createElement("button"),status=document.createElement("p"),results=document.createElement("ol");
  heading.textContent=movie?l("Rechercher de nouveaux films dans Radarr","Find new movies in Radarr"):l("Rechercher de nouvelles séries dans Sonarr","Find new series in Sonarr");
  hint.textContent=movie?l("Recherche de métadonnées à la demande : Radarr peut consulter son fournisseur externe. Aucune recherche de release, aucun ajout ni téléchargement. La présence dans le catalogue local n’est pas vérifiée.","On-demand metadata lookup: Radarr may contact its metadata provider. No release search, addition or download. Local catalogue presence is not checked."):l("Recherche de métadonnées à la demande : Sonarr peut consulter son fournisseur externe. Les saisons connues sont indiquées à titre informatif. Aucun ajout, suivi ni téléchargement ; la présence locale n’est pas vérifiée.","On-demand metadata lookup: Sonarr may contact its provider. Known seasons are informational. No addition, monitoring or download; local presence is not checked.");
  modeLabel.append(l("Type de recherche","Lookup type"),mode);for(const [id,title] of [["title",l("Titre","Title")],[idMode,provider],["imdb","IMDb"]])mode.add(new Option(title,id));
  termLabel.append(l("Titre ou identifiant fournisseur","Title or provider ID"),term);term.maxLength=100;term.autocomplete="off";
  yearLabel.append(l("Année (facultative)","Year (optional)"),year);year.type="number";year.min="1800";year.max="9999";
  search.type="button";search.textContent=l("Lancer la recherche de métadonnées","Start metadata lookup");status.setAttribute("role","status");results.setAttribute("aria-label",movie?l("Résultats de recherche Radarr","Radarr lookup results"):l("Résultats de recherche Sonarr","Sonarr lookup results"));
  let active,expiry;const pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  function query(){const value=term.value.trim(),yr=year.value.trim();if(mode.value===idMode)return /^[1-9][0-9]{0,9}$/.test(value)&&pos(Number(value))?{mode:idMode,id:Number(value)}:null;if(mode.value==="imdb")return /^tt[0-9]{7,12}$/.test(value)?{mode:"imdb",id:value}:null;if(value.length<2||value.length>100||yr!==""&&(!/^[0-9]{4}$/.test(yr)||Number(yr)<1800||Number(yr)>9999))return null;return {mode:"title",title:value,...(yr?{year:Number(yr)}:{})};}
  function sync(){search.disabled=!!active||group.blocked()||!query();yearLabel.hidden=mode.value!=="title";}
  function reset(){active?.abort();active=undefined;clearTimeout(expiry);status.textContent="";results.replaceChildren();sync();}
  function unavailable(){results.replaceChildren();status.textContent=l("Recherche indisponible. Aucun résultat de présence locale ne peut être déduit.","Lookup unavailable. Local presence cannot be inferred.");}
  for(const field of [mode,term,year])field.addEventListener("input",reset);panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  search.addEventListener("click",async()=>{const requested=query();if(!requested||group.blocked()||active)return;reset();const controller=new AbortController();active=controller;sync();status.textContent=l("Recherche en cours…","Looking up titles…");try{
    const response=await fetchRead(movie?"${privateWebRadarrLookupPath}":"${privateWebSonarrLookupPath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,query:requested}),signal:controller.signal});
    if(controller.signal.aborted||active!==controller||!row.isConnected)return;if(!response.ok){if(response.status===401||response.status===403)group.sessionUnavailable();return unavailable();}
    const data=await response.json();if(controller.signal.aborted||active!==controller||!row.isConnected)return;
    if(data?.source!==item.id)return unavailable();if(data.state==="incompatible"){status.textContent=movie?l("Version Radarr non qualifiée pour cette recherche.","Radarr version not qualified for lookup."):l("Version Sonarr non qualifiée pour cette recherche.","Sonarr version not qualified for lookup.");return;}
    if(data.state!=="observed"||data.lookupVersion!==(movie?"7.0.3.10918":"4.0.20.3014")||data.presence!=="not-checked"||!Array.isArray(data.candidates)||data.candidates.length>30||!Number.isSafeInteger(data.matching)||!Number.isSafeInteger(data.conflicting)||typeof data.truncated!=="boolean"||!Number.isSafeInteger(data.observedAtMs)||data.observedAtMs<=0)return unavailable();
    const seen=new Set(),els=[];for(const m of data.candidates){if(!pos(m[idKey])||seen.has(m[idKey])||typeof m.title!=="string"||m.title.length>200||m.registration!=="not-checked"||m.year!==null&&(!Number.isSafeInteger(m.year)||m.year<1800||m.year>9999)||m.overview!==null&&typeof m.overview!=="string")return unavailable();if(requested.mode===idMode&&m[idKey]!==requested.id||requested.mode==="imdb"&&m.imdbId!==requested.id)return unavailable();seen.add(m[idKey]);const li=document.createElement("li"),strong=document.createElement("strong");strong.textContent=m.title+(m.year?" ("+m.year+")":"")+" · "+provider+" "+m[idKey];li.append(strong);if(movie&&m.excluded===true)li.append(" · "+l("Exclu selon Radarr","Excluded by Radarr"));if(m.overview){const p=document.createElement("p");p.textContent=m.overview;li.append(p);}if(!movie){if(m.seasons!==null&&(!Array.isArray(m.seasons)||m.seasons.length>128||!m.seasons.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=999)))return unavailable();const seasons=document.createElement("p");seasons.textContent=l("Saisons connues : ","Known seasons: ")+(m.seasons===null?l("Inconnues","Unknown"):m.seasons.length?m.seasons.map(n=>n===0?"S00":"S"+String(n).padStart(2,"0")).join(", "):l("Aucune référencée","None reported"));li.append(seasons);if(["standard","anime","daily"].includes(m.seriesType))li.append(l(" · Type : "," · Type: ")+m.seriesType);if(["continuing","ended","upcoming","deleted"].includes(m.status))li.append(l(" · Statut : "," · Status: ")+m.status);if(typeof m.originalTitle==="string"&&m.originalTitle!==m.title)li.append(l(" · Titre original : "," · Original title: ")+m.originalTitle);if(Number.isSafeInteger(m.runtime)&&m.runtime>0&&m.runtime<=1440)li.append(" · "+m.runtime+" min");if(Array.isArray(m.genres)&&m.genres.length<=20&&m.genres.every(x=>typeof x==="string"&&x.length<=200))li.append(" · "+m.genres.join(", "));if(typeof m.nextAiring==="string"&&m.nextAiring.length<=40&&Number.isFinite(Date.parse(m.nextAiring)))li.append(l(" · Prochaine diffusion signalée : "," · Reported next airing: ")+m.nextAiring);}if(onSelect&&(!movie||m.excluded!==true)){const choose=document.createElement("button");choose.type="button";choose.textContent=movie?l("Préparer l’ajout de ce film","Prepare this movie addition"):l("Préparer l’ajout de cette série","Prepare this series addition");choose.addEventListener("click",()=>onSelect(m[idKey]));li.append(" ",choose);}if(onMonitor&&pos(m.reportedNativeId)){const monitor=document.createElement("button");monitor.type="button";monitor.textContent=movie?l("Vérifier ce film pour la surveillance","Verify this movie for monitoring"):l("Vérifier cette série pour la surveillance","Verify this series for monitoring");monitor.addEventListener("click",()=>onMonitor(m.reportedNativeId,m[idKey]));li.append(" ",monitor);}els.push(li);}
    results.replaceChildren(...els);status.textContent=els.length?els.length+" "+l("résultat(s) observé(s)","observed result(s)")+(data.truncated?" · "+l("Affichage limité, affine la recherche","Limited display, refine the lookup"):"")+(data.conflicting?" · "+l("Identités en conflit non affichées : ","Conflicting identities omitted: ")+data.conflicting:""):l("Aucun résultat exploitable renvoyé. Cela ne prouve pas une absence du catalogue externe.","No usable result returned. This does not prove absence from the external catalogue.");
    expiry=setTimeout(reset,60000);
  }catch{if(!controller.signal.aborted&&active===controller)unavailable();}finally{if(active===controller){active=undefined;sync();}}});
  panel.append(heading,hint,modeLabel,termLabel,yearLabel,search,status,results);sync();return {panel,reset};
}
// Consultative preparation on the active source. No add action, token, or
// automatic request; every reference recheck is deliberately initiated.
let activeMovieBatch=null,movieBatchRecovery="";
function makeActiveMovieBatchPanel(){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en,host=document.createElement("li"),panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),itemsList=document.createElement("ul"),review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),empty=document.createElement("button"),status=document.createElement("p"),preview=document.createElement("ul"),results=document.createElement("ul"),recoveryLabel=document.createElement("label"),recovery=document.createElement("textarea"),read=document.createElement("button");
  heading.textContent=l("Sélection groupée de films","Movie batch selection");
  hint.textContent=l("Ajoute chaque film depuis sa prévisualisation de réglages, sur la source exacte. Jusqu’à 50 films. Vérifie le lot avant une confirmation unique ; chaque inscription a son reçu durable. Une réponse incertaine arrête les suivantes. Aucun fichier ni transfert n’est présumé.","Add each movie from its settings preview on the exact source. Up to 50 films. Review before one confirmation; each registration has its own durable receipt. An uncertain reply stops following films. No file or transfer is assumed.");
  itemsList.setAttribute("aria-label",l("Films sélectionnés pour le lot","Movies selected for batch"));
  preview.setAttribute("aria-label",l("Revue du lot","Batch review"));results.setAttribute("aria-label",l("Résultats et reçus du lot","Batch outcomes and receipts"));status.setAttribute("role","status");
  for(const button of [review,confirm,cancel,empty,read])button.type="button";
  review.textContent=l("Préparer la revue du lot","Prepare batch review");confirm.textContent=l("Confirmer les ajouts prêts du lot","Confirm ready additions in batch");cancel.textContent=l("Annuler la revue du lot","Cancel batch review");empty.textContent=l("Vider la sélection","Clear selection");read.textContent=l("Relire les reçus du lot","Read batch receipts");
  recoveryLabel.append(l("Référence de récupération du lot (à conserver pour relire les reçus ; tu peux coller une référence précédente)","Batch recovery reference (retain to read receipts; paste a previous reference)"),recovery);recovery.rows=3;recovery.maxLength=14000;recovery.value=movieBatchRecovery;
  host.append(panel);panel.append(heading,hint,itemsList,empty,review,confirm,cancel,status,preview,results,recoveryLabel,read);
  let entries=[],proof=null,active=null,expires=0,expiry;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
  const pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const validSource=v=>typeof v==="string"&&/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
  const modes={"automatic-search":l("Surveillance + recherche","Monitor + search"),"manual-later":l("Recherche manuelle ultérieure","Manual later"),"monitor-only":l("Surveillance seule","Monitor only"),"unmonitored":l("Non surveillé","Unmonitored")};
  const outcomes={"ready":l("Prêt, confirmation requise","Ready, confirmation required"),"already-registered":l("Déjà inscrit","Already registered"),"refused":l("Refusé","Refused"),"error-before-dispatch":l("Erreur avant émission","Error before dispatch"),"not-attempted":l("Non tenté","Not attempted"),"accepted":l("Ajout accepté","Addition accepted"),"registration-observed":l("Inscription observée, causalité non établie","Registration observed, causality unknown"),"outcome-unknown":l("Résultat inconnu, ne pas réessayer","Outcome unknown, do not retry"),"not-visible":l("Reçu non visible, absence non établie","Receipt not visible, absence not established"),"reserved":l("Réservé, non confirmé","Reserved, not confirmed"),"dispatching":l("Émission non confirmée","Dispatch unconfirmed")};
  const currentPlan=()=>({items:entries.map(e=>({source:e.source,tmdbId:e.tmdbId,selection:{...e.selection,tagIds:[...e.selection.tagIds]}}))});
  const validItem=e=>e&&validSource(e.source)&&pos(e.tmdbId)&&e.selection&&pos(e.selection.profileId)&&pos(e.selection.folderId)&&Array.isArray(e.selection.tagIds)&&e.selection.tagIds.length<=30&&e.selection.tagIds.every(pos)&&new Set(e.selection.tagIds).size===e.selection.tagIds.length&&["announced","inCinemas","released"].includes(e.selection.minimumAvailability)&&Object.hasOwn(modes,e.selection.mode);
  function sync(){const busy=!!active;review.disabled=busy||entries.length<2||JSON.stringify(currentPlan()).length>12000;confirm.hidden=cancel.hidden=!proof;confirm.disabled=busy||!proof;empty.disabled=busy||entries.length===0;read.disabled=busy||!recovery.value.trim();for(const b of itemsList.querySelectorAll("button"))b.disabled=busy;}
  function clearProof(){proof=null;clearTimeout(expiry);preview.replaceChildren();sync();}
  function invalidate(){active?.abort();active=null;clearProof();}
  function renderItems(){itemsList.replaceChildren();entries.forEach((e,i)=>{const li=document.createElement("li"),span=document.createElement("span"),remove=document.createElement("button");span.textContent=e.name+" · "+e.label+" · "+modes[e.selection.mode]+" · "+l("Profil #","Profile #")+e.selection.profileId+" / "+l("Dossier #","Folder #")+e.selection.folderId;remove.type="button";remove.textContent=l("Retirer de la sélection","Remove from selection")+" · TMDB "+e.tmdbId;remove.addEventListener("click",()=>{invalidate();entries.splice(i,1);renderItems();status.textContent=l("Sélection modifiée, nouvelle revue nécessaire.","Selection changed, new review required.");});li.append(span," ",remove);itemsList.append(li);});sync();}
  async function request(action,query,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,query})});if(!r.ok)throw Error("unavailable");return r.json();}
  function begin(){if(active||!host.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&host.isConnected;
  function finish(ctl){if(active===ctl){active=null;sync();}}
  const sameEntry=(r,e)=>r?.source===e.source&&r.tmdbId===e.tmdbId;
  function reviewValid(r,plan){if(r?.state!=="batch-review"||!uuid(r.batchRef)||!digest(r.planDigest)||!Number.isSafeInteger(r.expiresInMs)||r.expiresInMs<0||r.expiresInMs>120000||typeof r.confirmable!=="boolean"||r.confirmable!==(r.expiresInMs>0)||r.authorization!=="confirmation-required"||!Array.isArray(r.entries)||r.entries.length!==plan.items.length)return false;
    return r.entries.every((e,i)=>{const q=plan.items[i];if(!sameEntry(e,q)||!["ready","already-registered","refused","not-attempted"].includes(e.outcome))return false;if(e.outcome==="already-registered")return pos(e.nativeMovieId);if(e.outcome!=="ready")return true;const s=e.settings,v=q.selection;return typeof e.movie?.title==="string"&&s?.profile?.id===v.profileId&&s?.folder?.id===v.folderId&&typeof s.profile.label==="string"&&typeof s.folder.label==="string"&&s.minimumAvailability===v.minimumAvailability&&s.mode===v.mode&&s.monitored===(v.mode!=="unmonitored")&&s.searchRequested===(v.mode==="automatic-search")&&Array.isArray(s.tags)&&s.tags.length===v.tagIds.length&&new Set(s.tags.map(t=>t.id)).size===s.tags.length&&s.tags.every(t=>v.tagIds.includes(t.id)&&typeof t.label==="string");})&&r.confirmable===r.entries.some(e=>e.outcome==="ready");}
  function showReview(r,plan){preview.replaceChildren();for(const [i,e] of r.entries.entries()){const li=document.createElement("li"),local=entries[i];li.textContent=(local?.name??e.source)+" · TMDB "+e.tmdbId+" · "+outcomes[e.outcome];if(e.outcome==="ready"){const s=e.settings;li.textContent+=" · "+e.movie.title+" · "+s.profile.label+" · "+s.folder.label+" · "+modes[s.mode]+" · "+s.minimumAvailability+(s.tags.length?" · "+s.tags.map(t=>t.label).join(", "):"");}else if(e.outcome==="already-registered")li.textContent+=" · #"+e.nativeMovieId;preview.append(li);}
    if(r.confirmable){proof={batchRef:r.batchRef,planDigest:r.planDigest,plan};movieBatchRecovery=JSON.stringify({batchRef:r.batchRef,plan});recovery.value=movieBatchRecovery;expires=performance.now()+r.expiresInMs;expiry=setTimeout(()=>{clearProof();status.textContent=l("Revue expirée, vérifie à nouveau.","Review expired; review again.");},r.expiresInMs);}
    status.textContent=r.confirmable?l("Vérifie tous les films prêts et confirme uniquement ce périmètre. Aucun ajout n’est encore lancé.","Review all ready movies and confirm only this scope. No additions yet."):l("Aucun film prêt pour confirmation.","No movie ready for confirmation.");sync();}
  function resultValid(r,query){if(r?.state!=="batch-result"||r.batchRef!==query.batchRef||r.planDigest!==query.planDigest||r.fileEvidence!=="not-checked"||r.transfer!=="not-verified"||!Array.isArray(r.entries)||r.entries.length!==query.plan.items.length||new Set(r.entries.map(e=>e.operationId)).size!==r.entries.length)return false;let stopped=false;return r.entries.every((e,i)=>{const q=query.plan.items[i];if(!sameEntry(e,q)||!uuid(e.operationId)||!["accepted","registration-observed","already-registered","refused","error-before-dispatch","outcome-unknown","not-attempted"].includes(e.outcome)||e.download!=="not-verified"||typeof e.searchRequested!=="boolean"||(["accepted","registration-observed","already-registered"].includes(e.outcome)?!pos(e.nativeMovieId):e.nativeMovieId!==null)||(e.outcome==="accepted"?e.searchRequested!==(q.selection.mode==="automatic-search"):e.searchRequested)||stopped&&e.outcome!=="not-attempted")return false;if(["outcome-unknown","not-attempted"].includes(e.outcome))stopped=true;return true;});}
  function displayResults(rows){results.replaceChildren();for(const e of rows){const li=document.createElement("li");li.textContent=e.source+" · TMDB "+e.tmdbId+" · "+outcomes[e.outcome]+(e.nativeMovieId?" · #"+e.nativeMovieId:"")+(e.searchRequested?" · "+l("Recherche demandée, non vérifiée","Search requested, not verified"):"")+" · "+l("Reçu : ","Receipt: ")+e.operationId;results.append(li);}}
  review.addEventListener("click",async()=>{if(review.disabled)return;clearProof();const plan=currentPlan(),ctl=begin();if(!ctl)return;status.textContent=l("Relecture des droits et réglages…","Rechecking permissions and settings…");try{const r=await request("movie-addition-batch-prepare",plan,ctl);if(!alive(ctl))return;if(!reviewValid(r,plan))throw Error("unavailable");showReview(r,plan);}catch{if(alive(ctl))status.textContent=l("Revue indisponible. Aucun ajout lancé.","Review unavailable. No additions launched.");}finally{finish(ctl);}});
  cancel.addEventListener("click",async()=>{if(!proof||active)return;const q=proof;clearProof();const ctl=begin();if(!ctl)return;try{const r=await request("movie-addition-batch-cancel",{batchRef:q.batchRef,planDigest:q.planDigest},ctl);if(alive(ctl))status.textContent=r.state==="batch-cancelled"&&r.batchRef===q.batchRef?l("Revue annulée.","Review cancelled."):l("Revue fermée localement, annulation serveur non confirmée.","Review closed locally, server cancellation unconfirmed.");}catch{if(alive(ctl))status.textContent=l("Revue fermée localement.","Review closed locally.");}finally{finish(ctl);}});
  confirm.addEventListener("click",async()=>{if(!proof||active||performance.now()>=expires||JSON.stringify(proof.plan)!==JSON.stringify(currentPlan())){clearProof();return;}const q=proof;clearProof();movieBatchRecovery=JSON.stringify({batchRef:q.batchRef,plan:q.plan});recovery.value=movieBatchRecovery;const ctl=begin();if(!ctl)return;status.textContent=l("Lot confirmé, attente des reçus. Ne relance pas en cas de réponse inconnue.","Batch confirmed, awaiting receipts. Do not retry an uncertain reply.");try{const r=await request("movie-addition-batch-confirm",{batchRef:q.batchRef,planDigest:q.planDigest},ctl);if(!alive(ctl))return;if(!resultValid(r,q))throw Error("unconfirmed");displayResults(r.entries);status.textContent=l("Résultats indépendants. Inscription et recherche demandée ne prouvent aucun téléchargement.","Independent outcomes. Registration and requested search do not prove any download.");entries=[];renderItems();}catch{if(alive(ctl))status.textContent=l("Réponse non confirmée. Conserve la référence et relis les reçus ; ne relance pas le lot.","Unconfirmed reply. Retain the reference and read receipts; do not retry the batch.");}finally{finish(ctl);}});
  empty.addEventListener("click",()=>{invalidate();entries=[];renderItems();status.textContent=l("Sélection vidée.","Selection cleared.");});
  recovery.addEventListener("input",sync);
  read.addEventListener("click",async()=>{let q;try{q=JSON.parse(recovery.value);if(!uuid(q?.batchRef)||!Array.isArray(q.plan?.items)||q.plan.items.length<2||q.plan.items.length>50||!q.plan.items.every(validItem))throw Error("invalid");}catch{status.textContent=l("Référence de récupération invalide.","Invalid recovery reference.");return;}const ctl=begin();if(!ctl)return;try{const r=await request("movie-addition-batch-receipts",q,ctl);if(!alive(ctl))return;if(r?.state!=="batch-receipts"||r.batchRef!==q.batchRef||r.absence!=="not-established"||!Array.isArray(r.entries)||r.entries.length!==q.plan.items.length||!r.entries.every((e,i)=>sameEntry(e,q.plan.items[i])&&uuid(e.operationId)&&(e.state==="not-visible"||e.state==="visible"&&e.receipt?.operationId===e.operationId&&e.receipt.source===e.source&&e.receipt.tmdbId===e.tmdbId&&Object.hasOwn(outcomes,e.receipt.state))))throw Error("unavailable");displayResults(r.entries.map(e=>e.state==="visible"?{...e,outcome:e.receipt.state,nativeMovieId:e.receipt.nativeMovieId,searchRequested:e.receipt.searchRequested}:{...e,outcome:"not-visible"}));status.textContent=l("Un reçu non visible n’établit ni absence ni échec. Aucun ajout relancé.","An invisible receipt establishes neither absence nor failure. No addition retried.");}catch{if(alive(ctl))status.textContent=l("Lecture des reçus indisponible. Ne relance pas le lot.","Receipt read unavailable. Do not retry the batch.");}finally{finish(ctl);}});
  sync();
  return {host,invalidate,add(entry){if(active||!validItem(entry)||typeof entry.name!=="string"||typeof entry.label!=="string")return false;const existing=entries.findIndex(e=>e.source===entry.source&&e.tmdbId===entry.tmdbId);if(existing<0&&entries.length>=50)return false;invalidate();if(existing<0)entries.push(entry);else entries[existing]=entry;renderItems();panel.open=true;status.textContent=l("Film sélectionné, aucun ajout lancé.","Movie selected, no addition launched.");return true;}};
}

function makePrivateRadarrPreparationPanel(row,item,group,fetchRead){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en;
  const panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),idLabel=document.createElement("label"),tmdb=document.createElement("input"),inspect=document.createElement("button"),status=document.createElement("p"),form=document.createElement("div"),movie=document.createElement("p"),preview=document.createElement("button"),out=document.createElement("p");
  heading.textContent=l("Préparer l’ajout d’un film","Prepare a movie addition");hint.textContent=l("Sélection TMDB exacte. Cette prévisualisation est consultative : aucun ajout ni autorisation. Radarr peut consulter son fournisseur de métadonnées.","Exact TMDB selection. This is a consultative preview, not addition or authorization. Radarr may contact its metadata provider.");idLabel.append(l("Identifiant TMDB du film","Movie TMDB ID"),tmdb);tmdb.inputMode="numeric";tmdb.maxLength=10;inspect.type=preview.type="button";inspect.textContent=l("Vérifier le film et les réglages","Check movie and settings");preview.textContent=l("Prévisualiser les réglages choisis","Preview selected settings");status.setAttribute("role","status");out.setAttribute("role","status");
  const field=(fr,en)=>{const label=document.createElement("label"),select=document.createElement("select");label.append(l(fr,en),select);return {label,select};};
  const profile=field("Profil de qualité","Quality profile"),folder=field("Dossier racine","Root folder"),tags=field("Tags (facultatifs)","Tags (optional)"),availability=field("Disponibilité minimale","Minimum availability"),mode=field("Mode d’ajout","Addition mode");tags.select.multiple=true;tags.select.size=3;
  const placeholder=l("Choisir explicitement","Choose explicitly"),options=(select,rows)=>{select.replaceChildren(new Option(placeholder,""));for(const [id,title] of rows)select.add(new Option(title,id));};
  options(availability.select,[["announced",l("Annoncé","Announced")],["inCinemas",l("Au cinéma","In cinemas")],["released",l("Sorti","Released")]]);
  options(mode.select,[["automatic-search",l("Surveiller et rechercher immédiatement","Monitor and search immediately")],["manual-later",l("Surveiller, rechercher manuellement plus tard","Monitor, manually search later")],["monitor-only",l("Surveillance seule","Monitor only")],["unmonitored",l("Non surveillé, sans recherche","Unmonitored, no search")]]);
  const addToBatch=document.createElement("button");addToBatch.type="button";addToBatch.textContent=l("Ajouter à la sélection groupée","Add to batch selection");
  const review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),receiptCheck=document.createElement("button"),reconcile=document.createElement("button"),receiptIdLabel=document.createElement("label"),receiptId=document.createElement("input"),writeStatus=document.createElement("p"),receiptStatus=document.createElement("p");
  review.type=confirm.type=cancel.type=receiptCheck.type=reconcile.type="button";review.textContent=l("Demander une confirmation d’ajout","Request addition confirmation");confirm.textContent=l("Confirmer l’ajout dans Radarr","Confirm addition in Radarr");cancel.textContent=l("Annuler cette revue","Cancel this review");receiptCheck.textContent=l("Relire le reçu d’ajout","Read addition receipt");reconcile.textContent=l("Vérifier l’inscription Radarr sans réessayer l’ajout","Check Radarr registration without retrying addition");receiptIdLabel.append(l("Identifiant du reçu d’ajout","Addition receipt ID"),receiptId);receiptId.maxLength=36;receiptId.autocomplete="off";writeStatus.setAttribute("role","status");receiptStatus.setAttribute("role","status");
  form.append(movie,profile.label,folder.label,tags.label,availability.label,mode.label,preview,out,addToBatch,review,confirm,cancel,writeStatus);let active,expiry,loaded=false,canReview=false,proof=null,proofExpires=0,reviewSelection=null,lastReceipt=null,lastReceiptState=null;
  const validId=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const validRef=r=>r&&validId(r.id)&&typeof r.label==="string"&&r.label.length>0&&r.label.length<=120;
  const currentId=()=>/^[1-9][0-9]{0,9}$/.test(tmdb.value.trim())&&validId(Number(tmdb.value))?Number(tmdb.value):null;
  const selected=()=>{const p=Number(profile.select.value),f=Number(folder.select.value),t=Array.from(tags.select.selectedOptions,el=>Number(el.value));return loaded&&validId(p)&&validId(f)&&t.length<=30&&t.every(validId)&&availability.select.value&&mode.select.value?{profileId:p,folderId:f,tagIds:t,minimumAvailability:availability.select.value,mode:mode.select.value}:null;};
  function clearProof(){proof=null;reviewSelection=null;proofExpires=0;confirm.hidden=cancel.hidden=true;}
  function sync(){inspect.disabled=!!active||group.blocked()||!currentId();preview.disabled=!!active||group.blocked()||!selected();form.hidden=!loaded;addToBatch.hidden=!canReview;addToBatch.disabled=!!active||group.blocked()||!canReview||!selected()||!activeMovieBatch;review.hidden=!canReview;review.disabled=!!active||group.blocked()||!selected();confirm.hidden=cancel.hidden=!proof;confirm.disabled=!!active||group.blocked()||!proof;receiptId.disabled=!!active;receiptCheck.disabled=!!active||!uuid(receiptId.value.trim());reconcile.hidden=lastReceiptState!=="outcome-unknown"||!lastReceipt||receiptId.value.trim()!==lastReceipt;reconcile.disabled=!!active||group.blocked();}
  function reset(){active?.abort();active=undefined;clearTimeout(expiry);loaded=false;canReview=false;lastReceiptState=null;clearProof();status.textContent=out.textContent=movie.textContent=writeStatus.textContent=receiptStatus.textContent="";options(profile.select,[]);options(folder.select,[]);tags.select.replaceChildren();availability.select.value=mode.select.value="";sync();}
  function fail(){loaded=false;canReview=false;clearProof();out.textContent=movie.textContent=writeStatus.textContent="";status.textContent=l("Préparation indisponible ou données non vérifiées.","Preparation unavailable or unverified.");sync();}
  function showReferences(data,selection){const r=data.references;if(!r||!Array.isArray(r.profiles)||!Array.isArray(r.folders)||!Array.isArray(r.tags)||r.profiles.length>64||r.folders.length>64||r.tags.length>128||![...r.profiles,...r.folders,...r.tags].every(validRef)||![r.profiles,r.folders,r.tags].every(rows=>new Set(rows.map(v=>v.id)).size===rows.length))return false;options(profile.select,r.profiles.map(v=>[String(v.id),v.label+" · #"+v.id]));options(folder.select,r.folders.map(v=>[String(v.id),v.label+" · #"+v.id]));tags.select.replaceChildren(...r.tags.map(v=>new Option(v.label+" · #"+v.id,String(v.id))));if(selection){profile.select.value=String(selection.profileId);folder.select.value=String(selection.folderId);for(const opt of tags.select.options)opt.selected=selection.tagIds.includes(Number(opt.value));availability.select.value=selection.minimumAvailability;mode.select.value=selection.mode;}return true;}
  async function run(selection){const id=currentId();if(!id||group.blocked()||active)return;const controller=new AbortController();active=controller;clearTimeout(expiry);canReview=false;clearProof();writeStatus.textContent="";status.textContent=l("Vérification en cours…","Checking…");out.textContent="";sync();try{const response=await fetchRead("${privateWebRadarrPreparePath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,tmdbId:id,...(selection?{selection}:{})}),signal:controller.signal});if(controller.signal.aborted||active!==controller||!row.isConnected)return;if(!response.ok){if(response.status===401||response.status===403)group.sessionUnavailable();return fail();}const data=await response.json();if(controller.signal.aborted||active!==controller||!row.isConnected)return;if(data?.source!==item.id||data.tmdbId!==id)return fail();expiry=setTimeout(reset,60000);if(data.state==="existing"&&data.movie?.tmdbId===id&&validId(data.movie.nativeId)&&typeof data.movie.title==="string"){loaded=false;status.textContent=l("Film déjà présent : ","Movie already registered: ")+data.movie.title+" · #"+data.movie.nativeId+" · "+l("fichier : ","file: ")+(data.movie.fileState==="reported"?l("signalé","reported"):data.movie.fileState==="none"?l("absent selon Radarr","none reported"):l("inconnu","unknown"));return;}
    if(["metadata-not-resolved","metadata-excluded","registration-conflict","incompatible"].includes(data.state)){loaded=false;status.textContent=data.state==="metadata-excluded"?l("Film exclu selon Radarr.","Movie excluded by Radarr."):data.state==="registration-conflict"?l("Identité locale contradictoire, aucun ajout possible.","Conflicting registration, cannot proceed."):data.state==="incompatible"?l("Version Radarr non qualifiée.","Unqualified Radarr version."):l("Métadonnée exacte non résolue.","Exact metadata unresolved.");return;}
    if(!["choose-settings","settings-unavailable","prepared"].includes(data.state)||data.registration!=="not-observed"||data.authorization!=="not-granted"||data.movie?.tmdbId!==id||typeof data.movie.title!=="string"||!showReferences(data,selection))return fail();loaded=true;movie.textContent=data.movie.title+(data.movie.year?" ("+data.movie.year+")":"")+" · TMDB "+id;status.textContent=l("Aucune inscription observée pour cet identifiant. Choisis les réglages.","No registration observed for this ID. Choose settings.");if(data.state==="settings-unavailable")out.textContent=l("Un choix n’est plus disponible, sélectionne à nouveau.","A selected setting is no longer available; choose again.");if(data.state==="prepared"){const v=data.settings;if(!selection||!v||v.profile?.id!==selection.profileId||v.folder?.id!==selection.folderId||v.mode!==selection.mode||v.minimumAvailability!==selection.minimumAvailability||v.monitored!==(selection.mode!=="unmonitored")||v.searchForMovie!==(selection.mode==="automatic-search"))return fail();canReview=true;out.textContent=l("Prévisualisation seulement — aucun ajout. ","Preview only — no addition. ")+(v.monitored?l("Film surveillé : Radarr pourra déclencher de futures recherches automatiques. ","Monitored movie: Radarr may perform future automatic searches. "):l("Film non surveillé, sans recherche initiale. ","Unmonitored movie, no initial search. "))+(v.searchForMovie?l("Recherche initiale demandée dans cette simulation.","Initial search selected in this preview."):l("Sans recherche initiale.","No initial search."));}
  }catch{if(!controller.signal.aborted&&active===controller)fail();}finally{if(active===controller){active=undefined;sync();}}}
  async function writeRequest(action,query,signal){const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,query}),signal});if(!response.ok)throw Error("unavailable");return response.json();}
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  function displayReceipt(r,operationId){if(!r||r.operationId!==operationId||r.source!==item.id||!validId(r.tmdbId)||!(["reserved","dispatching","accepted","outcome-unknown","registration-observed","refused"].includes(r.state)))return false;lastReceiptState=r.state;receiptStatus.textContent=(r.state==="accepted"?l("Film inscrit dans Radarr, ID natif ","Movie registered in Radarr, native ID ")+r.nativeMovieId+(r.searchRequested?l(" · Recherche demandée (non vérifiée)"," · Search requested (not verified)"):""):r.state==="registration-observed"?l("Inscription observée après incertitude, causalité non établie.","Registration observed after uncertainty; causality not established."):r.state==="refused"?l("Ajout refusé avant émission.","Addition refused before dispatch."):l("Résultat non confirmé : ne pas relancer l’ajout.","Result unconfirmed: do not retry the addition."))+" · TMDB "+r.tmdbId+" · "+l("Téléchargement non vérifié.","Download not verified.");return true;}
  addToBatch.addEventListener("click",()=>{const selection=selected(),id=currentId();if(!selection||!id||!canReview||group.blocked()||active)return;clearProof();if(activeMovieBatch?.add({source:item.id,tmdbId:id,selection,name:item.name,label:movie.textContent})){writeStatus.textContent=l("Ajouté à la sélection groupée, aucun ajout lancé.","Added to batch selection, no addition launched.");}else writeStatus.textContent=l("Sélection groupée indisponible ou pleine.","Batch selection unavailable or full.");sync();});
  review.addEventListener("click",async()=>{const selection=selected(),id=currentId();if(!canReview||!selection||!id||group.blocked()||active)return;clearProof();clearTimeout(expiry);const ctl=new AbortController();active=ctl;sync();writeStatus.textContent=l("Relecture des réglages et de l’autorisation…","Rechecking settings and access…");try{const r=await writeRequest("movie-addition-prepare",{source:item.id,tmdbId:id,selection},ctl.signal);if(ctl.signal.aborted||active!==ctl||!row.isConnected)return;if(r.state!=="movie-addition-review"||r.authorization!=="confirmation-required"||r.source!==item.id||r.tmdbId!==id||!uuid(r.proof)||r.expiresInMs!==120000||typeof r.movie?.title!=="string"||r.settings?.profile?.id!==selection.profileId||r.settings?.folder?.id!==selection.folderId||r.settings?.minimumAvailability!==selection.minimumAvailability||r.settings?.mode!==selection.mode||!Array.isArray(r.settings?.tags)||r.settings.tags.length!==selection.tagIds.length||!r.settings.tags.every(t=>selection.tagIds.includes(t.id)))throw Error("unavailable");proof=r.proof;proofExpires=performance.now()+r.expiresInMs;reviewSelection=JSON.stringify(selection);writeStatus.textContent=l("Confirmer l’inscription de ","Confirm registration of ")+r.movie.title+" · TMDB "+id+" · "+r.settings.profile.label+" · "+r.settings.folder.label+" · "+selection.minimumAvailability+" · "+mode.select.options[mode.select.selectedIndex].text+(r.settings.tags.length?" · "+r.settings.tags.map(t=>t.label).join(", "):"")+". "+(r.settings.monitored?l("La surveillance peut déclencher de futurs téléchargements.","Monitoring may cause future downloads."):l("Non surveillé, sans recherche initiale.","Unmonitored, no initial search."));expiry=setTimeout(()=>{clearProof();sync();writeStatus.textContent=l("Confirmation expirée.","Confirmation expired.");},r.expiresInMs);}catch{if(!ctl.signal.aborted&&active===ctl)writeStatus.textContent=l("Ajout indisponible : vérifie l’autorisation spécifique et les références.","Addition unavailable: check the separate addition grant and references.");}finally{if(active===ctl){active=undefined;sync();}}});
  cancel.addEventListener("click",()=>{clearProof();writeStatus.textContent=l("Revue annulée.","Review cancelled.");sync();});
  confirm.addEventListener("click",async()=>{if(!proof||active||group.blocked()||performance.now()>=proofExpires||JSON.stringify(selected())!==reviewSelection){clearProof();sync();return;}const ref=proof,id=currentId();clearProof();canReview=false;clearTimeout(expiry);lastReceipt=ref;lastReceiptState=null;receiptId.value=ref;receiptStatus.textContent="";const ctl=new AbortController();active=ctl;sync();writeStatus.textContent=l("Ajout explicitement confirmé, attente du reçu…","Addition explicitly confirmed; waiting for receipt…");try{const r=await writeRequest("movie-addition-confirm",{source:item.id,proof:ref},ctl.signal);if(ctl.signal.aborted||active!==ctl||!row.isConnected)return;if(r.state==="journal-result"&&displayReceipt(r.result?.receipt,ref)){writeStatus.textContent=l("Reçu enregistré.","Receipt recorded.");}else{writeStatus.textContent=l("Ajout non confirmé. Relis le reçu avant toute autre action.","Addition unconfirmed. Read receipt before any further action.");}}catch{if(!ctl.signal.aborted&&active===ctl)writeStatus.textContent=l("Réponse inconnue. Relis le reçu, ne relance pas.","Unknown response. Read receipt; do not retry.");}finally{if(active===ctl){active=undefined;sync();}}});
  receiptCheck.addEventListener("click",async()=>{const ref=receiptId.value.trim();if(!uuid(ref)||active)return;lastReceipt=ref;lastReceiptState=null;const ctl=new AbortController();active=ctl;sync();try{const r=await writeRequest("movie-addition-receipt",{source:item.id,operationId:ref},ctl.signal);if(active!==ctl||ctl.signal.aborted||!row.isConnected)return;if(r.state!=="movie-addition-receipt"||!displayReceipt(r.receipt,ref))receiptStatus.textContent=l("Reçu non visible. Ne présume pas un échec ni une absence.","Receipt not visible. Do not assume failure or absence.");}catch{if(active===ctl&&!ctl.signal.aborted)receiptStatus.textContent=l("Lecture du reçu indisponible.","Receipt read unavailable.");}finally{if(active===ctl){active=undefined;sync();}}});
  receiptId.addEventListener("input",()=>{active?.abort();active=undefined;lastReceipt=lastReceiptState=null;receiptStatus.textContent="";sync();});
  reconcile.addEventListener("click",async()=>{if(!lastReceipt||lastReceiptState!=="outcome-unknown"||receiptId.value.trim()!==lastReceipt||active||group.blocked())return;const ref=lastReceipt,ctl=new AbortController();active=ctl;sync();try{const r=await writeRequest("movie-addition-reconcile",{source:item.id,operationId:ref},ctl.signal);if(active!==ctl||ctl.signal.aborted||!row.isConnected)return;if(r.state!=="movie-addition-receipt"||r.receipt?.state!=="registration-observed"||!displayReceipt(r.receipt,ref))receiptStatus.textContent=l("Inscription non vérifiée ; le résultat reste incertain. Ne relance pas l’ajout.","Registration not verified; outcome remains uncertain. Do not retry the addition.");}catch{if(active===ctl&&!ctl.signal.aborted)receiptStatus.textContent=l("Vérification indisponible ; relis le reçu, ne relance pas l’ajout.","Check unavailable; reread the receipt, do not retry addition.");}finally{if(active===ctl){active=undefined;sync();}}});
  inspect.addEventListener("click",()=>{const id=currentId();if(!id)return;reset();void run(undefined);});preview.addEventListener("click",()=>{const v=selected();if(v)void run(v);});tmdb.addEventListener("input",reset);for(const x of [profile,folder,tags,availability,mode])x.select.addEventListener("change",()=>{active?.abort();active=undefined;canReview=false;clearProof();writeStatus.textContent="";out.textContent="";status.textContent=l("Choisis les réglages, puis relance la prévisualisation.","Choose settings, then request the preview again.");sync();});panel.addEventListener("toggle",()=>{if(!panel.open)reset();});panel.append(heading,hint,idLabel,inspect,status,form,receiptIdLabel,receiptCheck,reconcile,receiptStatus);reset();return {panel,reset,show(id){if(!validId(id)||group.blocked())return;reset();panel.open=true;tmdb.value=String(id);sync();heading.focus();}};
}
function makePrivateSonarrPreparationPanel(row,item,group,fetchRead){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en;
  const panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),idLabel=document.createElement("label"),tvdb=document.createElement("input"),inspect=document.createElement("button"),status=document.createElement("p"),form=document.createElement("div"),title=document.createElement("p"),preview=document.createElement("button"),out=document.createElement("p");
  heading.textContent=l("Préparer l’ajout d’une série","Prepare a series addition");hint.textContent=l("La prévisualisation est consultative. Seul l’ajout explicitement non surveillé, sans saison suivie ni recherche, est qualifié ; toute autre sélection reste une simulation.","The preview is consultative. Only explicitly unmonitored addition with no monitored seasons or search is qualified; every other selection remains a simulation.");
  idLabel.append(l("Identifiant TVDB de la série","Series TVDB ID"),tvdb);tvdb.inputMode="numeric";tvdb.maxLength=10;inspect.type=preview.type="button";inspect.textContent=l("Vérifier la série et les réglages","Check series and settings");preview.textContent=l("Prévisualiser la sélection des saisons","Preview season selection");status.setAttribute("role","status");out.setAttribute("role","status");
  const field=(fr,en)=>{const label=document.createElement("label"),select=document.createElement("select");label.append(l(fr,en),select);return {label,select};};
  const check=(fr,en,value)=>{const label=document.createElement("label"),input=document.createElement("input");input.type="checkbox";input.checked=value;label.append(input," "+l(fr,en));return {label,input};};
  const profile=field("Profil de qualité","Quality profile"),folder=field("Dossier racine","Root folder"),tags=field("Tags (facultatifs)","Tags (optional)"),type=field("Type de série","Series type"),mode=field("Mode d’ajout","Addition mode"),seasonMode=field("Saisons à suivre","Seasons to monitor"),exact=field("Numéros de saisons","Season numbers"),count=field("Nombre de dernières saisons","Number of latest seasons"),special=check("Inclure la saison spéciale S00","Include special season S00",false),future=check("Surveiller les nouvelles saisons","Monitor new seasons",true),seasonFolders=check("Dossiers par saison","Season folders",true);
  tags.select.multiple=exact.select.multiple=true;tags.select.size=exact.select.size=4;
  const placeholder=l("Choisir explicitement","Choose explicitly"),options=(select,rows)=>{select.replaceChildren(new Option(placeholder,""));for(const [id,t] of rows)select.add(new Option(t,id));};
  options(type.select,[["standard","Standard"],["anime","Anime"],["daily","Daily"]]);
  options(mode.select,[["automatic-search",l("Surveiller et rechercher immédiatement","Monitor and search immediately")],["manual-later",l("Surveiller, rechercher manuellement plus tard","Monitor, search manually later")],["monitor-only",l("Surveillance seule","Monitor only")],["unmonitored",l("Non surveillé, sans recherche","Unmonitored, no search")]]);
  options(seasonMode.select,[["all",l("Toutes les saisons connues","All known seasons")],["first",l("Première saison","First season")],["last",l("Dernière saison","Latest season")],["last-n",l("N dernières saisons","N latest seasons")],["exact",l("Numéros précis","Exact numbers")],["future-seasons-only",l("Futures saisons uniquement","Future seasons only")],["none",l("Aucune saison","No seasons")]]);
  const review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),receiptCheck=document.createElement("button"),reconcile=document.createElement("button"),receiptIdLabel=document.createElement("label"),receiptId=document.createElement("input"),writeStatus=document.createElement("p"),receiptStatus=document.createElement("p");
  review.type=confirm.type=cancel.type=receiptCheck.type=reconcile.type="button";review.textContent=l("Demander une confirmation d’ajout de série","Request series addition confirmation");confirm.textContent=l("Confirmer l’ajout dans Sonarr","Confirm addition in Sonarr");cancel.textContent=l("Annuler cette revue de série","Cancel this series review");receiptCheck.textContent=l("Relire le reçu d’ajout de série","Read series addition receipt");reconcile.textContent=l("Vérifier l’inscription Sonarr sans réessayer l’ajout","Check Sonarr registration without retrying addition");receiptIdLabel.append(l("Identifiant du reçu d’ajout de série","Series addition receipt ID"),receiptId);receiptId.maxLength=36;receiptId.autocomplete="off";writeStatus.setAttribute("role","status");receiptStatus.setAttribute("role","status");
  form.append(title,profile.label,folder.label,tags.label,type.label,mode.label,seasonMode.label,count.label,exact.label,special.label,future.label,seasonFolders.label,preview,out,review,confirm,cancel,writeStatus);
  let active,expiry,loaded=false,canReview=false,proof=null,proofExpires=0,reviewSelection=null,knownForReview=[],lastReceipt=null,lastReceiptState=null;const pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const validRef=r=>r&&pos(r.id)&&typeof r.label==="string"&&r.label.length>0&&r.label.length<=120;
  const currentId=()=>/^[1-9][0-9]{0,9}$/.test(tvdb.value.trim())&&pos(Number(tvdb.value))?Number(tvdb.value):null;
  const selected=()=>{const p=Number(profile.select.value),f=Number(folder.select.value),t=Array.from(tags.select.selectedOptions,x=>Number(x.value)),kind=seasonMode.select.value;if(!loaded||!pos(p)||!pos(f)||!type.select.value||!mode.select.value||!kind||t.length>30||!t.every(pos))return null;const pick={kind};if(kind==="exact"){pick.seasons=Array.from(exact.select.selectedOptions,x=>Number(x.value));if(!pick.seasons.length)return null;}if(kind==="last-n"){pick.count=Number(count.select.value);if(!pos(pick.count))return null;}return {profileId:p,folderId:f,tagIds:t,seriesType:type.select.value,seasonFolder:seasonFolders.input.checked,mode:mode.select.value,seasonSelection:pick,includeSpecials:special.input.checked,futureSeasons:future.input.checked};};
  const qualified=s=>s?.mode==="unmonitored"&&s.seasonSelection?.kind==="none"&&s.includeSpecials===false&&s.futureSeasons===false;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  function clearProof(){proof=null;reviewSelection=null;proofExpires=0;confirm.hidden=cancel.hidden=true;}
  function sync(){const blocked=group.blocked(),busy=!!active;inspect.disabled=busy||blocked||!currentId();preview.disabled=busy||blocked||!selected();form.hidden=!loaded;exact.label.hidden=seasonMode.select.value!=="exact";count.label.hidden=seasonMode.select.value!=="last-n";review.hidden=!canReview;review.disabled=busy||blocked||!qualified(selected())||item.seriesAdditionEnabled!==true;confirm.hidden=cancel.hidden=!proof;confirm.disabled=busy||blocked||!proof;receiptId.disabled=busy;receiptCheck.disabled=busy||blocked||!uuid(receiptId.value.trim());reconcile.hidden=lastReceiptState!=="outcome-unknown"||!lastReceipt||receiptId.value.trim()!==lastReceipt;reconcile.disabled=busy||blocked;}
  function reset(){active?.abort();active=undefined;clearTimeout(expiry);loaded=false;canReview=false;knownForReview=[];clearProof();lastReceiptState=null;status.textContent=out.textContent=title.textContent=writeStatus.textContent=receiptStatus.textContent="";options(profile.select,[]);options(folder.select,[]);tags.select.replaceChildren();exact.select.replaceChildren();options(count.select,[]);type.select.value=mode.select.value=seasonMode.select.value="";special.input.checked=false;future.input.checked=seasonFolders.input.checked=true;sync();}
  function fail(){loaded=false;canReview=false;knownForReview=[];clearProof();out.textContent=writeStatus.textContent="";status.textContent=l("Préparation indisponible ou données non vérifiées.","Preparation unavailable or unverified.");sync();}
  async function run(selection){const id=currentId();if(!id||group.blocked()||active)return;const ctl=new AbortController();active=ctl;clearTimeout(expiry);canReview=false;clearProof();knownForReview=[];writeStatus.textContent="";status.textContent=l("Vérification en cours…","Checking…");out.textContent="";sync();try{const response=await fetchRead("/local/private-sonarr-series-preparation",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({source:item.id,tvdbId:id,...(selection?{selection}:{})}),signal:ctl.signal});if(ctl.signal.aborted||active!==ctl||!row.isConnected)return;if(!response.ok){if(response.status===401||response.status===403)group.sessionUnavailable();return fail();}const data=await response.json();if(ctl.signal.aborted||active!==ctl||!row.isConnected)return;if(data?.source!==item.id||data.tvdbId!==id)return fail();expiry=setTimeout(reset,60000);
    if(data.state==="existing"){loaded=false;status.textContent=l("Série déjà présente, aucune modification : ","Series already registered, no change: ")+data.series.title+" · #"+data.series.nativeId;return;}
    if(["metadata-not-resolved","registration-conflict","incompatible"].includes(data.state)){loaded=false;status.textContent=l("Identité ou version non qualifiée ; aucun ajout possible.","Identity or version not qualified; no addition possible.");return;}
    const r=data.references,v=data.series;
    if(!["choose-settings","settings-unavailable","selection-blocked","prepared"].includes(data.state)||data.registration!=="not-observed"||data.authorization!=="not-granted"||v?.tvdbId!==id||typeof v.title!=="string"||!r||![r.profiles,r.folders,r.tags].every(a=>Array.isArray(a)&&a.length<=128&&a.every(validRef))||v.seasons!==null&&(!Array.isArray(v.seasons)||v.seasons.length>128||!v.seasons.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=999)))return fail();
    loaded=true;title.textContent=v.title+(v.year?" ("+v.year+")":"")+" · TVDB "+id;status.textContent=l("Aucune inscription observée. Choisis les réglages et saisons.","No registration observed. Choose settings and seasons.");options(profile.select,r.profiles.map(x=>[String(x.id),x.label]));options(folder.select,r.folders.map(x=>[String(x.id),x.label]));tags.select.replaceChildren(...r.tags.map(x=>new Option(x.label,String(x.id))));const known=v.seasons??[];exact.select.replaceChildren(...known.map(n=>new Option("S"+String(n).padStart(2,"0"),String(n))));options(count.select,known.filter(n=>n>0).map((_,i)=>[String(i+1),String(i+1)]));
    if(selection){profile.select.value=String(selection.profileId);folder.select.value=String(selection.folderId);for(const opt of tags.select.options)opt.selected=selection.tagIds.includes(Number(opt.value));type.select.value=selection.seriesType;mode.select.value=selection.mode;seasonMode.select.value=selection.seasonSelection.kind;special.input.checked=selection.includeSpecials;future.input.checked=selection.futureSeasons;seasonFolders.input.checked=selection.seasonFolder;if(selection.seasonSelection.kind==="last-n")count.select.value=String(selection.seasonSelection.count);if(selection.seasonSelection.kind==="exact")for(const opt of exact.select.options)opt.selected=selection.seasonSelection.seasons.includes(Number(opt.value));}
    else if(["standard","anime","daily"].includes(v.seriesType))type.select.value=v.seriesType;
    if(data.state==="selection-blocked"||data.state==="settings-unavailable")out.textContent=l("Sélection non qualifiée ou réglage indisponible. Aucun suivi élargi, choisis à nouveau.","Selection not qualified or setting unavailable. Monitoring not expanded; choose again.");
    if(data.state==="prepared"){const cfg=data.settings,p=cfg?.plan;if(!selection||cfg.profile?.id!==selection.profileId||cfg.folder?.id!==selection.folderId||cfg.mode!==selection.mode||cfg.seriesType!==selection.seriesType||!p||!Array.isArray(p.selectedSeasons)||!p.selectedSeasons.every(n=>known.includes(n))||p.monitorNewItems!==(selection.futureSeasons?"all":"none")||cfg.seasonFolder!==selection.seasonFolder||!Array.isArray(cfg.tags)||cfg.tags.length!==selection.tagIds.length||!cfg.tags.every(x=>validRef(x)&&selection.tagIds.includes(x.id)))return fail();knownForReview=[...known].sort((a,b)=>a-b);canReview=qualified(selection)&&p.monitored===false&&p.searchForMissingEpisodes===false&&p.searchForCutoffUnmetEpisodes===false&&p.selectedSeasons.length===0&&Array.isArray(p.seasonFlags)&&p.seasonFlags.length===knownForReview.length&&p.seasonFlags.every(x=>x.monitored===false&&knownForReview.includes(x.seasonNumber))&&new Set(p.seasonFlags.map(x=>x.seasonNumber)).size===knownForReview.length;if(canReview&&item.seriesAdditionEnabled!==true)writeStatus.textContent=l("Autorise d’abord l’ajout de séries sur cette source.","First grant series addition access for this source.");out.textContent=l("Prévisualisation seulement — aucun ajout. Saisons sélectionnées : ","Preview only — no addition. Selected seasons: ")+(p.selectedSeasons.map(n=>"S"+String(n).padStart(2,"0")).join(", ")||l("Aucune","None"))+" · "+l("Futures saisons : ","Future seasons: ")+(p.monitorNewItems==="all"?l("surveillées","monitored"):l("non surveillées","not monitored"))+" · "+l("Recherche initiale : ","Initial search: ")+(p.searchForMissingEpisodes?l("demandée dans le plan","requested in plan"):l("non","no"));}
  }catch{if(!ctl.signal.aborted&&active===ctl)fail();}finally{if(active===ctl){active=undefined;sync();}}}
  async function writeRequest(action,query,signal){const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,query}),signal});if(!response.ok){if(response.status===401||response.status===403)group.sessionUnavailable();throw Error("unavailable");}return response.json();}
  function displayReceipt(r,operationId,expectedId){if(!r||r.operationId!==operationId||r.source!==item.id||!pos(r.tvdbId)||(expectedId!==undefined&&r.tvdbId!==expectedId)||!["reserved","dispatching","accepted","outcome-unknown","registration-observed","refused"].includes(r.state)||r.episodes!=="not-verified"||r.download!=="not-verified"||r.searchRequested!==false||((r.state==="accepted"||r.state==="registration-observed")?!pos(r.nativeSeriesId):r.nativeSeriesId!==null)||r.monitoring!==(r.state==="accepted"?"series-reported-unmonitored":"not-verified"))return false;lastReceiptState=r.state;receiptStatus.textContent=(r.state==="accepted"?l("Série inscrite dans Sonarr, non surveillée selon le reçu, ID natif ","Series registered in Sonarr, reported unmonitored, native ID ")+r.nativeSeriesId:r.state==="registration-observed"?l("Inscription observée après incertitude, causalité non établie.","Registration observed after uncertainty; causality not established."):r.state==="refused"?l("Ajout refusé avant émission.","Addition refused before dispatch."):l("Résultat non confirmé : ne pas relancer l’ajout.","Result unconfirmed: do not retry addition."))+" · TVDB "+r.tvdbId+" · "+l("Épisodes et téléchargement non vérifiés.","Episodes and download not verified.");return true;}
  review.addEventListener("click",async()=>{const selection=selected(),id=currentId();if(!canReview||!qualified(selection)||!id||item.seriesAdditionEnabled!==true||active||group.blocked())return;clearProof();clearTimeout(expiry);const ctl=new AbortController();active=ctl;sync();writeStatus.textContent=l("Relecture des réglages et de l’autorisation…","Rechecking settings and access…");try{const r=await writeRequest("series-addition-prepare",{source:item.id,tvdbId:id,selection},ctl.signal);if(ctl.signal.aborted||active!==ctl||!row.isConnected)return;const v=r.settings;if(r.state!=="series-addition-review"||r.authorization!=="confirmation-required"||r.source!==item.id||r.tvdbId!==id||!uuid(r.proof)||r.expiresInMs!==120000||typeof r.series?.title!=="string"||!validRef(v?.profile)||!validRef(v?.folder)||v.profile.id!==selection.profileId||v.folder.id!==selection.folderId||v.seriesType!==selection.seriesType||v.seasonFolder!==selection.seasonFolder||v.mode!=="unmonitored"||v.monitored!==false||v.futureSeasons!==false||v.searchRequested!==false||!Array.isArray(v.tags)||v.tags.length!==selection.tagIds.length||!v.tags.every(x=>validRef(x)&&selection.tagIds.includes(x.id))||!Array.isArray(v.seasons)||v.seasons.length!==knownForReview.length||!v.seasons.every(x=>x.monitored===false&&knownForReview.includes(x.seasonNumber))||new Set(v.seasons.map(x=>x.seasonNumber)).size!==knownForReview.length)throw Error("unavailable");proof=r.proof;proofExpires=performance.now()+r.expiresInMs;reviewSelection=JSON.stringify(selection);writeStatus.textContent=l("Confirmer l’inscription de ","Confirm registration of ")+r.series.title+" · TVDB "+id+" · "+v.profile.label+" · "+v.folder.label+" · "+v.seriesType+(v.tags.length?" · "+v.tags.map(x=>x.label).join(", "):"")+". "+l("Toutes les saisons non surveillées (y compris les futures et S00), aucune recherche.","All seasons unmonitored (including future seasons and S00), no search.");expiry=setTimeout(()=>{clearProof();sync();writeStatus.textContent=l("Confirmation expirée.","Confirmation expired.");},r.expiresInMs);}catch{if(!ctl.signal.aborted&&active===ctl)writeStatus.textContent=l("Ajout indisponible : vérifie l’autorisation spécifique et les références.","Addition unavailable: check the separate addition grant and references.");}finally{if(active===ctl){active=undefined;sync();}}});
  cancel.addEventListener("click",()=>{clearProof();writeStatus.textContent=l("Revue annulée.","Review cancelled.");sync();});
  confirm.addEventListener("click",async()=>{if(!proof||active||group.blocked()||performance.now()>=proofExpires||JSON.stringify(selected())!==reviewSelection){clearProof();sync();return;}const ref=proof,id=currentId();clearProof();canReview=false;clearTimeout(expiry);lastReceipt=ref;lastReceiptState=null;receiptId.value=ref;receiptStatus.textContent="";const ctl=new AbortController();active=ctl;sync();writeStatus.textContent=l("Ajout explicitement confirmé, attente du reçu…","Addition explicitly confirmed; waiting for receipt…");try{const r=await writeRequest("series-addition-confirm",{source:item.id,proof:ref},ctl.signal);if(ctl.signal.aborted||active!==ctl||!row.isConnected)return;if(r.state==="journal-result"&&displayReceipt(r.result?.receipt,ref,id)){writeStatus.textContent=l("Reçu enregistré.","Receipt recorded.");}else writeStatus.textContent=l("Ajout non confirmé. Relis le reçu avant toute autre action.","Addition unconfirmed. Read receipt before any further action.");}catch{if(!ctl.signal.aborted&&active===ctl)writeStatus.textContent=l("Réponse inconnue. Relis le reçu, ne relance pas.","Unknown response. Read receipt; do not retry.");}finally{if(active===ctl){active=undefined;sync();}}});
  receiptCheck.addEventListener("click",async()=>{const ref=receiptId.value.trim();if(!uuid(ref)||active||group.blocked())return;lastReceipt=ref;lastReceiptState=null;const ctl=new AbortController();active=ctl;sync();try{const r=await writeRequest("series-addition-receipt",{source:item.id,operationId:ref},ctl.signal);if(active!==ctl||ctl.signal.aborted||!row.isConnected)return;if(r.state!=="series-addition-receipt"||!displayReceipt(r.receipt,ref))receiptStatus.textContent=l("Reçu non visible. Ne présume pas un échec ni une absence.","Receipt not visible. Do not assume failure or absence.");}catch{if(active===ctl&&!ctl.signal.aborted)receiptStatus.textContent=l("Lecture du reçu indisponible.","Receipt read unavailable.");}finally{if(active===ctl){active=undefined;sync();}}});
  receiptId.addEventListener("input",()=>{active?.abort();active=undefined;lastReceipt=lastReceiptState=null;receiptStatus.textContent="";sync();});
  reconcile.addEventListener("click",async()=>{if(!lastReceipt||lastReceiptState!=="outcome-unknown"||receiptId.value.trim()!==lastReceipt||active||group.blocked())return;const ref=lastReceipt,ctl=new AbortController();active=ctl;sync();try{const r=await writeRequest("series-addition-reconcile",{source:item.id,operationId:ref},ctl.signal);if(active!==ctl||ctl.signal.aborted||!row.isConnected)return;if(r.state!=="series-addition-receipt"||r.receipt?.state!=="registration-observed"||!displayReceipt(r.receipt,ref))receiptStatus.textContent=l("Inscription non vérifiée ; le résultat reste incertain. Ne relance pas l’ajout.","Registration not verified; outcome remains uncertain. Do not retry addition.");}catch{if(active===ctl&&!ctl.signal.aborted)receiptStatus.textContent=l("Vérification indisponible ; relis le reçu, ne relance pas l’ajout.","Check unavailable; reread the receipt, do not retry addition.");}finally{if(active===ctl){active=undefined;sync();}}});
  inspect.addEventListener("click",()=>{const id=currentId();if(id){reset();void run(undefined);}});preview.addEventListener("click",()=>{const s=selected();if(s)void run(s);});tvdb.addEventListener("input",reset);for(const control of [profile.select,folder.select,tags.select,type.select,mode.select,seasonMode.select,exact.select,count.select,special.input,future.input,seasonFolders.input])control.addEventListener("change",()=>{active?.abort();active=undefined;clearTimeout(expiry);canReview=false;clearProof();out.textContent=writeStatus.textContent="";sync();});panel.addEventListener("toggle",()=>{if(!panel.open)reset();});panel.append(heading,hint,idLabel,inspect,status,form,receiptIdLabel,receiptCheck,reconcile,receiptStatus);reset();return {panel,reset,show(id){if(!pos(id)||group.blocked())return;reset();panel.open=true;tvdb.value=String(id);sync();heading.focus();}};
}

// Exact Radarr registration, one explicit flag change, no implicit search.
// Exact group monitoring is separate from addition and owner history.
let activeEpisodeMonitoringBatch=null,episodeMonitoringBatchRecovery="";
function makeActiveEpisodeMonitoringBatchPanel(){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en,host=document.createElement("li"),panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),itemsList=document.createElement("ul"),review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),empty=document.createElement("button"),status=document.createElement("p"),preview=document.createElement("ul"),results=document.createElement("ul"),recoveryLabel=document.createElement("label"),recovery=document.createElement("textarea"),read=document.createElement("button");
  heading.textContent=l("Sélection groupée de surveillance des épisodes","Episode monitoring batch selection");
  hint.textContent=l("Jusqu’à 100 épisodes, regroupés par série existante et source exacte. Les indicateurs avant/après sont les drapeaux configurés. Les séries sont traitées indépendamment. Une issue rapportée non observée ou inconnue arrête la suite. Aucun changement de série entière, des saisons ou du suivi futur, aucune recherche ni annulation de téléchargement.","Up to 100 episodes across distinct existing series and exact sources. Before/after shows configured flags. Each series is independent; a reported unobserved or unknown outcome stops following series. No series activation, season/future changes, search or download cancellation.");
  itemsList.setAttribute("aria-label",l("Épisodes pour le lot de surveillance","Episodes for monitoring batch"));preview.setAttribute("aria-label",l("Revue du lot d’épisodes","Episode batch review"));results.setAttribute("aria-label",l("Résultats du lot d’épisodes","Episode batch outcomes"));status.setAttribute("role","status");
  for(const button of [review,confirm,cancel,empty,read])button.type="button";
  review.textContent=l("Préparer la revue groupée des épisodes","Prepare episode batch review");confirm.textContent=l("Confirmer les changements d’épisodes prêts","Confirm ready episode changes");cancel.textContent=l("Annuler la revue groupée des épisodes","Cancel episode batch review");empty.textContent=l("Vider la sélection d’épisodes","Clear episode batch selection");read.textContent=l("Relire les reçus du lot d’épisodes","Read episode batch receipts");
  recoveryLabel.append(l("Référence de récupération des épisodes (à conserver pour relire les reçus)","Episode recovery reference (retain to read receipts)"),recovery);recovery.rows=3;recovery.maxLength=22000;recovery.value=episodeMonitoringBatchRecovery;
  host.append(panel);panel.append(heading,hint,itemsList,empty,review,confirm,cancel,status,preview,results,recoveryLabel,read);
  let entries=[],proof=null,active=null,expires=0,expiry;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v),pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const validSource=v=>typeof v==="string"&&/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
  const flag=v=>v?l("surveillé","monitored"):l("non surveillé","unmonitored");
  const outcomes={"ready":l("Prêt, confirmation requise","Ready, confirmation required"),"already-configured":l("Déjà configuré","Already configured"),"refused":l("Refusé","Refused"),"error-before-dispatch":l("Erreur avant émission","Error before dispatch"),"not-attempted":l("Non tenté","Not attempted"),"change-observed":l("Changement exact observé","Exact change observed"),"reported":l("Rapporté, non observé ; arrêt","Reported, unobserved; stopped"),"outcome-unknown":l("Résultat inconnu, ne pas réessayer","Outcome unknown, do not retry"),"not-visible":l("Reçu non visible, absence non établie","Receipt not visible, absence not established"),"reserved":l("Réservé","Reserved"),"dispatching":l("Émission non confirmée","Dispatch unconfirmed")};
  const item=e=>({source:e.source,seriesId:e.seriesId,tvdbId:e.tvdbId,operation:e.operation,includeSpecials:e.includeSpecials,positions:e.positions.map(p=>({seasonNumber:p.seasonNumber,episodeNumber:p.episodeNumber}))});
  const validPosition=e=>e&&Number.isSafeInteger(e.seasonNumber)&&e.seasonNumber>=0&&e.seasonNumber<=999&&Number.isSafeInteger(e.episodeNumber)&&e.episodeNumber>=0&&e.episodeNumber<=999999;
  const labelPosition=p=>"S"+String(p.seasonNumber).padStart(2,"0")+"E"+String(p.episodeNumber).padStart(2,"0");
  const distinctPositions=v=>new Set(v.map(labelPosition)).size===v.length;
  const samePositions=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every(p=>b.some(q=>q.seasonNumber===p.seasonNumber&&q.episodeNumber===p.episodeNumber))&&distinctPositions(b);
  const summary=e=>e.positions.map(labelPosition).join(", ")+" · "+flag(e.operation==="add-only");
  const currentPlan=()=>({items:entries.map(item)});
  const valid=e=>e&&validSource(e.source)&&pos(e.seriesId)&&pos(e.tvdbId)&&["add-only","remove-only"].includes(e.operation)&&Array.isArray(e.positions)&&e.positions.length>=1&&e.positions.length<=100&&e.positions.every(validPosition)&&distinctPositions(e.positions)&&e.includeSpecials===e.positions.some(p=>p.seasonNumber===0);
  const same=(a,b)=>a?.source===b.source&&a.seriesId===b.seriesId&&a.tvdbId===b.tvdbId&&a.operation===b.operation&&samePositions(a.positions??a.targets,b.positions)&& (a.includeSpecials===undefined||a.includeSpecials===b.includeSpecials);
  const distinct=v=>v.reduce((n,e)=>n+e.positions.length,0)<=100&&new Set(v.map(e=>e.source+":"+e.tvdbId)).size===v.length&&new Set(v.map(e=>e.source+":"+e.seriesId)).size===v.length;
  function sync(){const busy=!!active;review.disabled=busy||entries.length<2;confirm.hidden=cancel.hidden=!proof;confirm.disabled=busy||!proof;empty.disabled=busy||!entries.length;read.disabled=busy||!recovery.value.trim();for(const b of itemsList.querySelectorAll("button"))b.disabled=busy;}
  function clearProof(){proof=null;clearTimeout(expiry);preview.replaceChildren();sync();}
  function invalidate(){active?.abort();active=null;clearProof();}
  function renderItems(){itemsList.replaceChildren();const groups=new Map();for(const e of entries)groups.set(e.name??e.source,(groups.get(e.name??e.source)||0)+e.positions.length);if(entries.length){const li=document.createElement("li");li.textContent=Array.from(groups,([name,n])=>name+": "+n).join(" · ");itemsList.append(li);}
    entries.forEach((e,i)=>{const li=document.createElement("li"),remove=document.createElement("button");li.textContent=(e.name??e.source)+" · TVDB "+e.tvdbId+" · #"+e.seriesId+" · "+summary(e);remove.type="button";remove.textContent=l("Retirer de la sélection d’épisodes","Remove from episode batch selection")+" · TVDB "+e.tvdbId;remove.addEventListener("click",()=>{invalidate();entries.splice(i,1);renderItems();status.textContent=l("Sélection modifiée, nouvelle revue nécessaire.","Selection changed, new review required.");});li.append(" ",remove);itemsList.append(li);});sync();}
  async function request(action,query,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,query})});if(!r.ok)throw Error("unavailable");return r.json();}
  function begin(){if(active||!host.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&host.isConnected;function finish(ctl){if(active===ctl){active=null;sync();}}
  function validReview(r,plan){return r?.state==="batch-review"&&uuid(r.batchRef)&&digest(r.planDigest)&&Number.isSafeInteger(r.expiresInMs)&&r.expiresInMs>=0&&r.expiresInMs<=120000&&typeof r.confirmable==="boolean"&&r.confirmable===(r.expiresInMs>0)&&r.authorization==="confirmation-required"&&r.searchRequested===false&&Array.isArray(r.entries)&&r.entries.length===plan.items.length&&r.confirmable===r.entries.some(e=>e.outcome==="ready")&&r.entries.every((e,i)=>same(e,plan.items[i])&&["ready","already-configured","refused","not-attempted"].includes(e.outcome)&&((e.outcome!=="ready"&&e.outcome!=="already-configured")||(typeof e.seriesMonitored==="boolean"&&(e.operation!=="add-only"||e.seriesMonitored)))&&(e.outcome!=="ready"||(Array.isArray(e.episodes)&&samePositions(e.episodes,e.positions)&&e.episodes.every(p=>validPosition(p)&&typeof p.before==="boolean"&&typeof p.hasFile==="boolean"&&p.after===(e.operation==="add-only"))&&e.episodes.some(p=>p.before!==p.after))));}
  function showReview(r,plan){preview.replaceChildren();r.entries.forEach((e,i)=>{const li=document.createElement("li");li.textContent=(entries[i]?.name??e.source)+" · TVDB "+e.tvdbId+" · #"+e.seriesId+" · "+outcomes[e.outcome]+(e.seriesMonitored===false?" · "+l("Série non surveillée : suivi effectif inactif.","Series unmonitored: effective monitoring inactive."):"")+(e.outcome==="ready"?" · "+e.episodes.map(p=>labelPosition(p)+" "+flag(p.before)+" → "+flag(p.after)+(p.hasFile?" · "+l("fichier présent","file present"):"")).join(" ; "):"");preview.append(li);});if(r.confirmable){proof={batchRef:r.batchRef,planDigest:r.planDigest,plan};episodeMonitoringBatchRecovery=JSON.stringify({batchRef:r.batchRef,plan});recovery.value=episodeMonitoringBatchRecovery;expires=performance.now()+r.expiresInMs;expiry=setTimeout(()=>{clearProof();status.textContent=l("Revue expirée, vérifie à nouveau.","Review expired; review again.");},r.expiresInMs);}status.textContent=r.confirmable?l("Vérifie tous les changements prêts, aucun envoi avant confirmation.","Review all ready changes; no dispatch before confirmation."):l("Aucun changement prêt pour confirmation.","No change ready for confirmation.");sync();}
  function display(rows,plan){results.replaceChildren();rows.forEach((e,i)=>{const li=document.createElement("li");li.textContent=(entries[i]?.name??e.source)+" · TVDB "+e.tvdbId+" · #"+e.seriesId+" · "+summary(e)+" · "+outcomes[e.outcome]+(e.operationId?" · "+l("Reçu","Receipt")+" "+e.operationId:"");results.append(li);});}
  review.addEventListener("click",async()=>{if(review.disabled)return;clearProof();const plan=currentPlan(),ctl=begin();if(!ctl)return;try{const r=await request("episode-monitoring-batch-prepare",plan,ctl);if(!alive(ctl))return;if(!validReview(r,plan))throw Error("unavailable");showReview(r,plan);}catch{if(alive(ctl))status.textContent=l("Revue indisponible. Aucun changement lancé.","Review unavailable. No changes launched.");}finally{finish(ctl);}});
  cancel.addEventListener("click",async()=>{if(!proof||active)return;const q=proof;clearProof();const ctl=begin();if(!ctl)return;try{const r=await request("episode-monitoring-batch-cancel",{batchRef:q.batchRef,planDigest:q.planDigest},ctl);if(alive(ctl))status.textContent=r.state==="batch-cancelled"&&r.batchRef===q.batchRef?l("Revue annulée.","Review cancelled."):l("Revue fermée localement.","Review closed locally.");}catch{if(alive(ctl))status.textContent=l("Revue fermée localement.","Review closed locally.");}finally{finish(ctl);}});
  confirm.addEventListener("click",async()=>{if(!proof||active||performance.now()>=expires||JSON.stringify(proof.plan)!==JSON.stringify(currentPlan())){clearProof();return;}const q=proof;clearProof();episodeMonitoringBatchRecovery=JSON.stringify({batchRef:q.batchRef,plan:q.plan});recovery.value=episodeMonitoringBatchRecovery;const ctl=begin();if(!ctl)return;status.textContent=l("Lot confirmé, attente des reçus. Ne relance pas en cas de réponse inconnue.","Batch confirmed, awaiting receipts. Do not retry an uncertain reply.");try{const r=await request("episode-monitoring-batch-confirm",{batchRef:q.batchRef,planDigest:q.planDigest},ctl);if(!alive(ctl))return;if(r?.state!=="batch-result"||r.batchRef!==q.batchRef||r.planDigest!==q.planDigest||r.transfer!=="not-verified"||!Array.isArray(r.entries)||r.entries.length!==q.plan.items.length||new Set(r.entries.map(e=>e.operationId)).size!==r.entries.length)throw Error("unconfirmed");let stopped=false;for(const [i,e] of r.entries.entries()){if(!same(e,q.plan.items[i])||!uuid(e.operationId)||!["already-configured","change-observed","reported","refused","error-before-dispatch","outcome-unknown","not-attempted"].includes(e.outcome)||e.searchRequested!==false||e.download!=="not-verified"||stopped&&e.outcome!=="not-attempted")throw Error("unconfirmed");if(["reported","outcome-unknown","not-attempted"].includes(e.outcome))stopped=true;}display(r.entries,q.plan);status.textContent=l("Résultats indépendants. Aucun téléchargement vérifié.","Independent results. No download verified.");entries=[];renderItems();}catch{if(alive(ctl))status.textContent=l("Réponse non confirmée. Conserve la référence et relis les reçus ; ne relance pas le lot.","Unconfirmed reply. Retain the reference and read receipts; do not retry the batch.");}finally{finish(ctl);}});
  empty.addEventListener("click",()=>{invalidate();entries=[];renderItems();status.textContent=l("Sélection vidée.","Selection cleared.");});
  recovery.addEventListener("input",sync);
  read.addEventListener("click",async()=>{let q;try{q=JSON.parse(recovery.value);if(!uuid(q?.batchRef)||!Array.isArray(q.plan?.items)||q.plan.items.length<2||q.plan.items.length>100||!q.plan.items.every(valid)||!distinct(q.plan.items))throw Error("invalid");}catch{status.textContent=l("Référence de récupération invalide.","Invalid recovery reference.");return;}const ctl=begin();if(!ctl)return;try{const r=await request("episode-monitoring-batch-receipts",q,ctl);if(!alive(ctl))return;if(r?.state!=="batch-receipts"||r.batchRef!==q.batchRef||r.absence!=="not-established"||!Array.isArray(r.entries)||r.entries.length!==q.plan.items.length||!r.entries.every((e,i)=>same(e,q.plan.items[i])&&uuid(e.operationId)&&(e.state==="not-visible"||e.state==="visible"&&e.receipt?.operationId===e.operationId&&same(e.receipt,e)&&Object.hasOwn(outcomes,e.receipt.state))))throw Error("unavailable");display(r.entries.map(e=>({...e,outcome:e.state==="visible"?e.receipt.state:"not-visible"})),q.plan);status.textContent=l("Un reçu non visible n’établit ni absence ni échec. Aucun changement relancé.","An invisible receipt establishes neither absence nor failure. No change retried.");}catch{if(alive(ctl))status.textContent=l("Lecture des reçus indisponible. Ne relance pas le lot.","Receipt read unavailable. Do not retry the batch.");}finally{finish(ctl);}});
  sync();
  return {host,invalidate,add(e){if(!host.isConnected||active||!valid(e)||entries.reduce((n,x)=>n+x.positions.length,e.positions.length)>100||entries.some(x=>x.source===e.source&&(x.tvdbId===e.tvdbId||x.seriesId===e.seriesId)))return false;invalidate();entries.push({...item(e),name:e.name});panel.open=true;renderItems();status.textContent=l("Épisodes ajoutés à la sélection. Aucun changement lancé.","Episodes added to selection. No change launched.");return true;}};
}

let activeMovieMonitoringBatch=null,movieMonitoringBatchRecovery="";
function makeActiveMovieMonitoringBatchPanel(){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en,host=document.createElement("li"),panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),itemsList=document.createElement("ul"),review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),empty=document.createElement("button"),status=document.createElement("p"),preview=document.createElement("ul"),results=document.createElement("ul"),recoveryLabel=document.createElement("label"),recovery=document.createElement("textarea"),read=document.createElement("button");
  heading.textContent=l("Sélection groupée de surveillance des films","Movie monitoring batch selection");
  hint.textContent=l("Jusqu’à 100 films existants, par source et identifiants exacts. Vérifie le périmètre et les exclusions avant une confirmation unique. Les résultats restent indépendants ; une issue rapportée mais non observée ou inconnue arrête les suivantes. Aucun lancement de recherche ni annulation de téléchargement.","Up to 100 existing movies on exact sources and IDs. Review the scope and exclusions before one confirmation. Outcomes are independent; a reported but unobserved or unknown result stops following movies. No search launch or download cancellation.");
  itemsList.setAttribute("aria-label",l("Films pour le lot de surveillance","Movies for monitoring batch"));preview.setAttribute("aria-label",l("Revue du lot de surveillance","Monitoring batch review"));results.setAttribute("aria-label",l("Résultats du lot de surveillance","Monitoring batch outcomes"));status.setAttribute("role","status");
  for(const button of [review,confirm,cancel,empty,read])button.type="button";
  review.textContent=l("Préparer la revue de surveillance groupée","Prepare group monitoring review");confirm.textContent=l("Confirmer les changements de surveillance prêts","Confirm ready monitoring changes");cancel.textContent=l("Annuler la revue de surveillance groupée","Cancel monitoring batch review");empty.textContent=l("Vider la sélection de surveillance","Clear monitoring selection");read.textContent=l("Relire les reçus de surveillance groupée","Read monitoring batch receipts");
  recoveryLabel.append(l("Référence de récupération de surveillance (à conserver pour relire les reçus)","Monitoring recovery reference (retain to read receipts)"),recovery);recovery.rows=3;recovery.maxLength=22000;recovery.value=movieMonitoringBatchRecovery;
  host.append(panel);panel.append(heading,hint,itemsList,empty,review,confirm,cancel,status,preview,results,recoveryLabel,read);
  let entries=[],proof=null,active=null,expires=0,expiry;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v),pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const validSource=v=>typeof v==="string"&&/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
  const flag=v=>v?l("surveillé","monitored"):l("non surveillé","unmonitored");
  const outcomes={"ready":l("Prêt, confirmation requise","Ready, confirmation required"),"already-configured":l("Déjà configuré","Already configured"),"refused":l("Refusé","Refused"),"error-before-dispatch":l("Erreur avant émission","Error before dispatch"),"not-attempted":l("Non tenté","Not attempted"),"change-observed":l("Changement exact observé","Exact change observed"),"reported":l("Rapporté, non observé ; arrêt","Reported, unobserved; stopped"),"outcome-unknown":l("Résultat inconnu, ne pas réessayer","Outcome unknown, do not retry"),"not-visible":l("Reçu non visible, absence non établie","Receipt not visible, absence not established"),"reserved":l("Réservé","Reserved"),"dispatching":l("Émission non confirmée","Dispatch unconfirmed")};
  const item=e=>({source:e.source,nativeMovieId:e.nativeMovieId,tmdbId:e.tmdbId,monitored:e.monitored});
  const currentPlan=()=>({items:entries.map(item)});
  const valid=e=>e&&validSource(e.source)&&pos(e.nativeMovieId)&&pos(e.tmdbId)&&typeof e.monitored==="boolean";
  const same=(a,b)=>a?.source===b.source&&a.nativeMovieId===b.nativeMovieId&&a.tmdbId===b.tmdbId&&a.monitored===b.monitored;
  const distinct=v=>new Set(v.map(e=>e.source+":"+e.tmdbId)).size===v.length&&new Set(v.map(e=>e.source+":"+e.nativeMovieId)).size===v.length;
  function sync(){const busy=!!active;review.disabled=busy||entries.length<2;confirm.hidden=cancel.hidden=!proof;confirm.disabled=busy||!proof;empty.disabled=busy||!entries.length;read.disabled=busy||!recovery.value.trim();for(const b of itemsList.querySelectorAll("button"))b.disabled=busy;}
  function clearProof(){proof=null;clearTimeout(expiry);preview.replaceChildren();sync();}
  function invalidate(){active?.abort();active=null;clearProof();}
  function renderItems(){itemsList.replaceChildren();const groups=new Map();for(const e of entries)groups.set(e.name??e.source,(groups.get(e.name??e.source)||0)+1);if(entries.length){const li=document.createElement("li");li.textContent=Array.from(groups,([name,n])=>name+": "+n).join(" · ");itemsList.append(li);}
    entries.forEach((e,i)=>{const li=document.createElement("li"),remove=document.createElement("button");li.textContent=(e.name??e.source)+" · TMDB "+e.tmdbId+" · #"+e.nativeMovieId+" · "+flag(e.monitored);remove.type="button";remove.textContent=l("Retirer de la sélection de surveillance","Remove from monitoring selection")+" · TMDB "+e.tmdbId;remove.addEventListener("click",()=>{invalidate();entries.splice(i,1);renderItems();status.textContent=l("Sélection modifiée, nouvelle revue nécessaire.","Selection changed, new review required.");});li.append(" ",remove);itemsList.append(li);});sync();}
  async function request(action,query,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,query})});if(!r.ok)throw Error("unavailable");return r.json();}
  function begin(){if(active||!host.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&host.isConnected;function finish(ctl){if(active===ctl){active=null;sync();}}
  function validReview(r,plan){return r?.state==="batch-review"&&uuid(r.batchRef)&&digest(r.planDigest)&&Number.isSafeInteger(r.expiresInMs)&&r.expiresInMs>=0&&r.expiresInMs<=120000&&typeof r.confirmable==="boolean"&&r.confirmable===(r.expiresInMs>0)&&r.authorization==="confirmation-required"&&r.searchRequested===false&&Array.isArray(r.entries)&&r.entries.length===plan.items.length&&r.confirmable===r.entries.some(e=>e.outcome==="ready")&&r.entries.every((e,i)=>same(e,plan.items[i])&&["ready","already-configured","refused","not-attempted"].includes(e.outcome)&&(e.outcome!=="ready"||(typeof e.title==="string"&&typeof e.before==="boolean"&&e.before!==e.after&&e.after===e.monitored&&e.futureAutomaticSearchPossible===e.after&&[null,true,false].includes(e.hasFile))));}
  function showReview(r,plan){preview.replaceChildren();r.entries.forEach((e,i)=>{const li=document.createElement("li");li.textContent=(entries[i]?.name??e.source)+" · TMDB "+e.tmdbId+" · #"+e.nativeMovieId+" · "+outcomes[e.outcome]+(e.outcome==="ready"?" · "+e.title+" · "+flag(e.before)+" → "+flag(e.after)+(e.after?" · "+l("Radarr pourra rechercher ultérieurement.","Radarr may search later."):""):"");preview.append(li);});if(r.confirmable){proof={batchRef:r.batchRef,planDigest:r.planDigest,plan};movieMonitoringBatchRecovery=JSON.stringify({batchRef:r.batchRef,plan});recovery.value=movieMonitoringBatchRecovery;expires=performance.now()+r.expiresInMs;expiry=setTimeout(()=>{clearProof();status.textContent=l("Revue expirée, vérifie à nouveau.","Review expired; review again.");},r.expiresInMs);}status.textContent=r.confirmable?l("Vérifie tous les changements prêts, aucun envoi avant confirmation.","Review all ready changes; no dispatch before confirmation."):l("Aucun changement prêt pour confirmation.","No change ready for confirmation.");sync();}
  function display(rows,plan){results.replaceChildren();rows.forEach((e,i)=>{const li=document.createElement("li");li.textContent=(entries[i]?.name??e.source)+" · TMDB "+e.tmdbId+" · #"+e.nativeMovieId+" · "+flag(e.monitored)+" · "+outcomes[e.outcome]+(e.operationId?" · "+l("Reçu","Receipt")+" "+e.operationId:"");results.append(li);});}
  review.addEventListener("click",async()=>{if(review.disabled)return;clearProof();const plan=currentPlan(),ctl=begin();if(!ctl)return;try{const r=await request("movie-monitoring-batch-prepare",plan,ctl);if(!alive(ctl))return;if(!validReview(r,plan))throw Error("unavailable");showReview(r,plan);}catch{if(alive(ctl))status.textContent=l("Revue indisponible. Aucun changement lancé.","Review unavailable. No changes launched.");}finally{finish(ctl);}});
  cancel.addEventListener("click",async()=>{if(!proof||active)return;const q=proof;clearProof();const ctl=begin();if(!ctl)return;try{const r=await request("movie-monitoring-batch-cancel",{batchRef:q.batchRef,planDigest:q.planDigest},ctl);if(alive(ctl))status.textContent=r.state==="batch-cancelled"&&r.batchRef===q.batchRef?l("Revue annulée.","Review cancelled."):l("Revue fermée localement.","Review closed locally.");}catch{if(alive(ctl))status.textContent=l("Revue fermée localement.","Review closed locally.");}finally{finish(ctl);}});
  confirm.addEventListener("click",async()=>{if(!proof||active||performance.now()>=expires||JSON.stringify(proof.plan)!==JSON.stringify(currentPlan())){clearProof();return;}const q=proof;clearProof();movieMonitoringBatchRecovery=JSON.stringify({batchRef:q.batchRef,plan:q.plan});recovery.value=movieMonitoringBatchRecovery;const ctl=begin();if(!ctl)return;status.textContent=l("Lot confirmé, attente des reçus. Ne relance pas en cas de réponse inconnue.","Batch confirmed, awaiting receipts. Do not retry an uncertain reply.");try{const r=await request("movie-monitoring-batch-confirm",{batchRef:q.batchRef,planDigest:q.planDigest},ctl);if(!alive(ctl))return;if(r?.state!=="batch-result"||r.batchRef!==q.batchRef||r.planDigest!==q.planDigest||r.transfer!=="not-verified"||!Array.isArray(r.entries)||r.entries.length!==q.plan.items.length||new Set(r.entries.map(e=>e.operationId)).size!==r.entries.length)throw Error("unconfirmed");let stopped=false;for(const [i,e] of r.entries.entries()){if(!same(e,q.plan.items[i])||!uuid(e.operationId)||!["already-configured","change-observed","reported","refused","error-before-dispatch","outcome-unknown","not-attempted"].includes(e.outcome)||e.searchRequested!==false||e.download!=="not-verified"||stopped&&e.outcome!=="not-attempted")throw Error("unconfirmed");if(["reported","outcome-unknown","not-attempted"].includes(e.outcome))stopped=true;}display(r.entries,q.plan);status.textContent=l("Résultats indépendants. Aucun téléchargement vérifié.","Independent results. No download verified.");entries=[];renderItems();}catch{if(alive(ctl))status.textContent=l("Réponse non confirmée. Conserve la référence et relis les reçus ; ne relance pas le lot.","Unconfirmed reply. Retain the reference and read receipts; do not retry the batch.");}finally{finish(ctl);}});
  empty.addEventListener("click",()=>{invalidate();entries=[];renderItems();status.textContent=l("Sélection vidée.","Selection cleared.");});
  recovery.addEventListener("input",sync);
  read.addEventListener("click",async()=>{let q;try{q=JSON.parse(recovery.value);if(!uuid(q?.batchRef)||!Array.isArray(q.plan?.items)||q.plan.items.length<2||q.plan.items.length>100||!q.plan.items.every(valid)||!distinct(q.plan.items))throw Error("invalid");}catch{status.textContent=l("Référence de récupération invalide.","Invalid recovery reference.");return;}const ctl=begin();if(!ctl)return;try{const r=await request("movie-monitoring-batch-receipts",q,ctl);if(!alive(ctl))return;if(r?.state!=="batch-receipts"||r.batchRef!==q.batchRef||r.absence!=="not-established"||!Array.isArray(r.entries)||r.entries.length!==q.plan.items.length||!r.entries.every((e,i)=>same(e,q.plan.items[i])&&uuid(e.operationId)&&(e.state==="not-visible"||e.state==="visible"&&e.receipt?.operationId===e.operationId&&same(e.receipt,e)&&Object.hasOwn(outcomes,e.receipt.state))))throw Error("unavailable");display(r.entries.map(e=>({...e,outcome:e.state==="visible"?e.receipt.state:"not-visible"})),q.plan);status.textContent=l("Un reçu non visible n’établit ni absence ni échec. Aucun changement relancé.","An invisible receipt establishes neither absence nor failure. No change retried.");}catch{if(alive(ctl))status.textContent=l("Lecture des reçus indisponible. Ne relance pas le lot.","Receipt read unavailable. Do not retry the batch.");}finally{finish(ctl);}});
  sync();
  return {host,invalidate,add(e){if(!host.isConnected||active||!valid(e)||entries.length>=100||entries.some(x=>x.source===e.source&&(x.tmdbId===e.tmdbId||x.nativeMovieId===e.nativeMovieId)))return false;invalidate();entries.push({...item(e),name:e.name});panel.open=true;renderItems();status.textContent=l("Film ajouté à la sélection. Aucun changement lancé.","Movie added to selection. No change launched.");return true;}};
}

function makeActiveMovieMonitoringPanel(row,item,group){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en;
  const panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),form=document.createElement("div"),status=document.createElement("p"),receiptStatus=document.createElement("p"),mode=document.createElement("select"),inspect=document.createElement("button"),review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),read=document.createElement("button"),reconcile=document.createElement("button"),nativeId=document.createElement("input"),tmdbId=document.createElement("input"),receiptId=document.createElement("input");
  const addToBatch=document.createElement("button");addToBatch.type="button";addToBatch.textContent=l("Ajouter à la sélection groupée de surveillance","Add to monitoring batch selection");
  let batchEligible=false;
  const history=document.createElement("button"),historyNext=document.createElement("button"),historyList=document.createElement("ul"),historyStatus=document.createElement("p"),historyTitle=document.createElement("h4");
  history.type=historyNext.type="button";history.textContent=l("Lire l’historique de surveillance des films","Read movie monitoring history");historyNext.textContent=l("Page suivante de l’historique","Next history page");historyTitle.textContent=l("Historique des actions réelles","Actual action history");historyStatus.setAttribute("role","status");
  let nextHistory=null;
  heading.textContent=l("Modifier la surveillance d’un film Radarr","Change Radarr movie monitoring");
  hint.textContent=l("Film existant uniquement. Vérifie les deux identifiants puis le drapeau avant/après. Aucun autre réglage, recherche immédiate ou déplacement. Activer la surveillance peut entraîner une récupération ultérieure par Radarr.","Existing movie only. Verify both IDs and the before/after flag. No other setting, immediate search or move. Enabling monitoring may lead to later acquisition by Radarr.");
  const field=(fr,en,node)=>{const label=document.createElement("label");label.append(l(fr,en)," ",node);return label;};
  for(const node of [nativeId,tmdbId]){node.inputMode="numeric";node.maxLength=10;node.autocomplete="off";}
  receiptId.maxLength=36;receiptId.autocomplete="off";
  mode.add(new Option(l("Activer la surveillance du film","Enable movie monitoring"),"true"));mode.add(new Option(l("Désactiver la surveillance du film","Disable movie monitoring"),"false"));
  for(const node of [inspect,review,confirm,cancel,read,reconcile])node.type="button";
  inspect.textContent=l("Vérifier le film existant","Verify existing movie");review.textContent=l("Préparer la modification du film","Prepare movie monitoring change");confirm.textContent=l("Confirmer cette surveillance du film","Confirm movie monitoring change");cancel.textContent=l("Annuler cette revue","Cancel this review");read.textContent=l("Relire le reçu de surveillance du film","Read movie monitoring receipt");reconcile.textContent=l("Vérifier l’état du film sans réessayer","Check movie outcome without retry");
  status.setAttribute("role","status");receiptStatus.setAttribute("role","status");
  form.append(field("Surveillance souhaitée","Desired monitoring",mode),addToBatch,review,confirm,cancel);
  panel.append(heading,hint,field("Identifiant Radarr du film","Radarr movie ID",nativeId),field("Identifiant TMDB du film","TMDB movie ID",tmdbId),inspect,form,status,field("Identifiant du reçu de surveillance du film","Movie monitoring receipt ID",receiptId),read,reconcile,receiptStatus,historyTitle,history,historyStatus,historyList,historyNext);
  const pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  let current=null,active=null,proof=null,deadline=0,expiry,lastReceipt=null,lastState=null;
  function identity(){const n=nativeId.value.trim(),t=tmdbId.value.trim();return /^[1-9][0-9]{0,9}$/.test(n)&&/^[1-9][0-9]{0,9}$/.test(t)&&pos(Number(n))&&pos(Number(t))?{source:item.id,nativeMovieId:Number(n),tmdbId:Number(t)}:null;}
  const same=(r,q)=>r?.source===q?.source&&r?.nativeMovieId===q?.nativeMovieId&&r?.tmdbId===q?.tmdbId;
  const selected=()=>current&&identity()&&same(current,identity())?{...identity(),monitored:mode.value==="true"}:null;
  const textFlag=v=>v?l("surveillé","monitored"):l("non surveillé","unmonitored");
  const fileLabel=v=>v===true?l("fichier signalé","file reported"):v===false?l("fichier absent selon Radarr","file absent according to Radarr"):l("fichier inconnu","file unknown");
  function clearProof(){proof=null;clearTimeout(expiry);confirm.textContent=l("Confirmer cette surveillance du film","Confirm movie monitoring change");}
  function sync(){const blocked=group.blocked(),busy=!!active,grant=item.movieMonitoringEnabled===true;inspect.disabled=busy||blocked||!identity()||!grant;form.hidden=!current;mode.disabled=busy||blocked;review.disabled=busy||blocked||!grant||!selected();addToBatch.disabled=busy||blocked||!grant||!selected()||!activeMovieMonitoringBatch||!batchEligible;confirm.hidden=cancel.hidden=!proof;confirm.disabled=busy||blocked||!proof;read.disabled=busy||blocked||!uuid(receiptId.value.trim());reconcile.hidden=!lastReceipt||receiptId.value.trim()!==lastReceipt||!["reported","outcome-unknown"].includes(lastState);reconcile.disabled=busy||blocked;history.disabled=busy||blocked;historyNext.hidden=!nextHistory;historyNext.disabled=busy||blocked;for(const btn of historyList.querySelectorAll("button"))btn.disabled=busy||blocked||(btn.dataset.undo==="true"&&!grant);}
  function reset(){active?.abort();active=null;clearProof();current=null;batchEligible=false;status.textContent="";historyList.replaceChildren();historyStatus.textContent="";nextHistory=null;sync();}
  function start(){if(active||group.blocked()||!row.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&row.isConnected&&!group.blocked();
  function finish(ctl){if(active===ctl){active=null;sync();}}
  async function request(action,query,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,query})});if(!r.ok){if(r.status===401||r.status===403)group.sessionUnavailable();throw Error("unavailable");}return r.json();}
  inspect.addEventListener("click",async()=>{const q=identity();if(!q||item.movieMonitoringEnabled!==true)return;reset();const ctl=start();if(!ctl)return;status.textContent=l("Lecture vérifiée…","Verifying existing movie…");try{const r=await request("movie-monitoring-inspect",q,ctl);if(!alive(ctl))return;if(r.state!=="movie-monitoring-inspection"||!same(r,q)||typeof r.title!=="string"||typeof r.monitored!=="boolean"||r.effectiveMonitored!==r.monitored||![null,true,false].includes(r.hasFile)||r.searchRequested!==false)throw Error("unavailable");current=q;batchEligible=true;mode.value=String(!r.monitored);status.textContent=r.title+" · TMDB "+r.tmdbId+" · #"+r.nativeMovieId+" · "+textFlag(r.monitored)+" · "+fileLabel(r.hasFile);}catch{if(alive(ctl))status.textContent=l("Film non vérifié ou autorisation indisponible.","Movie not verified or access unavailable.");}finally{finish(ctl);}});
  mode.addEventListener("change",()=>{clearProof();sync();});for(const node of [nativeId,tmdbId])node.addEventListener("input",reset);panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  addToBatch.addEventListener("click",()=>{const q=selected();if(!q||!batchEligible||active||group.blocked()||item.movieMonitoringEnabled!==true)return;clearProof();status.textContent=activeMovieMonitoringBatch?.add({...q,name:item.name})?l("Ajouté au lot de surveillance, aucun changement lancé.","Added to monitoring batch; no change launched."):l("Sélection groupée indisponible, doublon ou pleine.","Batch selection unavailable, duplicate or full.");sync();});
  review.addEventListener("click",async()=>{const q=selected();if(!q||item.movieMonitoringEnabled!==true)return;clearProof();const ctl=start();if(!ctl)return;try{const r=await request("movie-monitoring-prepare",q,ctl);if(!alive(ctl))return;if(!same(r,q))throw Error("unavailable");if(r.state==="already-configured"&&r.monitored===q.monitored){status.textContent=l("Déjà configuré, aucune requête d’écriture.","Already configured, no write.");return;}if(r.state!=="movie-monitoring-review"||r.authorization!=="confirmation-required"||!uuid(r.proof)||r.expiresInMs!==120000||typeof r.title!=="string"||typeof r.before!=="boolean"||r.before===r.after||r.after!==q.monitored||r.futureAutomaticSearchPossible!==r.after||r.otherSettingsChanged!==false||r.searchRequested!==false||![null,true,false].includes(r.hasFile))throw Error("unavailable");proof={ref:r.proof,query:q};deadline=performance.now()+r.expiresInMs;status.textContent=l("Vérifie avant confirmation : ","Review before confirming: ")+r.title+" · TMDB "+r.tmdbId+" · #"+r.nativeMovieId+" · "+textFlag(r.before)+" → "+textFlag(r.after)+" · "+fileLabel(r.hasFile)+(r.after?" · "+l("Radarr pourra rechercher ultérieurement.","Radarr may search later."):"");expiry=setTimeout(()=>{clearProof();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);}catch{if(alive(ctl))status.textContent=l("Revue indisponible, relis le film.","Review unavailable; read the movie again.");}finally{finish(ctl);}});
  function displayReceipt(r,ref,q){if(!r||r.operationId!==ref||r.source!==item.id||!pos(r.nativeMovieId)||!pos(r.tmdbId)||!["reserved","dispatching","reported","outcome-unknown","change-observed","refused"].includes(r.state)||r.searchRequested!==false||r.download!=="not-verified"||typeof r.beforeMonitored!=="boolean"||typeof r.monitored!=="boolean"||r.beforeMonitored===r.monitored||q&&(!same(r,q)||r.monitored!==q.monitored))throw Error("unavailable");lastReceipt=ref;lastState=r.state;const labels={"reserved":l("Réservé","Reserved"),"dispatching":l("En cours","Dispatching"),"reported":l("Rapporté par Radarr, pas encore vérifié","Reported by Radarr, not yet observed"),"outcome-unknown":l("Résultat inconnu, ne pas réessayer","Outcome unknown, do not retry"),"change-observed":l("Changement exact observé","Exact change observed"),"refused":l("Refusé avant envoi","Refused before dispatch")};receiptStatus.textContent=labels[r.state]+" · TMDB "+r.tmdbId+" · #"+r.nativeMovieId+" · "+textFlag(r.beforeMonitored)+" → "+textFlag(r.monitored)+" · "+l("Téléchargement non vérifié","Download not verified");}
  function validHistoryReceipt(r){
    return r&&uuid(r.operationId)&&r.source===item.id&&pos(r.nativeMovieId)&&pos(r.tmdbId)&&["web","mcp"].includes(r.channel)&&Number.isSafeInteger(r.createdAtMs)&&r.createdAtMs>0&&["reserved","dispatching","reported","outcome-unknown","change-observed","refused"].includes(r.state)&&typeof r.beforeMonitored==="boolean"&&typeof r.monitored==="boolean"&&r.beforeMonitored!==r.monitored&&r.searchRequested===false&&r.download==="not-verified";
  }
  async function previewUndo(ref,original){
    if(item.movieMonitoringEnabled!==true||!uuid(ref)||!validHistoryReceipt(original))return;
    clearProof();const ctl=start();if(!ctl)return;
    try{
      const r=await request("movie-monitoring-undo-prepare",{source:item.id,operationId:ref},ctl);
      if(!alive(ctl))return;
      if(r.state!=="movie-monitoring-undo-review"||r.undoOf!==ref||!same(r,original)||!uuid(r.proof)||r.proof===ref||r.expiresInMs!==120000||r.authorization!=="confirmation-required"||typeof r.title!=="string"||r.before!==original.monitored||r.after!==original.beforeMonitored||r.before===r.after||r.downloadCancellation!==false||r.searchRequested!==false||r.otherSettingsChanged!==false||r.futureAutomaticSearchPossible!==r.after||![null,true,false].includes(r.hasFile))throw Error("unavailable");
      nativeId.value=String(r.nativeMovieId);tmdbId.value=String(r.tmdbId);current=identity();batchEligible=false;mode.value=String(r.after);
      proof={ref:r.proof,query:{...current,monitored:r.after},undoOf:ref};deadline=performance.now()+r.expiresInMs;
      confirm.textContent=l("Confirmer l’annulation de cette surveillance","Confirm this monitoring reversal");
      status.textContent=l("Vérifie l’annulation : ","Review reversal: ")+r.title+" · TMDB "+r.tmdbId+" · #"+r.nativeMovieId+" · "+textFlag(r.before)+" → "+textFlag(r.after)+" · "+l("N’annule aucun téléchargement déjà initié.","Does not cancel a download already initiated.");
      expiry=setTimeout(()=>{clearProof();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);
      status.scrollIntoView({block:"nearest"});
    }catch{if(alive(ctl))status.textContent=l("Annulation indisponible : délai, droits, modification plus récente ou état discordant. Aucun envoi.","Reversal unavailable: time window, permission, newer change or conflicting state. No dispatch.");}finally{finish(ctl);}
  }
  async function loadHistory(before){
    clearProof();const ctl=start();if(!ctl)return;
    historyList.replaceChildren();nextHistory=null;historyStatus.textContent=l("Lecture de l’historique…","Reading history…");
    try{
      const r=await request("movie-monitoring-history",{source:item.id,limit:10,before},ctl);
      if(!alive(ctl))return;
      if(r.state!=="movie-monitoring-history"||r.source!==item.id||!Array.isArray(r.entries)||r.entries.length>10||new Set(r.entries.map(e=>e.receipt?.operationId)).size!==r.entries.length)throw Error("unavailable");
      for(const e of r.entries){
        if(!validHistoryReceipt(e.receipt)||typeof e.actor!=="string"||!e.actor||!(e.undoOf===null||uuid(e.undoOf))||!Array.isArray(e.events)||e.events.length<1||e.events.length>8||!e.events.every(v=>Number.isSafeInteger(v.observedAtMs)&&v.observedAtMs>0&&typeof v.state==="string"&&typeof v.reason==="string"))throw Error("unavailable");
        const v=e.receipt,li=document.createElement("li"),title=document.createElement("p"),events=document.createElement("p"),view=document.createElement("button"),undo=document.createElement("button");
        title.textContent=new Date(v.createdAtMs).toLocaleString(french?"fr-FR":"en-US")+" · TMDB "+v.tmdbId+" · #"+v.nativeMovieId+" · "+textFlag(v.beforeMonitored)+" → "+textFlag(v.monitored)+" · "+v.channel.toUpperCase()+" · "+l("Mon compte","My account")+" · "+v.state+(e.undoOf?" · "+l("Annulation liée","Linked reversal"):"");
        events.textContent=l("Étapes : ","Events: ")+e.events.map(k=>k.reason).join(" → ");
        view.type="button";view.textContent=l("Afficher ce reçu","Show this receipt");view.addEventListener("click",()=>{receiptId.value=v.operationId;void checkReceipt(false);});
        li.append(title,events,view);
        if(v.state==="change-observed"){undo.type="button";undo.dataset.undo="true";undo.textContent=l("Prévisualiser l’annulation","Preview reversal");undo.addEventListener("click",()=>void previewUndo(v.operationId,v));li.append(undo);}
        historyList.append(li);
      }
      const last=r.entries.at(-1)?.receipt;
      if(r.next!==null && (!last||r.next.createdAtMs!==last.createdAtMs||r.next.operationId!==last.operationId))throw Error("unavailable");
      nextHistory=r.next;historyStatus.textContent=r.entries.length?l("Historique propriétaire. Une annulation reste à vérifier.","Owner history. A reversal still requires verification."):l("Aucune opération enregistrée.","No recorded operation.");
    }catch{if(alive(ctl)){historyList.replaceChildren();nextHistory=null;historyStatus.textContent=l("Historique indisponible.","History unavailable.");}}finally{finish(ctl);}
  }
  history.addEventListener("click",()=>void loadHistory(null));historyNext.addEventListener("click",()=>{if(nextHistory)void loadHistory(nextHistory);});
  cancel.addEventListener("click",()=>{clearProof();sync();status.textContent=l("Revue annulée.","Review cancelled.");});
  confirm.addEventListener("click",async()=>{const q=selected();if(!proof||performance.now()>=deadline||!q||!same(proof.query,q)||proof.query.monitored!==q.monitored||item.movieMonitoringEnabled!==true){clearProof();sync();return;}const ref=proof.ref;clearProof();receiptId.value=ref;lastReceipt=ref;lastState=null;const ctl=start();if(!ctl)return;try{const r=await request("movie-monitoring-confirm",{source:item.id,proof:ref},ctl);if(!alive(ctl))return;if(r.state==="journal-result"&&r.result?.receipt)displayReceipt(r.result.receipt,ref,q);else receiptStatus.textContent=l("Résultat non confirmé. Relis le reçu, ne réessaie pas.","Outcome not confirmed. Read the receipt; do not retry.");current=null;historyList.replaceChildren();nextHistory=null;historyStatus.textContent=l("Relis l’historique pour voir la nouvelle action.","Refresh history to see the new action.");status.textContent=l("Relis le film avant une nouvelle modification.","Read the movie before another change.");}catch{if(alive(ctl))receiptStatus.textContent=l("Résultat inconnu. Relis le reçu, ne réessaie pas.","Outcome unknown. Read the receipt; do not retry.");}finally{finish(ctl);}});
  receiptId.addEventListener("input",()=>{lastReceipt=lastState=null;receiptStatus.textContent="";sync();});
  async function checkReceipt(reconciling){const ref=receiptId.value.trim();if(!uuid(ref)||reconciling&&(ref!==lastReceipt||!["reported","outcome-unknown"].includes(lastState)))return;const ctl=start();if(!ctl)return;try{const r=await request(reconciling?"movie-monitoring-reconcile":"movie-monitoring-receipt",{source:item.id,operationId:ref},ctl);if(!alive(ctl))return;if(r.state!=="movie-monitoring-receipt")throw Error("unavailable");displayReceipt(r.receipt,ref);}catch{if(alive(ctl))receiptStatus.textContent=l("Observation indisponible ou non concordante. Aucun nouvel envoi.","Observation unavailable or inconsistent. No new dispatch.");}finally{finish(ctl);}}
  read.addEventListener("click",()=>void checkReceipt(false));reconcile.addEventListener("click",()=>void checkReceipt(true));
  if(item.movieMonitoringEnabled!==true)status.textContent=l("Autorise d’abord la surveillance exacte des films sur cette source.","First grant exact movie monitoring access for this source.");
  sync();return {panel,reset,show(n,t){if(!pos(n)||!pos(t)||!row.isConnected||group.blocked())return;reset();nativeId.value=String(n);tmdbId.value=String(t);panel.open=true;sync();heading.focus();}};
}

function makeActiveEpisodeMonitoringPanel(row,item,group){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en;
  const panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),form=document.createElement("div"),status=document.createElement("p"),receiptStatus=document.createElement("p"),list=document.createElement("select"),special=document.createElement("input"),mode=document.createElement("select"),inspect=document.createElement("button"),review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),read=document.createElement("button"),reconcile=document.createElement("button"),seriesId=document.createElement("input"),tvdbId=document.createElement("input"),receiptId=document.createElement("input");
  const addToBatch=document.createElement("button");addToBatch.type="button";addToBatch.textContent=l("Ajouter les épisodes à la sélection groupée","Add episodes to batch selection");
  const history=document.createElement("button"),historyNext=document.createElement("button"),historyList=document.createElement("ul"),historyStatus=document.createElement("p"),historyTitle=document.createElement("h4");
  history.type=historyNext.type="button";history.textContent=l("Lire l’historique de surveillance des épisodes","Read episode monitoring history");historyNext.textContent=l("Page suivante de l’historique","Next history page");historyTitle.textContent=l("Historique des actions réelles","Actual action history");historyStatus.setAttribute("role","status");
  let nextHistory=null,undoReview=false;
  heading.textContent=l("Modifier la surveillance des épisodes Sonarr","Change Sonarr episode monitoring");
  hint.textContent=l("Série existante uniquement. Vérifie les identifiants puis sélectionne précisément les épisodes. Aucun suivi de série entière, changement des saisons/futures ni recherche explicite. La surveillance peut entraîner une récupération ultérieure par Sonarr.","Existing series only. Verify the identifiers, then select exact episodes. No whole-series activation, season/future changes or explicit search. Sonarr monitoring may later lead to acquisition.");
  const field=(fr,en,node)=>{const label=document.createElement("label");label.append(l(fr,en)," ",node);return label;};
  for(const node of [seriesId,tvdbId]){node.inputMode="numeric";node.maxLength=10;node.autocomplete="off";}
  receiptId.maxLength=36;receiptId.autocomplete="off";list.multiple=true;list.size=8;special.type="checkbox";
  mode.add(new Option(l("Ajouter à la surveillance","Add to monitoring"),"add-only"));mode.add(new Option(l("Retirer de la surveillance","Remove from monitoring"),"remove-only"));
  for(const node of [inspect,review,confirm,cancel,read,reconcile])node.type="button";
  inspect.textContent=l("Lire les épisodes existants","Read existing episodes");review.textContent=l("Préparer la modification exacte","Prepare exact monitoring change");confirm.textContent=l("Confirmer cette surveillance","Confirm this monitoring change");cancel.textContent=l("Annuler cette revue","Cancel this review");read.textContent=l("Relire le reçu de surveillance","Read monitoring receipt");reconcile.textContent=l("Vérifier l’état sans réessayer","Check outcome without retry");
  status.setAttribute("role","status");receiptStatus.setAttribute("role","status");
  form.append(field("Opération","Operation",mode),field("Autoriser la sélection des épisodes spéciaux S00","Allow selecting specials S00",special),field("Épisodes à modifier (100 maximum)","Episodes to change (100 maximum)",list),review,addToBatch,confirm,cancel);
  panel.append(heading,hint,field("Identifiant Sonarr de la série","Sonarr series ID",seriesId),field("Identifiant TVDB de la série","TVDB series ID",tvdbId),inspect,form,status,field("Identifiant du reçu de surveillance","Monitoring receipt ID",receiptId),read,reconcile,receiptStatus,historyTitle,history,historyStatus,historyList,historyNext);
  const pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const validPosition=e=>e&&Number.isSafeInteger(e.seasonNumber)&&e.seasonNumber>=0&&e.seasonNumber<=999&&Number.isSafeInteger(e.episodeNumber)&&e.episodeNumber>=0&&e.episodeNumber<=999999;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  let current=null,episodes=[],seriesMonitored=false,active=null,proof=null,deadline=0,expiry,lastReceipt=null,lastState=null;
  function identity(){const s=seriesId.value.trim(),t=tvdbId.value.trim();return /^[1-9][0-9]{0,9}$/.test(s)&&/^[1-9][0-9]{0,9}$/.test(t)&&pos(Number(s))&&pos(Number(t))?{source:item.id,seriesId:Number(s),tvdbId:Number(t)}:null;}
  function selected(){const ids=Array.from(list.selectedOptions,x=>Number(x.value));const picked=ids.map(i=>episodes[i]);if(!current||picked.length<1||picked.length>100||picked.some(x=>!x||x.seasonNumber===0&&!special.checked)||mode.value==="add-only"&&!seriesMonitored)return null;return {...current,operation:mode.value,includeSpecials:picked.some(x=>x.seasonNumber===0),positions:picked.map(x=>({seasonNumber:x.seasonNumber,episodeNumber:x.episodeNumber}))};}
  function clearProof(){proof=null;undoReview=false;clearTimeout(expiry);confirm.textContent=l("Confirmer cette surveillance","Confirm this monitoring change");}
  function sync(){const blocked=group.blocked(),busy=!!active,grant=item.episodeMonitoringEnabled===true;inspect.disabled=busy||blocked||!identity()||!grant;form.hidden=!current;list.disabled=mode.disabled=special.disabled=busy||blocked;review.disabled=busy||blocked||!grant||!selected();addToBatch.disabled=busy||blocked||!grant||!selected()||!activeEpisodeMonitoringBatch;confirm.hidden=cancel.hidden=!proof;confirm.disabled=busy||blocked||!proof;read.disabled=busy||blocked||!uuid(receiptId.value.trim());reconcile.hidden=!lastReceipt||receiptId.value.trim()!==lastReceipt||!["reported","outcome-unknown"].includes(lastState);reconcile.disabled=busy||blocked;history.disabled=busy||blocked;historyNext.hidden=!nextHistory;historyNext.disabled=busy||blocked;for(const btn of historyList.querySelectorAll("button"))btn.disabled=busy||blocked||(btn.dataset.undo==="true"&&!grant);}
  function reset(){active?.abort();active=null;clearProof();current=null;episodes=[];list.replaceChildren();special.checked=false;mode.value="add-only";status.textContent="";historyList.replaceChildren();historyStatus.textContent="";nextHistory=null;sync();}
  function start(){if(active||group.blocked()||!row.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&row.isConnected&&!group.blocked();
  function finish(ctl){if(active===ctl){active=null;sync();}}
  async function request(action,query,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,query})});if(!r.ok){if(r.status===401||r.status===403)group.sessionUnavailable();throw Error("unavailable");}return r.json();}
  function fillOptions(){list.replaceChildren();episodes.forEach((e,i)=>{const option=new Option("S"+String(e.seasonNumber).padStart(2,"0")+"E"+String(e.episodeNumber).padStart(2,"0")+" · "+(e.monitored?l("surveillé","monitored"):l("non surveillé","unmonitored"))+(e.hasFile?" · "+l("fichier présent","file present"):""),String(i));option.disabled=e.seasonNumber===0&&!special.checked;list.add(option);});}
  inspect.addEventListener("click",async()=>{const q=identity();if(!q||item.episodeMonitoringEnabled!==true)return;reset();const ctl=start();if(!ctl)return;status.textContent=l("Lecture vérifiée…","Verifying existing series…");try{const r=await request("episode-monitoring-inspect",q,ctl);if(!alive(ctl))return;if(r.state!=="episode-monitoring-inspection"||r.source!==q.source||r.seriesId!==q.seriesId||r.tvdbId!==q.tvdbId||typeof r.seriesMonitored!=="boolean"||r.searchRequested!==false||!Array.isArray(r.episodes)||r.episodes.length>1500||!r.episodes.every(e=>validPosition(e)&&typeof e.monitored==="boolean"&&typeof e.hasFile==="boolean")||new Set(r.episodes.map(e=>e.seasonNumber+":"+e.episodeNumber)).size!==r.episodes.length)throw Error("unavailable");current=q;episodes=r.episodes;seriesMonitored=r.seriesMonitored;fillOptions();status.textContent=episodes.length+" "+l("épisodes vérifiés.","verified episodes.")+(!seriesMonitored?" "+l("Série non surveillée : seul le retrait est possible.","Series not monitored: only removal is available."):"");}catch{if(alive(ctl))status.textContent=l("Série non vérifiée ou autorisation indisponible.","Series not verified or access unavailable.");}finally{finish(ctl);}});
  function changed(){clearProof();sync();}for(const node of [mode,list])node.addEventListener("change",changed);
  special.addEventListener("change",()=>{clearProof();for(const o of list.options){const e=episodes[Number(o.value)];if(e?.seasonNumber===0){o.disabled=!special.checked;if(o.disabled)o.selected=false;}}sync();});
  for(const node of [seriesId,tvdbId])node.addEventListener("input",reset);
  panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  addToBatch.addEventListener("click",()=>{const q=selected();if(!q||active||group.blocked()||item.episodeMonitoringEnabled!==true)return;clearProof();status.textContent=activeEpisodeMonitoringBatch?.add({...q,name:item.name})?l("Épisodes ajoutés au lot, aucun changement lancé.","Episodes added to batch, no change launched."):l("Sélection groupée indisponible, doublon ou pleine.","Batch selection unavailable, duplicate or full.");sync();});
  review.addEventListener("click",async()=>{const q=selected();if(!q||item.episodeMonitoringEnabled!==true)return;clearProof();const ctl=start();if(!ctl)return;try{const r=await request("episode-monitoring-prepare",q,ctl);if(!alive(ctl))return;if(r.source!==q.source||r.seriesId!==q.seriesId||r.tvdbId!==q.tvdbId||r.operation!==q.operation)throw Error("unavailable");if(r.state==="already-configured"){status.textContent=l("Déjà configuré, aucune requête d’écriture.","Already configured, no write.");return;}if(r.state!=="episode-monitoring-review"||r.authorization!=="confirmation-required"||!uuid(r.proof)||r.expiresInMs!==120000||r.includeSpecials!==q.includeSpecials||r.seriesActivationRequested!==false||r.seasonFlagsChanged!==false||r.futurePolicyChanged!==false||r.searchRequested!==false||!Array.isArray(r.episodes)||r.episodes.length!==q.positions.length||!r.episodes.every(e=>validPosition(e)&&typeof e.before==="boolean"&&e.after===(q.operation==="add-only")&&typeof e.hasFile==="boolean"&&q.positions.some(p=>p.seasonNumber===e.seasonNumber&&p.episodeNumber===e.episodeNumber))||new Set(r.episodes.map(e=>e.seasonNumber+":"+e.episodeNumber)).size!==r.episodes.length)throw Error("unavailable");proof=r.proof;deadline=performance.now()+r.expiresInMs;status.textContent=l("Vérifie avant confirmation : ","Review before confirming: ")+r.episodes.map(e=>"S"+String(e.seasonNumber).padStart(2,"0")+"E"+String(e.episodeNumber).padStart(2,"0")+" "+(e.before?l("suivi","monitored"):l("non suivi","not monitored"))+" → "+(e.after?l("suivi","monitored"):l("non suivi","not monitored"))).join(" · ");expiry=setTimeout(()=>{clearProof();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);}catch{if(alive(ctl))status.textContent=l("Revue indisponible, relis la série.","Review unavailable; read the series again.");}finally{finish(ctl);}});
  function displayReceipt(r,ref){if(!r||r.operationId!==ref||r.source!==item.id||!pos(r.seriesId)||!pos(r.tvdbId)||!["reserved","dispatching","reported","outcome-unknown","change-observed","refused"].includes(r.state)||r.searchRequested!==false||r.seriesActivationRequested!==false||!Array.isArray(r.targets)||!r.targets.every(validPosition)||!Array.isArray(r.changedIds)||!r.changedIds.every(pos))throw Error("unavailable");lastReceipt=ref;lastState=r.state;const labels={"reserved":l("Réservé","Reserved"),"dispatching":l("En cours","Dispatching"),"reported":l("Rapporté par Sonarr, pas encore vérifié","Reported by Sonarr, not yet observed"),"outcome-unknown":l("Résultat inconnu, ne pas réessayer","Outcome unknown, do not retry"),"change-observed":l("Changement exact observé","Exact change observed"),"refused":l("Refusé avant envoi","Refused before dispatch")};receiptStatus.textContent=labels[r.state]+" · "+r.changedIds.length+" "+l("épisode(s)","episode(s)");}
  const labelPosition=e=>"S"+String(e.seasonNumber).padStart(2,"0")+"E"+String(e.episodeNumber).padStart(2,"0");
  function changedTargets(r){
    if(!r||!uuid(r.operationId)||r.source!==item.id||!pos(r.seriesId)||!pos(r.tvdbId)||!["add-only","remove-only"].includes(r.operation)||!Array.isArray(r.targets)||!r.targets.every(t=>validPosition(t)&&pos(t.id))||!Array.isArray(r.changedIds)||!r.changedIds.length||!r.changedIds.every(pos)||new Set(r.changedIds).size!==r.changedIds.length||r.searchRequested!==false||r.seriesActivationRequested!==false)return null;
    const picked=r.targets.filter(t=>r.changedIds.includes(t.id));
    return picked.length===r.changedIds.length?picked:null;
  }
  async function previewUndo(ref,original){
    const picked=changedTargets(original);if(item.episodeMonitoringEnabled!==true||!uuid(ref)||!picked)return;
    clearProof();const ctl=start();if(!ctl)return;
    try{
      const r=await request("episode-monitoring-undo-prepare",{source:item.id,operationId:ref},ctl);
      if(!alive(ctl))return;
      const inverse=original.operation==="add-only"?"remove-only":"add-only";
      if(r.state!=="episode-monitoring-undo-review"||r.undoOf!==ref||r.source!==item.id||r.seriesId!==original.seriesId||r.tvdbId!==original.tvdbId||r.operation!==inverse||!uuid(r.proof)||r.proof===ref||r.expiresInMs!==120000||r.authorization!=="confirmation-required"||r.downloadCancellation!==false||r.searchRequested!==false||r.seriesActivationRequested!==false||r.seasonFlagsChanged!==false||r.futurePolicyChanged!==false||!Array.isArray(r.episodes)||r.episodes.length!==picked.length||r.includeSpecials!==picked.some(t=>t.seasonNumber===0)||new Set(r.episodes.map(labelPosition)).size!==picked.length||!r.episodes.every(e=>validPosition(e)&&picked.some(t=>t.seasonNumber===e.seasonNumber&&t.episodeNumber===e.episodeNumber)&&e.before===(original.operation==="add-only")&&e.after===!e.before&&typeof e.hasFile==="boolean"))throw Error("unavailable");
      seriesId.value=String(r.seriesId);tvdbId.value=String(r.tvdbId);current=identity();episodes=[];list.replaceChildren();mode.value=inverse;special.checked=r.includeSpecials;
      proof=r.proof;undoReview=true;deadline=performance.now()+r.expiresInMs;
      confirm.textContent=l("Confirmer l’annulation de cette surveillance","Confirm this episode reversal");
      status.textContent=l("Vérifie l’annulation : ","Review reversal: ")+r.episodes.map(e=>labelPosition(e)+" "+(e.before?l("suivi","monitored"):l("non suivi","not monitored"))+" → "+(e.after?l("suivi","monitored"):l("non suivi","not monitored"))).join(" · ")+" · "+l("N’annule aucun téléchargement déjà initié.","Does not cancel a download already initiated.");
      expiry=setTimeout(()=>{clearProof();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);
    }catch{if(alive(ctl))status.textContent=l("Annulation indisponible : délai, droits, modification plus récente ou état discordant. Aucun envoi.","Reversal unavailable: time window, permission, newer change or conflicting state. No dispatch.");}finally{finish(ctl);}
  }
  async function loadHistory(before){
    clearProof();const ctl=start();if(!ctl)return;
    historyList.replaceChildren();nextHistory=null;historyStatus.textContent=l("Lecture de l’historique…","Reading history…");
    try{
      const r=await request("episode-monitoring-history",{source:item.id,limit:10,before},ctl);
      if(!alive(ctl))return;
      if(r.state!=="episode-monitoring-history"||r.source!==item.id||!Array.isArray(r.entries)||r.entries.length>10||new Set(r.entries.map(e=>e.receipt?.operationId)).size!==r.entries.length)throw Error("unavailable");
      for(const e of r.entries){
        const v=e.receipt,picked=changedTargets(v);
        if(!picked||!["web","mcp"].includes(e.channel)||typeof e.actor!=="string"||!e.actor||!(e.undoOf===null||uuid(e.undoOf))||!Number.isSafeInteger(v.createdAtMs)||v.createdAtMs<=0||!["reserved","dispatching","reported","outcome-unknown","change-observed","refused"].includes(v.state)||!Array.isArray(e.events)||e.events.length<1||e.events.length>8||!e.events.every(k=>Number.isSafeInteger(k.observedAtMs)&&k.observedAtMs>0&&typeof k.state==="string"&&typeof k.reason==="string"))throw Error("unavailable");
        const li=document.createElement("li"),title=document.createElement("p"),events=document.createElement("p"),view=document.createElement("button"),undo=document.createElement("button");
        title.textContent=new Date(v.createdAtMs).toLocaleString(french?"fr-FR":"en-US")+" · TVDB "+v.tvdbId+" · #"+v.seriesId+" · "+picked.map(labelPosition).join(", ")+" · "+(v.operation==="add-only"?l("non suivi → suivi","not monitored → monitored"):l("suivi → non suivi","monitored → not monitored"))+" · "+e.channel.toUpperCase()+" · "+l("Mon compte","My account")+" · "+v.state+(e.undoOf?" · "+l("Annulation liée","Linked reversal"):"");
        events.textContent=l("Étapes : ","Events: ")+e.events.map(k=>k.reason).join(" → ");
        view.type="button";view.textContent=l("Afficher ce reçu","Show this receipt");view.addEventListener("click",()=>{receiptId.value=v.operationId;void checkReceipt(false);});li.append(title,events,view);
        if(v.state==="change-observed"){undo.type="button";undo.dataset.undo="true";undo.textContent=l("Prévisualiser l’annulation","Preview reversal");undo.addEventListener("click",()=>void previewUndo(v.operationId,v));li.append(undo);}
        historyList.append(li);
      }
      const last=r.entries.at(-1)?.receipt;
      if(r.next!==null && (!last||r.next.createdAtMs!==last.createdAtMs||r.next.operationId!==last.operationId))throw Error("unavailable");
      nextHistory=r.next;historyStatus.textContent=r.entries.length?l("Historique propriétaire. Une annulation reste à vérifier.","Owner history. A reversal still requires verification."):l("Aucune opération enregistrée.","No recorded operation.");
    }catch{if(alive(ctl)){historyList.replaceChildren();nextHistory=null;historyStatus.textContent=l("Historique indisponible.","History unavailable.");}}finally{finish(ctl);}
  }
  history.addEventListener("click",()=>void loadHistory(null));historyNext.addEventListener("click",()=>{if(nextHistory)void loadHistory(nextHistory);});
  cancel.addEventListener("click",()=>{clearProof();sync();status.textContent=l("Revue annulée.","Review cancelled.");});
  confirm.addEventListener("click",async()=>{if(!proof||performance.now()>=deadline||(!undoReview&&!selected())||item.episodeMonitoringEnabled!==true){clearProof();sync();return;}const ref=proof,isUndo=undoReview;clearProof();receiptId.value=ref;lastReceipt=ref;lastState=null;const ctl=start();if(!ctl)return;try{const r=await request(isUndo?"episode-monitoring-undo-confirm":"episode-monitoring-confirm",{source:item.id,proof:ref},ctl);if(!alive(ctl))return;if(r.state==="journal-result"&&r.result?.receipt)displayReceipt(r.result.receipt,ref);else receiptStatus.textContent=l("Résultat non confirmé. Relis le reçu, ne réessaie pas.","Outcome not confirmed. Read the receipt; do not retry.");current=null;list.replaceChildren();historyList.replaceChildren();nextHistory=null;historyStatus.textContent=l("Relis l’historique pour voir la nouvelle action.","Refresh history to see the new action.");status.textContent=l("Relis la série avant une nouvelle modification.","Read the series before another change.");}catch{if(alive(ctl))receiptStatus.textContent=l("Résultat inconnu. Relis le reçu, ne réessaie pas.","Outcome unknown. Read the receipt; do not retry.");}finally{finish(ctl);}});
  receiptId.addEventListener("input",()=>{lastReceipt=lastState=null;receiptStatus.textContent="";sync();});
  async function checkReceipt(reconciling){const ref=receiptId.value.trim();if(!uuid(ref)||reconciling&&(ref!==lastReceipt||!["reported","outcome-unknown"].includes(lastState)))return;const ctl=start();if(!ctl)return;try{const r=await request(reconciling?"episode-monitoring-reconcile":"episode-monitoring-receipt",{source:item.id,operationId:ref},ctl);if(!alive(ctl))return;if(r.state!=="episode-monitoring-receipt")throw Error("unavailable");displayReceipt(r.receipt,ref);}catch{if(alive(ctl))receiptStatus.textContent=l("Observation indisponible ou non concordante. Aucun nouvel envoi.","Observation unavailable or inconsistent. No new dispatch.");}finally{finish(ctl);}}
  read.addEventListener("click",()=>void checkReceipt(false));reconcile.addEventListener("click",()=>void checkReceipt(true));
  if(item.episodeMonitoringEnabled!==true)status.textContent=l("Autorise d’abord la surveillance exacte sur cette source.","First grant exact episode monitoring access for this source.");
  sync();return {panel,reset,show(s,t){if(!pos(s)||!pos(t)||!row.isConnected||group.blocked())return;reset();seriesId.value=String(s);tvdbId.value=String(t);panel.open=true;sync();heading.focus();}};
}

function makeActiveEpisodeModePanel(row,item,group){
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en;
  const panel=document.createElement("details"),heading=document.createElement("summary"),hint=document.createElement("p"),form=document.createElement("div"),status=document.createElement("p"),changes=document.createElement("ul"),receipts=document.createElement("ul");
  panel.dataset.episodeMode="true";
  heading.textContent=l("Appliquer un mode de surveillance Sonarr","Apply Sonarr episode monitoring mode");
  hint.textContent=l("Épisodes existants uniquement. Le remplacement retire puis ajoute en deux commandes non atomiques. Aucun changement de série, de saison, de politique future ou recherche explicite. Sonarr peut récupérer des épisodes ultérieurement.","Existing episodes only. Replacement removes then adds in two non-atomic commands. No series, season, future policy changes or explicit search. Sonarr may acquire episodes later.");
  const series=document.createElement("input"),tvdb=document.createElement("input"),mode=document.createElement("select"),strategy=document.createElement("select"),special=document.createElement("input"),undated=document.createElement("input"),recent=document.createElement("input"),custom=document.createElement("input");
  for(const node of [series,tvdb]){node.inputMode="numeric";node.maxLength=10;node.autocomplete="off";}
  mode.setAttribute("aria-label",l("Mode","Mode"));strategy.setAttribute("aria-label",l("Stratégie","Strategy"));
  special.type=undated.type="checkbox";recent.type="number";recent.min="1";recent.max="128";recent.value="2";custom.placeholder="S01E01, S02E03";custom.maxLength=1600;
  for(const [text,value] of [[l("Tous les épisodes","All episodes"),"all"],[l("Fichiers manquants","Missing files"),"missing-file"],[l("Fichiers présents","Existing files"),"existing-file"],[l("Épisodes futurs","Future episodes"),"future"],[l("Pilote","Pilot"),"pilot"],[l("Saison courante (diffusée)","Current aired season"),"current-season"],[l("Dernière saison connue","Latest known season"),"latest-season"],[l("Saisons récentes","Recent seasons"),"recent-seasons"],[l("Sélection personnalisée","Custom selection"),"custom"],[l("Aucun épisode","No episodes"),"none"]])mode.add(new Option(text,value));
  strategy.add(new Option(l("Ajouter, sans retirer","Add without removing"),"additive"));strategy.add(new Option(l("Remplacer la surveillance","Replace monitoring"),"replacement"));
  const label=(fr,en,node)=>{const a=document.createElement("label");a.append(l(fr,en)+" ",node);return a;};
  const u=label("Inclure aussi les épisodes sans date de diffusion","Include episodes without an air date",undated),n=label("Nombre de saisons récentes","Recent season count",recent),c=label("Positions séparées par une virgule (S01E01)","Comma-separated positions (S01E01)",custom);
  const review=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button");
  for(const b of [review,confirm,cancel])b.type="button";
  review.textContent=l("Préparer la revue du mode","Review monitoring mode");confirm.textContent=l("Confirmer cette modification du mode","Confirm this mode change");cancel.textContent=l("Annuler la revue du mode","Cancel mode review");
  status.setAttribute("role","status");changes.dataset.modeChanges="true";receipts.dataset.modeReceipts="true";
  form.append(label("Identifiant Sonarr de la série","Sonarr series ID",series),label("Identifiant TVDB de la série","TVDB series ID",tvdb),label("Mode","Mode",mode),label("Stratégie","Strategy",strategy),label("Inclure les épisodes spéciaux S00","Include specials S00",special),u,n,c,review,confirm,cancel);
  panel.append(heading,hint,form,status,changes,receipts);
  let active=null,proof=null,deadline=0,expiry;
  const pos=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  const digest=v=>typeof v==="string"&&/^[0-9a-f]{64}$/.test(v);
  const validPosition=e=>e&&Number.isSafeInteger(e.seasonNumber)&&e.seasonNumber>=0&&e.seasonNumber<=999&&Number.isSafeInteger(e.episodeNumber)&&e.episodeNumber>=0&&e.episodeNumber<=999999;
  const key=e=>e.seasonNumber+":"+e.episodeNumber;
  const position=e=>"S"+String(e.seasonNumber).padStart(2,"0")+"E"+String(e.episodeNumber).padStart(2,"0");
  const flag=v=>v?l("suivi","monitored"):l("non suivi","not monitored");
  const op=v=>v==="add-only"?l("Ajout","Add"):l("Retrait","Remove");
  function query(){const s=series.value.trim(),t=tvdb.value.trim();if(!/^[1-9][0-9]{0,9}$/.test(s)||!/^[1-9][0-9]{0,9}$/.test(t)||!pos(Number(s))||!pos(Number(t)))return null;const m={kind:mode.value};if(m.kind==="future")m.includeUndated=undated.checked;else if(m.kind==="recent-seasons"){m.count=Number(recent.value);if(!Number.isInteger(m.count)||m.count<1||m.count>128)return null;}else if(m.kind==="custom"){const parts=custom.value.trim().split(/[,; ]+/);if(parts.length<1||parts.length>100)return null;m.positions=parts.map(p=>{const match=/^S([0-9]{1,3})E([0-9]{1,6})$/i.exec(p);return match?{seasonNumber:Number(match[1]),episodeNumber:Number(match[2])}:null;});if(!m.positions.every(p=>validPosition(p)&&(special.checked||p.seasonNumber!==0))||new Set(m.positions.map(key)).size!==m.positions.length)return null;}return {source:item.id,seriesId:Number(s),tvdbId:Number(t),strategy:strategy.value,includeSpecials:special.checked,mode:m};}
  function clearProof(){proof=null;clearTimeout(expiry);}
  function sync(){const blocked=group.blocked(),busy=!!active,grant=item.episodeMonitoringEnabled===true;u.hidden=mode.value!=="future";n.hidden=mode.value!=="recent-seasons";c.hidden=mode.value!=="custom";for(const e of [series,tvdb,mode,strategy,special,undated,recent,custom])e.disabled=blocked||busy;review.disabled=blocked||busy||!grant||!query();confirm.hidden=cancel.hidden=!proof;confirm.disabled=cancel.disabled=blocked||busy||!grant||!proof;for(const b of receipts.querySelectorAll("button"))b.disabled=busy||blocked;}
  function reset(){active?.abort();active=null;clearProof();changes.replaceChildren();receipts.replaceChildren();status.textContent="";sync();}
  function start(){if(active||group.blocked()||!row.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&row.isConnected&&!group.blocked();
  function finish(ctl){if(active===ctl){active=null;sync();}}
  async function request(action,q,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,query:q})});if(!r.ok){if(r.status===401||r.status===403)group.sessionUnavailable();throw Error("unavailable");}return r.json();}
  function changed(){clearProof();changes.replaceChildren();status.textContent=l("Prépare une nouvelle revue.","Prepare a new review.");sync();}
  for(const el of [series,tvdb,recent,custom])el.addEventListener("input",changed);
  for(const el of [mode,strategy,special,undated])el.addEventListener("change",changed);
  panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  const summaryOK=s=>s&&["configured","eligible","selected","additions","removals","untouchedSpecials","eligibleUndated"].every(k=>Number.isInteger(s[k])&&s[k]>=0&&s[k]<=1500)&&typeof s.seriesMonitored==="boolean";
  const same=(r,q)=>r.source===q.source&&r.seriesId===q.seriesId&&r.tvdbId===q.tvdbId&&r.strategy===q.strategy&&r.includeSpecials===q.includeSpecials&&JSON.stringify(r.mode)===JSON.stringify(q.mode);
  function showSteps(steps,outcomes,q){receipts.replaceChildren();for(const step of steps){const li=document.createElement("li"),title=document.createElement("span"),note=document.createElement("span"),read=document.createElement("button"),reconcile=document.createElement("button");read.type=reconcile.type="button";read.textContent=l("Relire le reçu","Read receipt");reconcile.textContent=l("Vérifier sans réessayer","Reconcile without retry");reconcile.hidden=true;const outcome=outcomes?.find(x=>x.operationId===step.operationId)?.outcome;title.textContent=op(step.operation)+" · "+step.count+" "+l("épisode(s)","episode(s)")+" · "+step.operationId+" · "+(outcome?({"not-submitted":l("Non envoyé","Not submitted"),"not-attempted":l("Non tenté","Not attempted"),"needs-reconciliation":l("À vérifier","Needs reconciliation"),"change-observed":l("Observé","Observed")}[outcome]||outcome):l("Identifiant prévu","Planned receipt ID"));note.setAttribute("role","status");let last=null;const check=async(reconciling)=>{if(reconciling&&!["reported","outcome-unknown"].includes(last))return;const ctl=start();if(!ctl)return;try{const r=await request(reconciling?"episode-monitoring-reconcile":"episode-monitoring-receipt",{source:item.id,operationId:step.operationId},ctl);if(!alive(ctl))return;const v=r.receipt;if(r.state!=="episode-monitoring-receipt"||!v||v.source!==item.id||v.seriesId!==q.seriesId||v.tvdbId!==q.tvdbId||v.operation!==step.operation||v.operationId!==step.operationId||!["reserved","dispatching","reported","outcome-unknown","change-observed","refused"].includes(v.state)||v.searchRequested!==false||v.seriesActivationRequested!==false||!Array.isArray(v.changedIds)||v.changedIds.length!==step.count)throw Error("unavailable");last=v.state;note.textContent=({"reserved":l("Réservé","Reserved"),"dispatching":l("En cours","Dispatching"),"reported":l("Rapporté, non vérifié","Reported, not verified"),"outcome-unknown":l("Inconnu","Unknown"),"change-observed":l("Changement observé","Change observed"),"refused":l("Refusé","Refused")})[last];reconcile.hidden=!["reported","outcome-unknown"].includes(last);}catch{if(alive(ctl)){note.textContent=l("Reçu non visible : aucune preuve d’absence. Ne réessaie pas le lot.","Receipt not visible: absence is not established. Do not retry the group.");reconcile.hidden=true;}}finally{finish(ctl);}};read.addEventListener("click",()=>void check(false));reconcile.addEventListener("click",()=>void check(true));li.append(title," ",read," ",reconcile," ",note);receipts.append(li);}}
  review.addEventListener("click",async()=>{const q=query();if(!q||item.episodeMonitoringEnabled!==true)return;clearProof();changes.replaceChildren();receipts.replaceChildren();const ctl=start();if(!ctl)return;status.textContent=l("Revue exacte en cours…","Preparing exact review…");try{const r=await request("episode-mode-prepare",q,ctl);if(!alive(ctl))return;if(!same(r,q)||!summaryOK(r.summary)||!Number.isInteger(r.asOfMs)||r.asOfMs<=0)throw Error("unavailable");const s=r.summary;status.textContent=s.selected+" "+l("sélectionnés","selected")+" · +"+s.additions+" / −"+s.removals+" · "+s.untouchedSpecials+" "+l("spéciaux exclus","specials excluded")+(["future","current-season"].includes(q.mode.kind)?" · "+new Date(r.asOfMs).toISOString():"");if(r.state==="already-configured"){status.textContent+=" · "+l("Déjà configuré, aucun envoi.","Already configured; no dispatch.");return;}if(r.state==="series-disabled"){status.textContent+=" · "+l("Série désactivée : ajout interdit.","Series disabled: addition blocked.");return;}if(r.state==="too-many-changes"){status.textContent+=" · "+l("Plus de 100 changements : réduire la sélection.","More than 100 changes: narrow the selection.");return;}
  if(r.state!=="episode-mode-review"||!uuid(r.reviewId)||!digest(r.planDigest)||r.expiresInMs!==120000||r.authorization!=="confirmation-required"||r.atomic!==false||["searchRequested","seriesActivationRequested","seasonFlagsChanged","futurePolicyChanged","fileMoveRequested","downloadCancellation"].some(k=>r[k]!==false)||!Array.isArray(r.changes)||r.changes.length<1||r.changes.length>100||!r.changes.every(e=>validPosition(e)&&typeof e.hasFile==="boolean"&&typeof e.before==="boolean"&&typeof e.after==="boolean"&&e.before!==e.after&&(q.includeSpecials||e.seasonNumber!==0)&&e.beforeEffective===(e.before&&s.seriesMonitored)&&e.afterEffective===(e.after&&s.seriesMonitored))||new Set(r.changes.map(key)).size!==r.changes.length||r.changes.filter(e=>e.after).length!==s.additions||r.changes.filter(e=>!e.after).length!==s.removals||!Array.isArray(r.steps)||r.steps.length!==Number(s.additions>0)+Number(s.removals>0)||!r.steps.every((x,i)=>uuid(x.operationId)&&x.operation===(s.removals>0&&i===0?"remove-only":"add-only")&&x.count===(x.operation==="remove-only"?s.removals:s.additions))||new Set(r.steps.map(x=>x.operationId)).size!==r.steps.length)throw Error("unavailable");
  for(const e of r.changes){const li=document.createElement("li");li.textContent=position(e)+" · "+flag(e.before)+" → "+flag(e.after)+(e.hasFile?" · "+l("fichier présent","file present"):"")+(s.seriesMonitored?"":" · "+l("série désactivée","series disabled"));changes.append(li);}status.textContent+=" · "+l("Vérifie tous les changements puis confirme. Deux commandes possibles, non atomiques.","Review every change, then confirm. Up to two non-atomic commands.");proof={query:q,reviewId:r.reviewId,planDigest:r.planDigest,steps:r.steps};deadline=performance.now()+r.expiresInMs;showSteps(r.steps,null,q);expiry=setTimeout(()=>{clearProof();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);
  }catch{if(alive(ctl))status.textContent=l("Revue indisponible. Aucun envoi.","Review unavailable. No dispatch.");}finally{finish(ctl);}});
  cancel.addEventListener("click",async()=>{const p=proof;if(!p)return;clearProof();const ctl=start();if(!ctl)return;try{await request("episode-mode-cancel",{source:item.id,reviewId:p.reviewId,planDigest:p.planDigest},ctl);if(alive(ctl))status.textContent=l("Revue annulée localement. Aucun envoi.","Review cancelled locally. No dispatch.");}catch{if(alive(ctl))status.textContent=l("Revue abandonnée. Aucun envoi.","Review abandoned. No dispatch.");}finally{finish(ctl);}});
  confirm.addEventListener("click",async()=>{const p=proof,q=query();if(!p||!q||JSON.stringify(q)!==JSON.stringify(p.query)||performance.now()>=deadline||item.episodeMonitoringEnabled!==true){clearProof();sync();return;}clearProof();const ctl=start();if(!ctl)return;status.textContent=l("Confirmation en cours. Ne réessaie pas.","Confirmation in progress. Do not retry.");try{const r=await request("episode-mode-confirm",{source:item.id,reviewId:p.reviewId,planDigest:p.planDigest,confirmedByUser:true},ctl);if(!alive(ctl))return;if(r.state==="not-submitted"){status.textContent=l("Non soumis. Une nouvelle revue est nécessaire.","Not submitted. A new review is required.");return;}if(r.state!=="mode-execution"||r.source!==item.id||r.seriesId!==q.seriesId||r.tvdbId!==q.tvdbId||r.reviewId!==p.reviewId||r.planDigest!==p.planDigest||r.atomic!==false||r.searchRequested!==false||!["matched","changed-or-unavailable","not-complete"].includes(r.finalObservation)||!Array.isArray(r.steps)||r.steps.length!==p.steps.length||!r.steps.every((x,i)=>x.operationId===p.steps[i].operationId&&x.operation===p.steps[i].operation&&["not-attempted","not-submitted","needs-reconciliation","change-observed"].includes(x.outcome)))throw Error("unavailable");showSteps(p.steps,r.steps,q);status.textContent=r.finalObservation==="matched"?l("Changements exacts observés. Aucun nouvel envoi.","Exact changes observed. No additional dispatch."):l("Résultat partiel ou contexte changé. Relis les reçus, ne réessaie pas le lot.","Partial result or changed context. Read the receipts; do not retry the group.");}catch{if(alive(ctl))status.textContent=l("Résultat inconnu. Relis les reçus prévus, ne réessaie pas.","Outcome unknown. Read the planned receipts; do not retry.");}finally{finish(ctl);}});
  if(item.episodeMonitoringEnabled!==true)status.textContent=l("Autorise d’abord la surveillance exacte sur cette source.","First grant exact episode monitoring access for this source.");
  sync();return {panel,reset,show(s,t){if(!pos(s)||!pos(t)||!row.isConnected||group.blocked())return;reset();series.value=String(s);tvdb.value=String(t);sync();}};
}

// Only these existing checked review routes can be adapted to a live source.
// They share the original panel logic; there is no draft fallback.
function activeReviewFetch(item, onDenied) {
  const routes=new Map([
    ["${privateWebWantedPath}","wanted"],["${privateWebQualityProfilesPath}","quality"],["/local/private-monitoring-summary","monitoring-summary"],
    ["${privateWebQueuePath}","queue"],["${privateWebHistoryPath}","history"],["/local/private-download-diagnostics","download-diagnostics"],
    ["${privateWebMediaEvidencePath}","media-evidence"],["/local/private-media-diagnostics","media-diagnostics"],["${privateWebReleaseSearchPath}","releases"],
    ["${privateWebRadarrPagePath}","radarr-page"],["/local/private-radarr-collections","radarr-collections"],["${privateWebRadarrLookupPath}","radarr-lookup"],["${privateWebSonarrLookupPath}","sonarr-lookup"],["/local/private-sonarr-series-preparation","sonarr-prepare-addition"],["${privateWebRadarrPreparePath}","radarr-prepare-addition"],
  ]);
  return async (path, options)=>{
    const review=routes.get(path),query=JSON.parse(options.body);
    if(!review||query.source!==item.id||options.method!=="POST")throw Error("unavailable");
    const response=await fetch("${activeArrReviewPath}",{...options,body:JSON.stringify({action:"review",draftId:item.id,review,query})});
    if(response.status===404)onDenied();
    return response;
  };
}
function makeActiveSeriesPolicyPanel(row,item,group){
  const l=(fr,en)=>fixtureLocale()==="fr"?fr:en,el=tag=>document.createElement(tag),panel=el("section"),title=el("h3"),ids=el("div"),nativeId=el("input"),tvdb=el("input"),inspect=el("button"),form=el("div"),mode=el("select"),review=el("button"),confirm=el("button"),cancel=el("button"),status=el("p"),receiptId=el("input"),read=el("button"),reconcile=el("button"),receiptStatus=el("p"),history=el("button"),historyNext=el("button"),historyList=el("ol"),historyStatus=el("p");
  title.textContent=l("Politique de suivi de la série","Series monitoring policy");panel.setAttribute("aria-label",title.textContent);panel.className="arr-panel";
  function label(input,text){const wrap=el("label");wrap.append(text,input);return wrap;}
  for(const field of [nativeId,tvdb]){field.type="number";field.min="1";field.max="2147483647";field.step="1";}
  ids.append(label(nativeId,l("Identifiant Sonarr","Sonarr ID")),label(tvdb,l("Identifiant TVDB","TVDB ID")));
  function button(b,fr,en){b.type="button";b.textContent=l(fr,en);}
  button(inspect,"Lire la politique de suivi","Read monitoring policy");button(review,"Préparer la modification de politique","Review policy change");button(confirm,"Confirmer cette politique","Confirm this policy change");button(cancel,"Annuler la revue de politique","Cancel policy review");button(read,"Lire le reçu de politique","Read policy receipt");button(reconcile,"Réconcilier le reçu de politique","Reconcile policy receipt");button(history,"Historique de politique","Policy history");button(historyNext,"Politique : page suivante","Policy: next page");
  for(const [value,fr,en] of [["series-on","Activer le suivi global","Enable global monitoring"],["series-off","Désactiver le suivi global","Disable global monitoring"],["future-all","Suivre les futures saisons","Monitor future seasons"],["future-none","Ne pas suivre les futures saisons","Do not monitor future seasons"]])mode.add(new Option(l(fr,en),value));
  mode.setAttribute("aria-label",l("Modification exacte de politique","Exact policy change"));receiptId.setAttribute("aria-label",l("Identifiant du reçu de politique","Policy receipt ID"));receiptId.type="text";
  for(const e of [status,receiptStatus,historyStatus])e.setAttribute("role","status");
  const explanation=el("p");explanation.textContent=l("Le suivi global ne change pas les drapeaux individuels. La politique future n’active pas la série. Aucun déplacement de fichiers ni recherche explicite ; Sonarr peut acquérir du contenu ultérieurement.","Global monitoring does not change individual flags. Future policy does not activate the series. No file move or explicit search; Sonarr may acquire content later.");
  form.append(mode,review,confirm,cancel);panel.append(title,explanation,ids,inspect,form,status,receiptId,read,reconcile,receiptStatus,history,historyStatus,historyList,historyNext);
  let current=null,proof=null,undo=false,expiry=0,deadline=0,active=null,lastReceipt=null,next=null;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v),int=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647,grant=()=>item.seriesMonitoringPolicyEnabled===true;
  const identity=()=>{const seriesId=Number(nativeId.value),tvdbId=Number(tvdb.value);return int(seriesId)&&int(tvdbId)?{source:item.id,seriesId,tvdbId}:null;};
  const change=()=>mode.value.startsWith("series-")?{kind:"series",monitored:mode.value==="series-on"}:{kind:"future-seasons",monitorNewItems:mode.value==="future-all"?"all":"none"};
  const same=(a,b)=>a&&b&&a.kind===b.kind&&(a.kind==="series"?a.monitored===b.monitored:a.monitorNewItems===b.monitorNewItems);
  const flags=f=>f&&typeof f.seriesMonitored==="boolean"&&["all","none"].includes(f.monitorNewItems)&&[f.configuredEpisodes,f.effectiveEpisodes,f.configuredSeasons,f.totalEpisodes].every(x=>Number.isSafeInteger(x)&&x>=0)&&f.configuredEpisodes<=f.totalEpisodes&&f.effectiveEpisodes===(f.seriesMonitored?f.configuredEpisodes:0);
  const bool=x=>x?l("oui","yes"):l("non","no");
  const describe=f=>l("Suivi global : ","Global monitoring: ")+bool(f.seriesMonitored)+" · "+l("Futures saisons : ","Future seasons: ")+(f.monitorNewItems==="all"?l("toutes","all"):l("aucune","none"))+" · "+l("Épisodes configurés/effectifs : ","Configured/effective episodes: ")+f.configuredEpisodes+"/"+f.effectiveEpisodes+" ("+f.totalEpisodes+") · "+l("Saisons configurées : ","Configured seasons: ")+f.configuredSeasons;
  function clearProof(){proof=null;undo=false;clearTimeout(expiry);button(confirm,"Confirmer cette politique","Confirm this policy change");}
  function sync(){const blocked=!!active||group.blocked();nativeId.disabled=tvdb.disabled=mode.disabled=blocked;inspect.disabled=blocked||!identity()||!grant();form.hidden=!current&&!proof;mode.hidden=review.hidden=!current;review.disabled=blocked||!grant()||!current;confirm.hidden=cancel.hidden=!proof;confirm.disabled=cancel.disabled=blocked||!proof;read.disabled=blocked||!uuid(receiptId.value.trim());reconcile.hidden=!lastReceipt||lastReceipt.operationId!==receiptId.value.trim()||!["reported","outcome-unknown"].includes(lastReceipt.state);reconcile.disabled=blocked;history.disabled=blocked;historyNext.hidden=!next;historyNext.disabled=blocked;for(const b of historyList.querySelectorAll("button"))b.disabled=blocked||b.dataset.undo==="true"&&!grant();}
  function reset(){active?.abort();active=null;clearProof();current=null;lastReceipt=null;next=null;historyList.replaceChildren();status.textContent=receiptStatus.textContent=historyStatus.textContent="";sync();}
  function start(){if(active||group.blocked()||!row.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&row.isConnected&&!group.blocked();
  function finish(ctl){if(active===ctl){active=null;sync();}}
  async function request(action,query,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,query})});if(!r.ok){if(r.status===401||r.status===403)group.sessionUnavailable();throw Error("unavailable");}return r.json();}
  for(const e of [nativeId,tvdb])e.addEventListener("input",()=>{clearProof();current=null;status.textContent="";sync();});mode.addEventListener("change",()=>{clearProof();status.textContent="";sync();});receiptId.addEventListener("input",()=>{lastReceipt=null;receiptStatus.textContent="";sync();});cancel.addEventListener("click",()=>{clearProof();status.textContent=l("Revue annulée.","Review cancelled.");sync();});
  inspect.addEventListener("click",async()=>{const q=identity();if(!q||!grant())return;clearProof();current=null;const ctl=start();if(!ctl)return;try{const r=await request("series-policy-inspect",q,ctl);if(!alive(ctl))return;if(r.state!=="series-policy-inspection"||r.source!==q.source||r.seriesId!==q.seriesId||r.tvdbId!==q.tvdbId||r.searchRequested!==false||!flags(r.flags))throw Error("unavailable");current=q;status.textContent=describe(r.flags);}catch{if(alive(ctl))status.textContent=l("Politique non vérifiée ou accès indisponible.","Policy not verified or access unavailable.");}finally{finish(ctl);}});
  function acceptReview(r,q,isUndo=false){if(r.source!==q.source||r.seriesId!==q.seriesId||r.tvdbId!==q.tvdbId||!same(r.change,q.change))throw Error("identity");if(r.state==="already-configured"&&!isUndo&&flags(r.flags)){status.textContent=l("Déjà configuré, aucune écriture.","Already configured, no write.");return;}if(r.state!==(isUndo?"series-policy-undo-review":"series-policy-review")||r.authorization!=="confirmation-required"||!uuid(r.proof)||r.expiresInMs!==120000||!flags(r.before)||!flags(r.after)||r.searchRequested!==false||r.fileMoveRequested!==false||r.episodeFlagsChanged!==false||r.seasonFlagsChanged!==false||r.before.configuredEpisodes!==r.after.configuredEpisodes||r.before.configuredSeasons!==r.after.configuredSeasons||r.before.totalEpisodes!==r.after.totalEpisodes||(q.change.kind==="series"?(r.after.seriesMonitored!==q.change.monitored||r.before.seriesMonitored===r.after.seriesMonitored||r.before.monitorNewItems!==r.after.monitorNewItems):(r.after.monitorNewItems!==q.change.monitorNewItems||r.before.monitorNewItems===r.after.monitorNewItems||r.before.seriesMonitored!==r.after.seriesMonitored)))throw Error("review");proof=r.proof;undo=isUndo;deadline=performance.now()+r.expiresInMs;status.textContent=l("À confirmer : ","Confirm: ")+describe(r.before)+" → "+describe(r.after);if(isUndo)button(confirm,"Confirmer l’inverse de politique","Confirm inverse policy");expiry=setTimeout(()=>{clearProof();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);}
  review.addEventListener("click",async()=>{if(!current||!grant())return;clearProof();const q={...current,change:change()},ctl=start();if(!ctl)return;try{const r=await request("series-policy-prepare",q,ctl);if(alive(ctl))acceptReview(r,q);}catch{if(alive(ctl))status.textContent=l("Revue indisponible.","Review unavailable.");}finally{finish(ctl);}});
  function validReceipt(r,ref){return r&&r.source===item.id&&r.operationId===ref&&uuid(ref)&&int(r.seriesId)&&int(r.tvdbId)&&["series","future-seasons"].includes(r.policyKind)&&typeof r.beforeEnabled==="boolean"&&typeof r.enabled==="boolean"&&r.beforeEnabled!==r.enabled&&["web","mcp"].includes(r.channel)&&["reserved","dispatching","reported","outcome-unknown","change-observed","refused"].includes(r.state)&&Number.isSafeInteger(r.createdAtMs)&&Number.isSafeInteger(r.updatedAtMs)&&r.updatedAtMs>=r.createdAtMs&&r.searchRequested===false&&r.download==="not-verified";}
  const states={reserved:l("réservé","reserved"),dispatching:l("en cours","dispatching"),reported:l("signalé, non vérifié","reported, not verified"),"outcome-unknown":l("résultat inconnu","unknown outcome"),"change-observed":l("changement observé","change observed"),refused:l("refusé","refused")};
  const describeReceipt=r=>l("Série ","Series ")+r.seriesId+" / TVDB "+r.tvdbId+" · "+(r.policyKind==="series"?l("global","global"):l("futures saisons","future seasons"))+" "+bool(r.beforeEnabled)+" → "+bool(r.enabled)+" · "+states[r.state]+" · "+r.channel+" · "+new Date(r.createdAtMs).toLocaleString(fixtureLocale());
  function display(r,ref){if(!validReceipt(r,ref))throw Error("receipt");lastReceipt=r;receiptStatus.textContent=describeReceipt(r);}
  async function lookup(recon=false){const ref=receiptId.value.trim();if(!uuid(ref))return;const ctl=start();if(!ctl)return;try{const r=await request(recon?"series-policy-reconcile":"series-policy-receipt",{source:item.id,operationId:ref},ctl);if(!alive(ctl))return;if(r.state!=="series-policy-receipt")throw Error("receipt");display(r.receipt,ref);}catch{if(alive(ctl))receiptStatus.textContent=l("Reçu ou observation indisponible ; ne réessaie pas l’écriture.","Receipt or observation unavailable; do not retry the write.");}finally{finish(ctl);}}
  read.addEventListener("click",()=>lookup());reconcile.addEventListener("click",()=>lookup(true));
  confirm.addEventListener("click",async()=>{if(!proof||performance.now()>=deadline||!grant()){clearProof();sync();return;}const ref=proof,isUndo=undo;clearProof();receiptId.value=ref;lastReceipt=null;const ctl=start();if(!ctl)return;try{const r=await request(isUndo?"series-policy-undo-confirm":"series-policy-confirm",{source:item.id,proof:ref},ctl);if(!alive(ctl))return;if(r.state==="journal-result"&&r.result?.receipt)display(r.result.receipt,ref);else receiptStatus.textContent=l("Résultat non confirmé ; relis le reçu, ne réessaie pas.","Unconfirmed outcome; read receipt, do not retry.");}catch{if(alive(ctl))receiptStatus.textContent=l("Résultat inconnu ; relis le reçu, ne réessaie pas.","Unknown outcome; read receipt, do not retry.");}finally{current=null;historyList.replaceChildren();next=null;status.textContent=l("Relis la politique avant toute nouvelle modification.","Read policy before any new change.");finish(ctl);}});
  async function inverse(original){if(!grant()||!validReceipt(original,original.operationId)||original.state!=="change-observed")return;clearProof();const ctl=start();if(!ctl)return;try{const r=await request("series-policy-undo-prepare",{source:item.id,operationId:original.operationId},ctl);if(!alive(ctl))return;if(r.undoOf!==original.operationId||r.downloadCancellation!==false)throw Error("undo");const c=original.policyKind==="series"?{kind:"series",monitored:original.beforeEnabled}:{kind:"future-seasons",monitorNewItems:original.beforeEnabled?"all":"none"};acceptReview(r,{source:item.id,seriesId:original.seriesId,tvdbId:original.tvdbId,change:c},true);}catch{if(alive(ctl))status.textContent=l("Inverse indisponible ou contexte modifié.","Inverse unavailable or context changed.");}finally{finish(ctl);}}
  async function loadHistory(before=null){const ctl=start();if(!ctl)return;try{const r=await request("series-policy-history",{source:item.id,limit:10,before},ctl);if(!alive(ctl))return;if(r.state!=="series-policy-history"||r.source!==item.id||!Array.isArray(r.entries)||r.entries.length>10||!r.entries.every(e=>validReceipt(e.receipt,e.receipt?.operationId))||(r.next!==null&&(!uuid(r.next?.operationId)||!Number.isSafeInteger(r.next?.createdAtMs))))throw Error("history");if(!before)historyList.replaceChildren();for(const e of r.entries){const li=el("li"),b=el("button");li.textContent=describeReceipt(e.receipt)+" · "+e.actor+(e.undoOf?" · "+l("inverse de ","inverse of ")+e.undoOf:"");button(b,"Voir ce reçu","View this receipt");b.addEventListener("click",()=>{receiptId.value=e.receipt.operationId;display(e.receipt,e.receipt.operationId);sync();});li.append(b);if(e.receipt.state==="change-observed"){const undoButton=el("button");button(undoButton,"Préparer l’inverse de politique","Review inverse policy");undoButton.dataset.undo="true";undoButton.addEventListener("click",()=>inverse(e.receipt));li.append(undoButton);}historyList.append(li);}next=r.next;historyStatus.textContent=l("Historique chargé.","History loaded.");}catch{if(alive(ctl))historyStatus.textContent=l("Historique indisponible.","History unavailable.");}finally{finish(ctl);}}
  history.addEventListener("click",()=>loadHistory());historyNext.addEventListener("click",()=>loadHistory(next));
  function show(s,t){reset();nativeId.value=String(s);tvdb.value=String(t);sync();}
  if(!grant())status.textContent=l("Autorise d’abord la politique de suivi sur cette source.","First grant series monitoring policy access for this source.");sync();return {panel,reset,show};
}
function makeActiveSeasonPolicyPanel(row,item,group){
  const l=(fr,en)=>fixtureLocale()==="fr"?fr:en,el=tag=>document.createElement(tag),panel=el("section"),title=el("h3"),ids=el("div"),nativeId=el("input"),tvdb=el("input"),season=el("input"),special=el("input"),inspect=el("button"),form=el("div"),mode=el("select"),review=el("button"),confirm=el("button"),cancel=el("button"),status=el("p"),receiptId=el("input"),read=el("button"),reconcile=el("button"),receiptStatus=el("p"),history=el("button"),historyNext=el("button"),historyList=el("ol"),historyStatus=el("p");
  title.textContent=l("Drapeau de suivi de saison","Season monitoring flag");panel.setAttribute("aria-label",title.textContent);panel.className="arr-panel";
  function label(input,text){const wrap=el("label");wrap.append(text,input);return wrap;}
  for(const field of [nativeId,tvdb]){field.type="number";field.min="1";field.max="2147483647";field.step="1";}
  season.type="number";season.min="0";season.max="999";season.step="1";special.type="checkbox";ids.append(label(nativeId,l("Identifiant Sonarr","Sonarr ID")),label(tvdb,l("Identifiant TVDB","TVDB ID")),label(season,l("Numéro de saison","Season number")),label(special,l("Inclure explicitement les spéciaux S00","Explicitly include S00 specials")));
  function button(b,fr,en){b.type="button";b.textContent=l(fr,en);}
  button(inspect,"Lire le drapeau de saison","Read season flag");button(review,"Préparer la modification de saison","Review season flag change");button(confirm,"Confirmer le drapeau de saison","Confirm this season flag change");button(cancel,"Annuler la revue de saison","Cancel season flag review");button(read,"Lire le reçu de saison","Read season flag receipt");button(reconcile,"Réconcilier le reçu de saison","Reconcile season flag receipt");button(history,"Historique de saison","Season flag history");button(historyNext,"Saisons : page suivante","Season flags: next page");
  for(const [value,fr,en] of [["on","Activer le drapeau de saison","Enable season flag"],["off","Désactiver le drapeau de saison","Disable season flag"]])mode.add(new Option(l(fr,en),value));
  mode.setAttribute("aria-label",l("Modification du drapeau de saison","Exact season flag change"));receiptId.setAttribute("aria-label",l("Identifiant du reçu de saison","Season flag receipt ID"));receiptId.type="text";
  for(const e of [status,receiptStatus,historyStatus])e.setAttribute("role","status");
  const explanation=el("p");explanation.textContent=l("Le drapeau d’une saison concerne la politique de suivi de cette saison, notamment ses futurs épisodes. Il ne modifie aucun épisode existant ni le suivi global ou des futures saisons. Aucune recherche explicite ni déplacement ; Sonarr peut acquérir des contenus ultérieurement.","A season flag controls that existing season policy, including future episodes of that season. It does not modify existing episodes, global monitoring or future-season policy. No explicit search or file move; Sonarr may acquire content later.");
  form.append(mode,review,confirm,cancel);panel.append(title,explanation,ids,inspect,form,status,receiptId,read,reconcile,receiptStatus,history,historyStatus,historyList,historyNext);
  let current=null,proof=null,undo=false,expiry=0,deadline=0,active=null,lastReceipt=null,next=null;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v),int=v=>Number.isSafeInteger(v)&&v>0&&v<=2147483647,grant=()=>item.seasonMonitoringPolicyEnabled===true;
  const identity=()=>{const seriesId=Number(nativeId.value),tvdbId=Number(tvdb.value),seasonNumber=Number(season.value);return int(seriesId)&&int(tvdbId)&&season.value!==""&&Number.isSafeInteger(seasonNumber)&&seasonNumber>=0&&seasonNumber<=999?{source:item.id,seriesId,tvdbId,seasonNumber}:null;};
  const change=()=>current?{seasonNumber:current.seasonNumber,monitored:mode.value==="on",includeSpecials:current.seasonNumber===0&&special.checked}:null;
  const same=(a,b)=>a&&b&&a.seasonNumber===b.seasonNumber&&a.monitored===b.monitored&&a.includeSpecials===b.includeSpecials;
  const flags=f=>f&&Number.isSafeInteger(f.seasonNumber)&&f.seasonNumber>=0&&f.seasonNumber<=999&&typeof f.seriesMonitored==="boolean"&&typeof f.seasonConfigured==="boolean"&&f.seasonEffective===(f.seriesMonitored&&f.seasonConfigured)&&["all","none"].includes(f.monitorNewItems)&&[f.configuredEpisodes,f.effectiveEpisodes,f.totalEpisodes].every(x=>Number.isSafeInteger(x)&&x>=0)&&f.configuredEpisodes<=f.totalEpisodes&&f.effectiveEpisodes===(f.seriesMonitored?f.configuredEpisodes:0);
  const bool=x=>x?l("oui","yes"):l("non","no");
  const describe=f=>"S"+String(f.seasonNumber).padStart(2,"0")+" · "+l("Drapeau configuré/effectif : ","Configured/effective flag: ")+bool(f.seasonConfigured)+"/"+bool(f.seasonEffective)+" · "+l("Suivi global : ","Global monitoring: ")+bool(f.seriesMonitored)+" · "+l("Épisodes configurés/effectifs : ","Configured/effective episodes: ")+f.configuredEpisodes+"/"+f.effectiveEpisodes+" ("+f.totalEpisodes+")";
  function clearProof(){proof=null;undo=false;clearTimeout(expiry);button(confirm,"Confirmer le drapeau de saison","Confirm this season flag change");}
  function sync(){const blocked=!!active||group.blocked();nativeId.disabled=tvdb.disabled=season.disabled=special.disabled=mode.disabled=blocked;inspect.disabled=blocked||!identity()||!grant();form.hidden=!current&&!proof;mode.hidden=review.hidden=!current;review.disabled=blocked||!grant()||!current||(current.seasonNumber===0&&!special.checked);confirm.hidden=cancel.hidden=!proof;confirm.disabled=cancel.disabled=blocked||!proof;read.disabled=blocked||!uuid(receiptId.value.trim());reconcile.hidden=!lastReceipt||lastReceipt.operationId!==receiptId.value.trim()||!["reported","outcome-unknown"].includes(lastReceipt.state);reconcile.disabled=blocked;history.disabled=blocked;historyNext.hidden=!next;historyNext.disabled=blocked;for(const b of historyList.querySelectorAll("button"))b.disabled=blocked||b.dataset.undo==="true"&&!grant();}
  function reset(){active?.abort();active=null;clearProof();current=null;lastReceipt=null;next=null;historyList.replaceChildren();status.textContent=receiptStatus.textContent=historyStatus.textContent="";sync();}
  function start(){if(active||group.blocked()||!row.isConnected)return null;const ctl=new AbortController();active=ctl;sync();return ctl;}
  const alive=ctl=>active===ctl&&!ctl.signal.aborted&&row.isConnected&&!group.blocked();
  function finish(ctl){if(active===ctl){active=null;sync();}}
  async function request(action,query,ctl){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,query})});if(!r.ok){if(r.status===401||r.status===403)group.sessionUnavailable();throw Error("unavailable");}return r.json();}
  for(const e of [nativeId,tvdb,season])e.addEventListener("input",()=>{clearProof();current=null;status.textContent="";sync();});special.addEventListener("change",()=>{clearProof();sync();});mode.addEventListener("change",()=>{clearProof();status.textContent="";sync();});receiptId.addEventListener("input",()=>{lastReceipt=null;receiptStatus.textContent="";sync();});cancel.addEventListener("click",()=>{clearProof();status.textContent=l("Revue annulée.","Review cancelled.");sync();});
  inspect.addEventListener("click",async()=>{const q=identity();if(!q||!grant())return;clearProof();current=null;const ctl=start();if(!ctl)return;try{const r=await request("season-policy-inspect",q,ctl);if(!alive(ctl))return;if(r.state!=="season-policy-inspection"||r.source!==q.source||r.seriesId!==q.seriesId||r.tvdbId!==q.tvdbId||r.seasonNumber!==q.seasonNumber||r.flags?.seasonNumber!==q.seasonNumber||r.searchRequested!==false||!flags(r.flags))throw Error("unavailable");current=q;status.textContent=describe(r.flags);}catch{if(alive(ctl))status.textContent=l("Politique non vérifiée ou accès indisponible.","Policy not verified or access unavailable.");}finally{finish(ctl);}});
  function acceptReview(r,q,isUndo=false){if(r.source!==q.source||r.seriesId!==q.seriesId||r.tvdbId!==q.tvdbId||!same(r.change,q.change))throw Error("identity");if(r.state==="already-configured"&&!isUndo&&flags(r.flags)&&r.flags.seasonNumber===q.change.seasonNumber&&r.flags.seasonConfigured===q.change.monitored){status.textContent=l("Déjà configuré, aucune écriture.","Already configured, no write.");return;}if(r.state!==(isUndo?"season-policy-undo-review":"season-policy-review")||r.authorization!=="confirmation-required"||!uuid(r.proof)||r.expiresInMs!==120000||!flags(r.before)||!flags(r.after)||r.before.seasonNumber!==q.change.seasonNumber||r.after.seasonNumber!==q.change.seasonNumber||r.searchRequested!==false||r.fileMoveRequested!==false||r.episodeFlagsChanged!==false||r.seriesFlagChanged!==false||r.futureSeasonPolicyChanged!==false||r.before.configuredEpisodes!==r.after.configuredEpisodes||r.before.effectiveEpisodes!==r.after.effectiveEpisodes||r.before.totalEpisodes!==r.after.totalEpisodes||r.before.seriesMonitored!==r.after.seriesMonitored||r.before.monitorNewItems!==r.after.monitorNewItems||r.before.seasonConfigured===r.after.seasonConfigured||r.after.seasonConfigured!==q.change.monitored)throw Error("review");proof=r.proof;undo=isUndo;deadline=performance.now()+r.expiresInMs;status.textContent=l("À confirmer : ","Confirm: ")+describe(r.before)+" → "+describe(r.after);if(isUndo)button(confirm,"Confirmer l’inverse de saison","Confirm inverse season flag");expiry=setTimeout(()=>{clearProof();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);}
  review.addEventListener("click",async()=>{if(!current||!grant())return;clearProof();if(current.seasonNumber===0&&!special.checked)return;const q={source:current.source,seriesId:current.seriesId,tvdbId:current.tvdbId,change:change()},ctl=start();if(!ctl)return;try{const r=await request("season-policy-prepare",q,ctl);if(alive(ctl))acceptReview(r,q);}catch{if(alive(ctl))status.textContent=l("Revue indisponible.","Review unavailable.");}finally{finish(ctl);}});
  function validReceipt(r,ref){return r&&r.source===item.id&&r.operationId===ref&&uuid(ref)&&int(r.seriesId)&&int(r.tvdbId)&&Number.isSafeInteger(r.seasonNumber)&&r.seasonNumber>=0&&r.seasonNumber<=999&&typeof r.beforeEnabled==="boolean"&&typeof r.enabled==="boolean"&&r.beforeEnabled!==r.enabled&&["web","mcp"].includes(r.channel)&&["reserved","dispatching","reported","outcome-unknown","change-observed","refused"].includes(r.state)&&Number.isSafeInteger(r.createdAtMs)&&Number.isSafeInteger(r.updatedAtMs)&&r.updatedAtMs>=r.createdAtMs&&r.searchRequested===false&&r.download==="not-verified";}
  const states={reserved:l("réservé","reserved"),dispatching:l("en cours","dispatching"),reported:l("signalé, non vérifié","reported, not verified"),"outcome-unknown":l("résultat inconnu","unknown outcome"),"change-observed":l("changement observé","change observed"),refused:l("refusé","refused")};
  const describeReceipt=r=>l("Série ","Series ")+r.seriesId+" / TVDB "+r.tvdbId+" · "+"S"+String(r.seasonNumber).padStart(2,"0")+" "+bool(r.beforeEnabled)+" → "+bool(r.enabled)+" · "+states[r.state]+" · "+r.channel+" · "+new Date(r.createdAtMs).toLocaleString(fixtureLocale());
  function display(r,ref){if(!validReceipt(r,ref))throw Error("receipt");lastReceipt=r;receiptStatus.textContent=describeReceipt(r);}
  async function lookup(recon=false){const ref=receiptId.value.trim();if(!uuid(ref))return;const ctl=start();if(!ctl)return;try{const r=await request(recon?"season-policy-reconcile":"season-policy-receipt",{source:item.id,operationId:ref},ctl);if(!alive(ctl))return;if(r.state!=="season-policy-receipt")throw Error("receipt");display(r.receipt,ref);}catch{if(alive(ctl))receiptStatus.textContent=l("Reçu ou observation indisponible ; ne réessaie pas l’écriture.","Receipt or observation unavailable; do not retry the write.");}finally{finish(ctl);}}
  read.addEventListener("click",()=>lookup());reconcile.addEventListener("click",()=>lookup(true));
  confirm.addEventListener("click",async()=>{if(!proof||performance.now()>=deadline||!grant()){clearProof();sync();return;}const ref=proof,isUndo=undo;clearProof();receiptId.value=ref;lastReceipt=null;const ctl=start();if(!ctl)return;try{const r=await request(isUndo?"season-policy-undo-confirm":"season-policy-confirm",{source:item.id,proof:ref},ctl);if(!alive(ctl))return;if(r.state==="journal-result"&&r.result?.receipt)display(r.result.receipt,ref);else receiptStatus.textContent=l("Résultat non confirmé ; relis le reçu, ne réessaie pas.","Unconfirmed outcome; read receipt, do not retry.");}catch{if(alive(ctl))receiptStatus.textContent=l("Résultat inconnu ; relis le reçu, ne réessaie pas.","Unknown outcome; read receipt, do not retry.");}finally{current=null;historyList.replaceChildren();next=null;status.textContent=l("Relis la saison avant toute nouvelle modification.","Read policy before any new change.");finish(ctl);}});
  async function inverse(original){if(!grant()||!validReceipt(original,original.operationId)||original.state!=="change-observed")return;clearProof();const ctl=start();if(!ctl)return;try{const r=await request("season-policy-undo-prepare",{source:item.id,operationId:original.operationId},ctl);if(!alive(ctl))return;if(r.undoOf!==original.operationId||r.downloadCancellation!==false)throw Error("undo");const c={seasonNumber:original.seasonNumber,monitored:original.beforeEnabled,includeSpecials:original.seasonNumber===0};acceptReview(r,{source:item.id,seriesId:original.seriesId,tvdbId:original.tvdbId,change:c},true);}catch{if(alive(ctl))status.textContent=l("Inverse indisponible ou contexte modifié.","Inverse unavailable or context changed.");}finally{finish(ctl);}}
  async function loadHistory(before=null){const ctl=start();if(!ctl)return;try{const r=await request("season-policy-history",{source:item.id,limit:10,before},ctl);if(!alive(ctl))return;if(r.state!=="season-policy-history"||r.source!==item.id||!Array.isArray(r.entries)||r.entries.length>10||!r.entries.every(e=>validReceipt(e.receipt,e.receipt?.operationId))||(r.next!==null&&(!uuid(r.next?.operationId)||!Number.isSafeInteger(r.next?.createdAtMs))))throw Error("history");if(!before)historyList.replaceChildren();for(const e of r.entries){const li=el("li"),b=el("button");li.textContent=describeReceipt(e.receipt)+" · "+e.actor+(e.undoOf?" · "+l("inverse de ","inverse of ")+e.undoOf:"");button(b,"Voir ce reçu","View this receipt");b.addEventListener("click",()=>{receiptId.value=e.receipt.operationId;display(e.receipt,e.receipt.operationId);sync();});li.append(b);if(e.receipt.state==="change-observed"){const undoButton=el("button");button(undoButton,"Préparer l’inverse de saison","Review inverse season flag");undoButton.dataset.undo="true";undoButton.addEventListener("click",()=>inverse(e.receipt));li.append(undoButton);}historyList.append(li);}next=r.next;historyStatus.textContent=l("Historique chargé.","History loaded.");}catch{if(alive(ctl))historyStatus.textContent=l("Historique indisponible.","History unavailable.");}finally{finish(ctl);}}
  history.addEventListener("click",()=>loadHistory());historyNext.addEventListener("click",()=>loadHistory(next));
  function show(s,t){reset();nativeId.value=String(s);tvdb.value=String(t);season.value="";special.checked=false;sync();}
  if(!grant())status.textContent=l("Autorise d’abord la drapeau de saison sur cette source.","First grant series monitoring policy access for this source.");sync();return {panel,reset,show};
}
function makeActiveMonitoringRulePanel(row,item,group){
  const l=(fr,en)=>fixtureLocale()==="fr"?fr:en,el=tag=>document.createElement(tag),panel=el("details"),heading=el("summary"),hint=el("p"),form=el("div"),status=el("p"),history=el("ol"),nativeId=el("input"),externalId=el("input"),startAt=el("input"),flag=el("select"),end=el("select"),at=el("input"),duration=el("input"),positions=el("input"),special=el("input"),poll=el("input"),review=el("button"),confirm=el("button"),discard=el("button"),loadRules=el("button"),nextButton=el("button"),revisionCaption=el("p"),leaveRevision=el("button");
  const kind=item.kind==="radarr"?"radarr-movie":"sonarr-series",movie=kind==="radarr-movie";
  const label=(fr,en,node)=>{const a=el("label");a.append(l(fr,en)+" ",node);return a;};
  const text=(node,fr,en)=>{node.type="button";node.textContent=l(fr,en);};
  panel.dataset.monitoringAutomation="true";heading.textContent=l("Règles de surveillance persistantes","Persistent monitoring rules");
  hint.textContent=l("La règle ne part qu’après confirmation et si le moteur, le droit et la configuration restent valides. Une suspension ou annulation ne restaure rien. Aucun téléchargement n’est annulé ni recherche explicite lancée ; Arr peut rechercher automatiquement ensuite. Le seuil de qualité utilise l’ordre configuré du profil, sans conclure sur les formats personnalisés ni les fichiers physiques.","A rule runs only after confirmation and while worker, grant and configuration remain valid. Pause or cancellation restores nothing. No download cancellation or explicit search; Arr may subsequently search automatically. Quality cutoff uses configured profile order, not custom-format scores or physical files.");
  status.setAttribute("role","status");
  for(const n of [nativeId,externalId]){n.inputMode="numeric";n.maxLength=10;n.autocomplete="off";}
  startAt.type=at.type="datetime-local";duration.type="number";duration.min="1";duration.max="525600";duration.value="60";special.type="checkbox";poll.type="number";poll.min="15";poll.max="1440";poll.value="15";positions.placeholder="S01E01, S02E03";
  flag.add(new Option(l("Activer la surveillance","Enable monitoring"),"true"));flag.add(new Option(l("Désactiver la surveillance","Disable monitoring"),"false"));
  for(const [caption,value] of [[l("Sans restauration","No restoration"),"none"],[l("À une date précise","At a specific date"),"at"],[l("Après une durée observée","After observed start duration"),"duration"],[l("Quand les fichiers sont présents","When files are present"),"condition"]])end.add(new Option(caption,value));
  const cutoffOption=new Option(l("Quand le seuil de qualité configuré est atteint","When configured quality cutoff is met"),"cutoff");end.add(cutoffOption);
  const dateLabel=label("Restauration (heure locale)","Restore (local time)",at),durationLabel=label("Minutes après démarrage observé","Minutes after observed start",duration),positionLabel=label("Positions (S01E01, S02E03)","Positions (S01E01, S02E03)",positions),specialLabel=label("Inclure explicitement S00","Explicitly include S00",special),pollLabel=label("Intervalle de condition (minutes)","Condition interval (minutes)",poll);
  text(review,"Préparer la règle","Review rule");text(confirm,"Confirmer la règle automatique","Confirm automatic rule");text(discard,"Abandonner la revue","Discard review");text(loadRules,"Actualiser les règles","Refresh rules");text(nextButton,"Règles précédentes","Earlier rules");text(leaveRevision,"Quitter la modification","Exit revision");
  form.append(revisionCaption,leaveRevision,label(movie?"Identifiant Radarr":"Identifiant Sonarr",movie?"Radarr ID":"Sonarr ID",nativeId),label(movie?"Identifiant TMDB":"Identifiant TVDB",movie?"TMDB ID":"TVDB ID",externalId),label("Début (heure locale)","Start (local time)",startAt),label("Changement","Change",flag),label("Restauration","Restoration",end),dateLabel,durationLabel,positionLabel,specialLabel,pollLabel,review,confirm,discard);
  panel.append(heading,hint,loadRules,nextButton,form,status,history);
  let busy=null,available=false,cutoffAvailable=false,proof=null,deadline=0,expiry,next=null,replacing=null;
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
  const number=v=>/^[1-9][0-9]{0,9}$/.test(v)&&Number(v)<=2147483647;
  const grant=()=>movie?item.movieMonitoringEnabled===true:item.seriesMonitoringPolicyEnabled===true;
  const date=v=>new Date(v).toISOString();
  function query(future=true){
    if(!number(nativeId.value)||!number(externalId.value))return null;
    const start=Date.parse(startAt.value);if(!Number.isSafeInteger(start)||start<1||future&&start<Date.now())return null;
    const target=movie?{kind,nativeMovieId:Number(nativeId.value),tmdbId:Number(externalId.value)}:{kind,seriesId:Number(nativeId.value),tvdbId:Number(externalId.value)};
    const isCutoff=end.value==="cutoff";if(isCutoff&&!cutoffAvailable)return null;const finalPolicy={kind:isCutoff?"condition":end.value};if(end.value==="at"){const t=Date.parse(at.value);if(!Number.isSafeInteger(t)||t<=start)return null;finalPolicy.atMs=t;}
    else if(end.value==="duration"){const n=Number(duration.value);if(!Number.isInteger(n)||n<1||n>525600)return null;finalPolicy.durationMs=n*60000;}
    else if(end.value==="condition"||isCutoff){
      if(movie)finalPolicy.condition={kind:isCutoff?"movie-profile-cutoff":"movie-file-present"};
      else {const ps=positions.value.trim().split(/[,; ]+/).map(v=>{const m=/^S([0-9]{1,3})E([0-9]{1,6})$/i.exec(v);return m?{seasonNumber:Number(m[1]),episodeNumber:Number(m[2])}:null;});if(!ps.length||ps.length>20||ps.some(p=>!p)||new Set(ps.map(p=>p.seasonNumber+":"+p.episodeNumber)).size!==ps.length||special.checked!==ps.some(p=>p.seasonNumber===0))return null;finalPolicy.condition={kind:isCutoff?"episode-profile-cutoff":"episode-files-present",positions:ps,includeSpecials:special.checked};}
      const interval=Number(poll.value);if(!Number.isInteger(interval)||interval<15||interval>1440)return null;finalPolicy.pollMs=interval*60000;
    }
    return {source:item.id,target,startAtMs:start,desiredMonitored:flag.value==="true",finalPolicy,...(replacing?{replacesRuleId:replacing.ruleId}:{})};
  }
  function clear(){proof=null;clearTimeout(expiry);}
  function sync(){
    const blocked=!!busy||group.blocked();
    dateLabel.hidden=end.value!=="at";durationLabel.hidden=end.value!=="duration";positionLabel.hidden=specialLabel.hidden=movie||!["condition","cutoff"].includes(end.value);pollLabel.hidden=!["condition","cutoff"].includes(end.value);cutoffOption.disabled=!cutoffAvailable;
    form.hidden=!available||!grant();review.disabled=blocked||!available||!grant()||!query();confirm.hidden=discard.hidden=!proof;confirm.disabled=discard.disabled=blocked||!proof;
    for(const n of [nativeId,externalId,startAt,flag,end,at,duration,positions,special,poll,loadRules,leaveRevision])n.disabled=blocked;
    nativeId.disabled=externalId.disabled=blocked||!!replacing;revisionCaption.hidden=leaveRevision.hidden=!replacing;
    revisionCaption.textContent=replacing?l("Modification : ","Revision: ")+replacing.ruleId+" · "+l("l’ancienne règle reste active jusqu’à confirmation de son remplacement.","the old rule stays active until its replacement is confirmed."):"";
    nextButton.hidden=!next;nextButton.disabled=blocked;
    for(const b of history.querySelectorAll("button"))b.disabled=blocked;
  }
  function begin(){if(busy||group.blocked()||!row.isConnected)return null;busy=new AbortController();sync();return busy;}
  function finish(c){if(busy===c){busy=null;sync();}}
  function alive(c){return busy===c&&!c.signal.aborted&&row.isConnected&&!group.blocked();}
  async function request(action,query,c){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:c.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"monitoring-rule",draftId:item.id,command:{action,query}})});if(!r.ok){if(r.status===401||r.status===403)group.sessionUnavailable();throw Error("unavailable");}return r.json();}
  const targetText=t=>movie?l("Film ","Movie ")+t.nativeMovieId+" / TMDB "+t.tmdbId:l("Série ","Series ")+t.seriesId+" / TVDB "+t.tvdbId;
  const bool=v=>v?l("suivi","monitored"):l("non suivi","not monitored");
  const policyText=p=>p.kind==="none"?l("sans restauration","no restoration"):p.kind==="at"?l("restauration ","restore ")+date(p.atMs):p.kind==="duration"?p.durationMs/60000+" min "+l("après démarrage observé","after observed start"):(p.condition.kind.endsWith("-cutoff")?l("seuil qualité configuré","configured quality cutoff"):l("présence des fichiers","file presence"))+(p.condition.positions?": "+p.condition.positions.map(x=>"S"+x.seasonNumber+"E"+x.episodeNumber).join(", "):"")+" · "+p.pollMs/60000+" min";
  const stateText=s=>({scheduled:l("planifiée","scheduled"),suspended:l("suspendue","suspended"),cancelled:l("annulée","cancelled"),completed:l("terminée","completed"),claimed:l("réservé","claimed"),deferred:l("reporté","deferred"),observed:l("observé","observed"),unknown:l("inconnu","unknown"),refused:l("refusé","refused")})[s]||s;
  const validRule=r=>r?.state==="rule-recorded"&&uuid(r.ruleId)&&r.source===item.id&&r.target?.kind===kind&&["scheduled","suspended","cancelled","completed"].includes(r.status)&&(!r.supersedes||uuid(r.supersedes))&&(!r.supersededBy||uuid(r.supersededBy))&&Array.isArray(r.runs)&&r.runs.length<=20&&r.runs.every(x=>x.origin==="scheduler"&&["start","restore"].includes(x.phase)&&[null,true].includes(x.operationId===null?null:uuid(x.operationId)));
  function edit(r){
    replacing=r;clear();nativeId.value=String(movie?r.target.nativeMovieId:r.target.seriesId);externalId.value=String(movie?r.target.tmdbId:r.target.tvdbId);
    const localDate=t=>{const d=new Date(t);return new Date(t-d.getTimezoneOffset()*60000).toISOString().slice(0,16);};
    startAt.value=localDate(Math.max(r.startAtMs,Date.now()+120000));flag.value=String(r.desiredMonitored);
    const p=r.finalPolicy;end.value=p.kind==="condition"&&p.condition.kind.endsWith("-cutoff")?"cutoff":p.kind;
    if(p.kind==="at")at.value=localDate(p.atMs);if(p.kind==="duration")duration.value=String(p.durationMs/60000);
    if(p.kind==="condition"){poll.value=String(p.pollMs/60000);positions.value=(p.condition.positions||[]).map(v=>"S"+v.seasonNumber+"E"+v.episodeNumber).join(", ");special.checked=p.condition.includeSpecials===true;}
    sync();status.textContent=l("Modifie la date ou la condition, puis prépare une nouvelle revue.","Edit the date or condition, then prepare a new review.");
  }
  leaveRevision.addEventListener("click",()=>{replacing=null;clear();sync();status.textContent=l("Modification abandonnée ; ancienne règle conservée.","Revision abandoned; old rule kept.");});
  function appendRule(r){if(!validRule(r))throw Error("invalid rule");const li=el("li"),p=el("p");p.textContent=targetText(r.target)+" · "+r.ruleId+" · "+stateText(r.status)+" · "+bool(r.initialMonitored)+" → "+bool(r.desiredMonitored)+" · "+date(r.startAtMs)+" · "+policyText(r.finalPolicy)+(r.nextCheckMs?" · "+l("Prochain contrôle ","Next check ")+date(r.nextCheckMs):"");li.append(p);
    if(r.supersedes||r.supersededBy){const link=el("p");link.textContent=(r.supersedes?l("Remplace : ","Replaces: ")+r.supersedes:"")+(r.supersededBy?l(" Remplacée par : "," Replaced by: ")+r.supersededBy:"");li.append(link);}
    if(!r.runs.length&&!r.runsTruncated&&!r.supersededBy&&(r.status==="scheduled"&&r.startAtMs>Date.now()||r.status==="suspended"&&r.reason==="operator-pause")&&available&&grant()){const b=el("button");text(b,"Modifier la règle","Revise rule");b.addEventListener("click",()=>{if(!busy&&!group.blocked())edit(r);});li.append(b);}
    for(const run of r.runs){const p=el("p");p.textContent=(run.phase==="start"?l("Départ","Start"):l("Restauration","Restore"))+" · "+stateText(run.state)+" · "+run.reason+(run.operationId?" · "+run.operationId:"");li.append(p);}
    if(r.runsTruncated)li.append(l("20 derniers contrôles affichés.","Last 20 checks shown."));
    for(const action of ["pause","cancel"]){if(action==="pause"&&r.status!=="scheduled"||action==="cancel"&&!["scheduled","suspended"].includes(r.status))continue;const b=el("button");text(b,action==="pause"?"Mettre en pause sans restaurer":"Annuler sans restaurer",action==="pause"?"Pause without restoring":"Cancel without restoring");b.addEventListener("click",async()=>{const c=begin();if(!c)return;try{const changed=await request(action,{source:item.id,targetKind:kind,ruleId:r.ruleId,confirmedByUser:true},c);if(!alive(c))return;if(!validRule(changed)||changed.ruleId!==r.ruleId)throw Error();status.textContent=l("Règle arrêtée localement. Aucun état restauré.","Rule stopped locally. No state restored.");li.remove();appendRule(changed);}catch{if(alive(c))status.textContent=l("Action non confirmée (une exécution peut être en cours). Actualise.","Action unconfirmed (a run may be in progress). Refresh.");}finally{finish(c);}});li.append(b);}
    history.append(li);
  }
  async function list(before=null){const c=begin();if(!c)return;try{const r=await request("list",{source:item.id,targetKind:kind,limit:10,before},c);if(!alive(c))return;if(r.state!=="rule-list"||r.source!==item.id||r.targetKind!==kind||!Array.isArray(r.entries)||r.entries.length>10||!r.entries.every(validRule)||typeof r.automationAvailable!=="boolean")throw Error();available=r.automationAvailable;cutoffAvailable=available&&r.qualityCutoffAvailable===true;if(!cutoffAvailable&&end.value==="cutoff"){end.value="none";clear();}if(!before){history.replaceChildren();replacing=null;clear();}r.entries.forEach(appendRule);next=r.next;status.textContent=available?(grant()?l("Moteur disponible.","Worker available."):l("Autorisation de surveillance exacte nécessaire.","Exact monitoring grant required.")):l("Moteur automatique désactivé. Les règles existantes restent consultables.","Automatic worker disabled. Existing rules remain visible.");if(r.counts&&["scheduled","suspended","completed","cancelled"].every(k=>Number.isSafeInteger(r.counts[k])&&r.counts[k]>=0))status.textContent+=" · "+l("Mes règles (source) : ","My rules (source): ")+r.counts.scheduled+l(" planifiées"," scheduled")+", "+r.counts.suspended+l(" suspendues"," suspended")+", "+r.counts.completed+l(" terminées"," completed")+", "+r.counts.cancelled+l(" annulées"," cancelled");}catch{if(alive(c))status.textContent=l("Règles indisponibles.","Rules unavailable.");}finally{finish(c);}}
  loadRules.addEventListener("click",()=>list());nextButton.addEventListener("click",()=>list(next));
  for(const n of [nativeId,externalId,startAt,flag,end,at,duration,positions,special,poll])n.addEventListener("input",()=>{clear();sync();});
  review.addEventListener("click",async()=>{const q=query();if(!q||!available||!grant())return;clear();const c=begin();if(!c)return;try{const r=await request("prepare",q,c);if(!alive(c))return;if(r.state==="already-configured"){status.textContent=l("État déjà configuré.","Already configured.");return;}if(r.state!=="monitoring-rule-preview"||r.source!==item.id||JSON.stringify(r.target)!==JSON.stringify(q.target)||JSON.stringify(r.finalPolicy)!==JSON.stringify(q.finalPolicy)||r.startAtMs!==q.startAtMs||r.after!==q.desiredMonitored||r.before===r.after||!uuid(r.proof)||!uuid(r.ruleId)||r.explicitConfirmationRequired!==true||r.searchRequested!==false||r.replaces?.ruleId!==q.replacesRuleId)throw Error();if(replacing&&(!r.replaces||r.replaces.updatedAtMs!==replacing.updatedAtMs||r.replaces.status!==replacing.status||r.replaces.startAtMs!==replacing.startAtMs||r.replaces.desiredMonitored!==replacing.desiredMonitored||JSON.stringify(r.replaces.finalPolicy)!==JSON.stringify(replacing.finalPolicy)))throw Error();const isCutoff=q.finalPolicy.kind==="condition"&&q.finalPolicy.condition.kind.endsWith("-cutoff"),quality=r.qualityTarget;if(isCutoff?(!quality||quality.cutoffResolved!==true||quality.basis!=="configured-quality-order"||!Number.isSafeInteger(quality.profileId)||!Number.isSafeInteger(quality.cutoffId)||!["satisfied","not-satisfied","unknown"].includes(quality.state)||quality.customFormatsEvaluated!==false||quality.diskEvidence!=="not-checked"):quality!==undefined)throw Error();proof={r,q};deadline=performance.now()+r.expiresInMs;status.textContent=(r.replaces?l("Ancienne règle : ","Prior rule: ")+r.replaces.ruleId+" · "+date(r.replaces.startAtMs)+" · "+policyText(r.replaces.finalPolicy)+" | "+l("Remplacement atomique : ","Atomic replacement: "):"")+l("À confirmer : ","Confirm: ")+targetText(r.target)+" · "+bool(r.before)+" → "+bool(r.after)+" · "+date(r.startAtMs)+" · "+policyText(r.finalPolicy)+(quality?" · "+l("Profil #","Profile #")+quality.profileId+" / "+l("seuil #","cutoff #")+quality.cutoffId+" · "+({satisfied:l("atteint","met"),"not-satisfied":l("non atteint","not met"),unknown:l("non vérifiable","unknown")})[quality.state]:"");expiry=setTimeout(()=>{clear();sync();status.textContent=l("Revue expirée.","Review expired.");},r.expiresInMs);}catch{if(alive(c))status.textContent=l("Revue non vérifiée.","Review not verified.");}finally{finish(c);}});
  discard.addEventListener("click",async()=>{const p=proof;if(!p)return;clear();const c=begin();if(!c)return;try{await request("discard",{source:item.id,targetKind:kind,ruleId:p.r.ruleId,proof:p.r.proof,...(p.q.replacesRuleId?{replacesRuleId:p.q.replacesRuleId}:{})},c);}catch{}finally{if(alive(c))status.textContent=l("Revue abandonnée, aucune règle créée.","Review discarded, no rule created.");finish(c);}});
  confirm.addEventListener("click",async()=>{const p=proof,q=query(false);if(!p||!q||JSON.stringify(q)!==JSON.stringify(p.q)||performance.now()>=deadline||!grant())return;clear();const c=begin();if(!c)return;try{const r=await request("confirm",{source:item.id,targetKind:kind,ruleId:p.r.ruleId,proof:p.r.proof,confirmedByUser:true,...(p.q.replacesRuleId?{replacesRuleId:p.q.replacesRuleId}:{})},c);if(!alive(c))return;if(!validRule(r)||r.ruleId!==p.r.ruleId||r.supersedes!==p.q.replacesRuleId)throw Error();if(replacing){replacing=null;history.replaceChildren();next=null;}appendRule(r);status.textContent=l("Règle confirmée et enregistrée. Aucune exécution immédiate confirmée.","Rule confirmed and recorded. No immediate execution confirmed.");}catch{if(alive(c))status.textContent=l("Enregistrement non confirmé. Actualise les règles ; ne réessaie pas.","Registration unconfirmed. Refresh rules; do not retry.");}finally{finish(c);}});
  function reset(){busy?.abort();busy=null;clear();replacing=null;available=false;cutoffAvailable=false;history.replaceChildren();next=null;sync();}
  panel.addEventListener("toggle",()=>{if(panel.open)void list();else reset();});
  sync();return {panel,reset,show(s,t){replacing=null;nativeId.value=String(s);externalId.value=String(t);clear();sync();}};
}
function makeActiveMonitoringSummaryPanel(row,item,group,fetchRead){
  const el=t=>document.createElement(t),l=(fr,en)=>fixtureLocale()==="fr"?fr:en;
  const panel=el("details"),heading=el("summary"),description=el("p"),pairsLabel=el("label"),pairs=el("textarea"),recLabel=el("label"),rec=el("input"),refresh=el("button"),status=el("p"),result=el("div");
  heading.textContent=l("Synthèse de surveillance","Monitoring overview");panel.dataset.monitoringSummary="true";description.textContent=l("Comptes par copie de cette source. Les épisodes sont limités aux séries choisies, jamais à toute la bibliothèque. Aucune modification ni vérification du disque.","Copy counts for this source. Episode counts cover only selected series, never the whole library. No changes or disk checks.");
  pairsLabel.textContent=l("Séries (facultatif, ID natif/TVDB, une par ligne, maximum 5)","Series (optional, native ID/TVDB, one per line, max 5)");pairs.rows=3;pairs.maxLength=160;pairs.placeholder="12/34567";pairsLabel.append(pairs);pairsLabel.hidden=item.kind!=="sonarr";
  rec.type="checkbox";recLabel.append(rec,l("Recommandations consultatives selon mes préférences","Advisory recommendations using my preferences"));refresh.type="button";refresh.textContent=l("Actualiser la synthèse","Refresh monitoring overview");status.setAttribute("role","status");panel.append(heading,description,pairsLabel,recLabel,refresh,status,result);
  let busy=null;
  const pos=n=>Number.isSafeInteger(n)&&n>0&&n<=2147483647;
  const nonneg=n=>Number.isSafeInteger(n)&&n>=0;
  function query(){const selected=[];if(item.kind==="sonarr"){for(const line of pairs.value.split("\\n").map(x=>x.trim()).filter(Boolean)){const parts=line.split("/");if(parts.length!==2||!parts.every(x=>/^\\d+$/.test(x))||!parts.map(Number).every(pos))return null;selected.push({seriesId:Number(parts[0]),tvdbId:Number(parts[1])});}if(selected.length>5||new Set(selected.map(s=>s.seriesId)).size!==selected.length)return null;}return {source:item.id,kind:item.kind,seriesSamples:selected,recommendations:rec.checked};}
  function sync(){refresh.disabled=!!busy||group.blocked()||!query();}
  function reset(){busy?.abort();busy=null;result.replaceChildren();status.textContent="";sync();}
  function line(text){const p=el("p");p.textContent=text;result.append(p);}
  function counts(r){return r&&["monitored","unmonitored","unknown"].every(k=>nonneg(r[k]));}
  function draw(q,r){if(r.source!==item.id||r.kind!==item.kind)throw Error("identity");if(r.state==="unavailable"){status.textContent=l("Synthèse indisponible : source non vérifiée ou trop volumineuse.","Overview unavailable: unverified or oversized source.");return;}
    if(r.state!=="observed"||r.scope!=="verified-source-copies"||r.diskEvidence!=="not-checked"||!r.copies||!["total","monitored","unmonitored"].every(k=>nonneg(r.copies[k]))||r.copies.total!==r.copies.monitored+r.copies.unmonitored)throw Error("invalid");
    line(l("Copies : ","Copies: ")+r.copies.total+" · "+l("suivies ","monitored ")+r.copies.monitored+" · "+l("non suivies ","unmonitored ")+r.copies.unmonitored);
    if(item.kind==="sonarr"){const e=r.episodes;if(!e||e.scope!=="selected-series-only"||e.requested!==q.seriesSamples.length||!nonneg(e.verified)||e.verified>e.requested||!nonneg(e.totalObserved)||!counts(e.configured)||!counts(e.effective)||!nonneg(e.airedMissingUnmonitored)||!e.futurePolicy||!["all","none","unknown"].every(k=>nonneg(e.futurePolicy[k])))throw Error("episodes");line(l("Échantillon vérifié : ","Verified sample: ")+e.verified+"/"+e.requested+" · "+e.totalObserved+l(" épisodes observés"," observed episodes"));
      if(e.verified>0){const f=v=>v.monitored+" "+l("suivis","monitored")+", "+v.unmonitored+" "+l("non suivis","unmonitored")+", "+v.unknown+" "+l("inconnus","unknown");line(l("Configuré : ","Configured: ")+f(e.configured));line(l("Effectif : ","Effective: ")+f(e.effective));line(l("Épisodes diffusés, manquants et non suivis : ","Aired, missing, unmonitored episodes: ")+e.airedMissingUnmonitored);line(l("Futures saisons, politique déclarée : ","Future seasons, declared policy: ")+e.futurePolicy.all+" "+l("toutes","all")+", "+e.futurePolicy.none+" "+l("aucune","none")+", "+e.futurePolicy.unknown+" "+l("inconnue","unknown"));}
      if(e.verified<e.requested)line(l("Couverture partielle ou indisponible, pas un total.","Partial or unavailable coverage, not a total."));
    }
    const a=r.recommendations;if(!a)throw Error("recommendations");if(q.recommendations){if(a.state==="observed"){if(a.effect!=="advisory-only"||a.coverage!=="bounded-candidates-only"||a.preferences!=="checked"||!Array.isArray(a.candidates)||a.candidates.length>20)throw Error("recommendations");line(l("À examiner (conseils seulement) : ","Review (advice only): ")+a.candidates.length+(a.truncated?" · "+l("sélection bornée","bounded selection"):""));for(const c of a.candidates){const t=c.target;if(t?.kind==="film"&&item.kind==="radarr"&&pos(t.movieId)&&pos(t.tmdbId)&&c.reason==="film-file-missing-unmonitored")line(l("Film déclaré manquant et non suivi : ","Film reported missing and unmonitored: ")+t.movieId+"/"+t.tmdbId);
      else if(t?.kind==="episode"&&item.kind==="sonarr"&&q.seriesSamples.some(s=>s.seriesId===t.seriesId)&&pos(t.episodeId)&&nonneg(t.seasonNumber)&&pos(t.episodeNumber)&&["parent-unmonitored","episode-aired-missing-unmonitored"].includes(c.reason))line(l("Épisode diffusé manquant, surveillance inactive : ","Aired missing episode, monitoring inactive: ")+t.seriesId+" / S"+t.seasonNumber+"E"+t.episodeNumber+(c.reason==="parent-unmonitored"?" · "+l("série non suivie","parent unmonitored"):""));else throw Error("candidate");}}
      else line(l("Recommandations indisponibles ou préférences non autorisées.","Recommendations unavailable or preferences not authorized."));}
    status.textContent=l("Observation consultative actualisée.","Advisory observation refreshed.");
  }
  async function load(){const q=query();if(!q||group.blocked()||busy)return;result.replaceChildren();const c=new AbortController();busy=c;sync();status.textContent=l("Lecture en cours…","Reading…");try{const r=await fetchRead("/local/private-monitoring-summary",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify(q),signal:c.signal});if(c.signal.aborted||busy!==c||group.blocked()||!row.isConnected)return;if(r.status===401||r.status===403){group.sessionUnavailable();return;}if(!r.ok)throw Error("unavailable");const value=await r.json();if(busy===c&&!c.signal.aborted&&!group.blocked()&&row.isConnected)draw(q,value);}catch{if(busy===c&&!c.signal.aborted){result.replaceChildren();status.textContent=l("Synthèse non vérifiée.","Overview unverified.");}}finally{if(busy===c){busy=null;sync();}}}
  refresh.addEventListener("click",load);pairs.addEventListener("input",reset);rec.addEventListener("change",reset);panel.addEventListener("toggle",()=>{if(!panel.open)reset();});sync();
  return {panel,reset,show(s,t){if(item.kind!=="sonarr"||!pos(s)||!pos(t)||group.blocked())return;const q=query();if(!q||q.seriesSamples.some(x=>x.seriesId===s)||q.seriesSamples.length>=5)return;pairs.value=[...q.seriesSamples.map(x=>x.seriesId+"/"+x.tvdbId),s+"/"+t].join("\\n");reset();}};
}
function attachActiveReviewPanels(row,item) {
  let blocked=false;
  const panels=[],notice=document.createElement("p");
  notice.setAttribute("role","status");
  const clear=()=>{blocked=true;for(const p of panels)p.reset();};
  function denied(){clear();notice.textContent=fixtureLocale()==="fr"?"Lecture active indisponible ou autorisation retirée. Recharge la page.":"Active review unavailable or permission withdrawn. Reload the page.";}
  const fetchRead=activeReviewFetch(item,denied);
  const group={blocked:()=>blocked,sessionUnavailable:denied};
  const preference=makeActivePersonalPreferencePanel(row,item,group,(target,p)=>wanted.updatePreference(target,p));
  const quality=makePrivateQualityProfilesPanel(row,item,group,fetchRead);
  const wanted=makePrivateWantedPanel(row,item,group,quality.showProfile,quality.showTarget,fetchRead,preference.showTarget);
  const history=makePrivateHistoryPanel(row,item,group,fetchRead);
  const queue=makePrivateQueuePanel(row,item,group,history.showFromQueue,fetchRead,true);
  const evidence=makePrivateMediaEvidencePanel(row,item,group,fetchRead,true);
  const release=makePrivateReleaseSearchPanel(row,item,group,fetchRead,true);
  const automation=makeActiveMonitoringRulePanel(row,item,group);
  const monitoringSummary=makeActiveMonitoringSummaryPanel(row,item,group,fetchRead);
  if(item.kind==="radarr"){
    const radial=makePrivateRadarrPagePanel(row,item,group,id=>{evidence.selectMedia(id);release.selectMedia(id);},fetchRead);
    const preparation=makePrivateRadarrPreparationPanel(row,item,group,fetchRead),monitor=makeActiveMovieMonitoringPanel(row,item,group);
    panels.push(radial,makePrivateRadarrCollectionsPanel(row,item,group,fetchRead,id=>preparation.show(id)),makePrivateNativeLookupPanel(row,item,group,fetchRead,id=>preparation.show(id),(n,t)=>{monitor.show(n,t);automation.show(n,t);}),preparation,monitor,automation);
  }else if(item.kind==="sonarr"){const preparation=makePrivateSonarrPreparationPanel(row,item,group,fetchRead),monitor=makeActiveEpisodeMonitoringPanel(row,item,group),episodeMode=makeActiveEpisodeModePanel(row,item,group),policy=makeActiveSeriesPolicyPanel(row,item,group),seasonPolicy=makeActiveSeasonPolicyPanel(row,item,group);panels.push(makePrivateNativeLookupPanel(row,item,group,fetchRead,id=>preparation.show(id),(s,t)=>{monitor.show(s,t);episodeMode.show(s,t);policy.show(s,t);seasonPolicy.show(s,t);automation.show(s,t);monitoringSummary.show(s,t);}),preparation,monitor,episodeMode,policy,seasonPolicy,automation);}
  panels.unshift(monitoringSummary);
  panels.push(wanted,quality,preference,queue,history,evidence,release);
  row.append(notice);for(const p of panels)row.append(p.panel);
  return clear;
}
function attachCommandGateReview(){
  const section=document.createElement("section"),title=document.createElement("h3"),
    read=document.createElement("button"),prepare=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button"),note=document.createElement("p");
  const french=fixtureLocale()==="fr", phrase=(fr,en)=>french?fr:en;
  section.id="command-gate-review";
  title.textContent=phrase("Verrou de sécurité des commandes","Command safety hold");
  read.type=prepare.type=confirm.type=cancel.type="button";note.setAttribute("role","status");
  read.textContent=phrase("Vérifier le verrou de commande","Check command hold");
  prepare.textContent=phrase("Préparer la revue de migration vide","Prepare empty migration review");
  confirm.textContent=phrase("Confirmer la levée du verrou de migration","Confirm release of migration hold");
  cancel.textContent=phrase("Annuler","Cancel");
  let proof=null,deadline=0;
  function reset(){proof=null;prepare.hidden=confirm.hidden=cancel.hidden=true;}
  reset();
  function display(review){
    reset();
    if(review?.state==="migration-review"&&review.canConfirmEmptyMigration===true){
      note.textContent=phrase("Journal de migration vide. Le verrou peut être levé par confirmation explicite ; les autorisations de source et les confirmations de recherches restent indépendantes.","Empty migration journal. The hold may be released explicitly; source authorizations and launch confirmations remain independent.");
      prepare.hidden=false;
    }else if(review?.state==="migration-review"){
      note.textContent=phrase("Le journal contient un historique : cette revue ne peut pas lever le verrou.","The journal contains history: this review cannot release the hold.");
    }else if(review?.state==="restored"){
      note.textContent=phrase("Verrou de restauration : aucune levée par ce parcours.","Restoration hold: this workflow cannot release it.");
    }else if(review?.state==="fresh"||review?.state==="migration-reviewed"){
      note.textContent=review.state==="migration-reviewed"?phrase("Revue de migration enregistrée. Aucun lancement effectué.","Migration review recorded. No command was sent."):phrase("Aucun verrou de migration ou de restauration.","No migration or restoration hold.");
    }else note.textContent=phrase("État non vérifié ou autorisation indisponible.","State unverified or authorization unavailable.");
  }
  async function request(action,value){return activeSourceRequest(action,undefined,value);}
  function busy(value){read.disabled=prepare.disabled=confirm.disabled=cancel.disabled=value;}
  read.addEventListener("click",async()=>{
    reset();busy(true);
    try{const r=await request("command-gate");display(r.state==="command-gate"?r.review:null);}
    catch{display(null);}finally{busy(false);}
  });
  prepare.addEventListener("click",async()=>{
    reset();busy(true);
    try{const r=await request("command-gate-prepare");
      if(r.state==="command-gate-preview"&&r.effect==="release-empty-migration-hold-only"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(r.proof)&&Number.isSafeInteger(r.expiresInMs)&&r.expiresInMs>0&&r.expiresInMs<=120000){
        proof=r.proof;deadline=performance.now()+r.expiresInMs;confirm.hidden=cancel.hidden=false;
        note.textContent=phrase("Cette confirmation lève uniquement le verrou de migration sur un journal vide. Elle ne lance aucune recherche, ne change aucun droit et n'autorise aucun accès à une source.","This confirmation releases only the migration hold for an empty journal. It does not launch a search, change permissions or authorize source access.");
      }else display(null);
    }catch{display(null);}finally{busy(false);}
  });
  confirm.addEventListener("click",async()=>{
    if(!proof||performance.now()>=deadline||!section.isConnected){display(null);return;}
    const current=proof;reset();busy(true);
    try{const r=await request("command-gate-confirm",current);display(r.state==="command-gate-reviewed"?r.review:null);}
    catch{display(null);}finally{busy(false);}
  });
  cancel.addEventListener("click",()=>{reset();note.textContent=phrase("Revue annulée. Aucun changement.","Review cancelled. No change.");});
  section.append(title,read,prepare,confirm,cancel,note);rows.before(section);
}
function attachSystemHealth(){
  const section=document.createElement("section"),title=document.createElement("h3"),read=document.createElement("button"),status=document.createElement("p"),jobs=document.createElement("ul");
  section.id="system-health-summary";
  const label=(fr,en)=>fixtureLocale()==="en"?en:fr;
  title.textContent=label("Supervision ArrPilot","ArrPilot system health");read.type="button";read.textContent=label("Consulter l’état du système","Read system health");status.setAttribute("role","status");
  read.addEventListener("click",async()=>{
    read.disabled=true;status.textContent=label("Lecture de l’état du système…","Reading system status…");jobs.replaceChildren();
    try{
      const data=await activeSourceRequest("system-health"),r=data.result;
      if(!section.isConnected)return;
      if(data.state!=="system-health"||!r?.database||!r?.process||!r?.runtime||!r?.sources)throw Error("unavailable");
      const mb=v=>Math.round(v/(1024*1024))+" MiB";
      status.textContent=label("Processus actif depuis","Process running for")+" "+Math.floor(r.process.uptimeSeconds/60)+" min · "+label("Mémoire","Memory")+" "+mb(r.process.rssBytes)+" · SQLite "+r.database.journalMode.toUpperCase()+" · "+label("Base allouée","DB allocated")+" "+mb(r.database.allocatedBytes)+" · "+label("Sources actives","Active sources")+" "+r.sources.enabled+" · "+label("états inconnus","unknown")+" "+r.sources.unknown+" · "+label("alertes","alerts")+" "+r.activeAlerts;
      for(const [name,value] of [[label("Planificateur","Scheduler"),r.runtime.scheduler],[label("Collecteur de santé","Health collector"),r.runtime.collector]]){
        const li=document.createElement("li");li.textContent=name+" : "+(!value||!value.installed?label("Non installé","Not installed"):value.running?label("En cours","Running"):label("Installé","Installed"))+(value?.lastFinishedAtMs?" · "+label("Dernier cycle","Last cycle")+" "+new Date(value.lastFinishedAtMs).toLocaleString(fixtureLocale()):"")+(value?.lastOutcome==="callback-threw"?" · "+label("Erreur du cycle","Cycle error"):"");jobs.append(li);
      }
      const li=document.createElement("li");li.textContent="MCP : "+(r.runtime.mcpAvailable?label("Actif","Active"):label("Non installé","Not installed"));jobs.append(li);
      const backup=document.createElement("li"),proof=r.runtime.backup;
      const backupLabel=({verified:label("Archive vérifiée","Verified archive"),pending:label("En attente","Pending"),failed:label("Échec","Failed"),"missing-or-changed":label("Archive absente ou modifiée","Archive missing or changed"),unknown:label("état inconnu","unknown")})[r.runtime.backupStatus]||label("état inconnu","unknown");
      backup.textContent=label("Sauvegarde :","Backup status:")+" "+backupLabel+(proof?.lastSuccessAtMs?" · "+label("Dernière vérification réussie","Last successful verification")+" "+new Date(proof.lastSuccessAtMs).toLocaleString(fixtureLocale()):"")+(proof?.archiveEvidence==="missing-or-changed"?" · "+label("Archive absente ou modifiée","Archive missing or changed"):"")+(proof?.overdue?" · "+label("Retard > 48 h","Overdue > 48 h"):"");jobs.append(backup);
      if(r.notifications){const notice=document.createElement("li");notice.textContent=label("Notifications système non lues","Unread system notifications")+" : "+r.notifications.unread;jobs.append(notice);for(const n of r.notifications.items||[]){if(n.code!=="web-password-throttled"&&n.code!=="web-totp-throttled")continue;const alert=document.createElement("li");alert.textContent=(n.code==="web-password-throttled"?label("Échecs répétés du mot de passe : limitation activée","Repeated password failures: rate limit reached"):label("Échecs répétés du second facteur : limitation activée","Repeated second-factor failures: rate limit reached"))+" · "+new Date(n.observedAtMs).toLocaleString(fixtureLocale());jobs.append(alert);}}
      if(r.notificationDelivery){const delivery=document.createElement("li"),v=r.notificationDelivery;delivery.textContent=label("Diffusion externe","External delivery")+" · "+label("En attente","Pending")+" "+v.pending+" · "+label("Acceptées par transport","Transport accepted")+" "+v.accepted+" · "+label("Échecs","Failed")+" "+v.failed+" · "+label("Résultat inconnu","Unknown")+" "+v.unknown;jobs.append(delivery);}


    }catch{status.textContent=label("Supervision système indisponible ou autorisation retirée.","System health unavailable or authorization withdrawn.");}finally{read.disabled=false;}
  });
  const statsRead=document.createElement("button"),statsDays=document.createElement("select"),statsStatus=document.createElement("p"),statsRows=document.createElement("ul");
  statsRead.type="button";statsRead.textContent=label("Consulter les statistiques MCP","Read MCP statistics");
  statsDays.setAttribute("aria-label",label("Période des statistiques MCP","MCP statistics period"));
  for(const d of [1,7,30,365])statsDays.add(new Option(d+" "+label("jours UTC","UTC days"),String(d)));
  statsDays.value="7";statsStatus.setAttribute("role","status");
  statsDays.addEventListener("change",()=>{statsStatus.textContent="";statsRows.replaceChildren();});
  statsRead.addEventListener("click",async()=>{
    statsRead.disabled=statsDays.disabled=true;statsRows.replaceChildren();statsStatus.textContent=label("Lecture des statistiques…","Reading statistics…");
    try{
      const days=Number(statsDays.value);
      const response=await fetch("${activeArrConnectionsPath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"system-mcp-statistics",days})});
      if(!response.ok)throw Error("unavailable");
      const data=await response.json(),r=data.result;
      if(!section.isConnected)return;
      if(data.state!=="system-mcp-statistics"||r.days!==days||r.basis!=="executed-tool-callbacks-only"||!r.summary||!Array.isArray(r.tools)||!Array.isArray(r.clients)||!Array.isArray(r.actors))throw Error("unavailable");
      statsStatus.textContent=r.summary.calls+" "+label("outils exécutés","tool callbacks")+" · "+r.summary.errors+" "+label("erreurs","errors")+" · "+label("Latence moyenne","Mean latency")+" "+(r.summary.latencyMeanMs===null?label("inconnue","unknown"):Math.round(r.summary.latencyMeanMs)+" ms")+". "+label("Refus avant exécution non comptés.","Denials before callback execution are not counted.");
      for(const [name,group] of [[label("Outils","Tools"),r.tools],[label("Clients OAuth","OAuth clients"),r.clients],[label("Comptes (identifiants)","Accounts (IDs)"),r.actors]])for(const row of group){const li=document.createElement("li");li.textContent=name+" · "+row.key+" : "+row.calls+" "+label("appels","calls")+" / "+row.errors+" "+label("erreurs","errors");statsRows.append(li);}
    }catch{statsStatus.textContent=label("Statistiques indisponibles ou autorisation retirée.","Statistics unavailable or authorization withdrawn.");}finally{statsRead.disabled=statsDays.disabled=false;}
  });
  const deliveryTitle=document.createElement("h4"),deliveryRead=document.createElement("button"),deliveryStatus=document.createElement("p"),deliveryRows=document.createElement("ul");
  deliveryTitle.textContent=label("Diffusion externe des notifications","External notification delivery");deliveryRead.type="button";deliveryRead.textContent=label("Examiner les destinations opérateur","Review operator destinations");deliveryStatus.setAttribute("role","status");deliveryRows.setAttribute("aria-label",label("Destinations de diffusion","Delivery destinations"));
  async function deliveryRequest(input){
    const res=await fetch("${activeArrConnectionsPath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify(input)});
    if(!res.ok)throw Error("denied");return res.json();
  }
  async function reviewDelivery(){
    deliveryRead.disabled=true;deliveryRows.replaceChildren();deliveryStatus.textContent=label("Lecture des destinations…","Reading destinations…");
    try{
      const data=await deliveryRequest({action:"notification-delivery-list"});
      if(data.state!=="notification-delivery-list"||!Array.isArray(data.routes))throw Error("denied");
      deliveryStatus.textContent=data.routes.length?label("Vérifier la destination avant toute activation. Les notifications futures peuvent être envoyées.","Verify the destination before activation. Future notifications may be sent."):label("Aucune destination opérateur.","No operator destinations.");
      for(const route of data.routes){
        const li=document.createElement("li"),desc=document.createElement("p"),confirm=document.createElement("input"),confirmation=document.createElement("label"),activate=document.createElement("button"),disable=document.createElement("button");
        desc.textContent=route.channel.toUpperCase()+" · "+route.destination+" · "+label("Compte destinataire","Recipient account")+" "+route.recipientActor+" · "+label("Source","Source")+" "+(route.source||label("Système","System"))+" · "+label("Route","Route")+" "+route.id+" · "+route.mode+" · "+route.timeZone+" "+route.hour+" h · "+label("Empreinte","Fingerprint")+" "+route.digest+" · "+(route.approved?label("Approuvée","Approved"):label("Non approuvée","Not approved"));confirm.type="checkbox";confirmation.append(confirm," "+label("Je confirme cette destination exacte et sa diffusion future.","I confirm this exact destination and future delivery."));
        activate.type=disable.type="button";activate.textContent=label("Approuver la diffusion","Approve delivery");disable.textContent=label("Désactiver","Disable");activate.disabled=true;disable.disabled=!route.approved;
        confirm.addEventListener("change",()=>{activate.disabled=!confirm.checked||!route.activationCurrent||route.approved;});
        activate.addEventListener("click",async()=>{if(!confirm.checked)return;activate.disabled=true;try{const result=await deliveryRequest({action:"notification-delivery-approve",routeId:route.id,routeDigest:route.digest});if(result.state!=="notification-delivery-approved")throw Error("denied");await reviewDelivery();}catch{deliveryStatus.textContent=label("Approbation refusée ou configuration modifiée.","Approval denied or configuration changed.");}});
        disable.addEventListener("click",async()=>{disable.disabled=true;try{const result=await deliveryRequest({action:"notification-delivery-disable",routeId:route.id});if(result.state!=="notification-delivery-disabled")throw Error("denied");await reviewDelivery();}catch{deliveryStatus.textContent=label("Désactivation refusée.","Disable denied.");disable.disabled=false;}});
        const testConfirm=document.createElement("input"),testLabel=document.createElement("label"),sendTest=document.createElement("button"),testReceipt=document.createElement("p");
        testConfirm.type="checkbox";testLabel.append(testConfirm," "+label("J'autorise un message de test unique à cette destination.","I authorize one test message to this destination."));sendTest.type="button";sendTest.textContent=label("Mettre le test en file","Queue test");sendTest.disabled=true;
        const testStates={pending:label("En attente","Pending"),reserved:label("Réservé","Reserved"),dispatching:label("En cours","Dispatching"),accepted:label("Accepté par le transport","Transport accepted"),failed:label("Échec","Failed"),unknown:label("Résultat inconnu","Unknown"),cancelled:label("Annulé","Cancelled")};
        testReceipt.textContent=route.lastTest?label("Dernier test","Last test")+" · "+(testStates[route.lastTest.state]||label("Inconnu","Unknown"))+" · "+new Date(route.lastTest.updatedAtMs).toLocaleString(fixtureLocale()):label("Aucun test enregistré.","No test recorded.");
        testConfirm.disabled=!route.approved||!route.activationCurrent;testConfirm.addEventListener("change",()=>{sendTest.disabled=!testConfirm.checked||testConfirm.disabled;});
        sendTest.addEventListener("click",async()=>{if(!testConfirm.checked||testConfirm.disabled)return;sendTest.disabled=true;testConfirm.checked=false;try{const result=await deliveryRequest({action:"notification-delivery-test",routeId:route.id,routeDigest:route.digest});if(result.state!=="notification-delivery-test-queued")throw Error("denied");await reviewDelivery();}catch{deliveryStatus.textContent=label("Test refusé : vérifier autorisation, destination et délai entre tests.","Test denied: check approval, destination and test interval.");}});
        li.append(desc,confirmation,activate,disable,testReceipt,testLabel,sendTest);deliveryRows.append(li);
      }
    }catch{deliveryStatus.textContent=label("Diffusion non configurée ou autorisation retirée.","Delivery not configured or authorization withdrawn.");}finally{deliveryRead.disabled=false;}
  }
  deliveryRead.addEventListener("click",reviewDelivery);
  section.append(title,read,status,jobs,deliveryTitle,deliveryRead,deliveryStatus,deliveryRows);rows.before(section);
  const statsWidget=document.createElement("li"),statsTitle=document.createElement("h3");statsTitle.textContent=label("Statistiques MCP","MCP statistics");statsWidget.append(statsTitle,statsDays,statsRead,statsStatus,statsRows);return statsWidget;
}
function attachMediaAdditionAccess(row,item,monitor=false){
  const series=item.kind==="sonarr",prefix=monitor?(series?"episode-monitoring":"movie-monitoring"):series?"series-addition":"movie-addition";
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en,section=document.createElement("section"),status=document.createElement("p"),read=document.createElement("button"),prepare=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button");
  read.type=prepare.type=confirm.type=cancel.type="button";read.textContent=monitor?(series?l("Vérifier l’autorisation de surveillance des épisodes","Check episode monitoring access"):l("Vérifier l’autorisation de surveillance des films","Check movie monitoring access")):series?l("Vérifier l’autorisation d’ajout de séries","Check series addition access"):l("Vérifier l’autorisation d’ajout de films","Check movie addition access");confirm.textContent=l("Confirmer le changement d’autorisation","Confirm access change");cancel.textContent=l("Annuler","Cancel");status.setAttribute("role","status");let enabled=null,held=false,proof=null,deadline=0;
  function clear(){proof=null;confirm.hidden=cancel.hidden=true;}function sync(){prepare.hidden=enabled===null;prepare.disabled=enabled===false&&held;prepare.textContent=monitor?(series?(enabled?l("Retirer l’autorisation de surveillance des épisodes","Revoke episode monitoring access"):l("Autoriser la surveillance des épisodes","Allow episode monitoring")):(enabled?l("Retirer l’autorisation de surveillance des films","Revoke movie monitoring access"):l("Autoriser la surveillance des films","Allow movie monitoring"))):series?(enabled?l("Retirer l’autorisation d’ajout de séries","Revoke series addition access"):l("Autoriser l’ajout de séries","Allow series addition")):(enabled?l("Retirer l’autorisation d’ajout de films","Revoke movie addition access"):l("Autoriser l’ajout de films","Allow movie addition"));}
  function reset(){clear();enabled=null;held=false;sync();}reset();
  read.addEventListener("click",async()=>{reset();read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-status",item.id);if(!row.isConnected||r.state!==prefix+"-access-status"||typeof r.enabled!=="boolean"||typeof r.writeHeld!=="boolean")throw Error("unavailable");enabled=r.enabled;held=r.writeHeld;status.textContent=monitor?(enabled?l("Surveillance exacte autorisée ; chaque modification exige une confirmation.","Exact monitoring enabled; each change requires confirmation."):l("Surveillance exacte non autorisée.","Exact monitoring not authorized.")):series?(enabled?l("Ajout de séries non surveillées autorisé ; chaque série exige encore une confirmation.","Unmonitored series additions enabled; each series still requires confirmation."):l("Ajout de séries non autorisé.","Series additions not authorized.")):(enabled?l("Ajout explicite autorisé ; chaque film exige encore une confirmation.","Explicit movie additions enabled; each movie still requires confirmation."):l("Ajout de films non autorisé.","Movie additions not authorized."));if(held)status.textContent+=" · "+l("Verrou des écritures actif.","Write hold active.");sync();}catch{status.textContent=l("Autorisation indisponible.","Access unavailable.");}finally{read.disabled=false;}});
  cancel.addEventListener("click",()=>{clear();status.textContent=l("Action annulée.","Action cancelled.");});
  prepare.addEventListener("click",async()=>{if(enabled===null||!enabled&&held)return;clear();prepare.disabled=read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-prepare",item.id,undefined,undefined,undefined,undefined,!enabled);if(!row.isConnected||r.state!==prefix+"-access-preview"||r.enable===enabled||typeof r.proof!=="string"||r.expiresInMs!==120000)throw Error("unavailable");proof=r.proof;deadline=performance.now()+r.expiresInMs;status.textContent=monitor?(series?(enabled?l("Retirer ce droit interdit les nouvelles modifications sans changer les épisodes existants.","Revoking prevents new changes without changing existing episodes."):l("Autoriser seulement la surveillance exacte confirmée des épisodes ; Sonarr peut récupérer des contenus ultérieurement. Aucun changement maintenant.","Allow only confirmed exact monitoring changes; Sonarr may later acquire content. No change now.")):(enabled?l("Retirer ce droit interdit les nouvelles modifications sans changer les films existants.","Revoking prevents new changes without changing existing movies."):l("Autoriser seulement la surveillance exacte confirmée des films ; Radarr peut récupérer des contenus ultérieurement. Aucun changement maintenant.","Allow only confirmed exact movie monitoring changes; Radarr may later acquire content. No change now."))):series?(enabled?l("Retirer ce droit interdit les nouveaux ajouts. Aucune série ni fichier existant n’est supprimé.","Revoking prevents new additions. No existing series or file is removed."):l("Autoriser uniquement les inscriptions explicitement confirmées de séries non surveillées, sans recherche. Aucun ajout maintenant.","Allow only explicitly confirmed registrations of unmonitored series, without search. Nothing is added now.")):(enabled?l("Retirer ce droit interdit les nouveaux ajouts. Aucun film ni fichier existant n’est supprimé.","Revoking prevents new additions. No existing movie or file is removed."):l("Autoriser uniquement les ajouts explicitement confirmés. Un film surveillé ou une recherche choisie peut déclencher des téléchargements futurs. Aucun ajout maintenant.","Allow explicitly confirmed additions only. Monitoring or chosen search may later cause downloads. Nothing is added now."));confirm.hidden=cancel.hidden=false;}catch{status.textContent=l("Autorisation indisponible.","Access unavailable.");}finally{read.disabled=false;sync();}});
  confirm.addEventListener("click",async()=>{if(!proof||performance.now()>=deadline||enabled===null){clear();status.textContent=l("Revue expirée, recommence.","Review expired; start again.");return;}const ref=proof,target=!enabled;clear();prepare.disabled=read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-confirm",item.id,ref,undefined,undefined,undefined,target);if(r.state!==prefix+"-access-changed"||r.enabled!==target)throw Error("unavailable");await load();}catch{reset();status.textContent=l("Changement non confirmé, vérifie à nouveau.","Change unconfirmed; check again.");}finally{read.disabled=false;sync();}});
  section.append(read,prepare,confirm,cancel,status);row.append(section);
}
function attachSeriesPolicyAccess(row,item){
  const prefix="series-policy";
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en,section=document.createElement("section"),status=document.createElement("p"),read=document.createElement("button"),prepare=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button");
  read.type=prepare.type=confirm.type=cancel.type="button";read.textContent=l("Vérifier l’autorisation de politique de suivi","Check series policy access");confirm.textContent=l("Confirmer le changement d’autorisation","Confirm access change");cancel.textContent=l("Annuler","Cancel");status.setAttribute("role","status");let enabled=null,held=false,proof=null,deadline=0;
  function clear(){proof=null;confirm.hidden=cancel.hidden=true;}function sync(){prepare.hidden=enabled===null;prepare.disabled=enabled===false&&held;prepare.textContent=enabled?l("Retirer l’autorisation de politique de suivi","Revoke series policy access"):l("Autoriser la politique de suivi","Allow series policy");}
  function reset(){clear();enabled=null;held=false;sync();}reset();
  read.addEventListener("click",async()=>{reset();read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-status",item.id);if(!row.isConnected||r.state!==prefix+"-access-status"||typeof r.enabled!=="boolean"||typeof r.writeHeld!=="boolean")throw Error("unavailable");enabled=r.enabled;held=r.writeHeld;status.textContent=enabled?l("Politique de suivi autorisée ; chaque changement exige une confirmation.","Series policy enabled; each change requires confirmation."):l("Politique de suivi non autorisée.","Series policy not authorized.");if(held)status.textContent+=" · "+l("Verrou des écritures actif.","Write hold active.");sync();}catch{status.textContent=l("Autorisation indisponible.","Access unavailable.");}finally{read.disabled=false;}});
  cancel.addEventListener("click",()=>{clear();status.textContent=l("Action annulée.","Action cancelled.");});
  prepare.addEventListener("click",async()=>{if(enabled===null||!enabled&&held)return;clear();prepare.disabled=read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-prepare",item.id,undefined,undefined,undefined,undefined,!enabled);if(!row.isConnected||r.state!==prefix+"-access-preview"||r.enable===enabled||typeof r.proof!=="string"||r.expiresInMs!==120000)throw Error("unavailable");proof=r.proof;deadline=performance.now()+r.expiresInMs;status.textContent=enabled?l("Retirer ce droit ne modifie aucune série.","Revocation changes no series."):l("Autoriser les changements explicites du suivi global ou des futures saisons, sans recherche ni déplacement de fichiers. Aucun changement maintenant.","Allow explicit global or future-season policy changes, without search or file move. No change now.");confirm.hidden=cancel.hidden=false;}catch{status.textContent=l("Autorisation indisponible.","Access unavailable.");}finally{read.disabled=false;sync();}});
  confirm.addEventListener("click",async()=>{if(!proof||performance.now()>=deadline||enabled===null){clear();status.textContent=l("Revue expirée, recommence.","Review expired; start again.");return;}const ref=proof,target=!enabled;clear();prepare.disabled=read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-confirm",item.id,ref,undefined,undefined,undefined,target);if(r.state!==prefix+"-access-changed"||r.enabled!==target)throw Error("unavailable");await load();}catch{reset();status.textContent=l("Changement non confirmé, vérifie à nouveau.","Change unconfirmed; check again.");}finally{read.disabled=false;sync();}});
  section.append(read,prepare,confirm,cancel,status);row.append(section);
}
function attachSeasonPolicyAccess(row,item){
  const prefix="season-policy";
  const french=fixtureLocale()==="fr",l=(fr,en)=>french?fr:en,section=document.createElement("section"),status=document.createElement("p"),read=document.createElement("button"),prepare=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button");
  read.type=prepare.type=confirm.type=cancel.type="button";read.textContent=l("Vérifier l’autorisation du suivi de saison","Check season flag access");confirm.textContent=l("Confirmer le changement d’autorisation","Confirm access change");cancel.textContent=l("Annuler","Cancel");status.setAttribute("role","status");let enabled=null,held=false,proof=null,deadline=0;
  function clear(){proof=null;confirm.hidden=cancel.hidden=true;}function sync(){prepare.hidden=enabled===null;prepare.disabled=enabled===false&&held;prepare.textContent=enabled?l("Retirer l’autorisation du suivi de saison","Revoke season flag access"):l("Autoriser le suivi de saison","Allow season flag");}
  function reset(){clear();enabled=null;held=false;sync();}reset();
  read.addEventListener("click",async()=>{reset();read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-status",item.id);if(!row.isConnected||r.state!==prefix+"-access-status"||typeof r.enabled!=="boolean"||typeof r.writeHeld!=="boolean")throw Error("unavailable");enabled=r.enabled;held=r.writeHeld;status.textContent=enabled?l("Suivi de saison autorisé ; chaque changement exige une confirmation.","Season flag enabled; each change requires confirmation."):l("Suivi de saison non autorisé.","Season flag not authorized.");if(held)status.textContent+=" · "+l("Verrou des écritures actif.","Write hold active.");sync();}catch{status.textContent=l("Autorisation indisponible.","Access unavailable.");}finally{read.disabled=false;}});
  cancel.addEventListener("click",()=>{clear();status.textContent=l("Action annulée.","Action cancelled.");});
  prepare.addEventListener("click",async()=>{if(enabled===null||!enabled&&held)return;clear();prepare.disabled=read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-prepare",item.id,undefined,undefined,undefined,undefined,!enabled);if(!row.isConnected||r.state!==prefix+"-access-preview"||r.enable===enabled||typeof r.proof!=="string"||r.expiresInMs!==120000)throw Error("unavailable");proof=r.proof;deadline=performance.now()+r.expiresInMs;status.textContent=enabled?l("Retirer ce droit ne modifie aucune série.","Revocation changes no series."):l("Autoriser les changements explicites des drapeaux de saisons existantes, sans modifier les épisodes existants ni rechercher ou déplacer de fichiers. Aucun changement maintenant.","Allow explicit existing season flag changes without changing existing episodes, searching or moving files. No change now.");confirm.hidden=cancel.hidden=false;}catch{status.textContent=l("Autorisation indisponible.","Access unavailable.");}finally{read.disabled=false;sync();}});
  confirm.addEventListener("click",async()=>{if(!proof||performance.now()>=deadline||enabled===null){clear();status.textContent=l("Revue expirée, recommence.","Review expired; start again.");return;}const ref=proof,target=!enabled;clear();prepare.disabled=read.disabled=true;try{const r=await activeSourceRequest(prefix+"-access-confirm",item.id,ref,undefined,undefined,undefined,target);if(r.state!==prefix+"-access-changed"||r.enabled!==target)throw Error("unavailable");await load();}catch{reset();status.textContent=l("Changement non confirmé, vérifie à nouveau.","Change unconfirmed; check again.");}finally{read.disabled=false;sync();}});
  section.append(read,prepare,confirm,cancel,status);row.append(section);
}
function makeDashboardLayoutController(initial){
 const l=(fr,en)=>fixtureLocale()==="fr"?fr:en,host=document.createElement("section"),title=document.createElement("h2"),help=document.createElement("p"),editor=document.createElement("details"),editorTitle=document.createElement("summary"),editorNote=document.createElement("p"),controls=document.createElement("div"),globalHost=document.createElement("ul");
 host.id="dashboard-layout-preferences";title.textContent=l("Tableau de bord personnel","Personal dashboard");host.setAttribute("aria-label",title.textContent);
 help.textContent=l("Personnalisez les widgets de vos sources actives. Les réglages de sécurité, droits et commandes restent toujours accessibles. Aucun accès Arr supplémentaire n’est accordé.","Customize the widgets of your active sources. Security, grants and command controls always remain accessible. No additional Arr access is granted.");
 editorTitle.textContent=l("Personnaliser les widgets","Customize widgets");editorNote.setAttribute("role","status");globalHost.setAttribute("aria-label",l("Widgets globaux","Global widgets"));
 const keysGlobal=${JSON.stringify(dashboardGlobalWidgets)},keysSource=${JSON.stringify(dashboardSourceWidgets)},keys=[...keysGlobal,...keysSource];
 const names={"library-overview":l("Médiathèque unifiée","Unified library"),"source-diagnostics-group":l("Diagnostic comparé","Compared diagnosis"),"mcp-statistics":l("Statistiques MCP","MCP statistics"),"source-health":l("Santé et notifications","Health and notifications"),downloads:l("Téléchargements","Downloads"),"library-statistics":l("Statistiques de bibliothèque","Library statistics"),"library-growth":l("Historique de bibliothèque","Library growth"),taste:l("Préférences et recommandations","Preferences and recommendations"),lists:l("Listes personnelles","Personal lists"),watch:l("Visionnage déclaré","Declared viewing"),diagnostics:l("Diagnostic de la source","Source diagnosis"),reports:l("Rapports de diagnostic","Diagnostic reports"),incidents:l("Incidents","Incidents")};
 const defaults=()=>keys.map(key=>({key,visible:true})),clone=widgets=>widgets.map(w=>({...w}));
 const validWidgets=widgets=>Array.isArray(widgets)&&widgets.length===keys.length&&new Set(widgets.map(w=>w?.key)).size===keys.length&&widgets.every((w,i)=>w&&Object.keys(w).length===2&&keys.includes(w.key)&&typeof w.visible==="boolean"&&(i<keysGlobal.length)===keysGlobal.includes(w.key));
 const validLayout=x=>x&&validWidgets(x.widgets)&&Number.isSafeInteger(x.version)&&x.version>=0&&x.version<=2147483647&&(x.version===0?x.updatedAtMs===null&&JSON.stringify(x.widgets)===JSON.stringify(defaults()):Number.isSafeInteger(x.updatedAtMs)&&x.updatedAtMs>0);
 let saved=validLayout(initial)?{version:initial.version,widgets:clone(initial.widgets)}:null,draft=clone(saved?.widgets??defaults()),busy=false;
 const registrations=[];
 const button=(caption,run)=>{const b=document.createElement("button");b.type="button";b.textContent=caption;b.addEventListener("click",run);return b;};
 const refresh=button(l("Relire la disposition","Read layout"),()=>void request("dashboard-layout-read"));
 const save=button(l("Enregistrer la disposition","Save layout"),()=>void request("dashboard-layout-save"));
 const reset=button(l("Réinitialiser la disposition","Reset layout"),()=>void request("dashboard-layout-reset"));
 const cancel=button(l("Annuler les changements","Cancel changes"),()=>{draft=clone(saved?.widgets??defaults());apply();editorNote.textContent=l("Changements annulés.","Changes canceled.");render();});
 function changed(){return !!saved&&JSON.stringify(saved.widgets)!==JSON.stringify(draft);}
 function apply(){for(const r of registrations){for(const widget of draft){const panel=r.nodes[widget.key];if(!panel)continue;panel.hidden=!widget.visible;r.container.append(panel);}}}
 function syncButtons(){refresh.disabled=busy;save.disabled=busy||!saved||!changed()||saved.version>=2147483647;reset.disabled=busy||!saved||saved.version>=2147483647;cancel.disabled=busy||!changed();}
 function render(focusKey,focusAction){
  controls.replaceChildren();
  for(const [caption,scope] of [[l("Globaux","Global"),keysGlobal],[l("Par source","Per source"),keysSource]]){
   const heading=document.createElement("h4"),ordered=document.createElement("ol");heading.textContent=caption;controls.append(heading,ordered);
   const scoped=draft.filter(w=>scope.includes(w.key));
   for(const [index,w] of scoped.entries()){
    const item=document.createElement("li"),label=document.createElement("label"),box=document.createElement("input"),up=button(l("Monter","Move up")+" "+names[w.key],()=>move(w.key,-1)),down=button(l("Descendre","Move down")+" "+names[w.key],()=>move(w.key,1));
    up.setAttribute("aria-label",l("Monter","Move up")+" "+names[w.key]);up.textContent=l("Monter","Move up");down.setAttribute("aria-label",l("Descendre","Move down")+" "+names[w.key]);down.textContent=l("Descendre","Move down");
    box.type="checkbox";box.checked=w.visible;label.append(box," "+names[w.key]);box.disabled=up.disabled=down.disabled=busy||!saved;up.disabled=up.disabled||index===0;down.disabled=down.disabled||index===scoped.length-1;
    box.addEventListener("change",()=>{const v=draft.find(v=>v.key===w.key);if(v&&saved&&!busy){v.visible=box.checked;apply();syncButtons();editorNote.textContent=l("Aperçu non enregistré.","Unsaved preview.");}});
    item.append(label," ",up," ",down);ordered.append(item);
    if(w.key===focusKey){const target=focusAction==="up"?up:down;queueMicrotask(()=>{if(host.isConnected)(target.disabled?box:target).focus();});}
   }
  }
  syncButtons();
 }
 function move(key,delta){if(busy||!saved)return;const i=draft.findIndex(w=>w.key===key),j=i+delta;if(i<0||j<0||j>=draft.length||keysGlobal.includes(draft[i].key)!==keysGlobal.includes(draft[j].key))return;[draft[i],draft[j]]=[draft[j],draft[i]];apply();editorNote.textContent=l("Aperçu non enregistré.","Unsaved preview.");render(key,delta<0?"up":"down");}
 async function request(action){
  if(busy||action!=="dashboard-layout-read"&&!saved)return;
  const previous=saved,requested=clone(draft),expectedVersion=saved?.version;
  const body=action==="dashboard-layout-read"?{action}:action==="dashboard-layout-reset"?{action,expectedVersion}:{action,expectedVersion,widgets:requested};
  busy=true;render();editorNote.textContent=l("Lecture ou enregistrement…","Reading or saving…");
  try{
   const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify(body)});
   if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;if(!host.isConnected)return;if(data.state!=="dashboard-layout")throw Error("unavailable");
   if(r?.state==="conflict"){saved=null;draft=clone(previous?.widgets??defaults());apply();editorNote.textContent=l("Préférence modifiée ailleurs. Relisez avant de modifier.","Layout changed elsewhere. Read again before editing.");return;}
   if(!validLayout(r?.layout)||action==="dashboard-layout-read"&&r.state!=="visible"||action!=="dashboard-layout-read"&&(r.state!=="saved"||r.layout.version!==expectedVersion+1||JSON.stringify(r.layout.widgets)!==JSON.stringify(action==="dashboard-layout-reset"?defaults():requested)))throw Error("invalid");
   saved={version:r.layout.version,widgets:clone(r.layout.widgets)};draft=clone(saved.widgets);apply();editorNote.textContent=action==="dashboard-layout-read"?l("Disposition lue.","Layout read."):l("Disposition enregistrée.","Layout saved.");
  }catch{if(host.isConnected){saved=null;draft=clone(previous?.widgets??defaults());apply();editorNote.textContent=l("Disposition indisponible ou enregistrement non confirmé. Relisez.","Layout unavailable or save unconfirmed. Read again.");}}
  finally{busy=false;if(host.isConnected)render();}
 }
 editor.append(editorTitle,controls,refresh,save,reset,cancel,editorNote);host.append(title,help,editor,globalHost);rows.before(host);
 editorNote.textContent=saved?"":l("Relisez vos préférences pour personnaliser la disposition.","Read your preferences to customize layout.");render();
 return{globalHost,register(container,nodes){registrations.push({container,nodes});apply();}};
}
function makeLibraryOverviewPanel(items){
 const l=(fr,en)=>fixtureLocale()==="fr"?fr:en,host=document.createElement("li"),panel=document.createElement("section"),title=document.createElement("h3"),help=document.createElement("p"),first=document.createElement("select"),second=document.createElement("select"),filter=document.createElement("select"),duplicate=document.createElement("input"),duplicateLabel=document.createElement("label"),read=document.createElement("button"),exportPage=document.createElement("button"),status=document.createElement("p"),sourceRows=document.createElement("ul"),workRows=document.createElement("ul"),previous=document.createElement("button"),next=document.createElement("button");
 title.textContent=l("Médiathèque unifiée","Unified library");panel.setAttribute("aria-label",title.textContent);
 help.textContent=l("Œuvres identifiées distinctes et exemplaires observés dans une ou deux sources. Le stockage est déclaré par source, aucun total physique. Les identités inconnues sont exclues des comptes uniques.","Distinct identified works and observed copies in one or two sources. Storage is source-declared, no physical total. Unknown identities are excluded from unique counts.");
 first.setAttribute("aria-label",l("Première source de bibliothèque","First library source"));second.setAttribute("aria-label",l("Deuxième source de bibliothèque (facultative)","Second library source (optional)"));filter.setAttribute("aria-label",l("Type d’œuvre","Work type"));
 second.add(new Option(l("Aucune","None"),""));for(const item of items){first.add(new Option(item.name+" · "+item.kind,item.id));second.add(new Option(item.name+" · "+item.kind,item.id));}
 for(const [v,c] of [["all",l("Tous","All")],["film",l("Films","Movies")],["series",l("Séries","Series")]])filter.add(new Option(c,v));duplicate.type="checkbox";duplicateLabel.append(duplicate," "+l("Doublons entre sources seulement","Cross-source duplicates only"));
 read.type=exportPage.type=previous.type=next.type="button";read.textContent=l("Lire la médiathèque","Read library");exportPage.textContent=l("Exporter la page JSON","Export JSON page");previous.textContent=l("Page précédente","Previous page");next.textContent=l("Page suivante","Next page");status.setAttribute("role","status");sourceRows.setAttribute("aria-label",l("Couverture par source","Source coverage"));workRows.setAttribute("aria-label",l("Œuvres identifiées","Identified works"));
 let active,shownPage=1,versionController;
 const versionPanel=document.createElement("section"),versionTitle=document.createElement("h4"),versionStatus=document.createElement("p"),versionSources=document.createElement("ul"),versionRows=document.createElement("ul"),versionNav=document.createElement("div");
 versionTitle.textContent=l("Comparaison des exemplaires","Copy comparison");versionPanel.setAttribute("aria-label",versionTitle.textContent);versionPanel.hidden=true;versionStatus.setAttribute("role","status");versionPanel.append(versionTitle,versionStatus,versionSources,versionRows,versionNav);
 function clearVersions(){versionController?.abort();versionController=undefined;versionPanel.hidden=true;versionStatus.textContent="";versionSources.replaceChildren();versionRows.replaceChildren();versionNav.replaceChildren();}
 const selection=()=>[first.value,...(second.value?[second.value]:[])];
 const validSelection=()=>!!first.value&&first.value!==second.value;
 const integer=(n,max=20000)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
 const searchPanel=document.createElement("details"),searchSummary=document.createElement("summary"),searchControls=document.createElement("div"),searchRead=document.createElement("button"),searchNext=document.createElement("button"),searchExport=document.createElement("button"),searchExportCsv=document.createElement("button"),searchStatus=document.createElement("p"),searchCoverage=document.createElement("ul"),searchRows=document.createElement("ul");
 searchSummary.textContent=l("Recherche avancée dans la bibliothèque","Advanced local library search");searchPanel.append(searchSummary,searchControls,searchRead,searchStatus,searchCoverage,searchRows,searchNext,searchExport,searchExportCsv);searchStatus.setAttribute("role","status");searchRead.type=searchNext.type=searchExport.type=searchExportCsv.type="button";searchRead.textContent=l("Rechercher","Search");searchNext.textContent=l("Page suivante","Next page");searchExport.textContent=l("Exporter les résultats JSON","Export results JSON");searchExportCsv.textContent=l("Exporter les résultats CSV","Export results CSV");
 let searchController,searchCursor,searchCurrentCursor,searchLastQuery;
 const searchFields={};
 function field(key,caption,type,choices=[]){const label=document.createElement("label"),control=document.createElement(type==="select"?"select":"input");label.textContent=caption;label.append(control);if(type==="select"){for(const [v,t] of choices)control.add(new Option(t,v));}else control.type=type;searchFields[key]=control;searchControls.append(label);control.addEventListener("change",clearSearch);return control;}
 const any=l("Tous","All"),choice=(v,t)=>[v,t],selectAny=[["",any]];
 field("title",l("Titre recherché","Title search"),"text").maxLength=100;
 field("director",l("Réalisateur déclaré","Declared director"),"text").maxLength=100;
 const videoCodecValues=["h264","hevc","av1","mpeg2","mpeg4","vp8","vp9","vc1"],audioCodecValues=["aac","ac3","eac3","dts","dts-hd","truehd","flac","opus","mp3","pcm","vorbis"],rangeValues=["sdr","hdr10","hdr10plus","hlg","dolby-vision","dv-hdr10","dv-hdr10plus"];
 for(const [key,caption,values] of [["videoCodec",l("Codec vidéo déclaré","Declared video codec"),videoCodecValues],["dynamicRange",l("HDR déclaré","Declared HDR"),rangeValues],["audioCodec",l("Codec audio déclaré","Declared audio codec"),audioCodecValues]])field(key,caption,"select",[["",any],...values.map(v=>[v,v])]);
 for(const [key,caption] of [["audioLanguage",l("Langue audio (code)","Audio language (code)")],["subtitleLanguage",l("Langue sous-titre (code)","Subtitle language (code)")]])field(key,caption,"text").maxLength=20;
 const channelInput=field("audioChannels",l("Canaux audio déclarés","Declared audio channels"),"number");channelInput.min="0.1";channelInput.max="32";channelInput.step="0.1";
 function validTrackLanguage(v){return typeof v==="string"&&/^(?!(?:und|mul|zxx|mis)(?:-|$))[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?$/.test(v);}
 function validChannels(v){return typeof v==="number"&&v>0&&v<=32&&Number.isInteger(v*10);}
 function validFileMetadata(v){return v===null||(v&&typeof v==="object"&&(v.videoCodec===null||videoCodecValues.includes(v.videoCodec))&&(v.dynamicRange===null||rangeValues.includes(v.dynamicRange))&&(v.audioTracks===null||(Array.isArray(v.audioTracks)&&v.audioTracks.length<=16&&v.audioTracks.every(t=>t&&(t.codec===null||audioCodecValues.includes(t.codec))&&(t.language===null||validTrackLanguage(t.language))&&(t.channels===null||validChannels(t.channels)))))&&(v.subtitleLanguages===null||(Array.isArray(v.subtitleLanguages)&&v.subtitleLanguages.length<=32&&v.subtitleLanguages.every(t=>t===null||validTrackLanguage(t)))));}

 field("cast",l("Distribution déclarée","Declared cast"),"text").maxLength=100;
 for(const [key,caption] of [["tagId",l("ID tag (une source)","Tag ID (one source)")],["qualityProfileId",l("ID profil qualité (une source)","Quality profile ID (one source)")],["configuredCutoffId",l("ID qualité cible configurée (une source)","Configured target quality ID (one source)")],["fileQualityId",l("ID qualité fichier déclarée (une source)","Declared file quality ID (one source)")],["customFormatId",l("ID format personnalisé (une source)","Custom format ID (one source)")]]){const el=field(key,caption,"number");el.min="1";el.max="2147483647";el.step="1";}
 for(const [key,caption] of [["yearFrom",l("Année min.","Year min.")],["yearTo",l("Année max.","Year max.")],["minRuntimeMinutes",l("Durée déclarée min. (min)","Min declared runtime (min)")],["maxRuntimeMinutes",l("Durée déclarée max. (min)","Max declared runtime (min)")],["minRatingTenths",l("Note minimale /10","Minimum rating /10")],["minDeclaredBytes",l("Octets déclarés min.","Min declared bytes")],["maxDeclaredBytes",l("Octets déclarés max.","Max declared bytes")]]){const el=field(key,caption,"number");el.min=key.startsWith("year")?"1800":"0";el.step=key==="minRatingTenths"?"0.1":"1";if(key==="minRatingTenths")el.max="10";if(key.startsWith("year"))el.max="9999";if(key.endsWith("RuntimeMinutes")){el.min="1";el.max="1440";}}
 const genreValues=["action","adventure","animation","biography","children","comedy","crime","documentary","drama","family","fantasy","film-noir","game-show","history","horror","music","musical","mystery","news","reality","romance","science-fiction","short","soap","sport","talk-show","thriller","war","western","other"];
 field("genres",l("Genre","Genre"),"select",[...selectAny,...genreValues.map(v=>[v,v])]);
 field("fileState",l("État fichier déclaré","Declared file state"),"select",[...selectAny,choice("reported",l("Déclaré présent","Reported")),choice("none",l("Déclaré absent","None")),choice("unknown",l("Inconnu","Unknown"))]);
 field("monitored",l("Surveillance","Monitoring"),"select",[...selectAny,choice("true",l("Surveillé","Monitored")),choice("false",l("Non surveillé","Unmonitored"))]);
 field("resolution",l("Résolution déclarée","Declared resolution"),"select",[...selectAny,...[480,576,720,1080,2160].map(v=>[String(v),v+"p"])]);
 field("seriesStatus",l("Statut série","Series status"),"select",[...selectAny,choice("ended",l("Terminée","Ended")),choice("continuing",l("En cours","Continuing"))]);
 for(const [key,caption] of [["minCustomFormatScore",l("Score de formats min. (une source)","Minimum format score (one source)")],["maxCustomFormatScore",l("Score de formats max. (une source)","Maximum format score (one source)")]]){const el=field(key,caption,"number");el.min="-2147483648";el.max="2147483647";el.step="1";}
 const seasonInput=field("seasonNumber",l("Saison déclarée (numéro)","Declared season (number)"),"number");seasonInput.min="0";seasonInput.max="10000";seasonInput.step="1";
 field("declaredSeriesCoverage",l("Couverture de série déclarée","Declared series coverage"),"select",[...selectAny,choice("equal",l("Comptes égaux","Equal counts")),choice("below",l("Fichiers déclarés inférieurs au total","Declared files below total")),choice("empty",l("Total déclaré vide","Declared empty")),choice("unknown",l("Inconnue","Unknown"))]);
 function seriesCoverage(e){const total=e.seriesStructure?.declaredTotalEpisodes,files=e.declaredEpisodeFiles;return total==null||files==null||!integer(total,2147483647)||!integer(files,2147483647)||files>total?"unknown":total===0?"empty":total===files?"equal":"below";}
 function validSeriesStructure(e){const st=e.seriesStructure;if(st===undefined)return e.declaredSeriesCoverage===undefined;if(e.kind!=="series"||!st||typeof st!=="object"||(st.declaredTotalEpisodes!==null&&!integer(st.declaredTotalEpisodes,2147483647))||(st.seasonNumbers!==null&&(!Array.isArray(st.seasonNumbers)||st.seasonNumbers.length>512||st.seasonNumbers.some((n,i)=>!integer(n,10000)||(i>0&&n<=st.seasonNumbers[i-1]))))||(st.declaredTotalEpisodes===null&&st.seasonNumbers===null)||e.declaredSeriesCoverage!==seriesCoverage(e))return false;return true;}
 function validFileQuality(e){const v=e.fileQualityMetadata;if(v===undefined)return true;const id=n=>integer(n,2147483647)&&n>0;return e.kind==="film"&&e.fileState==="reported"&&v&&typeof v==="object"&&(v.qualityId===null||id(v.qualityId))&&(v.customFormatIds===null||(Array.isArray(v.customFormatIds)&&v.customFormatIds.length<=64&&v.customFormatIds.every((n,i)=>id(n)&&(i===0||n>v.customFormatIds[i-1]))))&&(v.customFormatScore===null||(Number.isSafeInteger(v.customFormatScore)&&v.customFormatScore>=-2147483648&&v.customFormatScore<=2147483647))&&(v.qualityId!==null||v.customFormatIds!==null||v.customFormatScore!==null);}
 function fileQualitySummary(e){const v=e.fileQualityMetadata;if(!v)return "";return (v.qualityId===null?"":" · "+l("Qualité fichier locale : ","Local file quality: ")+v.qualityId)+(v.customFormatIds===null?"":" · "+l("Formats locaux : ","Local formats: ")+(v.customFormatIds.length?v.customFormatIds.join(", "):l("aucun déclaré","none declared")))+(v.customFormatScore===null?"":" · "+l("Score déclaré : ","Declared score: ")+v.customFormatScore);}
 function seriesSummary(e){const st=e.seriesStructure;if(!st)return "";const n=st.declaredTotalEpisodes;return (st.seasonNumbers===null?"":" · "+l("Saisons déclarées : ","Declared seasons: ")+st.seasonNumbers.slice(0,8).join(", ")+(st.seasonNumbers.length>8?"…":""))+(n===null?"":" · "+l("Fichiers/épisodes déclarés : ","Declared files/episodes: ")+(e.declaredEpisodeFiles??"?")+"/"+n);}

 field("addedFrom",l("Ajout UTC à partir de","Added UTC from"),"date");field("addedTo",l("Ajout UTC jusqu’au","Added UTC through"),"date");
 field("sort",l("Tri","Sort"),"select",[choice("title",l("Titre","Title")),choice("year",l("Année","Year")),choice("added",l("Ajout","Added")),choice("declared-size",l("Taille déclarée","Declared size"))]);field("sortDirection",l("Sens du tri","Sort direction"),"select",[choice("asc",l("Croissant","Ascending")),choice("desc",l("Décroissant","Descending"))]);
 function clearSearch(){searchController?.abort();searchController=undefined;searchCursor=searchCurrentCursor=searchLastQuery=undefined;searchStatus.textContent="";searchCoverage.replaceChildren();searchRows.replaceChildren();searchNext.disabled=searchExport.disabled=searchExportCsv.disabled=true;searchRead.disabled=!validSelection();}
 function searchQuery(){const filters={};for(const [key,input] of Object.entries(searchFields)){const value=input.value.trim();if(!value||key==="sort"||key==="sortDirection")continue;if(key==="genres")filters.genres=[value];else if(key==="monitored")filters.monitored=value==="true";else if(key==="audioChannels"){const n=Number(value);if(!validChannels(n))throw Error("invalid channels");filters[key]=n;}else if(key==="audioLanguage"||key==="subtitleLanguage"){const code=value.toLowerCase();if(!validTrackLanguage(code))throw Error("invalid language");filters[key]=code;}else if(key==="minCustomFormatScore"||key==="maxCustomFormatScore"){const n=Number(value);if(!Number.isSafeInteger(n)||n< -2147483648||n>2147483647)throw Error("invalid score");filters[key]=n;}else if(["yearFrom","yearTo","resolution","minRatingTenths","minDeclaredBytes","maxDeclaredBytes","minRuntimeMinutes","maxRuntimeMinutes","tagId","qualityProfileId","configuredCutoffId","seasonNumber","fileQualityId","customFormatId"].includes(key)){const number=Number(value)*(key==="minRatingTenths"?10:1);if(!Number.isFinite(number)||!Number.isSafeInteger(number)||number<0)throw Error("invalid");filters[key]=number;}else filters[key]=value;}if(selection().length!==1&&(filters.tagId!==undefined||filters.qualityProfileId!==undefined||filters.configuredCutoffId!==undefined||filters.fileQualityId!==undefined||filters.customFormatId!==undefined||filters.minCustomFormatScore!==undefined||filters.maxCustomFormatScore!==undefined))throw Error("source-local IDs");return {sources:selection(),kind:filter.value,filters,sort:searchFields.sort.value,sortDirection:searchFields.sortDirection.value,pageSize:20};}
 async function search(cursor,download){
  if(!validSelection()||!host.isConnected)return;searchController?.abort();const controller=new AbortController();searchController=controller;searchRead.disabled=searchNext.disabled=searchExport.disabled=searchExportCsv.disabled=true;searchCoverage.replaceChildren();searchRows.replaceChildren();searchStatus.textContent=l("Lecture…","Reading…");
  try{
   const q=searchQuery(),signature=JSON.stringify(q);if(cursor&&searchLastQuery!==signature)throw Error("invalid");const current=()=>searchController===controller&&!controller.signal.aborted&&host.isConnected&&JSON.stringify(searchQuery())===signature;const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"library-search",query:{...q,...(cursor?{cursor}:{})},...(download==="csv"?{exportFormat:"csv"}:{})})});
   if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;if(!current())return;
   if(data.state!=="library-search"||!r||r.basis!=="fresh-authorized-source-copy-search"||r.kind!==q.kind||!r.filters||Object.keys(r.filters).length!==Object.keys(q.filters).length||Object.keys(q.filters).some(k=>JSON.stringify(r.filters[k])!==JSON.stringify(q.filters[k]))||r.sort!==q.sort||r.sortDirection!==q.sortDirection||r.pageSize!==20||!integer(r.offset)||!integer(r.total)||r.physicalFileEvidence!=="not-checked"||!Array.isArray(r.sources)||r.sources.length!==q.sources.length||r.sources.some((e,i)=>e.source!==q.sources[i])||!Array.isArray(r.rows)||typeof r.responseLimited!=="boolean"||(r.responseLimited?!(r.rows.length>0&&r.rows.length<Math.max(0,Math.min(20,r.total-r.offset))):r.rows.length!==Math.max(0,Math.min(20,r.total-r.offset)))||(r.nextCursor!==null&&(typeof r.nextCursor!=="string"||!/^[a-f0-9]{32}$/.test(r.nextCursor))))throw Error("invalid");
   let matched=0,partial=false;const observed=new Map(),name=id=>items.find(i=>i.id===id)?.name??id;
   for(const e of r.sources){const line=document.createElement("li");line.textContent=name(e.source)+" · ";if(e.state==="unavailable"){partial=true;line.textContent+=l("Indisponible","Unavailable");}else if(e.state==="observed"&&["film","series"].includes(e.kind)&&[e.scanned,e.matched,e.excluded,e.unknownFilter,e.otherKind].every(n=>integer(n))&&e.scanned===e.matched+e.excluded+e.unknownFilter+e.otherKind){partial||=e.unknownFilter>0;matched+=e.matched;observed.set(e.source,e.kind);line.textContent+=e.matched+" "+l("correspondances","matches")+" · "+e.unknownFilter+" "+l("filtres indéterminés","unknown filters");}else throw Error("invalid");searchCoverage.append(line);}
   if(matched!==r.total||partial!==r.partial)throw Error("invalid");
   const seen=new Set();for(const e of r.rows){const key=e.source+":"+e.nativeId;if(observed.get(e.source)!==e.kind||seen.has(key)||!integer(e.nativeId,2147483647)||e.nativeId===0||typeof e.title!=="string"||!e.title.length||e.title.length>160||!integer(e.year,9999)||(e.runtimeMinutes!==null&&(!integer(e.runtimeMinutes,1440)||e.runtimeMinutes<1))||(e.director!==null&&(typeof e.director!=="string"||e.director.length<1||e.director.length>100))||(e.cast!==null&&(!Array.isArray(e.cast)||e.cast.length>20||e.cast.some(n=>typeof n!=="string"||n.length<1||n.length>100)))||(e.tagIds!==null&&(!Array.isArray(e.tagIds)||e.tagIds.length>64||e.tagIds.some(n=>!integer(n,2147483647)||n<1)))||(e.qualityProfileId!==null&&(!integer(e.qualityProfileId,2147483647)||e.qualityProfileId<1))||(e.configuredCutoffId!==null&&(!integer(e.configuredCutoffId,2147483647)||e.configuredCutoffId<1||e.qualityProfileId===null))||!validSeriesStructure(e)||!validFileQuality(e)||!validFileMetadata(e.fileMetadata)||(e.fileMetadata!==null&&(e.kind!=="film"||e.fileState!=="reported"))||!["reported","none","unknown"].includes(e.fileState))throw Error("invalid");seen.add(key);const line=document.createElement("li");line.textContent=name(e.source)+" · "+e.title+" · "+(e.year||l("Année inconnue","Unknown year"))+" · "+(e.runtimeMinutes===null?l("Durée inconnue","Unknown runtime"):e.runtimeMinutes+" min")+" · "+({reported:l("Fichier déclaré","File reported"),none:l("Aucun fichier déclaré","No file reported"),unknown:l("Fichier inconnu","Unknown file")}[e.fileState])+(e.director?" · "+l("Réalisation : ","Director: ")+e.director:"")+(e.cast?.length?" · "+l("Distribution : ","Cast: ")+e.cast.join(", "):"")+(e.qualityProfileId?" · "+l("Profil qualité local : ","Local quality profile: ")+e.qualityProfileId:"")+(e.configuredCutoffId?" · "+l("Qualité cible configurée : ","Configured target quality: ")+e.configuredCutoffId:"")+(e.tagIds?.length?" · "+l("Tags locaux : ","Local tags: ")+e.tagIds.join(", "):"")+(e.fileMetadata?" · "+l("Fichier déclaré : ","Declared file: ")+(e.fileMetadata.videoCodec??l("codec inconnu","unknown codec"))+" / "+(e.fileMetadata.dynamicRange??l("HDR inconnu","unknown HDR"))+(e.fileMetadata.audioTracks===null?"":" · "+e.fileMetadata.audioTracks.map(t=>[t.codec,t.language,t.channels].filter(v=>v!==null).join(" /")).join(", "))+(e.fileMetadata.subtitleLanguages===null?"":" · "+l("Sous-titres : ","Subtitles: ")+e.fileMetadata.subtitleLanguages.map(t=>t??"?").join(", ")):"")+fileQualitySummary(e)+seriesSummary(e);searchRows.append(line);}
   searchStatus.textContent=(partial?l("Résultat partiel · ","Partial result · "):"")+r.total+" "+l("exemplaires correspondants","matching copies")+(r.responseLimited?" · "+l("Page limitée en taille","Page size limited"):"")+(r.continuationUnavailable?" · "+l("Continuation indisponible, relancer la recherche","Continuation unavailable, restart search"):"");
   if(download==="csv"){const e=data.exported;if(!e||e.format!=="csv"||e.fileName!=="arrpilot-library-search.csv"||e.mimeType!=="text/csv;charset=utf-8"||e.basis!==r.basis||e.observedAt!==r.observedAt||e.partial!==r.partial||e.offset!==r.offset||e.total!==r.total||e.rowCount!==r.rows.length||e.nextCursor!==r.nextCursor||e.physicalFileEvidence!=="not-checked"||typeof e.csv!=="string"||new TextEncoder().encode(e.csv).byteLength>1048576||!e.csv.startsWith('"record_type",'))throw Error("invalid csv");}
   searchCurrentCursor=cursor;searchLastQuery=signature;searchCursor=r.nextCursor;searchNext.disabled=!searchCursor;searchExport.disabled=searchExportCsv.disabled=false;
   if(download){const csv=download==="csv",url=URL.createObjectURL(new Blob([csv?data.exported.csv:JSON.stringify(r,null,2)],{type:csv?"text/csv;charset=utf-8":"application/json"})),a=document.createElement("a");a.href=url;a.download=csv?"arrpilot-library-search.csv":"arrpilot-library-search.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }catch{if(searchController===controller&&!controller.signal.aborted){searchCoverage.replaceChildren();searchRows.replaceChildren();searchStatus.textContent=l("Recherche indisponible ou curseur expiré.","Search unavailable or cursor expired.");}}
  finally{if(searchController===controller){searchController=undefined;searchRead.disabled=!validSelection();}}
 }
 searchRead.addEventListener("click",()=>void search());searchNext.addEventListener("click",()=>void search(searchCursor));searchExport.addEventListener("click",()=>void search(searchCurrentCursor,"json"));searchExportCsv.addEventListener("click",()=>void search(searchCurrentCursor,"csv"));

 function reset(){active?.abort();active=undefined;clearVersions();clearSearch();shownPage=1;status.textContent="";sourceRows.replaceChildren();workRows.replaceChildren();read.disabled=!validSelection();exportPage.disabled=previous.disabled=next.disabled=true;}
 for(const control of [first,second,filter,duplicate])control.addEventListener("change",reset);
 function validDistribution(d,keys,n){return d&&keys.every(k=>integer(d[k]))&&keys.reduce((sum,k)=>sum+d[k],0)===n;}
 async function load(page,download=false){
  if(!validSelection()||!host.isConnected)return;clearVersions();active?.abort();const controller=new AbortController();active=controller;const sources=selection(),filterKind=filter.value,duplicatesOnly=duplicate.checked,query={sources,page,filterKind,duplicatesOnly};sourceRows.replaceChildren();workRows.replaceChildren();read.disabled=exportPage.disabled=previous.disabled=next.disabled=true;status.textContent=l("Observation des sources…","Observing sources…");
  const current=()=>active===controller&&!controller.signal.aborted&&host.isConnected&&JSON.stringify(selection())===JSON.stringify(sources)&&filter.value===filterKind&&duplicate.checked===duplicatesOnly;
  try{
   const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"library-overview",...query})});
   if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;if(!current())return;
   if(data.state!=="library-overview"||!r||r.basis!=="selected-source-catalogues-known-external-identities-only"||r.physicalStorageTotal!==null||!Number.isFinite(Date.parse(r.observedAt))||r.page!==page||r.duplicatesOnly!==duplicatesOnly||r.filterKind!==filterKind||!Array.isArray(r.sources)||r.sources.length!==sources.length||r.sources.some((e,i)=>e.source!==sources[i])||!integer(r.observedSources,2)||r.observedSources<1||r.partial!==(r.observedSources!==sources.length)||!["observedCopies","knownIdentityCopies","unknownIdentityCopies","knownDistinctWorks","multiSourceDuplicateWorks","multiSourceDuplicateCopies","total"].every(k=>integer(r[k]))||r.knownIdentityCopies+r.unknownIdentityCopies!==r.observedCopies||r.knownDistinctWorks>r.knownIdentityCopies||r.multiSourceDuplicateCopies>r.knownIdentityCopies||r.multiSourceDuplicateWorks>r.knownDistinctWorks||!Array.isArray(r.rows)||r.rows.length!==Math.max(0,Math.min(20,r.total-(page-1)*20))||r.nextPage!==(page*20<r.total?page+1:null))throw Error("invalid");
   const seen=new Set(),available=new Map();let total=0,unknown=0;
   for(const s of r.sources){const line=document.createElement("li"),name=items.find(i=>i.id===s.source)?.name??s.source;if(s.state==="unavailable"){line.textContent=name+" · "+l("Indisponible (aucun décompte)","Unavailable (no count)");}
    else if(s.state==="observed"){const stats=s.statistics,storage=stats?.kind==="radarr"?stats.storage:stats?.seriesStorage;const bytes=storage?.declaredBytes;if(!integer(s.copies)||!integer(s.unknownIdentityCopies,s.copies)||!stats||stats.source!==s.source||stats.kind!==s.kind||stats.titles!==s.copies||stats.observedAt!==s.observedAt||!["radarr","sonarr"].includes(s.kind)||!Number.isFinite(Date.parse(s.observedAt))||!validDistribution(stats.files,["reported","none","unknown"],s.copies)||!validDistribution(stats.monitoring,["monitored","unmonitored"],s.copies)||!storage||storage.basis!=="source-declared-not-physical-or-deduplicated"||(bytes!==null&&(typeof bytes!=="string"||!/^(0|[1-9][0-9]{0,20})$/.test(bytes))))throw Error("invalid");available.set(s.source,s.kind);total+=s.copies;unknown+=s.unknownIdentityCopies;line.textContent=name+" · "+s.copies+" "+l("exemplaires","copies")+" · "+l("Fichiers déclarés","Files reported")+" "+stats.files.reported+" · "+l("Absents déclarés","Declared absent")+" "+stats.files.none+" · "+l("Inconnus","Unknown")+" "+stats.files.unknown+" · "+l("Surveillés","Monitored")+" "+stats.monitoring.monitored+" · "+l("Octets déclarés (pas de total physique)","Declared bytes (no physical total)")+" "+(bytes??l("Inconnu","Unknown"));}
    else throw Error("invalid");sourceRows.append(line);}
   if(total!==r.observedCopies||unknown!==r.unknownIdentityCopies||available.size!==r.observedSources)throw Error("invalid");
   for(const row of r.rows){const key=row.kind+":"+row.canonicalId;if(!["film","series"].includes(row.kind)||!integer(row.canonicalId,2147483647)||row.canonicalId===0||seen.has(key)||(filterKind!=="all"&&row.kind!==filterKind)||!integer(row.sourceCount,2)||row.sourceCount<1||(duplicatesOnly&&row.sourceCount<2)||!Array.isArray(row.copies)||row.copies.length!==row.sourceCount||!integer(row.copyCount)||row.copyCount!==row.copies.reduce((sum,c)=>sum+c.copyCount,0))throw Error("invalid");seen.add(key);const line=document.createElement("li"),label=document.createElement("span");label.textContent=(row.kind==="film"?"TMDB":"TVDB")+" "+row.canonicalId+" · "+row.copyCount+" "+l("exemplaires","copies")+" · "+row.sourceCount+" "+l("sources","sources");line.append(label);const details=document.createElement("ul"),used=new Set();
    for(const c of row.copies){if(used.has(c.source)||available.get(c.source)!==(row.kind==="film"?"radarr":"sonarr")||!integer(c.copyCount)||c.copyCount<1||!Array.isArray(c.titleVariants)||c.titleVariants.length<1||c.titleVariants.length>3||c.titleVariants.some(t=>typeof t!=="string"||!t.length||t.length>160)||!integer(c.otherTitleVariants,c.copyCount)||!validDistribution(c.files,["reported","none","unknown"],c.copyCount)||!validDistribution(c.monitoring,["monitored","unmonitored"],c.copyCount)||!Array.isArray(c.resolutions)||c.resolutions.some(n=>![480,576,720,1080,2160].includes(n)))throw Error("invalid");used.add(c.source);const li=document.createElement("li");li.textContent=(items.find(i=>i.id===c.source)?.name??c.source)+" · "+c.titleVariants.join(" / ")+" · "+c.copyCount+" "+l("exemplaires","copies")+" · "+l("Fichiers déclarés","Files reported")+" "+c.files.reported+" · "+l("Absents déclarés","Declared absent")+" "+c.files.none+" · "+l("Inconnus","Unknown")+" "+c.files.unknown+(c.resolutions.length?" · "+c.resolutions.map(n=>n+"p").join(", "):"");details.append(li);}line.append(details);const compare=document.createElement("button");compare.type="button";compare.textContent=l("Comparer les exemplaires","Compare copies")+" "+(row.kind==="film"?"TMDB":"TVDB")+" "+row.canonicalId;compare.addEventListener("click",()=>void loadVersions(row.kind,row.canonicalId,1));line.append(compare);workRows.append(line);}
   status.textContent=(r.partial?l("Résultat partiel · ","Partial result · "):"")+r.observedSources+"/"+sources.length+" "+l("sources observées","sources observed")+" · "+r.knownDistinctWorks+" "+l("œuvres identifiées distinctes","distinct identified works")+" · "+r.observedCopies+" "+l("exemplaires observés","observed copies")+" · "+r.unknownIdentityCopies+" "+l("identités inconnues","unknown identities")+" · "+r.multiSourceDuplicateWorks+" "+l("œuvres présentes dans plusieurs sources","works present in multiple sources")+" · "+r.total+" "+l("résultats du filtre","filter results")+". "+l("Aucun total global ou physique.","No global or physical total.");
   shownPage=page;previous.disabled=page<=1;next.disabled=r.nextPage===null;exportPage.disabled=false;
   if(download){const url=URL.createObjectURL(new Blob([JSON.stringify(r,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="arrpilot-library-page-"+page+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
  }catch{if(current()){sourceRows.replaceChildren();workRows.replaceChildren();status.textContent=l("Médiathèque indisponible ou autorisation retirée.","Library unavailable or authorization withdrawn.");}}finally{if(active===controller){active=undefined;read.disabled=!validSelection();}}
 }
 async function loadVersions(kind,canonicalId,page){
  if(!validSelection()||!host.isConnected||active)return;clearVersions();const controller=new AbortController();versionController=controller;const sources=selection();versionPanel.hidden=false;versionStatus.textContent=l("Observation des exemplaires…","Observing copies…");
  const current=()=>versionController===controller&&!controller.signal.aborted&&host.isConnected&&JSON.stringify(selection())===JSON.stringify(sources);
  try{
   const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"library-media-versions",sources,kind,canonicalId,page})});
   if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;if(!current())return;
   if(data.state!=="library-media-versions"||!r||r.basis!=="exact-external-identity-observed-source-copies"||r.kind!==kind||r.canonicalId!==canonicalId||r.page!==page||r.physicalStorageTotal!==null||r.physicalFileEvidence!=="not-checked"||!Number.isFinite(Date.parse(r.observedAt))||!integer(r.total)||!Array.isArray(r.sources)||r.sources.length!==sources.length||r.sources.some((e,i)=>e.source!==sources[i])||!Array.isArray(r.rows)||r.rows.length!==Math.max(0,Math.min(20,r.total-20*(page-1)))||r.nextPage!==(page*20<r.total?page+1:null))throw Error("invalid");
   let count=0,partial=false;const observed=new Set(),expectedKind=kind==="film"?"radarr":"sonarr",sourceName=id=>items.find(i=>i.id===id)?.name??id;
   for(const e of r.sources){const line=document.createElement("li");line.textContent=sourceName(e.source)+" · ";
    if(e.state==="unavailable"){partial=true;line.textContent+=l("Indisponible","Unavailable");}
    else if(e.state==="not-applicable"&&["radarr","sonarr"].includes(e.kind)&&e.kind!==expectedKind){line.textContent+=l("Autre type de source","Other source type");}
    else if(e.state==="observed"&&e.kind===expectedKind&&integer(e.observedCopies)&&integer(e.unknownIdentityCopies,e.observedCopies)&&integer(e.matchingCopies,e.observedCopies-e.unknownIdentityCopies)){count+=e.matchingCopies;partial||=e.unknownIdentityCopies>0;observed.add(e.source);line.textContent+=e.matchingCopies+" "+l("exemplaires correspondants","matching copies")+" · "+e.unknownIdentityCopies+" "+l("identités inconnues","unknown identities");}
    else throw Error("invalid");versionSources.append(line);}
   if(count!==r.total||partial!==r.partial)throw Error("invalid");
   const seen=new Set(),unknown=l("Inconnu","Unknown"),files={reported:l("Fichier déclaré","File reported"),none:l("Aucun fichier déclaré","No file reported"),unknown};
   for(const row of r.rows){const key=row.source+":"+row.nativeId;if(!observed.has(row.source)||!integer(row.nativeId,2147483647)||row.nativeId===0||seen.has(key)||typeof row.title!=="string"||!row.title.length||row.title.length>160||!integer(row.year,9999)||typeof row.monitored!=="boolean"||!Object.hasOwn(files,row.fileState)||(row.resolution!==null&&![480,576,720,1080,2160].includes(row.resolution))||(row.declaredBytes!==null&&!integer(row.declaredBytes,Number.MAX_SAFE_INTEGER))||(row.declaredEpisodeFiles!==null&&!integer(row.declaredEpisodeFiles,2147483647))||(row.addedAt!==null&&!Number.isFinite(Date.parse(row.addedAt))))throw Error("invalid");seen.add(key);const line=document.createElement("li");line.textContent=sourceName(row.source)+" · "+row.title+" · "+files[row.fileState]+" · "+l("ID local","Local ID")+" "+row.nativeId+" · "+l("Résolution","Resolution")+" "+(row.resolution===null?unknown:row.resolution+"p")+" · "+l("Octets déclarés","Declared bytes")+" "+(row.declaredBytes??unknown)+(kind==="series"?" · "+l("Fichiers épisodes déclarés","Declared episode files")+" "+(row.declaredEpisodeFiles??unknown):"")+" · "+l("Ajout","Added")+" "+(row.addedAt===null?unknown:new Date(row.addedAt).toLocaleString());versionRows.append(line);}
   versionStatus.textContent=(partial?l("Résultat partiel · ","Partial result · "):"")+r.total+" "+l("exemplaires identifiés","identified copies")+" · "+l("Fichiers non vérifiés, aucun total physique.","Files not checked; no physical total.");
   if(page>1){const prev=document.createElement("button");prev.type="button";prev.textContent=l("Précédent","Previous");prev.addEventListener("click",()=>void loadVersions(kind,canonicalId,page-1));versionNav.append(prev);}
   if(r.nextPage!==null){const next=document.createElement("button");next.type="button";next.textContent=l("Suivant","Next");next.addEventListener("click",()=>void loadVersions(kind,canonicalId,r.nextPage));versionNav.append(next);}
  }catch{if(current()){versionSources.replaceChildren();versionRows.replaceChildren();versionNav.replaceChildren();versionStatus.textContent=l("Comparaison indisponible.","Comparison unavailable.");}}
 }
 read.addEventListener("click",()=>void load(1));previous.addEventListener("click",()=>void load(shownPage-1));next.addEventListener("click",()=>void load(shownPage+1));exportPage.addEventListener("click",()=>void load(shownPage,true));
 panel.append(title,help,first," ",second," ",filter,duplicateLabel,read,status,sourceRows,workRows,previous,next,exportPage,versionPanel,searchPanel);host.append(panel);reset();return host;
}
function makeActiveSourceDiagnosticsGroup(items){
  const l=(fr,en)=>fixtureLocale()==="fr"?fr:en,host=document.createElement("li"),title=document.createElement("h3"),first=document.createElement("select"),second=document.createElement("select"),read=document.createElement("button"),status=document.createElement("p"),results=document.createElement("ul");
  title.textContent=l("Diagnostic de deux instances","Two-source diagnosis");first.setAttribute("aria-label",l("Première instance de diagnostic","First diagnostic source"));second.setAttribute("aria-label",l("Deuxième instance de diagnostic","Second diagnostic source"));
  for(const item of items){first.add(new Option(item.name+" · "+item.kind,item.id));second.add(new Option(item.name+" · "+item.kind,item.id));}second.selectedIndex=1;
  read.type="button";read.textContent=l("Comparer les diagnostics","Compare diagnoses");status.setAttribute("role","status");
  const severity={information:["Information","Information"],warning:["Avertissement","Warning"],error:["Erreur","Error"],critical:["Critique","Critical"]};
  let active;
  function reset(){active?.abort();active=undefined;results.replaceChildren();status.textContent="";read.disabled=first.value===second.value;}
  first.addEventListener("change",reset);second.addEventListener("change",reset);
  read.addEventListener("click",async()=>{
    if(first.value===second.value||!host.isConnected)return;reset();const sources=[first.value,second.value],controller=new AbortController();active=controller;read.disabled=true;status.textContent=l("Lecture…","Reading…");
    const current=()=>active===controller&&!controller.signal.aborted&&host.isConnected&&first.value===sources[0]&&second.value===sources[1];
    try{
      const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"source-diagnostics-group",sources})});
      if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;if(!current())return;
      if(data.state!=="source-diagnostics-group"||!r||r.basis!=="two-selected-sources-same-stored-snapshot"||!Array.isArray(r.sources)||r.sources.length!==2||r.sources.some((x,i)=>x.source!==sources[i])||!Number.isSafeInteger(r.observedSources)||r.observedSources<1||r.observedSources>2||r.unavailableSources!==2-r.observedSources||!Number.isSafeInteger(r.partialSources)||r.partialSources<0||r.partialSources>r.observedSources)throw Error("unavailable");
      for(const x of r.sources){
        const line=document.createElement("li"),name=items.find(i=>i.id===x.source)?.name??x.source;
        if(x.state==="unavailable")line.textContent=name+" · "+l("Indisponible ou autorisation retirée","Unavailable or grant removed");
        else if(x.state==="observed"&&x.result?.source===x.source&&x.result.observedAtMs===r.observedAtMs&&["observed","partial"].includes(x.result.evidenceState)&&Object.hasOwn(severity,x.highestSeverity)&&Array.isArray(x.result.findings)&&x.result.findings.length<=32){
          line.textContent=name+" · "+l(...severity[x.highestSeverity])+" · "+x.result.findings.length+" "+l("constats","findings")+" · "+(x.result.evidenceState==="partial"?l("Preuves partielles","Partial evidence"):l("Observations disponibles","Observations available"));
        }else throw Error("unavailable");
        results.append(line);
      }
      status.textContent=r.observedSources+"/2 "+l("instances lues (","sources read (")+r.partialSources+" "+l("partielles) · même instantané stocké, aucun total global ni déduplication des transferts.","partial) · same stored snapshot, no global or deduplicated transfer total.");
    }catch{if(current()){results.replaceChildren();status.textContent=l("Diagnostic groupé indisponible.","Grouped diagnosis unavailable.");}}finally{if(active===controller){active=undefined;read.disabled=first.value===second.value;}}
  });
  host.append(title,first," ",second," ",read,status,results);return host;
}
function makeNotificationOverviewPanel(activeSources){
  const tr=(fr,en)=>fixtureLocale()==="en"?en:fr;
  const host=document.createElement("li"),panel=document.createElement("section"),title=document.createElement("h3"),help=document.createElement("p"),field=document.createElement("fieldset"),legend=document.createElement("legend"),period=document.createElement("select"),periodLabel=document.createElement("label"),run=document.createElement("button"),status=document.createElement("p"),counts=document.createElement("ul"),events=document.createElement("ol");
  title.textContent=tr("Centre de notifications","Notification centre");panel.setAttribute("aria-label",title.textContent);legend.textContent=tr("Sources à inclure (16 maximum)","Sources to include (16 maximum)");field.append(legend);
  help.textContent=tr("Notifications internes de tes sources sélectionnées et de tes objectifs encore accessibles. Les alertes système et de sécurité ne sont pas incluses. Aucun envoi externe.","Internal notifications from your selected sources and your still-accessible goals. System and security alerts are excluded. No external delivery.");
  const selectors=activeSources.map(item=>{
    const label=document.createElement("label"),box=document.createElement("input");box.type="checkbox";box.value=item.id;label.append(box," "+item.name+" · "+item.kind);field.append(label,document.createElement("br"));return box;
  });
  const selected=()=>selectors.filter(s=>s.checked).map(s=>s.value);
  const names=new Map(activeSources.map(s=>[s.id,s.name]));
  for(const [value,caption] of [[1,tr("24 dernières heures","Last 24 hours")],[7,tr("7 derniers jours","Last 7 days")],[30,tr("30 derniers jours","Last 30 days")],[365,tr("365 derniers jours","Last 365 days")]])period.add(new Option(caption,String(value)));
  period.value="30";periodLabel.append(tr("Période des sources : ","Source period: "),period);run.type="button";run.textContent=tr("Lire le centre de notifications","Read notification centre");status.setAttribute("role","status");counts.setAttribute("aria-label",tr("Compteurs par source et objectifs","Source and goal counts"));events.setAttribute("aria-label",tr("Notifications récentes","Recent notifications"));
  const labels={"source-incident":tr("Incident de connexion","Connectivity incident"),"native-health-warning":tr("Avertissement natif","Native warning"),"native-health-error":tr("Erreur native","Native error"),"storage-warning":tr("Stockage faible","Low storage"),"storage-critical":tr("Stockage critique","Critical storage"),"latency-warning":tr("Latence élevée","High latency"),"download-queue-blocked":tr("File : blocages observés","Queue: observed blocks"),"download-queue-failed":tr("File : échecs observés","Queue: observed failures"),"download-possible-stagnation":tr("File : stagnation possible","Queue: possible stagnation"),"version-update":tr("Mise à jour signalée","Update reported"),"calendar-date-changed":tr("Date annoncée modifiée","Reported date changed"),"episode-file-available":tr("Fichier épisode constaté","Episode file observed"),"movie-file-available":tr("Fichier film constaté","Movie file observed"),"digital-date-declared":tr("Date numérique annoncée","Digital date reported"),"finale-declared":tr("Finale déclarée par Sonarr","Finale declared by Sonarr")};
  const goalLabels={"goal-met":tr("Objectif atteint selon Arr","Goal met according to Arr"),"profile-changed":tr("Profil modifié : nouvel objectif à revoir","Profile changed: goal needs review"),"group-changed":tr("Composition modifiée : nouvel objectif à confirmer","Group membership changed: confirm a new goal")};
  const uuid=v=>typeof v==="string"&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
  const number=v=>Number.isSafeInteger(v)&&v>=0;
  let busy=false;
  function clear(){counts.replaceChildren();events.replaceChildren();status.textContent="";}
  function controls(){const n=selected().length;for(const box of selectors)box.disabled=busy||(!box.checked&&n>=16);period.disabled=busy;run.disabled=busy||!n||n>16;for(const btn of events.querySelectorAll("button"))btn.disabled=busy;}
  function change(){clear();controls();}
  for(const box of selectors)box.addEventListener("change",change);period.addEventListener("change",change);
  async function request(body){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify(body)});if(!r.ok)throw Error("unavailable");return r.json();}
  async function load(){
    const scope=selected(),days=Number(period.value);clear();status.textContent=tr("Lecture des notifications…","Reading notifications…");
    const data=await request({action:"notification-overview",query:{sources:scope,days}}),r=data.result;
    if(!panel.isConnected)return;
    if(data.state!=="notification-overview"||r?.state!=="overview"||r.sourceDays!==days||!number(r.observedAtMs)||!Array.isArray(r.sources)||r.sources.length!==scope.length||!r.sources.every((s,i)=>s.source===scope[i]&&number(s.unread)&&number(s.observedAtMs)&&s.observedAtMs<=r.observedAtMs&&typeof s.more==="boolean")||r.goals?.retentionDays!==366||!number(r.goals.unread)||!number(r.goals.total)||r.goals.unread>r.goals.total||typeof r.truncated!=="boolean"||!Array.isArray(r.items)||r.items.length>20)throw Error("unavailable");
    const seen=new Set();
    for(const entry of r.items){
      const sourceEvent=entry.kind==="source",goal=entry.kind==="goal",n=sourceEvent?entry.event:entry.notice;
      if((!sourceEvent&&!goal)||!n||!uuid(n.id)||!number(n.observedAtMs)||n.observedAtMs>r.observedAtMs||(n.readAtMs!==null&&(!number(n.readAtMs)||n.readAtMs<n.observedAtMs||n.readAtMs>r.observedAtMs))||seen.has(entry.kind+":"+n.id)||(sourceEvent?(!scope.includes(n.source)||!Object.hasOwn(labels,n.code)||n.category==="system"):(!uuid(n.goalId)||!Object.hasOwn(goalLabels,n.code))))throw Error("unavailable");seen.add(entry.kind+":"+n.id);
    }
    for(const s of r.sources){const li=document.createElement("li");li.textContent=names.get(s.source)+" · "+s.unread+" "+tr("non lue(s)","unread")+" · "+days+" "+tr("jour(s) glissant(s)","rolling day(s)")+(s.more?" · "+tr("historique supplémentaire","more history"):"");counts.append(li);}
    const gc=document.createElement("li");gc.textContent=tr("Objectifs personnels","Personal goals")+" · "+r.goals.unread+" "+tr("non lue(s) sur","unread out of")+" "+r.goals.total+" · "+tr("rétention 366 jours","366-day retention");counts.append(gc);
    status.textContent=tr("Consulté le ","Read at ")+new Date(r.observedAtMs).toLocaleString(fixtureLocale())+". "+(r.truncated?tr("20 dernières notifications au maximum. Pour les anciennes, consulte les vues par source ou objectifs.","Latest 20 notifications at most. Use source or goal views for older notices."):r.items.length===0?tr("Aucune notification visible pour cette sélection.","No visible notifications for this selection."):tr("Notifications récentes de cette sélection.","Recent notices for this selection."));
    for(const entry of r.items){
      const sourceEvent=entry.kind==="source",n=sourceEvent?entry.event:entry.notice,li=document.createElement("li");
      li.textContent=(sourceEvent?names.get(n.source)+" · "+labels[n.code]:tr("Objectif personnel","Personal goal")+" · "+goalLabels[n.code]+" · #"+n.goalId)+" · "+new Date(n.observedAtMs).toLocaleString(fixtureLocale())+(sourceEvent&&n.candidateVersion?" · "+n.candidateVersion:"")+(sourceEvent&&n.calendarDetail?" · "+n.calendarDetail.label:"")+(sourceEvent&&n.transition==="closed"?" · "+tr("Rétablissement","Recovery"):sourceEvent&&n.transition==="condition-ended"?" · "+tr("Condition non observée, pas de preuve de résolution","Condition not observed, not proof of resolution"):sourceEvent&&n.transition==="interrupted"?" · "+tr("Observation interrompue","Observation interrupted"):"");
      if(n.readAtMs===null){const mark=document.createElement("button");mark.type="button";mark.textContent=tr("Marquer lu","Mark read");mark.addEventListener("click",()=>void execute(async()=>{
        const result=await request(sourceEvent?{action:"notification-mark",draftId:n.source,eventId:n.id}:{action:"quality-goal-mark-notice",query:{sources:scope,id:n.id}});
        if(sourceEvent?result.state!=="notification-saved":result.state!=="quality-goal"||result.result?.state!=="marked"||result.result.id!==n.id)throw Error("denied");
        await load();
      }));li.append(" ",mark);}else li.append(" · "+tr("Lu","Read"));
      events.append(li);
    }
  }
  async function execute(fn){if(busy)return;busy=true;controls();try{await fn();}catch{clear();status.textContent=tr("Notifications indisponibles ou autorisation retirée.","Notices unavailable or authorization withdrawn.");}finally{busy=false;controls();}}
  run.addEventListener("click",()=>void execute(load));panel.append(title,help,field,periodLabel,run,status,counts,events);host.append(panel);controls();return host;
}
function makeActiveSeasonCalendarPanel(item){
  const locale=fixtureLocale(),t=(fr,en)=>locale==="fr"?fr:en,make=(tag,text)=>{const n=document.createElement(tag);if(text)n.textContent=text;return n;};
  const panel=make("details"),title=t("Calendrier des saisons","Season calendar");
  panel.setAttribute("aria-label",title+" · "+item.name);
  panel.append(make("summary",title));
  panel.append(make("p",t("Choisis une série relue sur cette source active. Les dates, finales et fichiers sont déclarés par Sonarr, pas des preuves de diffusion ni de présence physique.","Choose a series read from this active source. Dates, finales and files are Sonarr declarations, not proof of broadcast or physical availability.")));
  const load=make("button",t("Charger les séries","Load series"));load.type="button";
  const form=make("form"),series=make("select"),mode=make("select"),season=make("input"),from=make("input"),to=make("input");
  series.add(new Option(t("Choisir une série","Choose a series"),""));series.disabled=true;
  const labels={schedule:t("Calendrier d’une saison","Season schedule"),upcoming:t("Nouvelles saisons à venir","Upcoming seasons"),finales:t("Finales déclarées","Declared finales"),completed:t("Saisons complètes (preuve source)","Completed seasons (source evidence)")};
  for(const [value,name] of Object.entries(labels))mode.add(new Option(name,value));
  season.type="number";season.min="0";season.max="2147483647";season.step="1";season.value="1";
  from.type=to.type="date";const now=new Date();from.value=now.toISOString().slice(0,10);to.value=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+30)).toISOString().slice(0,10);
  const specials=make("input"),period=make("input"),unmonitored=make("input");specials.type=period.type=unmonitored.type="checkbox";unmonitored.checked=true;
  const field=(label,node)=>{const p=make("p"),l=make("label",label+" ");l.append(node);p.append(l);form.append(p);return p;};
  field(t("Série","Series"),series);field(t("Vue de saison","Season view"),mode);
  const seasonField=field(t("Numéro de saison (0 pour les spéciaux)","Season number (0 for specials)"),season);
  const specialField=field(t("Inclure les spéciaux","Include specials"),specials);
  const periodField=field(t("Limiter les finales à une période","Limit finales to a period"),period);
  const fromField=field(t("Début de période saison (UTC)","Season period start (UTC)"),from),toField=field(t("Fin de période saison (UTC)","Season period end (UTC)"),to),unmonitoredField=field(t("Inclure les épisodes non surveillés","Include unmonitored episodes"),unmonitored);
  const submit=make("button",t("Lire le calendrier de saison","Read season calendar"));submit.type="submit";submit.disabled=true;
  const status=make("p"),results=make("ul"),pages=make("p");status.setAttribute("role","status");form.append(submit);panel.append(load,form,status,results,pages);
  let entries=new Map(),request=null,deadline=0,expiry;
  function clearResults(){request?.abort();request=null;results.replaceChildren();pages.replaceChildren();status.textContent="";submit.disabled=!series.value||!entries.has(series.value)||performance.now()>=deadline;load.disabled=false;}
  function reset(){clearTimeout(expiry);entries.clear();deadline=0;series.replaceChildren(new Option(t("Choisir une série","Choose a series"),""));series.disabled=true;clearResults();}
  function sync(){
    const window=mode.value==="upcoming"||(mode.value==="finales"&&period.checked);
    seasonField.hidden=mode.value!=="schedule"&&mode.value!=="finales";
    specialField.hidden=periodField.hidden=mode.value!=="finales";
    fromField.hidden=toField.hidden=unmonitoredField.hidden=!window;
    if(mode.value==="finales")season.placeholder=t("Toutes si vide","All if empty");else season.placeholder="";
  }
  sync();
  async function send(input,stop){
    const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:stop.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify(input)});
    if(!r.ok)throw Error("unavailable");return r.json();
  }
  load.addEventListener("click",async()=>{
    if(!panel.open||!panel.isConnected||!csrf)return;reset();
    const stop=new AbortController();request=stop;load.disabled=true;status.textContent=t("Lecture des séries…","Reading series…");
    const current=()=>request===stop&&panel.open&&panel.isConnected;
    try{
      const data=await send({action:"read",draftId:item.id},stop);
      if(!current())return;
      if(data.state!=="available"||data.kind!=="sonarr"||!Array.isArray(data.library?.series)||data.library.series.length>512||!data.episodeSelections)throw Error("unavailable");
      for(const row of data.library.series){
        const id=String(row.id),proof=data.episodeSelections[id];
        if(!Number.isSafeInteger(row.id)||row.id<1||row.id>2147483647||typeof row.title!=="string"||row.title.length<1||row.title.length>160||entries.has(id)||typeof proof!=="string"||!/^[0-9]{13}[.][a-f0-9]{64}$/.test(proof))throw Error("invalid series");
        entries.set(id,proof);series.add(new Option(row.title,id));
      }
      deadline=performance.now()+5*60000;series.disabled=entries.size===0;
      status.textContent=entries.size+" "+t("séries disponibles. Sélectionne une série.","series available. Select a series.");
      expiry=setTimeout(()=>{reset();status.textContent=t("Sélection expirée. Recharge les séries.","Selection expired. Reload series.");},5*60000);
    }catch{if(current()){reset();status.textContent=t("Séries indisponibles.","Series unavailable.");}}
    finally{if(request===stop){request=null;load.disabled=false;}}
  });
  const timeFormatter=new Intl.DateTimeFormat(locale,{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"});
  const monitoring=v=>v===true?t("Suivi","Monitored"):v===false?t("Non suivi","Unmonitored"):t("Suivi inconnu","Unknown monitoring");
  const file=v=>v===true?t("Fichier signalé","File reported"):v===false?t("Aucun fichier signalé","No file reported"):t("État fichier inconnu","Unknown file state");
  const date=(utc,day)=>utc!==null?timeFormatter.format(new Date(utc))+" UTC":day!==null?day+" · "+t("Heure inconnue","Unknown time"):t("Date inconnue","Unknown date");
  async function read(page=1){
    if(!panel.open||!panel.isConnected||!csrf||!series.value||!entries.has(series.value)||performance.now()>=deadline)return;
    clearResults();
    const q={source:item.id,mode:mode.value,page};
    if(q.mode==="schedule"||q.mode==="finales"&&season.value!==""){
      const n=Number(season.value);
      if(!Number.isSafeInteger(n)||n<0||n>2147483647||(q.mode==="schedule"&&season.value==="")){status.textContent=t("Saison invalide.","Invalid season.");return;}
      q.season=n;
    }
    if(q.mode==="finales"){q.includeSpecials=specials.checked;if(q.season===0&&!q.includeSpecials){status.textContent=t("Active les spéciaux pour la saison 0.","Include specials for season 0.");return;}}
    if(q.mode==="upcoming"||q.mode==="finales"&&period.checked){
      const start=Date.parse(from.value),end=Date.parse(to.value);
      if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>=31*86400000){status.textContent=t("Période de 1 à 31 jours.","Choose 1 to 31 days.");return;}
      q.window={from:from.value,to:to.value,includeUnmonitored:unmonitored.checked};
    }
    const stop=new AbortController();request=stop;submit.disabled=true;load.disabled=true;status.textContent=t("Lecture du calendrier…","Reading calendar…");
    const current=()=>request===stop&&panel.open&&panel.isConnected&&performance.now()<deadline;
    try{
      const data=await send({action:"season-calendar",draftId:item.id,seriesId:Number(series.value),selection:entries.get(series.value),query:q},stop);
      if(!current())return;
      if(data.state==="denied"){reset();status.textContent=t("Sélection ou autorisation expirée. Recharge les séries.","Selection or grant expired. Reload series.");return;}
      const r=data.result,n=v=>Number.isSafeInteger(v)&&v>=0&&v<=1500;
      if(data.state!=="season-calendar"||!r||r.state!=="observed"||r.mode!==q.mode||r.source!==item.id||r.basis!=="one-source-series-episode-declarations"||
        r.page!==page||!r.counts||![r.totalMatches,r.counts.candidates,r.counts.excluded,r.counts.unknown].every(n)||r.counts.candidates!==r.totalMatches+r.counts.excluded+r.counts.unknown||
        !Array.isArray(r.rows)||r.rows.length!==Math.min(20,Math.max(0,r.totalMatches-(page-1)*20))||r.nextPage!==(page*20<r.totalMatches?page+1:null))throw Error("calendar");
      const lines=document.createDocumentFragment(),seen=new Set();
      for(const e of r.rows){
        if(!e||!Number.isSafeInteger(e.seasonNumber)||e.seasonNumber<0)throw Error("season");
        let text,id;
        if(e.kind==="season"&&q.mode==="completed"){
          if(e.seasonNumber===0||!n(e.declaredEpisodes)||e.declaredEpisodes<1||e.declaredEpisodes!==e.finaleEpisodeNumber||!["season","series"].includes(e.declaredFinale)||e.evidence!=="all-contiguous-declared-episodes-report-file-with-declared-finale")throw Error("completion");
          id="s:"+e.seasonNumber;text=t("Saison ","Season ")+e.seasonNumber+" · "+e.declaredEpisodes+" "+t("épisodes contigus déclarent un fichier","contiguous episodes report a file")+" · "+t("finale déclarée : ","declared finale: ")+(e.declaredFinale==="series"?t("série","series"):t("saison","season"))+" · "+date(e.finaleAirDateUtc,e.finaleAirDate);
        }else if(e.kind==="episode"&&q.mode!=="completed"){
          if(!Number.isSafeInteger(e.episodeNumber)||e.episodeNumber<0||![true,false,null].includes(e.episodeMonitored)||![true,false,null].includes(e.fileReported)||!["season","series","midseason",null].includes(e.declaredFinale)||!["series-episode-one","season-episode-one",null].includes(e.premiere)||q.mode==="schedule"&&e.seasonNumber!==q.season)throw Error("episode");
          id="e:"+e.seasonNumber+":"+e.episodeNumber;text="S"+e.seasonNumber+" E"+e.episodeNumber+" · "+(e.title??t("Titre inconnu","Unknown title"))+" · "+date(e.airDateUtc,e.airDate)+" · "+monitoring(e.episodeMonitored)+" · "+file(e.fileReported)+(e.premiere?" · "+(e.premiere==="series-episode-one"?t("Première série","Series premiere"):t("Première saison","Season premiere")):"")+(e.declaredFinale?" · "+t("Finale déclarée : ","Declared finale: ")+({series:t("série","series"),season:t("saison","season"),midseason:t("mi-saison","midseason")}[e.declaredFinale]):"");
        }else throw Error("mode");
        if(seen.has(id))throw Error("duplicate");seen.add(id);lines.append(make("li",text));
      }
      results.replaceChildren(lines);status.textContent=t("Résultats : ","Matches: ")+r.totalMatches+" · "+t("Exclus : ","Excluded: ")+r.counts.excluded+" · "+t("Inconnus : ","Unknown: ")+r.counts.unknown+". "+t("Déclarations source uniquement.","Source declarations only.");
      const button=(name,target)=>{const b=make("button",name);b.type="button";b.addEventListener("click",()=>void read(target));return b;};
      if(page>1)pages.append(button(t("Page précédente","Previous page"),page-1)," ");
      if(r.nextPage!==null)pages.append(button(t("Page suivante","Next page"),r.nextPage));
    }catch{if(current())status.textContent=t("Calendrier de saison indisponible.","Season calendar unavailable.");}
    finally{if(request===stop){request=null;submit.disabled=false;load.disabled=false;}}
  }
  mode.addEventListener("change",()=>{if(mode.value==="finales")season.value="";else if(mode.value==="schedule"&&season.value==="")season.value="1";});
  for(const input of [series,mode,season,specials,period,from,to,unmonitored])input.addEventListener("change",()=>{clearResults();sync();});
  form.addEventListener("submit",e=>{e.preventDefault();void read(1);});
  panel.addEventListener("toggle",()=>{if(!panel.open)reset();});
  return panel;
}
async function renderActiveSources() {
  const result=await activeSourceRequest("list");
  if(result.state!=="listed") throw new Error("unavailable");
  attachCommandGateReview();
  const statsWidget=attachSystemHealth();
  const dashboard=makeDashboardLayoutController(result.dashboardLayout);
  const globalNodes={"mcp-statistics":statsWidget};
  if(result.items.length)globalNodes["library-overview"]=makeLibraryOverviewPanel(result.items);
  if(result.items.length>=2)globalNodes["source-diagnostics-group"]=makeActiveSourceDiagnosticsGroup(result.items);
  dashboard.register(dashboard.globalHost,globalNodes);
  if(result.items.length)rows.append(makeNotificationOverviewPanel(result.items));
  if(result.items.some(i=>i.kind==="sonarr"||i.kind==="radarr")){
    activeMixedAgenda=makePrivateMixedAgenda(result.items,true);const host=document.createElement("li");host.append(activeMixedAgenda.section);rows.append(host);
  }
  if(result.items.some(item=>item.kind==="radarr")){activeMovieBatch=makeActiveMovieBatchPanel();activeMovieMonitoringBatch=makeActiveMovieMonitoringBatchPanel();rows.append(activeMovieBatch.host,activeMovieMonitoringBatch.host);}
  if(result.items.some(item=>item.kind==="sonarr")){activeEpisodeMonitoringBatch=makeActiveEpisodeMonitoringBatchPanel();rows.append(activeEpisodeMonitoringBatch.host);}
  for(const item of result.items) {
    const row=document.createElement("li"),label=document.createElement("p"),button=document.createElement("button"),output=document.createElement("p");
    label.textContent=item.name+" · "+item.kind+" · "+(item.state==="active-targeted-search"?"Active (recherches ciblées autorisées)":"Active (lecture seule)")+" · version au dernier test "+item.version;
    button.type="button";button.textContent="Lire le catalogue actif";
    output.setAttribute("role","status");
    button.addEventListener("click",async()=>{
      button.disabled=true;output.textContent="Lecture en cours…";
      try {
        const response=await activeSourceRequest("read",item.id);
        if(response.state!=="available") {output.textContent="Source indisponible ou autorisation retirée.";return;}
        const entries=response.kind==="sonarr"?response.library.series:response.library.movies;
        output.textContent="Lecture vérifiée : "+entries.length+" médias. "+entries.slice(0,10).map(entry=>entry.title).join(" · ");
      } catch {output.textContent="Lecture indisponible.";}
      finally {button.disabled=false;}
    });
    const healthPanel=document.createElement("section"),healthTitle=document.createElement("h3"),healthDays=document.createElement("select"),healthRead=document.createElement("button"),healthNote=document.createElement("p"),healthIncidents=document.createElement("ul"),healthAlerts=document.createElement("ul"),healthTotals=document.createElement("p"),healthTrend=document.createElement("ol"),healthNext=document.createElement("button"),healthPrev=document.createElement("button");
    const healthLabel=(fr,en)=>fixtureLocale()==="en"?en:fr;
    const healthVersions=document.createElement("section"),versionSummary=document.createElement("p"),versionTrail=document.createElement("ul");
    healthVersions.setAttribute("aria-label",healthLabel("Versions et mises à jour","Versions and updates"));healthVersions.append(versionSummary,versionTrail);
    const noticePanel=document.createElement("section"),noticeSummary=document.createElement("p"),noticeRows=document.createElement("ul"),noticePrefs=document.createElement("div");
    noticePanel.setAttribute("aria-label",healthLabel("Notifications internes","Internal notifications"));noticePanel.append(noticeSummary,noticePrefs,noticeRows);
    async function noticeMutation(input){
      const response=await fetch("${activeArrConnectionsPath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({...input,draftId:item.id})});
      if(!response.ok||(await response.json()).state!=="notification-saved")throw Error("denied");
    }


    const healthNames={"operational":healthLabel("Opérationnelle","Operational"),"degraded":healthLabel("Dégradée","Degraded"),"unavailable":healthLabel("Inaccessible","Unavailable"),"auth-rejected":healthLabel("Authentification refusée","Authentication rejected"),"incompatible":healthLabel("Incompatible","Incompatible"),"maintenance":healthLabel("Maintenance","Maintenance"),"unknown":healthLabel("Inconnue","Unknown")};
    healthTitle.textContent=healthLabel("Supervision observée","Observed health");
    healthRead.type=healthNext.type=healthPrev.type="button";healthRead.textContent=healthLabel("Consulter la santé","Read health");
    healthNext.textContent=healthLabel("Périodes précédentes","Earlier periods");healthPrev.textContent=healthLabel("Périodes plus récentes","More recent periods");healthNext.hidden=healthPrev.hidden=true;
    healthTrend.setAttribute("aria-label",healthLabel("Historique de supervision","Health history"));
    healthAlerts.setAttribute("aria-label",healthLabel("Alertes de santé","Health alerts"));
    healthDays.setAttribute("aria-label",healthLabel("Période de supervision","Health period"));
    healthDays.add(new Option(healthLabel("24 dernières heures","Last 24 hours"),"1"));
    healthDays.add(new Option(healthLabel("7 derniers jours","Last 7 days"),"7"));
    healthDays.add(new Option(healthLabel("30 jours calendaires UTC","30 UTC calendar days"),"30"));
    healthDays.add(new Option(healthLabel("365 jours calendaires UTC","365 UTC calendar days"),"365"));
    healthNote.setAttribute("role","status");
    let healthPage=1,healthNextPage=null;
    const resetHealth=()=>{healthNote.textContent="";healthTotals.textContent="";healthIncidents.replaceChildren();healthTrend.replaceChildren();healthAlerts.replaceChildren();versionSummary.textContent="";versionTrail.replaceChildren();noticeSummary.textContent="";noticeRows.replaceChildren();noticePrefs.replaceChildren();healthNext.hidden=healthPrev.hidden=true;healthNextPage=null;};
    healthDays.addEventListener("change",resetHealth);
    async function readHealth(page){
      resetHealth();healthRead.disabled=healthDays.disabled=healthNext.disabled=healthPrev.disabled=true;healthNote.textContent=healthLabel("Lecture de la supervision…","Reading health…");
      try{
        const days=Number(healthDays.value);
        const response=await fetch("${activeArrConnectionsPath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"health-history",draftId:item.id,days,trendPage:page})});
        if(!response.ok)throw Error("unavailable");
        const data=await response.json(),r=data.result,s=r?.statistics;
        if(!healthPanel.isConnected)return;
        if(data.state!=="health-history"||r.source!==item.id||r.days!==days||!s||!Array.isArray(r.incidents)||!r.trend||r.trend.page!==page||!Array.isArray(r.trend.buckets))throw Error("unavailable");
        const pct=v=>typeof v==="number"&&Number.isFinite(v)?(v*100).toLocaleString(fixtureLocale(),{maximumFractionDigits:1})+" %":healthLabel("Inconnue","Unknown");
        const latest=r.latest&&!r.latest.stale?healthNames[r.latest.state]:healthLabel("Inconnue (pas de mesure récente)","Unknown (no recent measurement)");
        healthNote.textContent=latest+" · "+healthLabel("Couverture","Coverage")+" "+pct(s.coverageRatio)+" · "+healthLabel("Disponibilité observée hors maintenance","Observed availability excluding maintenance")+" "+pct(s.availableRatio)+" · "+healthLabel("Latence p95","p95 latency")+" "+(s.latency?(r.quantilePrecisionMs?"≈ ":"")+Math.round(s.latency.p95Ms)+" ms":healthLabel("inconnue","unknown"))+". "+healthLabel("Les périodes non observées ne sont pas comptées comme disponibles.","Unobserved periods do not count as available.");
        const v=r.versions;
        if(v){
          const observed=v.observed,update=v.update;
          const stateLabels={"matches-activation":healthLabel("Conforme à l’activation","Matches activation"),"changed-since-activation":healthLabel("Version modifiée depuis l’activation","Version changed since activation"),unknown:healthLabel("Compatibilité inconnue","Compatibility unknown")};
          const updateLabel=update.state==="available"?healthLabel("Mise à jour signalée","Update reported")+" "+update.candidateVersion:update.state==="current"?healthLabel("Version à jour signalée","Current version reported"):healthLabel("Mise à jour inconnue","Update unknown");
          versionSummary.textContent=healthLabel("Version observée","Observed version")+": "+(observed?observed.version+" · "+observed.branch+" · "+new Date(observed.observedAtMs).toLocaleString(fixtureLocale())+(observed.stale?" · "+healthLabel("preuve ancienne","stale evidence"):""):healthLabel("inconnue","unknown"))+" · "+healthLabel("Dernier test","Last activation test")+": "+v.activationVersion+" · "+stateLabels[v.activationCompatibility]+" · "+healthLabel("Référence lecture épinglée","Pinned read reference")+": "+(v.referenceVersion||healthLabel("inconnue","unknown"))+" · "+updateLabel+(update.checkedAtMs?" · "+healthLabel("Vérification","Checked")+" "+new Date(update.checkedAtMs).toLocaleString(fixtureLocale()):"")+(update.stale?" · "+healthLabel("preuve ancienne","stale evidence"):"");
          for(const h of v.history||[]){const li=document.createElement("li");li.textContent=new Date(h.observedAtMs).toLocaleString(fixtureLocale())+" · "+h.version+" · "+h.branch;versionTrail.append(li);}
          if(v.historyTruncated){const li=document.createElement("li");li.textContent=healthLabel("30 dernières transitions horaires affichées.","Latest 30 hourly changes shown.");versionTrail.append(li);}
          if(v.officialReleasesUrl==="https://github.com/Sonarr/Sonarr/releases"||v.officialReleasesUrl==="https://github.com/Radarr/Radarr/releases"){const link=document.createElement("a");link.href=v.officialReleasesUrl;link.textContent=healthLabel("Versions officielles","Official releases");link.target="_blank";link.rel="noopener noreferrer";versionSummary.append(" · ",link);}
        }
        const notices=r.notifications;
        if(notices){
          noticeSummary.textContent=notices.unread+" "+healthLabel("notifications non lues","unread notifications")+(r.dailyDigest?" · "+healthLabel("Aujourd’hui","Today")+": "+r.dailyDigest.count:"")+(r.weeklyDigest?" · "+healthLabel("Cette semaine","This week")+": "+r.weeklyDigest.count:"");
          if(notices.calendarCollection){const coverage=document.createElement("p");const coverageLabels={claimed:healthLabel("Collecte en cours","Collection in progress"),observed:healthLabel("Fenêtre observée","Window observed"),partial:healthLabel("Partielle","Partial"),unavailable:healthLabel("Indisponible","Unavailable")};for(const [kind,w] of Object.entries(notices.calendarCollection)){if(!w){coverage.append((kind==="near"?healthLabel("Proche","Near"):healthLabel("Lointaine","Far"))+" : "+healthLabel("Aucune preuve","No evidence")+" · ");continue;}coverage.append((kind==="near"?healthLabel("Proche","Near"):healthLabel("Dernière fenêtre lointaine","Latest far window"))+" "+w.from+" → "+w.to+" : "+coverageLabels[w.status]+(w.stale?" · "+healthLabel("ancienne","stale"):"")+" · ");}noticePrefs.append(coverage);}
          const codeLabels={"source-incident":healthLabel("Incident de connexion","Connectivity incident"),"native-health-warning":healthLabel("Avertissement natif","Native warning"),"native-health-error":healthLabel("Erreur native","Native error"),"storage-warning":healthLabel("Stockage faible","Low storage"),"storage-critical":healthLabel("Stockage critique","Critical storage"),"latency-warning":healthLabel("Latence élevée","High latency"),"download-queue-blocked":healthLabel("File : blocages observés","Queue: observed blocks"),"download-queue-failed":healthLabel("File : échecs observés","Queue: observed failures"),"download-possible-stagnation":healthLabel("File : stagnation possible","Queue: possible stagnation"),"version-update":healthLabel("Mise à jour signalée","Update reported"),"calendar-date-changed":healthLabel("Date annoncée modifiée","Reported date changed"),"episode-file-available":healthLabel("Fichier épisode constaté","Episode file observed"),"movie-file-available":healthLabel("Fichier film constaté","Movie file observed"),"digital-date-declared":healthLabel("Date numérique annoncée","Digital date reported"),"finale-declared":healthLabel("Finale déclarée par Sonarr","Finale declared by Sonarr")};
          for(const n of notices.items||[]){const li=document.createElement("li"),label=document.createElement("span");label.textContent=(codeLabels[n.code]||healthLabel("Notification","Notification"))+" · "+new Date(n.observedAtMs).toLocaleString(fixtureLocale())+(n.candidateVersion?" · "+n.candidateVersion:"")+(n.transition==="closed"?" · "+healthLabel("Rétablissement","Recovery"):n.transition==="condition-ended"?" · "+healthLabel("Condition non observée, pas de preuve de résolution","Condition not observed, not proof of resolution"):"")+(n.calendarDetail?" · "+n.calendarDetail.label+(n.calendarDetail.mediaKind==="episode"?" · S"+n.calendarDetail.seasonNumber+"E"+n.calendarDetail.episodeNumber:"")+(n.calendarDetail.previousDate?" · "+n.calendarDetail.previousDate+" → "+n.calendarDetail.currentDate:n.calendarDetail.currentDate?" · "+n.calendarDetail.currentDate:""):"");li.append(label);
            if(n.readAtMs===null){const mark=document.createElement("button");mark.type="button";mark.textContent=healthLabel("Marquer lu","Mark read");mark.addEventListener("click",async()=>{mark.disabled=true;try{await noticeMutation({action:"notification-mark",eventId:n.id});await readHealth(page);}catch{noticeSummary.textContent=healthLabel("Marquage refusé.","Mark refused.");mark.disabled=false;}});li.append(" ",mark);}
            noticeRows.append(li);}
          for(const category of ["health","version",...(notices.preferences.calendar===undefined?[]:["calendar"])]){const selector=document.createElement("select"),label=document.createElement("label");label.textContent=category==="health"?healthLabel("Santé","Health"):category==="version"?healthLabel("Versions","Versions"):healthLabel("Calendrier","Calendar");
            for(const [mode,labelText] of [["individual",healthLabel("Individuel","Individual")],["daily",healthLabel("Résumé quotidien","Daily digest")],["weekly",healthLabel("Résumé hebdomadaire","Weekly digest")],["none",healthLabel("Aucun","None")]])selector.add(new Option(labelText,mode));
            selector.value=notices.preferences[category];selector.addEventListener("change",async()=>{selector.disabled=true;try{await noticeMutation({action:"notification-preference",category,mode:selector.value});await readHealth(page);}catch{selector.value=notices.preferences[category];noticeSummary.textContent=healthLabel("Préférence refusée.","Preference refused.");selector.disabled=false;}});label.append(" ",selector);noticePrefs.append(label," ");}
          if(notices.preferences.downloadEvents){
            const details=document.createElement("details"),heading=document.createElement("summary"),help=document.createElement("p");heading.textContent=healthLabel("Notifications de téléchargement par canal","Download notifications by channel");help.textContent=healthLabel("Désactivées par défaut pour chaque canal. Active uniquement ceux souhaités ; aucun historique antérieur diffusé, SMTP/webhook nécessitent une route déjà approuvée.","Off by default per channel. Enable only desired channels; no historical backfill, SMTP/webhook require an already approved route.");details.append(heading,help);
            for(const channel of ["internal","smtp","webhook"]){
              const selector=document.createElement("select"),label=document.createElement("label");label.textContent=channel==="internal"?healthLabel("Interne","Internal"):channel.toUpperCase();selector.setAttribute("aria-label",healthLabel("Notifications téléchargement ","Download notifications ")+label.textContent);
              const original=notices.preferences.downloadEvents.find(p=>p.channel===channel)?.mode??"none";
              for(const [mode,caption] of [["none",healthLabel("Aucun","None")],["individual",healthLabel("Individuel","Individual")],["daily",healthLabel("Résumé quotidien","Daily digest")],["weekly",healthLabel("Résumé hebdomadaire","Weekly digest")]])selector.add(new Option(caption,mode));
              selector.value=original;selector.addEventListener("change",async()=>{selector.disabled=true;try{await noticeMutation({action:"download-notification-preference",channel,mode:selector.value});await readHealth(page);}catch{selector.value=original;noticeSummary.textContent=healthLabel("Préférence refusée.","Preference refused.");selector.disabled=false;}});label.append(" ",selector);details.append(label," ");
            }noticePrefs.append(details);
          }
          if(notices.preferences.calendarEvents){
            const details=document.createElement("details"),heading=document.createElement("summary"),help=document.createElement("p");heading.textContent=healthLabel("Préférences calendrier par événement et canal","Calendar preferences by event and channel");help.textContent=healthLabel("SMTP/webhook : désactivés tant que tu ne choisis pas explicitement un mode. Aucun historique ancien diffusé ; une route approuvée reste nécessaire.","SMTP/webhook are off until a mode is explicitly selected. No historical backfill; an approved route is still required.");details.append(heading,help);
            for(const code of ["calendar-date-changed","episode-file-available","movie-file-available","digital-date-declared","finale-declared"]){
              const group=document.createElement("fieldset"),legend=document.createElement("legend");legend.textContent=codeLabels[code];group.append(legend);
              for(const channel of ["internal","smtp","webhook"]){const selector=document.createElement("select"),label=document.createElement("label");label.textContent=channel==="internal"?healthLabel("Centre interne","Internal centre"):channel==="smtp"?"SMTP":"Webhook";
                if(channel==="internal")selector.add(new Option(healthLabel("Hériter du calendrier","Inherit calendar mode"),"inherit"));
                for(const [mode,labelText] of [["individual",healthLabel("Individuel","Individual")],["daily",healthLabel("Résumé quotidien","Daily digest")],["weekly",healthLabel("Résumé hebdomadaire","Weekly digest")],["none",healthLabel("Aucun","None")]])selector.add(new Option(labelText,mode));
                const original=notices.preferences.calendarEvents.find(p=>p.code===code&&p.channel===channel)?.mode||(channel==="internal"?"inherit":"none");selector.value=original;
                selector.addEventListener("change",async()=>{selector.disabled=true;try{await noticeMutation({action:"calendar-notification-preference",code,channel,mode:selector.value});await readHealth(page);}catch{selector.value=original;noticeSummary.textContent=healthLabel("Préférence refusée.","Preference refused.");selector.disabled=false;}});label.append(" ",selector);group.append(label," ");
              }details.append(group);
            }noticePrefs.append(details);
          }
        }
        const totals=r.incidentTotals;
        if(totals){const mins=v=>Math.round(v/60000).toLocaleString(fixtureLocale())+" min";healthTotals.textContent=totals.count+" "+healthLabel("incidents","incidents")+" · "+totals.open+" "+healthLabel("ouverts","open")+" · "+healthLabel("Indisponibilité observée","Observed downtime")+" "+mins(totals.observedUnavailableMs)+" · "+healthLabel("Durée écoulée des incidents (périodes non observées incluses)","Incident elapsed time (includes unobserved gaps)")+" "+mins(totals.elapsedMs);}
        const alertLabels={"source-incident":healthLabel("Incident de connexion","Connectivity incident"),"native-health-warning":healthLabel("Avertissement natif","Native warning"),"native-health-error":healthLabel("Erreur native","Native error"),"storage-warning":healthLabel("Stockage sous 10 %","Storage below 10%"),"storage-critical":healthLabel("Stockage sous 5 %","Storage below 5%"),"latency-warning":healthLabel("Latence au-dessus de 2 s","Latency above 2 s")};
        for(const a of r.alerts||[]){const li=document.createElement("li");li.textContent=(a.severity==="critical"?healthLabel("Critique","Critical"):healthLabel("Avertissement","Warning"))+" · "+alertLabels[a.code]+(a.stale?" · "+healthLabel("Dernière preuve ancienne","Last evidence stale"):"");healthAlerts.append(li);}
        for(const incident of r.incidents){const li=document.createElement("li");li.textContent=(healthNames[incident.reason]||healthLabel("Incident","Incident"))+" · "+new Date(incident.openedAtMs).toLocaleString(fixtureLocale())+" · "+(incident.closedAtMs===null?healthLabel("Ouvert","Open"):incident.resolution==="observed-recovery"?healthLabel("Rétablissement observé","Observed recovery"):healthLabel("Historique interrompu","History interrupted"));healthIncidents.append(li);}
        if(r.incidentsTruncated){const li=document.createElement("li");li.textContent=healthLabel("100 derniers incidents affichés.","Latest 100 incidents shown.");healthIncidents.append(li);}
        for(const b of r.trend.buckets){const li=document.createElement("li");li.textContent=new Date(b.fromMs).toISOString().slice(0,r.trend.granularity==="hour"?16:10).replace("T"," ")+" UTC · "+healthLabel("Couverture","Coverage")+" "+pct(b.coverageRatio)+" · "+healthLabel("Disponibilité","Availability")+" "+pct(b.availableRatio);healthTrend.append(li);}
        healthPage=r.trend.page;healthNextPage=r.trend.nextPage;healthPrev.hidden=healthPage<=1;healthNext.hidden=healthNextPage===null;
      }catch{healthNote.textContent=healthLabel("Supervision indisponible ou autorisation retirée.","Health unavailable or authorization withdrawn.");}finally{healthRead.disabled=healthDays.disabled=healthNext.disabled=healthPrev.disabled=false;}
    }
    healthRead.addEventListener("click",()=>readHealth(1));
    healthNext.addEventListener("click",()=>{if(healthNextPage!==null)void readHealth(healthNextPage);});
    healthPrev.addEventListener("click",()=>{if(healthPage>1)void readHealth(healthPage-1);});
    healthPanel.append(healthTitle,healthDays,healthRead,healthNote,healthVersions,noticePanel,healthTotals,healthAlerts,healthIncidents,healthTrend,healthPrev,healthNext);
    if(item.webhook?.state==="waiting"||item.webhook?.state==="observed"){
      const hint=document.createElement("p");const w=item.webhook;
      if(w.state==="waiting")hint.textContent=healthLabel("Webhook entrant activé : aucune observation réconciliée.","Incoming webhook enabled: no reconciled observation.");
      else if(w.causal==="not-established"&&["transfer","catalogue","health"].includes(w.category)&&["reachable","unverified"].includes(w.api)&&Number.isFinite(Date.parse(w.observedAt))&&["complete-first-page","partial-first-page","unverified","not-checked"].includes(w.queue)&&["complete-first-page","partial-first-page","unverified","not-checked"].includes(w.history)&&["reported","none","unverified","not-checked"].includes(w.targetFile)){
        const labels={transfer:healthLabel("Transfert","Transfer"),catalogue:healthLabel("Catalogue","Catalogue"),health:healthLabel("Santé","Health"),"complete-first-page":healthLabel("Première page complète","Complete first page"),"partial-first-page":healthLabel("Page partielle","Partial page"),unverified:healthLabel("Non vérifié","Unverified"),"not-checked":healthLabel("Non contrôlé","Not checked"),reported:healthLabel("Fichier déclaré","File declared"),none:healthLabel("Aucun fichier déclaré","No file declared")};
        hint.textContent=healthLabel("Dernière vérification API déclenchée par webhook : ","Last API observation triggered by webhook: ")+labels[w.category]+" · "+new Date(w.observedAt).toLocaleString(fixtureLocale())+" · "+(w.api==="reachable"?healthLabel("API accessible","API reachable"):labels.unverified)+" · "+healthLabel("File : ","Queue: ")+labels[w.queue]+" · "+healthLabel("Historique : ","History: ")+labels[w.history]+" · "+labels[w.targetFile]+". "+healthLabel("Aucun lien causal ni présence sur disque établis.","No causal link or disk presence established.");
      }else hint.textContent=healthLabel("Observation webhook indisponible.","Webhook observation unavailable.");
      healthPanel.append(hint);
    }
    const downloadPanel=document.createElement("section"),downloadTitle=document.createElement("h3"),downloadDays=document.createElement("select"),downloadRead=document.createElement("button"),downloadNote=document.createElement("p"),downloadSamples=document.createElement("ol");
    downloadTitle.textContent=healthLabel("Historique observé des téléchargements","Observed download history");
    downloadDays.setAttribute("aria-label",healthLabel("Période de téléchargement","Download observation period"));
    downloadDays.add(new Option(healthLabel("24 dernières heures","Last 24 hours"),"1"));downloadDays.add(new Option(healthLabel("7 derniers jours","Last 7 days"),"7"));
    downloadRead.type="button";downloadRead.textContent=healthLabel("Consulter les observations","Read observations");downloadNote.setAttribute("role","status");
    downloadDays.addEventListener("change",()=>{downloadNote.textContent="";downloadSamples.replaceChildren();});
    downloadRead.addEventListener("click",async()=>{
      downloadRead.disabled=downloadDays.disabled=true;downloadSamples.replaceChildren();downloadNote.textContent=healthLabel("Lecture des observations…","Reading observations…");
      try{
        const days=Number(downloadDays.value),response=await fetch("${activeArrConnectionsPath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"download-observations",draftId:item.id,days})});
        if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;
        if(!downloadPanel.isConnected)return;
        if(data.state!=="download-observations"||r.source!==item.id||r.days!==days||r.intervalMs!==60000||r.basis!=="sampled-page-counts-not-transfer-totals"||!Array.isArray(r.recent)||r.recent.length>20)throw Error("unavailable");
        const valid=n=>Number.isSafeInteger(n)&&n>=0;
        if(![r.expectedSlots,r.recordedSlots,r.maintenanceSlots,r.missingSlots,r.queue.complete,r.queue.partial,r.queue.unavailable,r.history.complete,r.history.partial,r.history.unavailable].every(valid)||r.expectedSlots!==days*1440||r.recordedSlots+r.missingSlots!==r.expectedSlots||r.queue.complete+r.queue.partial+r.queue.unavailable+r.maintenanceSlots!==r.recordedSlots||r.history.complete+r.history.partial+r.history.unavailable+r.maintenanceSlots!==r.recordedSlots)throw Error("coverage");
        const pp=v=>v===null?healthLabel("Non vérifiée","Unverified"):v.rows===v.total?healthLabel("Page complète","Complete page"):healthLabel("Page partielle","Partial page");
        if((r.queue.peakReportedTotal!==null&&!valid(r.queue.peakReportedTotal))||(r.queue.peakDownloadingInPage!==null&&!valid(r.queue.peakDownloadingInPage))||(r.queue.peakReportedTotal===null)!==(r.queue.complete+r.queue.partial===0)||(r.queue.peakDownloadingInPage===null)!==(r.queue.peakReportedTotal===null)||r.queue.peakDownloadingInPage>r.queue.peakReportedTotal)throw Error("peak");
        const unknown=healthLabel("Inconnu","Unknown"),numberOrUnknown=n=>n===null?unknown:String(n),size=n=>n===null?unknown:(n/1048576).toLocaleString(fixtureLocale(),{maximumFractionDigits:2})+" "+healthLabel("Mio","MiB");

        downloadNote.textContent=healthLabel("Créneaux observés : ","Observed slots: ")+r.recordedSlots+"/"+r.expectedSlots+" · "+healthLabel("Manquants : ","Missing: ")+r.missingSlots+" · "+healthLabel("Maintenance : ","Maintenance: ")+r.maintenanceSlots+" · "+healthLabel("File complète : ","Complete queue: ")+r.queue.complete+" · "+healthLabel("File partielle : ","Partial queue: ")+r.queue.partial+" · "+healthLabel("Historique complet : ","Complete history: ")+r.history.complete+" · "+healthLabel("Historique partiel : ","Partial history: ")+r.history.partial+" · "+healthLabel("Pic du total natif : ","Peak native total: ")+numberOrUnknown(r.queue.peakReportedTotal)+" · "+healthLabel("Pic téléchargements sur la page : ","Peak page downloading: ")+numberOrUnknown(r.queue.peakDownloadingInPage)+(r.latestStale?". "+healthLabel("Aucune mesure récente.","No recent sample."):"")+". "+healthLabel("Instantanés de page, pas de total de transferts ni preuve d’importation.","Page snapshots, not unique transfer totals or proof of import.");
        for(const s of r.recent){
          if(!valid(s.observedAtMs)||!Number.isFinite(s.observedAtMs)||!["observed","unavailable","maintenance"].includes(s.state))throw Error("sample");
          for(const page of [s.queue,s.history])if(page!==null&&(!valid(page.rows)||!valid(page.total)||page.rows!==Math.min(25,page.total)))throw Error("page");
          if(s.queue!==null&&(![s.queue.waiting,s.queue.downloading,s.queue.paused,s.queue.importing,s.queue.blocked,s.queue.failed,s.queue.other].every(valid)||s.queue.waiting+s.queue.downloading+s.queue.paused+s.queue.importing+s.queue.blocked+s.queue.failed+s.queue.other!==s.queue.rows||!valid(s.queue.sizeKnown)||!valid(s.queue.remainingKnown)||s.queue.sizeKnown>s.queue.rows||s.queue.remainingKnown>s.queue.rows||(s.queue.sizeBytes!==null&&!valid(s.queue.sizeBytes))||(s.queue.remainingBytes!==null&&!valid(s.queue.remainingBytes))||(s.queue.sizeKnown===0&&s.queue.sizeBytes!==null)||(s.queue.remainingKnown===0&&s.queue.remainingBytes!==null)))throw Error("queue");
          if(s.queue?.stagnation){const t=s.queue.stagnation;if(![t.thresholdMinutes,t.eligible,t.possible].every(valid)||t.thresholdMinutes<1||t.thresholdMinutes>1440||t.possible>t.eligible||t.eligible>s.queue.downloading||s.queue.rows!==s.queue.total)throw Error("stagnation");}
          if(s.history!==null&&(![s.history.grabs,s.history.imports,s.history.failures,s.history.other,s.history.dated].every(valid)||s.history.grabs+s.history.imports+s.history.failures+s.history.other!==s.history.rows||s.history.dated>s.history.rows))throw Error("history");
          const line=document.createElement("li"),when=new Date(s.observedAtMs).toLocaleString(fixtureLocale());
          line.textContent=when+" · "+(s.state==="maintenance"?healthLabel("Maintenance","Maintenance"):healthLabel("File : ","Queue: ")+pp(s.queue)+(s.queue?" "+s.queue.rows+"/"+s.queue.total+" · "+healthLabel("Téléchargements : ","Downloading: ")+s.queue.downloading+" · "+healthLabel("En attente : ","Waiting: ")+s.queue.waiting+" · "+healthLabel("En pause : ","Paused: ")+s.queue.paused+" · "+healthLabel("Import : ","Import: ")+s.queue.importing+" · "+healthLabel("Bloqués/échecs : ","Blocked/failed: ")+s.queue.blocked+"/"+s.queue.failed+" · "+healthLabel("Autres : ","Other: ")+s.queue.other+" · "+healthLabel("Volume connu : ","Known volume: ")+size(s.queue.sizeBytes)+" ("+s.queue.sizeKnown+"/"+s.queue.rows+") · "+healthLabel("Restant connu : ","Known remaining: ")+size(s.queue.remainingBytes)+" ("+s.queue.remainingKnown+"/"+s.queue.rows+")":"")+" · "+healthLabel("Historique : ","History: ")+pp(s.history)+(s.history?" "+s.history.rows+"/"+s.history.total+" · "+healthLabel("Imports signalés sur la page : ","Reported imports on page: ")+s.history.imports+" · "+healthLabel("Échecs signalés : ","Reported failures: ")+s.history.failures+" · "+healthLabel("Dates connues : ","Known dates: ")+s.history.dated+"/"+s.history.rows:""));
          if(s.queue?.stagnation){const t=s.queue.stagnation;line.textContent+=" · "+healthLabel("Stagnation possible (observations rapprochées) : ","Possible stagnation (closely spaced samples): ")+t.possible+"/"+t.eligible+" · "+healthLabel("Seuil : ","Threshold: ")+t.thresholdMinutes+" min";}
          downloadSamples.append(line);
        }
      }catch{downloadSamples.replaceChildren();downloadNote.textContent=healthLabel("Historique des téléchargements indisponible.","Download observations unavailable.");}finally{downloadRead.disabled=downloadDays.disabled=false;}
    });
    downloadPanel.append(downloadTitle,downloadDays,downloadRead,downloadNote,downloadSamples);
    const tastePanel=document.createElement("section"),tasteTitle=document.createElement("h3"),tasteRead=document.createElement("button"),tasteForm=document.createElement("form"),tasteStatus=document.createElement("p"),tasteLike=document.createElement("select"),tasteExclude=document.createElement("select"),tasteRating=document.createElement("input"),tasteEnded=document.createElement("input"),tasteSave=document.createElement("button"),tasteHelp=document.createElement("p");
    const tasteGenres=${JSON.stringify(libraryGenreKeys.filter((g) => g !== "other"))};
    tastePanel.setAttribute("aria-label",healthLabel("Préférences et recommandations","Preferences and recommendations"));tasteTitle.textContent=healthLabel("Préférences et recommandations","Preferences and recommendations");
    tasteHelp.textContent=healthLabel("Profil personnel, commun à vos sources approuvées. Les candidats sont des copies déclarées par cette instance ; aucune recherche, aucun ajout ou téléchargement automatique.","Personal profile shared across your approved sources. Candidates are copies declared by this instance; no search, automatic addition or download.");
    tasteRead.type="button";tasteRead.textContent=healthLabel("Lire mes préférences","Read my preferences");tasteStatus.setAttribute("role","status");
    tasteLike.multiple=tasteExclude.multiple=true;tasteLike.size=tasteExclude.size=6;
    for(const g of tasteGenres){tasteLike.add(new Option(g,g));tasteExclude.add(new Option(g,g));}
    tasteLike.setAttribute("aria-label",healthLabel("Genres aimés","Liked genres"));tasteExclude.setAttribute("aria-label",healthLabel("Genres exclus","Excluded genres"));
    tasteRating.type="number";tasteRating.min="0";tasteRating.max="10";tasteRating.step="0.1";tasteRating.setAttribute("aria-label",healthLabel("Note minimale sur 10 (facultative)","Minimum rating out of 10 (optional)"));
    tasteEnded.type="checkbox";tasteEnded.setAttribute("aria-label",healthLabel("Séries terminées uniquement","Ended series only"));
    const tasteLabel=(caption,input)=>{const label=document.createElement("label");label.textContent=caption;label.append(" ",input);return label;};
    tasteForm.append(tasteLabel(healthLabel("Genres aimés","Liked genres"),tasteLike),tasteLabel(healthLabel("Genres exclus","Excluded genres"),tasteExclude),tasteLabel(healthLabel("Note minimale sur 10 (facultative)","Minimum rating out of 10 (optional)"),tasteRating),tasteLabel(healthLabel("Séries terminées uniquement","Ended series only"),tasteEnded));
    tasteSave.type="submit";tasteSave.textContent=healthLabel("Enregistrer mes préférences","Save my preferences");tasteForm.append(tasteSave);tasteForm.hidden=true;
    const candidateFilter=document.createElement("select"),candidateRead=document.createElement("button"),candidateStatus=document.createElement("p"),candidateRows=document.createElement("ol"),candidatePrev=document.createElement("button"),candidateNext=document.createElement("button");
    candidateFilter.setAttribute("aria-label",healthLabel("État des fichiers candidats","Candidate file state"));for(const [v,label] of [["reported",healthLabel("Fichier déclaré","File reported")],["none",healthLabel("Sans fichier déclaré","No file reported")],["all",healthLabel("Toutes les copies","All copies")]])candidateFilter.add(new Option(label,v));
    candidateRead.type=candidatePrev.type=candidateNext.type="button";candidateRead.textContent=healthLabel("Proposer des candidats locaux","Suggest local candidates");candidatePrev.textContent=healthLabel("Page précédente","Previous page");candidateNext.textContent=healthLabel("Page suivante","Next page");candidateStatus.setAttribute("role","status");
    let tasteVersion=null,candidatePage=1,tasteBusy=false,candidateController;
    candidatePrev.hidden=candidateNext.hidden=true;
    const selectedTaste=select=>Array.from(select.selectedOptions,o=>o.value);
    const validTasteList=v=>Array.isArray(v)&&v.length<=tasteGenres.length&&new Set(v).size===v.length&&v.every(g=>tasteGenres.includes(g));
    function setTasteForm(canEdit){for(const control of [tasteLike,tasteExclude,tasteRating,tasteEnded,tasteSave])control.disabled=!canEdit;tasteForm.hidden=false;}
    function clearCandidates(){candidateController?.abort();candidateController=undefined;candidateRows.replaceChildren();candidateStatus.textContent="";candidatePage=1;candidatePrev.hidden=candidateNext.hidden=true;candidateRead.disabled=false;}
    function clearTaste(){tasteVersion=null;tasteForm.hidden=true;for(const option of [...tasteLike.options,...tasteExclude.options])option.selected=false;tasteRating.value="";tasteEnded.checked=false;clearCandidates();}
    function validateTaste(v){const p=v?.preference;return v?.source===item.id&&["visible","saved"].includes(v.state)&&v.effect==="own-account-local-only"&&typeof v.canEdit==="boolean"&&p&&validTasteList(p.likedGenres)&&validTasteList(p.excludedGenres)&&!p.likedGenres.some(g=>p.excludedGenres.includes(g))&&(p.minimumRatingTenths===null||Number.isSafeInteger(p.minimumRatingTenths)&&p.minimumRatingTenths>=0&&p.minimumRatingTenths<=100)&&typeof p.endedSeriesOnly==="boolean"&&Number.isSafeInteger(p.version)&&p.version>=0&&p.version<=2147483647&&((p.version===0&&p.updatedAtMs===null)||(p.version>0&&Number.isSafeInteger(p.updatedAtMs)&&p.updatedAtMs>0));}
    async function tasteRequest(action,extra={},signal){const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",...(signal?{signal}:{}),headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,...extra})});if(!response.ok)throw Error("unavailable");return response.json();}
    function showTaste(v){if(!validateTaste(v))throw Error("invalid");const p=v.preference;tasteVersion=p.version;for(const option of tasteLike.options)option.selected=p.likedGenres.includes(option.value);for(const option of tasteExclude.options)option.selected=p.excludedGenres.includes(option.value);tasteRating.value=p.minimumRatingTenths===null?"":String(p.minimumRatingTenths/10);tasteEnded.checked=p.endedSeriesOnly;setTasteForm(v.canEdit);}
    tasteRead.addEventListener("click",async()=>{if(tasteBusy)return;tasteBusy=true;tasteRead.disabled=true;clearTaste();tasteStatus.textContent=healthLabel("Lecture en cours…","Reading…");try{const data=await tasteRequest("taste-read");if(!tastePanel.isConnected)return;if(data.state!=="taste-read"||data.result?.state!=="visible")throw Error("unavailable");showTaste(data.result);tasteStatus.textContent=healthLabel("Préférences personnelles lues.","Personal preferences read.");}catch{clearTaste();tasteStatus.textContent=healthLabel("Préférences indisponibles.","Preferences unavailable.");}finally{tasteBusy=false;tasteRead.disabled=false;}});
    tasteForm.addEventListener("submit",async event=>{event.preventDefault();if(tasteBusy||tasteVersion===null||tasteSave.disabled)return;const likedGenres=selectedTaste(tasteLike),excludedGenres=selectedTaste(tasteExclude),n=tasteRating.value===""?null:Math.round(Number(tasteRating.value)*10);if(likedGenres.some(g=>excludedGenres.includes(g))||(n!==null&&(!Number.isSafeInteger(n)||n<0||n>100))){tasteStatus.textContent=healthLabel("Choix contradictoires ou note invalide.","Conflicting choices or invalid rating.");return;}const expectedVersion=tasteVersion,preference={likedGenres,excludedGenres,minimumRatingTenths:n,endedSeriesOnly:tasteEnded.checked};tasteBusy=true;tasteRead.disabled=true;setTasteForm(false);clearCandidates();try{const data=await tasteRequest("taste-save",{expectedVersion,preference,confirmedByUser:true});if(!tastePanel.isConnected)return;if(data.state==="taste-save"&&data.result?.state==="conflict"){clearTaste();tasteStatus.textContent=healthLabel("Profil modifié ailleurs. Relisez avant de modifier.","Profile changed elsewhere. Read again before editing.");return;}if(data.state!=="taste-save"||data.result?.state!=="saved"||data.result.preference?.version!==expectedVersion+1||!validateTaste(data.result)||JSON.stringify(data.result.preference.likedGenres)!==JSON.stringify(likedGenres)||JSON.stringify(data.result.preference.excludedGenres)!==JSON.stringify(excludedGenres)||data.result.preference.minimumRatingTenths!==n||data.result.preference.endedSeriesOnly!==preference.endedSeriesOnly)throw Error("unavailable");showTaste(data.result);tasteStatus.textContent=healthLabel("Préférences enregistrées localement. Aucun changement dans Arr.","Preferences saved locally. No Arr change.");}catch{clearTaste();tasteStatus.textContent=healthLabel("Enregistrement non confirmé. Relisez les préférences.","Save unconfirmed. Read preferences again.");}finally{tasteBusy=false;tasteRead.disabled=false;}});
    async function readCandidates(page){candidateController?.abort();const ctl=new AbortController();candidateController=ctl;const fileState=candidateFilter.value;candidateRows.replaceChildren();candidatePrev.hidden=candidateNext.hidden=true;candidateRead.disabled=true;candidateStatus.textContent=healthLabel("Lecture en cours…","Reading…");const current=()=>candidateController===ctl&&!ctl.signal.aborted&&tastePanel.isConnected&&candidateFilter.value===fileState;try{
      const data=await tasteRequest("taste-candidates",{fileState,page},ctl.signal),r=data.result;
      if(!current())return;const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=10000,coverageKeys=["observed","excludedFileState","excludedGenre","unknownGenre","belowRating","unknownRating","notEnded","unknownSeriesStatus"];
      if(data.state!=="taste-candidates"||!r||r.source!==item.id||r.kind!==item.kind||r.scope!=="observed-source-copies-only"||r.fileState!==fileState||r.page!==page||!count(r.total)||!Number.isSafeInteger(r.preferenceVersion)||r.preferenceVersion<0||r.preferenceVersion>2147483647||typeof r.observedAt!=="string"||!Number.isFinite(Date.parse(r.observedAt))||!r.coverage||!coverageKeys.every(k=>count(r.coverage[k]))||r.total+coverageKeys.slice(1).reduce((sum,k)=>sum+r.coverage[k],0)!==r.coverage.observed||!Array.isArray(r.rows)||r.rows.length!==Math.max(0,Math.min(20,r.total-(page-1)*20))||r.nextPage!==(page*20<r.total?page+1:null))throw Error("coverage");
      if(tasteVersion!==null&&tasteVersion!==r.preferenceVersion){tasteVersion=null;tasteForm.hidden=true;tasteStatus.textContent=healthLabel("Profil modifié ailleurs. Relisez avant de modifier.","Profile changed elsewhere. Read again before editing.");}
      const genres=${JSON.stringify(libraryGenreKeys)};
      for(const v of r.rows){
        if(!v||v.kind!==item.kind||typeof v.title!=="string"||v.title.length<1||v.title.length>160||!count(v.year)||v.year>9999||!["reported","none","unknown"].includes(v.fileState)||(fileState!=="all"&&fileState!==v.fileState)||!validTasteList(v.matchedLikedGenres)||(v.genreKeys!==null&&(!Array.isArray(v.genreKeys)||v.genreKeys.length>genres.length||new Set(v.genreKeys).size!==v.genreKeys.length||v.genreKeys.some(g=>!genres.includes(g))))||!v.matchedLikedGenres.every(g=>v.genreKeys?.includes(g))||(v.rating!==null&&(!v.rating||v.rating.provider!==(v.kind==="radarr"?"tmdb":"sonarr-reported")||!Number.isSafeInteger(v.rating.tenths)||v.rating.tenths<0||v.rating.tenths>100))||(v.endedSeries!==null&&typeof v.endedSeries!=="boolean")||(v.kind==="radarr"&&v.endedSeries!==null))throw Error("candidate");
      }
      candidateStatus.textContent=r.total+" "+healthLabel("candidats locaux","local candidates")+" / "+r.coverage.observed+" · "+healthLabel("Profil version ","Profile version ")+r.preferenceVersion+" · "+healthLabel("Écartés / inconnus : ","Excluded / unknown: ")+(r.coverage.observed-r.total)+". "+healthLabel("Présence déclarée par Arr, pas de preuve disque.","Declared presence from Arr, not disk proof.");
      for(const v of r.rows){const li=document.createElement("li");li.textContent=v.title+(v.year?" ("+v.year+")":"")+" · "+(v.fileState==="reported"?healthLabel("Fichier déclaré","File reported"):v.fileState==="none"?healthLabel("Sans fichier déclaré","No file reported"):healthLabel("État inconnu","Unknown file state"))+" · "+healthLabel("Note déclarée : ","Declared rating: ")+(v.rating===null?healthLabel("Inconnue","Unknown"):(v.rating.tenths/10).toFixed(1)+"/10 ("+v.rating.provider+")")+" · "+healthLabel("Genres aimés correspondants : ","Matched liked genres: ")+(v.matchedLikedGenres.join(", ")||healthLabel("Aucun","None"))+(v.kind==="sonarr"?" · "+(v.endedSeries===true?healthLabel("Terminée","Ended"):v.endedSeries===false?healthLabel("En cours","Continuing"):healthLabel("Statut inconnu","Unknown status")):"");candidateRows.append(li);}
      candidatePage=page;candidatePrev.hidden=page<=1;candidateNext.hidden=r.nextPage===null;
    }catch{if(current()){candidateRows.replaceChildren();candidateStatus.textContent=healthLabel("Candidats indisponibles.","Candidates unavailable.");}}finally{if(current())candidateRead.disabled=false;}}
    candidateFilter.addEventListener("change",clearCandidates);candidateRead.addEventListener("click",()=>void readCandidates(1));candidatePrev.addEventListener("click",()=>void readCandidates(candidatePage-1));candidateNext.addEventListener("click",()=>void readCandidates(candidatePage+1));
    tastePanel.append(tasteTitle,tasteHelp,tasteRead,tasteStatus,tasteForm,candidateFilter,candidateRead,candidateStatus,candidateRows,candidatePrev,candidateNext);
    const personalListsPanel=document.createElement("section"),listTitle=document.createElement("h3"),listHelp=document.createElement("p"),listRead=document.createElement("button"),listStatus=document.createElement("p"),listRows=document.createElement("ul"),listNav=document.createElement("div"),listDetail=document.createElement("div"),listCreate=document.createElement("form");
    listTitle.textContent=healthLabel("Listes personnelles","Personal lists");personalListsPanel.setAttribute("aria-label",listTitle.textContent);listHelp.textContent=healthLabel("Références personnelles TMDB/TVDB, sans preuve de présence. Un partage en lecture seule n’accorde aucun droit sur Arr. Les listes sont communes à vos sources approuvées.","Personal TMDB/TVDB references, not proof of presence. Read-only sharing grants no Arr access. Lists are shared across your approved sources.");
    listRead.type="button";listRead.textContent=healthLabel("Lire mes listes","Read my lists");listStatus.setAttribute("role","status");listCreate.hidden=true;
    const listInput=(caption,type="text")=>{const el=document.createElement("input"),label=document.createElement("label");el.type=type;el.autocomplete="off";label.textContent=caption;label.append(" ",el);return {el,label};};
    const listBtn=(caption,run)=>{const b=document.createElement("button");b.type="button";b.textContent=caption;b.addEventListener("click",run);return b;};
    const listName=listInput(healthLabel("Nom de la liste","List name")),listKind=document.createElement("select"),listKindLabel=document.createElement("label"),listCreateBtn=document.createElement("button");
    listName.el.maxLength=100;listName.el.required=true;listKindLabel.textContent=healthLabel("Type","Kind");listKindLabel.append(" ",listKind);for(const [v,c] of [["favorites",healthLabel("Favoris","Favorites")],["watch-later",healthLabel("À voir plus tard","Watch later")],["custom",healthLabel("Personnalisée","Custom")]])listKind.add(new Option(c,v));listCreateBtn.type="submit";listCreateBtn.textContent=healthLabel("Créer la liste","Create list");listCreate.append(listName.label,listKindLabel,listCreateBtn);
    let listBusy=false,listPage=1,listSelection=null;
    const listAlive=()=>personalListsPanel.isConnected;
    const listNumber=(v,min,max)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
    const listUuid=v=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(v);
    const listSummary=v=>v&&listUuid(v.id)&&typeof v.name==="string"&&v.name.length>=1&&v.name.length<=100&&["favorites","watch-later","custom"].includes(v.kind)&&listNumber(v.version,1,2147483647)&&listNumber(v.createdAtMs,1,Number.MAX_SAFE_INTEGER)&&listNumber(v.updatedAtMs,v.createdAtMs,Number.MAX_SAFE_INTEGER)&&typeof v.owned==="boolean"&&typeof v.canEdit==="boolean"&&(!v.canEdit||v.owned)&&typeof v.shared==="boolean"&&listNumber(v.itemCount,0,1000);
    const listPaging=(v,p,rows,max)=>v.page===p&&listNumber(v.total,0,max)&&Array.isArray(rows)&&rows.length===Math.max(0,Math.min(20,v.total-(p-1)*20))&&v.nextPage===(p*20<v.total?p+1:null);
    function listClear(){listRows.replaceChildren();listNav.replaceChildren();listDetail.replaceChildren();listSelection=null;listCreate.hidden=true;}
    function listLock(flag){listBusy=flag;for(const b of personalListsPanel.querySelectorAll("button,input,select"))b.disabled=flag;}
    function listFailure(){listClear();listStatus.textContent=healthLabel("Liste indisponible ou changement non confirmé. Relisez.","List unavailable or change unconfirmed. Read again.");}
    function listPager(host,page,next,run){if(page>1)host.append(listBtn(healthLabel("Page précédente","Previous page"),()=>run(page-1)));if(next!==null)host.append(listBtn(healthLabel("Page suivante","Next page"),()=>run(next)));}
    async function listFetch(action,operation){const data=await tasteRequest(action,{operation,...(action==="lists-save"?{confirmedByUser:true}:{})});if(!listAlive()||data.state!==action||!data.result)throw Error("unavailable");return data.result;}
    async function loadPersonalLists(page=1){
      if(listBusy)return;listLock(true);listClear();listStatus.textContent=healthLabel("Lecture en cours…","Reading…");
      try{const r=await listFetch("lists-read",{action:"list",page});if(r.state!=="listed"||!listPaging(r,page,r.lists,20000)||!r.lists.every(listSummary)||typeof r.canCreate!=="boolean")throw Error("invalid");listPage=page;listStatus.textContent=r.total+" "+healthLabel("listes accessibles","accessible lists");listCreate.hidden=!r.canCreate;
        for(const v of r.lists){const li=document.createElement("li"),label=document.createElement("span");label.textContent=v.name+" · "+v.kind+" · "+v.itemCount+" · "+(v.owned?healthLabel("Personnelle","Personal"):healthLabel("Partagée (lecture seule)","Shared (read-only)"));li.append(label," ",listBtn(healthLabel("Ouvrir","Open")+" "+v.name,()=>void openPersonalList(v.id,1)));if(v.owned&&v.canEdit&&v.itemCount>=1&&v.itemCount<=25)li.append(" ",listBtn(healthLabel("Préparer un objectif pour cette liste","Prepare a goal for this list"),()=>void chooseListForGoal(v)));if(item.kind==="radarr"&&v.owned&&v.canEdit&&v.itemCount>=1&&v.itemCount<=25&&result.items.some(x=>x.kind==="sonarr"))li.append(" ",listBtn(healthLabel("Préparer un objectif mixte pour cette liste","Prepare a mixed goal for this list"),()=>void chooseListForGoal(v,true)));listRows.append(li);}
        listPager(listNav,page,r.nextPage,p=>void loadPersonalLists(p));
      }catch{if(listAlive())listFailure();}finally{listLock(false);}
    }
    function validatePersonalDetail(r,id,page){return r.state==="visible"&&listSummary(r.list)&&r.list.id===id&&r.list.itemCount===r.total&&listPaging(r,page,r.items,1000)&&r.items.every((v,i)=>["film","series"].includes(v.kind)&&listNumber(v.canonicalId,1,2147483647)&&(v.title===null||typeof v.title==="string"&&v.title.length>=1&&v.title.length<=160)&&v.position===(page-1)*20+i+1&&listNumber(v.addedAtMs,1,Number.MAX_SAFE_INTEGER))&&Array.isArray(r.recipients)&&r.recipients.length<=20&&r.recipients.every(id=>typeof id==="string"&&id.length>=1&&id.length<=128)&&(r.list.owned||!r.recipients.length);}
    async function openPersonalList(id,page){
      if(listBusy)return;listLock(true);listDetail.replaceChildren();listSelection=null;
      try{const r=await listFetch("lists-read",{action:"read",listId:id,page});if(!validatePersonalDetail(r,id,page))throw Error("invalid");
        listSelection=r.list;const h=document.createElement("h4"),ul=document.createElement("ol"),nav=document.createElement("div");h.textContent=r.list.name+" · "+healthLabel("Version","Version")+" "+r.list.version;listDetail.append(h,ul,nav);
        const edit=(action,extra={})=>({action,listId:id,expectedVersion:r.list.version,...extra});
        for(const v of r.items){const li=document.createElement("li"),label=document.createElement("span"),ref={kind:v.kind,canonicalId:v.canonicalId};label.textContent=v.position+". "+(v.title||"")+" · "+(v.kind==="film"?"TMDB":"TVDB")+" "+v.canonicalId;li.append(label);if(r.list.canEdit){li.append(" ",listBtn(healthLabel("Retirer","Remove"),()=>void mutatePersonalList(edit("remove-item",{reference:ref}),id,page)));if(v.position>1)li.append(listBtn(healthLabel("Monter","Move up"),()=>void mutatePersonalList(edit("move-item",{reference:ref,position:v.position-1}),id,page)));if(v.position<r.total)li.append(listBtn(healthLabel("Descendre","Move down"),()=>void mutatePersonalList(edit("move-item",{reference:ref,position:v.position+1}),id,page)));}ul.append(li);}
        listPager(nav,page,r.nextPage,p=>void openPersonalList(id,p));
        const presenceRows=document.createElement("ul"),presenceStatus=document.createElement("p");presenceStatus.setAttribute("role","status");presenceRows.setAttribute("aria-label",healthLabel("Présence déclarée","Declared catalogue presence"));
        listDetail.append(listBtn(healthLabel("Vérifier cette page dans la source","Check this page in the source"),async()=>{
          if(listBusy||listSelection?.id!==id||listSelection.version!==r.list.version)return;
          listLock(true);presenceRows.replaceChildren();presenceStatus.textContent=healthLabel("Lecture de la source…","Reading source…");
          try{const data=await tasteRequest("lists-presence",{listId:id,page}),v=data.result;if(!listAlive()||listSelection?.id!==id||data.state!=="lists-presence"||!v||v.source!==item.id||v.listId!==id||v.page!==page||v.version!==r.list.version||v.kind!==item.kind||v.basis!=="single-approved-source-catalogue-not-file-proof"||!Number.isFinite(Date.parse(v.observedAt))||!Array.isArray(v.rows)||v.rows.length!==r.items.length||v.rows.some((e,i)=>e.kind!==r.items[i].kind||e.canonicalId!==r.items[i].canonicalId||e.position!==r.items[i].position||!["registered","not-registered-in-observed-source","unknown","other-kind"].includes(e.state)||((e.kind==="film")!==(v.kind==="radarr")?e.state!=="other-kind":e.state==="other-kind")))throw Error("invalid");
            const states={registered:healthLabel("Enregistré dans cette source","Registered in this source"),"not-registered-in-observed-source":healthLabel("Non enregistré dans la source observée","Not registered in observed source"),unknown:healthLabel("Inconnu","Unknown"),"other-kind":healthLabel("Autre type de source","Other source kind")};for(const e of v.rows){const li=document.createElement("li");li.textContent=(e.kind==="film"?"TMDB":"TVDB")+" "+e.canonicalId+" · "+states[e.state];presenceRows.append(li);}presenceStatus.textContent=healthLabel("Catalogue de cette source seulement, aucune preuve de fichier ou présence globale.","Only this source catalogue; no file proof or global presence.");
          }catch{if(listAlive())presenceStatus.textContent=healthLabel("Présence indisponible. Relisez la liste.","Presence unavailable. Read the list again.");}finally{listLock(false);}
        }),presenceStatus,presenceRows);
        listDetail.append(listBtn(healthLabel("Exporter cette page JSON","Export this JSON page"),()=>void exportPersonalList(id,page)));
        if(r.list.canEdit){
          const rename=listInput(healthLabel("Nouveau nom","New name"));rename.el.value=r.list.name;rename.el.maxLength=100;listDetail.append(rename.label,listBtn(healthLabel("Renommer","Rename"),()=>void mutatePersonalList(edit("rename",{name:rename.el.value.trim()}),id,page)),listBtn(healthLabel("Supprimer cette liste","Delete this list"),()=>void mutatePersonalList(edit("delete"),null,1)));
          const refKind=document.createElement("select"),refLabel=document.createElement("label"),refId=listInput(healthLabel("Identifiant externe (TMDB / TVDB)","External ID (TMDB / TVDB)"),"number"),refTitle=listInput(healthLabel("Titre facultatif","Optional title"));refKind.add(new Option(healthLabel("Film (TMDB)","Movie (TMDB)"),"film"));refKind.add(new Option(healthLabel("Série (TVDB)","Series (TVDB)"),"series"));refLabel.textContent=healthLabel("Type de référence","Reference type");refLabel.append(" ",refKind);refId.el.min="1";refId.el.max="2147483647";refTitle.el.maxLength=160;listDetail.append(refLabel,refId.label,refTitle.label,listBtn(healthLabel("Ajouter la référence","Add reference"),()=>void mutatePersonalList(edit("add-item",{reference:{kind:refKind.value,canonicalId:Number(refId.el.value)},title:refTitle.el.value.trim()||null}),id,page)));
          const share=listInput(healthLabel("Identifiant exact du compte destinataire (fourni par lui)","Exact recipient account ID (provided by them)"));share.el.maxLength=128;listDetail.append(share.label,listBtn(healthLabel("Partager en lecture seule","Share read-only"),()=>void mutatePersonalList(edit("share",{recipientId:share.el.value.trim()}),id,page)));
          for(const recipientId of r.recipients){const line=document.createElement("p");line.textContent=recipientId+" ";line.append(listBtn(healthLabel("Retirer le partage","Revoke sharing"),()=>void mutatePersonalList(edit("unshare",{recipientId}),id,page)));listDetail.append(line);}
        }
      }catch{if(listAlive())listFailure();}finally{listLock(false);}
    }
    async function mutatePersonalList(operation,id,page){
      if(listBusy||!listAlive()||(operation.action!=="create"&&(!listSelection?.canEdit||operation.listId!==listSelection.id||operation.expectedVersion!==listSelection.version)))return;
      if(!window.confirm(healthLabel("Confirmer cette modification locale de liste ? Aucun changement dans Arr.","Confirm this local list change? No Arr change.")+"\\n"+JSON.stringify(operation)))return;
      listLock(true);listSelection=null;
      let saved=false,nextId=id;
      try{const r=await listFetch("lists-save",operation);if(r.state==="conflict"){listFailure();listStatus.textContent=healthLabel("Liste modifiée ailleurs. Relisez avant de modifier.","List changed elsewhere. Read again before editing.");return;}
        if(operation.action==="delete"){if(r.state!=="deleted"||r.listId!==operation.listId)throw Error("invalid");nextId=null;}else{if(r.state!=="saved"||!listSummary(r.list)||!r.list.owned||!r.list.canEdit||(operation.action==="create"?(r.list.version!==1||r.list.name!==operation.name||r.list.kind!==operation.kind):(r.list.id!==operation.listId||r.list.version!==operation.expectedVersion+1)))throw Error("invalid");nextId=r.list.id;}
        saved=true;listName.el.value="";
      }catch{if(listAlive())listFailure();}finally{listLock(false);}
      if(saved&&listAlive()){await loadPersonalLists(listPage);if(nextId&&listAlive())await openPersonalList(nextId,page);}
    }
    async function exportPersonalList(id,page){
      if(listBusy)return;listLock(true);try{const r=await listFetch("lists-read",{action:"read",listId:id,page});if(!validatePersonalDetail(r,id,page))throw Error("invalid");const data={version:r.list.version,name:r.list.name,kind:r.list.kind,page:r.page,total:r.total,items:r.items};const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="arrpilot-list-page-"+page+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{if(listAlive())listFailure();}finally{listLock(false);}
    }
    listRead.addEventListener("click",()=>void loadPersonalLists(1));listCreate.addEventListener("submit",event=>{event.preventDefault();if(!listCreate.hidden&&listName.el.value.trim())void mutatePersonalList({action:"create",name:listName.el.value.trim(),kind:listKind.value},null,1);});
    personalListsPanel.append(listTitle,listHelp,listRead,listStatus,listCreate,listRows,listNav,listDetail);
    const watchPanel=document.createElement("section"),watchTitle=document.createElement("h3"),watchHelp=document.createElement("p"),watchKind=document.createElement("select"),watchKindLabel=document.createElement("label"),watchId=listInput(healthLabel("Identifiant externe (TMDB / TVDB)","External ID (TMDB / TVDB)"),"number"),watchSeason=listInput(healthLabel("Numéro de saison","Season number"),"number"),watchEpisode=listInput(healthLabel("Numéro d’épisode","Episode number"),"number"),watchStatusSelect=document.createElement("select"),watchStatusLabel=document.createElement("label"),watchNote=document.createElement("p");
    watchTitle.textContent=healthLabel("Visionnage déclaré","Declared viewing");watchPanel.setAttribute("aria-label",watchTitle.textContent);
    watchHelp.textContent=healthLabel("Statuts personnels déclarés, indépendants du téléchargement ou des fichiers. Les statuts série et saison ne s’appliquent pas automatiquement aux épisodes.","Personal declared statuses independent of downloads or files. Series and season statuses do not automatically apply to episodes.");
    const watchNames={unknown:healthLabel("Inconnu","Unknown"),"to-watch":healthLabel("À regarder","To watch"),"in-progress":healthLabel("En cours","In progress"),watched:healthLabel("Vu","Watched"),abandoned:healthLabel("Abandonné","Abandoned"),rewatch:healthLabel("À revoir","Rewatch")};
    for(const [v,c] of [["film",healthLabel("Film (TMDB)","Movie (TMDB)")],["series",healthLabel("Série (TVDB)","Series (TVDB)")],["season",healthLabel("Saison (TVDB)","Season (TVDB)")],["episode",healthLabel("Épisode (TVDB)","Episode (TVDB)")]])watchKind.add(new Option(c,v));
    watchKindLabel.textContent=healthLabel("Type de cible de visionnage","Viewing target type");watchKindLabel.append(" ",watchKind);watchKind.value=item.kind==="sonarr"?"series":"film";
    for(const [v,c] of Object.entries(watchNames))watchStatusSelect.add(new Option(c,v));watchStatusLabel.textContent=healthLabel("Statut déclaré","Declared status");watchStatusLabel.append(" ",watchStatusSelect);
    for(const [field,min,max] of [[watchId,1,2147483647],[watchSeason,0,10000],[watchEpisode,1,100000]]){field.el.min=String(min);field.el.max=String(max);field.el.step="1";}
    watchNote.setAttribute("role","status");
    let watchBusy=false,watchCurrent=null;
    const watchAlive=()=>watchPanel.isConnected;
    const watchTarget=()=>{const kind=watchKind.value,canonicalId=Number(watchId.el.value);if(!watchId.el.value||!listNumber(canonicalId,1,2147483647))return null;const t={kind,canonicalId};if(kind==="season"||kind==="episode"){const v=Number(watchSeason.el.value);if(!watchSeason.el.value||!listNumber(v,0,10000))return null;t.seasonNumber=v;}if(kind==="episode"){const v=Number(watchEpisode.el.value);if(!watchEpisode.el.value||!listNumber(v,1,100000))return null;t.episodeNumber=v;}return t;};
    const watchSame=(a,b)=>a&&b&&a.kind===b.kind&&a.canonicalId===b.canonicalId&&a.seasonNumber===b.seasonNumber&&a.episodeNumber===b.episodeNumber;
    const watchEntryValid=(r,t)=>r&&watchSame(r.target,t)&&Object.hasOwn(watchNames,r.status)&&listNumber(r.version,0,2147483647)&&(r.version===0?r.status==="unknown"&&r.updatedAtMs===null:listNumber(r.updatedAtMs,1,Number.MAX_SAFE_INTEGER));
    const watchRead=listBtn(healthLabel("Lire le statut","Read status"),()=>void loadWatchStatus());
    const watchSave=listBtn(healthLabel("Enregistrer le statut","Save status"),()=>void saveWatchStatus());
    function watchSync(){watchKind.disabled=watchId.el.disabled=watchSeason.el.disabled=watchEpisode.el.disabled=watchBusy;watchSeason.label.hidden=!(watchKind.value==="season"||watchKind.value==="episode");watchEpisode.label.hidden=watchKind.value!=="episode";watchRead.disabled=watchBusy||!watchTarget();watchStatusSelect.disabled=watchSave.disabled=watchBusy||!watchCurrent?.canEdit||!watchSame(watchCurrent?.entry?.target,watchTarget());}
    function watchReset(){watchCurrent=null;watchStatusSelect.value="unknown";watchNote.textContent="";watchSync();}
    for(const field of [watchKind,watchId.el,watchSeason.el,watchEpisode.el])field.addEventListener("input",watchReset);
    async function loadWatchStatus(){const target=watchTarget();if(!target||watchBusy)return;watchBusy=true;watchCurrent=null;watchSync();watchNote.textContent=healthLabel("Lecture du statut…","Reading status…");try{const data=await tasteRequest("watch-read",{target}),r=data.result;if(!watchAlive()||data.state!=="watch-read"||r?.state!=="visible"||typeof r.canEdit!=="boolean"||!watchEntryValid(r.entry,target)||!watchSame(target,watchTarget()))throw Error("invalid");watchCurrent=r;watchStatusSelect.value=r.entry.status;watchNote.textContent=healthLabel("Statut personnel : ","Personal status: ")+watchNames[r.entry.status]+" · "+healthLabel("Version","Version")+" "+r.entry.version+(r.canEdit?"":" · "+healthLabel("Lecture seule","Read-only"));}catch{if(watchAlive())watchNote.textContent=healthLabel("Statut indisponible.","Status unavailable.");}finally{watchBusy=false;watchSync();}}
    async function saveWatchStatus(){const target=watchTarget(),current=watchCurrent;if(watchBusy||!current?.canEdit||!watchSame(current.entry?.target,target)||!Object.hasOwn(watchNames,watchStatusSelect.value))return;const status=watchStatusSelect.value,expectedVersion=current.entry.version;if(!window.confirm(healthLabel("Enregistrer ce statut personnel (aucune modification Arr) ?","Save this personal status (no Arr change)?")+" "+JSON.stringify(target)+" : "+watchNames[status]))return;watchCurrent=null;watchBusy=true;watchSync();try{const data=await tasteRequest("watch-save",{target,status,expectedVersion,confirmedByUser:true}),r=data.result;if(!watchAlive()||data.state!=="watch-save")throw Error("invalid");if(r?.state==="conflict"){watchNote.textContent=healthLabel("Déclaration modifiée ailleurs. Relisez.","Status changed elsewhere. Read again.");return;}if(r?.state!=="saved"||r.canEdit!==true||!watchEntryValid(r.entry,target)||r.entry.version!==expectedVersion+1||r.entry.status!==status)throw Error("invalid");watchCurrent=r;watchStatusSelect.value=r.entry.status;watchNote.textContent=healthLabel("Statut enregistré : ","Status saved: ")+watchNames[r.entry.status]+" · "+healthLabel("Version","Version")+" "+r.entry.version;}catch{if(watchAlive())watchNote.textContent=healthLabel("Changement non confirmé. Relisez.","Change unconfirmed. Read again.");}finally{watchBusy=false;watchSync();}}
    watchPanel.append(watchTitle,watchHelp,watchKindLabel,watchId.label,watchSeason.label,watchEpisode.label,watchRead,watchStatusLabel,watchSave,watchNote);watchReset();
    if(item.kind==="sonarr"){
      const progressId=listInput(healthLabel("TVDB de la série","Series TVDB ID"),"number"),specials=document.createElement("input"),specialsLabel=document.createElement("label"),progressNote=document.createElement("p"),progressRows=document.createElement("ul"),progressNav=document.createElement("div");
      const progressSeason=listInput(healthLabel("Filtre saison (facultatif)","Season filter (optional)"),"number"),progressEpisode=listInput(healthLabel("Filtre épisode (facultatif)","Episode filter (optional)"),"number"),progressFile=document.createElement("select"),progressFileLabel=document.createElement("label");
      progressSeason.el.min="0";progressSeason.el.max="10000";progressSeason.el.step="1";progressEpisode.el.min="1";progressEpisode.el.max="100000";progressEpisode.el.step="1";
      progressFileLabel.append(healthLabel("Filtre disponibilité","Availability filter"),progressFile);
      for(const [v,t] of [["",healthLabel("Tous","All")],["reported",healthLabel("Fichier déclaré","File reported")],["none",healthLabel("Absent","Absent")],["unknown",healthLabel("Inconnu","Unknown")]]){const o=document.createElement("option");o.value=v;o.textContent=t;progressFile.append(o);}
      function episodeFilter(){const f={};if(progressSeason.el.value!==""){const n=Number(progressSeason.el.value);if(!listNumber(n,0,10000)||n===0&&!specials.checked)return null;f.seasonNumber=n;}if(progressEpisode.el.value!==""){const n=Number(progressEpisode.el.value);if(!listNumber(n,1,100000)||f.seasonNumber===undefined)return null;f.episodeNumber=n;}if(progressFile.value)f.fileState=progressFile.value;return f;}
      function matchingEpisode(r,f){return (f.seasonNumber===undefined||r.seasonNumber===f.seasonNumber)&&(f.episodeNumber===undefined||r.episodeNumber===f.episodeNumber)&&(f.fileState===undefined||r.fileState===f.fileState);}
      progressId.el.min="1";progressId.el.max="2147483647";progressId.el.step="1";specials.type="checkbox";specialsLabel.append(specials," "+healthLabel("Inclure les épisodes spéciaux","Include special episodes"));progressNote.setAttribute("role","status");
      let progressBusy=false;const progressRead=listBtn(healthLabel("Consulter la progression","Read progress"),()=>void loadWatchProgress(1));
      const progressRowValid=r=>r&&listNumber(r.seasonNumber,0,10000)&&listNumber(r.episodeNumber,1,100000)&&(r.title===null||typeof r.title==="string"&&r.title.length>0&&r.title.length<=160)&&["reported","none","unknown"].includes(r.fileState)&&Object.hasOwn(watchNames,r.status)&&typeof r.declared==="boolean"&&(r.declared||r.status==="unknown");
      const progressLabel=r=>"S"+r.seasonNumber+"E"+r.episodeNumber+" · "+(r.title||healthLabel("Titre inconnu","Unknown title"))+" · "+watchNames[r.status]+(r.declared?"":" ("+healthLabel("non déclaré","undeclared")+")")+" · "+({reported:healthLabel("Fichier déclaré","File reported"),none:healthLabel("Aucun fichier déclaré","No file reported"),unknown:healthLabel("Fichier inconnu","File unknown")}[r.fileState]);
      function progressReset(){progressRows.replaceChildren();progressNav.replaceChildren();progressNote.textContent="";progressRead.disabled=progressBusy||!progressId.el.value||!listNumber(Number(progressId.el.value),1,2147483647)||episodeFilter()===null;}
      progressId.el.addEventListener("input",progressReset);specials.addEventListener("change",progressReset);for(const field of [progressSeason.el,progressEpisode.el,progressFile])field.addEventListener("input",progressReset);
      async function loadWatchProgress(page){const canonicalId=Number(progressId.el.value),includeSpecials=specials.checked,f=episodeFilter();if(progressBusy||!listNumber(canonicalId,1,2147483647)||f===null)return;const filtered=Object.keys(f).length>0;progressBusy=true;progressId.el.disabled=specials.disabled=progressSeason.el.disabled=progressEpisode.el.disabled=progressFile.disabled=progressRead.disabled=true;progressRows.replaceChildren();progressNav.replaceChildren();progressNote.textContent=healthLabel("Observation de la source…","Observing source…");try{
        const data=await tasteRequest("watch-series",{canonicalId,includeSpecials,page,...(filtered?{episodeFilter:f}:{})}),r=data.result,counts=r?.coverage,fc=r?.fileCoverage;
        if(!watchAlive()||data.state!=="watch-series"||!r||r.source!==item.id||r.canonicalId!==canonicalId||r.includeSpecials!==includeSpecials||r.basis!=="observed-source-episode-catalogue-independent-declarations"||!Number.isFinite(Date.parse(r.observedAt))||!Object.hasOwn(watchNames,r.seriesStatus)||!listPaging(r,page,r.rows,50000)||JSON.stringify(r.episodeFilter)!==JSON.stringify(filtered?f:undefined)||!r.rows.every(e=>progressRowValid(e)&&matchingEpisode(e,f))||(filtered&&!fc)||(fc&&(!["reported","none","unknown"].every(k=>listNumber(fc[k],0,r.total))||fc.reported+fc.none+fc.unknown!==r.total))||!counts||!["unknown","toWatch","inProgress","watched","abandoned","rewatch","explicit"].every(k=>listNumber(counts[k],0,r.total))||counts.unknown+counts.toWatch+counts.inProgress+counts.watched+counts.abandoned+counts.rewatch!==r.total||(r.next!==null&&(!progressRowValid(r.next)||!matchingEpisode(r.next,f)||!["unknown","to-watch","in-progress"].includes(r.next.status)))||(includeSpecials===false&&(r.rows.some(e=>e.seasonNumber===0)||r.next?.seasonNumber===0)))throw Error("invalid");
        progressNote.textContent=healthLabel("Progression déclarée : ","Declared progress: ")+counts.watched+"/"+r.total+" "+healthLabel("épisodes vus","episodes watched")+" · "+healthLabel("Inconnus : ","Unknown: ")+counts.unknown+" · "+healthLabel("Déclarations : ","Declarations: ")+counts.explicit+" · "+healthLabel("Série : ","Series: ")+watchNames[r.seriesStatus]+". "+healthLabel("Premier épisode non déclaré vu/abandonné/à revoir : ","First episode not declared watched/abandoned/rewatch: ")+(r.next?progressLabel(r.next):healthLabel("Aucun candidat","No candidate"))+". "+healthLabel("Le statut inconnu ne prouve pas l’absence de visionnage.","Unknown status is not proof of unwatched.");
        if(filtered)progressNote.textContent+= " · "+healthLabel("Résultats filtrés (pas toute la série).","Filtered results (not the whole series).");if(fc)progressNote.textContent+=" · "+healthLabel("Fichiers déclarés / absents / inconnus : ","Reported / absent / unknown files: ")+fc.reported+" / "+fc.none+" / "+fc.unknown;
        for(const e of r.rows){const li=document.createElement("li");li.textContent=progressLabel(e);progressRows.append(li);}listPager(progressNav,page,r.nextPage,p=>void loadWatchProgress(p));
      }catch{if(watchAlive())progressNote.textContent=healthLabel("Progression indisponible.","Progress unavailable.");}finally{progressBusy=false;progressId.el.disabled=specials.disabled=progressSeason.el.disabled=progressEpisode.el.disabled=progressFile.disabled=false;progressRead.disabled=episodeFilter()===null;}}
      watchPanel.append(progressId.label,specialsLabel,progressSeason.label,progressEpisode.label,progressFileLabel,progressRead,progressNote,progressRows,progressNav);progressReset();
    }
    const goalPanel=document.createElement("section"),goalTitle=document.createElement("h3"),goalHelp=document.createElement("p"),goalNote=document.createElement("p"),goalRows=document.createElement("div"),goalNav=document.createElement("div"),goalForm=document.createElement("fieldset");
    goalTitle.textContent=healthLabel("Objectifs personnels de qualité","Personal quality goals");goalPanel.setAttribute("aria-label",goalTitle.textContent);goalHelp.textContent=healthLabel("Sélection exacte dans cette source. Les objectifs mesurent les déclarations Arr, jamais la présence physique ou un téléchargement. Aucun changement de profil ni recherche automatique.","Exact selection in this source. Goals measure Arr declarations, not physical files or a download. No profile changes or automatic search.");goalNote.hidden=true;goalForm.hidden=true;
    const goalCriteria={"declared-file":healthLabel("Fichier déclaré","Declared file"),"configured-quality-cutoff":healthLabel("Qualité cible configurée","Configured quality cutoff"),"configured-quality-and-format-target":healthLabel("Qualité et score cibles configurés","Configured quality and format score")};
    const goalCriterion=document.createElement("select");for(const [v,label] of Object.entries(goalCriteria))goalCriterion.add(new Option(label,v));
    const goalMovie=listInput(healthLabel("Identifiant natif du film","Native movie ID"),"number"),goalTmdb=listInput(healthLabel("Identifiant TMDB","TMDB ID"),"number"),goalSeries=listInput(healthLabel("Identifiant natif de la série","Native series ID"),"number"),goalEpisode=listInput(healthLabel("Identifiant natif de l’épisode","Native episode ID"),"number"),goalSeason=listInput(healthLabel("Saison (0 pour les spéciaux)","Season (0 for specials)"),"number"),goalPosition=listInput(healthLabel("Numéro de l’épisode","Episode number"),"number"),goalDue=listInput(healthLabel("Échéance facultative","Optional due date"),"date");
    const goalMode=document.createElement("select"),goalGroupNative=listInput(healthLabel("Identifiant natif du groupe","Native group ID"),"number"),goalGroupProvider=listInput(healthLabel("Identifiant fournisseur du groupe","Provider group ID"),"number"),goalGroupList=listInput(item.kind==="sonarr"?healthLabel("Identifiant de ma liste de séries","My series list ID"):healthLabel("Identifiant de ma liste de films","My movie list ID"),"text");
    const goalSecond=document.createElement("select"),goalSecondChoices=item.kind==="radarr"?result.items.filter(v=>v.kind==="sonarr"&&v.id!==item.id):[];
    goalSecond.add(new Option(healthLabel("Aucune source associée","No paired source"),""));for(const v of goalSecondChoices)goalSecond.add(new Option(v.name+" · Sonarr · "+v.id,v.id));
    const goalSecondLabel=tasteLabel(healthLabel("Source Sonarr associée (choix explicite)","Paired Sonarr source (explicit choice)"),goalSecond);goalSecondLabel.hidden=!goalSecondChoices.length;
    const goalScope=()=>[item.id,...(goalSecondChoices.some(v=>v.id===goalSecond.value)?[goalSecond.value]:[])];
    const goalSources=g=>[...new Set(g.targets.map(v=>v.source))];
    const sourceKind=id=>result.items.find(v=>v.id===id)?.kind;
    const goalGroupLabels={"mixed-personal-list":healthLabel("Ma liste mixte (films et séries)","My mixed list (movies and series)"),"sonarr-series":healthLabel("Série entière","Whole series"),"sonarr-instance":healthLabel("Petite instance Sonarr","Small Sonarr instance"),"sonarr-personal-list":healthLabel("Ma liste de séries","My series list"),"radarr-collection":healthLabel("Collection Radarr locale","Local Radarr collection"),"radarr-instance":healthLabel("Petite instance Radarr","Small Radarr instance"),"radarr-personal-list":healthLabel("Ma liste de films","My movie list")};
    goalMode.add(new Option(healthLabel("Sélection manuelle","Manual selection"),"manual"));for(const kind of item.kind==="radarr"?["radarr-collection","radarr-instance","radarr-personal-list",...(goalSecondChoices.length?["mixed-personal-list"]:[])]:["sonarr-series","sonarr-instance","sonarr-personal-list"])goalMode.add(new Option(goalGroupLabels[kind],kind));
    let goalGroupRef=null;
    const goalSelected=document.createElement("ul"),goalLegend=document.createElement("legend");goalLegend.textContent=healthLabel("Nouvel objectif","New goal");let goalTargets=[],goalBusy=false,goalPage=1,goalEditable=false;
    const goalAlive=()=>goalPanel.isConnected;
    const goalSay=message=>{goalNote.hidden=false;goalNote.setAttribute("role","status");goalNote.textContent=message;};
    const goalText=t=>t.kind==="film"?healthLabel("Film","Movie")+" #"+t.movieId+" · TMDB "+t.tmdbId:healthLabel("Série","Series")+" #"+t.seriesId+" · S"+t.seasonNumber+" E"+t.episodeNumber+" (#"+t.episodeId+")";
    const goalInt=(v,min)=>v!==""&&Number.isSafeInteger(Number(v))&&Number(v)>=min&&Number(v)<=2147483647;
    function goalTarget(){if(item.kind==="radarr")return goalInt(goalMovie.el.value,1)&&goalInt(goalTmdb.el.value,1)?{kind:"film",movieId:Number(goalMovie.el.value),tmdbId:Number(goalTmdb.el.value)}:null;return goalInt(goalSeries.el.value,1)&&goalInt(goalEpisode.el.value,1)&&goalInt(goalSeason.el.value,0)&&goalInt(goalPosition.el.value,1)?{kind:"episode",seriesId:Number(goalSeries.el.value),episodeId:Number(goalEpisode.el.value),seasonNumber:Number(goalSeason.el.value),episodeNumber:Number(goalPosition.el.value)}:null;}
    const goalBtn=(label,action)=>listBtn(label,action);
    function requestedGroup(){const kind=goalMode.value,source=item.id;if(kind==="mixed-personal-list")return item.kind==="radarr"&&goalScope().length===2&&listUuid(goalGroupList.el.value)?{kind,listId:goalGroupList.el.value,filmSource:item.id,seriesSource:goalSecond.value}:null;if(["radarr-instance","sonarr-instance"].includes(kind))return {kind,source};if(["radarr-personal-list","sonarr-personal-list"].includes(kind))return listUuid(goalGroupList.el.value)?{kind,source,listId:goalGroupList.el.value}:null;if(!goalInt(goalGroupNative.el.value,1)||!goalInt(goalGroupProvider.el.value,1))return null;const n=Number(goalGroupNative.el.value),p=Number(goalGroupProvider.el.value);return kind==="sonarr-series"?{kind,source,seriesId:n,tvdbId:p}:kind==="radarr-collection"?{kind,source,collectionId:n,tmdbId:p}:null;}
    function groupSeriesValid(g){return Array.isArray(g.series)&&g.series.length>=1&&g.series.length<=25&&g.series.every((v,i)=>v&&Number.isInteger(v.seriesId)&&Number.isInteger(v.tvdbId)&&goalInt(v.seriesId,1)&&goalInt(v.tvdbId,1)&&(i===0||g.series[i-1].seriesId<v.seriesId))&&new Set(g.series.map(v=>v.tvdbId)).size===g.series.length;}
    function groupReferenceValid(g){if(!g)return false;if(g.kind==="mixed-personal-list")return g.filmSource===item.id&&item.kind==="radarr"&&goalScope().includes(g.seriesSource)&&sourceKind(g.seriesSource)==="sonarr"&&listUuid(g.listId)&&groupSeriesValid(g);if(!goalScope().includes(g.source))return false;return sourceKind(g.source)==="sonarr"?(g.kind==="sonarr-series"&&goalInt(g.seriesId,1)&&goalInt(g.tvdbId,1)||["sonarr-instance","sonarr-personal-list"].includes(g.kind)&&groupSeriesValid(g)&&(g.kind!=="sonarr-personal-list"||listUuid(g.listId))):sourceKind(g.source)==="radarr"&&(g.kind==="radarr-instance"||g.kind==="radarr-personal-list"&&listUuid(g.listId)||g.kind==="radarr-collection"&&goalInt(g.collectionId,1)&&goalInt(g.tmdbId,1));}
    function goalSync(){for(const control of goalPanel.querySelectorAll("button,input,select"))control.disabled=goalBusy;const manual=goalMode.value==="manual";goalGroupList.label.firstChild.nodeValue=goalMode.value==="mixed-personal-list"?healthLabel("Identifiant de ma liste mixte","My mixed list ID"):item.kind==="sonarr"?healthLabel("Identifiant de ma liste de séries","My series list ID"):healthLabel("Identifiant de ma liste de films","My movie list ID");goalForm.hidden=!goalEditable;for(const f of [goalMovie,goalTmdb,goalSeries,goalEpisode,goalSeason,goalPosition])f.label.hidden=!manual;goalAdd.hidden=!manual;goalGroupNative.label.hidden=goalGroupProvider.label.hidden=manual||["radarr-instance","radarr-personal-list","sonarr-instance","sonarr-personal-list","mixed-personal-list"].includes(goalMode.value);goalGroupList.label.hidden=!["radarr-personal-list","sonarr-personal-list","mixed-personal-list"].includes(goalMode.value);groupPreview.hidden=manual;goalAdd.disabled=goalBusy||!goalEditable||goalTargets.length>=25||!goalTarget();groupPreview.disabled=goalBusy||!goalEditable||!requestedGroup();goalCreate.disabled=goalBusy||!goalEditable||goalTargets.length===0||(!manual&&!goalGroupRef);}
    function goalRenderSelection(){goalSelected.replaceChildren();if(goalGroupRef?.series){const li=document.createElement("li");li.textContent=groupSeriesText(goalGroupRef);goalSelected.append(li);}for(const [index,target] of goalTargets.entries()){const li=document.createElement("li");li.textContent=goalText(target)+" ";if(!goalGroupRef)li.append(goalBtn(healthLabel("Retirer de la sélection","Remove from selection"),()=>{goalTargets=goalTargets.filter((_,i)=>i!==index);goalRenderSelection();}));goalSelected.append(li);}goalSync();}
    function groupSeriesText(ref){return (ref?.kind==="mixed-personal-list"?healthLabel("Radarr : ","Radarr: ")+ref.filmSource+" · Sonarr : "+ref.seriesSource+" · ":"")+healthLabel("Séries identifiées : ","Identified series: ")+(ref?.series||[]).map(v=>"#"+v.seriesId+" / TVDB "+v.tvdbId).join("; ");}
    function groupPreviewMatches(q,r){if(!groupReferenceValid(r))return false;if(["sonarr-instance","sonarr-personal-list","mixed-personal-list"].includes(q.kind)){const {series,...base}=r;return JSON.stringify(base)===JSON.stringify(q)&&groupSeriesValid(r);}return JSON.stringify(r)===JSON.stringify(q);}
    function groupTargetMatches(ref,t){if(ref.kind==="mixed-personal-list")return t.target.kind==="film"?t.source===ref.filmSource:t.source===ref.seriesSource&&ref.series.some(v=>v.seriesId===t.target.seriesId);return t.source===ref.source&&(ref.kind==="sonarr-series"?t.target.seriesId===ref.seriesId:ref.series?ref.series.some(v=>v.seriesId===t.target.seriesId):true);}
    function resetGoalGroup(){goalTargets=[];goalGroupRef=null;goalRenderSelection();}
    async function chooseListForGoal(v,mixed=false){if(goalBusy||!listSummary(v)||!v.owned||!v.canEdit )return;await goalLoad(1);if(!goalEditable||!goalAlive())return;goalMode.value=mixed?"mixed-personal-list":item.kind==="sonarr"?"sonarr-personal-list":"radarr-personal-list";goalGroupList.el.value=v.id;resetGoalGroup();groupPreview.focus();}
    const groupPreview=goalBtn(healthLabel("Prévisualiser le groupe","Preview group"),async()=>{const q=requestedGroup();if(goalBusy||!goalEditable||!q)return;goalTargets=[];goalGroupRef=null;goalBusy=true;goalRenderSelection();try{const r=await goalRequest("quality-goal-preview-group",q);if(r.state!=="observed"){goalSay(r.state==="limit"?healthLabel("Groupe supérieur à 25 cibles : choisissez une sélection plus petite.","Group exceeds 25 targets: choose a smaller selection."):r.state==="mixed-kind"?healthLabel("La liste ne correspond pas au type de média de cette source.","The list does not match the media kind of this source."):r.state==="unregistered"?healthLabel("Le groupe contient des films non enregistrés : aucun objectif partiel n’est créé.","Group contains unregistered movies: no partial goal created."):healthLabel("Groupe vide ou indisponible.","Group empty or unavailable."));return;}if(!groupPreviewMatches(q,r.reference)||!Array.isArray(r.targets)||r.targets.length<1||r.targets.length>25||r.knownCount!==r.targets.length||!r.targets.every(t=>goalTargetValid(t)&&groupTargetMatches(r.reference,t))||new Set(r.targets.map(t=>t.source+":"+t.target.kind+":"+(t.target.kind==="film"?t.target.movieId:t.target.episodeId))).size!==r.targets.length||(q.kind==="mixed-personal-list"&&(!r.targets.some(t=>t.source===q.filmSource)||!r.targets.some(t=>t.source===q.seriesSource))))throw Error("unavailable");goalTargets=r.targets.map(t=>t.target);goalGroupRef=r.reference;goalSay(r.knownCount+" "+healthLabel("cibles connues, composition à confirmer.","known targets, membership to confirm."));}catch{goalSay(healthLabel("Aperçu indisponible.","Preview unavailable."));}finally{goalBusy=false;goalRenderSelection();}});
    goalMode.addEventListener("change",resetGoalGroup);goalSecond.addEventListener("change",()=>{resetGoalGroup();void goalLoad(1);});goalGroupNative.el.addEventListener("input",resetGoalGroup);goalGroupProvider.el.addEventListener("input",resetGoalGroup);goalGroupList.el.addEventListener("input",resetGoalGroup);
    async function goalRequest(action,query){const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,query})});if(!response.ok)throw Error("unavailable");const data=await response.json();if(!goalAlive()||data.state!=="quality-goal"||!data.result)throw Error("unavailable");return data.result;}
    const goalTargetValid=t=>goalScope().includes(t?.source)&&(sourceKind(t.source)==="radarr"?t.target?.kind==="film"&&goalInt(t.target.movieId,1)&&goalInt(t.target.tmdbId,1):t.target?.kind==="episode"&&goalInt(t.target.seriesId,1)&&goalInt(t.target.episodeId,1)&&goalInt(t.target.seasonNumber,0)&&goalInt(t.target.episodeNumber,1));
    const goalRecommendations={
      "review-membership":healthLabel("Confirmer un nouvel objectif pour la composition modifiée.","Confirm a new goal for changed membership."),
      "review-profile":healthLabel("Revoir le profil natif puis confirmer un nouvel objectif si nécessaire.","Review the native profile, then confirm a new goal if needed."),
      "paused":healthLabel("Objectif en pause ; reprendre uniquement si souhaité.","Goal paused; resume only if desired."),
      "evaluate":healthLabel("Évaluer cet objectif pour obtenir une première observation.","Evaluate this goal for a first observation."),
      "verify-unknown":healthLabel("Vérifier les déclarations inconnues avant toute décision.","Check unknown declarations before deciding."),
      "inspect-unmet":healthLabel("Examiner les cibles non atteintes et leurs profils ; action Arr non établie.","Inspect unmet targets and their profiles; Arr actionability not established."),
      "observed-met":healthLabel("Objectif atteint lors de la dernière observation ; aucune action proposée.","Goal met at the last observation; no action proposed.")
    };
    const goalCount=n=>Number.isSafeInteger(n)&&n>=0&&n<=25;
    const goalValid=g=>g&&listUuid(g.id)&&["active","paused"].includes(g.status)&&typeof g.canEdit==="boolean"&&listNumber(g.version,1,2147483647)&&Object.hasOwn(goalCriteria,g.criterion)&&Array.isArray(g.targets)&&g.targets.length>=1&&g.targets.length<=25&&g.targets.every(goalTargetValid)&&(!g.group||groupReferenceValid(g.group.reference)&&g.targets.every(t=>groupTargetMatches(g.group.reference,t))&&(g.group.reference.kind!=="mixed-personal-list"||goalSources(g).length===2)&&["reviewed","review-required"].includes(g.group.state)&&Number.isSafeInteger(g.group.checkedAtMs)&&g.group.checkedAtMs>0)&&(g.dueOn===null||typeof g.dueOn==="string"&&g.dueOn.length===10)&&Object.hasOwn(goalRecommendations,g.recommendation)&&g.basis==="exact-selected-targets-native-declarations"&&g.diskEvidence==="not-checked"&&g.actionability==="not-established"&&(g.progress===null||(Number.isFinite(Date.parse(g.progress.evaluatedAt))&&g.progress.total===g.targets.length&&[g.progress.met,g.progress.notMet,g.progress.unknown,g.progress.profileChanged].every(goalCount)&&g.progress.met+g.progress.notMet+g.progress.unknown+g.progress.profileChanged===g.progress.total));
    function scheduleValid(s){return s===null||(s&&listNumber(s.version,1,2147483647)&&listNumber(s.definitionVersion,1,2147483647)&&[1,7].includes(s.intervalDays)&&["enabled","disabled","suspended"].includes(s.status)&&["configured","disabled","authority-changed","goal-changed","profile-changed","restored","interrupted"].includes(s.reason)&&(s.status==="enabled"?Number.isSafeInteger(s.nextDueAtMs)&&s.nextDueAtMs>0:s.nextDueAtMs===null));}
    async function goalSchedule(g,container){if(goalBusy||!goalValid(g))return;goalBusy=true;goalSync();container.replaceChildren();try{const r=await goalRequest("quality-goal-schedule",{goalId:g.id,sources:goalSources(g)});if(r.state!=="schedule"||r.goalId!==g.id||typeof r.runnerAvailable!=="boolean"||!scheduleValid(r.schedule))throw Error("unavailable");const s=r.schedule,summary=document.createElement("p");summary.textContent=!s||s.status==="disabled"?healthLabel("Évaluation périodique désactivée","Periodic evaluation off"):s.status==="suspended"?healthLabel("Évaluation suspendue : nouvel accord requis.","Evaluation suspended: new consent required."):healthLabel("Évaluation activée","Evaluation enabled")+" · "+(s.intervalDays===1?healthLabel("Chaque jour","Daily"):healthLabel("Chaque semaine","Weekly"))+" · "+healthLabel("Prochaine échéance","Next due")+" "+new Date(s.nextDueAtMs).toLocaleString();container.append(summary);if(!r.runnerAvailable){const warning=document.createElement("p");warning.textContent=healthLabel("Planificateur serveur désactivé : aucune évaluation automatique ne s'exécute.","Server scheduler disabled: no automatic evaluation runs.");container.append(warning);}if(g.canEdit&&goalEditable){if(g.status==="active"&&g.group?.state!=="review-required"&&r.runnerAvailable){container.append(goalBtn(healthLabel("Activer chaque jour","Enable daily"),()=>void configureGoalSchedule(g,container,s,"daily")),goalBtn(healthLabel("Activer chaque semaine","Enable weekly"),()=>void configureGoalSchedule(g,container,s,"weekly")));}if(s&&s.status!=="disabled")container.append(goalBtn(healthLabel("Désactiver l’évaluation périodique","Turn periodic evaluation off"),()=>void configureGoalSchedule(g,container,s,"off")));}}catch{goalSay(healthLabel("Planification indisponible.","Schedule unavailable."));}finally{goalBusy=false;goalSync();}}
    async function configureGoalSchedule(g,container,s,mode){if(goalBusy||!goalEditable||!g.canEdit||!goalValid(g)||!scheduleValid(s))return;const label=mode==="daily"?healthLabel("Activer une évaluation en lecture seule chaque jour ?","Enable a read-only evaluation every day?"):mode==="weekly"?healthLabel("Activer une évaluation en lecture seule chaque semaine ?","Enable a read-only evaluation every week?"):healthLabel("Désactiver l'évaluation périodique ?","Turn off periodic evaluation?");if(!window.confirm(label+" "+healthLabel("Consentement persistant pour cet objectif exact uniquement ; aucune recherche, écriture ou téléchargement Arr.","Persistent consent for this exact goal only; no Arr search, write or download.")))return;goalBusy=true;goalSync();let success=false;try{const r=await goalRequest("quality-goal-configure-schedule",{goalId:g.id,sources:goalSources(g),expectedDefinitionVersion:g.version,expectedScheduleVersion:s?.version??0,mode,confirmedByUser:true});if(r.state!=="configured"||r.goalId!==g.id||!scheduleValid(r.schedule)||!r.schedule||r.schedule.definitionVersion!==g.version||r.schedule.version!==(s?.version??0)+1||r.schedule.status!==(mode==="off"?"disabled":"enabled"))throw Error("unavailable");success=true;}catch{goalSay(healthLabel("Planification non confirmée. Relisez avant de réessayer.","Schedule unconfirmed. Read again before retrying."));}finally{goalBusy=false;goalSync();}if(success)await goalSchedule(g,container);}
    function noticePrefValid(p){return p&&["none","internal"].includes(p.mode)&&listNumber(p.version,0,2147483647);}
    async function goalNoticePreference(g,container){if(goalBusy||!goalValid(g))return;goalBusy=true;goalSync();container.replaceChildren();try{const r=await goalRequest("quality-goal-notice-preference",{goalId:g.id,sources:goalSources(g)});if(r.state!=="preference"||r.goalId!==g.id||!noticePrefValid(r.preference))throw Error("unavailable");const summary=document.createElement("p");summary.textContent=r.preference.mode==="internal"?healthLabel("Notifications de résultats activées (interne)","Result notices enabled (internal)"):healthLabel("Notifications de résultats désactivées","Result notices off");container.append(summary);if(g.canEdit&&goalEditable){const mode=r.preference.mode==="internal"?"none":"internal";container.append(goalBtn(mode==="internal"?healthLabel("Activer les notifications internes","Enable internal notices"):healthLabel("Désactiver les notifications internes","Disable internal notices"),()=>void changeGoalNoticePreference(g,container,r.preference,mode)));}}catch{goalSay(healthLabel("Préférence indisponible.","Preference unavailable."));}finally{goalBusy=false;goalSync();}}
    async function changeGoalNoticePreference(g,container,p,mode){if(goalBusy||!goalEditable||!g.canEdit||!noticePrefValid(p))return;if(!window.confirm(mode==="internal"?healthLabel("Notifier les nouveaux résultats de cet objectif dans ArrPilot uniquement ?","Notify new results for this goal inside ArrPilot only?"):healthLabel("Désactiver les nouvelles notifications de cet objectif ?","Disable new notices for this goal?")))return;goalBusy=true;goalSync();let success=false;try{const r=await goalRequest("quality-goal-set-notice-preference",{goalId:g.id,sources:goalSources(g),expectedVersion:p.version,mode,confirmedByUser:true});if(r.state!=="preference"||r.goalId!==g.id||!noticePrefValid(r.preference)||r.preference.version!==p.version+1||r.preference.mode!==mode)throw Error("unavailable");success=true;}catch{goalSay(healthLabel("Préférence non confirmée.","Preference unconfirmed."));}finally{goalBusy=false;goalSync();}if(success)await goalNoticePreference(g,container);}
    const personalNotices=document.createElement("section"),personalNoticeTitle=document.createElement("h4"),personalNoticeStatus=document.createElement("p"),personalNoticeRows=document.createElement("ul"),personalNoticeNav=document.createElement("div"),personalNoticeFilter=document.createElement("input");personalNoticeTitle.textContent=healthLabel("Notifications de mes objectifs","My goal notifications");personalNotices.setAttribute("aria-label",personalNoticeTitle.textContent);personalNoticeStatus.setAttribute("role","status");personalNoticeFilter.type="checkbox";let personalNoticeBusy=false;
    function personalNoticeValid(n){return n&&listUuid(n.id)&&listUuid(n.goalId)&&listNumber(n.definitionVersion,1,2147483647)&&["goal-met","profile-changed","group-changed"].includes(n.code)&&Number.isSafeInteger(n.observedAtMs)&&n.observedAtMs>0&&(n.readAtMs===null||Number.isSafeInteger(n.readAtMs)&&n.readAtMs>=n.observedAtMs);}
    async function personalNoticeLoad(page=1){if(personalNoticeBusy)return;personalNoticeBusy=true;personalNoticeRows.replaceChildren();personalNoticeNav.replaceChildren();try{const r=await goalRequest("quality-goal-notices",{sources:null,page,unreadOnly:personalNoticeFilter.checked});if(r.state!=="notices"||r.page!==page||!listNumber(r.total,0,500)||!listNumber(r.unread,0,500)||!Array.isArray(r.notices)||r.notices.length!==Math.min(20,Math.max(0,r.total-(page-1)*20))||!r.notices.every(personalNoticeValid))throw Error("unavailable");personalNoticeStatus.textContent=r.total+" "+healthLabel("notification(s)","notice(s)")+" · "+r.unread+" "+healthLabel("non lue(s)","unread");for(const n of r.notices){const li=document.createElement("li");li.textContent=(n.code==="goal-met"?healthLabel("Objectif atteint selon Arr","Goal met according to Arr"):n.code==="group-changed"?healthLabel("Composition du groupe modifiée : nouvel objectif à confirmer","Group membership changed: confirm a new goal"):healthLabel("Profil modifié : nouvel objectif à revoir","Profile changed: goal needs review"))+" · #"+n.goalId+" · "+new Date(n.observedAtMs).toLocaleString();if(n.readAtMs===null)li.append(goalBtn(healthLabel("Marquer comme lu","Mark as read"),()=>void markPersonalNotice(n,page)));personalNoticeRows.append(li);}if(page>1)personalNoticeNav.append(goalBtn(healthLabel("Précédent","Previous"),()=>void personalNoticeLoad(page-1)));if(page*20<r.total)personalNoticeNav.append(goalBtn(healthLabel("Suivant","Next"),()=>void personalNoticeLoad(page+1)));}catch{personalNoticeStatus.textContent=healthLabel("Notifications indisponibles.","Notices unavailable.");}finally{personalNoticeBusy=false;}}
    async function markPersonalNotice(n,page){if(personalNoticeBusy||!personalNoticeValid(n))return;personalNoticeBusy=true;let success=false;try{const r=await goalRequest("quality-goal-mark-notice",{id:n.id,sources:null});if(r.state!=="marked"||r.id!==n.id||!Number.isSafeInteger(r.readAtMs))throw Error("unavailable");success=true;}catch{personalNoticeStatus.textContent=healthLabel("Lecture non confirmée.","Read receipt unconfirmed.");}finally{personalNoticeBusy=false;}if(success)await personalNoticeLoad(page);}
    personalNotices.append(personalNoticeTitle,tasteLabel(healthLabel("Non lues uniquement","Unread only"),personalNoticeFilter),goalBtn(healthLabel("Lire mes notifications d’objectif","Read my goal notices"),()=>void personalNoticeLoad(1)),personalNoticeStatus,personalNoticeRows,personalNoticeNav);personalNoticeFilter.addEventListener("change",()=>void personalNoticeLoad(1));noticePanel.append(personalNotices);
    async function goalLoad(page=1){if(goalBusy)return;goalBusy=true;goalSync();goalRows.replaceChildren();goalNav.replaceChildren();headerRows.replaceChildren();headerNav.replaceChildren();headerHelp.hidden=true;goalSay(healthLabel("Lecture des objectifs…","Reading goals…"));try{const r=await goalRequest("quality-goal-list",{sources:goalScope(),page});if(r.state!=="listed"||r.page!==page||typeof r.canEdit!=="boolean"||!listNumber(r.total,0,100)||!Array.isArray(r.goals)||r.goals.length!==Math.min(20,Math.max(0,r.total-(page-1)*20))||!r.goals.every(goalValid))throw Error("unavailable");goalEditable=r.canEdit;goalPage=page;
      for(const g of r.goals){const article=document.createElement("article"),title=document.createElement("h4"),summary=document.createElement("p"),items=document.createElement("ul"),status=document.createElement("p");title.textContent=goalCriteria[g.criterion];summary.textContent=(g.status==="paused"?healthLabel("En pause","Paused"):healthLabel("Actif","Active"))+(g.dueOn?" · "+healthLabel("Échéance","Due")+" "+g.dueOn:"");for(const v of g.targets){const li=document.createElement("li");li.textContent=(goalScope().length===2?(result.items.find(x=>x.id===v.source)?.name||v.source)+" · ":"")+goalText(v.target);items.append(li);}const p=g.progress;status.textContent=p?healthLabel("Atteints","Met")+" : "+p.met+"/"+p.total+" · "+healthLabel("Non atteints","Not met")+" : "+p.notMet+" · "+healthLabel("Inconnus","Unknown")+" : "+p.unknown+" · "+healthLabel("Profils modifiés","Profiles changed")+" : "+p.profileChanged+" · "+new Date(p.evaluatedAt).toLocaleString():healthLabel("Aucune évaluation enregistrée pour cette version.","No evaluation recorded for this version.");if(g.group){if(g.group.reference.series)summary.textContent+=" · "+groupSeriesText(g.group.reference);summary.textContent+=" · "+goalGroupLabels[g.group.reference.kind]+" · "+healthLabel("Composition vérifiée","Membership checked")+" "+new Date(g.group.checkedAtMs).toLocaleString();if(g.group.state==="review-required"){status.textContent=healthLabel("Composition modifiée : progression historique. Créez un nouvel objectif pour confirmer les nouvelles cibles.","Membership changed: historical progress. Create a new goal to confirm the new targets.")+" "+status.textContent;}}const next=document.createElement("p");next.textContent=healthLabel("Conseil : ","Recommendation: ")+goalRecommendations[g.recommendation];article.append(title,summary,items,status,next);
        if(r.canEdit&&g.canEdit){if(g.status==="active"&&g.group?.state!=="review-required")article.append(goalBtn(healthLabel("Évaluer cet objectif","Evaluate this goal"),()=>void goalChange(g,"refresh")));if(g.status==="active"||g.group?.state!=="review-required")article.append(goalBtn(g.status==="active"?healthLabel("Mettre en pause","Pause"):healthLabel("Reprendre","Resume"),()=>void goalChange(g,g.status==="active"?"pause":"resume")));article.append(goalBtn(healthLabel("Supprimer l’objectif","Delete goal"),()=>void goalChange(g,"delete")));}const scheduleContainer=document.createElement("div");article.append(goalBtn(healthLabel("Planification de cet objectif","Goal evaluation schedule"),()=>void goalSchedule(g,scheduleContainer)),scheduleContainer);const goalNoticeContainer=document.createElement("div");article.append(goalBtn(healthLabel("Préférences de notification de cet objectif","Goal notification preferences"),()=>void goalNoticePreference(g,goalNoticeContainer)),goalNoticeContainer);goalRows.append(article);}
      if(page>1)goalNav.append(goalBtn(healthLabel("Page précédente","Previous page"),()=>void goalLoad(page-1)));if(page*20<r.total)goalNav.append(goalBtn(healthLabel("Page suivante","Next page"),()=>void goalLoad(page+1)));goalSay(r.total+" "+(goalScope().length===2?healthLabel("objectif(s) dans les sources sélectionnées","goal(s) in selected sources"):healthLabel("objectif(s) dans cette source","goal(s) in this source")));
    }catch{goalEditable=false;goalSay(healthLabel("Objectifs indisponibles.","Goals unavailable."));}finally{goalBusy=false;goalSync();}}
    async function goalChange(g,action){if(goalBusy||!goalEditable||!g.canEdit||!goalValid(g))return;const label=action==="refresh"?healthLabel("Évaluer","Evaluate"):action==="pause"?healthLabel("Mettre en pause","Pause"):action==="resume"?healthLabel("Reprendre","Resume"):healthLabel("Supprimer","Delete");if(!window.confirm(label+" : "+goalCriteria[g.criterion]+" (#"+g.id+") ? "+healthLabel("Aucun changement Arr.","No Arr change.")))return;goalBusy=true;goalSync();let success=false;try{const common={goalId:g.id,sources:goalSources(g),expectedVersion:g.version,confirmedByUser:true},r=await goalRequest(action==="refresh"?"quality-goal-refresh":"quality-goal-manage",{...common,...(action==="refresh"?{}:{action})});if(action==="refresh"?(r.state!=="visible"||!goalValid(r.goal)||r.goal.id!==g.id||r.goal.version!==g.version):(r.state!==(action==="delete"?"deleted":"updated")||r.id!==g.id||r.version!==g.version+(action==="delete"?0:1)))throw Error("unavailable");success=true;}catch{goalSay(healthLabel("Opération non confirmée. Relisez avant de réessayer.","Operation unconfirmed. Read again before retrying."));}finally{goalBusy=false;goalSync();}if(success)await goalLoad(1);}
    const goalAdd=goalBtn(healthLabel("Ajouter la cible à la sélection","Add target to selection"),()=>{const t=goalTarget();if(!t||goalTargets.length>=25||goalTargets.some(x=>x.kind===t.kind&&(t.kind==="film"?x.movieId===t.movieId:x.episodeId===t.episodeId)))return;goalTargets.push(t);goalRenderSelection();});
    const goalCreate=goalBtn(healthLabel("Créer l’objectif personnel","Create personal goal"),async()=>{if(goalBusy||!goalEditable||!goalTargets.length||!Object.hasOwn(goalCriteria,goalCriterion.value))return;const selected=goalTargets.map(t=>({...t})),criterion=goalCriterion.value,dueOn=goalDue.el.value||null;if(!window.confirm(healthLabel("Créer cet objectif personnel sans action Arr ?","Create this personal goal with no Arr action?")+" "+goalCriteria[criterion]+" · "+selected.map(goalText).join("; ")+(goalGroupRef?.series?" · "+groupSeriesText(goalGroupRef):"")+(dueOn?" · "+dueOn:"")))return;goalBusy=true;goalSync();let success=false;try{const r=await goalRequest("quality-goal-create",{criterion,dueOn,targets:selected.map(target=>({source:goalGroupRef?.kind==="mixed-personal-list"?(target.kind==="film"?goalGroupRef.filmSource:goalGroupRef.seriesSource):item.id,target})),...(goalGroupRef?{group:goalGroupRef}:{}),confirmedByUser:true});if(r.state!=="created"||!listUuid(r.goalId)||r.version!==1)throw Error("unavailable");goalTargets=[];goalGroupRef=null;goalRenderSelection();success=true;}catch{goalSay(healthLabel("Création non confirmée. Relisez vos objectifs avant de réessayer.","Creation unconfirmed. Read your goals before retrying."));}finally{goalBusy=false;goalSync();}if(success)await goalLoad(1);});
    for(const control of [goalMovie.el,goalTmdb.el,goalSeries.el,goalEpisode.el,goalSeason.el,goalPosition.el])control.addEventListener("input",goalSync);
    goalForm.append(goalLegend,tasteLabel(healthLabel("Critère personnel","Personal criterion"),goalCriterion),goalDue.label,tasteLabel(healthLabel("Type de sélection de l’objectif","Goal selection type"),goalMode),goalGroupNative.label,goalGroupProvider.label,goalGroupList.label,groupPreview,...(item.kind==="radarr"?[goalMovie.label,goalTmdb.label]:[goalSeries.label,goalEpisode.label,goalSeason.label,goalPosition.label]),goalAdd,goalSelected,goalCreate);
    const headerRows=document.createElement("div"),headerNav=document.createElement("div"),headerHelp=document.createElement("p");headerHelp.textContent=healthLabel("La gestion locale liste uniquement vos propres fiches, même si une source n’est plus disponible. Aucun détail média ni progression n’est affiché ici.","Local housekeeping lists only your own records, even if a source is no longer available. No media detail or progress is shown here.");headerHelp.hidden=true;
    function headerValid(h){return h&&listUuid(h.id)&&Object.hasOwn(goalCriteria,h.criterion)&&["active","paused"].includes(h.status)&&listNumber(h.version,1,2147483647)&&(h.dueOn===null||typeof h.dueOn==="string"&&h.dueOn.length===10)&&Object.keys(h).every(k=>["id","criterion","status","version","dueOn"].includes(k));}
    async function readHeaders(page=1){if(goalBusy)return;goalBusy=true;goalEditable=false;goalSync();goalRows.replaceChildren();goalNav.replaceChildren();headerRows.replaceChildren();headerNav.replaceChildren();headerHelp.hidden=false;try{const r=await goalRequest("quality-goal-headers",{page});if(r.state!=="headers"||r.page!==page||typeof r.canEdit!=="boolean"||!listNumber(r.total,0,100)||!Array.isArray(r.headers)||r.headers.length!==Math.min(20,Math.max(0,r.total-(page-1)*20))||!r.headers.every(headerValid))throw Error("unavailable");for(const h of r.headers){const row=document.createElement("article");row.textContent=goalCriteria[h.criterion]+" · "+(h.status==="paused"?healthLabel("En pause","Paused"):healthLabel("Actif","Active"))+" · #"+h.id+" ";if(r.canEdit){if(h.status==="active")row.append(goalBtn(healthLabel("Mettre la fiche en pause","Pause record"),()=>void changeHeader(h,"pause")));row.append(goalBtn(healthLabel("Supprimer la fiche locale","Delete local record"),()=>void changeHeader(h,"delete")));}headerRows.append(row);}if(page>1)headerNav.append(goalBtn(healthLabel("Fiches précédentes","Previous records"),()=>void readHeaders(page-1)));if(page*20<r.total)headerNav.append(goalBtn(healthLabel("Fiches suivantes","Next records"),()=>void readHeaders(page+1)));goalSay(r.total+" "+healthLabel("fiche(s) personnelle(s)","personal record(s)"));}catch{goalSay(healthLabel("Gestion indisponible.","Housekeeping unavailable."));}finally{goalBusy=false;goalSync();}}
    async function changeHeader(h,action){if(goalBusy||!headerValid(h))return;if(!window.confirm((action==="delete"?healthLabel("Supprimer cette fiche locale ?","Delete this local record?"):healthLabel("Mettre cette fiche en pause ?","Pause this record?"))+" #"+h.id+" · "+healthLabel("Aucun changement Arr.","No Arr change.")))return;goalBusy=true;goalSync();let success=false;try{const r=await goalRequest("quality-goal-manage",{goalId:h.id,sources:[item.id],expectedVersion:h.version,confirmedByUser:true,action});if(r.id!==h.id||r.state!==(action==="delete"?"deleted":"updated")||r.version!==h.version+(action==="delete"?0:1))throw Error("unavailable");success=true;goalRows.replaceChildren();goalNav.replaceChildren();}catch{goalSay(healthLabel("Modification non confirmée. Relisez avant de réessayer.","Change unconfirmed. Read again before retrying."));}finally{goalBusy=false;goalSync();}if(success)await readHeaders(1);}
    goalPanel.append(goalTitle,goalHelp,goalSecondLabel,goalBtn(healthLabel("Lire mes objectifs","Read my goals"),()=>void goalLoad(1)),goalNote,goalForm,goalRows,goalNav,goalBtn(healthLabel("Gérer mes fiches locales","Manage my local records"),()=>void readHeaders(1)),headerHelp,headerRows,headerNav);watchPanel.append(goalPanel);goalSync();
    const libraryStatsPanel=document.createElement("section"),libraryStatsTitle=document.createElement("h3"),libraryStatsRead=document.createElement("button"),libraryStatsStatus=document.createElement("p"),libraryStatsRows=document.createElement("ul");
    libraryStatsTitle.textContent=healthLabel("Statistiques de la bibliothèque","Library statistics");libraryStatsPanel.setAttribute("aria-label",libraryStatsTitle.textContent);libraryStatsRead.type="button";libraryStatsRead.textContent=healthLabel("Consulter les statistiques de bibliothèque","Read library statistics");libraryStatsStatus.setAttribute("role","status");
    libraryStatsRead.addEventListener("click",async()=>{
      libraryStatsRead.disabled=true;libraryStatsRows.replaceChildren();libraryStatsStatus.textContent=healthLabel("Lecture en cours…","Reading…");
      try{
        const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"library-statistics",draftId:item.id})});
        if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;
        if(!libraryStatsPanel.isConnected)return;
        const valid=n=>Number.isSafeInteger(n)&&n>=0&&n<=r.titles,decimal=n=>n===null||typeof n==="string"&&/^(0|[1-9][0-9]{0,20})$/.test(n);
        if(data.state!=="library-statistics"||!r||r.source!==item.id||r.kind!==item.kind||!["sonarr","radarr"].includes(r.kind)||r.scope!=="filtered-source-copies"||!Number.isSafeInteger(r.titles)||r.titles<0||r.titles>10000||!r.monitoring||!r.files||!r.genres||![r.monitoring.monitored,r.monitoring.unmonitored,r.files.reported,r.files.none,r.files.unknown].every(valid)||r.monitoring.monitored+r.monitoring.unmonitored!==r.titles||r.files.reported+r.files.none+r.files.unknown!==r.titles||typeof r.observedAt!=="string"||!Number.isFinite(Date.parse(r.observedAt)))throw Error("scope");
        const g=r.genres;
        if(g.basis!=="multiple-genre-memberships-closed-vocabulary"||![g.taggedTitles,g.emptyTitles,g.unknownTitles].every(valid)||g.taggedTitles+g.emptyTitles+g.unknownTitles!==r.titles||!Array.isArray(g.buckets)||g.buckets.length>${libraryGenreKeys.length}||new Set(g.buckets.map(b=>b.genre)).size!==g.buckets.length||g.buckets.some(b=>!${JSON.stringify(libraryGenreKeys)}.includes(b.genre)||!valid(b.count)||b.count<1||b.count>g.taggedTitles)||g.buckets.reduce((n,b)=>n+b.count,0)<g.taggedTitles)throw Error("genres");
        const storage=r.kind==="sonarr"?r.seriesStorage:r.storage,known=r.kind==="sonarr"?storage?.knownSeries:storage?.knownReportedFiles,unknown=r.kind==="sonarr"?storage?.unknownSeries:storage?.unknownReportedFiles,coverage=r.kind==="sonarr"?r.titles:r.files.reported;
        if(!storage||storage.basis!=="source-declared-not-physical-or-deduplicated"||![known,unknown].every(valid)||known+unknown!==coverage||!decimal(storage.declaredBytes)||(known===0&&coverage>0?storage.declaredBytes!==null:storage.declaredBytes===null))throw Error("storage");
        const detailLines=libraryDetailStatisticsLines(r,healthLabel);if(!detailLines)throw Error("detail");
        const add=value=>{const li=document.createElement("li");li.textContent=value;libraryStatsRows.append(li);};
        libraryStatsStatus.textContent=healthLabel("Titres : ","Titles: ")+r.titles+" · "+healthLabel("Surveillés : ","Monitored: ")+r.monitoring.monitored+" · "+healthLabel("Fichier déclaré : ","File reported: ")+r.files.reported+" · "+healthLabel("Sans fichier : ","No file: ")+r.files.none+" · "+healthLabel("État inconnu : ","Unknown state: ")+r.files.unknown;
        add(healthLabel("Genres (plusieurs par titre) : ","Genres (multiple per title): ")+g.buckets.map(b=>b.genre+" : "+b.count).join(" · ")+healthLabel(" · titres avec genres : "," · tagged titles: ")+g.taggedTitles+healthLabel(" · aucun genre déclaré : "," · empty: ")+g.emptyTitles+healthLabel(" · inconnus : "," · unknown: ")+g.unknownTitles);
        add(healthLabel("Octets déclarés connus : ","Known declared bytes: ")+(storage.declaredBytes??healthLabel("Inconnu","Unknown"))+healthLabel(" · couverture : "," · coverage: ")+known+"/"+coverage+healthLabel(" · inconnus : "," · unknown: ")+unknown+". "+healthLabel("Pas de mesure disque physique ni déduplication des volumes ou hardlinks.","Not physical disk usage or deduplicated volumes or hardlinks."));
        if(r.kind==="sonarr"){const f=r.episodeFiles;if(!f||![f.knownSeries,f.unknownSeries].every(valid)||f.knownSeries+f.unknownSeries!==r.titles||!decimal(f.declaredCount))throw Error("episode files");add(healthLabel("Fichiers épisodes déclarés connus : ","Known declared episode files: ")+(f.declaredCount??healthLabel("Inconnu","Unknown"))+healthLabel(" · séries renseignées : "," · known series: ")+f.knownSeries+"/"+r.titles);}
        for(const line of detailLines)add(line);
        add(healthLabel("Lecture reçue : ","Observation received: ")+new Date(r.observedAt).toLocaleString(fixtureLocale()));
      }catch{libraryStatsRows.replaceChildren();libraryStatsStatus.textContent=healthLabel("Statistiques de bibliothèque indisponibles.","Library statistics unavailable.");}finally{libraryStatsRead.disabled=false;}
    });
    libraryStatsPanel.append(libraryStatsTitle,libraryStatsRead,libraryStatsStatus,libraryStatsRows);
    // Explicit, separate reads: native registration dates versus native import history.
    function attachRecentLibraryActivity(parent,mode){
      const section=document.createElement("section"),title=document.createElement("h4"),filter=document.createElement("select"),label=document.createElement("label"),read=document.createElement("button"),status=document.createElement("p"),activityRows=document.createElement("ul"),nav=document.createElement("div");
      const added=mode==="added",tr=healthLabel;
      title.textContent=added?tr("Ajouts récents","Recently added"):tr("Imports récents","Recently imported");
      section.setAttribute("aria-label",title.textContent);status.setAttribute("role","status");
      label.textContent=added?tr("Période","Period"):tr("Type d’événement","Event type");
      const filters=added?[["7",tr("7 jours","7 days")],["30",tr("30 jours","30 days")],["90",tr("90 jours","90 days")]]:[["import-recorded",tr("Import de téléchargement","Download import")],["folder-import-recorded",tr("Import de dossier","Folder import")]];
      for(const [value,name] of filters){const option=document.createElement("option");option.value=value;option.textContent=name;filter.append(option);}
      label.append(filter);read.type="button";read.textContent=tr("Consulter","Read");
      let controller=null;
      function clear(){controller?.abort();controller=null;activityRows.replaceChildren();nav.replaceChildren();status.textContent="";read.disabled=false;filter.disabled=false;}
      filter.addEventListener("change",clear);
      async function loadRecent(page){
        if(!section.isConnected)return;
        controller?.abort();const token=new AbortController();controller=token;
        const chosen=filter.value;read.disabled=true;filter.disabled=true;activityRows.replaceChildren();nav.replaceChildren();status.textContent=tr("Lecture…","Reading…");
        const current=()=>controller===token&&!token.signal.aborted&&section.isConnected&&filter.value===chosen;
        try{
          const body=added?{action:"library-recently-added",source:item.id,days:Number(chosen),page}:{action:"review",draftId:item.id,review:"history",query:{source:item.id,page,filters:{event:chosen}}};
          const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:token.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify(body)});
          if(!response.ok)throw Error("unavailable");
          const data=await response.json(),r=data.result;
          if(!current())return;
          const valid=n=>Number.isSafeInteger(n)&&n>=0, date=v=>typeof v==="string"&&Number.isFinite(Date.parse(v));
          if(!r||r.kind!==item.kind||r.page!==page||!date(r.observedAt)||!Array.isArray(r.rows)||!(r.nextPage===null||r.nextPage===page+1))throw Error("unavailable");
          if(added){
            if(data.state!=="library-recently-added"||r.source!==item.id||r.days!==Number(chosen)||r.basis!=="native-catalogue-registration-dates"||r.scope!=="single-source-observed-copies"||!date(r.since)||![r.total,r.unknownDates,r.futureDates,r.olderDates,r.observedCopies].every(valid)||r.total+r.unknownDates+r.futureDates+r.olderDates!==r.observedCopies||r.rows.length!==Math.max(0,Math.min(20,r.total-20*(page-1))))throw Error("unavailable");
            status.textContent=tr("Copies ajoutées : ","Added copies: ")+r.total+" · "+tr("Dates inconnues : ","Unknown dates: ")+r.unknownDates+" · "+tr("Dates futures : ","Future dates: ")+r.futureDates;
            for(const row of r.rows){
              if(typeof row.title!=="string"||!date(row.addedAt)||Date.parse(row.addedAt)<Date.parse(r.since)||Date.parse(row.addedAt)>Date.parse(r.observedAt))throw Error("unavailable");
              const li=document.createElement("li");li.textContent=row.title+" · "+new Date(row.addedAt).toLocaleString();activityRows.append(li);
            }
          }else{
            if(data.state!=="review"||r.state!=="observed"||r.appliedFilters?.event!==chosen||r.fileEvidence!=="not-checked"||r.receiptCorrelation!=="not-established"||!valid(r.totalRecords)||r.rows.length>25)throw Error("unavailable");
            status.textContent=tr("Événements de cette page : ","Events on this page: ")+r.rows.length+" · "+tr("Événements natifs filtrés : ","Filtered native events: ")+r.totalRecords+" · "+tr("Fichiers non vérifiés","Files not checked");
            for(const row of r.rows){
              if(row.event!==chosen||!(row.occurredAt===null||date(row.occurredAt))||!row.media||row.media.kind!==(item.kind==="radarr"?"movie":"episode"))throw Error("unavailable");
              const media=row.media.kind==="movie"?row.media.title:[row.media.seriesTitle,row.media.episodeTitle].filter(x=>typeof x==="string").join(" / ");
              const li=document.createElement("li");li.textContent=(typeof media==="string"&&media?media:tr("Titre inconnu","Unknown title"))+" · "+(row.occurredAt===null?tr("Date inconnue","Unknown date"):new Date(row.occurredAt).toLocaleString());activityRows.append(li);
            }
          }
          if(page>1){const prev=document.createElement("button");prev.type="button";prev.textContent=tr("Précédent","Previous");prev.addEventListener("click",()=>void loadRecent(page-1));nav.append(prev);}
          if(r.nextPage!==null){const next=document.createElement("button");next.type="button";next.textContent=tr("Suivant","Next");next.addEventListener("click",()=>void loadRecent(r.nextPage));nav.append(next);}
        }catch{if(current()){activityRows.replaceChildren();nav.replaceChildren();status.textContent=tr("Activité indisponible.","Activity unavailable.");}}
        finally{if(controller===token){read.disabled=false;filter.disabled=false;}}
      }
      read.addEventListener("click",()=>void loadRecent(1));section.append(title,label,read,status,activityRows,nav);parent.append(section);
    }
    attachRecentLibraryActivity(libraryStatsPanel,"added");
    attachRecentLibraryActivity(libraryStatsPanel,"imported");

    const growthPanel=document.createElement("section"),growthTitle=document.createElement("h3"),growthMonths=document.createElement("select"),growthRead=document.createElement("button"),growthExport=document.createElement("button"),growthStatus=document.createElement("p"),growthRows=document.createElement("ol"),growthPrev=document.createElement("button"),growthNext=document.createElement("button");
    growthTitle.textContent=healthLabel("Historique de la bibliothèque","Library growth history");
    growthPanel.setAttribute("aria-label",growthTitle.textContent);
    growthStatus.setAttribute("role","status");
    growthMonths.setAttribute("aria-label",healthLabel("Période de croissance","Growth period"));
    for(const n of [1,3,12,24])growthMonths.add(new Option(n+" "+healthLabel("mois","months"),String(n)));
    growthMonths.value="3";
    growthRead.type=growthExport.type=growthPrev.type=growthNext.type="button";
    growthRead.textContent=healthLabel("Consulter l’historique de bibliothèque","Read library growth");
    growthExport.textContent=healthLabel("Exporter la page JSON","Export page JSON");
    growthPrev.textContent=healthLabel("Jours plus récents","More recent days");
    growthNext.textContent=healthLabel("Jours précédents","Earlier days");
    let growthPage=1,growthController;
    growthPrev.hidden=growthNext.hidden=growthExport.hidden=true;
    function resetGrowth(){growthController?.abort();growthController=undefined;growthPage=1;growthRows.replaceChildren();growthStatus.textContent="";growthPrev.hidden=growthNext.hidden=growthExport.hidden=true;growthRead.disabled=false;}
    async function readGrowth(page,exportPage=false){
      growthController?.abort();const controller=new AbortController();growthController=controller;const months=Number(growthMonths.value);
      growthRows.replaceChildren();growthPrev.hidden=growthNext.hidden=growthExport.hidden=true;growthRead.disabled=true;
      growthStatus.textContent=healthLabel("Lecture en cours…","Reading…");
      const current=()=>growthController===controller&&!controller.signal.aborted&&growthPanel.isConnected&&Number(growthMonths.value)===months;
      try{
        const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:controller.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"library-growth",draftId:item.id,months,page})});
        if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;
        if(!current())return;
        const day=86400000,valid=n=>Number.isSafeInteger(n)&&n>=0,validTime=n=>valid(n)&&n>0&&n<=8640000000000000;
        if(data.state!=="library-growth"||!r||r.source!==item.id||r.scope!=="current-activation-source-copies"||r.months!==months||r.page!==page||![r.observedAtMs,r.fromDayMs,r.throughDayMs].every(validTime)||r.fromDayMs%day!==0||r.throughDayMs!==Math.floor(r.observedAtMs/day)*day||r.throughDayMs<r.fromDayMs||![r.expectedDays,r.recordedDays,r.missingDays,r.total].every(n=>valid(n)&&n<=732)||r.expectedDays!==(r.throughDayMs-r.fromDayMs)/day+1||r.recordedDays+r.missingDays!==r.expectedDays||r.total!==r.recordedDays||!Array.isArray(r.rows)||r.rows.length!==Math.max(0,Math.min(20,r.total-(page-1)*20))||r.nextPage!==(page*20<r.total?page+1:null))throw Error("coverage");
        const start=new Date(r.throughDayMs),date=start.getUTCDate();start.setUTCDate(1);start.setUTCMonth(start.getUTCMonth()-months);const end=new Date(start.getTime());end.setUTCMonth(end.getUTCMonth()+1,0);start.setUTCDate(Math.min(date,end.getUTCDate()));if(start.getTime()!==r.fromDayMs)throw Error("period");
        // Project only verified public aggregate fields, never opaque response metadata.
        const cleanRows=[];
        for(const [i,v] of r.rows.entries()){
          if(!validTime(v.dayStartMs)||!validTime(v.capturedAtMs)||v.dayStartMs%day!==0||v.dayStartMs<r.fromDayMs||v.dayStartMs>r.throughDayMs||v.capturedAtMs<v.dayStartMs||v.capturedAtMs>=v.dayStartMs+day||v.capturedAtMs>r.observedAtMs||(i>0&&r.rows[i-1].dayStartMs<=v.dayStartMs)||v.kind!==item.kind||!["radarr","sonarr"].includes(v.kind)||![v.titles,v.monitored,v.reported,v.noFile,v.unknownFile,v.metricKnown,v.metricUnknown].every(n=>valid(n)&&n<=10000)||v.monitored>v.titles||v.reported+v.noFile+v.unknownFile!==v.titles||(v.declaredTotal!==null&&(typeof v.declaredTotal!=="string"||!/^(0|[1-9][0-9]{0,20})$/.test(v.declaredTotal)))||(v.metricKnown===0?v.declaredTotal!==(v.metricUnknown>0?null:"0"):v.declaredTotal===null))throw Error("row");
          if(v.kind==="radarr"?(v.metric!=="declared-file-bytes"||v.unknownFile!==0||v.metricKnown+v.metricUnknown!==v.reported||(v.metricKnown>0&&v.declaredTotal==="0")):(v.metric!=="declared-episode-files"||v.metricKnown!==v.reported+v.noFile||v.metricUnknown!==v.unknownFile||(v.reported>0&&v.declaredTotal==="0")))throw Error("metric");
          cleanRows.push({dayStartMs:v.dayStartMs,capturedAtMs:v.capturedAtMs,kind:v.kind,titles:v.titles,monitored:v.monitored,reported:v.reported,noFile:v.noFile,unknownFile:v.unknownFile,metricKnown:v.metricKnown,metricUnknown:v.metricUnknown,declaredTotal:v.declaredTotal,metric:v.metric});
        }
        growthStatus.textContent=healthLabel("Jours observés : ","Observed days: ")+r.recordedDays+"/"+r.expectedDays+" · "+healthLabel("Non observés : ","Unobserved: ")+r.missingDays+" · "+healthLabel("Page ","Page ")+page+". "+healthLabel("Données déclarées par cette instance uniquement. Aucun total de disque physique ni reconstitution des jours manquants.","Native declarations for this instance only. No physical disk total or reconstruction of missing days.");
        for(const v of cleanRows){const li=document.createElement("li"),value=v.declaredTotal===null?healthLabel("Inconnu","Unknown"):v.declaredTotal;li.textContent=new Date(v.dayStartMs).toISOString().slice(0,10)+" UTC · "+healthLabel("Titres : ","Titles: ")+v.titles+" · "+healthLabel("Surveillés : ","Monitored: ")+v.monitored+" · "+healthLabel("Fichier déclaré : ","File reported: ")+v.reported+" · "+healthLabel("Sans fichier : ","No file: ")+v.noFile+" · "+healthLabel("État inconnu : ","Unknown state: ")+v.unknownFile+" · "+(v.kind==="radarr"?healthLabel("Octets déclarés connus : ","Known declared bytes: "):healthLabel("Fichiers épisodes déclarés connus : ","Known declared episode files: "))+value+" · "+healthLabel("Couverture de la mesure : ","Metric coverage: ")+v.metricKnown+" / "+(v.metricKnown+v.metricUnknown)+" · "+healthLabel("Inconnus : ","Unknown: ")+v.metricUnknown;growthRows.append(li);}
        growthPage=page;growthPrev.hidden=page<=1;growthNext.hidden=r.nextPage===null;growthExport.hidden=false;
        if(exportPage&&current()){const exported={source:r.source,scope:r.scope,observedAtMs:r.observedAtMs,months:r.months,fromDayMs:r.fromDayMs,throughDayMs:r.throughDayMs,expectedDays:r.expectedDays,recordedDays:r.recordedDays,missingDays:r.missingDays,page:r.page,total:r.total,nextPage:r.nextPage,rows:cleanRows};const url=URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="arrpilot-library-growth-"+item.kind+"-"+page+".json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
      }catch{if(current()){growthRows.replaceChildren();growthStatus.textContent=healthLabel("Historique de bibliothèque indisponible.","Library growth unavailable.");}}finally{if(current())growthRead.disabled=false;}
    }
    growthMonths.addEventListener("change",resetGrowth);growthRead.addEventListener("click",()=>void readGrowth(1));growthPrev.addEventListener("click",()=>void readGrowth(growthPage-1));growthNext.addEventListener("click",()=>void readGrowth(growthPage+1));growthExport.addEventListener("click",()=>void readGrowth(growthPage,true));
    growthPanel.append(growthTitle,growthMonths,growthRead,growthStatus,growthRows,growthPrev,growthNext,growthExport);

    const diagnosticsPanel=document.createElement("section"),diagnosticsTitle=document.createElement("h3"),diagnosticsRead=document.createElement("button"),diagnosticsStatus=document.createElement("p"),diagnosticsRows=document.createElement("ul");
    diagnosticsTitle.textContent=healthLabel("Diagnostic rapide de l’instance","Quick instance diagnosis");
    diagnosticsRead.type="button";diagnosticsRead.textContent=healthLabel("Consulter le diagnostic","Read diagnosis");
    diagnosticsStatus.setAttribute("role","status");
    const diagnosticLabels={
      "source-operational":["Instance opérationnelle","Instance operational"],
      "source-degraded":["Instance dégradée","Instance degraded"],
      "source-unavailable":["Instance inaccessible","Instance unavailable"],
      "source-auth-rejected":["Authentification refusée","Authentication rejected"],
      "source-incompatible":["Version incompatible","Incompatible version"],
      "source-maintenance":["Maintenance","Maintenance"],
      "health-missing":["Aucune observation de santé","No health observation"],
      "health-stale":["Observation de santé périmée","Stale health observation"],
      "health-unknown":["État de santé inconnu","Unknown health state"],
      "version-changed":["Version modifiée depuis activation","Version changed since activation"],
      "source-incident":["Incident de disponibilité","Availability incident"],
      "native-health-warning":["Avertissement natif","Native health warning"],
      "native-health-error":["Erreur native","Native health error"],
      "storage-warning":["Avertissement stockage","Storage warning"],
      "storage-critical":["Stockage critique","Critical storage"],
      "latency-warning":["Latence élevée","High latency"],
      "downloads-missing":["Aucune observation des téléchargements","No download observation"],
      "downloads-stale":["Observation des téléchargements périmée","Stale download observation"],
      "downloads-unavailable":["Observation des téléchargements indisponible","Download observation unavailable"],
      "downloads-maintenance":["Téléchargements en maintenance","Downloads in maintenance"],
      "queue-incomplete":["File partielle ou inconnue","Partial or unknown queue"],
      "history-incomplete":["Historique partiel ou inconnu","Partial or unknown history"],
      "queue-blocked":["Éléments bloqués dans la file observée","Blocked items in observed queue"],
      "queue-failed":["Éléments en échec dans la file observée","Failed items in observed queue"],
      "history-failures":["Échecs dans la page d’historique observée","Failures in observed history page"],
      "possible-stagnation":["Stagnation possible","Possible stagnation"],
      "download-queue-blocked":["Condition de file : blocages observés","Queue condition: observed blocks"],
      "download-queue-failed":["Condition de file : échecs observés","Queue condition: observed failures"],
      "download-possible-stagnation":["Condition de file : stagnation possible","Queue condition: possible stagnation"]
    };
    const diagnosticSeverity={information:["Information","Information"],warning:["Avertissement","Warning"],error:["Erreur","Error"],critical:["Critique","Critical"]},diagnosticCertainty={reported:["Fait remonté","Reported fact"],derived:["Dérivé","Derived"],possible:["Possible","Possible"],unknown:["Inconnu","Unknown"]};
    const diagnosticAdvice={
      none:["Aucune action proposée","No action proposed"],
      "check-source":["Vérifier la disponibilité dans Arr","Check availability in Arr"],
      "check-credentials":["Vérifier les droits et identifiants dans Arr","Check credentials and access in Arr"],
      "check-version":["Vérifier la version dans Arr","Check version in Arr"],
      "check-arr-health":["Consulter la santé dans Arr","Check health in Arr"],
      "check-storage":["Vérifier le stockage dans Arr","Check storage in Arr"],
      "check-arr-queue":["Consulter la file dans Arr","Check queue in Arr"],
      "check-arr-history":["Consulter l’historique dans Arr","Check history in Arr"],
      "wait-for-observation":["Attendre une observation récente","Wait for a recent observation"]
    };
    function renderDiagnosticFindings(target,findings){
      if(!Array.isArray(findings)||findings.length>32)throw Error("unavailable");
        for(const f of findings){
          const label=Object.hasOwn(diagnosticLabels,f.code)?diagnosticLabels[f.code]:null,severity=Object.hasOwn(diagnosticSeverity,f.severity)?diagnosticSeverity[f.severity]:null,certainty=Object.hasOwn(diagnosticCertainty,f.certainty)?diagnosticCertainty[f.certainty]:null,advice=Object.hasOwn(diagnosticAdvice,f.recommendation)?diagnosticAdvice[f.recommendation]:null;
          if(!label||!severity||!certainty||!advice)throw Error("unavailable");
          const line=document.createElement("li"),when=Number.isSafeInteger(f.observedAtMs)&&f.observedAtMs>0?new Date(f.observedAtMs).toLocaleString():healthLabel("Date inconnue","Unknown date");
          const count=Number.isSafeInteger(f.count)&&f.count>=0?" ("+f.count+")":"",threshold=Number.isSafeInteger(f.thresholdMinutes)&&f.thresholdMinutes>0?" / "+f.thresholdMinutes+" min":"";
          line.textContent=healthLabel(...severity)+" · "+healthLabel(...label)+count+threshold+" · "+healthLabel(...certainty)+" · "+when+" · "+healthLabel(...advice);
          target.append(line);
        }
    }
    diagnosticsRead.addEventListener("click",async()=>{
      diagnosticsRead.disabled=true;diagnosticsRows.replaceChildren();diagnosticsStatus.textContent=healthLabel("Lecture…","Reading…");
      try{
        const response=await fetch("${activeArrConnectionsPath}",{method:"POST",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"source-diagnostics",draftId:item.id})});
        if(!response.ok)throw Error("unavailable");
        const data=await response.json(),r=data.result;
        if(!diagnosticsPanel.isConnected)return;
        if(data.state!=="source-diagnostics"||!r||r.source!==item.id||r.basis!=="stored-observations-only"||!["observed","partial"].includes(r.evidenceState)||!Array.isArray(r.findings)||r.findings.length>32)throw Error("unavailable");
        renderDiagnosticFindings(diagnosticsRows,r.findings);
        diagnosticsStatus.textContent=(r.evidenceState==="observed"?healthLabel("Observations disponibles","Observations available"):healthLabel("Preuves partielles","Partial evidence"))+" — "+healthLabel("Observations stockées uniquement : aucune preuve disque ou causalité, aucune recherche, aucun téléchargement ni modification.","Stored observations only: no disk or causal proof, search, download or change.");
      }catch{diagnosticsRows.replaceChildren();diagnosticsStatus.textContent=healthLabel("Diagnostic indisponible.","Diagnosis unavailable.");}finally{diagnosticsRead.disabled=false;}
    });
    diagnosticsPanel.append(diagnosticsTitle,diagnosticsRead,diagnosticsStatus,diagnosticsRows);
    const reportPanel=document.createElement("section"),reportTitle=document.createElement("h3"),reportDays=document.createElement("select"),reportRead=document.createElement("button"),reportStatus=document.createElement("p"),reportSummary=document.createElement("ul"),reportFindings=document.createElement("ul");
    reportTitle.textContent=healthLabel("Rapport de diagnostic","Diagnostic report");reportDays.setAttribute("aria-label",healthLabel("Période du rapport de diagnostic","Diagnostic report period"));
    for(const [d,fr,en] of [[1,"24 heures","24 hours"],[7,"7 jours","7 days"]])reportDays.add(new Option(healthLabel(fr,en),String(d)));
    reportRead.type="button";reportRead.textContent=healthLabel("Consulter le rapport","Read report");reportStatus.setAttribute("role","status");reportFindings.setAttribute("aria-label",healthLabel("Constats actuels du rapport","Current report findings"));
    let reportRequest;function clearReport(){reportRequest?.abort();reportRequest=undefined;reportSummary.replaceChildren();reportFindings.replaceChildren();reportStatus.textContent="";reportRead.disabled=false;}
    reportDays.addEventListener("change",clearReport);
    reportRead.addEventListener("click",async()=>{
      if(!reportPanel.isConnected)return;clearReport();const days=Number(reportDays.value),ctl=new AbortController();reportRequest=ctl;reportRead.disabled=true;reportStatus.textContent=healthLabel("Lecture…","Reading…");
      const alive=()=>reportRequest===ctl&&!ctl.signal.aborted&&reportPanel.isConnected&&Number(reportDays.value)===days;
      const n=v=>Number.isSafeInteger(v)&&v>=0,rate=v=>typeof v==="number"&&Number.isFinite(v)&&v>=0&&v<=1,pct=v=>rate(v)?(v*100).toLocaleString(fixtureLocale()==="fr"?"fr-FR":"en",{maximumFractionDigits:1})+" %":healthLabel("Inconnue","Unknown");
      try{
        const response=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",signal:ctl.signal,headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action:"diagnostic-report",draftId:item.id,days})});
        if(!response.ok)throw Error("unavailable");const data=await response.json(),r=data.result;if(!alive())return;
        if(data.state!=="diagnostic-report"||!r||r.source!==item.id||r.days!==days||r.basis!=="single-stored-snapshot-current-activation"||!["observed","partial"].includes(r.evidenceState)||!n(r.observedAtMs)||r.observedAtMs<=0||r.current?.source!==item.id||r.current?.observedAtMs!==r.observedAtMs)throw Error("unavailable");
        const h=r.health,d=r.downloads,i=r.incidents;
        if(!h||!rate(h.coverageRatio)||(h.availableRatio!==null&&!rate(h.availableRatio))||!d||![d.expectedSlots,d.recordedSlots,d.missingSlots,d.maintenanceSlots].every(n)||d.expectedSlots!==days*1440||d.recordedSlots+d.missingSlots!==d.expectedSlots||d.maintenanceSlots>d.recordedSlots||!i||![i.total,i.open,i.acknowledgedOpen].every(n)||i.acknowledgedOpen>i.open||i.open>i.total||!Array.isArray(i.groups)||i.groups.length>9)throw Error("unavailable");
        const eligible=d.recordedSlots-d.maintenanceSlots;
        for(const s of [d.queue,d.history])if(!s||![s.complete,s.partial,s.unavailable].every(n)||s.complete+s.partial+s.unavailable!==eligible)throw Error("unavailable");
        function line(value){const li=document.createElement("li");li.textContent=value;reportSummary.append(li);}
        line(healthLabel("Couverture de santé observée : ","Observed health coverage: ")+pct(h.coverageRatio)+" · "+healthLabel("Disponibilité sur la durée observée éligible : ","Availability over eligible observed time: ")+pct(h.availableRatio));
        line(healthLabel("Créneaux téléchargements enregistrés : ","Recorded download slots: ")+d.recordedSlots+"/"+d.expectedSlots+" · "+d.missingSlots+" "+healthLabel("manquants","missing")+" · "+d.maintenanceSlots+" "+healthLabel("maintenance","maintenance"));
        for(const [s,name] of [[d.queue,healthLabel("File","Queue")],[d.history,healthLabel("Historique","History")]])line(name+" : "+s.complete+" "+healthLabel("complets","complete")+" · "+s.partial+" "+healthLabel("partiels","partial")+" · "+s.unavailable+" "+healthLabel("indisponibles","unavailable"));
        line(healthLabel("Épisodes d’alertes conservés : ","Retained alert episodes: ")+i.total+" · "+i.open+" "+healthLabel("ouverts","open")+" · "+i.acknowledgedOpen+" "+healthLabel("ouverts acquittés","open acknowledged"));
        for(const g of i.groups){if(!Object.hasOwn(diagnosticLabels,g.code)||![g.episodes,g.open,g.acknowledgedOpen].every(n)||g.acknowledgedOpen>g.open||g.open>g.episodes)throw Error("unavailable");line(healthLabel(...diagnosticLabels[g.code])+" : "+g.episodes+" "+healthLabel("épisodes","episodes")+" · "+g.open+" "+healthLabel("ouverts","open"));}
        if(r.scheduled!==undefined){
          const x=r.scheduled;
          if(x?.basis!=="captured-utc-slots-no-backfill"||!Array.isArray(x.hour)||x.hour.length>24||!Array.isArray(x.day)||x.day.length>7)throw Error("unavailable");
          for(const [p,fr,en] of [["hour","Diagnostics rapides planifiés","Scheduled quick diagnostics"],["day","Diagnostics approfondis planifiés","Scheduled deep diagnostics"]]){
            line(healthLabel(fr,en)+": "+x[p].length+" · "+healthLabel("créneaux réellement capturés (UTC), sans rattrapage","actual captured slots (UTC), no backfill"));
            if(!x[p].length)line(healthLabel("Aucun rapport planifié capturé","No scheduled report captured"));
            for(const a of x[p]){
              if(!a||a.period!==p||!n(a.capturedAtMs)||a.capturedAtMs>r.observedAtMs||!n(a.slotStartMs)||a.slotStartMs>a.capturedAtMs||!n(a.openIncidents)||!["operational","degraded","unavailable","auth-rejected","incompatible","maintenance","unknown"].includes(a.healthState)||!["observed","partial","unavailable","maintenance","unknown"].includes(a.downloadState))throw Error("unavailable");
              const dl={observed:["Observés","Observed"],partial:["Partiels","Partial"],unavailable:["Indisponibles","Unavailable"],maintenance:["Maintenance","Maintenance"],unknown:["Inconnus","Unknown"]};const hs=a.healthState==="unknown"?"health-unknown":"source-"+a.healthState;const label=new Date(a.capturedAtMs).toISOString()+" · "+healthLabel(...diagnosticLabels[hs])+" · "+healthLabel("Téléchargements","Downloads")+": "+healthLabel(...dl[a.downloadState])+" · "+a.openIncidents+" "+healthLabel("incidents ouverts","open incidents");
              if(p==="day"){const c=a.coverage;if(!c||!rate(c.healthRatio)||!n(c.downloadSlots)||c.downloadSlots>1440)throw Error("unavailable");line(label+" · "+healthLabel("couverture observée","observed coverage")+" "+pct(c.healthRatio)+" · "+c.downloadSlots+"/1440 "+healthLabel("créneaux","slots"))}else line(label);
            }
          }
        }
        renderDiagnosticFindings(reportFindings,r.current.findings);
        reportStatus.textContent=(r.evidenceState==="partial"?healthLabel("Preuves partielles","Partial evidence"):healthLabel("Observations disponibles","Observations available"))+" · "+new Date(r.observedAtMs).toISOString()+" · "+healthLabel("Même instantané stocké ; aucune garantie de disponibilité continue, aucun total de transferts ni rafraîchissement natif.","Same stored snapshot; no guaranteed continuous availability, transfer totals or native refresh.");
      }catch{if(alive()){reportSummary.replaceChildren();reportFindings.replaceChildren();reportStatus.textContent=healthLabel("Rapport indisponible.","Report unavailable.");}}finally{if(reportRequest===ctl){reportRequest=undefined;reportRead.disabled=false;}}
    });
    reportPanel.append(reportTitle,reportDays," ",reportRead,reportStatus,reportSummary,reportFindings);

    const incidentPanel=document.createElement("section"),incidentTitle=document.createElement("h3"),incidentDays=document.createElement("select"),incidentRead=document.createElement("button"),incidentNote=document.createElement("p"),incidentRows=document.createElement("ul"),incidentCode=document.createElement("select"),incidentSeverity=document.createElement("select"),incidentState=document.createElement("select"),incidentScope=document.createElement("select"),incidentExport=document.createElement("button");
    incidentTitle.textContent=healthLabel("Centre d’incidents","Incident centre");incidentDays.setAttribute("aria-label",healthLabel("Période des incidents","Incident period"));
    for(const [d,fr,en] of [[1,"24 heures","24 hours"],[7,"7 jours","7 days"],[30,"30 jours","30 days"],[365,"365 jours","365 days"]])incidentDays.add(new Option(healthLabel(fr,en),String(d)));incidentDays.value="30";
    incidentRead.type="button";incidentRead.textContent=healthLabel("Consulter les incidents","Read incidents");incidentNote.setAttribute("role","status");
    let incidentBusy=false;
    const incidentStates={open:["Ouvert","Open"],acknowledged:["Acquitté","Acknowledged"],resolved:["Rétablissement observé","Observed recovery"],"severity-changed":["Gravité modifiée","Severity changed"],interrupted:["Observation interrompue","Observation interrupted"],"condition-ended":["Condition non observée (pas une preuve de résolution)","Condition not observed (not proof of resolution)"]};
    incidentCode.setAttribute("aria-label",healthLabel("Type d’incident","Incident code"));incidentSeverity.setAttribute("aria-label",healthLabel("Gravité de l’incident","Incident severity"));incidentState.setAttribute("aria-label",healthLabel("État de l’incident","Incident status"));incidentScope.setAttribute("aria-label",healthLabel("Périmètre de l’incident","Incident scope"));
    for(const select of [incidentCode,incidentSeverity,incidentState,incidentScope])select.add(new Option(healthLabel("Tous","All"),""));
    for(const [code,labels] of Object.entries(diagnosticLabels))if(["source-incident","native-health-warning","native-health-error","storage-warning","storage-critical","latency-warning","download-queue-blocked","download-queue-failed","download-possible-stagnation"].includes(code))incidentCode.add(new Option(healthLabel(...labels),code));
    for(const [value,f,e] of [["warning","Avertissement","Warning"],["critical","Critique","Critical"]])incidentSeverity.add(new Option(healthLabel(f,e),value));
    for(const [value,labels] of Object.entries(incidentStates))incidentState.add(new Option(healthLabel(...labels),value));
    incidentScope.add(new Option(healthLabel("Source agrégée","Source aggregate"),"source"));incidentScope.add(new Option(healthLabel("Transfert (identité masquée)","Transfer (masked identity)"),"transfer"));
    incidentExport.type="button";incidentExport.textContent=healthLabel("Exporter les incidents (JSON)","Export incidents (JSON)");
    function incidentFilter(){const f={};if(incidentCode.value)f.code=incidentCode.value;if(incidentSeverity.value)f.severity=incidentSeverity.value;if(incidentState.value)f.status=incidentState.value;if(incidentScope.value)f.scope=incidentScope.value;return Object.keys(f).length?f:undefined;}
    function incidentSync(){incidentRead.disabled=incidentDays.disabled=incidentCode.disabled=incidentSeverity.disabled=incidentState.disabled=incidentScope.disabled=incidentExport.disabled=incidentBusy;for(const b of incidentRows.querySelectorAll("button"))b.disabled=incidentBusy;}
    async function incidentRequest(action,extra){const r=await fetch("${activeArrConnectionsPath}",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json","X-ArrPilot-Csrf":csrf},body:JSON.stringify({action,draftId:item.id,...extra})});if(!r.ok)throw Error("unavailable");return r.json();}
    async function readIncidents(exportJson=false){
      if(incidentBusy||!incidentPanel.isConnected)return;incidentBusy=true;incidentRows.replaceChildren();incidentSync();incidentNote.textContent=healthLabel("Lecture…","Reading…");
      try{
        const days=Number(incidentDays.value),filter=incidentFilter(),data=await incidentRequest("source-incidents",{days,...(filter?{filter}:{})}),r=data.result;
        if(!incidentPanel.isConnected)return;
        if(data.state!=="source-incidents"||!r||r.source!==item.id||r.days!==days||r.basis!=="retained-alert-episodes-current-activation"||!Number.isSafeInteger(r.total)||r.total<0||!Array.isArray(r.incidents)||r.incidents.length!==Math.min(r.total,100)||!Array.isArray(r.groups)||r.groups.length>9)throw Error("unavailable");
        if((r.filter===undefined)!==(filter===undefined)||["code","severity","status","scope"].some(k=>r.filter?.[k]!==filter?.[k]))throw Error("unavailable");
        for(const x of r.incidents){
          if((x.scope!==undefined&&x.scope!=="transfer")||(x.scope==="transfer"&&(!x.code?.startsWith("download-")||x.lastObservedCount!==1))||(filter?.scope&&filter.scope!==(x.scope??"source"))||(filter?.code&&x.code!==filter.code)||(filter?.status&&x.status!==filter.status)||(filter?.severity&&x.severity!==filter.severity)||typeof x.code!=="string"||(x.code.startsWith("download-")?(!Number.isSafeInteger(x.lastObservedCount)||x.lastObservedCount<1||x.lastObservedCount>25||["resolved","severity-changed"].includes(x.status)):x.lastObservedCount!==undefined||x.status==="condition-ended")||typeof x.id!=="string"||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x.id)||!Object.hasOwn(incidentStates,x.status)||!Object.hasOwn(diagnosticLabels,x.code)||!Number.isSafeInteger(x.openedAtMs)||!Number.isSafeInteger(x.lastSeenMs))throw Error("unavailable");
          const line=document.createElement("li"),label=document.createElement("span");
          label.textContent=(x.scope==="transfer"?healthLabel("Transfert (identité masquée) : ","Transfer (masked identity): "):"")+healthLabel(...diagnosticLabels[x.code])+" · "+healthLabel(...incidentStates[x.status])+(Number.isSafeInteger(x.lastObservedCount)?" · "+healthLabel("Dernier compte observé : ","Last observed count: ")+x.lastObservedCount:"")+" · "+new Date(x.openedAtMs).toLocaleString()+" → "+new Date(x.lastSeenMs).toLocaleString()+(x.stale?" · "+healthLabel("observation périmée","stale observation"):"")+(Number.isSafeInteger(x.acknowledgedAtMs)?" · "+healthLabel("acquitté le ","acknowledged on ")+new Date(x.acknowledgedAtMs).toLocaleString():"");
          line.append(label);
          if(x.status==="open"&&x.closedAtMs===null&&x.acknowledgedAtMs===null){
            const ack=document.createElement("button"),confirm=document.createElement("button"),cancel=document.createElement("button");ack.type=confirm.type=cancel.type="button";
            ack.textContent=healthLabel("Acquitter cet incident","Acknowledge this incident");confirm.textContent=healthLabel("Confirmer l’acquittement","Confirm acknowledgement");cancel.textContent=healthLabel("Annuler","Cancel");confirm.hidden=cancel.hidden=true;
            ack.addEventListener("click",()=>{ack.hidden=true;confirm.hidden=cancel.hidden=false;});cancel.addEventListener("click",()=>{ack.hidden=false;confirm.hidden=cancel.hidden=true;});
            confirm.addEventListener("click",async()=>{if(incidentBusy||!line.isConnected)return;incidentBusy=true;incidentSync();try{const result=await incidentRequest("acknowledge-incident",{incidentId:x.id,confirmedByUser:true});if(result.state!=="incident-acknowledged")throw Error("unavailable");incidentBusy=false;await readIncidents();}catch{incidentNote.textContent=healthLabel("Acquittement non confirmé, relis les incidents.","Acknowledgement not confirmed; read incidents again.");}finally{incidentBusy=false;incidentSync();}});
            line.append(" ",ack," ",confirm," ",cancel);
          }
          incidentRows.append(line);
        }
        incidentNote.textContent=r.total+" "+healthLabel("épisodes d’incidents · activation actuelle uniquement, acquitter ne résout pas un incident.","incident episodes · current activation only, acknowledgement does not resolve an incident.")+(r.truncated?" · "+healthLabel("100 affichés","100 shown"):"");
        for(const g of r.groups){if(!Object.hasOwn(diagnosticLabels,g.code)||!Number.isSafeInteger(g.episodes)||g.episodes<1)throw Error("unavailable");incidentNote.append(" · "+healthLabel(...diagnosticLabels[g.code])+": "+g.episodes);}
        if(exportJson){
          if(!Number.isSafeInteger(r.observedAtMs)||!Number.isSafeInteger(r.fromMs)||r.fromMs!==r.observedAtMs-days*86400000||typeof r.truncated!=="boolean")throw Error("unavailable");
          const exported={source:item.id,days,filter:filter??{},observedAtMs:r.observedAtMs,fromMs:r.fromMs,total:r.total,truncated:r.truncated,basis:r.basis,incidents:r.incidents.map(x=>({id:x.id,code:x.code,severity:x.severity,openedAtMs:x.openedAtMs,lastSeenMs:x.lastSeenMs,acknowledgedAtMs:x.acknowledgedAtMs,closedAtMs:x.closedAtMs,resolution:x.resolution,status:x.status,stale:x.stale,...(x.scope==="transfer"?{scope:"transfer"}:{}),...(Number.isSafeInteger(x.lastObservedCount)?{lastObservedCount:x.lastObservedCount}:{})})),groups:r.groups.map(g=>({code:g.code,episodes:g.episodes,open:g.open,acknowledgedOpen:g.acknowledgedOpen}))};
          const url=URL.createObjectURL(new Blob([JSON.stringify(exported,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="arrpilot-incidents-"+new Date(r.observedAtMs).toISOString().slice(0,10)+".json";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
        }

      }catch{incidentRows.replaceChildren();incidentNote.textContent=healthLabel("Incidents indisponibles.","Incidents unavailable.");}finally{incidentBusy=false;incidentSync();}
    }
    incidentRead.addEventListener("click",()=>void readIncidents());incidentExport.addEventListener("click",()=>void readIncidents(true));for(const select of [incidentDays,incidentCode,incidentSeverity,incidentState,incidentScope])select.addEventListener("change",()=>{incidentRows.replaceChildren();incidentNote.textContent="";});
    incidentPanel.append(incidentTitle,incidentDays,incidentCode,incidentSeverity,incidentState,incidentScope,incidentRead,incidentExport,incidentNote,incidentRows);

    const journal=document.createElement("button"),journalNext=document.createElement("button"),journalRows=document.createElement("ol"),journalStatus=document.createElement("p");
    const journalOperation=document.createElement("select"),journalDays=document.createElement("select"),operationLabel=document.createElement("label"),daysLabel=document.createElement("label"),journalStats=document.createElement("section");
    journalOperation.add(new Option("Toutes les opérations",""));journalOperation.add(new Option("Recherches ciblées","targeted-search"));journalOperation.add(new Option("Sélections de release","release-grab"));
    journalDays.add(new Option("Ne pas calculer",""));for(const days of [7,30,90,365,730])journalDays.add(new Option(days+" derniers jours",String(days)));
    operationLabel.append("Type d’opération "," ",journalOperation);daysLabel.append("Statistiques du journal "," ",journalDays);
    journalStats.setAttribute("aria-label","Synthèse des intentions enregistrées");
    journal.type=journalNext.type="button";
    journal.textContent="Consulter le journal des commandes";
    journalNext.textContent="Page suivante";journalNext.hidden=true;
    journalStatus.setAttribute("role","status");
    let next=null;
    const stateNames={"reserved":"Réservées","dispatching":"En cours d’envoi","accepted":"Acceptées par Arr","rejected":"Rejetées","outcome-unknown":"Résultat inconnu","cancelled-before-dispatch":"Annulées avant envoi"};
    const bindingNames={"unknown":"Activation inconnue","changed":"Activation modifiée","current-activation":"Activation actuelle"};
    function renderJournalSummary(data,chosenDays,chosenOperation){
      if(!data||data.scope!=="owned-source-intents-created-in-window"||data.days!==chosenDays||data.operation!==(chosenOperation||"all")||data.transfer!=="not-checked"||data.file!=="not-checked"||!Array.isArray(data.buckets)||data.buckets.length>91)return false;
      const validCount=n=>Number.isSafeInteger(n)&&n>=0;
      const validGroup=c=>c&&validCount(c.total)&&validCount(c.dispatchAdmitted)&&c.dispatchAdmitted<=c.total&&Object.keys(stateNames).every(k=>validCount(c.states?.[k]))&&Object.keys(bindingNames).every(k=>validCount(c.sourceBindings?.[k]))&&Object.keys(stateNames).reduce((a,k)=>a+c.states[k],0)===c.total&&Object.keys(bindingNames).reduce((a,k)=>a+c.sourceBindings[k],0)===c.total;
      if(!validGroup(data)||!data.buckets.every(validGroup)||data.buckets.reduce((a,b)=>a+b.total,0)!==data.total||data.buckets.some(b=>typeof b.period!=="string"||!/^[0-9]{4}-[0-9]{2}(?:-[0-9]{2})?$/.test(b.period))||!Number.isFinite(Date.parse(data.from))||!Number.isFinite(Date.parse(data.through)))return false;
      const heading=document.createElement("h4"),intro=document.createElement("p"),countLine=document.createElement("p"),stateLine=document.createElement("p"),bindingLine=document.createElement("p");
      heading.textContent="Synthèse des intentions enregistrées";
      intro.textContent="Fenêtre UTC : "+data.from.slice(0,10)+" au "+data.through.slice(0,10)+". Intention créée dans la fenêtre, état actuel du journal. Pas un historique reconstitué ni un taux de réussite des téléchargements.";
      countLine.textContent=data.total+" intentions · "+data.dispatchAdmitted+" admissions d’envoi (pas une preuve de transport).";
      stateLine.textContent=Object.entries(stateNames).map(([k,v])=>v+" : "+data.states[k]).join(" · ");
      bindingLine.textContent=Object.entries(bindingNames).map(([k,v])=>v+" : "+data.sourceBindings[k]).join(" · ");
      const trend=document.createElement("details"),trendHeading=document.createElement("summary"),trendRows=document.createElement("ul");
      trendHeading.textContent=data.grouping==="day"?"Intentions par jour UTC":"Intentions par mois UTC";
      for(const b of data.buckets){const li=document.createElement("li");li.textContent=b.period+" : "+b.total+" intentions · "+b.dispatchAdmitted+" admissions d’envoi · "+b.states.accepted+" acceptées · "+b.states.rejected+" rejetées · "+b.states["outcome-unknown"]+" inconnues";trendRows.append(li);}
      if(!data.buckets.length){const li=document.createElement("li");li.textContent="Aucune intention enregistrée dans cette fenêtre.";trendRows.append(li);}
      trend.append(trendHeading,trendRows);
      journalStats.append(heading,intro,countLine,stateLine,bindingLine,trend);
      return true;
    }
    function resetJournal(){next=null;journalNext.hidden=true;journalRows.replaceChildren();journalStats.replaceChildren();journalStatus.textContent="";}
    async function showJournal(after) {
      const chosenOperation=journalOperation.value,chosenDays=journalDays.value?Number(journalDays.value):undefined;
      journal.disabled=journalNext.disabled=journalOperation.disabled=journalDays.disabled=true;journalNext.hidden=true;next=null;
      journalRows.replaceChildren();journalStats.replaceChildren();journalStatus.textContent="Lecture du journal…";
      try {
        const response=await activeSourceRequest("journal",item.id,undefined,after,undefined,{operation:chosenOperation,summaryDays:chosenDays});
        if(response.state!=="journal"||(chosenDays!==undefined?!renderJournalSummary(response.summary,chosenDays,chosenOperation):response.summary!==undefined)){journalStatus.textContent="Journal indisponible ou autorisation retirée.";return;}
        journalStatus.textContent=response.receipts.length===0?"Aucune commande enregistrée.":"État des commandes uniquement : transfert et fichier non vérifiés.";
        const labels={"reserved":"Réservée","dispatching":"En cours d’envoi","accepted":"Acceptée par Arr","rejected":"Rejetée","outcome-unknown":"Résultat inconnu","cancelled-before-dispatch":"Annulée avant envoi"};
        for(const receipt of response.receipts){
          const li=document.createElement("li"),target=receipt.target;
          const media=target.kind==="film"?"Film "+target.movieId:"Série "+target.seriesId+" S"+target.seasonNumber+" E"+target.episodeNumber;
          const summaryLine=document.createElement("p");
          summaryLine.textContent=new Date(receipt.createdAt).toLocaleString("fr-FR")+" · "+media+" · "+labels[receipt.state]+" · "+(receipt.operation==="release-grab"?"Sélection de release":"Recherche ciblée")+" · "+(receipt.channel==="web"?"Web":receipt.channel==="scheduler"?"Planificateur":"MCP");
          const details=document.createElement("details"),summary=document.createElement("summary"),identity=document.createElement("p"),events=document.createElement("ol");
          summary.textContent="Détails et preuves du journal";
          identity.textContent="Référence : "+receipt.operationId+(receipt.nativeCommandId===null?"":" · Commande Arr : "+receipt.nativeCommandId)+(receipt.batch?" · Lot : "+receipt.batch.reference+" ("+receipt.batch.position+"/"+receipt.batch.size+")":"");
          for(const event of receipt.events){const line=document.createElement("li");line.textContent=new Date(event.observedAt).toLocaleString("fr-FR")+" · "+labels[event.state]+" · "+event.origin+" · "+event.reason;events.append(line);}
          const observed=document.createElement("p"),observeButton=document.createElement("button"),reconcileButton=document.createElement("button");
          const french=fixtureLocale()==="fr", phrase=(fr,en)=>french?fr:en, terminal=["completed","failed","aborted","cancelled"];
          reconcileButton.type="button";reconcileButton.hidden=true;
          reconcileButton.textContent=phrase("Rapprocher le reçu (preuve terminale)","Reconcile receipt (terminal evidence)");
          const reconciledText=r=>phrase("Commande rapprochée sur preuve native terminale : ","Command reconciled using terminal native evidence: ")+r.status+phrase(" · Aucun transfert ni fichier vérifié. Délai de 24 h et nouveau contrôle avant toute recherche."," · Transfer and file not verified. 24-hour cooldown and fresh checks before any new search.");
          if(receipt.reconciliation)observed.textContent=reconciledText(receipt.reconciliation);
          observed.setAttribute("role","status");
          observeButton.type="button";const grabReceipt=receipt.operation==="release-grab";observeButton.textContent=grabReceipt?phrase("Consulter l’historique de la cible","Observe target history"):"Vérifier l’état de la commande Arr";
          const possible=receipt.sourceBinding==="current-activation"&&(grabReceipt?(["accepted","outcome-unknown"].includes(receipt.state)&&receipt.dispatchAdmittedAt!==null):receipt.operation==="targeted-search"&&receipt.state==="accepted");
          observeButton.hidden=!possible;
          if(receipt.reconciliation)observeButton.hidden=true;
          if(!possible){observed.textContent=receipt.sourceBinding==="changed"?"Activation de la source modifiée : preuve native non vérifiée.":receipt.sourceBinding!=="current-activation"?"Lien avec l’activation non établi.":"Pas de recherche native acceptée à vérifier.";}
          observeButton.addEventListener("click",async()=>{
            observeButton.disabled=true;observed.textContent="Vérification en cours…";
            try{
              const observation=await activeSourceRequest("command-status",item.id,undefined,undefined,receipt.operationId);
              const states={queued:"En attente",started:"Démarrée",completed:"Terminée",failed:"Échec",aborted:"Interrompue",cancelled:"Annulée",orphaned:"Orpheline"};
              if(observation.state==="release-history-context"&&grabReceipt&&observation.operationId===receipt.operationId&&observation.source===item.id&&observation.receiptCorrelation==="not-established"&&observation.identity==="current-activation-target-only"&&observation.receiptState===receipt.state&&observation.timeToleranceSeconds===120&&observation.transfer==="not-checked"&&observation.file==="not-checked"){
                const h=observation.history;
                const counts=[h.totalRecords,h.examined,h.grabRecordedInWindow,h.importRecordedInWindow,h.failureRecordedInWindow,h.otherEventsInWindow,h.beforeWindow,h.timeUnverified];
                if(counts.some(v=>!Number.isSafeInteger(v)||v<0)||h.examined>25||h.totalRecords<h.examined||h.grabRecordedInWindow+h.importRecordedInWindow+h.failureRecordedInWindow+h.otherEventsInWindow+h.beforeWindow+h.timeUnverified!==h.examined||!Number.isFinite(Date.parse(observation.windowStart))||Date.parse(observation.windowStart)!==Date.parse(receipt.dispatchAdmittedAt)-120000||h.examined!==Math.min(25,h.totalRecords)||h.coverage!==(h.totalRecords>25?"partial-first-page":"complete-first-page"))throw Error("history context invalid");
                observed.textContent=phrase("Historique de la cible uniquement (aucun lien établi avec ce reçu) : ","Target history only (no link to this receipt established): ")+h.examined+"/"+h.totalRecords+phrase(" lignes, depuis "," rows, from ")+new Date(observation.windowStart).toLocaleString("fr-FR")+" · "+h.grabRecordedInWindow+phrase(" grabs enregistrés, "," grabs recorded, ")+h.importRecordedInWindow+phrase(" imports enregistrés, "," imports recorded, ")+h.failureRecordedInWindow+phrase(" échecs enregistrés, "," failures recorded, ")+h.otherEventsInWindow+phrase(" autres événements, "," other events, ")+h.beforeWindow+phrase(" antérieurs, "," earlier, ")+h.timeUnverified+phrase(" dates non vérifiées."," times unverified.")+(h.coverage==="partial-first-page"?phrase(" Autres pages non vérifiées."," Other pages not checked."):"")+phrase(" Le reçu ne prouve ni transfert ni fichier ; ne relance pas une demande incertaine."," The receipt proves neither transfer nor file; do not retry an uncertain request.");
                if(observation.releaseEvidence?.state==="observed"){
                  const e=observation.releaseEvidence, values=[e.examinedGrabEvents,e.torrentMatches,e.referenceMatches,e.conflicting,e.unverifiable,e.nonmatching];
                  if(e.basis!=="reported-result-not-receipt-correlation"||values.some(v=>!Number.isSafeInteger(v)||v<0||v>25)||e.examinedGrabEvents!==h.grabRecordedInWindow||e.torrentMatches+e.referenceMatches+e.conflicting+e.unverifiable+e.nonmatching!==e.examinedGrabEvents)throw Error("evidence context invalid");
                  observed.append(" ",phrase("Identité du résultat signalé sur cette page : ","Reported result identity on this page: ")+e.torrentMatches+phrase(" empreintes torrent, "," torrent hashes, ")+e.referenceMatches+phrase(" références, "," references, ")+e.conflicting+phrase(" contradictions, "," conflicts, ")+e.unverifiable+phrase(" non vérifiables, "," unverifiable, ")+e.nonmatching+phrase(" sans correspondance. Aucun lien causal établi avec le reçu."," nonmatching. No causal link to the receipt established."));
                }else if(observation.releaseEvidence?.state==="unavailable")observed.append(" ",phrase("Empreinte du résultat non disponible.","Result fingerprint unavailable."));
                const cycle=observation.lifecycle;
                if(cycle?.state==="observed"){
                  const q=cycle.queue, r=cycle.history, e=observation.releaseEvidence;
                  const numbers=[r.examined,r.grabs,r.imports,r.failures,r.other,r.datesUnverified];
                  const queueNames={queued:["En attente","Queued"],delayed:["Retardé","Delayed"],downloading:["Téléchargement","Downloading"],paused:["En pause","Paused"],"import-blocked":["Import bloqué","Import blocked"],"import-pending":["Import en attente","Import pending"],importing:["Import en cours","Importing"],"import-reported":["Import signalé","Import reported"],"transfer-reported-complete":["Transfert déclaré terminé","Transfer reported complete"],"failure-pending":["Échec en attente","Failure pending"],failure:["Échec","Failure"],ignored:["Ignoré","Ignored"],"client-unavailable":["Client indisponible","Client unavailable"],warning:["Avertissement","Warning"],fallback:["Repli","Fallback"],unknown:["Inconnu","Unknown"]};
                  const fileNames={"none-declared":["Aucun fichier déclaré","No file declared"],"native-record-verified":["Enregistrement du fichier natif vérifié","Native file record verified"],shared:["Fichier partagé","Shared file"],unverified:["Fichier natif non vérifié","Native file unverified"]};
                  const queueUncertain={"unverified":["File non vérifiée","Queue unverified"],"partial-first-page":["File partielle","Partial queue"],"not-observed":["Non observé dans la file complète ; résultat inconnu","Not seen in complete queue; outcome unknown"],"ambiguous":["File ambiguë","Ambiguous queue"]};
                  if(cycle.basis!=="reported-transfer-and-target-not-receipt"||cycle.diskFileVerified!==false||e?.state!=="observed"||e.torrentMatches+e.referenceMatches!==1||e.conflicting||e.unverifiable||h.coverage!=="complete-first-page"||h.timeUnverified||r.state!=="observed"||numbers.some(v=>!Number.isSafeInteger(v)||v<0||v>25)||!Number.isSafeInteger(r.totalRecords)||r.totalRecords<0||r.examined!==Math.min(25,r.totalRecords)||r.grabs!==1||r.examined!==r.grabs+r.imports+r.failures+r.other+r.datesUnverified||r.coverage!==(r.totalRecords>25?"partial-first-page":"complete-first-page")||!Number.isFinite(Date.parse(r.observedAt))||!Object.hasOwn(fileNames,cycle.targetFile)||!(q.state==="observed"||Object.hasOwn(queueUncertain,q.state)))throw Error("lifecycle context invalid");
                  if(q.state!=="unverified"&&!Number.isFinite(Date.parse(q.observedAt)))throw Error("queue context invalid");
                  if(q.state==="observed"&&(!Object.hasOwn(queueNames,q.reportedState)||(q.progress!==null&&(!Number.isInteger(q.progress)||q.progress<0||q.progress>100))))throw Error("queue state invalid");
                  const qText=q.state==="observed"?phrase(...queueNames[q.reportedState])+(q.progress===null?"":" · "+q.progress+" %"):phrase(...queueUncertain[q.state]);
                  observed.append(" ",phrase("Transfert signalé (sans attribution au reçu) : ","Reported transfer (not attributed to receipt): ")+qText+". "+phrase("Historique associé : ","Related history: ")+r.examined+"/"+r.totalRecords+phrase(" événements, "," events, ")+r.imports+phrase(" imports signalés, "," reported imports, ")+r.failures+phrase(" échecs signalés, "," reported failures, ")+r.datesUnverified+phrase(" dates non vérifiées. "," times unverified. ")+phrase(...fileNames[cycle.targetFile])+phrase(" pour la cible uniquement. Présence sur disque non vérifiée."," for the target only. Disk presence not verified."));
                }else if(cycle?.state==="unverified")observed.append(" ",phrase("Cycle du transfert non vérifié.","Transfer lifecycle unverified."));
                reconcileButton.hidden=true;
                return;
              }
              observed.textContent=observation.state==="observed"?"État Arr : "+states[observation.status]+" · observé le "+new Date(observation.observedAt).toLocaleString("fr-FR")+" · transfert et fichier non vérifiés.":"État natif non vérifié.";
              reconcileButton.hidden=!(item.state==="active-targeted-search"&&!receipt.reconciliation&&observation.state==="observed"&&terminal.includes(observation.status));
              if(!reconcileButton.hidden)observed.append(" ",phrase("Le rapprochement conserve le reçu et ne lance aucune recherche.","Reconciliation preserves the receipt and starts no search."));

            }catch{observed.textContent="État natif non vérifié.";}finally{observeButton.disabled=false;}
          });
          reconcileButton.addEventListener("click",async()=>{
            reconcileButton.disabled=observeButton.disabled=true;
            reconcileButton.hidden=true;
            observed.textContent=phrase("Nouvelle vérification et rapprochement…","Rechecking and reconciling…");
            try{
              const response=await activeSourceRequest("command-reconcile",item.id,undefined,undefined,receipt.operationId);
              if(response.state==="reconciled"&&response.receipt?.operationId===receipt.operationId&&response.receipt?.sourceId===item.id&&response.receipt?.reconciliation&&terminal.includes(response.receipt.reconciliation.status)){
                observed.textContent=reconciledText(response.receipt.reconciliation);
                observeButton.hidden=true;
              }else observed.textContent=phrase("Rapprochement non confirmé ; relire le journal.","Reconciliation not confirmed; reread the journal.");
            }catch{observed.textContent=phrase("Rapprochement non confirmé ; relire le journal.","Reconciliation not confirmed; reread the journal.");}
            finally{reconcileButton.disabled=observeButton.disabled=false;}
          });
          details.append(summary,identity,events,observeButton,reconcileButton,observed);li.append(summaryLine,details);journalRows.append(li);
        }
        next=response.next;journalNext.hidden=next===null;
      } catch {journalStatus.textContent="Journal indisponible.";}
      finally {journal.disabled=journalNext.disabled=journalOperation.disabled=journalDays.disabled=false;}
    }
    journalOperation.addEventListener("change",resetJournal);journalDays.addEventListener("change",resetJournal);
    journal.addEventListener("click",()=>showJournal(undefined));
    journalNext.addEventListener("click",()=>{if(next) return showJournal(next);});
    const disable=document.createElement("button");
    disable.type="button";disable.textContent="Désactiver (retour au brouillon)";
    disable.addEventListener("click",async()=>{
      button.disabled=true;disable.disabled=true;clearReview();
      try {
        const response=await activeSourceRequest("disable",item.id);
        if(response.state==="disabled"){await load();return;}
        output.textContent="Désactivation refusée.";
      } catch {output.textContent="Désactivation non confirmée.";}
      finally {button.disabled=false;disable.disabled=false;}
    });
    const accessPanel=document.createElement("section"),accessPrepare=document.createElement("button"),accessConfirm=document.createElement("button"),accessCancel=document.createElement("button"),accessNote=document.createElement("p");
    const enableTargeted=item.state!=="active-targeted-search";
    accessPrepare.type=accessConfirm.type=accessCancel.type="button";
    accessPrepare.textContent=enableTargeted?"Autoriser les recherches ciblées":"Retirer l’autorisation des recherches ciblées";
    accessConfirm.textContent=enableTargeted?"Confirmer l’autorisation de recherches ciblées":"Confirmer le retrait";
    accessCancel.textContent="Annuler";accessConfirm.hidden=accessCancel.hidden=true;
    accessNote.setAttribute("role","status");let accessProof=null,accessDeadline=0;
    function clearAccess(){accessProof=null;accessConfirm.hidden=accessCancel.hidden=true;}
    accessCancel.addEventListener("click",()=>{clearAccess();accessNote.textContent="Action annulée.";});
    accessPrepare.addEventListener("click",async()=>{
      clearAccess();accessPrepare.disabled=true;
      try{
        const r=await activeSourceRequest("targeted-access-prepare",item.id,undefined,undefined,undefined,undefined,enableTargeted);
        if(r.state!=="targeted-access-preview"||r.enable!==enableTargeted||typeof r.proof!=="string"||r.expiresInMs!==120000){accessNote.textContent="Autorisation indisponible.";return;}
        accessProof=r.proof;accessDeadline=performance.now()+r.expiresInMs;
        accessNote.textContent=enableTargeted?"Cette autorisation locale permettra de lancer des recherches ciblées après confirmation distincte. Arr peut ensuite télécharger selon ses propres profils. Elle ne lance rien maintenant.":"Retire le droit de nouvelles recherches ciblées. N’annule pas une commande déjà envoyée ni un téléchargement en cours.";
        accessConfirm.hidden=accessCancel.hidden=false;
      }catch{accessNote.textContent="Autorisation indisponible.";}finally{accessPrepare.disabled=false;}
    });
    accessConfirm.addEventListener("click",async()=>{
      if(!accessProof||performance.now()>=accessDeadline){clearAccess();accessNote.textContent="Préparation expirée, recommence.";return;}
      const proof=accessProof;clearAccess();accessPrepare.disabled=true;clearReview();
      try{
        const r=await activeSourceRequest("targeted-access-confirm",item.id,proof,undefined,undefined,undefined,enableTargeted);
        if(r.state==="targeted-access-changed"&&r.enabled===enableTargeted){await load();return;}
        accessNote.textContent="Autorisation modifiée ailleurs ou refusée. Recharge la page.";
      }catch{accessNote.textContent="Changement non confirmé. Recharge la page.";}finally{accessPrepare.disabled=false;}
    });
    accessPanel.append(accessPrepare,accessConfirm,accessCancel,accessNote);
    const sourceWidgets=document.createElement("div");sourceWidgets.setAttribute("role","group");sourceWidgets.setAttribute("aria-label",healthLabel("Widgets de cette source","Widgets for this source"));
    dashboard.register(sourceWidgets,{"source-health":healthPanel,downloads:downloadPanel,"library-statistics":libraryStatsPanel,"library-growth":growthPanel,taste:tastePanel,lists:personalListsPanel,watch:watchPanel,diagnostics:diagnosticsPanel,reports:reportPanel,incidents:incidentPanel});
    row.append(label,button,disable,output,accessPanel,sourceWidgets,operationLabel,daysLabel,journal,journalStatus,journalStats,journalRows,journalNext);
    if(item.kind==="sonarr")row.append(makeActiveSeasonCalendarPanel(item));
    if(item.kind==="radarr"||item.kind==="sonarr")attachMediaAdditionAccess(row,item);
    if(item.kind==="sonarr"||item.kind==="radarr")attachMediaAdditionAccess(row,item,true);
    if(item.kind==="sonarr"){attachSeriesPolicyAccess(row,item);attachSeasonPolicyAccess(row,item);}
    const clearReview=attachActiveReviewPanels(row,item);rows.append(row);
  }
  if(result.truncated){const notice=document.createElement("li");notice.textContent="Les 100 premières sources actives sont affichées.";rows.append(notice);}
}
async function load() {
  activeMovieBatch?.invalidate();activeMovieBatch=null;activeMovieMonitoringBatch?.invalidate();activeMovieMonitoringBatch=null;activeEpisodeMonitoringBatch?.invalidate();activeEpisodeMonitoringBatch=null;
  mixedQueue?.clear();
  mixedQueue = undefined;
  mixedAgenda?.clear();
  activeMixedAgenda?.clear();activeMixedAgenda=undefined;
  mixedAgenda = undefined;
  const accountSection = document.querySelector("#private-mcp-account");
  const accountInput = accountSection.querySelector("input");
  accountSection.hidden = true;
  accountInput.value = "";
  additionBatch?.invalidate();
  disposableTitleBatch?.invalidate();
  additionBatch = undefined;
  disposableTitleBatch = undefined;
  batchHost.replaceChildren();
  batchHost.hidden = true;
  privateReadGroupHost.replaceChildren();
  const result = await fetch("${localArrDraftApiPath}", { cache: "no-store" });
  if (!result.ok) throw new Error("unavailable");
  const payload = await result.json();
  csrf = payload.csrf;
  if(payload.activeConnectionsAvailable) {
    document.querySelector("#sources-heading").textContent="Sources enregistrées";
    document.querySelector("#source-mode-note").textContent="Activation locale sur confirmation, en lecture seule. La clé reste chiffrée ; les droits d’écriture ne sont pas accordés.";
  }
  document.querySelector("#probe-section").hidden = !payload.probeAvailable;
  canSave = payload.canSaveDemoDefaults;
  localDrafts = payload.items;
  if (payload.privateSourceSetup === true && typeof payload.localMcpAccount === "string" &&
      /^[A-Za-z0-9_-]{1,128}$/.test(payload.localMcpAccount)) {
    accountInput.value = payload.localMcpAccount;
    accountSection.hidden = false;
  }
  if (payload.disposableTitleDiscoveryAvailable) disposableTitleBatch = makeFixtureAdditionBatch(true, payload.seriesBatchRehearsalAvailable === true);
  else if (payload.fixtureAdditionBatchAvailable) additionBatch = makeFixtureAdditionBatch();
  updateTargets();
  document.querySelector("#command-gate-review")?.remove();
  document.querySelector("#system-health-summary")?.remove();
  document.querySelector("#dashboard-layout-preferences")?.remove();
  rows.replaceChildren();
  privateReadGroupHost.replaceChildren();
  const privateReadGroup = payload.privateReadAvailable &&
    payload.items.filter((item) => item.baseUrl && item.hasApiKey).length >= 2
      ? makePrivateReadGroup()
      : null;
  if (privateReadGroup) privateReadGroupHost.append(privateReadGroup.section);
  const readyDrafts = payload.items.filter((item) => item.baseUrl && item.hasApiKey);
  if (payload.privateReadAvailable && readyDrafts.length >= 2) {
    mixedQueue = makePrivateQueuePairPanel(readyDrafts, privateReadGroup);
    privateReadGroupHost.append(mixedQueue.section);
  }
  if (payload.privateReadAvailable &&
      readyDrafts.some((item) => item.kind === "sonarr") &&
      readyDrafts.some((item) => item.kind === "radarr")) {
    mixedAgenda = makePrivateMixedAgenda(readyDrafts);
    privateReadGroupHost.append(mixedAgenda.section);
  }
  for (const item of payload.items) {
    const row = document.createElement("li");
    const kind = item.kind === "sonarr" ? "Sonarr" : "Radarr";
    row.textContent = item.name + " · " + kind + " · Brouillon" +
      (item.baseUrl ? " · " + item.baseUrl : "") +
      (item.hasApiKey ? " · Clé enregistrée" : "") +
      (item.demoDefaults ? " · Réglages de démo : " + item.demoDefaults.profile.name +
        " · " + item.demoDefaults.folder.path : "");
    if (payload.privateSourceSetup) {
      const identifier = document.createElement("p");
      const code = document.createElement("code");
      code.textContent = item.id;
      identifier.append("Identifiant du brouillon : ", code);
      row.append(identifier);
      if (item.baseUrl && item.hasApiKey) attachApprovalStarter(row, item);
    }
    const nextVerification = appendDraftNextStep(row, item, payload);
    if (item.id === payload.fixtureDraftPreviewId) {
      attachFixtureLibraryPreview(row);
      if (payload.fixtureDraftPublicationAvailable) attachFixturePublication(row);
    } else if (payload.fixtureDraftMemberIds?.includes(item.id)) {
      const fixturePath = "${localArrDraftApiPath}/" + encodeURIComponent(item.id);
      attachFixtureLibraryPreview(row, fixturePath + "/library-preview");
      attachFixturePublication(row, fixturePath + "/library-publication");
      if (payload.fixtureReferenceMemberIds?.includes(item.id))
        attachFixtureReferences(row, fixturePath, payload.fixtureAdditionMemberIds?.includes(item.id));
    }
    if (payload.canCheckDemoReadiness) {
      const controls = document.createElement("div");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Vérifier la préparation";
      button.setAttribute("aria-label", "Vérifier la préparation : " + item.name);
      const output = document.createElement("p");
      output.setAttribute("role", "status");
      output.textContent = item.demoDefaults
        ? "Réglages de démonstration à vérifier."
        : "Aucun réglage de démonstration enregistré.";
      button.addEventListener("click", () => checkReadiness(item, button, output, nextVerification));
      controls.append(button, output);
      row.append(controls);
    }
    if (payload.canSaveDemoDefaults && item.baseUrl && item.hasApiKey) {
      const guide = document.createElement("button");
      guide.type = "button";
      guide.className = "guide-defaults";
      guide.disabled = fixtureBusy;
      guide.textContent = "Préparer les réglages";
      guide.setAttribute("aria-label", "Préparer les réglages : " + item.name);
      guide.addEventListener("click", () => selectGuide(item.id));
      row.append(guide);
    }
    if (payload.privateReadAvailable && item.baseUrl && item.hasApiKey) {
      attachPrivateRead(row, item, privateReadGroup);
      if (item.kind === "sonarr") attachPrivateSonarrCalendar(row, item);
    }
    if (payload.privateAdditionAvailable && item.baseUrl && item.hasApiKey)
      attachFixtureReferences(row, "${privateArrDraftAdditionPath}", true, item, payload.disposableTitleDiscoveryAvailable, payload.filmRehearsalAvailable === true);
    if (payload.activeConnectionsAvailable && item.baseUrl && item.hasApiKey) attachActiveActivation(row,item);
    if (payload.canRename) attachDraftEdit(row, item);
    if (payload.canChangeAddress) attachDraftEdit(row, item, true);
    if (payload.canAddKey && item.baseUrl && !item.hasApiKey) attachDraftKey(row, item);
    rows.append(row);
  }
  if (payload.activeConnectionsAvailable) await renderActiveSources().catch(()=>{const notice=document.createElement("li");notice.textContent="Sources actives indisponibles. Recharge la page.";rows.append(notice);});
  privateReadGroup?.sync();
  accessSection.hidden = !payload.fixtureObserverAccessAvailable;
  if (!accessSection.hidden) {
    await loadAccess().catch(() => {
      accessRows.replaceChildren();
      accessStatus.textContent = "Les droits de démonstration ne sont pas disponibles.";
    });
  }
  summary.textContent = payload.truncated
    ? "Les 100 premiers brouillons sont affichés."
    : payload.items.length === 0 ? "Aucun brouillon." : "";
}
load().then(() => { submit.disabled = false; }).catch(() => {
  status.textContent = "Les brouillons ne sont pas disponibles pour cette session.";
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!csrf || submit.disabled) return;
  submit.disabled = true;
  status.textContent = "";
  try {
    const result = await fetch("${localArrDraftApiPath}", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({
        kind: kindField.value,
        name: document.querySelector("#name").value,
        baseUrl: document.querySelector("#base-url").value,
        apiKey: key.value,
      }),
    });
    if (!result.ok) {
      status.textContent = result.status === 400
        ? "Vérifie le nom, l’adresse et la clé."
        : "Enregistrement refusé. Recharge la page avant de réessayer.";
      return;
    }
    form.reset();
    if (!guidedDraftId) resetFixtureSelection();
    status.textContent = "Brouillon enregistré.";
    await load().catch(() => {
      status.textContent = "Brouillon enregistré. Recharge la page pour actualiser la liste.";
    });
  } catch {
    status.textContent = "Enregistrement non confirmé. Recharge la liste avant de réessayer.";
  } finally {
    key.value = "";
    submit.disabled = false;
  }
});
probe.addEventListener("click", async () => {
  if (!csrf || probe.disabled) return;
  const kind = guidedDraft()?.kind ?? kindField.value;
  const revision = fixtureRevision;
  const label = kind === "radarr" ? "Radarr" : "Sonarr";
  fixtureBusy = true;
  clearReferences();
  updateButtons();
  probeStatus.textContent = "Vérification de la connexion de test…";
  try {
    const result = await fetch("${localArrDraftProbePath}", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({ kind }),
    });
    if (!result.ok) throw new Error("unavailable");
    const payload = await result.json();
    if (fixtureRevision !== revision || (guidedDraftId && !guidedDraft())) return;
    if (payload.state === "reachable" && payload.references) {
      populate(profileField, payload.references.profiles, "Choisir un profil", "name");
      populate(folderField, payload.references.folders, "Choisir un dossier", "path");
      referencesKind = kind;
      defaults.hidden = false;
      updateTargets();
      if (!payload.references.profiles.length || !payload.references.folders.length) {
        defaultsStatus.textContent = "Le banc de test ne fournit pas tous les réglages nécessaires.";
      }
    }
    probeStatus.textContent = payload.state === "reachable"
      ? "Connexion de test " + label + " réussie (version fictive " + payload.version + ")."
      : "Connexion de test " + label + " indisponible.";
  } catch {
    if (fixtureRevision === revision) probeStatus.textContent = "Le test de connexion est indisponible.";
  } finally {
    fixtureBusy = false;
    updateButtons();
  }
});

async function confirmDefaults(saving) {
  const kind = referencesKind;
  const profileId = Number(profileField.value);
  const folderId = Number(folderField.value);
  const draftId = draftTarget.value;
  const button = saving ? save : preview;
  const revision = fixtureRevision;
  if (!csrf || !kind || !profileId || !folderId || button.disabled ||
      (guidedDraftId && (!guidedDraft() || draftId !== guidedDraftId))) return;
  fixtureBusy = true;
  updateButtons();
  try {
    const response = await fetch("${localArrDraftProbePath}", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({ kind, profileId, folderId, ...(saving ? { draftId } : {}) }),
    });
    if (referencesKind !== kind || fixtureRevision !== revision) return;
    if (!response.ok) {
      const problem = await response.json().catch(() => null);
      defaultsStatus.textContent = referenceMessage(problem?.state) ||
        (problem?.state === "draft-unavailable"
          ? "Ce brouillon n’est plus disponible pour les réglages de démonstration."
          : "Impossible de vérifier les réglages de démonstration.");
      return;
    }
    const result = await response.json();
    if (referencesKind !== kind || fixtureRevision !== revision) return;
    if (saving) {
      defaultsStatus.textContent = "Réglages de démonstration enregistrés sur le brouillon.";
      await load().catch(() => {
        defaultsStatus.textContent = "Réglages enregistrés. Recharge la page pour actualiser la liste.";
      });
    } else {
      defaultsStatus.textContent = "Aperçu : " + result.profile.name + " · " +
        result.folder.path + ". Aucun réglage enregistré.";
    }
  } catch {
    if (referencesKind === kind && fixtureRevision === revision) defaultsStatus.textContent =
      "Résultat non confirmé. Recharge la liste avant de réessayer.";
  } finally {
    fixtureBusy = false;
    updateButtons();
  }
}
preview.addEventListener("click", () => confirmDefaults(false));
save.addEventListener("click", () => confirmDefaults(true));

`;

const style = `
:root { color-scheme: light dark; font: 16px system-ui, sans-serif; }
main { width: min(42rem, calc(100% - 2rem)); margin: 2rem auto; }
label, input, select { display: block; }
input, select { box-sizing: border-box; width: 100%; margin: .25rem 0 1rem; }
input, select, button { font: inherit; padding: .5rem; }
[hidden] { display: none !important; }
.fixture-destination input[type="checkbox"] { width: auto; display: inline-block; margin: .25rem; }
li { overflow-wrap: anywhere; margin: .4rem 0; }
.draft-next-step { margin: .4rem 0; }
.fixture-destination { min-inline-size: 0; margin: .5rem 0; }
`;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64");

export const localArrDraftPagePolicy =
  "default-src 'none'; script-src 'sha256-" +
  hash(script) +
  "'; style-src 'sha256-" +
  hash(style) +
  "'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";

export const localArrDraftPage = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Configurer une instance · ArrPilot</title><style>${style}</style></head>
<body><main><p><a href="/">Retour à la médiathèque</a></p>
<h1>Configurer une instance</h1>
<p>Le brouillon est enregistré localement. Aucune connexion ni activation n’est effectuée.</p>
<form>
<label for="kind">Type</label><select id="kind"><option value="sonarr">Sonarr</option><option value="radarr">Radarr</option></select>
<label for="name">Nom</label><input id="name" maxlength="120" required>
<label for="base-url">Adresse de base (facultative)</label><input id="base-url" type="url" maxlength="2048">
<label for="api-key">Clé API (facultative)</label><input id="api-key" type="password" maxlength="256" autocomplete="off">
<button type="submit" disabled>Enregistrer le brouillon</button>
<p id="status" role="status" aria-live="polite"></p>
</form>
<section id="probe-section" hidden>
<h2>Connexion de démonstration</h2>
<p id="guided-draft" role="status" hidden></p>
<button type="button" id="cancel-guide" hidden>Quitter ce brouillon</button>
<p>Le test utilise le type du brouillon choisi, sinon le type du formulaire. L’adresse et la clé du brouillon ne sont jamais envoyées au banc de test.</p>
<button type="button" id="probe">Tester la connexion de démonstration</button>
<p id="probe-status" role="status" aria-live="polite"></p>
<div id="default-references" hidden>
<h3>Réglages de démonstration</h3>
<p>Ces options proviennent du serveur de test. L’aperçu n’est pas enregistré.</p>
<label for="default-profile">Profil de qualité de test</label><select id="default-profile"></select>
<label for="default-folder">Dossier racine de test</label><select id="default-folder"></select>
<button type="button" id="preview-defaults" disabled>Vérifier ces réglages</button>
<div id="save-section" hidden>
<label for="defaults-target">Brouillon de destination</label><select id="defaults-target"></select>
<button type="button" id="save-defaults" disabled>Enregistrer les réglages de démonstration</button>
</div>
<p id="defaults-status" role="status" aria-live="polite"></p>
</div>
</section>
<section id="private-mcp-account" hidden>
<h2>Préparer l’essai MCP local</h2>
<label for="private-mcp-account-id">Identifiant de ton compte pour le MCP local</label>
<input id="private-mcp-account-id" type="text" readonly autocomplete="off">
<p>Copie cet identifiant dans l’option <code>--account</code> du kit. Il ne donne aucun accès sans la connexion à deux facteurs et l’accord par source.</p>
</section>
<h2 id="sources-heading">Brouillons enregistrés</h2>
<p id="source-mode-note">L’activation est indisponible dans cette démo. Elle nécessitera de valider la connexion et les réglages sur l’instance réelle.</p>
<p id="summary"></p><p id="rename-status" role="status" tabindex="-1"></p><ul id="draft-rows"></ul>
<section id="fixture-addition-batch" hidden></section>
<section id="observer-access" hidden>
<h2>Accès de l’observateur de démonstration</h2>
<p>Ces droits sont en lecture seule et ne concernent que les sources fictives de cette session.</p>
<p id="access-status" role="status" tabindex="-1"></p>
<ul id="access-rows" aria-label="Sources de démonstration"></ul>
</section>
</main><script>${script}</script></body></html>`;

/** Same trusted client and CSP, with copy that describes the packaged mode. */
export const privateSourceSetupPage = localArrDraftPage.replace(
  "L’activation est indisponible dans cette démo. Elle nécessitera de valider la connexion et les réglages sur l’instance réelle.",
  "Cette étape ne fait que préparer les sources. Elles restent désactivées et leurs clés ne sont jamais affichées. Seule une approbation locale séparée permet de demander une lecture privée.",
);
