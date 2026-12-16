# Démonstration locale Sonarr / Local Sonarr demo

Cette tranche relie trois séries fictives du même jeu de données à l’interface
et à `list_library_series`. La réponse partagée ne contient que l’identifiant,
le titre, l’année et le statut de suivi. Aucune connexion Sonarr, aucun secret,
aucune écriture.

- L’hôte de démonstration authentifié peut activer l’interface en ajoutant
  `data-sonarr-fixture` à l’élément HTML `#root`. L’interface lit seulement
  `GET /api/v1/demo/series` sur la même origine. L’hôte doit appliquer ses
  propres contrôles de session et renvoyer le résultat de `readDemoSeries()`.
- `createDemoSeriesMcpHandler()` instancie le transport HTTP du SDK MCP
  officiel. Il n’écoute sur aucun port et ne participe pas au démarrage
  normal. L’hôte local doit vérifier le transport, l’origine et les droits
  avant de le monter.
- Le serveur standard ne déclare ni la route Web ni la route MCP de
  démonstration. La validation couvre un échange protocolaire MCP local au
  processus et le panneau Web sur Chromium, sans OAuth ni client distant.

This slice connects a single fixed Sonarr-shaped fixture to the web panel and
the `list_library_series` read-only MCP tool. It returns IDs, titles, years and
monitoring flags only. No live Sonarr, secrets or writes. The authenticated
local host may opt the panel in through the `#root` marker and serve the shared
result to its same-origin API. The unmounted MCP handler does not implement
host security or authorization. The normal server still exposes neither
demo endpoint.

## Identifier une série puis consulter ses saisons

Dans la préparation d’un titre sur une autre source de recette, choisis si besoin les saisons avant d’ouvrir sa fiche. La nouvelle source demande son propre profil et dossier, sans reprendre les anciens. Le Web et `prepare_disposable_arr_title_on_destination` peuvent afficher le même périmètre : en MCP, fournis le même `intent` lors de la lecture des références et de l’aperçu avec la preuve. Si les saisons ou leur mode de sélection changent, redemande les références. Les saisons restent celles du titre observé dans le catalogue de test ; aucune modification n’est faite sur Sonarr. Pour des numéros précis, le bouton « Ajouter cette destination au lot de test » relit le titre, le périmètre et les références sur la cible avant de préparer la ligne. En MCP, utilise `prepareBatch: true` avec le même choix et la même preuve, puis passe la `selection` de la réponse `batch-choice` à l’aperçu du lot dans la même session. La sélection porte un nouvel identifiant de recherche lié à la cible ; ne réutilise pas celui de l’instance de départ. Le lot reste temporaire et sa confirmation séparée ne concerne que le catalogue de recette.

Dans le catalogue Sonarr de démonstration, filtrer le titre (partiel, insensible aux accents) et éventuellement l'année exacte. « Voir les saisons » ne se déclenche qu'après le choix d'une ligne. En MCP local, utiliser `search_demo_library` avec `kind: "sonarr"`, puis transmettre `source`, `seriesId` (l'identifiant de la ligne), `title` et `year` à `list_demo_series_seasons`. Les saisons proviennent exclusivement de cet exemplaire, y compris S00 si observée. La source et ses droits sont revérifiés à chaque lecture ; une liste vide n'est pas une lecture indisponible. Aucun ajout, surveillance, téléchargement ou choix de saison n'est appliqué.

Après sélection, le formulaire de démo et l'argument MCP facultatif `choice` prévisualisent un périmètre : `{"mode":"all"}`, `{"mode":"latest","count":2}`, ou `{"mode":"exact","numbers":[1,3]}`. Le résultat contient les numéros observés concrets ; il ne signifie pas que le catalogue est complet ni qu'une opération est autorisée. `includeSpecials: true` dans les deux premiers modes, ou `0` dans les numéros précis, demande explicitement S00. S00 ne compte jamais dans N. Un numéro inconnu, une observation indisponible ou un nombre insuffisant ne produit aucun choix partiel. Rien n'est ajouté ni surveillé.

Pour des épisodes précis, ouvrir « Choisir des épisodes précis » ou appeler `list_demo_series_episodes` avec le même exemplaire. Sans argument supplémentaire, le résultat comprend les positions observées et, pour chacune, le suivi configuré, le suivi effectif (drapeaux série et épisode actifs) et la présence d’un fichier déclarée par la source. Une liste vide ne signifie pas que des épisodes n’ont pas de fichier ; quand le catalogue est indisponible, aucun état n’est déduit. Les mêmes états sont affichés dans le navigateur et renvoyés dans `observations` par MCP, sans lire de fichier média. Passer par exemple `positions: [{"season":1,"episode":2}]` pour vérifier la sélection : les positions sont relues, et une position inconnue bloque toute la sélection. S00 est une sélection explicite, jamais cochée d'avance. Aucun ajout, suivi ni téléchargement.

Pour comparer une sélection sur une série existante, choisir le mode « Suivre aussi ces épisodes » ou « Ne suivre que ces épisodes » dans le navigateur, ou ajouter `monitoringMode: "additive" | "exclusive"` et les mêmes `positions` dans le MCP, sans mêler `monitor` ou `search`. L’aperçu en lecture seule montre quels suivis configurés seraient ajoutés, conservés ou retirés **parmi les épisodes observés** ; il n’infère rien sur le reste du catalogue. Un épisode inconnu bloque la comparaison entière. L’état global de la série reste inchangé, même s’il est inactif, et les fichiers ne sont pas affectés.

Pour les saisons, choisir « Saisons choisies » dans le même formulaire ou remplacer `positions` par `monitoringSeasons: [1, 2]` avec le même mode MCP. Seules les positions observées dans les saisons demandées comptent ; S00 n’entre dans la sélection que si `0` est demandé ; sans ce choix, l’aperçu conserve ses suivis même en mode exclusif. Une saison inconnue empêche toute comparaison. Ni futurs épisodes ni complétude d’une saison ne sont déduits.

Le formulaire de saisons et l'argument MCP facultatif `future` de `list_demo_series_seasons` distinguent `include`, `exclude` et `only`. Sans argument, aucune intention n'est supposée. `only` ne retient aucune saison déjà observée et signale un conflit si un choix de saisons observées est fourni simultanément. Aucun numéro de saison future n'est déduit des dates d'épisodes ; les capacités d'écriture Sonarr ne sont pas vérifiées. Cet aperçu ne met rien sous surveillance.

« Réglages Sonarr » et `preview_demo_series_settings` montrent uniquement les profils et dossiers racine fictifs lus pour l'exemplaire choisi, sans valeur par défaut. Les paramètres optionnels `seriesType` (standard, anime ou daily), `profileId` et `folderId` simulent un choix. Le type demandé ne représente pas le type observé, qui reste inconnu dans ce banc. Un identifiant non observé ne bascule pas vers une autre valeur ; rien n'est appliqué ni enregistré.

Pour relire les choix ensemble, cocher « Récapituler la demande » dans les réglages ou fournir `reviewSeasons: [1, 2]` au même outil. `reviewSeasons: []` demande de signaler les choix manquants sans sélectionner de saison. Le récapitulatif vérifie les saisons observées de cette copie, le type demandé, le profil et le dossier envoyés explicitement. Les options non observées ou indisponibles sont distinguées des choix non renseignés. Cet aperçu ne vérifie aucune capacité réelle et ne vaut pas confirmation d’ajout ou de modification.

Le récapitulatif accepte également les intentions explicites `future` (include/exclude/only), `monitor` (scope/none) et `search` (now/later/none). `future: "only"` ne se mélange pas avec des saisons observées demandées et ne suffit pas pour une recherche ciblée. Une recherche demandée avec `monitor: "none"` est contradictoire. Les choix omis restent non renseignés ; rien n’est appliqué, lancé ni programmé. Ces options exigent le récapitulatif (`reviewSeasons` présent).

Pour relire plusieurs demandes indépendantes, le MCP local propose `preview_demo_series_batch` avec `items` (1 à 20 objets acceptés par `preview_demo_series_settings`, chacun avec `reviewSeasons`). Un doublon de source et d’identifiant natif rend le lot ambigu et est refusé ; deux exemplaires de sources distinctes restent distincts. La réponse garde l’ordre demandé (`index` à partir de zéro). Une ligne indisponible ne renvoie ni détails ni référence confirmée. Un récapitulatif disponible conserve ses choix et ses éventuelles contradictions propres. Aucun ajout, suivi ou téléchargement ne peut être demandé par cet outil.

Le navigateur local authentifié utilise le même contrat via `POST /api/v1/demo/library/series-batch-review` (JSON de même origine borné à 24 Kio, réponse non mise en cache). Ce POST consulte uniquement les données, puis revérifie la session. Dans les réglages d’une copie, prévisualiser son récapitulatif explicite, puis choisir « Ajouter ce récapitulatif au lot ». Le panneau de catalogue garde le lot en mémoire pour cette visite ; retirer une demande avant d’en remplacer les choix. « Prévisualiser le lot » relit les droits et masque le nom des demandes devenues indisponibles. Rien n’est appliqué.

Les aperçus de saisons et épisodes acceptent séparément `monitor` (`scope` ou `none`) et `search` (`now`, `later` ou `none`). Aucun des deux ne détermine l'autre. Une recherche exige un périmètre observé exact, et les futures seules ne fournissent pas ce périmètre. Une recherche ou des futures incluses avec « ne pas surveiller » constitue un conflit. La réponse est consultative : aucun suivi, recherche ou téléchargement n'est lancé ni garanti.

## Consulter le suivi par source

Le banc local expose la même synthèse dans le GET authentifié
`/api/v1/demo/library/monitoring-summary` et dans l’outil MCP
`get_monitoring_summary` sans argument. Seules les sources fictives autorisées
sont retournées. Une source indisponible ne renvoie pas de compteurs ; une
bibliothèque vide renvoie des compteurs à zéro.

Pour Sonarr, les compteurs d’épisodes concernent les positions effectivement
observées (spéciaux compris), pas les épisodes futurs ou un catalogue exhaustif.
Un épisode configuré comme suivi n’est effectivement suivi que si la série l’est
aussi. L’état partiel signale qu’au moins une série n’a pas de preuve exploitable ;
si aucune n’en a, les compteurs d’épisodes sont absents (`null`). Les copies de
sources différentes sont comptées séparément. Aucune opération n’est lancée.

Dans le catalogue local (Films ou Séries), **Ouvrir le bilan du suivi** affiche
ces compteurs pour toutes les sources autorisées, indépendamment des filtres du
catalogue. **Actualiser le bilan** écarte les résultats précédents avant de relire
les droits et les observations ; fermer le panneau annule la lecture en cours.

Sur une source Sonarr disponible, **Vérifier les écarts de suivi** demande une
lecture ciblée. Le Web (`GET /api/v1/demo/library/monitoring-evidence?source=…`)
et le MCP (`get_monitoring_recommendations`, avec une source explicite) montrent
les épisodes qui sont marqués comme suivis alors que la série est désactivée.
Le résultat identifie la série de la source choisie et les positions observées
sans déduire d’état pour les autres épisodes. Si certaines preuves manquent, il
signale une vérification partielle ou indisponible. Ce contrôle n’active ni le
suivi, ni une recherche, ni une règle.

La même lecture distingue les épisodes ordinaires explicitement non suivis
et sans fichier dont la date de diffusion déclarée précède le jour de référence
de la démo. Elle exige une file observée pour la source et écarte les transferts
en cours. La date déclarée, affichée pour chaque position, ne prouve pas une
diffusion effective ; un épisode daté du jour même, sans date valide ou sans
preuve applicable ne figure pas dans ces résultats.

### Simuler une pause

Dans la fiche de la copie Sonarr choisie, **Simuler une pause du suivi**
demande trois jours UTC explicites : début inclus, restauration exclusive
et jour d’observation fictif. Le Web et `preview_demo_series_pause` comparent
le drapeau observé au drapeau attendu, puis affichent l’état hypothétique
de cette seule série. Une série déjà non suivie ne serait pas réactivée.
Un droit retiré, une copie indisponible ou des états contradictoires
empêchent de calculer l’aperçu. Aucun état de simulation ne survit à la
requête ; ni règle, ni calendrier, ni recherche ne sont créés.

## Catalogue privé des séries confirmées (banc de test uniquement)

À partir du résultat TVDb exact d'une recherche de recette, choisir le profil et le dossier de l'exemplaire Sonarr de test, puis « toutes les saisons », « saisons récentes » ou des numéros précis. L'aperçu montre uniquement les numéros observés. S00 ne compte pas dans les N dernières, et n'est incluse que sur demande explicite. Une liste inconnue, vide ou trop courte ne permet pas de confirmer. Pour une sélection de numéros précis, chaque saison doit être observée ; saisir explicitement 0 pour S00. Cette sélection est conservée aussi bien pour une série seule que dans un lot et reste lisible par le MCP de recette. L'arrivée d'une nouvelle saison ne modifie pas une sélection déjà enregistrée.

« Vérifier l'inscription en recette », puis la confirmation explicite, enregistrent le choix dans la base SQLite jetable du banc de test, et seulement dans cette base. La confirmation relit la sélection, la source autorisée, la présence native et les références. Un profil, un dossier ou un aperçu qui a changé exige une nouvelle vérification ; une série déjà observée dans Sonarr ou déjà inscrite dans le catalogue n'est pas réinscrite.

« Relire les séries de recette » montre les inscriptions du compte sur cette seule source. Le MCP OAuth lit le même catalogue via `read_disposable_arr_series_rehearsal` (`library:read`) sans pouvoir le modifier. Les deux modes vérifient les permissions et la révision de la source ; une inscription de recette n'est pas une présence native. Aucun changement de surveillance, recherche initiale, téléchargement ou écriture n'est envoyé à Sonarr.

## Comparer les résultats fictifs d’un épisode

Le parcours avec candidats d’épisode (`--episode-candidates` ou
`--walkthrough`) permet d’ouvrir la comparaison depuis un épisode manquant
exact. Les deux canaux utilisent la même observation : dans le Web depuis
l’épisode affiché, et dans le MCP via `read_demo_episode_release_page`.
Une référence associe le compte, la source, la copie TVDb et l’épisode
observés. Les pages sont consultables pendant quinze minutes, à condition
que l’observation et les droits soient toujours valides.

La vue « Épisode seul, compatible » ne contient ni pack plus large, ni
résultat rejeté ou non vérifié. « Tous les résultats » préserve l’ordre
fourni par la fixture, les rejets et leurs motifs, et distingue un pack de
saison d’un épisode unique. La résolution et le score sont des déclarations
fictives, pas des mesures d’un fichier. Aucune URL, aucun indexeur, aucune
recherche native et aucun téléchargement ne sont utilisés.

Quand un fichier de recette est déjà présent, ouvrir les saisons de la
copie Sonarr, choisir les épisodes précis, puis ouvrir « Comparer le fichier »
sur la position proposée. La résolution, la taille et le score du fichier
sont affichés séparément des valeurs annoncées par un candidat. Les écarts
ne sont calculés que pour l’épisode exact lorsque les deux valeurs sont
connues, jamais pour un pack. Le seuil utilise l’ordre du profil observé, pas
la valeur numérique des identifiants de qualité.

Le même outil MCP accepte la position du fichier présent. Un changement de
fichier rend la référence précédente indisponible. Un meilleur nombre
n’annule pas un rejet de la fixture et ne garantit ni amélioration ni
remplacement. Sur le second épisode de la fixture, des caractéristiques
restent inconnues et sont affichées comme telles.

Pour obtenir un récapitulatif sans lancer d’action, utiliser « Vérifier le
résultat » sur une ligne de la comparaison. Le MCP expose le même aperçu
via `review_demo_episode_release` : envoyer source, série, saison et
épisode, avec `sessionId`, l’identifiant exact du candidat et son
`reviewRef` reçu dans la page affichée. La référence opaque reste propre à
cette session, à ce candidat et à ce compte, dépourvue de pouvoir d’écriture.

L’aperçu relit les droits, la source, le candidat et le fichier présent.
Une référence copiée d’une autre ligne, une correspondance trop large ou
incertaine, ou un résultat rejeté ne permettent pas d’obtenir un avis
compatible. L’aperçu compatible indique un éventuel risque de remplacement
du fichier, mais ne vérifie pas la file native et ne lance rien.

Avant de présenter un résultat compatible, l’aperçu relit aussi la file
de la source de recette en HTTP sur boucle locale. Il n’accepte qu’une
page complète et interprétable. Un transfert pour la même série et le
même épisode natif bloque l’aperçu, tandis qu’un transfert sur l’autre
source ou pour un autre épisode ne l’affecte pas. Un refus, une panne ou
une page incomplète rendent la file invérifiable, même si aucun transfert
n’apparaît sur la page reçue. Une fois la file vérifiée, une seconde lecture HTTP relit une page complète
d’historique de recette sur une journée UTC explicite (fin exclue). La source,
le TVDb, la série, l’épisode natif et le résultat fictif doivent correspondre.
Une demande déjà acceptée ou un import observé bloquent séparément le
récapitulatif. Une demande n’est pas une preuve de présence de fichier.
Un échec seul est signalé, sans annuler une demande ou un import observés.
Une panne, une page partielle ou des événements mal reliés empêchent de
conclure. La file, l’historique et les clients de téléchargement natifs
ne sont jamais consultés.

Depuis un récapitulatif valable, le Web peut confirmer une **simulation
uniquement**. La file et l’historique de recette sont revérifiés avant
un nouveau reçu. Aucun transfert, ajout, changement de surveillance ou
demande Sonarr n’est effectué. Le reçu temporaire est conservé dix minutes
en mémoire, pour le même compte, la même source et le même épisode. Le
bouton « Retrouver le reçu » et l’outil MCP en lecture seule
`read_demo_episode_release_receipt` utilisent le même identifiant de
demande (`requestId`), avec source, série, saison et épisode. Si la réponse
de la simulation a été perdue, un nouvel essai avec ce même identifiant
retourne le même reçu au lieu d’en créer un autre. Un changement dans
l’historique de recette ne transforme pas un reçu déjà émis en nouvelle
demande et ne le rend pas illisible tant que l’accès exact reste autorisé.

Après récupération d’un reçu valable, « Consulter le suivi de recette » et
`read_demo_episode_release_followup` lisent les mêmes observations fictives
pour ce reçu, le résultat et l’épisode exacts. La consultation ne crée
aucun reçu ni transfert et ne prolonge pas leur accès. Les états demande
acceptée, mise en file, transfert observé, transfert terminé, import et
échec ne sont affichés comme observés que si la page complète de recette
contient le signal correspondant. La présence d’un fichier n’est indiquée
que si une preuve de recette distincte correspond au résultat et au reçu.
Une observation partielle, incohérente ou indisponible ne prouve pas une
absence. Le suivi ne parle ni à Sonarr ni à un client de téléchargement.

Pour rapprocher plusieurs comparaisons, ajouter les résultats affichés à
la « Vérification groupée des résultats fictifs ». Une sélection contient
au maximum huit choix explicites et un seul résultat par épisode et
source. L’outil MCP en lecture seule `review_demo_episode_release_batch`
prend les mêmes références de page. Les lignes suivent l’ordre des
choix et distinguent prêt, refusé, doublon, expiré, non consultable,
limite atteinte, délai dépassé et annulation. Une source saturée ne bloque
pas les autres si le compte et le service disposent encore de places.
Le serveur relit les droits et les preuves de chaque résultat, puis
revérifie les accès et les références avant de rendre le récapitulatif.
La vérification ne retourne ni référence de confirmation ni reçu, et
ne lance aucune action native.

Si tous les choix d’un groupe d’au moins deux épisodes sont prêts, le Web
peut préparer puis confirmer explicitement une simulation. La préparation
lie le même groupe ordonné et ses observations au compte pendant deux
minutes. Au clic de confirmation, chaque choix et chaque droit sont
revérifiés. Si l’un des choix a changé, aucun reçu n’est créé.
Un reçu unique reste consultable dix minutes, par son identifiant de
requête, sur le Web ou via `read_demo_episode_batch_receipt` en lecture
seule. Il reste réservé au compte autorisé sur toutes les sources du
groupe. Un nouvel essai du même corps avec le même identifiant retrouve
le reçu déjà émis ; un corps modifié est refusé. Toutes ces étapes sont
fictives et ne demandent aucun transfert à Sonarr.

## Vérifier un résultat de film fictif

Dans les pages de comparaison Radarr, seuls les résultats approuvés et
effectivement affichés reçoivent une référence de vérification. « Vérifier ce
résultat fictif » et `review_demo_film_release` utilisent la même référence et la
même session de pagination, liées au compte, à la source, au TMDb, au numéro
local et à la copie observée. La référence expire avec la session. Une perte
de droit, un changement de fichier ou une identité incertaine rend la
vérification indisponible sans basculer vers un autre résultat.

Le récapitulatif est en lecture seule. La file locale complète est vérifiée
pour le film exact, puis une page d’historique de recette pour
la fenêtre fixe du 13 au 14 décembre 2026 UTC est examinée pour le résultat
exact. Les événements d’un autre film ou choix ne bloquent pas le résultat.
Une page incomplète ou indisponible est explicitement signalée. Une demande,
un import ou un échec ne prouve pas l’existence d’un fichier : cette
observation vient séparément du catalogue de recette. Aucun appel natif,
indexeur, fichier créé, reçu ni transfert.

Après une vérification claire, « Préparer la simulation du film » ouvre une
confirmation distincte dans le Web. La préparation expire après deux minutes.
La confirmation revérifie la même copie et les preuves de recette ; si l’état
a changé, aucun nouveau reçu n’est créé. Elle ne modifie ni Radarr ni les
fichiers. Le reçu est disponible dix minutes sur le Web et dans
`read_demo_film_release_receipt` pour le même compte et une source toujours
autorisée. Si la réponse se perd, la référence de demande permet de retrouver
le reçu, ou de réessayer la même confirmation sans doublon. Le MCP ne peut
ni préparer ni confirmer cette simulation.

Les pages et récapitulatifs individuels Sonarr/Radarr ainsi que le
récapitulatif groupé Sonarr partagent
une limite en recette : deux lectures actives par compte, trois par source et
huit au total. Le Web peut annuler une lecture ; une déconnexion annule aussi
la requête locale, y compris via MCP. Un délai de 90 secondes protège le
lecteur et une place n’est rendue qu’à son arrêt. Une limite atteinte, une
annulation ou un délai dépassé sont distincts d’une page vide ou d’une source
indisponible. Les droits sont contrôlés avant l’admission et avant le retour,
et les réponses ne sont pas partagées entre comptes. Un récapitulatif groupé
travaille sur deux choix à la fois au maximum et ne modifie pas les règles
de préparation et de confirmation d’une simulation. Les recherches natives
ne font pas partie de cette preuve.

Les consultations individuelles strictement identiques d’un même compte
peuvent partager uniquement le travail déjà en cours. Les droits et la
session sont revérifiés pour chaque appelant avant de lui rendre le résultat.
L’annulation d’un appel ne coupe pas les autres ; le dernier départ arrête
le lecteur. Aucune réponse terminée n’est mise en cache et le mécanisme ne
s’applique ni aux comptes différents, ni à la préparation ou confirmation.
