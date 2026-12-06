# 08 — Médiathèque, statistiques et préférences personnelles

<a id="lib-001"></a>

**LIB-001 — Vue unifiée.** Distinguer médias enregistrés, fichiers déclarés disponibles, médias surveillés, manquants et futurs. Vue unifiée par identité TMDB/TVDB, avec détail par instance et version. Une copie HD et une copie 4K ne sont pas deux œuvres dans un compteur unique, mais restent deux exemplaires. Les résultats incluent la date d'observation, les sources et les échecs partiels. La présence d'un fichier est celle déclarée par Arr, pas une vérification physique indépendante.

<a id="lib-002"></a>

**LIB-002 — Recherche locale.** Séparer recherche de bibliothèque et recherche de catalogue. Filtres combinables : titre, année, genre, note, durée, réalisateur/distribution si disponibles, langue, codecs, canaux, HDR, taille, date ajout/import, surveillance, disponibilité, qualité cible, tags, statut de série, saisons/épisodes, complétude, instance. Pagination par curseur 20 par défaut, 100 max ; détail à la demande. Tri et agrégation côté serveur ; filtres respectant les droits.

<a id="lib-003"></a>

**LIB-003 — Fiches.** Film, série, saison et épisode : métadonnées, identifiants, statut, surveillance, qualité/profil, fichiers et versions, scores/formats, langues, dates, progression, manquants et historique pertinent. Comparer les versions et détecter doublons sans suggérer une suppression automatique. Les métadonnées inconnues ne sont pas fabriquées. Export CSV/JSON filtré, sans secrets ni URL privées inutiles, protégé contre injections de formules.

<a id="lib-004"></a>
**LIB-004 — Statistiques.** Comptages films/séries/saisons/épisodes/fichiers, disponibles/manquants, distributions par genre/année/résolution/source/codecs/langues/HDR/formats/durée, stockage, activité récente et qualité. Agrégats historiques quotidiens conservés 24 mois, aucune reconstitution fictive avant installation. Distinction date d'ajout, sortie et importation. Dédupliquer les instances partageant le même volume si relation connue ; sinon montrer les valeurs par instance et préciser que hardlinks et volumes partagés peuvent empêcher un total fiable.

<a id="lib-005"></a>

**LIB-005 — Préférences et recommandations.** Genres aimés/exclus, note minimale, préférence séries terminées et autres préférences explicites stockées par utilisateur et modifiables depuis web ou MCP autorisé. ArrPilot fournit des candidats locaux et informations de présence dans la bibliothèque, l'assistant formule des recommandations ; aucun LLM embarqué. Une suggestion externe n'est pas déclarée disponible sans vérification. Pas d'ajout automatique à la bibliothèque.

<a id="lib-006"></a>

**LIB-006 — Listes.** Listes personnelles, favoris, à voir et listes personnalisées avec médias présents ou pas encore enregistrés, références externes, ordre et métadonnées utiles. Privées par défaut ; partage facultatif contrôlé. Retirer un élément ou supprimer une liste ne supprime ni média ni fichier dans Arr. Le partage ne permet pas d'accéder à une instance interdite. Export et édition explicite.

<a id="lib-007"></a>

**LIB-007 — Visionnage.** Déclaratif et propre à chaque utilisateur : inconnu, à regarder, en cours, vu, abandonné, à revoir ; suivi film, série, saison, épisode et prochain épisode non vu. Aucun accès Plex/Jellyfin/Emby en V1, aucune déduction d'un visionnage depuis une importation ou téléchargement. Mettre à jour uniquement sur demande explicite ; afficher progression et statut indépendamment de la présence du fichier.

<a id="lib-008"></a>

**LIB-008 — Tableau de bord.** Statistiques de bibliothèque, ajouts/importations récents, stockage et doublons, listes et séries en cours, disponibilité et qualité. Widgets personnalisables (chapitre 16), API efficace pour grandes bibliothèques. Données de cache 60 s ; historique des agrégats persistant, catalogue source non répliqué.

<a id="lib-009"></a>

**LIB-009 — Surface MCP.** `get_library_summary`, `search_library`, `list_library_movies`, `list_library_series`, `get_library_statistics`, `get_library_growth`, `get_library_storage`, `get_recently_added`, `get_recently_imported`, `get_media_versions`, `get_library_duplicates`, `get_recommendation_candidates`, `get_media_preferences`, `update_media_preferences`, `list_personal_lists`, `create_personal_list`, `update_personal_list`, `delete_personal_list`, `add_to_personal_list`, `remove_from_personal_list`, `set_watch_status`, `get_watch_progress`, `get_next_unwatched_episode`, `export_library`. Regroupement possible sans réduire le périmètre.

## Validation de chapitre

- **AC-08-01** — Bibliothèque multi-instances avec doublons et fichiers manquants : vérifier les comptages uniques et exemplaires, filtres, pagination et export.
- **AC-08-02** — Volume partagé non déterminé : aucun total trompeur ; agrégats sans valeurs préinstallation.
- **AC-08-03** — Vérifier confidentialité des listes, partage sans élargissement des droits, progression indépendante par utilisateur et retrait sans suppression Arr.
- **AC-08-04** — Test de charge 10 000 films / 50 000 épisodes, panne partielle, permissions révoquées et données de fichier inconnues.
