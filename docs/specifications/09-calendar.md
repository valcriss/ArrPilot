# 09 — Calendrier, sorties et notifications personnelles

<a id="cal-001"></a>

**CAL-001 — Événements.** Calendrier unifié : Sonarr épisodes, débuts de séries/saisons et finales ; Radarr sorties cinéma, numériques et physiques lorsque disponibles, disponibilité estimée seulement si donnée ; règles ArrPilot de reprise/expiration. Dédupliquer même contenu/type d'événement à travers instances autorisées, conserver les détails par instance. Ne pas confondre sortie annoncée, diffusée, disponibilité commerciale et fichier importé. Dates inconnues affichées comme telles.

<a id="cal-002"></a>

**CAL-002 — Consultation.** Jour, demain, semaine, mois, plage personnalisée, série/instance, vue agenda. Filtres type de média/instance/surveillance/type d'événement/genre/disponibilité/nouvelles saisons/finales/favoris/listes/visionnage. Par défaut contenus surveillés, préférence utilisateur mémorisée. Modes bibliothèque, en cours, favoris, listes, nouvelles saisons et films attendus. Épisode : titre, saison/numéro, date/heure, chaîne si connue, suivi/fichier, première/finale. Film : dates distinctes et état du fichier. Inclure les nouvelles saisons non surveillées, possibilité de les suivre après choix explicite. Finale diffusée ≠ saison complète en fichiers. Spéciaux selon préférence.

<a id="cal-003"></a>

**CAL-003 — États.** Annoncé, à venir, diffusé, cinéma, numérique, attente, téléchargement, importation, disponible, inconnu. Utiliser les informations de disponibilité du service et les observations réelles ; aucun délai de release inventé. Statistiques des événements à venir et changements de date.

<a id="cal-004"></a>

**CAL-004 — Temps.** Horodatages UTC, présentation selon fuseau utilisateur ou défaut installation ; début de semaine lundi par défaut, date seule pour un événement sans heure connue, DST testé. Identifiants stables pour événements iCal. Conserver un état minimal des dates observées afin de détecter les changements sans inventer d'historique.

<a id="cal-005"></a>

**CAL-005 — Notifications.** Centre interne, email SMTP facultatif, webhooks génériques sortants et consultation MCP dès V1. Événements : épisode diffusé, fichier disponible, nouvelle saison, finale, saison complète, sortie numérique, film disponible, modification de date, saison non suivie et expiration de règle. Préférences par utilisateur, instance, événement, canal, mode individuel/quotidien/hebdomadaire/aucun ; heure et fuseau configurables. Digests à la demande et programmés. Pas de promesse de push spontané dans une conversation Claude/ChatGPT inactive. Discord/Telegram/Slack/ntfy/Gotify et push natif ultérieurement.

<a id="cal-006"></a>

**CAL-006 — iCal.** Export ponctuel `.ics` et abonnement URL privée, plusieurs abonnements personnalisés avec filtres et horizons 30/90/180/365 jours. Jeton aléatoire secret haché, révocable/régénérable, expiration configurable. URL complète secret visible via web uniquement, jamais dans les réponses MCP ni les logs. Contrôler à chaque requête les droits actuels et l'état du compte/abonnement. Flux strictement lecture seule ; les calendriers tiers peuvent conserver d'anciennes données et leur actualisation dépend du client. Pas de connexion directe Google/Microsoft en V1.

<a id="cal-007"></a>

**CAL-007 — Collecte.** Réutiliser planificateur et cache : cache calendrier 5 min, contrôle changements de dates toutes les heures, nouveaux fichiers toutes les 5 min, horizon initial 365 jours, historique de changements 12 mois. Déduplication persistante et reprise, synchronisation manuelle autorisée ; notifications Arr entrantes facultatives avec polling de secours. Résultats partiels et données périmées signalés. Les notifications ne doivent pas divulguer des droits révoqués.

<a id="cal-008"></a>

**CAL-008 — Surface MCP.** `get_calendar`, `get_upcoming_movies`, `get_upcoming_episodes`, `get_upcoming_seasons`, `get_season_schedule`, `get_movie_release_dates`, `get_season_finales`, `get_completed_seasons`, `get_recent_releases`, `get_calendar_changes`, `get_unmonitored_upcoming_media`, `get_calendar_statistics`, `get_personal_calendar`, `get_notifications`, `mark_notifications_as_read`, `get_notification_preferences`, `update_notification_preferences`, `get_daily_digest`, `get_weekly_digest`, `list_calendar_subscriptions`, `create_calendar_subscription`, `revoke_calendar_subscription`. Les créations d'abonnements via MCP ne renvoient jamais le jeton secret ; récupération sécurisée dans le web.

## Validation de chapitre

- **AC-09-01** — Horloge simulée, UTC et DST, date seule, changement de date, déduplication et saison finale vs complète.
- **AC-09-02** — Vérifier filtres, droits et résultats partiels ; révocation iCal et impossibilité de fuite du jeton.
- **AC-09-03** — Notifications dédupliquées après redémarrage, digest et échec SMTP sans perte du centre interne.
- **AC-09-04** — Pas d'envoi réel aux destinataires personnels durant les tests.
