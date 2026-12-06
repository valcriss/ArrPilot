# 14 — Santé des services, supervision et sauvegardes

<a id="hlt-001"></a>

**HLT-001 — Périmètre et états.** Supervision directe Sonarr, Radarr, HTTP, MCP, OAuth, SQLite, cache, planificateur, notifications et sauvegardes ; indirecte des indexeurs, clients et volumes via Arr. Aucun agent sur les hôtes Arr. États : opérationnel, dégradé, inaccessible, authentification invalide, incompatible, configuration incomplète, maintenance, désactivé, brouillon, inconnu. Un statut API opérationnel ne masque pas un indexeur en panne. Tableau de bord global et par instance, données partielles/horodatage.

<a id="hlt-002"></a>

**HLT-002 — Collecte.** Fréquences configurables et mutualisées : connectivité/authentification/latence/alertes santé 60 s ; stockage et profils 5 min ; version 1 h ; mises à jour 24 h ; diagnostic rapide 1 h ; approfondi 24 h. Distinguer fréquence de collecte et cache consultatif (chap. 18). Mesures moyenne, médiane, p95, min/max et taux d'erreur ; appels ordinaires distincts des recherches longues. Seuils initiaux endpoints légers : <200 ms excellent, 200–500 normal, 500 ms–2 s ralentissement, 2–5 s dégradé, >5 s avertissement important, timeout échec ; configurables par instance.

<a id="hlt-003"></a>

**HLT-003 — Disponibilité et incidents.** Historique 24 h/7 j/30 j/12 mois, nombre/durée cumulée/moyenne/max des interruptions et dernière interruption. Définir la disponibilité comme observée pendant les intervalles couverts, distinguer dégradations, maintenance, périodes inconnues lorsque ArrPilot est arrêté ou incapable d'observer ; préciser la couverture et ne pas compter l'inconnu comme disponible. Détection progressive : premier échec retest, deuxième potentiel, troisième consécutif incident ; backoff, rétablissement vérifié ; erreurs explicites d'authentification/TLS signalables immédiatement. Seuils et temporisations configurables.
<a id="hlt-004"></a>

**HLT-004 — Versions et compatibilité.** Version installée, API, branche stable/bêta/dev si connue, mise à jour vérifiable, notes officielles, date de contrôle, version compatible. Ne pas recommander une bêta à la branche stable. Matrice officiellement supporté (testé), compatible partiel, limité, non testé, incompatible ; utiliser uniquement capacités établies. Détection et notification de mises à jour, pas de mise à jour/redémarrage automatique Arr, Docker ou ArrPilot. Aucun socket Docker. Documenter versions supportées par release.

<a id="hlt-005"></a>

**HLT-005 — Maintenances.** Fenêtres administratives ponctuelles/récurrentes, dates, durée, instances, suspension éventuelle des recherches planifiées et silence des alertes attendues ; collecte de santé maintenue. À la fin : vérification connectivité/auth/version/capacités/profils/stockage/santé, reprise progressive des tâches sans rafale, incident si panne persistante. Aucune modification MCP des maintenances ou seuils ; consultation autorisée.

<a id="hlt-006"></a>

**HLT-006 — Supervision ArrPilot.** Uptime du processus, mémoire, taille SQLite, état HTTP/MCP/OAuth/cache/notifications/scheduler/sauvegardes. Statistiques MCP par outil, utilisateur, client OAuth et période, erreurs, refus, latences ; identification client uniquement si fiable, sinon inconnu. Aucun enregistrement des conversations. Planificateur : identifiant, dernière/prochaine exécution, durée, état, erreur, verrous, reprise. SQLite : accessibilité, intégrité, requêtes lentes, espace volume, schéma/migrations, WAL, sauvegardes et rétention ; pas d'administration de l'hôte.

<a id="hlt-007"></a>

**HLT-007 — Sauvegardes natives.** Archives cohérentes SQLite à chaud, pas de simple copie du fichier ouvert. Inclure comptes, configuration, permissions, secrets chiffrés, préférences/listes/visionnage/objectifs, règles, statistiques et audit. Exclure fichiers média, bases Arr, clé principale en clair. Sauvegardes automatiques quotidiennes 03 h (fuseau installation), rétention 7 quotidiennes, 4 hebdomadaires, 6 mensuelles (configurable), manuelles web/CLI et avant migration. Destination distincte, permissions restrictives, vérification d'intégrité et alerte sur échec. Conserver séparément les clés historiques nécessaires ; recommander copie hors serveur. Chiffrement d'archive activable et recommandé (SEC-012).

<a id="hlt-008"></a>

**HLT-008 — Restauration.** Administrateur web avec procédure contrôlée ou CLI locale hors ligne ; aucune restauration MCP. Valider archive, intégrité, version, compatibilité du schéma et disponibilité des clés ; sauvegarder l'état actuel si possible. Suspendre les écritures et automatisations, restaurer, invalider sessions/grants OAuth et autres accès restaurés qui pourraient réactiver des autorisations révoquées (notamment abonnements privés et tokens d'invitation à vérifier), vérifier règles avant réactivation. Documenter restauration et migration serveur ; ne pas promettre un rollback binaire compatible avec un schéma plus récent.

<a id="hlt-009"></a>

**HLT-009 — Alertes.** Défauts initiaux : 3 échecs consécutifs ; latence >2 s ; disque <10 % avertissement/<5 % critique ; sauvegarde absente >48 h si activée ; SQLite inaccessible immédiatement ; job bloqué selon timeout ; téléchargement stagnant 2 h ; erreurs MCP >10 %/15 min avec minimum d'observations ; sécurité selon politique ; mises à jour quotidiennes. Configurable globalement/par instance. Événements indisponibilité/rétablissement, API/TLS, performance, disque, mises à jour/incompatibilité, sauvegarde/base/job/notifications, maintenance et incidents. Administrateurs par défaut, autres utilisateurs selon droit et préférences. Rapports quotidiens/hebdomadaires ou à la demande, réutiliser centre d'incidents et système de notifications.

<a id="hlt-010"></a>

**HLT-010 — Intégrations externes.** `/health/live` processus, `/health/ready` disponibilité locale, `/health/details` authentifié, `/metrics` protégé et désactivable, `/api/system/status` administration (aligner avec API versionnée). Healthcheck Docker, exemple Prometheus et dashboard Grafana en V1 ; OpenTelemetry/Zabbix ultérieurs. Métriques exemplaires : `arrpilot_instance_up`, `arrpilot_instance_response_seconds`, `arrpilot_instance_errors_total`, `arrpilot_mcp_requests_total`, `arrpilot_mcp_request_duration_seconds`, `arrpilot_mcp_auth_failures_total`, `arrpilot_download_queue_size`, `arrpilot_missing_movies`, `arrpilot_missing_episodes`, `arrpilot_disk_free_bytes`, `arrpilot_scheduler_jobs_failed_total`, `arrpilot_database_size_bytes`, `arrpilot_backup_last_success_timestamp_seconds`, `arrpilot_incidents_open`. Cardinalité bornée, pas de titre/nom/email/secret/release en label. Aucune dépendance Prometheus/Grafana. ArrPilot arrêté ne peut pas notifier sa propre panne ; supervision externe recommandée.

<a id="hlt-011"></a>

**HLT-011 — Rétention.** Mesures détaillées 7 j ; agrégats horaires 90 j ; quotidiens 24 mois ; indisponibilités et versions 12 mois ; jobs 90 j ; historique sauvegardes/incidents 12 mois ; statistiques MCP agrégées 24 mois ; logs techniques 30 j (distinct de rotation Docker). Purge automatique configurable ; pas de croissance illimitée. Audit sécurité selon chapitre 17.

<a id="hlt-012"></a>

**HLT-012 — Mode dégradé et surface MCP.** Une panne Arr n'empêche pas les autres services ou l'administration ; SMTP/webhook défaillant n'empêche pas notifications internes ; scheduler indisponible n'empêche pas opérations manuelles ; DB/authentication en panne bloque les opérations dépendantes en mode fail-closed. Outils consultatifs : `get_system_health`, `get_instance_health`, `get_instance_uptime`, `get_instance_performance`, `get_service_versions`, `get_available_updates`, `get_version_compatibility`, `get_maintenance_windows`, `get_arrpilot_health`, `get_mcp_statistics`, `get_scheduler_status`, `get_backup_status`, `get_supervision_history`, `get_active_health_alerts`, `get_supervision_report`. Les détails internes sensibles sont réservés aux administrateurs et scopes appropriés ; aucun outil de modification des paramètres techniques via MCP.

## Validation de chapitre

- **AC-14-01** — Pannes temporaires/répétées, auth/TLS invalide, rétablissement, périodes inconnues et maintenance : état et incidents corrects.
- **AC-14-02** — SQLite WAL, intégrité, job bloqué/redémarré, sauvegarde cohérente, archive corrompue et restauration avec sessions révoquées.
- **AC-14-03** — Métriques sans secrets, healthcheck ArrPilot indépendant des pannes Arr, rétention et droits des rapports.
- **AC-14-04** — Mesurer disponibilité sans assimiler absence d'observation et succès ; vérifier compatibilité des versions et notifications dédupliquées.
