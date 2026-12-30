# Observations indépendantes des téléchargements / independent download observations

P8-01/P8-02 ([#43](https://github.com/valcriss/ArrPilot/issues/43),
[#44](https://github.com/valcriss/ArrPilot/issues/44)), DWL-001/003/005/006/008/009.

## Français

La recette privée opt-in `ARRPILOT_DOWNLOAD_MONITOR=1` nécessite des
sources Arr actives en lecture seule et leur fichier d'approbation HTTPS
épinglé. Elle ne dépend **ni d'un webhook, ni d'une règle de recherche
planifiée, ni de la collecte santé**. Elle ne démarre pas dans le serveur
normal. Elle lance, après 60 secondes puis 60 secondes après la fin du
cycle précédent, les GET natifs statut/version, file non filtrée (page 1)
et historique non filtré (page 1). Au plus 16 sources, quatre en parallèle,
une observation en cours par source ; délai borné de 15 s par source,
arrêt avant libération du bail SQLite. Pas de rattrapage des créneaux
manqués. Cadence de recette conservatrice, non définitive pour la production.

Le contrôle utilise uniquement le collecteur autorisé (administrateur
actif avec second facteur confirmé), le binding source/activation/version,
l'adresse et la clé épinglées ; les identités/droits sont revérifiés entre
chaque GET et dans l'écriture locale sous bail. Le statut/version natifs
encadrent les deux lectures de pages ; un changement invalide les deux
observations. Il ne contacte jamais un
client de téléchargement et n'écrit rien sur Arr.

### Données conservées

Migration additive `20261224090000_arr_download_observations`.
Un agrégat local au plus par minute UTC et par activation ; l'agrégat
est strictement validé, sans titre, chemin, URL, identifiant de média,
transfert, événement natif ou contenu/message brut. Une fenêtre de
maintenance couvre seulement un créneau marqué maintenance, sans
données de file/historique (les GET de lecture peuvent continuer,
comme la collecte santé). Une réponse invalide, partielle ou indisponible
ne devient jamais une file vide : chaque page est soit non vérifiée,
soit observée complète (total ≤ 25), soit partielle (25 lignes d'un total
natif plus grand). Un créneau sans mesure reste manquant.

La file comptabilise **les lignes observées** en attente/délai, téléchargement,
pause, import en attente/en cours, import bloqué, échec signalé et autres
états (y compris achèvement déclaré, avertissement ou état inconnu).
Les tailles et restants sommés portent uniquement sur les lignes aux
valeurs connues ; leur somme reste inconnue si non représentable. L'historique
comptabilise, sur cette même première page indépendante, grabs, imports,
échecs signalés et autres événements, ainsi que le nombre de dates connues.
Les observations répétées d'une page ne sont jamais additionnées comme
autant de nouveaux événements ou transferts. Pas de déduplication globale
entre Arr, pas de rapprochement à un reçu, ni de preuve de fichier ou disque.
La disparition d'une entrée n'est pas un succès ou un échec.

Rétention de recette : sept jours d'agrégats de minute, purgés au prochain
enregistrement ; lecture filtrée même en l'absence de collecte.
Les anciens créneaux/activations ne sont pas réattribués au redémarrage,
à la restauration ou après réactivation. Une reprise du même processus
avec le même binding peut lire les observations persistées. Les agrégats
long terme (24 mois), observations individuelles historiques, progression estimée sur plusieurs mesures, alertes et SSE
restent des lots distincts ; rien n'est extrapolé en leur absence.

### Consultation

Dans la liste Web des sources actives : **Historique observé des
téléchargements**, choix 24 h / 7 j. Le MCP privé actif expose
`get_download_observations {source, days: 1|7}`. Les deux lisent seulement
SQLite sous les droits actuels de la source, sans GET natif à ce moment
et sans pouvoir écrire. Les réponses affichent les créneaux clos
enregistrés/manquants/maintenance, couverture complète/partielle/non
vérifiée de la file et de l'historique, maxima du total natif et des
téléchargements observés sur la première page, dernière mesure et 20
mesures récentes, dont éventuellement la minute en cours (non comptée
dans les créneaux clos). L'indicateur de fraîcheur passe à ancien après
120 s. Ces maxima et compteurs ne sont ni des durées, ni des statistiques
de réussite, ni des nombres de transferts uniques.

## English

Optional private local recipe: `ARRPILOT_DOWNLOAD_MONITOR=1` with active
read-only pinned sources. Independent 60-second polling (after the
previous cycle) of native status/version, first unfiltered queue and
history pages. At most 16 sources, four concurrent, one read per source,
15-second per-source deadline. Stop before releasing SQLite. No webhook,
health loop, scheduled rule, download client access or native write is
required.

The additive SQLite migration stores one strictly normalized aggregate
per UTC minute and current activation, without native IDs, titles, paths,
credentials or payloads. Queue states, known-size sums, first-page event
counts and date coverage are sampled only, never extrapolated or summed
as unique transfers. Partial pages, unavailable pages, maintenance and
missing slots remain distinct. Seven-day trial retention, filtered at read
and pruned on next write; other activations are not reassigned after
restore/reactivation. No receipt correlation, disk evidence, inferred
success/failure from disappearance, long-term rollup, SSE or alerts.

Authorized active-source Web panel and read-only MCP
`get_download_observations` read the same persisted 1/7-day window.
Closed-minute coverage and maxima describe observations, with latest
plus 20 recent samples including the open minute. Stale after 120 seconds.
The normal server does not start the collector; no real source or deployment
is enabled by this change.

### Stagnation possible / Possible stagnation

`ARRPILOT_DOWNLOAD_STAGNATION_MINUTES` (défaut/default 120, 1–1440 minutes) configure le seuil consultatif du collecteur. Seules les lignes natives actives sans avertissement, identité exacte film/épisode + transfert unique, date d'ajout et compteurs cohérents, dans une page complète, sont éligibles. Un compteur restant inchangé sur des créneaux successifs (écart max 90 s) produit un **risque de stagnation**, pas un diagnostic ni une preuve de continuité réseau. Une interruption de plus de 90 s, une pause, un changement de compteur/identité, maintenance observée ou un redémarrage invalident la continuité. Les empreintes HMAC privées, à durée d'un processus, ne sont ni exposées ni rapprochées entre instances ; SQLite conserve seulement le dernier état privé par source et les comptes agrégés de recette. Une restauration efface le suivi privé. Web et MCP affichent nombre éligible/risque et seuil de la mesure. Anciennes mesures sans champ : inconnues. Aucune action, notification, preuve de succès ou accès au client.

Only complete, unambiguous active samples qualify. Gaps exceeding 90 seconds, changes, observed maintenance and process restarts reset continuity. The configured threshold is applied to closely spaced observations, not proof of network continuity. Web and MCP report counts and threshold, not identities; historical samples without the field have unknown coverage. No command, notification or final result is inferred.

## Diagnostic rapide / Quick instance diagnosis (DIA-001–004, DIA-008)

Dans la recette locale privée, « Consulter le diagnostic » et l'outil MCP
`diagnose_instance {source}` lisent les observations de santé et de téléchargement
depuis le même instantané SQLite, avec les droits de l'acteur sur l'instance.
Un constat distingue fait remonté, dérivé, possible ou inconnu, avec sa date et
une recommandation non exécutée. Une file partielle ou périmée ne devient pas
une file vide. Ce diagnostic ne contacte ni Arr, ni son indexeur/client, ne
déclenche aucune recherche, écriture ou téléchargement, et ne prouve ni cause
ni fichier sur disque. Le diagnostic média/approfondi et les incidents restent
des parcours distincts à qualifier.

In the private local recipe, “Read diagnosis” and the MCP tool
`diagnose_instance {source}` read health and download observations from the
same SQLite snapshot subject to the actor's current source permissions.
Findings distinguish reported, derived, possible and unknown evidence, with
an observation timestamp and a recommendation that is not executed. Partial
or stale queues are not treated as empty. This diagnosis does not contact Arr,
its indexer or client, trigger searches, writes or downloads, or establish
causation or disk files. Media/deep diagnostics and incidents remain separate
journeys to qualify.

## Diagnostic rapide d'un média / Quick media diagnosis (DIA-001–004)

Sur une instance active autorisée, « Diagnostiquer ce média » ou
`diagnose_media {source, kind, nativeId}` lit le film ou la série par son
identifiant natif exact, puis les premières pages non filtrées de file et
d'historique pour ce média. Les constats séparent fichier déclaré, suivi global,
identifiant du profil, dates de sortie futures déclarées, blocages et événements
historiques. Un profil déclaré ne signifie pas que les releases sont compatibles ;
un fichier de série ne signifie pas que tous les épisodes sont disponibles.
Les observations partielles ou inconnues sont indiquées, sans extrapolation ni
causalité. Aucun accès disque, modification, téléchargement ou recherche de
releases. La recherche interactive, si nécessaire, reste une action distincte.

On an approved active source, “Diagnose this media” and
`diagnose_media {source, kind, nativeId}` read the film or series via its exact
local native ID, then its first unfiltered queue and history pages. Findings
distinguish declared files, global monitoring, the profile ID, future reported
release dates, blockers and historical events. A reported profile does not
prove release compatibility, and series files do not prove episode completeness.
Partial or unknown observations are explicit, without extrapolation or
causation. No disk access, change, download or release search. Interactive search,
if needed, remains a separate action.

## Explication des rejets / Explain release rejections (DIA-004, DIA-008)

Après une recherche interactive explicitement demandée, le filtre « Rejetées
ou refus temporaires » présente une synthèse de toute l'observation bornée
(jusqu'à 120 releases traitées), indépendamment de la page affichée. Les agents
peuvent appeler `get_release_rejections {source, target, sessionId}` avec
l'identifiant de session actif de la recherche exacte. Les raisons statiques
autorisées sont comptées par candidat distinct pour chaque motif ; plusieurs
motifs peuvent concerner le même candidat. Les motifs dynamiques non exposés
restent des compteurs, et les candidats sans motif ou de nombre inconnu sont
distingués. Les omissions et limites restent explicites. Le résumé ne
relance pas la recherche, n'établit ni cause certaine ni santé d'indexeur, et
ne lance aucun téléchargement ou écriture.

After an explicitly requested interactive search, the “Rejected or temporary”
filter summarizes the whole bounded observation (up to 120 processed releases),
independent of the displayed page. Agents may call
`get_release_rejections {source, target, sessionId}` using the active session
ID of the exact search. Allowlisted static reasons count distinct candidates
per reason; candidates may have multiple reasons. Hidden dynamic reasons remain
counts, and candidates with no reported or unknown reason count are distinct.
Omissions and bounds remain explicit. The summary does not rerun the search,
prove causation or indexer health, download, or write.

## Centre d'incidents / Incident centre (DIA-006–007)

Le centre reprend les alertes de santé durables de l'activation courante :
indisponibilité, santé native, stockage et latence. Sur 1/7/30/365 jours, il
affiche les épisodes retenus regroupés par règle et jusqu'à 100 épisodes, les
ouverts en premier. La récurrence est un nouvel épisode : un acquittement
antérieur ne l'acquitte pas. Un administrateur avec session Web MFA active et
droit sur l'instance peut acquitter un épisode ouvert après confirmation
explicite. L'acquittement horodaté ne ferme pas l'alerte, ne modifie pas la
notification ni la configuration ; le rétablissement observé, changement de
gravité et interruption restent distincts. L'outil MCP
`list_source_incidents {source, days}` est exclusivement consultatif. La
migration ajoute une relation d'acquittement à l'alerte, supprimée avec
l'historique retenu ; aucune identité d'acteur n'est exposée. Le centre utilise
la politique de rétention des alertes (366 jours). Les incidents par
téléchargement/média et rapports approfondis restent à qualifier.

The centre reuses durable health alerts for the current activation:
availability, native health, storage and latency. It groups retained episodes by
rule over 1/7/30/365 days and lists up to 100 episodes, open ones first.
Recurrence creates a new episode; an earlier acknowledgement does not carry
over. An administrator with an active MFA Web session and source grant can
explicitly confirm acknowledgement of an open episode. A timestamped
acknowledgement never closes an alert, changes notification or configuration;
observed recovery, severity change and interruption remain distinct.
`list_source_incidents {source, days}` is read-only MCP. The migration adds
an alert-linked acknowledgement, removed along with the retained history;
actor identity is not exposed. The centre uses the 366-day alert retention
policy. Media/download incidents and deep reports remain to qualify.

## Diagnostic qualité précis / Exact quality diagnosis (DIA-002–005)

L'analyse qualité du fichier déclaré inclut désormais une liste de constats
explicables. L'outil MCP `diagnose_quality {source,target}` utilise la lecture
exacte existante (film ou coordonnées d'épisode, identité native vérifiée),
avec double vérification de l'affectation, du profil et du pointeur de fichier.
Pour Sonarr, le suivi global de série et celui de l'épisode sont séparés du
suivi effectif ; une diffusion future signalée est un constat de calendrier,
pas une explication certaine. Pour Radarr, les dates de sortie fournies par
Arr restent des dates déclarées. Les cibles configurées/effectives de qualité
et de scores sont distinctes, sans déduire une éligibilité de release ni une
amélioration réelle. Fichier absent, partagé, ambigu, profil inconnu et axes
indéterminés sont distingués. Aucune recherche, opération, modification ou
inspection physique ; les recommandations invitent à consulter l'information
dans Arr. Les résultats restent limités à l'observation exacte.

The declared-file quality review now includes explainable findings. MCP
`diagnose_quality {source,target}` reuses the exact checked read (native film
or episode coordinates) with the assignment, profile and file pointer checked
twice. Sonarr global series and episode monitoring are separate from effective
monitoring; a reported future air date is a calendar fact, not a proven cause.
Radarr dates remain reported declarations. Configured and effective quality
and format-score targets are separate, without deducing candidate eligibility
or an actual upgrade. Missing/shared/ambiguous files, unknown profiles and
indeterminate axes are distinguished. No search, operation, change or physical
inspection; recommendations point to reviewing information in Arr. Findings
remain limited to the exact observation.

## Comparaison de plusieurs instances / Multi-instance comparison (DIA-008)

Le Web permet de comparer de deux à huit sources actives distinctes choisies et le MCP expose
`diagnose_instances {sources: [sourceA, sourceB]}`. Les observations proviennent
d'une même transaction SQLite et d'un même instant, sans requête native.
Les autorisations sont contrôlées indépendamment avant et après lecture.
Une source indisponible ne signifie pas une source saine ; les observations
partielles sont affichées séparément. Aucun total global ou de transferts,
aucune recherche ni modification ne sont déduits.

The Web compares two to eight distinct explicitly selected active sources and MCP exposes
`diagnose_instances {sources: [sourceA, sourceB]}`. All reads share a single
SQLite snapshot and timestamp without native requests. Each source permission
is checked independently before and after the read. Unavailable does not mean
healthy; partial observations are shown separately. No global or transfer
totals, search or change are inferred.

## Diagnostic d'un transfert / Exact transfer diagnosis (DIA-002–005/008)

Depuis une ligne de la file active, « Diagnostiquer ce transfert » (MCP
`diagnose_download {source,anchor:{page,queueId,filters?}}`) relit la page
native d'origine et, si l'identité native exacte du film ou de l'épisode
est établie, la première page d'historique du même transfert. L'identifiant
opaque de téléchargement n'est jamais fourni ni affiché. Si la ligne est
absente ou inaccessible, le diagnostic est indisponible ; si l'historique
lié ne peut être établi, seule la file relue est rapportée (preuves
partielles). État, blocage d'importation, arrêt, client indisponible,
avertissement et événements historiques sont des constats, pas une
résolution technique. Échec et importation signalés peuvent coexister.
Aucune durée, preuve disque, analyse du client, recherche ou écriture.

From an active queue row, “Diagnose this transfer” (MCP
`diagnose_download {source,anchor:{page,queueId,filters?}}`) re-reads the
original native page and, only when exact movie/episode transfer identity
is established, its first related native history page. No supplied or
exposed opaque download ID. A missing/inaccessible selection is unavailable;
unavailable related history permits only the freshly read queue facts, marked
partial. Import blocks, failures, unavailable clients, warnings and reported
historical events remain separate; failure and import reports can coexist.
No duration, physical file, causal proof, client query, search or write.

## Rapport de diagnostic approfondi / Deep diagnostic report (DIA-007)

Web « Rapport de diagnostic » et MCP `get_diagnostic_report {source,days:1|7}` :
un instantané SQLite cohérent de l'activation en cours, comprenant les
constats rapides actuels, la couverture de santé sur 24 h ou 7 jours,
les créneaux de file/historique enregistrés, manquants, partiels et de
maintenance et les épisodes d'alertes conservés (ouverts, acquittés,
groupes). Les horodatages et périodes sont explicites ; aucun historique
antérieur à l'installation ni disponibilité continue ne sont présumés.
Le rapport ne dénombre pas les transferts et ne rafraîchit pas Arr.
Les rapports planifiés distincts et incidents média/téléchargement
durables restent à qualifier.

Web “Diagnostic report” and MCP `get_diagnostic_report {source,days:1|7}`:
one SQLite snapshot for the current activation, containing current quick
findings, 24-hour or 7-day observed health coverage, recorded/missing/
partial/maintenance queue and history slots, and retained alert episodes
(open, acknowledged, grouped). Explicit timestamps/windows; no presumed
pre-installation history or continuous uptime. No transfer totals, native
refresh or write. Separate scheduled reports and durable media/download
incidents remain to qualify.

## Incidents durables de téléchargement / Durable download condition episodes (DIA-006)

Le centre d'incidents réunit les alertes de santé et les épisodes **agrégés
par instance** issus de la file active complète et non filtrée : blocages,
échecs signalés et stagnation possible. Un épisode reste ouvert pour le même
code et la même activation ; les observations répétées mettent seulement à
jour sa date et son dernier compte. Celui-ci est un nombre de lignes
observées, non un total de transferts ni une identité de fichier.
Les données manquantes, partielles, de maintenance et les états inconnus
ne prouvent pas la disparition d'une condition. Une stagnation réinitialisée
après une lacune reste ouverte tant que des téléchargements ou états
indéterminés sont signalés. Une condition non observée sur une file complète
n'est **pas une résolution technique** ; activation terminée et restauration
interrompent explicitement les épisodes. Le centre Web permet l'acquittement
après confirmation administrateur MFA et droits exacts (jamais une fermeture)
et le MCP `list_source_incidents` les consulte en lecture seule. Pas de titres,
chemins, identifiants natifs ni données d'acteur exposés. Rétention 366 jours
pour les épisodes fermés. Notifications configurables distinctes à qualifier.

The incident centre combines health alerts and source-level aggregate episodes
from complete unfiltered active queue observations: blocks, reported failures
and possible stagnation. Repeated observations of the same code and activation
update the last observation/count, not the episode ID. Counts are observed
queue rows, never unique transfers or file identity. Missing, partial,
maintenance or unknown evidence cannot establish clearance. A reset of
stagnation after a gap does not clear an open episode while downloads or
unknown rows remain reported. Condition no longer observed is not technical
resolution; deactivation and restore explicitly interrupt episodes. Web
acknowledgement requires exact current administrative MFA and source access,
with confirmation; MCP `list_source_incidents` is read-only. No raw titles,
paths, native identities or actor data; closed episodes retained 366 days.
Configurable separate notifications remain to qualify.

## Notifications de conditions / Download condition notifications

Une notification normalisée est créée une fois à l'ouverture et à la
disparition **observée de la condition** (« condition-ended », sans preuve de
succès technique), jamais à chaque échantillon ou acquittement. Les modes
interne, SMTP et webhook sont indépendants, désactivés par défaut pour
chaque utilisateur/source. Aucun événement antérieur ou au même instant que
l'activation d'une préférence n'est repris ; les routes SMTP/webhook
nécessitent en plus leur approbation existante et les contrôles d'accès
avant envoi. Le changement de mode ou la restauration retire l'autorisation
de diffuser les anciens événements. Les messages ne contiennent que
catégorie/code/transition/gravité/date normalisés, aucun compte, source,
titre, identifiant de transfert, volume ou chemin.

One normalized event is created when a condition opens and when it is
observed no longer present (“condition-ended”, not technical success),
never each sample or acknowledgement. Internal, SMTP and webhook modes
are independent and off by default for each user/source. No event at or
before preference activation is backfilled; SMTP/webhook still require
their approved route and delivery permission checks. Mode change/restore
prevents delivery of previous events. Payload contains normalized category,
code, transition, severity and timestamp only, no account, source, title,
transfer ID, size or path.

### Synthèses planifiées / Scheduled summaries (DIA-007)

La collecte de santé périodique existante (si activée) capture au plus un
rapport rapide par heure UTC et un rapport approfondi par jour UTC, uniquement
après avoir enregistré une observation de l'activation autorisée. Aucun appel
natif supplémentaire ni capture rétroactive : arrêt, doublon de créneau,
révocation et absence de nouvelle observation ne donnent pas un rapport inventé.
Le rapport approfondi contient des agrégats des 24 heures précédentes, pas une
reconstruction historique complète. Le rapport Web et `get_diagnostic_report`
exposent au plus les 24 derniers résumés horaires et 7 derniers quotidiens de
l'activation actuelle, avec l'heure réelle de capture et les sources inconnues.
Les résumés sont conservés au plus 90 jours (horaires) et 730 jours (quotidiens),
avec plafond global et purge locale même si la collecte est désactivée.
Aucun identifiant natif, titre, chemin ou destinataire n'est enregistré.
La restauration conserve les mesures historiques de l'archive, sans les
transformer en nouvelle observation ni envoyer une notification.

The existing periodic health collector (when enabled) captures at most one
quick summary per UTC hour and one deep summary per UTC day only after a new
authorized activation observation. No extra native call or backfill is performed.
The daily summary aggregates the preceding 24 hours of observed evidence.
Web and MCP reports display up to 24 hourly and 7 daily actual captures; missing
slots remain missing. Retention: 90/730 days, global bound, local maintenance
even when collection is disabled. Historical archive data is not a new observation.

### Filtres et export d’incidents / Incident filters and export

Le centre Web et `list_source_incidents` acceptent des filtres exacts combinables
`code`, `severity` et `status`, en plus de la période. Le comptage, les groupes
et les 100 lignes récentes portent tous sur les épisodes filtrés avant limites.
L’export JSON Web relit le rapport autorisé avec les filtres choisis et télécharge
localement les champs normalisés, le total et l’indicateur de troncature ; il ne
contient pas les acteurs, titres ou données natives. Aucun contact externe.

Web and MCP filter the authorized activation before counting, grouping and the
100-row cap. Web JSON export performs a fresh authorized read and includes the
exact filters, total and truncation marker. It does not imply a complete
export when the cap is reached.

### Incidents par transfert masqué / Masked per-transfer conditions

Quand le collecteur autorisé voit une première page complète non filtrée, les
identités natives strictement vérifiables (film ou épisode exact + identifiant
de téléchargement + date d'ajout et protocole) sont transformées par HMAC dédié
à l'installation, la source et son activation. Seules les empreintes privées
et l'état normalisé permettent de dédupliquer les épisodes blocage, échec et
stagnation possible. Aucun identifiant natif, titre, chemin ou empreinte n'est
exposé dans les rapports ou exports. Les observations partielles, identités
ambiguës et arrêts n'inventent pas de résolution. La disparition dans une file
complète avec toutes les identités établies ou la disparition observée de la
condition clôt uniquement « condition non observée », pas un transfert réussi.
La stagnation ne peut être écartée sur une simple rupture de continuité : il
faut constater la progression exacte, le changement d'état ou l'absence vérifiée.
Le filtre `scope: "transfer"` distingue ces épisodes des agrégats source
(`scope: "source"`), notamment dans `list_source_incidents` et le Web. Les
comptages d'épisodes ne représentent pas un nombre de téléchargements distincts.
Réactivation, changement de portée/clé et restauration interrompent les épisodes
ouverts; 366 jours de rétention des épisodes clos, cap local (64 ouverts par
source et 200 000 au total), données non exhaustives. L'acquittement est local,
MFA et grant exact, sans effet sur le transfert. Les notifications agrégées
existantes restent seules envoyées, pas de duplication par transfert.

Exact per-transfer condition identities are installation/activation-scoped
HMACs; only masked episodes are exposed. A missing or ambiguous identity,
partial page or gap cannot establish recovery. Scope filters separate source
aggregate and transfer episodes, without claiming native completion or import.
Closed episodes retain 366 days, with bounded open and global counts.
