# Candidat interne : téléchargement explicite d'une release

État : socle interne dormant, non routé, non qualifié en production.
Périmètre REL-005/006, AC-07-02/04.

## Contrat natif épinglé, limites

Les deux contrôleurs natifs v3 épinglés utilisent le couple `IndexerId`,
`Guid` pour retrouver une décision précédemment mise en cache par la
recherche interactive :

- [Sonarr 4.0.20.3014 — ReleaseController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Indexers/ReleaseController.cs)
- [Radarr 7.0.3.10918 — ReleaseController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseController.cs)

Les ressources acceptent des options d'override/remappage : elles sont
interdites dans ArrPilot. Seul le couple natif provenant de la toute dernière
recherche exacte peut traverser le canal `POST /api/v3/release` sur la
connexion TLS approuvée ; jamais un GUID, une URL, une qualité, un ID de
client ou une cible fournis à la main. Le GUID n'est pas une destination de
requête. La réponse 200 qui renvoie le même couple est un accusé,
pas une observation du transfert, de la file ou de l'importation.
Une réponse absente, accès perdu ou identifiant contradictoire est inconnue ;
ni répétition ni contournement de rejet. Les deux contrôleurs se fondent
sur leur cache natif : ArrPilot ne peut pas verrouiller les autres clients
qui interrogent Arr. Une exclusion entre recherches ArrPilot d'une même
source protège la séquence locale. La qualification native doit démontrer
les limites de l'association au média et la sécurité d'un grab exact, sans
accès réseau externe ni téléchargement réel.

## Exigences avant exposition

- Relecture de la référence de préparation liée au propriétaire, session,
  instance, révision, média exact, et confirmation de grab séparée de la
  sélection consultative. Recherche fraîche, seule identité concordante,
  couverture complète, état natif approuvé, sans rejet ni pack supérieur.
  Ne jamais réutiliser une sélection périmée ou substituer un rang.
- Les valeurs natives GUID/indexer restent hors pages, historique, logs,
  SQLite et outils publics. Une capacité interne transitoire, à usage
  unique, les transmet à l'adaptateur seulement dans le callback de
  qualification. Avant de l'utiliser, revalider droit dédié, compte,
  consentement, source, révision et preuve de réservation/claim/admission.
- Le premier socle refuse toute preuve de doublon incertaine : il exige
  des pages natives filtrées file/historique complètes et vides, observées
  après la nouvelle recherche (fenêtre 30 s). Une page non vide, tronquée,
  indisponible ou avec correspondance bloque cette tranche. Étendre ensuite
  la preuve aux entrées comparables et aux pages bornées, sans assimiler
  « pas de correspondance observée » à une absence de doublon.
- Droit grab dédié, distinct de recherche automatique, historique durable
  et réconciliation sûre après admission : le registre actuel refuse encore
  le grab d'une source active. Ne pas réutiliser l'epoch ciblé ni activer
  ce chemin avant les contrôles d'autorité, la récupération après crash et
  la qualification native en fixture isolée.

Le socle interne comprend désormais la nouvelle migration de droits
`arr_release_grab_grants` et l'epoch dédié des reçus. L'approbation MFA,
l'activation, la révision, le pin et le retrait sont indépendants du droit
de recherche automatique ; une source peut garder son droit de lecture sans
recevoir ce droit d'écriture. La révocation annule les réservations et
conserve les admissions incertaines, la restauration supprime l'approbation.
Le coordinateur dormant réutilise le registre de commande existant et
vérifie ces conditions à chaque admission/lecture de clé. Sa qualification
native vaut faux par défaut. Il reste à relier la toute dernière recherche
vérifiée au callback transitoire, à construire le droit de canal et les
revues Web/MCP explicites, et à prouver la vraie demande native en recette
isolée, sans récupération de média réel.

## Tranche suivante du socle (toujours non exposée)

Le pont interne `stageReleaseGrab` utilise le même reçu consultatif et le
même lecteur vérifié que la recherche initiale. Il est désactivé par défaut.
Il exige un nouvel acte de confirmation, l'autorisation dédiée actuelle et
la révision source exacte, puis verrouille la recherche ArrPilot de la source.
Il vérifie le média et l'absence de fichier déclaré avant et après la
recherche/lecture ciblée de la file et de l'historique ; une page non vide
ou non prouvée, un fichier présent/indéterminé ou un retrait d'autorité bloque
cette tranche. Cette limite conservatrice exclut les upgrades pour l'instant.

La composition interne `createActiveReleaseGrabWorkflow` lie explicitement
la source, la session de recherche, le reçu, le canal et le droit d'écriture ;
le seul effet natif passe par la réservation/claim/admission durable, puis
l'usage unique des données natives éphémères. Un replay ne relance ni GET ni
POST. Le service de revue du droit propriétaire est indépendant, avec
preuve courte et à usage unique liée au navigateur/session, à l'activation,
à la révision et à l'epoch. Une suspension du registre interdit l'activation
et la lecture de clé ; la révocation reste possible. L'autorisation native
est toujours désactivée par défaut, sans inventer d'URL ou de client externe.

Les tests de cette composition n'utilisent que les fixtures synthétiques ;
ils prouvent la chronologie des lectures, la disparition d'une autorisation,
la réapparition d'un fichier, l'absence d'envoi en cas de doublon incertain,
la redaction des GUID et la répétition sûre. Il reste à qualifier le contrat
sur les deux binaires natifs isolés et à relier le droit de canal réel,
l'interface Web et le MCP sous leurs autorisations existantes.

## Qualification native minimale sur binaires épinglés

Test distinct, exécuté avec les binaires officiels Sonarr 4.0.20.3014 et
Radarr 7.0.3.10918 (SHA256 du workflow vérifiés), processus non root et
réseau limité à `lo`, sans route par défaut et sans proxy transmis au
processus. Le Newznab fictif sert les métadonnées synthétiques déjà utilisées
pour les tests de recherche. Le client natif Blackhole Usenet écrit au plus
un fichier NZB XML artificiel (aucune connexion Usenet, aucun article ou
média, aucun client externe) dans un dossier temporaire ; son dossier de
veille demeure vide. Les autres fixtures de lecture refusent toujours toute
récupération de descripteur.

Les deux binaires ont refusé un GUID différent et un indexer différent
(HTTP 404, aucune récupération de descripteur ni historique), accepté le
couple exact frais via POST minimal et renvoyé son écho. Après arrêt, un
unique événement natif `grabbed` et un unique descripteur fictif sont
observés, aucune entrée de fichier importé, surveillance inchangée. Cette
preuve qualifie le contrat positif et le cache dans la fixture isolée ; elle
ne prouve pas l'absence de concurrence d'autres clients natifs, ni un
transfert, une importation ou une execution réelle. Le chemin Web/MCP
demeure désactivé tant que ces limites d'autorité et la recette de bout en
bout ne sont pas explicitement traitées.

## Autorisation de canal en qualification

Le chemin local opt-in dispose à présent d'une portée OAuth indépendante
`library:read release:grab`, incompatible avec les autres portées
d'écriture/recherche, nécessitant confirmation explicite, identité de
session MFA d'origine, source exacte, epoch et activation vérifiés. Une
source révoquée ou modifiée est retirée définitivement du consentement.
Aucune portée n'est proposée par défaut ni sur le proxy public. L'outil
MCP opt-in `grab_local_arr_release` nécessite le reçu consultatif exact et
un second acte explicite de confirmation ; il ne rend qu'un résultat
borné, un identifiant opaque et un accusé validé par le reçu durable. Le
Web authentifié/CSRF comprend la revue du droit et l'action séparée, avec
le même service et la même projection. En l'absence de qualification
explicite du runtime, ces actions sont refusées avant tout accès natif.
Les tests de ces points sont des fixtures ; l'interface utilisateur,
l'assemblage CLI/runtime et la recette durable native de bout en bout
restent à terminer. Ne pas activer la fonction pour les sources réelles.

## Interface et qualification locale du parcours complet

Le panneau Web d'une source active distingue la revue du droit propriétaire
(activation ou révocation, deux actions distinctes) de la confirmation de
sélection consultative, puis exige une nouvelle case de confirmation et
une demande explicite pour la release exacte. Une preuve partielle de
doublon ne présente pas le bouton. Après soumission, le reçu opaque permet
de relire le journal ; un résultat incertain ne présente aucun bouton de
relance. Une nouvelle revue et une vérification sont nécessaires. Le
consentement OAuth FR/EN exige aussi sa propre case, indépendante de la
sélection de la source. Les parcours Chromium bureau/mobile ont été
exercés sur des réponses fictives, dont le cas de doublon et de réponse
incertaine.

Le lanceur de recette locale peut recevoir une qualification **interne au
processus** ; il n'existe toujours aucun paramètre d'environnement/CLI
permettant de s'auto-qualifier avec une source personnelle. La portée OAuth
n'est activée qu'avec le droit local indépendant, la recherche consultative
et le journal, jamais sur le proxy. Les tests SDK OAuth utilisent un reçu
fictif. Une recette supplémentaire du workflow réel sur les binaires
épinglés est exécutée par la matrice native mixte en namespace réseau
loopback privé : TLS vérifié, SQLite réel, Web Radarr et MCP Sonarr, réponse
perdue et reprise du journal après réouverture ; le seul descripteur est
l'artificiel Blackhole. Aucun article ou média n'est récupéré. Cette preuve
a été validée par la matrice mixte de compatibilité au commit `c945c31b` ;
ne pas activer les sources réelles avant résolution des limites de
concurrence native.

## Vérification de l'ambiguïté interclients

Une seconde fixture **strictement consultative**, sur les deux binaires
épinglés, déclare deux médias distincts (deux épisodes, deux films) puis
présente un indexeur fictif qui réutilise délibérément un GUID pour des
métadonnées différentes. Les deux recherches natives retournent, pour des
résultats approuvés et titres différents, **le même couple GUID/indexerId**.
Aucun POST, aucun descripteur récupéré, aucune modification de surveillance ;
les contrôles de fin de fixture vérifient l'absence de transfert. Le test
prouve que ce couple ne constitue pas un identifiant unique du média dans
une même instance ; il ne prétend pas avoir observé un mauvais grab. Le
code source épinglé confirme que `MapDecision` réécrit le cache pour ce
couple pendant 30 minutes, et que `DownloadRelease` relit ce couple sans
test de concordance avec une cible attendue. Les paramètres natifs
`ShouldOverride` modifieraient le mapping plutôt que vérifier la cible ; ils
restent interdits. Le
verrou interne d'ArrPilot ne protège pas des recherches concurrentes d'un
autre client. La qualification opt-in reste donc limitée à une recette
isolée ; une source réelle ne doit pas être déclarée qualifiée sur cette
seule base.

La défense négative locale recensant les collisions déjà observées est
partagée entre les instances de consultation Web et MCP. Elle ne conserve
que des HMAC distincts de la clé native, de la liaison source/révision et
de la cible exacte, en mémoire, pendant 30 minutes (durée du cache des deux contrôleurs natifs
épinglés, indépendamment de la session de consultation de 15 minutes). Une collision reste
bloquante pour les deux cibles malgré une nouvelle réponse cohérente ; le
contrôle est relu avant accès d'écriture et au dernier contrôle d'admission.
Le registre est borné à 16 liaisons et 4 096 couples chacune, sans éviction
prématurée d'une preuve récente. Si un plafond est atteint, la liaison
concernée reste non qualifiée pendant l'horizon de rattrapage ; une nouvelle
liaison non suivie reste également bloquée. Un autre client natif peut
encore changer son cache, et une expiration ou un redémarrage ne prouve
pas l'absence de conflit : ce registre est une défense supplémentaire, pas
une preuve d'exclusivité. Les tests natifs locaux vérifient le refus du
couple déjà préparé après la recherche du second média dans l'autre canal,
sans POST ni descripteur.

## Historique ciblé sur un épisode exact en qualification

Le [contrôleur `HistoryController` de Sonarr épinglé](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/History/HistoryController.cs) accepte `seriesIds` et
`episodeId` et applique ces deux filtres avant pagination. Pour le parcours
local explicitement qualifié de demande de release, le contrôle d'historique
lit donc la première page filtrée sur l'épisode natif exact. La confirmation
consultative le signale séparément (`historyFilter=episode`), tandis que la
file reste filtrée sur la série entière. Une réponse contenant un épisode
étranger, un identifiant manquant, une erreur ou une page incomplète reste
indisponible/non prouvée. Un historique exact non vide, même sans indice
positif, ou une file série non vide bloque toujours l'envoi. Le film garde
son filtre natif exact existant. Ce chemin ne modifie aucun état : il permet
seulement de ne pas confondre l'historique d'un épisode voisin avec celui de
la cible sélectionnée. La fixture Sonarr épinglée vérifie 26 événements sur
un épisode de la série et zéro sur son voisin du catalogue fictif,
malgré la limite de 25 lignes par page. Aucun transfert n’est déclenché.

## Contexte consultatif du journal après admission

Un reçu de grab accepté ou dont l'issue reste inconnue ne possède pas
l'identifiant de commande native d'une recherche ciblée. Le journal privé
Web et l'outil MCP existant `read_local_arr_command_status` proposent donc
une observation **distincte de la cible**, jamais un rapprochement causal
du reçu. Elle n'est accessible que pour le reçu propre à l'acteur, admis,
encore rattaché à l'activation d'origine et à une source lisible. Le média
exact est revalidé avant et après le GET d'historique, puis le reçu et les
droits sont relus. Une autre activation, un reçu non admis ou un historique
hors cible reste non vérifié.

La vue compte les événements de la première page exacte du film ou de
l'épisode : grabs, imports, échecs et autres événements dans la fenêtre
commençant deux minutes avant l'admission (tolérance d'horloge), antérieurs
et dates non vérifiables. Elle affiche le nombre examiné sur le total et
signale les pages non vérifiées. Aucun identifiant natif d'événement ni
référence de release brute n'est retourné. Le résultat explicite
`receiptCorrelation=not-established`, `transfer=file=not-checked` ne
transforme jamais un reçu incertain en accepté et n'autorise ni répétition
ni rapprochement terminal automatique. Même un événement de grab observé
peut provenir d'un autre client. La preuve d'identité du résultat reste un
lot séparé, avec empreinte persistante protégée plutôt que GUID brut.

## Empreinte durable du résultat (preuve négative/consultative)

Le secret d'installation dérive une clé HMAC dédiée par HKDF ; ni la clé
API Arr ni le GUID brut ne deviennent une clé ou une donnée persistante.
L'empreinte est versionnée, avec marqueur opaque de génération et de portée
(acteur, source, activation, reçu et cible exacte). La référence déclarée
GUID/indexer/protocole et l'empreinte torrent, si disponible, sont séparées.
Une rotation de clé ou un changement de portée rend la preuve indisponible,
jamais négative. Une référence identique avec deux empreintes torrent
contradictoires reste ambiguë.

La table additive `arr_release_grab_evidence` ne reçoit que des condensats
HMAC. L'insertion a lieu dans **la même transaction** que la réservation
exacte liée au droit de grab. Sans marqueur de réservation durable confirmé,
le coordinateur n'admet aucun POST dans un runtime équipé du signataire.
Une preuve ne peut ni être remplacée ni être ajoutée après admission ; elle
est effacée quand le reçu est supprimé ou anonymisé. Les reçus historiques
restent sans empreinte ; après restauration, la source doit être réactivée
et l'ancien contexte n'est pas réattribué. Le transport consomme toujours
le couple natif éphémère séparément, une seule fois.

La vue consultative essaie de comparer uniquement les événements natifs
`grabbed` de la page courte, pour la cible exacte et dans la fenêtre
indiquée. Un hash torrent ou une référence déclarée atteinte est compté
comme une identité de résultat observée ; les contradictions, données
incomparables et non-correspondances restent séparées. Pas de preuve
causale du reçu, pas d'état de transfert/fichier, pas de relance. Les
condensats, la génération et les identifiants natifs ne sont jamais
retournés au Web/MCP. Le risque du cache natif interclients reste une
limite de qualification distincte, non levée par ce rapprochement.

## Cycle de vie consultatif d'un transfert signalé

L'empreinte positive n'identifie un transfert natif qu'en présence d'un
événement `grabbed` unique sur une page cible complète, de dates vérifiables,
sans identité contradictoire ni événement incomparable, et d'un identifiant
de téléchargement natif opaque valide. Un identifiant partagé par deux grabs
est ambigu. L'identifiant n'existe dans ArrPilot que pendant cette lecture ;
il n'est ni demandé au client, ni enregistré, ni retourné.

Après ce contrôle, le serveur relit la file sur le film/la série, puis
l'historique filtré sur le même téléchargement et le média exact. L'ancre
doit toujours correspondre à la même date, référence/empreinte et identité ;
les droits et le reçu sont revérifiés entre les lectures. Une file partielle,
un identifiant absent, partagé entre épisodes, ou contradictoire reste
explicite. Un transfert absent d'une file complète n'est ni un succès ni un
échec. Les événements associés restent des observations horodatées, et les
événements antérieurs à l'ancre ne sont pas comptés comme import ou échec
de ce transfert.

Le contrôle natif du fichier est séparé : il vérifie un enregistrement
du fichier de la **cible** et la stabilité de son pointeur lorsqu'il
existe, pas son contenu, sa présence sur disque ni son origine. La
réponse Web/MCP ajoute `lifecycle` sans modifier le reçu :
`receiptCorrelation=not-established`, `transfer=file=not-checked` et
`diskFileVerified=false`. Aucun retry, aucune transition de journal,
aucun accès à un client de téléchargement ou au système de fichiers.

Les binaires réels épinglés Sonarr/Radarr démontrent deux situations
distinctes dans une recette sans réseau externe : l'historique natif fictif
préchargé avec identifiant permet l'observation exacte d'un échec et exclut
un import d'un autre transfert ; le véritable envoi du descripteur artificiel
au client blackhole ne fournit **aucun identifiant de téléchargement**, donc
son cycle demeure non vérifié même si l'empreinte de référence correspond.
Ce dernier cas ne doit jamais être complété par un identifiant inventé.
