# Lancer la démo locale

Pour une prise en main ciblée, suis la [recette locale des brouillons et des droits Web/MCP](recette-arrpilot.md).

Depuis la racine du dépôt, utilise les versions de Node.js et de pnpm indiquées
dans `.node-version` et `package.json`, ainsi qu’OpenSSL disponible dans le terminal.
Sur un premier lancement, installe les dépendances avec `pnpm install --frozen-lockfile`.

```sh
pnpm build
node apps/server/test/local-demo-harness.mjs
```

Le terminal affiche le lien local et les identifiants fictifs. Ouvre le lien,
connecte-toi avec les identifiants fictifs, puis génère le code du second facteur dans un second terminal :

```sh
node apps/server/test/local-demo-harness.mjs --code
```

La démo lit au démarrage des séries et films fictifs sur des serveurs HTTP
locaux qui imitent [Sonarr](https://sonarr.tv/docs/api/) et
[Radarr](https://radarr.video/docs/api/). Chaque ligne indique sa source.
Deux Sonarr de test utilisent le même identifiant numérique pour deux titres
différents : les deux lignes restent visibles. Un troisième Sonarr répond
volontairement en erreur. Il est signalé comme indisponible, sans bloquer
l’affichage des séries des autres sources. Les serveurs sont arrêtés après
lecture. Aucune vraie instance n’est nécessaire ni contactée. L’instantané est
recalculé seulement lors d’un rafraîchissement manuel par l’administrateur.
Le filtre de titre peut se combiner avec le
sélecteur de source. Lorsque tu changes l’un des filtres, tu reviens à la
première page. La démo affiche trois résultats par page pour rendre le parcours
vérifiable avec peu de données.

Pour obtenir le même instantané dans un client MCP local, indique l’URL
`mcpUrl` et le jeton Bearer `fixtureMcpToken` fournis par le premier terminal.
`list_demo_library_sources` renvoie les catalogues regroupés par source avec
leur état. Les outils `list_library_series` et `list_library_movies` restent
disponibles pour les sources principales. `search_demo_library` accepte
`kind` (`sonarr` ou `radarr`), et facultativement `source`, `title`, `limit`
(20 par défaut, 100 au maximum) et `after`. Pour avancer, réutilise
`nextCursor` comme `after` avec les mêmes filtres. Un curseur absent des
résultats est refusé. Ce curseur est propre à l’instantané de démonstration.
Les statuts des sources restent distincts des lignes de résultats. Aucun de
ces outils ne modifie de données.

Le panneau **Ouvrir le regroupement des œuvres** est indépendant des filtres
de la liste. Il regroupe les copies dont l’identité TVDB (série) ou TMDB (film)
est confirmée dans l’instantané, sans les confondre avec le nombre d’exemplaires.
Les copies sans identifiant ou dont les identifiants se contredisent restent
visibles séparément. Le statut des sources indisponibles reste visible : les
comptes portent uniquement sur les données observées. La présence d’un fichier
de film reste celle déclarée par chaque source. Le même résultat est disponible
avec l’outil MCP local `list_demo_library_works`.

Les lectures de la démo prennent en compte le compte authentifié avant de
lister, filtrer ou regrouper les sources. Le parcours de test vérifie aussi un
observateur limité à une seule source : les autres sources ne figurent ni dans
sa recherche, ni dans ses comptes, ni dans ses messages de panne. Sans droit
de lecture, les listes visibles sont vides et une source précise n’est pas
accessible. Le test vérifie qu’un retrait est pris en compte dès la requête
suivante, puis que la désactivation du compte bloque ses lectures Web et MCP.
Le registre et les droits sont relus dans la base SQLite temporaire. Dans
**Configurer une instance**, l’administrateur peut confirmer ou annuler un
retrait ou un octroi de lecture pour l’unique observateur fictif, sur Sonarr Est
et Radarr principal seulement. Le changement est réversible et s’applique au
prochain appel Web ou MCP, sans reconfigurer les autres sources. Aucun client
OAuth de production ni accès à une instance réelle n’est fourni.

La démo démarre sur une adresse 127.0.0.1 et un port éphémère. Le démarrage
normal n’expose aucune de ces routes. Le compte, la base SQLite et le jeton MCP
sont réservés à cette démo. Ne pas réutiliser la configuration ou les identifiants
de production. Ctrl+C ferme la démo et supprime la base temporaire.

## Vérifier la bibliothèque d’un brouillon isolé

```sh
node apps/server/test/local-demo-harness.mjs --draft-preview
```

Connecte-toi comme administrateur, puis ouvre **Configurer une instance**.
Sur **Sonarr de test isolé**, clique sur **Tester le brouillon et afficher sa
bibliothèque**. Le banc n’accepte que l’adresse et la clé préparées à l’avance
pour ce brouillon. Une fois le test réussi, l’appel MCP local
`read_demo_validated_draft_library` avec le jeton administrateur lit la même
bibliothèque, sans argument.

L’aperçu expire après cinq minutes. Un changement d’adresse ou de clé oblige
à relancer la validation, et si le serveur de test s’arrête, l’aperçu est
indisponible plutôt que vide. Le brouillon reste désactivé : pas de nouvelle
source générale, d’accès pour l’observateur, de connexion réelle ou d’écriture.

## Rejouer le parcours Sonarr et Radarr ensemble

```sh
node apps/server/test/local-demo-harness.mjs --walkthrough
```

Dans une seule connexion locale (même procédure de second facteur) :

1. Dans **Séries**, filtre la bibliothèque sur Sonarr principal et repère
   _Après la brume_. Clique sur **Voir les épisodes manquants** dans sa ligne.
   Le pack fictif couvre les épisodes 1, 2 et 3 : il dépasse le seul épisode
   demandé. Ce n’est ni un résultat réel ni une recommandation.
2. Dans **Films**, ouvre les films manquants. Dans la comparaison des candidats
   fictifs, sélectionne **Tous**, puis ouvre les pages de _Les Balises du soir_
   sur Radarr principal. La première page conserve le rejet ; la suivante
   montre le candidat accepté dans la simulation.
3. Dans **Instances**, simule la panne. La liste Sonarr concernée devient
   indisponible et le candidat Radarr Ouest n’est plus consultable. Radarr
   principal reste visible : une panne n’est pas un catalogue vide.

Les appels MCP correspondants sont `list_demo_library_sources`,
`list_demo_missing_episodes`, `list_demo_missing_films` et
`read_demo_release_page`. Le test bout en bout compare les réponses Web/MCP,
vérifie les pages et rejoue le retrait d’un droit de lecture. Même si
l’observateur voit le même film, il ne peut pas reprendre une session ouverte
par l’administrateur. Aucun résultat de cette démo n’autorise un téléchargement.

## Essayer les droits de l’observateur

Relance la démo avec cette option si tu veux tester les deux rôles :

```sh
node apps/server/test/local-demo-harness.mjs --observer
```

Le terminal affiche en plus le bloc `fixtureObserver` avec l’e-mail, le mot
de passe et le jeton MCP de l’observateur fictif. Sans cette option, le lanceur
standard ne les affiche pas ; le mode `--walkthrough` les inclut aussi.
N’utilise ces identifiants que sur ce poste et pour
la démo en cours.

1. Connecte-toi comme administrateur dans un profil de navigateur et comme
   observateur dans un autre profil ou une fenêtre privée. Le générateur
   `--code` fonctionne pour les deux comptes ; exécute-le juste avant chaque connexion.
2. Côté observateur, **Les Archives de l’Est** est visible. Avec un client MCP
   qui tourne sur ce même poste, appelle `list_demo_library_works` avec
   `mcpUrl` et le Bearer `fixtureObserver.mcpToken` : seule la source
   `sonarr-east` est visible. Le jeton de l’administrateur correspond à un autre périmètre.
3. Côté administrateur, ouvre **Configurer une instance** et accorde puis retire
   l’accès souhaité dans **Accès de l’observateur de démonstration**. Confirme
   chaque changement. Recharge la médiathèque de l’observateur et relance
   le même appel MCP pour voir le même périmètre. Rétablis le droit pour
   retrouver la source. Il n’est pas nécessaire de se reconnecter.

Test automatisé du même parcours sur Chromium ordinateur et mobile :

```sh
pnpm test:e2e tests/e2e/local-demo.spec.mjs
```

<a id="parcours-web-et-mcp-a-rejouer"></a>

## Parcours Web et MCP à rejouer

1. Lance la démo avec `--observer` et connecte l’administrateur et l’observateur
   après leur second facteur, chacun dans une fenêtre ou un profil distinct.
   Ne copie les jetons que dans ton client MCP local, pas dans les journaux
   ou une discussion. Les identifiants et jetons ne valent que pour la démo.
2. Côté administrateur, dans **Films → Ouvrir les films manquants**, filtre par
   **Science-fiction**. **Un ciel de papier** apparaît ; dans le MCP, le même
   filtre s’écrit `{"kind":"film","genre":"science-fiction","state":"eligible"}`
   pour `search_demo_missing_media`. Dans le bloc qualité, **L’Écho des dunes**
   est présent sur Radarr principal, avec 1080p déclaré pour une cible fictive de
   2160p. Sa copie Radarr Ouest reste indépendante.
3. Dans **Séries → Ouvrir les épisodes manquants**, compare avec
   `list_demo_missing_episodes` pour le même compte. Affiche les copies non
   éligibles pour voir un épisode spécial, un transfert et une date inconnue.
   Dans l’autre fenêtre, après avoir retiré l’accès à Sonarr Est à l’observateur,
   recharge la page et refais le même appel avec son jeton : les observations
   de cette source disparaissent des deux côtés.
4. Côté administrateur, lance **Instances → Simuler la panne de démonstration**.
   Radarr Ouest devient inaccessible. Radarr principal conserve ses films,
   même si sa file et la résolution du fichier de test ne sont plus vérifiables.
   Une série reste visible sur Sonarr principal quand sa liste d’épisodes est
   indisponible. Sonarr Est garde ses épisodes, mais ne compte plus comme
   éligibles ceux pour lesquels la vérification de transfert a échoué.
   Compare les rapports Web et MCP du même compte après ce changement.

## Examiner les films manquants

Dans **Films**, ouvre **Ouvrir les films manquants**. Le scénario utilise la
date fixe du 9 décembre 2026. Par défaut, la liste n’affiche que les copies
surveillées sans fichier déclaré, dont le seuil de disponibilité est atteint et
pour lesquelles la file observée ne signale aucun transfert ou import en
cours. Affiche les autres copies pour distinguer non-surveillance, sortie à
venir, date inconnue, transfert en cours et transfert non vérifié. Si le seuil
est « sorti », seules les dates numériques ou physiques sont comparées.

Dans le tableau Web, **Cause observée** et **Jours depuis la date connue**
se combinent avec la source, le statut et les autres filtres. En MCP, utilise
`reason` et `minAgeDays` avec `search_demo_missing_media`. Par exemple,
`{"kind":"film","source":"radarr-west","reason":"file-in-transfer","minAgeDays":90}`
retient un film en transfert dont la date de référence est atteinte depuis au
moins 90 jours, pas un transfert qui dure depuis 90 jours. Avec
`minAgeDays: 0`, une date inconnue ou future (ainsi qu’un spécial sans durée
calculée) ne compte jamais comme zéro jour. Sans filtre de durée, ces lignes
restent consultables.

Le MCP local `list_demo_missing_films` renvoie les mêmes états, dates et
observations des sources autorisées. Une source
inaccessible ne contribue pas au comptage et n’est pas assimilée à une
médiathèque vide. Une absence déclarée n’implique ni fichier physiquement
introuvable ni version téléchargeable. Aucun média réel ou téléchargement.

Les collections de films lisent les membres connus via le catalogue HTTP
Radarr simulé. Le rapprochement TMDB est limité au catalogue de la même
instance et aux identifiants non ambigus. Si la lecture des collections échoue,
les observations des films restent disponibles. Le Web et le MCP séparent
les collections lues avec membres connus (`observed`), la réponse réussie
sans membre connu (`empty`) et la lecture en échec (`unavailable`). Aucun
de ces états n’indique qu’un fichier manque.
Les collections de films affichent les membres connus séparément pour chaque
source. Fichier présent, manque éligible, date future ou inconnue et membre
non observé restent distincts : une copie présente dans un Radarr ne remplace
pas celle d’un autre. Un membre non observé ne compte pas comme un fichier
absent, et aucun total ne présume que la liste est exhaustive. Une source
inaccessible ne produit aucune collection. Le résultat MCP expose
`collections` avec les mêmes droits que le Web.

La vue **Films manquants par œuvre** rassemble les copies d’un même film
par identifiant TMDB non ambigu. Les filtres sélectionnent les œuvres sur la
base des manquants visibles, puis la vue affiche leurs copies observées et
autorisées avec leur état par instance. Elle ne modifie pas le compteur des
manquants éligibles. Une copie sans identité confirmée reste distincte ;
une instance inaccessible ou non autorisée n’ajoute aucune copie. Le MCP
`list_demo_missing_films` expose les mêmes groupes dans `works`.

Dans les filtres des épisodes, choisir la source avant une série ou une
saison. Deux instances peuvent réutiliser le même numéro de série sans
désigner le même titre. Le changement de source efface les deux filtres ;
le changement de série efface la saison. Pour le même filtre avec le MCP,
utiliser `search_demo_missing_media` avec `kind: "episode"`,
`source` et, au choix, `seriesId` et `season`. La saison 0 cible
les spéciaux. Les synthèses restent indépendantes de la sélection.

La démo Sonarr compare le même numéro de saison et d’épisode ordinaire
uniquement dans les séries au même identifiant TVDB confirmé, avec une seule
série par instance. Elle distingue fichier déclaré présent ou absent, épisode
non observé, liste indisponible et dates connues contradictoires. Le
rapprochement ne suppose pas de numérotation absolue ni de présence ailleurs :
il ne change aucun compteur. Le résultat MCP des épisodes expose les mêmes
comparaisons via le champ `comparisons`.

Pour une copie dont la résolution est suivie, la démo peut afficher le
profil natif Radarr lu séparément (nom, coupure, autorisation
d’amélioration et seuils de score dans le MCP). Le profil est associé
par identifiant dans la même instance que le film ; une lecture non
vérifiée ne reprend pas un profil homonyme. La cible de résolution de
démo et la coupure du profil sont deux informations distinctes. Cette
lecture compare uniquement la qualité native déclarée du fichier à l’ordre
du profil, en respectant les groupes. Si les améliorations sont désactivées,
le repère de qualité est la première qualité autorisée. Un profil, un
identifiant ou un seuil non vérifié laisse le résultat indéterminé.
Le score du fichier et la conformité complète ne sont pas calculés.

Le bloc **Résolution des fichiers présents par source** compare uniquement
une cible explicite du scénario (720p, 1080p ou 2160p) avec la résolution
déclarée par le catalogue de fichiers Radarr sur cette instance, pas avec
une mesure du fichier. Une copie en dessous de la cible est une amélioration
possible, pas un film absent.
Si la résolution n’est pas observée, la comparaison reste inconnue. Ce
contrôle ne simule pas un profil Arr complet. Le même résultat figure dans
`quality` dans le MCP `list_demo_missing_films`.

## Examiner les épisodes manquants

Dans **Séries**, ouvre **Ouvrir les épisodes manquants**. Le scénario compte les
épisodes dont le fichier est déclaré absent, déjà diffusés à la date du
scénario, effectivement surveillés et sans transfert ni import actif dans une
file d’attente observée. Un épisode sans date de diffusion ou de saison 0
(spécial) est consultable, mais n’entre pas dans le nombre éligible. Une source en panne n’est pas assimilée à une
liste vide. L’outil MCP local `list_demo_missing_episodes` fournit les mêmes
observations sous les mêmes droits. Aucune recherche n’est déclenchée.

Dans la bibliothèque multisource, **Voir les épisodes manquants** sur une ligne
ouvre tous les statuts de cette série, même si elle n’est pas surveillée.
Le filtre s’appuie sur la source et l’identifiant natif : les deux entrées
_Latitude Zéro_ de `sonarr-main` (#21) et `sonarr-east` (#44) ne se mélangent
pas. Un clic relit les observations avec les droits courants. Si la série est
devenue inaccessible, le panneau l’indique sans élargir le filtre. **Retirer le
filtre de la série** revient à la vue générale. La requête MCP équivalente est
`search_demo_missing_media` avec `kind: "episode"`, `source` et `seriesId`.

Le tri de complétude utilise la fraction exacte « avec fichier / diffusés
connus », sans arrondir un pourcentage. Une saison à 0 / 1 reste comparable ;
une saison sans épisode diffusé connu apparaît en dernier dans les deux sens.
Le panneau suit les filtres de source, de série et de saison, mais ne recalcule
pas les dénominateurs selon le filtre de statut des épisodes manquants.
En MCP, `list_demo_season_completeness` accepte les mêmes filtres
(`source`, `seriesId`, `season`) et `sort` (`observed`,
`least-complete`, `most-complete`). Les identifiants de série et de saison
doivent être accompagnés d’une source.

Sous la liste, la complétude est calculée par saison et par instance. Elle
affiche les fichiers présents parmi les épisodes connus et déjà diffusés, puis
la même mesure sur les épisodes effectivement surveillés uniquement. Les
spéciaux, dates inconnues et épisodes futurs ne gonflent pas le dénominateur.
Si aucun épisode diffusé n’est connu, aucun ratio n’est affiché. Un trou est
un épisode diffusé déclaré sans fichier entre deux fichiers présents dans la
même saison et la même instance : un numéro d’épisode non observé n’est pas
un trou. Les mêmes compteurs figurent dans `seasons` dans le résultat MCP.

Le statut de diffusion (terminée, en cours ou inconnu) est fourni explicitement
par le scénario pour chaque copie de série. Une série terminée est signalée
comme incomplète seulement si au moins un épisode diffusé connu n’a pas de
fichier. L’absence de ce signal n’atteste pas que la série est complète.
L’état et le signal sont disponibles dans `seriesStates` côté MCP. Le champ
`episodesObservation` distingue une liste lue (`observed`), une liste lue et
vide (`empty`), et une liste non vérifiée (`unavailable`). Dans ce dernier cas,
aucun manquant ni ratio n’est déduit. Une source inaccessible ne produit
aucun état de série.

## Filtrer les manquants dans la démo

Les filtres portent sur les lignes : source, statut, surveillance effective,
genre déclaré et année du titre (de la série pour un épisode). Un genre absent
ou illisible n’est pas deviné. Le tri facultatif utilise
la date d’éligibilité du film ou de diffusion de l’épisode, avec les dates
inconnues en dernier dans les deux sens. Les récapitulatifs de collections,
de séries et de saisons ne suivent pas ces filtres.

Le tableau sépare titre, source, année, statut, surveillance, date connue
et nombre de jours écoulés jusqu’à la date du scénario. Cet âge ne date pas
la disparition d’un fichier. Les dates inconnues ou futures et les épisodes
spéciaux n’ont pas d’âge calculé. Le MCP expose la même valeur dans
`daysSinceKnownDate` (`null` lorsqu’elle n’est pas calculée).

Le tableau indique le motif principal de la décision (date pas encore
atteinte, transfert déjà en cours ou non vérifié, non-surveillance ou date
inconnue).
Il présente aussi l’origine de la date retenue : cinéma, numérique,
physique ou diffusion. Pour un film, seules les dates compatibles avec
son seuil minimal sont comparées ; une égalité numérique et physique
conserve les deux preuves. Une date d’éligibilité n’atteste pas qu’une
version est disponible. L’outil MCP expose `reason` et `dateSources`.

L’outil local `search_demo_missing_media` accepte `kind` (`film` ou
`episode`), et facultativement `source`, `state`, `monitored`, `year`,
`genre` (par exemple `science-fiction`) et `sort` (`date-asc` ou `date-desc`).
Le champ par source `queueObservation` sépare une file observée
(`observed`) d’une file non vérifiée (`unavailable`). Une file vide
fait partie des observations valides ; une file indisponible, ambiguë ou
incomplète ne suffit pas à classer un média autrement éligible. Il montre tous les statuts par défaut :
utiliser `state: "eligible"` pour retrouver la vue Web initiale. Un filtre
sur une source inconnue ou non autorisée renvoie le même résultat vide ;
une source autorisée mais indisponible garde son statut. Cette lecture ne
lance aucune recherche de fichiers ou de versions.

## Vérifier l’état des sources fictives

L’écran **Instances** affiche le dernier cycle de contrôle et distingue une
source inaccessible d’une médiathèque accessible, mais vide. Sonarr Est
montre une médiathèque qui reste accessible malgré un avertissement fictif
d’indexeur. Radarr principal montre un diagnostic de composant indisponible,
sans perdre son catalogue. Aucun indexeur n’est contacté. L’observateur
ne voit que ses sources autorisées. L’outil MCP local
`list_demo_source_health` fournit les mêmes observations sans rafraîchir la
démo. L’administrateur peut cliquer **Rafraîchir les sources de démonstration**
pour relancer la lecture des fixtures HTTP : le troisième Sonarr qui répondait
en erreur redevient accessible avec une médiathèque vide. **Simuler la panne
de démonstration** permet de refaire le parcours et rend aussi Radarr Ouest inaccessible. L’écran et le MCP montrent
les quatre dernières observations distinctes par source, en mémoire pour
la durée de la démo : la première observation ne date pas le début d’une
panne, et les vérifications répétées sans changement ne rajoutent pas de ligne.
Il n’y a ni taux de disponibilité, ni contrôle automatique, ni service réel.

## Ce que valide le parcours

| Critère du [chapitre 10](specifications/10-missing-media.md) | Périmètre vérifié                                                                                                                                                                                  |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-10-01                                                     | Sur données fictives : film futur, épisode diffusé, spécial, date inconnue, non-surveillance, transfert en cours et fichier présent sous sa cible. Une panne n’est pas assimilée à une liste vide. |
| AC-10-02                                                     | Sur données fictives : deux copies d’une œuvre restent distinctes, les saisons et séries terminées sont évaluées sur les épisodes connus de chaque source.                                         |
| AC-10-03 / AC-10-04                                          | Hors de ce jalon : la démo ne lance aucune recherche, ne change aucun profil, n’exécute aucune règle planifiée et ne valide pas l’historique ni les statistiques réels.                            |

Le [suivi de l’implémentation](https://github.com/valcriss/ArrPilot/issues/39)
reste ouvert. La lecture des fixtures et les tests ci-dessous ne valent pas
validation de bibliothèques réelles ni d’une installation en production.

## Compatibilité avec Sonarr et Radarr

Le workflow séparé `Arr compatibility` démarre [Sonarr 4.0.20.3014](https://github.com/Sonarr/Sonarr/releases/tag/v4.0.20.3014)
et [Radarr 7.0.3.10918](https://github.com/Radarr/Radarr/releases/tag/v7.0.3.10918)
sur des runners jetables, séparément et ensemble. Il vérifie l’empreinte SHA‑256 des distributions
officielles, puis isole les processus dans des espaces réseau distincts, sans
route externe et avec la seule interface loopback. Chaque instance utilise un
répertoire neuf et une clé éphémère. Le test vérifie l’accès refusé sans clé
et la lecture de la médiathèque vide avec l’adaptateur. Pour Sonarr, le
contrôle compare aussi la réponse HTTP du Web, après une connexion à deux
facteurs, et le résultat du gestionnaire MCP local : catalogue vide au
départ, puis série fictive ajoutée hors ligne à la base jetable entre deux
démarrages. Le retrait du droit masque cette série alors que Sonarr répond
toujours. Le banc compare aussi un épisode surveillé sans fichier dans les
réponses Web/MCP. Si le GET des épisodes est refusé, la série reste connue
mais le catalogue d’épisodes est indisponible, sans faux total. La file
naturellement vide de ce Sonarr jetable permet de constater qu’aucun transfert
n’y est signalé. Si la lecture de la file est refusée, les deux réponses
conservent l’épisode observé, mais indiquent que son état de transfert est
inconnu. Une page partielle, vérifiée sur fixture HTTP, ne prouve pas une file
vide. Aucun téléchargement n’est lancé. Après réattribution, arrêter Sonarr
rend la source indisponible. Le même banc vérifie que le Web et le MCP
renvoient un catalogue vide pour un Radarr officiel neuf, puis le même
film fictif sans fichier après ajout hors ligne à la base jetable entre deux
démarrages. Le retrait du droit masque cette fiche alors que Radarr répond ;
après réattribution, arrêter Radarr rend la source indisponible, pas vide.
La vue des films manquants affiche aussi la fiche, avec les dates de sortie
observées. Une lecture complète de la file Radarr naturellement vide
indique qu’aucun transfert n’y est signalé. Une lecture refusée laisse
l’état du transfert inconnu, tout comme une page partielle sur la
fixture HTTP. Dans les deux cas, la fiche du film reste visible. Le banc
n’ouvre pas de serveur MCP externe et ne pilote pas de navigateur.

Un test dédié réunit
deux serveurs HTTP simulés : le Web et le MCP conservent le film Radarr
quand Sonarr est arrêté ou n’est plus autorisé, même avec des identifiants
natifs identiques. Un troisième job rejoue ce scénario avec les deux
binaires officiels dans le même espace réseau isolé. Leurs bases et leurs
clés éphémères restent distinctes. Radarr continue de répondre quand
Sonarr est arrêté, sans qu’ArrPilot lance de téléchargement.
Les fixtures HTTP de la démo couvrent les catalogues non vides et leur
affichage. Ce contrôle ne valide ni d’autres versions, ni la production,
ni les scénarios avec plusieurs instances d’un même type.

### Brouillons d’instance

Le lien **Configurer une instance** ouvre un écran local réservé à
l’administrateur connecté avec le second facteur. Il permet de créer un
brouillon Sonarr/Radarr, de relire son nom et son adresse, et de voir si une
clé a été enregistrée. Le bouton **Renommer** change uniquement le nom du
brouillon, sans toucher à son adresse, à sa clé ou à ses réglages de démo.
Si un autre onglet change déjà le nom, la page relit la nouvelle valeur
au lieu de l’écraser. La valeur de la clé n’est jamais renvoyée. Utiliser
uniquement une adresse et une clé fictives : l’écran n’essaie pas de les
joindre et ne permet pas l’activation. Les brouillons restent absents de la
médiathèque et du MCP.

Dans la liste, **Prochaine étape** indique l’action utile à partir de ce qui
est enregistré : renseigner une adresse, ajouter une clé de test, choisir
un profil et un dossier, ou vérifier ces deux réglages sur le serveur de test.
**Modifier l’adresse** ne lance aucune connexion. Si l’adresse normalisée
change, la clé précédente est retirée. **Ajouter une clé** enregistre une
clé fictive pour cette adresse, sans en remplacer une déjà enregistrée.
Le résultat de vérification est visible sur la page en cours, sans devenir
un statut permanent ni une preuve de connexion réelle.

La vérification de compatibilité interroge aussi le statut de la version
officielle de Sonarr ou Radarr dans le réseau de test isolé. C’est le banc de
test qui choisit la destination locale, pas une adresse saisie dans l’écran.
Un statut joignable ne constitue pas encore une autorisation de connecter ou
d’activer un brouillon.

Le bouton **Tester la connexion de démonstration** consulte en HTTPS le
statut d’un serveur de test jetable Sonarr ou Radarr selon le type choisi.
La version affichée est fictive. Ni l’adresse ni la clé du brouillon ne
quittent le formulaire lors de ce test, aucun brouillon n’est modifié ou
activé. Le lanceur de démo utilise OpenSSL pour créer ses certificats
éphémères. Il n’installe ni n’utilise aucune autorité sur ton ordinateur.

Après un test réussi, choisir le profil qualité et le dossier racine
proposés par le serveur HTTPS de démonstration. La vérification relit
les références du type choisi. Un identifiant non disponible est refusé
sans sélection de remplacement. La vérification seule affiche un aperçu.
Pour éviter de changer le mauvais brouillon, **Préparer les réglages**
sur sa ligne sélectionne son type et sa destination, sans lancer de test
ni modifier le formulaire de création. Le bouton de test reste à cliquer.
En mode libre, sélectionner un brouillon du même type. Dans les deux cas,
cliquer sur **Enregistrer les réglages de démonstration** pour conserver les choix. Les deux références sont
relues avant la sauvegarde et s’affichent sur le brouillon après rechargement.
Elles portent une provenance de fixture et ne créent aucun dossier, ne
modifient pas Sonarr ou Radarr et n’activent jamais le brouillon.

Dans **Brouillons enregistrés**, **Vérifier la préparation** compare les
réglages sauvegardés aux références actuelles du banc HTTPS de démonstration.
Le récapitulatif distingue une sélection absente, confirmée, modifiée ou
disparue, ainsi que l’indisponibilité du banc. Cette lecture ne remplace
aucun réglage. Même avec un profil et un dossier confirmés, le brouillon
reste inactif : une connexion réelle et ses propres réglages devront être
validés séparément.

### Comparer deux exemplaires présents

Avec les mêmes étapes de compilation et de connexion, lance :

```sh
node apps/server/test/local-demo-harness.mjs --compare-copies
```

Dans **Films**, ouvre les films manquants puis **Comparer les copies du même
film**. Les deux exemplaires fictifs de _Les Balises du soir_ sont reliés par
leur identifiant TMDB, mais chaque carte affiche le profil, les seuils et le
score de sa propre instance. Le MCP expose les références dans
`qualityComparisons` de `list_demo_missing_films` ; elles renvoient au détail
`quality` du même résultat. La simulation de panne retire la comparaison
lorsqu’une des deux instances n’est plus disponible.

Les langues et les sous-titres proviennent des pistes renseignées par Radarr.
Une liste vide signifie que Radarr n’en a signalé aucun, pas qu’une analyse du
fichier a confirmé leur absence. Une piste sans code de langue n’est pas
présumée être dans la même langue que les autres.

Avec `--compare-copies`, le panneau « Comparer avec des candidats fictifs »
distingue la résolution du fichier présent de la résolution annoncée pour le
candidat. Une résolution plus élevée ne change pas un rejet simulé. Le
rapport Web et `list_demo_missing_films` exposent les mêmes observations,
uniquement pour le film et l'instance autorisés. Aucune recherche n'est lancée.
Le jeu de données s'inspire de la
[ressource de résultat Radarr versionnée](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseResource.cs),
sans reprendre les liens, les identifiants de téléchargement ni les données
d'indexeurs.

Dans ce mode, la comparaison signale séparément l'état et le nombre de
candidats observés par source, en distinguant zéro d'une source indisponible.
« Simuler la panne de démonstration » donne une observation partielle :
les candidats de la source encore disponible restent visibles.
Lancer avec `--expired-candidates` pour voir l'expiration à exactement
quinze minutes sur l'horloge de démonstration. La comparaison de copies
reste lisible, mais aucun ancien candidat n'est renvoyé au Web ni au MCP.
Ces scénarios simulent la fraîcheur des observations, pas des sessions de
recherche réelle ou des références de téléchargement.

La vue « Compatibles » est le défaut dans le Web et dans le nouvel outil MCP
en lecture seule `list_demo_film_candidates`. Les compteurs restent visibles
pour les candidats rejetés (y compris les rejets temporaires) et indéterminés.
Le filtre MCP `filter` accepte `compatible`, `rejected`, `unknown` ou `all`,
avec `source` en option. Le filtre ne change ni l'ordre, ni les scores, ni
les décisions ; l'observation conserve l'état des sources autorisées.

Les tailles du fichier et d'un candidat proviennent de champs distincts des
ressources Radarr versionnées
[`MovieFileResource`](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/MovieFiles/MovieFileResource.cs)
et [`ReleaseResource`](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseResource.cs).
La démo compare des données fictives : si les deux tailles sont renseignées,
l'écart signé vaut taille annoncée moins taille déclarée du fichier. Le MCP
garde les octets exacts et ne déduit jamais une taille de la résolution.

Le candidat fictif peut annoncer des codes de langue, distincts des codes
signalés par Radarr sur les pistes du fichier existant. Les codes sont rapprochés
à l’identique après normalisation de casse, sans synonymes ni déduction depuis
un titre. `null` signifie indisponible, `[]` sans code renseigné ; le
recoupement n’est calculé que si les deux listes contiennent des codes. Le
[champ natif de Radarr](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseResource.cs)
est une liste de langues de sortie, pas une liste de pistes audio. Dans la démo,
`radarr-west` illustre le rapprochement de `fra` avec une annonce `fra, eng`
tandis qu’une autre piste du fichier a une langue inconnue. Ce rapprochement ne
prouve ni la présence ni l’absence d’une piste chez le candidat et ne change
pas sa décision.

L'option `--episode-candidates` affiche le périmètre simulé des candidats
pour un épisode Sonarr dans « Ouvrir les épisodes manquants » en cochant
« Inclure les copies non éligibles », et dans `list_demo_missing_episodes`. Les champs du jeu de données reprennent
[la déclaration de Sonarr versionnée](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Indexers/ReleaseResource.cs)
pour le type pack, le numéro de saison et les numéros d'épisode déclarés.
Une liste vide ne prouve pas l'absence de l'épisode visé. Un pack de saison
qui liste cet épisode reste plus large, même s'il n'en liste qu'un seul.
Le rapprochement n'est ni un verdict de compatibilité ni un déclencheur
de recherche, téléchargement ou choix persistant.

En mode `--compare-copies`, choisir « Tous » dans le filtre des candidats puis
ouvrir les pages de la session pour `radarr-main`. La démo montre un candidat
par page pour rendre l'ordre visible (rejeté, puis accepté). Le MCP
`read_demo_release_page` prend la source et le film exacts, une page (1 par
défaut) et une taille (10 par défaut, au plus 30). Reprendre le même identifiant
de session et la même taille pour continuer. La session n'est pas persistée,
est liée au compte, à la source et au film et ne dépasse pas quinze minutes
depuis l'observation. Si les données ou autorisations ne sont plus disponibles,
l'ancienne référence ne donne accès à aucun résultat. La démo n'a pas d'outil
de sélection ni de téléchargement.

## Consulter l’agenda Sonarr et Radarr

Pour suivre une annonce modifiée de l’Agenda aux Notifications et rejouer le
récapitulatif, voir le [parcours Agenda et Notifications](demo-agenda-notifications.md).

Lance `node apps/server/test/local-demo-harness.mjs --calendar` après
`pnpm build` (l’agenda est également disponible dans `--walkthrough`).
Connecte-toi puis ouvre **Agenda**. La date de référence du scénario est le
9 décembre 2026. **Type d’événement**, **Source**, **Du** et **Au** permettent
de retrouver les diffusions et les sorties cinéma, numériques ou physiques.
La plage est inclusive ; les observations non datées restent dans **Date
inconnue** tant qu’aucune borne n’est choisie.

**Aujourd’hui**, **Demain**, **Semaine** (du lundi au dimanche) et **Mois**
partent de la date du scénario, pas de l’heure de ton appareil. **Période
précédente** et **Période suivante** déplacent cette vue d’un jour, d’une semaine
ou d’un mois. Tu peux revenir à la période du scénario ou modifier directement
**Du** et **Au** pour une sélection personnalisée. **Toutes les dates** rétablit
notamment le groupe sans date.

Chaque date reste distincte de la présence du fichier et n’implique aucune
disponibilité commerciale. **Fuseau des heures** choisit comment afficher un
instant Sonarr fourni explicitement, avec son décalage UTC. La date de
regroupement et les filtres restent basés sur le jour annoncé (ou le jour UTC
si aucun jour annoncé valide n’est connu). Ainsi une diffusion annoncée le
29 novembre peut être affichée le 30 novembre à Paris, sans quitter le groupe
du 29. Les heures restent séparées par copie et aucune n’est inventée pour les
dates seules ni pour Radarr. Le MCP expose `announcedOn` et `broadcastAt`
par copie ; l’instant UTC est normalisé à la milliseconde.
Pour une identité
TVDB/TMDB non ambiguë, la même date et le même type d’événement sont
regroupés, avec position saison/épisode identique pour une diffusion. Les
copies restent détaillées par instance. Seuls les contenus surveillés
apparaissent par défaut. Une panne ou une lecture partielle est signalée
sans transformer l’inconnu en absence de fichier.

Depuis le catalogue **Séries**, **Voir dans l’Agenda** ouvre directement la
sélection de la ligne. L’Agenda relit les droits et n’ouvre pas d’autre
copie si celle-ci n’est plus visible. Pour revenir à la vue sans filtre de
série, choisis **Toutes les séries** ou ouvre **Agenda** dans le menu.

Le filtre **Série** vise la copie d’une seule instance Sonarr. Le titre
est accompagné de la source et du numéro natif pour lever les homonymies.
Une copie absente ou ambiguë ne bascule pas sur une autre série. Ce filtre
s’applique également au résumé et à l’export ponctuel, sans modifier
les flux iCal enregistrés. Pour consulter la même sélection via MCP,
utilise par exemple `{"source":"sonarr-east","seriesId":21,"period":"week"}`.
`seriesId` nécessite `source` et filtre uniquement les diffusions.

`get_demo_calendar` applique les mêmes filtres : `source`, `seriesId`, `kind`
(`broadcast`, `theatrical`, `digital`, `physical` ou `release-unknown`),
`from`, `to` et `includeUnmonitored`. Les préréglages MCP sont
`period: "today" | "tomorrow" | "week" | "month"` et `offset` (par défaut 0,
entre −120 et 120, en unités de la période). Par exemple,
`{"period":"month","offset":1}` affiche le mois suivant. Ne combine pas un
préréglage avec `from` ou `to`. Les droits sont relus à chaque appel d’API ou
du MCP. Ceci reste une première vue locale avec des catalogues fictifs,
sans abonnement iCal, notifications, historique des dates ni connexion réelle.

### Export ponctuel

Le **Récapitulatif de la sélection** suit les mêmes filtres que l’agenda.
Un événement regroupé compte une fois, même si plusieurs sources le
déclarent. Une copie est la ligne d’une source pour cet événement, pas
un fichier. « À venir » signifie après le jour du scénario ; une date
inconnue ne compte que si la sélection l’inclut. Les changements
comptés sont ceux observés entre les deux derniers relevés complets,
pas un cumul. Le détail par source distingue un zéro quand la lecture
est disponible d’une valeur indisponible. Toute lecture partielle est
signalée ; sans source lisible, aucun total n’est calculé.

**Relire l’agenda** renouvelle l’observation et les droits en conservant
les filtres. En MCP, `get_demo_calendar_statistics` relit les droits à
chaque appel et accepte exactement les filtres de `get_demo_calendar`.

Le filtre **Étape de diffusion** isole les premières (numéro 1 d’une
saison régulière) et les finales explicitement signalées par Sonarr. Le
[champ natif de Sonarr](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Episodes/EpisodeResource.cs)
est distinct des fichiers ; les [trois valeurs reconnues par Sonarr](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/frontend/src/Episode/getFinaleTypeName.ts)
sont conservées par copie. Une finale n’est pas devinée à partir du
dernier épisode observé ; sa date passée ne confirme pas une diffusion
réelle. Pour une finale de saison ou de série, les fichiers de la saison
sont indiqués complets seulement si une même source déclare un inventaire
sans trou ni contradiction entre l’épisode 1 et cette finale, tous
fichiers présents. Une finale de mi-saison ne borne pas la saison.

Dans les _Archives de l’Est_, comparer la S03 (finale à date passée mais
fichiers manquants) à la S04 (fichiers complets déclarés, indépendamment
de la date). `get_demo_calendar` applique le même filtre `milestone`
(`premiere`, `midseason`, `season`, `series`) et retourne les mêmes
faits par source autorisée.

Dans **Instances**, un administrateur peut **Simuler un changement de
diffusion** : l’observation fictive déplace S01E02 des _Archives de l’Est_
du 12 décembre à 19 h UTC au 13 décembre à 20 h 30 UTC. Rouvrir **Agenda**
pour lire l’avant/après sur la copie Sonarr Est ; les heures suivent le
fuseau choisi. `get_demo_calendar` renvoie les valeurs précédentes dans
`previousSchedule` sur la même copie autorisée et filtrée. Une seconde
lecture sans nouveau relevé restitue le même constat ; un nouveau relevé
identique ne crée pas de doublon et n’affiche plus l’ancien changement.
Une date inconnue, une source partielle ou indisponible, une disparition
ou la réapparition après un échec ne constituent pas un déplacement.
Les deux relevés sont conservés seulement en mémoire dans la démo : pas
d’historique, de notifications ni de connexion réelle.

Dans **Instances**, **Simuler l’apparition de fichiers** fait déclarer
présent un fichier d’épisode dans Sonarr Est et un fichier de film dans
Radarr Ouest. Dans **Agenda**, **Fichiers nouvellement observés** liste
une seule ligne par copie, même si le film a plusieurs dates de sortie.
Le MCP restitue les mêmes copies en `newFiles` sur `get_demo_calendar`,
selon la sélection et les droits actuels. Un fichier ne compte que si
la même source l’a déclaré absent puis présent dans deux relevés
consécutifs complets. Un premier relevé, une panne, une lecture
inchangée et une réapparition après interruption ne produisent pas de
changement. Ce constat n’est ni une date de sortie, ni une heure
d’acquisition ou d’import. Aucun fichier réel, téléchargement ou envoi.

### Lire les observations internes de démo

Sur une démo fraîche, depuis **Instances**, l’administrateur peut
**Simuler un relevé avec changements**, qui combine les deux scénarios
sur le même nouveau relevé. **Notifications** affiche ensuite le
déplacement de diffusion et les fichiers apparus, chacun une seule
fois par copie pour son type de constat. La liste de notifications ne livre rien, et n’utilise que la dernière paire
de relevés. **Historique des comparaisons** garde par défaut en mémoire au plus cinq
résumés, tous contenus, par source. Un zéro signifie qu’une comparaison a
eu lieu sans changement ; une source indisponible ne donne pas de total.
Les droits sont relus à chaque consultation. Une source réaccordée attend
deux nouveaux relevés et ne récupère pas ses anciens résumés. L’historique
ne garde ni titre ni jeton et disparaît à l’arrêt de la démo.
`get_demo_comparison_history` renvoie les mêmes résumés en lecture seule,
du plus récent au plus ancien. Les arguments optionnels `source` et
`limit` (de 1 à 5) filtrent les résumés visibles. `counts: null` indique
une comparaison impossible et `history: []` ne prouve aucun résultat
pour les sources non visibles. `checkedAt` est l’instant UTC du relevé,
pas une heure de diffusion ni d’arrivée de fichier.
Le détail par source distingue l’absence de comparaison, une lecture
partielle et une comparaison complète sans changement. La liste
peut être filtrée par source ou type et **Relire les observations**
vérifie de nouveau les droits. `get_demo_notifications` effectue
la même lecture avec `source`, `kind` (`schedule-changed` ou
`file-appeared`) et `includeUnmonitored`.

**Prévisualiser le récapitulatif** relit l’observation et les droits
avant d’afficher un aperçu regroupé par type et source. Il compte
toutes les observations de la sélection, mais n’affiche que deux
exemples au total par défaut, répartis entre les groupes. Un total
nul signifie qu’aucune comparaison n’a été possible ; zéro signifie
qu’aucun changement n’a été observé dans la couverture indiquée.
`preview_demo_notification_digest` utilise les filtres de
`get_demo_notifications` et accepte `exampleLimit` de 0 à 8.
Aucun abonnement ni récapitulatif quotidien ou hebdomadaire :
la démo résume uniquement la dernière paire et n’envoie rien.

Dans **Observations récentes**, **Marquer comme lue** agit sur une seule
observation du compte connecté. Le compteur concerne la sélection visible ;
ouvrir ou prévisualiser la liste ne marque rien. Recharger la page conserve
le marquage de la paire fictive en cours. Un nouveau relevé a ses propres
identifiants, même si le changement est identique. Un accès retiré masque
les éléments concernés et empêche de les marquer depuis une ancienne page.
Les indicateurs restent en mémoire, sans historique ni mutation via MCP.
**Non lues seulement** masque les lignes lues dans la liste sans modifier
le contenu du récapitulatif. **Marquer les non-lues affichées** applique
le marquage à la sélection courante, jusqu’à 128 lignes, sans toucher
aux observations masquées par les filtres. Si une ligne a changé de
relevé ou n’est plus autorisée, aucune ligne du groupe n’est marquée.
**Voir le détail** relit la comparaison avec les droits du compte au clic.
Le détail indique la source, le média et, pour une annonce modifiée, les
valeurs avant et après. Une observation périmée ou retirée affiche un état
indisponible sans proposer une autre copie. Ouvrir le détail ne marque rien.
Depuis le détail d’une annonce modifiée, **Voir cette annonce dans l’Agenda**
relit les droits et la paire à l’arrivée. La vue ne montre que la copie
précise et ne s’ouvre pas si elle est devenue indisponible ou ambiguë.
Aucun export n’est lancé. **Afficher tout l’Agenda** revient à l’Agenda habituel.

Dans **Préférences du récapitulatif**, chaque compte de démo peut
enregistrer une source à laquelle il a accès, le type d’observation,
une fréquence souhaitée, une heure et un fuseau. Les réglages
survivent au rechargement de la page, mais restent en mémoire côté
serveur. **Prévisualiser la sélection enregistrée** relit les droits
et applique le filtre sauvegardé à la dernière paire. Si la source
n’est plus autorisée, la sélection est indiquée comme indisponible
et l’aperçu ne s’élargit pas à d’autres sources. Ni envoi, ni
programmation réelle, ni modification via MCP. L’échéance affichée
est une projection depuis l’horloge fixe de la démo, dans le fuseau
enregistré. Elle est quotidienne ou hebdomadaire le lundi local, et
ne paraît pas si la source est révoquée. Une heure locale inexistante
au printemps est sautée ; si l’heure se répète à l’automne, seule
sa première occurrence compte. Le mode **Aucune** ne projette pas
de prochaine échéance.

**Simuler l’échéance enregistrée** montre quel total la dernière paire
comparable produirait à cette échéance fictive. Ce n’est ni une prévision
de changements futurs ni un récapitulatif effectivement envoyé. Le serveur
relit l’échéance, les réglages enregistrés et l’accès à leur source ; une
comparaison indisponible ou une sélection modifiée depuis l’affichage ne
produit pas de résultat. Rejouer la même échéance pour ce compte ne
produit pas de second total. La démo retient au plus 32 échéances par
compte, en mémoire, et ne déclenche aucun minuteur, webhook ou e-mail.

### Vérifier le cycle d’un flux iCal privé dans la démo

Le test Chromium de l’agenda vérifie un flux fictif de bout en bout
sur le serveur de démo, uniquement sur `127.0.0.1` avec `--calendar`,
`--walkthrough` ou `--calendar-storage`. Les routes suivantes sont absentes
du serveur normal.
Dans **Agenda**, ouvrir **Gérer les flux iCal**, sélectionner une
source lisible et régler l’horizon et la durée de validité. Après création,
**Vérifier la lecture locale** confirme l’accès sans télécharger de fichier ;
seuls les résultats de création ou de remplacement affichent le secret fictif.
Fermer la gestion, changer de page ou masquer le résultat l’efface de la vue.
**Mes flux** conserve les métadonnées et permet de révoquer un flux : une
nouvelle lecture n’est alors plus possible. Pour garder le flux mais changer
son secret, **Remplacer le secret du flux** demande une confirmation.
Le résultat ne réaffiche que le nouveau secret ; l’ancien ne répond plus,
même si une lecture n’avait pas encore terminé. L’identifiant, la sélection,
les droits initiaux et la date d’expiration sont inchangés. Aucun outil MCP ni client
calendrier externe ne gère le flux.

Contrat HTTP testé par la démo :

- `GET /api/v1/demo/library/calendar-feeds` liste les métadonnées des
  flux visibles du compte connecté et fournit un jeton CSRF propre à ces routes.
- Un `POST` sur ce chemin demande la création avec `action: "issue"`
  et une `selection` (par exemple `source: "sonarr-east"`,
  `horizonDays: 30`, `lifetimeDays: 1`), le remplacement avec
  `action: "rotate"` et l’`id`, ou la révocation avec `action: "revoke"`
  et l’`id`. Il faut la session, l’origine locale exacte et l’en-tête
  `X-ArrPilot-Csrf`. Le secret n’est remis qu’à la création ou au
  remplacement, et n’apparaît pas dans la liste.
- `GET /api/v1/demo/library/calendar-feed.ics` attend exclusivement
  `Authorization: Bearer <secret>`. Pas de secret dans l’URL ni le cookie.
  La réponse autorisée est un calendrier avec `Cache-Control: no-store`.
  Un secret absent, inconnu, expiré ou révoqué renvoie le même 404 vide.

Les droits sont relus à chaque rendu, sans ajout automatique des
sources acquises après la création. Une lecture indisponible
ou sans droit ne fournit pas un iCal vide ; un catalogue accessible
et lisible sans événement correspondant en fournit un. Les flux sont
perdus à l’arrêt de la démo. Le test ne publie pas de lien et
n’installe pas de véritable abonnement.

Les profils habituels restent en mémoire. Le profil de test
`--calendar-storage` utilise une SQLite temporaire, propre à l’exécution
de la démo et supprimée à son arrêt normal. Il ne modifie pas la base
d’authentification de la fixture ni celle d’une installation. Pour le secret
iCal, seule l’empreinte est enregistrée. Pour le récapitulatif, la base ne
retient que l’identité du compte de démo et l’instant UTC : ni préférences,
ni total, ni contenu. La comparaison et les droits sont relus avant le
contrôle du doublon. Aucun envoi ni travail planifié n’est effectué.
Pour les marques de lecture, seuls le compte, le numéro du dernier relevé
comparé et les identifiants opaques cochés sont conservés. Une paire plus
récente invalide les anciens identifiants et remplace les anciennes marques
lors du prochain marquage. Un autre compte et les lignes hors sélection
restent inchangés. Le secret qui sert à calculer ces identifiants reste en
mémoire ; cette démo ne promet pas la reprise après un redémarrage complet.
L’historique conserve ici les cinq derniers résumés dans ce même fichier :
numéro de relevé, instant UTC, sources et compteurs, sans titre ni droits
persistés. Une connexion indisponible ne renvoie pas de faux historique vide.

Un scénario Chromium dédié ferme et rouvre la connexion au fichier
depuis le canal privé du harnais, puis vérifie dans l’Agenda les
réglages et l’échéance, le rejet de l’ancien secret après
remplacement, et la révocation. Le scénario vérifie aussi dans Notifications
qu’une même échéance du compte n’est pas rejouée après réouverture et
que seules les marques de lecture du bon compte subsistent. Les résumés
restent identiques après réouverture ; les droits retirés ou réaccordés
ne rétablissent pas les anciens résumés pour l’observateur. Il ne
redémarre pas l’application entière. Aucune commande HTTP ou MCP de réouverture n’est exposée.
Les tests du service vérifient aussi la concurrence entre deux
connexions et le recul de l’horloge.

### Télécharger un fichier de calendrier

**Exporter la sélection (.ics)** télécharge un fichier local. Le clic relit les
droits et les observations auprès de l’API ; il n’exporte pas une ancienne
liste affichée après une révocation. Les filtres courants sont réappliqués et
les entrées sans date sont omises. Le fichier contient un événement par copie
autorisée : deux instances qui annoncent des horaires différents gardent
chacune leur horaire, avec le nom de la source. L’identifiant stable repose
sur la source, le média natif, le type et, pour une diffusion, la position de
l’épisode, pas sur sa date.

Les heures prouvées sont exportées en UTC ; les dates seules restent des
événements à la journée sans heure. L’export suit la
[RFC 5545](https://www.rfc-editor.org/rfc/rfc5545). Rien n’est envoyé ni importé
automatiquement. Un fichier déjà téléchargé n’est pas révoqué lorsque les
droits changent ; supprime-le si nécessaire.

### Diagnostic d’installation / Installation diagnostics

Dans **Instances**, un administrateur authentifié avec son second facteur
accède aux indicateurs du diagnostic local : schéma vérifié au démarrage,
administrateur, TOTP et disponibilité non évaluée. L’écran ne teste aucune
instance Arr, ne modifie aucun réglage et efface les anciennes valeurs si la
lecture échoue ou si l’accès est retiré. Le serveur habituel ne sert pas
cette route.

In **Instances**, an administrator signed in with the second factor can
view startup schema, account and TOTP flags. Readiness is not assessed.
The panel does not test Arr connectivity or change settings, and clears
previous values if a refresh fails or access is revoked. This route is
only available in the local test harness.

## Partager une source de test en lecture seule

```sh
node apps/server/test/local-demo-harness.mjs --draft-publication
```

Connecte-toi comme administrateur, puis teste le **Sonarr de test isolé**
depuis **Configurer une instance**. Après validation, clique sur **Ajouter à la
bibliothèque de test**. Le brouillon reste désactivé : la source n’est visible
que dans la bibliothèque de démonstration de l’administrateur. Pour la rendre
visible au compte observateur fourni par le banc, utilise **Autoriser la lecture
pour l’observateur**.

La bibliothèque Web et l’appel MCP local `list_demo_library_sources` appliquent
les mêmes droits. Retirer l’accès n’affecte que l’observateur ; retirer la source
la masque pour tous. Un changement d’adresse ou de clé masque aussi la source,
tandis qu’un serveur de test indisponible reste signalé aux comptes autorisés.
Ce réglage est conservé si la base de test est fermée puis rouverte, mais le banc
supprime cette base temporaire en s’arrêtant. Aucun changement de configuration
ni téléchargement n’est envoyé à Sonarr.

### Rejouer le même parcours en HTTPS vérifié

```sh
node apps/server/test/local-demo-harness.mjs --draft-https-publication
```

Le banc prépare le brouillon, une autorité de test et un certificat HTTPS
éphémères. Le statut et le catalogue sont lus sur deux connexions vérifiées
séparément. Si le certificat est refusé, la lecture est indisponible : la clé
n’est pas remise au transport et aucune requête HTTP n’atteint Sonarr. Une
source déjà ajoutée reste signalée comme indisponible aux comptes autorisés
et redevient lisible quand la confiance est rétablie. Aucun repli HTTP,
aucun certificat ajouté au système et aucune connexion à une instance réelle.

### Mettre côte à côte Sonarr et Radarr en HTTPS

```sh
node apps/server/test/local-demo-harness.mjs --dual-draft-https-publication
```

Sous **Configurer une instance**, teste puis ajoute les deux brouillons
préconfigurés. L’accès de l’observateur est indépendant pour chaque source :
accorder la lecture à Sonarr n’ouvre pas celle de Radarr. Les deux catalogues
sont visibles en lecture seule depuis le Web et le MCP local avec les mêmes
droits. Un refus de certificat rend la source concernée indisponible sans
masquer l’autre et sans transférer de clé. Le banc utilise des certificats,
clés, ports et bases de test séparés. Rien n’est écrit dans Sonarr ou Radarr.

Après avoir ajouté chaque brouillon HTTPS, **Lire les profils et les dossiers**
affiche ses références de destination sans modifier les réglages. Le MCP local
les lit avec `read_demo_source_destination_references` et l’identifiant exact,
par exemple `radarr-draft-fixture`. Un observateur non autorisé ne reçoit
aucune référence. Chaque liste distingue une réponse vide d’une lecture
indisponible ; les références de l’autre source ne servent jamais de secours.

Après lecture, choisis explicitement un profil et un dossier, puis clique sur
**Vérifier cette destination**. Le banc relit les deux références associées à
cette source. L’aperçu distingue une référence confirmée, renommée ou
déplacée, absente, et une lecture indisponible. Le MCP expose le même aperçu
avec `preview_demo_source_destination` (source, type, ID et nom du profil,
ID et chemin du dossier). Une sélection ne change pas les réglages, ne
lance aucune recherche et ne peut pas être transférée à une autre source.

Pour simuler la préparation d’un ajout, choisis un film ou une série de test
et la destination, puis clique sur **Prévisualiser l’ajout**. Les homonymes
ont des identifiants fictifs distincts. L’écran et
`preview_demo_source_addition` revérifient le couple choisi et le catalogue
de cette seule source. Ils distinguent une copie déjà présente, une absence
de correspondance dans le catalogue lu, des preuves incomplètes ou en
conflit, et une lecture indisponible. Ce résultat n’est pas une autorisation
d’écrire. Aucun appel de recherche, ajout ou téléchargement n’est envoyé.

Le **Mode de surveillance (facultatif)** décrit la demande sans la lancer :
surveillance seule, recherche initiale simulée, recherche manuelle plus tard,
ou absence de surveillance. Pour une série, choisis toutes les saisons
connues, les dernières ou des numéros précis. S00 est explicite et les
saisons futures ne sont pas ajoutées à la liste observée. Le MCP accepte le
même objet `intent` en option. Une copie existante reste inchangée et un
profil, dossier ou catalogue non confirmé empêche de décrire un ajout.

**Ajouter au lot de test** permet de réunir temporairement des films et des
séries de test depuis les deux cartes. Retire les lignes inutiles puis
clique sur **Prévisualiser le lot**. Le MCP expose le même parcours avec
`preview_demo_source_addition_batch` et un tableau `items` de huit demandes
au plus. Chaque titre reçoit un résultat indépendant. Deux demandes pour
le même titre et la même source sont refusées sans choisir l’une d’elles.
Une source indisponible ou dont les droits ont été retirés ne masque pas
les autres. Le lot disparaît quand tu recharges la page. Aucun ajout,
changement de surveillance, téléchargement ou recherche n’est lancé.

## Vérifier la connexion OAuth du MCP dans un banc local

Ce test d’intégration lance temporairement des écouteurs sur `127.0.0.1` :
un fournisseur OAuth en mémoire, une ressource MCP protégée et la route
Web de la médiathèque avec des sessions de test. Il est séparé du serveur
normal et de la démo Web interactive. Pour le rejouer :

```sh
pnpm build
pnpm --filter @arrpilot/server test:mcp-oauth-fixture
```

Le client du SDK MCP découvre le fournisseur à partir de la réponse
d’authentification, obtient un jeton court par Authorization Code avec PKCE
S256, vérifie l’émetteur du retour et ne voit que des outils de lecture :
`list_demo_library_sources`, `search_demo_library`, `list_demo_missing_films`,
`list_demo_missing_episodes`, `get_demo_calendar`,
`get_demo_calendar_statistics`, `get_demo_source_diagnostics`,
`list_demo_addition_options` et
`preview_demo_source_addition_batch`. Deux clients de test lisent les mêmes catalogues
fictifs que le Web, chacun avec son compte et sa session séparée. Le MCP
applique à la fois les sources approuvées lors du consentement et les droits
courants du compte dans la base SQLite jetable. Une nouvelle source autorisée
dans le Web n’élargit pas un consentement existant. Une source retirée disparaît,
alors qu’une source autorisée en panne reste signalée comme indisponible. Le test vérifie également qu’un mauvais vérificateur PKCE ou un code déjà
utilisé sont refusés, et que la révocation prend effet avant l’expiration du
jeton. Le scope unique est `library:read` et le jeton est destiné à une seule
URL MCP.

Les comptes et leurs clients sont fictifs et préenregistrés. Le test appelle
les mêmes routes de consentement que le Web de démo. Aucune route OAuth ou MCP
n’est ajoutée au serveur de production. Cette preuve ne couvre pas les comptes
réels, DCR/CIMD, Claude ou ChatGPT. Aucune instance Arr n’est contactée.

Pour essayer la gestion de ces autorisations dans le Web de démo après
`pnpm build`, lancer :

```sh
node apps/server/test/local-demo-harness.mjs --oauth-grants
```

Dans **Connexion MCP**, chaque compte voit uniquement ses propres
autorisations fictives et leurs sources encore autorisées. Le retrait demande
une confirmation et n’affiche ni jeton ni identifiant interne du fournisseur.
Ces autorisations sont en mémoire et réinitialisées à chaque lancement.
Le test d’intégration OAuth vérifie séparément qu’un retrait effectué par
la route Web coupe la lecture d’un jeton encore valide, sans révoquer celui
d’un autre compte.

Ce même mode de démo fournit des liens de consentement fictifs, destinés à
chaque compte de test. L’écran affiche le client, le droit de lecture et les
sources actuellement permises, sans présélection. Une demande ne peut être
acceptée ou refusée que par son compte et expire après deux minutes. Le test
SDK vérifie qu’un refus ne donne pas de code, que l’accord ne s’utilise qu’une
fois et que le fournisseur tient compte des seuls choix approuvés.

Pour utiliser un SQLite jetable à la place du stockage en mémoire de la
démo, lancer le même banc avec `--oauth-grants-storage`. Le stockage contient
les consentements, leurs sources et leur état de révocation, mais pas de
jetons d’accès ou de renouvellement. Son fichier est privé et supprimé à
l’arrêt du banc. La recette vérifie qu’une fermeture puis réouverture du
**même stockage**, avec le fournisseur de test toujours actif, conserve la
liste et ne réactive pas un consentement retiré. Elle ne restaure aucune
session du fournisseur après un arrêt complet.

Le renouvellement de la connexion est désactivé par défaut. Quand le banc le
propose, le compte doit cocher une case distincte pour l’autoriser. Le
consentement, y compris ce choix, survit à la réouverture du stockage de démo.
Le fournisseur garde les jetons en mémoire, vérifie les droits à chaque
renouvellement et remplace le jeton de renouvellement. Le test vérifie que
le nouveau jeton d’accès continue à lire uniquement les sources approuvées,
qu’un jeton de renouvellement retiré ou déjà remplacé est refusé et que
l’autre compte conserve son accès. Le Web interactif affiche le choix avec
une demande fictive ; c’est le banc d’intégration qui utilise le fournisseur.

Dans **Connexion MCP**, le bouton **Lancer la vérification locale** vérifie
la découverte du document de métadonnées de la ressource, le refus d’une
lecture sans jeton, puis la lecture d’un catalogue fictif via le SDK MCP.
Chaque étape est marquée vérifiée, en échec ou non exécutée si une étape
préalable a échoué. Le bouton n’apparaît que dans la démo OAuth et le
rapport exige une session. Le serveur ne reçoit pas d’URL à vérifier et
n’ouvre aucune connexion réseau pour ce rapport. Il n’atteste ni une
connexion à Claude ou ChatGPT, ni la configuration d’un proxy HTTPS public.

La recherche OAuth de la démo accepte le type (Sonarr ou Radarr), la source,
le titre et l’année. Elle partage le filtre et le tri du Web, mais ne voit
que les sources approuvées pour ce client. Un curseur opaque se réutilise
avec les mêmes filtres et la même autorisation pendant deux minutes au plus.
Chaque page relit les droits. Le banc garde jusqu’à 16 positions par compte
et 128 au total ; il ne présente pas une liste incomplète comme terminée.
Si la position n’est plus visible, le client
doit repartir de la première page ; une source en panne n’est pas assimilée
à un catalogue vide. Le banc OAuth vérifie ces cas avec deux comptes.

Le même client de démo peut consulter les films et épisodes sans fichier
déclaré. Le Web et le MCP partagent le calcul des dates et des états : une
source disponible sans résultat, une panne, un transfert observé et une
date inconnue restent distincts. Un client sans autorisation sur une source
ne voit ni son état ni ses données ; si le droit disparaît pendant une
lecture, ses résultats sont écartés. Aucun appel de recherche ou de
téléchargement n’est déclenché.

Le banc OAuth affiche aussi les diffusions Sonarr et les sorties Radarr
avec les mêmes filtres de source, de type et de période que le Web. Le jour
annoncé reste distinct de l’heure UTC observée ; une date inconnue ne
correspond à aucun filtre de dates. Les statistiques utilisent exactement
le même périmètre : une panne donne un total inconnu pour cette source,
pas zéro. Le banc ne propose ni abonnement iCal, ni notifications, ni
planification par OAuth.

Pour préparer plusieurs ajouts fictifs, le client SDK du banc OAuth utilise
`list_demo_addition_options` pour la source Sonarr ou Radarr choisie. Il peut
distinguer les homonymes par année et identifiant, voir les saisons de test
et choisir un profil et un dossier racine de cette source. Il transmet ses
choix explicites à `preview_demo_source_addition_batch` (huit titres maximum).
L’aperçu ne bascule pas sur une autre source si un dossier a changé ou
qu’une instance est indisponible. Un film déjà présent n’est pas modifié ;
les saisons proposées ne promettent ni diffusion ni téléchargement.

Le banc compare l’aperçu groupé du Web à celui du MCP. Seules les sources
encore accessibles et approuvées par le compte peuvent livrer des données au
MCP. Une révocation pendant le lot retire les lignes de cette source sans
masquer les autres. Le MCP expose une simulation de lecture, ni une recherche
externe, ni une opération d’ajout ou de téléchargement.

Le diagnostic local du banc OAuth indique l’heure du contrôle, la version
Arr effectivement observée, la lecture du catalogue et l’état d’observation
de la file. Un catalogue vide peut être sain ; une file indisponible ne prouve
pas l’absence de transfert. Le diagnostic distingue un refus d’accès, une
réponse inattendue, un délai dépassé, une version non vérifiée et une lecture
de catalogue impossible. Seul un motif normalisé est retourné, jamais la clé,
l’adresse ou le texte d’une erreur de la source.

Dans le banc OAuth, la lecture Web privée et le MCP partagent le résultat.
La sélection MCP par identifiant de source ne lit que cette source si elle
reste autorisée. Une source masquée ou hors du consentement n’est pas sondée.
Ni historique d’incident, ni calcul de disponibilité, ni collecte planifiée,
ni action sur une instance réelle dans ce parcours.

La démo d’instances isolées (`--dual-arr`) affiche aussi cette lecture dans
**Instances → Diagnostic des sources Sonarr et Radarr**. Le résultat ne
concerne que les sources visibles au compte. « Relire le diagnostic »
effectue une nouvelle consultation et efface les données précédentes tant
que le contrôle n’a pas répondu. Un catalogue vide, une file inconnue et
une lecture refusée ont des libellés différents. L’écran ne modifie ni la
configuration, ni la file de transferts, et ne déclenche pas de recherche.

### Journal privé des simulations de surveillance

Pour essayer le parcours complet, lance
`node apps/server/test/local-demo-harness.mjs --monitoring-journal` après
avoir construit le dépôt. Ouvre l’interface de recette, ajoute un film ou une
série au suivi groupé, puis choisis la cible. Prévisualise et confirme
l’enregistrement séparément. La section « Journal privé des simulations »
affiche les 24 derniers événements par compte et permet de prévisualiser
l’annulation d’un résultat fictif pendant 30 jours.

Le MCP local de cette même recette propose `record_demo_monitoring_simulation`
(avec `confirmed: true` après accord explicite), `get_demo_monitoring_simulations`
et `preview_demo_monitoring_simulation_undo`. Le serveur relit le suivi
observé avant d’enregistrer ; un groupe devenu incohérent ou non accessible
n’est pas enregistré partiellement. Un résultat plus récent, une observation
devenue différente ou le retrait du droit empêchent la prévisualisation.

Le journal est séparé du catalogue, de l’historique fictif prédéfini et de
la base d’installation. Les événements survivent à la réouverture de la base
SQLite de recette ; l’arrêt du banc de test supprime les fichiers temporaires.
Aucune opération n’est appliquée à Sonarr ou Radarr et aucune recherche,
règle active ou annulation réelle n’est lancée.

### Catalogue jetable pour une collection de films

Le test de recette HTTPS du serveur utilise une base SQLite jetable pour
parcourir l’ajout d’un lot fictif sans écrire dans Radarr. Après choix du profil
et du dossier exacts, la session Web valide séparément l’enregistrement.
La fiche de collection sépare les films enregistrés en recette des présences
réellement observées sur la source. Une fois la base rouverte, le même compte
retrouve les films en recette via le Web et le MCP, dont l’autorisation reste
en lecture seule. Un doublon de recette refuse l’inscription du lot sans le modifier.
Un changement de droits, de source ou de disponibilité est revérifié avant
l’écriture locale ; les films futurs ou non vérifiables ne sont pas inscrits.

Ce stockage n’est activé que par le banc de test. Il ne contient pas de clé
Arr et n’est pas monté dans le serveur normal. Aucun appel de modification,
recherche de fichiers ou téléchargement n’est envoyé à la source Arr.

```sh
pnpm --filter @arrpilot/server build
pnpm --filter @arrpilot/server test:arr-tls
```
