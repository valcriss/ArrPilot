# 05 — Recherche et gestion des séries, saisons et épisodes

<a id="ser-001"></a>

**SER-001 — Catalogue.** Recherche de titres français/originaux/partiels, année et identifiants TVDB/IMDb lorsque supportés. Source Sonarr, sans compte TVDB supplémentaire obligatoire. Résultats : titres, année, affiche, synopsis court, genres, statut de série, saisons connues, prochain épisode si disponible, identité TVDB, présence dans les instances autorisées. Pagination 10/30, recherche 30 min. Afficher les données manquantes comme inconnues.

<a id="ser-002"></a>

**SER-002 — Sélection des saisons.** Avant ajout lorsque nécessaire, consulter la liste des saisons et épisodes disponibles. Modes : toutes, première, dernière, N dernières, numéros précis, épisodes individuels, futures uniquement, aucune surveillance. Les saisons spéciales (S00) sont exclues par défaut et activables. Les « N dernières » sont résolues en numéros concrets au moment de l'ajout, pas une fenêtre glissante qui désactive d'anciennes saisons. Présenter les saisons sélectionnées et la règle pour les futures. Ne pas inventer une saison non référencée.

<a id="ser-003"></a>

**SER-003 — Futures saisons.** Politique indépendante des saisons existantes, activée par défaut lorsque supportée et compatible avec la demande. Une demande « uniquement ces saisons, aucune future » désactive les futures. Un ajout totalement non surveillé n'active pas de surveillance future implicite. Vérifier les interactions de Sonarr entre surveillance série/saison/épisode et futures saisons ; signaler une limite de version plutôt que surveiller un périmètre plus large.

<a id="ser-004"></a>

**SER-004 — Type et paramètres.** Standard/anime/daily ; détection si disponible, choix utilisateur prioritaire. Préférences spécifiques anime (instance, profil, dossier, tags) ; dossiers par saison, profil, dossier racine, tags et recherche selon ARR-005. Ne pas modifier les profils natifs.

<a id="ser-005"></a>

**SER-005 — Modes de recherche.** Ajouter et rechercher automatiquement le périmètre autorisé, lancer ultérieurement une recherche ciblée, surveiller uniquement, ou enregistrer sans surveillance. Distinguer monitoring et recherche. Éviter même une surveillance transitoire des épisodes non demandés ; si l'API ne permet pas un ajout atomique suffisamment sûr, bloquer ou proposer une alternative explicitement choisie. Une recherche interactive seule ne déclenche pas de téléchargement.

<a id="ser-006"></a>

**SER-006 — Série existante.** Afficher les saisons/épisodes suivis et disponibles, permettre l'ajout progressif de saisons ou épisodes sans modifier les autres. Une opération additive (« aussi ») ne remplace pas les sélections antérieures ; une demande exclusive (« uniquement ») est explicitement distinguée. Préserver le statut des fichiers et opérations en cours. Ne pas réactiver silencieusement toute la série si un épisode seulement est demandé.

<a id="ser-007"></a>

**SER-007 — Ajout groupé.** Maximum initial configurable 20 séries/opération ; présenter sélection par série, instance, saisons, futures, profil et recherche. Résultats indépendants ; chaque série reçoit un statut distinct (ajoutée, existante, erreur, inconnu). Idempotence et réconciliation après timeout. Vérifier la disponibilité des métadonnées au moment de l'exécution.

<a id="ser-008"></a>

**SER-008 — Consultation.** Fiches série/saison/épisode : statut, dates connues, surveillance configurée/effective, complétude, présence de fichier, qualité, caractéristiques et scores si disponibles. Séries terminées, futures et en cours prises en charge. Distinction épisodes diffusés/à venir/date inconnue et saisons complètes ou partiellement disponibles.

<a id="ser-009"></a>

**SER-009 — Surface MCP.** `search_series`, `get_series_details`, `get_series_library_status`, `list_seasons`, `list_episodes`, `get_episode_details`, `prepare_series_addition`, `add_series`, `add_multiple_series`, `set_series_monitoring`, `set_season_monitoring`, `set_episode_monitoring`, `get_series_availability`, `get_episode_file_details`. Rationalisation possible par opérations paramétrées. Vérifier le contrat réel Sonarr (ajout, surveillance, recherche ciblée et futurs épisodes) dans la matrice de compatibilité.

## Validation de chapitre

- **AC-05-01** — Ajouter deux dernières saisons en excluant S00, conserver leur sélection après arrivée d'une nouvelle saison.
- **AC-05-02** — Tester choix uniquement futures, épisode individuel, saison spéciale, série anime et absence de surveillance.
- **AC-05-03** — Sur série existante, modifier une seule saison sans activer les autres ; vérifier les données après l'opération.
- **AC-05-04** — Simuler doublon, résultat de recherche expiré, version ne supportant pas une option et lot partiellement échoué.
