# Lire les résultats de compatibilité Arr

Dans [Arr compatibility](https://github.com/valcriss/ArrPilot/actions/workflows/sonarr-compat.yml),
ouvrir une exécution puis son onglet **Summary**. Les trois jobs comparent Sonarr seul, Radarr
seul et les deux ensemble. Le résumé indique les versions épinglées et le résultat propre à
chaque étape : installation, compilation, vérification des binaires et lecture via les adaptateurs.

Un binaire affiché est une version prévue pour le test, pas une preuve de réussite. Seule
la ligne **Isolated adapter read** à **Passed** atteste la lecture. **Failed**, **Not run** et
**Cancelled** distinguent un échec, une étape non exécutée et une interruption. Une interruption
du runner avant la rédaction du résumé peut empêcher son affichage : consulter alors l’état du job.

La lecture se déroule sur des données jetables, sans autre interface réseau que la boucle locale.
Elle ne valide ni une autre version, ni des identifiants ou instances réels, ni le MCP distant, ni
les écritures Arr ou les téléchargements de médias.

## Matrice des preuves

La [matrice versionnée](../apps/server/test/arr-compatibility-matrix.json) sépare la version
de l’application testée de l’API utilisée (préfixe `/api/v3`). La surface ArrPilot est
l’adaptateur local de recette en lecture seule, pas une déclaration de prise en charge
de toute l’API v3. Les chemins listés concernent les scénarios individuels ; un chemin
listé n’implique pas que tous ses paramètres ou toutes ses réponses soient vérifiés.

- **Sonarr seul** : état, séries, épisode surveillé sans fichier et file vide ou indisponible.
- **Radarr seul** : état, films et film fictif sans fichier, profils par défaut, collections
  vides et file vide ou indisponible.
- **Références (Sonarr et Radarr)** : profils natifs valides, liste de dossiers racines
  effectivement vide après installation neuve, et lectures refusées qui ne sont pas
  interprétées comme des listes vides. Aucun dossier n’est ajouté, aucun chemin réel lu.
- **Ensemble** : un identifiant natif identique ne mélange pas série et film. Radarr reste
  visible si Sonarr s’arrête ou si son droit de lecture est retiré. Ce scénario ne rejoue
  pas tous les contrôles individuels.

Le banc isolé lit les versions prévues dans cette matrice, vérifie les versions fournies
par la CI avant de lancer les processus, puis les compare à celles renvoyées par
les binaires. Une vérification OpenAPI complète reste à faire.

### Qualification native de l'ajout groupé Sonarr (en attente de résultat CI)

Le [nouveau scénario isolé](../apps/server/test/native-sonarr-batch-proof.mjs) réutilise le binaire Sonarr épinglé, le réseau limité à la boucle locale et les métadonnées fictives, sans source ou indexeur réel. Il prépare un lot ordonné de quatre identités exactes : un doublon observé, un nouvel ajout accepté, un ajout dont la réponse native 201 est volontairement perdue par le banc, et un dernier élément qui doit rester intact. Le test exige deux POST au total, vérifie les séries et épisodes non surveillés et sans fichier, relit les reçus après réouverture SQLite et confirme l'inscription incertaine par une lecture positive (sans réémettre de POST). La file, l'historique et les commandes de recherche doivent rester vides. L'adaptateur TLS n'autorise que les identités fictives et paramètres d'ajout non surveillé exacts. Le test local de l'adaptateur et les scénarios Web/MCP synthétiques ne sont pas une preuve d'exécution de ce scénario natif ; seul le résultat vert du même job CI sur la révision exacte permettra de le qualifier.

## Contrôle OpenAPI ciblé

Le [relevé versionné](../apps/server/test/arr-openapi-read-lock.json) indique les fichiers
officiels, leurs licences et leurs empreintes Git, ainsi que les treize lectures pour
lesquelles une méthode GET avec réponse 200 est documentée. Il ne contient pas les
spécifications intégrales.

La CI compare le relevé à la matrice sans télécharger les spécifications. Pour rejouer
le contrôle sur les originaux, télécharger les deux fichiers depuis les liens du relevé
(bouton **Raw**, sans convertir la fin des lignes), puis lancer depuis la racine :

```bash
ARR_SONARR_OPENAPI=/chemin/sonarr.json ARR_RADARR_OPENAPI=/chemin/radarr.json \
  node --test apps/server/test/arr-openapi-read.test.mjs
```

Le test vérifie les empreintes exactes, la version OpenAPI et la présence de chaque GET 200.
Il n’ouvre aucune connexion ; il ne valide ni le détail des schémas de réponse, ni une
version non épinglée. Les tests isolés sur binaires restent la preuve du comportement.

Pour les lectures qui utilisent des paramètres de requête, le relevé couvre également
`seriesId` pour Sonarr et `page` et `pageSize` pour les files des deux applications. La
relecture des originaux vérifie que ces paramètres sont déclarés dans la requête et de
type entier ; la recette HTTP locale vérifie les noms et les valeurs effectivement émis.
Cela ne valide pas les paramètres que l’adaptateur n’utilise pas.

Le relevé couvre aussi les tableaux JSON des catalogues et les types des champs utilisés
par ArrPilot : `id`, `title`, `year` et `monitored` pour les séries et les films,
plus `hasFile` pour les films. Les fixtures locales vérifient qu’un champ de cette
projection manquant ou mal typé rend la lecture indisponible, tandis qu’un champ
supplémentaire est ignoré. Ce sont des exigences d’ArrPilot, pas une affirmation que
les spécifications officielles rendent tous ces champs obligatoires.

Le même contrôle couvre le tableau des épisodes Sonarr, ainsi que la page et les lignes
des files Sonarr et Radarr. Il vérifie les champs et états utilisés par le lecteur, pas
tous ceux décrits par OpenAPI. Une file complète et vide confirme l’absence de transfert ;
une file partielle, un état inconnu ou un transfert sans identifiant exploitable ne permet
pas cette conclusion. Les tests ne déclenchent aucun transfert.

## Examiner un fichier OpenAPI candidat

Depuis la racine du dépôt, sur un fichier JSON déjà présent sur ta machine :

```bash
node apps/server/test/arr-openapi-candidate.mjs sonarr /chemin/sonarr-candidat.json
```

Remplacer `sonarr` par `radarr` pour l’autre application. Le rapport JSON distingue :

- `no-difference-found` (0) : aucun écart détecté sur les lectures couvertes ;
- `review-needed` (1) : vérifier les chemins, paramètres ou formes de réponse signalés ;
- `not-analyzed` (2) : fichier local illisible, JSON invalide ou mauvais argument.

Un changement de référence de schéma est signalé pour examen, même si les champs sont
identiques. Une comparaison sans écart ne vaut pas validation du logiciel candidat :
la commande ne télécharge rien, ne contacte aucune instance et ne lance aucun binaire.
Le contrôle des originaux épinglés conserve la vérification stricte de leur empreinte.

Radarr seul vérifie aussi la lecture de la liste de fichiers d’un film fictif connu
(`GET /api/v3/moviefile`). Une réponse vide autorisée ne fournit ni fichier ni résolution
observée ; une clé de test refusée ne produit pas de liste vide. Le paramètre `movieId`
est documenté comme tableau d’entiers ; ce scénario envoie une seule valeur. Aucun fichier
média n’est créé, mesuré ou téléchargé.

Un second scénario fait évoluer le même film fictif sans fichier : Radarr est arrêté,
le banc ajoute une seule ligne de métadonnées fictives à sa base SQLite jetable, puis
la relit. Le Web et le MCP doivent associer la résolution déclarée (1080p) au même film,
sans le compter comme manquant, et ne plus la montrer après retrait du droit. Le chemin
fictif ne désigne aucun fichier créé ; la résolution n’est pas une mesure du contenu.
Si seule la lecture de la liste de fichiers est refusée, les deux interfaces gardent ce
film présent et affichent une qualité inconnue, sans réutiliser le 1080p précédent. La
lecture suivante avec la bonne clé de test retrouve le 1080p déclaré.

### Recette mixte Web et MCP OAuth

Le test de compatibilité mixte démarre les deux binaires épinglés dans le
même espace réseau limité au loopback. Il se connecte au Web de test avec
le second facteur, approuve explicitement les deux sources, puis utilise
le client du SDK MCP avec un jeton obtenu par code et PKCE. L’API Web
privée et le MCP doivent s’accorder sur les catalogues, l’agenda, ses
statistiques et le diagnostic des sources. Le contrôle couvre un
catalogue vide disponible, le peuplement synthétique, le retrait d’une
source et l’indisponibilité de Sonarr sans interruption côté Radarr.
Les données sont jetables et aucun outil d’écriture ou de téléchargement
n’est appelé. La recette ne couvre pas Claude ou ChatGPT à distance,
un proxy public, ni une installation cliente.

## Contrat de recherche en recette

Le banc Web/MCP peut injecter un répondeur jetable qui imite les réponses
des API v3 [Sonarr](https://github.com/Sonarr/Sonarr/blob/develop/src/Sonarr.Api.V3/Series/SeriesLookupController.cs)
et [Radarr](https://github.com/Radarr/Radarr/blob/develop/src/Radarr.Api.V3/Movies/MovieLookupController.cs).
Il reçoit la référence exacte de la source, un chemin GET fixe et un seul
paramètre `term` encodé. L’année et l’identité TVDb/TMDb sont vérifiées
localement sur les résultats. Un résultat vide est distinct d’une erreur
HTTP, d’une réponse non JSON ou d’un format invalide.

Ce test n’active pas la recherche native : aucun appel aux fournisseurs
de métadonnées ni aux instances réelles. Le répondeur ne reçoit ni URL
d’installation ni clé API. La présence en bibliothèque, le profil et le
dossier restent des observations séparées liées à la source autorisée.

### Comparaison de résultats en recette isolée

Le harnais `--dual-arr` compare le même film Radarr ou épisode Sonarr
depuis le Web privé et l’outil MCP `compare_isolated_arr_releases`.
Le scénario Chromium authentifié vérifie la même réponse sur les
deux surfaces. Dans les lignes des films ou épisodes manquants, le bouton
« Comparer les résultats » ouvre le détail de recette, sans saisie d’un
identifiant natif : le serveur résout la cible dans le catalogue et vérifie
qu’elle n’a pas changé pendant la requête. Aucun écran de production.

La source est imposée par le type de cible. Une requête Sonarr utilise
l’identifiant de l’épisode après vérification de la série, de la saison
et du numéro ; une requête Radarr utilise l’identifiant du film après
vérification de la correspondance TMDb. Les versions, les cibles et les
autorisations sont relues avant et après. Les routes GET ciblées sont
décrites dans les contrôleurs épinglés de
[Sonarr 4.0.20.3014](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Indexers/ReleaseController.cs)
et [Radarr 7.0.3.10918](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseController.cs) ;
le test Web/MCP utilise des réponses fictives. Un contrôle séparé lance
aussi chaque binaire épinglé avec un catalogue jetable, dans un espace
réseau sans route externe. Son seul flux de résultats est un serveur
de test sur boucle locale, sans lien téléchargeable, client de
téléchargement, RSS ni recherche automatique. Le même lecteur GET
ciblé observe une réponse non vide issue du binaire, puis une réponse
vide lorsque le flux de test renvoie volontairement zéro résultat.
Une clé refusée n'atteint pas le flux ; ni la file ni l'historique ne
contiennent de transfert et le lien factice n'est jamais demandé.
Le contrôle fait ensuite répondre au même flux par HTTP 503 et vérifie
que la demande l'a atteint. Sur les deux versions épinglées, le GET
natif renvoie alors exactement le même résultat vide que lorsque le
flux répond correctement sans résultat. Le caractère vide ne prouve
donc ni le bon fonctionnement du flux ni l'absence de correspondance.
Ce résultat concerne les deux versions et le scénario contrôlés,
pas toutes les pannes possibles d'une installation réelle.

L’ordre natif est conservé. Un candidat hors cible ou ambigu compte
comme non vérifié, pas comme un résultat vide. Les packs restent
distincts des épisodes seuls. Le score, la taille et la qualité restent
inconnus s’ils ne sont pas déclarés ; ni URLs, ni GUID, ni références
d’exécution ne sont renvoyés. Aucune commande de téléchargement ou de
mise en file n’est exécutée.

La fenêtre de recette et l’outil MCP `read_isolated_arr_release_page`
permettent aussi de filtrer ou de paginer une même observation pendant
15 minutes (10 lignes par défaut, au plus 30). La première page ouvre
la session ; les suivantes renvoient le même ordre de la source, sans
relancer la recherche. Les filtres distinguent tous les résultats,
les cibles exactes acceptées, les rejets et les packs. Un filtre sans
correspondance ne signifie pas que le flux est vide ; le compteur de
lignes non vérifiées concerne toujours l’observation initiale. La
réponse paginée indique `feedHealth: "unverified"` ; le message Web
distingue la réponse vide, qui ne confirme pas la santé du flux,
d'une indisponibilité détectée ou d'un filtre sans correspondance.

La session est gardée uniquement en mémoire dans le harnais. Elle est
liée au compte, à la session Web ou au jeton MCP de test, aux droits et à
l’identité native de la cible. Chaque page revérifie ces conditions ;
une référence expirée, étrangère ou devenue invalide ne renvoie aucune
ligne. Les références ne permettent ni choix d’un candidat pour une
action, ni mise en file, ni téléchargement.

Le scénario mixte relie également le POST Web authentifié et l’outil
MCP OAuth à la lecture des binaires épinglés, sur ces seuls flux locaux.
Il compare l’épisode Sonarr et le film Radarr, vérifie que les pages
suivantes ne relancent pas de recherche et refuse les références
croisées Web/MCP ainsi que l’accès après retrait du droit. Sur les
mêmes sources, une réponse vide et un HTTP 503 du flux restent sans
attestation de bon fonctionnement. Ce contrôle utilise le contrat
HTTP privé et le client MCP de recette ; l’affichage du navigateur est
vérifié séparément sur les réponses de test.

### Suivi d’un reçu de film simulé

Dans le harnais de recette, le bouton de suivi sous le reçu de film
et l’outil MCP `read_demo_film_release_followup` consultent le même
scénario Radarr fictif. Seul le compte propriétaire du reçu peut le
lire ; le droit sur la source et l’identité du film sont revérifiés.
Les étapes observées dans une fenêtre bornée, dont la file et l’import,
ne prouvent pas la présence du fichier. Une preuve indépendante et
liée au même reçu est nécessaire. Les preuves contradictoires ou
indisponibles restent signalées comme telles. Aucun fichier n’est
créé et aucune demande de transfert n’est envoyée.

### Suivi d’un reçu groupé d’épisodes

Le Web privé et `read_demo_episode_batch_followup` affichent les
observations de recette dans l’ordre du reçu groupé, sans modifier
le reçu ni lancer de transfert. Le lot conserve l’identité exacte
de chaque épisode et du résultat confirmé ; un événement d’un
autre résultat ne remplit aucune étape. L’import et la preuve de
fichier restent indépendants. Une source indisponible n’efface pas
l’observation d’un autre épisode, mais une perte de droit sur le lot
empêche de restituer les preuves.

Dans le suivi privé d’une demande de film de recette, la file est une
observation distincte de l’historique, de l’import et du fichier. Une page
complète peut être vide, contenir la demande exacte, ou ne contenir que
d’autres demandes. Une page incomplète, contradictoire ou indisponible
reste non vérifiée. Le Web et le MCP rendent uniquement cet état, sans
identifiant de file, et ne déclenchent aucune action. Les lignes sont
fictives : elles ne démontrent pas une corrélation des demandes
avec une file Radarr réelle.

Le reçu groupé applique la même lecture à chaque épisode de recette
dans l’ordre confirmé. Une preuve trouvée pour un membre ne remplit
pas les cases des autres. Une page partielle sur une source donne
« état non vérifié » pour cette ligne, tout en préservant les preuves
indépendantes des autres membres autorisés. Une perte de droit bloque
la restitution du lot et aucune ligne brute de file ne sort du banc.

### Historique natif isolé : événement de catalogue, pas preuve de reçu

Le banc teste en lecture seule l’historique paginé ciblé des binaires
épinglés [Sonarr](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/History/HistoryController.cs)
et [Radarr](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/History/HistoryController.cs).
Un jeu jetable distinct, sans indexeur ni client de téléchargement,
contient des événements fictifs insérés hors ligne pendant l’arrêt du
binaire. La lecture cible un film ou un épisode ; page vide, page
tronquée et refus d’accès ne sont pas assimilés. Une ligne d’un autre
média rend la preuve non vérifiée.

Le résultat ne livre que des catégories d’événements. Un import présent
dans l’historique ne vérifie pas le fichier. Un événement enregistré
pour ce média ne prouve pas qu’il provient d’un reçu ArrPilot. Ce banc
n’ajoute aucun outil Web/MCP, transfert, commande Arr ou preuve de
corrélation avec un reçu.

Dans le parcours privé de recette, cette consultation a son propre
bouton Web et son propre outil OAuth MCP en lecture seule. La source et
l’identité du média sont contrôlées avant et après lecture. La sortie ne
change ni le reçu de simulation, ni l’état de la file ou du fichier.
Le banc mixte vérifie les refus après retrait du droit et l’accès à la
source qui reste autorisée.

Une seconde campagne mixte, indépendante de celle de recherche, peuple
hors ligne les historiques fictifs des deux instances. Les comptes déjà
autorisés lisent les mêmes catégories via Web privé et MCP OAuth SDK.
L’historique Sonarr dépasse ensuite la limite d’une page : les deux
lecteurs retirent ses catégories au lieu de présenter la page tronquée
comme complète. Radarr garde ses propres preuves, y compris après retrait
du droit Sonarr puis arrêt du binaire. Les tables des indexeurs et
des clients de téléchargement de ces instances restent vides.

### Transfert Docker privé : preuve native sur Linux AMD64 et ARM64

Sur chaque architecture, le scénario de transfert exige les deux binaires
officiels épinglés, vérifiés par SHA-256 avant de rejoindre le moteur vierge. Ils tournent sans
privilège dans son réseau isolé, sans route par défaut et avec des bases
jetables. Le proxy HTTPS de test ne transmet que les GET d’état et de
catalogue vers ces deux processus locaux. Les données fictives sont préparées
hors ligne avec les mêmes jeux que le banc de compatibilité.

Le kit extrait du ZIP transmis doit lire une série native et un film natif
sans fichier. Après arrêt de Sonarr, la lecture Radarr doit encore fonctionner.
Le MCP local doit lire les deux catalogues natifs sans dépasser les sources
autorisées. Un binaire manquant ou invalide fait échouer le scénario : aucun
remplacement silencieux par des réponses simulées. Ce banc ne valide ni
Docker Desktop, ni un client MCP distant, ni un téléchargement de média.

### Media-scoped native evidence (read-only)

For the pinned native Sonarr/Radarr controllers, GET `/api/v3/series/{id}`
or `/api/v3/movie/{id}` verifies the explicitly selected native identity.
The paged queue and history use the native `seriesIds`/ `movieIds` filters,
not a string match against the release title. Every record must match
the selected native identity before a page can be returned. Read budgets,
approval and binding revalidation still apply; a failed page is not empty.
Current file declarations, queue entries and history events remain
independent observations for the same media. Exact native transfer links are
limited to the two returned pages as described below.

References: [Sonarr queue](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Queue/QueueController.cs),
[Sonarr history](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/History/HistoryController.cs),
[Radarr queue](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Queue/QueueController.cs),
[Radarr history](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/History/HistoryController.cs).

### Native queue telemetry and page-local statistics

The pinned `QueueResource` exposes `Added`, `EstimatedCompletionTime`,
`Size`, `Sizeleft`, `Protocol`, `Quality`, `Status`,
`TrackedDownloadState` and `TrackedDownloadStatus`. Only known enums,
resolution and coherent timestamps/sizes are used. Free-form status or
error messages, client names, output paths and download IDs are omitted.
A native ETA is retained only for an active transfer with positive coherent
remaining bytes and a future date relative to observation. No throughput
or stagnation is estimated from one reading.

Page statistics are explicitly scoped to currently returned rows,
not deduplicated; native total records remain separate. Known byte sums
are bounded safe integers (overflow is unknown), and history counts/date
range refer only to the current page; no success ratio is inferred.

References: [Sonarr queue resource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Queue/QueueResource.cs),
[Sonarr tracked states](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Download/TrackedDownloads/TrackedDownload.cs),
[Radarr queue resource](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Queue/QueueResource.cs),
[Radarr tracked states](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/Download/TrackedDownloads/TrackedDownload.cs).

### Native queue/history filters

The pinned queue controllers take `status` and `protocol` before
pagination. The history controllers take numeric `eventType`; the
source-specific mapping matters (Sonarr removal/rename/ignored are
5/6/7; Radarr removal/rename/ignored are 6/8/9). Folder imports are
2 for Sonarr and 7 for Radarr. Each requested value is allowlisted,
each returned row is checked against the exact native filter, and
`appliedFilters` is validated against the read parameters even when
the page is empty. Source binding, media identity scope, byte limits
and maximum 100 pages remain unchanged. No date-range endpoint with
unbounded results is used.

References: [Sonarr history enum](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/History/EpisodeHistory.cs);
[Radarr history enum](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/History/History.cs).

### Exact native transfer links on current pages

The pinned queue and history resources expose a native `DownloadId`. On the
same approved source and media, a queue row and a grab/import/failure/ignored
history event can be linked by exact `DownloadId` plus `MovieId` (Radarr) or
`SeriesId` and `EpisodeId` (Sonarr). A missing or malformed ID, pack without a
specific episode, or duplicate queue identity is not linked. Equal titles,
relative timing and file presence are not identity evidence. Raw IDs and
per-read keyed fingerprints never leave the server; output references only
queue and event row IDs already visible on the two pages. Coverage and
ambiguity counts are page-local, not total transfer counts. An unavailable
page cannot produce links, and no link does not prove a transfer absent.
These are native observations, not proof of an ArrPilot command, client
completion or physical file presence. No additional HTTP request is made.

Références : [Sonarr queue](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Queue/QueueResource.cs),
[Sonarr history](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/History/HistoryResource.cs),
[Radarr queue](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Queue/QueueResource.cs),
[Radarr history](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/History/HistoryResource.cs).

### Related history events when the queue is empty or unavailable

`nativeEventGroups` joins eligible events on a single native history page by
exact reported transfer and film/episode identity. It does not depend on a
queue read or a matching title. Only groups of at least two events are
returned; eligible/known/singleton counts explicitly describe page coverage.
The group exposes visible event IDs, observed event types, the count of dated
events and their date range. `eventSpanSeconds` is the interval between the
reported event timestamps only when all are known, not a transfer duration.
Import, failure and ignored outcomes remain separate, even when reported for
the same identity; no last event is treated as final state or proof of a file.
An absent group, queue disappearance or an unavailable page does not prove
success, failure or absence. No durable identity or raw download ID is exposed,
and the grouping is not a unique transfer count across pages or sources.

### Voluntary comparison of two native queue observations

`read_local_arr_download_queue` accepts optional `comparison: {}`. A fresh
page can return an opaque encrypted `observationRef`. Submit
`comparison: { baseline: observationRef }` for a new authorized read on the
same source, binding revision, page and native filters. The reference is
bound to the actor and exact Web session or currently verified OAuth grant;
no raw native ID or reusable fingerprint is exposed. Reference storage is
client-held only, no collection cadence or server history is introduced.
The current runtime and existing session/grant lifetime determine validity;
restart, scope mismatch, tampering, or revoked/expired consent cannot reuse it.
The short local OAuth trial grant lasts five minutes, so it cannot establish
a two-hour risk in that grant. The existing Web session permits longer
manual observations; no authorization lifetime is extended.

Only one exact native identity per page can be compared, with the same known
native addition date, coherent equal total bytes, positive remaining bytes,
and active downloading state with OK native attention at both samples.
A decrease of remaining bytes gives net moved bytes, average estimated rate
and remaining time assuming that same average rate, not instantaneous
throughput. The monotonic elapsed milliseconds are used; wall-clock reversal,
short intervals, a reset counter, pause, ambiguity or missing identity leave
comparison unavailable/insufficient. Two samples at least 2 h apart with no
net change indicate possible stagnation, not continuous inactivity. Native
ETA remains separate. No conclusion is inferred from disappeared rows. No
background polling, automatic alerts, client access or writes are added.

### Private interactive release observation (Sonarr / Radarr)

On an explicitly approved local source, Web and the private OAuth MCP tool
`search_local_arr_release_page` accept an exact native film ID (optionally
pinned to its TMDb ID), or series ID, season and episode (optionally pinned to
the native episode ID). A fresh search resolves those coordinates before the
native GET `/api/v3/release?movieId=…` or `?episodeId=…`. Clicking Search or
calling the tool without a session ID is an explicit interactive operation:
Arr may query its configured indexers. No direct indexer or download-client
request, grab, command, addition or monitoring change is made by ArrPilot.

The first 120 rows of the bounded (1 MiB) response retain native order;
omitted/malformed/foreign rows and truncation are reported. The default
compatible filter excludes rejected, temporary, unverified and wider-pack
rows. All, rejected and pack views are explicit. Only mapped identity,
allowlisted display metadata, native decision, quality, size, score and
rejection count are projected; URLs, GUIDs and raw rejection reasons are not
returned. An empty native result does not establish indexer health. A new search
has an overall 90-second deadline, with at most two concurrent searches per
account and three per source. Ordinary read timeouts remain unchanged.
Pages/filters reuse the redacted observation for up to 15 minutes within the
same verified actor, source, binding revision and Web session or OAuth grant;
shorter authentication lifetime takes precedence. Expiry or revocation fails
closed. The observation is runtime-local and is not a download-selection
capability.

Native API references: [Sonarr v4.0.20.3014 ReleaseController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Indexers/ReleaseController.cs)
and [ReleaseResource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Indexers/ReleaseResource.cs);
[Radarr v7.0.3.10918 ReleaseController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseController.cs)
and [ReleaseResource](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseResource.cs).
The isolated empty-search rehearsal has no configured indexers. It cannot
establish real indexer availability, positive native results or download
permission.

#### Native observation details and explicit comparison

The private release observation projects Arr's reported release group,
publication timestamp, language names and quality source when present. These
are reported release metadata, not media-file inspection. Unknown values
remain null; unrecognized or unsafe text is not copied. Rejection reasons
are displayed only when they exactly match a static message in the pinned
decision specifications (e.g. blocklisted, sample, protocol disabled, quality
upgrades disabled). Their original text is retained verbatim from an
allowlist, with a French translation in Web. Dynamic or unrecognized reasons
remain counted but are not exposed, because they may embed private data.
See the pinned [Sonarr specifications](https://github.com/Sonarr/Sonarr/tree/v4.0.20.3014/src/NzbDrone.Core/DecisionEngine/Specifications)
and [Radarr specifications](https://github.com/Radarr/Radarr/tree/v7.0.3.10918/src/NzbDrone.Core/DecisionEngine/Specifications).

Within a current verified observation, compare two **distinct native ranks**
with the Web panel or `compareRanks: [first, second]` on a cached MCP page.
The comparison retains both original native decisions (including rejected
and wider packs), and reports signed second-minus-first deltas for size,
native custom-format score and resolution; unknown remains unknown.
Comparison works across presentation pages without a new Arr GET, including
an explicitly chosen rejected row. An omitted or absent rank yields
unavailable, and expiry, binding or consent changes remain fail-closed.
It neither reranks nor authorizes a search, download or change to a profile.
It does not compare the existing imported file.

The packaged mixed compatibility rehearsal uses only isolated native
Sonarr/Radarr and loopback fictional Newznab feeds. The positive scenario
uses the actual encrypted draft/approval binding, with Web 2FA and a
separate OAuth PKCE SDK session; attempted crossed access and cached
comparison are checked, and no transfer has content or is triggered. It
does not exercise personal indexers, download clients or real media.

#### Explicit comparison with the current declared file

With a valid private release viewing session, Web or MCP may request
`compareFileRank` for one native release rank (mutually exclusive with
`compareRanks`). The earlier release decision is not refreshed and is not
a grant to download. The read-only flow verifies the source and exact
media identity, derives the numeric file ID ONLY from Arr's current movie
or episode resource, checks the exact file resource, and re-reads the
media pointer before showing any file data. The Sonarr series episode
list also verifies that the file is referenced by only one episode.
No local filesystem access, arbitrary URL, file path, direct indexer call
or fresh interactive search is used. Missing/ambiguous/shared/changed
file or wider pack is not equivalent to an observed individual-file
comparison. A rank absent from the cached observation triggers no read.

File metadata is declared by Arr, not independently verified on disk.
Size, quality and quality-resolution, native custom-format score and
languages are compared with the earlier observed candidate; signed
differences are candidate minus file, unknown values remain null.
File media-info resolution, when present, is separate from the quality
label resolution. This only describes the observed file; a native
upgrade may replace it, and an earlier candidate decision is not a new
approval. The operation retains account/source quotas, revalidates the
binding and session before and after the read, and does not extend the
viewing-session lifetime.

Pinned resource references:
[Sonarr EpisodeResource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Episodes/EpisodeResource.cs),
[EpisodeFileController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/EpisodeFiles/EpisodeFileController.cs),
[EpisodeFileResource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/EpisodeFiles/EpisodeFileResource.cs);
[Radarr MovieResource](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Movies/MovieResource.cs),
[MovieFileController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/MovieFiles/MovieFileController.cs)
and [MovieFileResource](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/MovieFiles/MovieFileResource.cs).

#### Explicit preparation of a release selection

A private viewing session also supports an explicit `prepareRank` (exclusive
of both comparison actions). This performs a new interactive search through
the approved Arr source, so its configured indexers may be queried again.
Do not perform it automatically, for a rejected/temporary/unverified row,
for a pack, or after the viewing session has expired.

The pinned
[Sonarr ReleaseResource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Indexers/ReleaseResource.cs)
and
[Radarr ReleaseResource](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseResource.cs)
provide native GUID and indexer ID. A runtime-only HMAC over those values
and the exact target is retained privately alongside each observation.
Sonarr additionally requires a single mapped episode with exact native ID
and season/episode numbers. The original and current response must have
complete bounded identity coverage and one matching identity. The fresh
rank may differ; title similarity is never a substitute. The same source,
account, grant, revision, target and viewing-session lifetime are checked
again after the native read. No raw GUID, URL, fingerprint or indexer ID
is returned. An absent, ambiguous, changed or rejected row is not silently
replaced. An empty response cannot distinguish feed outage from absence.

A `revalidated` receipt is informational only: `duplicateCheck:
"not-proven"` and `execution: "not-authorized"` remain explicit. It is
not an execution capability, does not extend the viewing session, and no
command or download is issued. An eventual grab must independently validate
write authorization, duplicate evidence, exact selection and confirmation.

#### Scoped selection receipt and bounded duplicate evidence

A successful `prepareRank` now returns an opaque `preparationRef` and an
indicative expiry, limited to five minutes and never beyond the original
viewing session. At most ten references per session are retained in memory;
a fresh explicit preparation of the same rank supersedes its old reference.
Expiry, a different account/source/grant/revision/target, process restart or
cache eviction makes a reference unavailable. The reference is not an
authorization or a download capability.

After the user explicitly confirms this exact selection, Web or MCP may pass
`confirmPreparationRef` with the original session ID (not together with any
action rank). ArrPilot rechecks admission and the target before and after the
first native queue and history pages (25 records each). Sonarr pages are
scoped to the series; matching evidence still requires the exact episode.
The receipt identifies this filter. It does not re-search
indexers. For a reported torrent v1 hash, a matching torrent download ID on
the exact same media is evidence on the observed page. A prior native
`grabbed` event may also contain the same GUID, indexer **name** and protocol;
this is reported-reference evidence, not proof of the same indexer ID or
of completed transfer. Both are conservative blockers. Unknown/missing
identities, other media/episodes, other protocols and inconsistent fields do
not establish a match. Usenet IDs are never inferred from release GUIDs.
No raw GUID, hash, download ID, URL or internal fingerprint is returned.

The pinned
[Sonarr HistoryService](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/History/HistoryService.cs)
and
[Radarr HistoryService](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/History/HistoryService.cs)
record GUID, indexer name and protocol on grabbed events.
The pinned [Sonarr qBittorrent adapter](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Download/Clients/QBittorrent/QBittorrent.cs) uses a torrent hash as the native download ID.
An equal hash is treated only as positive observed evidence, never assumed
to exist for every client or protocol.

The receipt distinguishes matching evidence from not-proven, reports the
page counts and unavailable/truncated coverage, and records the explicit
selection or its blocked status. It retains the earlier compatibility
decision as historical evidence only. A matching receipt is replayed
idempotently within the authorized session; concurrent confirmations of
the same reference do not produce multiple receipts or native reads.
This is session-local (not a durable command register); no Arr command is
issued, execution remains unauthorized, and no absence of duplicates or
write permission is asserted.

#### Durable command journal boundary

ArrPilot has an internal, lease-scoped SQLite command registry and one-time
admission protocol (see [SQLite foundation](sqlite-foundation.md)).
This is distinct from the private release viewing/selection receipt.
The existing read-only Web and MCP surfaces do not create or dispatch
native commands. Only an internal mock transport is exercised in the
command-protocol integration test. A recorded intent, dispatch admission,
adapter acknowledgment, ambiguous result and actual transfer/import/file
are separate evidence. Disabled private drafts cannot acquire write
admission. Restored installations hold command writes pending reconciliation;
no automatic retry, real connection or grab is provided by this registry.

### Selected transfer history across native pages

Both pinned history controllers accept `downloadId` and exact media scope
(`movieIds` for Radarr; `seriesIds` plus `episodeId` for Sonarr), before
pagination. An explicit visible event selection re-reads the bounded original
page, then requests the exact same native transfer and film/episode identity.
The caller cannot provide a native download ID. The server refuses the entire
response if a record violates the scoped identity; totals are never computed
by filtering a page locally. No raw transfer ID, paths or source data are
exposed. A missing/stale anchor or a refused read is unavailable, rather than
proof of absence. Unlike same-page groups this supports a bounded walk through
the transfer's own history. It establishes neither command correlation nor
final state/file presence.

Pinned source: [Sonarr HistoryController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/History/HistoryController.cs),
[Radarr HistoryController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/History/HistoryController.cs).
Native compatibility tests seed 26 fictional events offline and prove an
anchor on page 2 can retrieve the two exact matching events, before pagination.
The packaged Web/OAuth MCP test uses a fictional reply on the approved TLS
relay, with the native endpoint behavior verified separately. No native Arr
command, client access or actual download is involved.

The same related-history query can start from an explicit queue row selection
(`relatedTo: { page, queueId, filters? }`). The approved native queue page is
freshly read with its original status/protocol filters. Its exact row ID
must be present and have a unique transfer and film/episode identity on that
page. Missing or moved rows, ambiguous identity, packs without an exact
episode, revoked admission and mismatched native history pages are refused.
The queue selection is not persisted as a command correlation. The packaged
Web/OAuth MCP test exercises both queue and history anchors through fictional
TLS-relay responses; the native history filtering itself is tested separately
against both pinned applications.

### Native wanted and cutoff pages

The pinned Sonarr and Radarr APIs both support `GET /api/v3/wanted/missing`
and `GET /api/v3/wanted/cutoff`, paged and natively filtered by `monitored`.
For Sonarr, request `includeSeries=true` to validate effective monitoring
and exact series identity; Radarr's `isAvailable` is a native availability
declaration. Rows must agree with the requested monitored scope and
missing/present file declaration. The bounded TLS JSON read uses its shared
1 MiB ceiling; over-budget responses remain unavailable, never truncated.
Inconsistent or malformed pages are
unavailable, not empty. Cutoff membership is native evidence, not a local
quality ranking or a physical file check. The projection preserves unknown
dates and availability; summaries describe the current page only. No
client/indexer/command call is made.

Pinned sources: [Sonarr missing](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Wanted/MissingController.cs),
[Sonarr cutoff](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Wanted/CutoffController.cs),
[Radarr missing](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Wanted/MissingController.cs),
[Radarr cutoff](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Wanted/CutoffController.cs).

### Descriptive native quality profiles

Both pinned `GET /api/v3/qualityprofile` resources expose profile ID, upgrade
flag, cutoff ID, ordered quality/group members and custom format score targets.
The private profile detail retains native order and allowed flags, resolves the
cutoff only to a unique native top-level quality/group, and preserves unknown
or unverifiable scores. No scoring engine, compliance claim or profile write
is introduced; the wanted view can open the same-source declared profile.

Pinned primary source: [Sonarr QualityProfileResource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Profiles/Quality/QualityProfileResource.cs)
and [Radarr QualityProfileResource](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Profiles/Quality/QualityProfileResource.cs).

For a media-specific declared-file review, the same private tool accepts an
exact target instead of a profile ID. It resolves the assigned profile and
the monitored state from the native movie/series and exact episode, reads a
uniquely declared file only, and rechecks assignment, file pointer and profile.
It reports independent axes for allowed quality, configured/effective quality
cutoff, minimum and configured/effective format target, with unknown states.
No resolution-based rank, physical file inspection, release search or download
eligibility is inferred. With upgrades off, the effective floor is the first
allowed profile item and the minimum format score; configured targets are still
reported separately.

Pinned sources: [Sonarr QualityModelComparer](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Qualities/QualityModelComparer.cs)
and [UpgradeDiskSpecification](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/DecisionEngine/Specifications/UpgradeDiskSpecification.cs),
[Radarr QualityModelComparer](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/Qualities/QualityModelComparer.cs)
and [UpgradeDiskSpecification](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/DecisionEngine/Specifications/UpgradeDiskSpecification.cs).

### Active-source Web review parity

After explicit read-only activation, the same native review panels use the
dedicated checked active review route. This covers wanted lists, assigned
quality assessment, queue and linked history, media evidence, Radarr
pagination and an explicitly requested interactive release search.
Current activation, permission, scoped browser session and verified
transport are checked; a rejected active binding never falls back to
draft credentials. Opening the panels does not contact Arr, and no
download or command is dispatched.

The active setup release-search action additionally requires the configured
local administrator with confirmed second factor on every admission. A
source read grant alone never authorizes interactive searches for observers.

### Local personal missing-media preferences

The active-source Web panel resolves an exact native media identity through
read-only GETs, then stores a personal priority, optional reversible exclusion
or future deferral and optional reason in the local database under the exact
actor/source activation and media identity. Current source grant, account role,
owned browser session and expected preference version are verified atomically.
No native monitoring, file, profile or command is modified. Old activations
are never silently rebound; expired deferrals remain visible but inactive.
Existing OAuth library-read grants are not expanded. An active-source local
trial can request the additional `preferences:read` scope with explicit
affirmative Web consent. The tool `read_local_arr_personal_preference` reads
only the owner's preference (including reason) for an approved exact source
and native identity, revalidating consent before and after the operation.
A separately consented additional `preferences:write` scope exposes
`write_local_arr_personal_preference`, only for the local active-source trial.
The user chooses the exact local change and supplies the last observed version.
The SQLite transaction rechecks the exact in-memory consent and token expiry,
current source/activation, originating local Web admission and session digest,
role and grant before saving, and rechecks the capability before COMMIT to
roll back if no longer live. No proxy exposure, no native write or search.
Current-page active Web preference summaries support explicit local priority
sorting and exclusion filters, without changing native pagination or invoking
any scheduled-search rule.

### Explicit wanted triage

The wanted-page reader optionally observes the first unfiltered native queue
page within the same source admission. It classifies only the wanted page:
effective monitoring, cutoff, specials, future/unknown dates and reported
movie availability. Exact queue media identities yield positive links;
series-only links are ambiguous, and no link on the first page is never
proof of absence. Queue unavailability is preserved. No native transfer
labels, IDs, paths, searches, writes, or actionability claims are exposed.

The separate optional `sourceTotals: true` observes four source-native
wanted counts (missing/cutoff and monitored/unmonitored), with timestamp per
bucket and null for unavailable observations. Native calls are sequential,
permission revalidated within the exact source binding; no implied
cross-instance sum, snapshot, deduplication or search.

### Local command journal cohort statistics

The active-source journal accepts an optional operation filter and a rolling
UTC creation-window summary (7/30/90/365/730 days). The same read-only SQLite
snapshot checks the current actor/source grant and aggregates only the
owner's persisted intent records, current journal states, dispatch admission
and activation binding, grouped by UTC day or month. The history cursor
retains its native ordering and must be reused with the same operation filter.
Admission is not delivery; adapter acceptance is not transfer/file success.
Neither native Arr calls nor historical reconstruction are performed.

An explicit `selection` of 1–25 exact native items, with `triage: true`,
re-observes the selected identities on the current wanted page and first queue
page. Missing or moved identities are not substituted. The review does not
grant execution or make a searchability claim, and invokes no search.

The targeted-search review verifies selected Wanted identifiers and bounded
native queue coverage in the existing GET-only relay. The packaged proof
checks both Sonarr and Radarr: disabled draft plans are blocked with the
journal unavailable, unknown confirmation references expire, and active
plans observe the current owner's persisted synthetic unresolved command
without contacting native command or search endpoints. Positive preparation,
fresh confirmation, scope expiry and changed evidence are covered by
fixture-level application tests and the Web browser journey. No native
search command, monitoring change, or download is submitted by this feature.

A dedicated internal targeted search transport now has a separate bounded
TLS POST capability: exact singleton `MoviesSearch` or `EpisodeSearch`,
verified source and peer, no redirects, retries, arbitrary body, or path.
A positive response must echo the native command name, exact target, ID and
plausible timestamp; malformed or ambiguous responses remain unknown. The
read-only Web/MCP routes do not use this transport. Unit tests use a private
TLS fixture; the mixed pinned-vendor proof is designed to execute an exact
command only in a fresh loopback-only synthetic native fixture, without
download clients, with an empty feed and automatic indexer search disabled.
Actual native proof remains a CI requirement. Consent, source write activation,
global conflicts, atomic admission and a user-facing dispatch route are
separate requirements; no existing read grant is expanded.

The internal coordinator composition additionally retrieves the approved
source and current activation through **write-specific** SQLite readers
before reserve, claim, key delivery and native dispatch. Read-only activation
cannot open a write key or reserve an intent. The explicit execution
authorization and current source write-approval lifecycle are still
trusted caller requirements; no existing route grants write access. The
local fixture exercises loss of the current grant and an exact admitted
receipt without retry.

### Sonarr global series and future-season policy (qualification in progress)

The pinned [SeriesEditorController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Series/SeriesEditorController.cs)
accepts optional global monitoring and new-season policy fields separately.
The candidate allows one exact native series/TVDB identity and one
field per reviewed write, to the dedicated `series/editor` path with file
moves explicitly disabled. No episode/season flag, profile, tag, folder or
search is implied. A full bounded canonical snapshot of configured flags
and file state binds the review; global disable changes effective monitoring,
not the configured episode flags. Future seasons can be configured without
reactivating the series. A 202 is only a report; independent reads must match
the entire expected snapshot before calling the result observed.

The isolated native test explicitly reviews disable, future-policy
activation/restoration while globally disabled, and re-enable, then checks
that surrounding context exactly matches the initial snapshot. The durable
path adds a distinct source grant, Web and MCP consent scope, an MFA-bound
SQLite journal, and a one-use proof. The candidate's expanded native test
qualifies lost response, reopen, independent GET reconciliation and an
explicit audited inverse. This expanded test must pass the pinned native CI
before publication. Pending policy and episode commands conflict for both
native and TVDB identity in both directions, across actors. Undo refuses
later decisions (even if flags returned to their original values); recovery
never retries an uncertain native request. Keep the season-level editor
separate until its native effects are qualified.

### Sonarr existing-season flag (qualification in progress)

The pinned [SeasonPassController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/SeasonPass/SeasonPassController.cs)
accepts one native series and selected season flags. Omitting both the global
series flag and `MonitoringOptions` uses the non-episode-changing branch of
[EpisodeMonitoredService](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Tv/EpisodeMonitoredService.cs).
The candidate therefore sends one exact season flag through `POST seasonpass`,
not a full series resource or a global monitoring preset. It distinguishes
configured/effective season flags from existing episode flags (the latter are
not changed) and does not activate a disabled series. S00 is explicit. An empty
202 acknowledgement does not verify any change. An independent snapshot must
match all surrounding flags, file state, settings and tags, including potential
native auto-tagging. No search or file move is requested. The isolated pinned native proof qualifies both a regular season and S00, including globally disabled state and complete baseline restoration. The candidate adds separate MFA source grant, Web/OAuth consent, durable one-shot journal and reciprocal conflicts across the three Sonarr monitoring axes. An expanded native test must qualify lost acknowledgement, reopening SQLite, independent observation and explicit inverse before publication. A whole-season existing-episode change is a distinct effect.

### Sonarr existing-episode selection modes (candidate)

The candidate derives the concrete bounded selection from the same pinned
native series and episode reads, including UTC airing dates, rather than
invoking the broad Sonarr `MonitoringOptions` preset. It uses only the qualified
exact episode `PUT /api/v3/episode/monitor` for explicitly reviewed removals or
additions. Existing file presence is a selection predicate, not a file
modification. Future/current selection is based on the captured UTC reference;
unknown dates are not interpreted as aired. Regular season counts preserve S00
unless explicitly included; the globally disabled series flag is unchanged.

A replacement has at most two separate native commands. Before the second
command an independent complete observation must match the reviewed
intermediate context, and an immutable SQLite decision fence must still match
across the three source-scoped monitoring ledgers. Every child has its own
opaque durable operation ID; a reported or uncertain native response stops
the tail. A later exact read may reconcile a child, not authorize the
unsubmitted tail. The expanded pinned native proof tests successful
replacement, a lost first response, SQLite reopen, GET-only reconciliation
and a separately confirmed repair restoring the exact original context. This
expanded qualification must pass the pinned native CI before publication.

### Selected Sonarr episode-file declarations

The explicit `includeEpisodeFile=true` read of one approved series uses the
exact current embedded episode-file identity. The pinned
[Sonarr 4.0.20.3014 MediaInfoResource](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/EpisodeFiles/MediaInfoResource.cs)
provides flat audio codec/channel/count/language fields and a slash-separated
subtitle language list, not the per-track arrays of
[Radarr 7.0.3.10918](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/MovieFiles/MediaInfoResource.cs).
The episode projection retains the recognized flat audio summary separately;
its filters are independent and cannot prove that a codec and language belong to
the same track. Explicit track criteria only match actual structured track
declarations, with unknown evidence counted separately. Empty/default flat
metadata is unknown, and unrecognized values are discarded. Results count
episodes, not unique files or verified physical storage; no file paths are exposed.
The optional MCP `includeFileStatistics` (with `includeFileDetails`) and the
Web episode sheet summarize the same filtered episode observation before
pagination, including explicit unknown/empty/partial memberships. Flat audio
and structured track memberships have separate distributions. Up to 64
buckets per distribution are returned with the omitted count; quality and
format IDs are local to the already-selected source. No additional native
request or historical/physical aggregate is implied.
