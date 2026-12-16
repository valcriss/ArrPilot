# 06 — Surveillance des contenus et règles temporaires

<a id="mon-001"></a>

**MON-001 — États et portée.** Surveillance film, collection, série, saison, épisode, futures saisons/films et groupes, selon capacités. Distinguer drapeau configuré et surveillance effective (ex. épisode suivi mais série globalement désactivée). L'interface et MCP indiquent les deux et expliquent pourquoi la surveillance effective est inactive. Ne pas réactiver implicitement d'autres contenus.

<a id="mon-002"></a>

**MON-002 — Modes.** Tous, manquants uniquement, existants pour améliorations, futurs, pilote, saison courante, N récentes, personnalisée, hors spéciaux, aucune ; les modes réellement disponibles dépendent du type de média et de l'adaptateur. Différencier action additive et remplacement ; afficher le périmètre concret avant un changement important. Ne pas lancer une recherche immédiate sauf demande distincte. La modification n'interrompt pas les téléchargements en cours ni ne supprime les fichiers. Ne pas désactiver automatiquement les médias complets : la surveillance peut servir aux améliorations.

<a id="mon-003"></a>

**MON-003 — Groupes.** Maximum initial 100 contenus par modification groupée, configurable. Prévisualisation du nombre d'éléments par instance, exclusions, surveillance avant/après, futures et effets ; demander confirmation conversationnelle si nécessaire. Revalider droits et état, signaler les conflits ; exécution indépendante par contenu, résultats détaillés.

<a id="mon-004"></a>

**MON-004 — Automatisations persistantes.** Autoriser activation, pause ou restauration d'une surveillance à une date, pendant une durée, jusqu'à complétude ou jusqu'à qualité cible. Enregistrer créateur, instance, référence, état initial, conditions, échéance, action finale, historique, statut et résultat. Vérification des échéances toutes les minutes, conditions toutes les 15 minutes par défaut, configurables. Utiliser le planificateur commun SQLite, verrou par règle et reprise après redémarrage. Pas de script arbitraire ni de recherche additionnelle implicite.

<a id="mon-005"></a>

**MON-005 — Sécurité des règles.** Une règle ne possède pas de droits supplémentaires à son créateur ; vérifier compte, accès et scope d'autorisation applicable à chaque exécution. Suspendre si droit révoqué, instance supprimée/désactivée, profil/configuration invalide ou modification externe conflictuelle ; ne pas écraser une décision plus récente. Respecter maintenances, quotas, reprises progressives, historique et audit. Les règles sont explicitement créées/modifiées/annulées ; une recommandation ne crée jamais une règle sans accord.

<a id="mon-006"></a>

**MON-006 — Historique et annulation.** Auditer avant/après, acteur, canal, date, instance et résultat. Permettre l'annulation d'un changement de surveillance dans une fenêtre initiale de 30 jours si le contexte n'a pas changé, avec choix explicite et nouveaux contrôles. Une annulation ne peut pas annuler un téléchargement déjà initié. Ne jamais prétendre qu'un changement externe est réversible s'il ne peut être vérifié.

<a id="mon-007"></a>

**MON-007 — Tableau de bord.** Présenter contenus suivis et non suivis, surveillance effective, règles en cours/terminées/suspendues et recommandations (séries incomplètes, futures saisons non suivies, etc.). Recommandations consultatives, filtrées par permission et préférences.

<a id="mon-008"></a>

**MON-008 — Surface MCP.** `get_monitoring_status`, `get_monitoring_summary`, `prepare_monitoring_change`, `set_movie_monitoring`, `set_series_monitoring`, `set_season_monitoring`, `set_episode_monitoring`, `set_future_monitoring`, `bulk_set_monitoring`, `create_monitoring_rule`, `list_monitoring_rules`, `update_monitoring_rule`, `cancel_monitoring_rule`, `get_monitoring_history`, `undo_monitoring_change`, `get_monitoring_recommendations`. Regrouper sans perdre les fonctions ni les distinctions d'effets.

## Validation de chapitre

- **AC-06-01** — Vérifier effective/configurée avec série désactivée, additif/exclusif et absence de recherche implicite.
- **AC-06-02** — Horloge simulée : règle temporaire, condition complétude/qualité, arrêt/redémarrage, règle suspendue après conflit ou révocation.
- **AC-06-03** — Annulation valide, refus après conflit ou expiration, aucun effet sur fichiers ou téléchargements.
- **AC-06-04** — Groupe avec plusieurs instances et droits distincts, résultat partiel et audit.

### Démonstration locale, sans automatisation

L’aperçu Web et MCP de la pause peut attendre la présence des fichiers de positions d’épisode explicitement choisies sur une copie Sonarr fictive. La date de restauration devient alors le premier jour où la condition est évaluée dans la simulation. L’aperçu prend l’observation disponible au moment de la demande, pas une prévision de l’état des fichiers à la date simulée. Une absence de fichier observée maintient la pause simulée ; une position inconnue, une preuve non accessible ou un état de suivi contradictoire ne produit aucun état simulé. Lorsque tous les fichiers choisis sont observés, la simulation rétablit uniquement le drapeau initial, y compris s’il était désactivé. L’aperçu ne conclut ni à la complétude d’une saison ni à la qualité des fichiers et ne crée ni règle, ni tâche, ni téléchargement.

La démo permet également d’exiger le seuil du profil de qualité observé pour la copie fictive. Elle utilise l’ordre des qualités déclaré par ce profil, jamais la valeur numérique de leurs identifiants. Le fichier et le profil doivent correspondre à l’épisode exact sur cette copie ; un fichier manquant, un seuil non atteint et une preuve de qualité non vérifiable restent distincts. Aucune conclusion n’est tirée sur les formats personnalisés ni sur une instance réelle.

La démo propose séparément une activation simulée à une date UTC. Elle exige une copie identifiée, accessible et observée comme non suivie dans le catalogue et dans la preuve locale. Un état déjà suivi ou une preuve contradictoire ne produit pas de changement simulé. Le jour d’activation est inclus ; seule l’hypothèse portant sur le drapeau de la série change, jamais les épisodes, les saisons, les recherches ni la configuration.

L’aperçu groupé de la démo accepte jusqu’à 20 copies exactes sélectionnées une par une, puis un état de suivi commun explicite. Le Web groupe les résultats par source vérifiée : avant/après, inchangé ou conflit. Chaque copie est réévaluée dans un même instantané autorisé ; une ligne non vérifiable n’expose que sa position dans la demande. Les copies retirées sont exclues et l’aperçu précédent est effacé. Les compteurs distinguent les épisodes observés, ceux marqués comme suivis et ceux effectivement suivis avant et après. Ils ne prétendent pas couvrir les épisodes non observés ; un catalogue vide et une preuve indisponible restent distincts. Aucun changement de suivi, de fichier ou de recherche n’est exécuté.

Le même panier peut mélanger des films Radarr et des séries Sonarr fictives. On peut le former en passant d’un catalogue à l’autre, puis retirer une ligne ou toute une source autorisée. Un aperçu relit les droits et identités exactes, distingue les conflits et ne réutilise pas les résultats précédents si le panier ou la cible change. Pour un film, la présence du fichier est une observation qui ne change pas dans la simulation ; les compteurs d’épisodes ne concernent que les séries. L’outil série reste compatible.

Le journal de démonstration expose uniquement des changements fictifs prédéfinis, filtrés par droit courant, avec acteur, canal, date UTC, copie et drapeaux avant/après. Une ligne exacte peut faire l’objet d’un aperçu de restauration du drapeau antérieur, avant l’expiration de 30 jours à l’horloge de démonstration. La preuve courante doit correspondre à la copie et à l’état après le changement ; une opération plus récente, même sans écart de drapeau, bloque l’aperçu. Une lecture indisponible ne prouve rien, et une ligne inaccessible est traitée comme inconnue. Aucun événement n’est écrit, aucune annulation ni aucun effet sur les téléchargements n’est exécuté.

Dans le banc privé de recette, l’examen d’une règle suspendue est consultatif.
Le Web exige une session et le MCP un jeton de lecture avec consentement
courant pour la source exacte. Les deux vérifient le propriétaire et le droit
local courant. Une règle absente, celle d’un autre compte et celle dont le
droit a été retiré ont la même réponse. Une source désactivée peut être
signalée au propriétaire qui dispose encore d’un droit local et, en MCP,
du consentement correspondant. L’examen ne vérifie pas Arr, ne déclare
jamais la reprise possible et ne modifie ni la règle ni la source.

La suspension provoquée par une restauration enregistre un événement daté
sur la copie, dans la même transaction que le changement d’état. Un second
passage ne remplace pas l’événement. Le diagnostic privé distingue la date
observée de l’échéance prévue : les suspensions sans événement gardent une
date inconnue. La lecture ne réactive pas la règle.

Dans le Web privé de recette, l’inventaire par source indique pour chaque
règle la raison de la suspension et l’échéance prévue. Les pages précédente
et suivante relisent la source autorisée. Ouvrir un diagnostic distingue
l’échéance de la date de suspension et présente le suivi enregistré à la
création et l’état que la règle prévoyait. Ces valeurs locales ne décrivent
ni le suivi actuel dans Arr ni une autorisation de reprendre.

Si le diagnostic ouvert depuis l’inventaire ne peut plus confirmer une
règle, le Web retire la liste et la fiche précédentes. La source choisie
reste saisie, mais l’affichage nécessite une nouvelle demande explicite.
Ce refus ne distingue pas une révocation, une règle devenue invisible
ou une indisponibilité du diagnostic.

Le diagnostic privé d’une règle suspendue peut afficher sa condition
Sonarr mémorisée : présence des fichiers ou seuil du profil de qualité,
avec les positions exactes. Seuls le propriétaire et un accès toujours
autorisé à la source permettent la lecture de la fiche. L’inventaire
n’expose pas les positions. Une condition enregistrée illisible est
signalée sans être assimilée à une absence de condition. Ni le Web ni
le MCP ne vérifient un fichier ou ne réactivent la règle à cette étape.
