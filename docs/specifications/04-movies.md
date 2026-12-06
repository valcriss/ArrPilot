# 04 — Recherche et gestion des films

<a id="mov-001"></a>

**MOV-001 — Catalogue.** Rechercher par titre français/original/partiel, année, IMDb ou TMDB, variantes et plusieurs films ; une description indirecte peut être interprétée par l'assistant puis résolue via le catalogue. Source : recherche Radarr (`movie/lookup` et variantes supportées), sans clé TMDB supplémentaire obligatoire. Les métadonnées locales sont utilisées si disponibles. Ne pas confondre langue du titre/synopsis et langue du fichier.

<a id="mov-002"></a>

**MOV-002 — Résultats.** Afficher titre, titre original, année, affiche si disponible, synopsis court (500 caractères par défaut), genres, durée, note et provenance, identifiants externes, collection, disponibilité et présence/qualité dans les instances autorisées. Tri de pertinence : titre exact + année, titre exact, titre alternatif, correspondance partielle, autres résultats. Pagination 10 par défaut, 30 max, session de recherche 30 minutes. Ne pas inventer les données absentes.

<a id="mov-003"></a>

**MOV-003 — Sélection et préparation.** En cas de titre ambigu, présenter les résultats et obtenir le choix dans la conversation. Une sélection précise peut suffire sans nouvelle question. Préparer l'ajout avec instance, profil, dossier, disponibilité minimale, surveillance, tags et mode de recherche résolus selon ARR-005. La prévisualisation est consultative et ne crée pas de demande d'approbation ; le serveur contrôle à nouveau paramètres, droits, identifiants et doublons à l'exécution.

<a id="mov-004"></a>

**MOV-004 — Modes d'ajout.** Recherche automatique après ajout (selon défaut configurable ou choix explicite) ; recherche manuelle ultérieure sans recherche initiale ; surveillance seule ; ajout non surveillé. L'ajout d'un film surveillé sans recherche initiale n'interdit pas les recherches automatiques futures d'Arr. Pour empêcher celles-ci choisir non surveillé. La disponibilité minimale est gérée par Radarr et ne garantit pas une release présente. Un film futur peut être enregistré avec règles adaptées.

<a id="mov-005"></a>

**MOV-005 — Doublons et existants.** Dans la même instance, retourner l'état existant plutôt que réajouter. Présenter présence réelle rapportée, fichier, profil, qualité, surveillance et autres versions autorisées ; aucune modification implicite du profil ou de la surveillance d'un film existant. Une seconde version (HD/4K par exemple) peut être ajoutée dans une autre instance explicitement choisie.

<a id="mov-006"></a>

**MOV-006 — Collections.** Permettre de consulter les sagas/collections et les films connus, choisir tout ou certains titres, distinguer films déjà présents, futurs et absents. Surveillance des futurs films d'une collection uniquement si explicitement demandée et réellement supportée par Radarr. Ne pas assimiler l'ajout des films connus à cette surveillance. Signaler les métadonnées de collection incomplètes ; pas de scraping obligatoire d'un catalogue externe.

<a id="mov-007"></a>

**MOV-007 — Groupes.** Ajout groupé configurable, maximum initial 50 films/opération. Prévisualiser le périmètre et les défauts ; exécution indépendante par film avec statut succès, déjà présent, refusé, erreur ou issue inconnue. Pas de transaction fictive entre instances. Réconcilier une écriture après timeout, ne pas répéter automatiquement si l'état est ambigu. Les quotas, permissions et limites s'appliquent à chaque contenu.

<a id="mov-008"></a>

**MOV-008 — Résultats d'écriture.** Distinguer film ajouté, recherche demandée, commande acceptée, téléchargement observé, importation, disponibilité ; ne jamais annoncer un téléchargement sans preuve. Exposer les détails de fichier (qualité, score, langues, taille etc.) uniquement selon les données disponibles ; pas d'accès aux fichiers physiques. Aucune suppression de film/fichier.

<a id="mov-009"></a>

**MOV-009 — Surface MCP.** Couvrir `search_movies`, `get_movie_details`, `get_movie_library_status`, `get_movie_collections`, `get_collection_movies`, `prepare_movie_addition`, `add_movie`, `add_movies`, `set_movie_monitoring`, `set_collection_monitoring`, `get_movie_file_details`, `get_movie_availability` (noms de travail rationalisables). Adapter les routes `movie/lookup`, `movie`, `collection`, `moviefile`, `qualityprofile`, `rootfolder`, `command` à la version testée. Les routes citées sont des candidats techniques à vérifier, pas une garantie de support.

## Validation de chapitre

- **AC-04-01** — Recherche homonymes, titre traduit et année ; sélection du bon TMDB, session expirée sans substitution.
- **AC-04-02** — Ajout avec défauts, profil invalide, film futur, doublon et copie 4K explicitement choisie.
- **AC-04-03** — Ajout groupé avec panne partielle et reprise sûre ; distinction demande/commande/import.
- **AC-04-04** — Vérifier les quatre modes de surveillance/recherche et l'absence de changement implicite de profil.
