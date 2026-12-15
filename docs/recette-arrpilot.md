# Recette locale : du brouillon aux droits Web et MCP

Ce parcours se joue avec des données fictives, sans connecter tes instances.
Il vérifie la connexion en deux étapes, les réglages de deux brouillons et
la cohérence des droits entre le navigateur et le MCP.

## Rejouer le parcours

1. Suis les [prérequis de la démo locale](local-demo.md), puis lance
   `node apps/server/test/local-demo-harness.mjs --observer`. Ouvre l’URL locale
   affichée et connecte l’administrateur. Pour le code du second facteur, utilise
   `node apps/server/test/local-demo-harness.mjs --code` dans un autre terminal.
2. Ouvre **Configurer une instance** et crée **Séries de recette** (Sonarr)
   et **Films de recette** (Radarr). Utilise des adresses fictives comme
   `https://sonarr.example.invalid/` et `https://radarr.example.invalid/`,
   et une clé fictive pour chaque brouillon. Ne saisis pas de clé réelle.
3. Pour chacun, clique sur **Préparer les réglages**, puis sur
   **Tester la connexion de démonstration**. Vérifie que le bon brouillon est
   désigné, choisis un profil et un dossier, puis **Enregistrer les réglages de
   démonstration** et **Vérifier la préparation**. Les deux restent des
   brouillons. Rien de nouveau n’apparaît dans la médiathèque.
4. Dans un autre profil ou une fenêtre privée, connecte l’observateur fictif
   avec un code généré juste avant sa connexion. Il voit **Les Archives de
   l’Est** mais ne peut pas gérer les brouillons. Dans ton client MCP local,
   appelle `list_demo_library_sources` sur `mcpUrl` avec le Bearer
   `fixtureObserver.mcpToken` : seule la source `sonarr-east` est listée.
5. Côté administrateur, retire l’accès **Sonarr Est** et confirme. Recharge
   la fenêtre de l’observateur et refais le même appel MCP : la source disparaît
   des deux côtés. Le catalogue de l’administrateur reste inchangé.

Dans **Instances**, **Source du diagnostic** filtre le dernier état chargé
sans relancer de contrôle. L’appel MCP `list_demo_source_health` accepte par
exemple `{"source":"sonarr-east"}`. Après le retrait, relis les états dans
le navigateur : la source n’est plus visible. Côté MCP, un identifiant
inconnu et une source sans droit renvoient tous deux une liste vide.

Dans **Aperçu de la destination**, compare l’instance demandée, la préférence
utilisateur et le défaut de l’installation. À défaut, l’unique source
compatible est proposée ; si plusieurs restent possibles, l’écran demande
un choix. Une demande explicite indisponible ne choisit jamais une autre instance.
L’aperçu se sert du dernier état autorisé : il ne lance aucun nouveau contrôle
de santé, ne mémorise pas les réglages et ne permet aucune action sur un média.

**Réglages fictifs de cette instance** propose un profil et un dossier selon
le choix explicite, puis la préférence simulée, puis le défaut de l’instance.
Les identifiants sont propres à l’instance, même quand deux instances de test
utilisent les mêmes nombres : changer d’instance efface les choix précédents.
Ces profils et chemins fictifs sont lus sur le serveur TLS de recette, pour
l’instance retenue uniquement. Une réponse arrivée après un changement de
destination ne remplace pas les réglages du nouveau choix.

Une liste vide affiche « Aucun dossier racine configuré » et désactive son
sélecteur, tout en laissant les profils disponibles. Si la lecture a échoué,
l’aperçu n’affiche aucun ancien réglage et propose de réessayer la lecture.
Réessayer ne teste pas le brouillon et n’enregistre rien.

Pour rejouer les contrôles sur Chromium ordinateur et mobile :

```sh
pnpm build
pnpm test:e2e tests/e2e/local-draft-walkthrough.spec.mjs
```

Le test démarre et arrête sa propre démo locale. N’utilise les identifiants
et jetons affichés que pour la session fictive sur ton poste.

Le test retire aussi le profil Sonarr sélectionné sur le serveur fictif. Il vérifie
que l’ancien choix est refusé avec un message explicite, qu’aucun autre profil
n’est choisi automatiquement et que seul le nouveau choix enregistré par
l’administrateur modifie le brouillon. La vérification distingue ensuite un dossier
Radarr retiré d’une lecture Sonarr indisponible. Ces deux vérifications laissent
les brouillons enregistrés intacts.

Dans la recette de compatibilité, le même GET Web authentifié est rejoué
contre chacun des deux binaires officiels isolés. Les profils natifs sont
disponibles et la liste des dossiers est vide sur une installation neuve.
Un refus du fournisseur n’est pas assimilé à une liste vide, et une source
révoquée ou arrêtée ne donne plus accès à ses réglages. Le test ne crée ni
dossier média ni fichier.

## Rechercher un film fictif et préparer son aperçu

Dans **Films**, saisis « Le Signal d’Ambre » dans le catalogue de démo.
Les œuvres de 1989 et 2025 restent séparées : choisis celle que tu veux
prévisualiser. Tu peux aussi filtrer par année. Le panneau affiche
seulement les destinations Radarr autorisées dans la démo ; il ne valide
rien à ta place. Modifier la recherche ou choisir une autre œuvre
efface les anciens réglages proposés. Aucun film n’est ajouté et aucun
téléchargement ni recherche externe ne démarre.

Dans le MCP local de recette, `search_demo_movie_catalogue` retrouve les
mêmes titres. L’année est un entier facultatif. Le résultat ne choisit pas
un film et n’indique aucune copie présente ni aucun candidat de fichier.
Un compte sans droit de lecture Radarr ne peut pas appeler cet outil
avec succès, et le démarrage standard ne l’expose pas.

L’outil `preview_demo_movie_preparation` accepte l’identifiant fictif exact
renvoyé par cette recherche, par exemple `demo-ambre-1989`. Il propose de
choisir une destination s’il voit plusieurs Radarr autorisés. Une
destination demandée mais indisponible n’est jamais remplacée. L’aperçu
relit les droits après avoir obtenu les réglages et différencie un défaut
manquant d’une lecture indisponible. Il ne valide ni ne déclenche un ajout.

Le Web et le MCP distinguent quatre intentions : surveillance avec
recherche initiale (`monitor-and-search`), recherche manuelle plus tard
(`manual-later`), surveillance seule (`monitor-only`) ou non surveillé
(`unmonitored`). Le Web n’en sélectionne aucune par défaut et efface le
choix si le film ou la recherche change. Dans le MCP, `intent` est
facultatif : un aperçu complet renvoie `intent: null` tant qu’aucun mode
n’est choisi, sinon le mode et les deux indications `monitored` et
`initialSearch`. Les deux modes intermédiaires gardent la surveillance
sans recherche initiale ; Radarr peut donc encore rechercher
automatiquement plus tard. Rien n’est lancé dans cette recette.

Le seuil de disponibilité se choisit indépendamment du mode : sortie en
salle (`theatrical`) ou sortie numérique ou physique (`released`). Le Web
n’en présélectionne aucun et l’efface quand le film ou la recherche change.
Dans l’aperçu complet du MCP, `minimumAvailability` reprend le choix
explicite ou vaut `null` s’il est absent. Ce seuil est une intention de
préparation, ni une date confirmée, ni une preuve de fichier ou de candidat.

Essaie aussi « Un ciel de papier ». Dans la destination fictive
`radarr-main`, le film est déjà enregistré sans fichier ; il n’est pas
enregistré sur `radarr-west` quand son inventaire complet est lisible.
Une liaison explicite de la fixture relie l’identifiant du film à
l’inventaire : le titre et l’année ne suffisent pas. L’absence n’est jamais
déduite d’un inventaire partiel ou inaccessible. Dans le MCP, `registration`
donne l’état de la destination confirmée et sépare inscription et fichier.
Le bouton Web « Revérifier » relit le droit et l’inventaire sans déclencher
de recherche de fichiers. Le résultat ne décrit pas une instance réelle.

Le « Bilan de la préparation » donne la même priorité au blocage dans le
Web et dans le champ `summary` du MCP de recette : film déjà enregistré,
inscription non vérifiable, réglages non lisibles, puis liste exacte des
choix manquants. Profil et dossier peuvent être renseignés par un défaut
autorisé ; mode et seuil restent des choix explicites. Quand tout est
renseigné, le bilan reste `consultative-only`. Il ne permet aucun ajout.

La section « Étiquettes facultatives » montre uniquement les étiquettes
fictives de la destination choisie. Rien n’est présélectionné ; changer
d’instance ou de film efface le choix. Le MCP expose le catalogue et l’état
dans `tagPreview`. Pour prévisualiser une sélection, `tagChoice` contient
la source d’origine et des IDs uniques issus de sa liste. Une liste vide
n’est pas une source indisponible et laisser les étiquettes de côté ne
bloque pas le bilan. Aucun ajout ni création d’étiquette n’est effectué.

## Vérifier la fiche d’un résultat Sonarr ou Radarr fictif

Dans le banc de recette privé, sélectionne un résultat de la recherche
et clique sur **Voir la fiche du titre**. Le profil de qualité et le dossier
ne sont pas nécessaires pour consulter cette fiche. Elle montre l’identité
exacte (titre, année et identifiant fournisseur), le titre original, le
synopsis (500 caractères au plus), les genres, l’état, la durée et les
saisons connues pour une série lorsqu’ils sont fournis. « Non
renseigné » n’est pas une valeur déduite ; une liste de genres vide affiche
« Aucun genre indiqué ». Le synopsis est rendu en texte, sans poster ni lien.

En MCP local, appelle `read_disposable_arr_title_detail` avec la source,
le type d’instance, la recherche d’origine (`query`), son `searchId` et le
candidat exact renvoyé sur une page déjà consultée. Le résultat
`fixture-only` représente uniquement le banc isolé, et les champs
non renseignés valent `null`. La session, les droits et l’identité sont
revérifiés ; une sélection périmée ou modifiée ne bascule pas sur un
autre titre. Aucun appel à un fournisseur, accès à une image distante
ou changement d’état Arr n’a lieu.

Depuis la fiche, **Vérifier la présence par source** compare jusqu’à
huit brouillons du même type. Sur le MCP local,
`compare_disposable_arr_title_presence` reçoit le même choix que la
fiche et une liste `targets` d’identifiants. Le résultat ne restitue
aucun détail sur un brouillon non approuvé ou hors de portée. Les états
distinguent inscription trouvée, absence dans un catalogue intégralement
identifiable, identifiants manquants, conflit et source indisponible.
« Fichier observé » signifie que la source a rapporté le fichier du film
ou au moins un fichier pour la série. Ce n’est ni une lecture du disque
ni une validation d’un téléchargement.

Pour un titre non enregistré sur une autre source, clique sur **Préparer
sur** à côté de cette source. ArrPilot relit d’abord son catalogue puis
propose ses propres profils et dossiers. Les deux choix sont explicites
et leur libellé est relu avant confirmation. Ni l’instance de recherche
ni une autre destination ne les remplacent si la source a changé.

Dans le MCP local, `prepare_disposable_arr_title_on_destination` prend
le choix de la fiche et un `target` différent de `source`. La première
lecture renvoie `references` et une preuve liée à ce compte, à cette
recherche et à cette révision. La seconde fournit `choice` avec cette
preuve, le profil et le dossier sélectionnés. Une copie apparue entre
les deux lectures bloque l’aperçu. Le résultat confirme des paramètres
de recette, pas un ajout.

## Ce que cette recette ne valide pas

La vérification porte sur les références du banc de test, pas sur l’adresse
ni la clé du brouillon. Elle n’active rien. La connexion à une instance réelle,
l’accès MCP distant par OAuth et les actions d’écriture restent hors de ce
parcours.

Pour vérifier les versions épinglées et les résultats des tests isolés, consulte
[le guide des rapports Arr dans GitHub Actions](arr-compatibility.md).

### Film de recette : collection et sélection

Depuis la fiche d'un film trouvé dans une recherche de recette, choisir une
source Radarr autorisée et consulter sa collection. La recette doit donner la
collection explicitement, avec son identifiant et ceux de ses films connus. Une
collection indéterminée n'est pas assimilée à une absence de collection. Une
liste tronquée, incertaine ou de taille non confirmée est signalée comme
incomplète. Le statut « à venir » repose sur un statut observé, pas sur l'année.

La source choisie est lue une seule fois par consultation ou prévisualisation.
La présence en bibliothèque reste distincte de la disponibilité du film. Pour
prévisualiser, cocher des titres précis ou sélectionner tous les films connus.
Le serveur revérifie la sélection de recherche, les droits et les observations :
une révision périmée ou un identifiant non montré ne peut pas produire un
aperçu. Le MCP expose le même parcours avec
`preview_disposable_arr_movie_collection` et une sélection explicite
`{ revision, ids }`. Rien n'est ajouté, aucune recherche externe ou commande
n'est lancée, et la surveillance des futurs films n'est pas activée.

Pour poursuivre jusqu'à une simulation, joindre `preparation: { stage:
"references" }` à la sélection. Aucun réglage n'est lu sans titre éligible.
Choisir explicitement le profil qualité et le dossier de la source, puis les
soumettre avec `stage: "review"`. La simulation exige `stage: "simulate"`,
les mêmes références, `confirmed: true` et la preuve de cette revue. Un autre
consentement, une sélection différente, un doublon apparu ou une référence
modifiée invalide l'aperçu. Le résultat indique par film « simulé », « déjà
présent », « à venir » ou « à vérifier », sans effet sur la source.

### Retrouver les règles suspendues d’une source

Dans la recette privée, choisir l’identifiant d’une source et afficher ses
règles suspendues. L’inventaire contient au plus 20 règles par page, triées par
échéance puis par identifiant. Sélectionner une ligne ouvre son diagnostic :
l’échéance n’est pas assimilée à la date observée de suspension.

Dans le MCP de recette, `list_local_suspended_monitoring_rules` accepte
`source` et, pour continuer, le champ `next` de la page précédente sous le nom
`after`. L’identifiant d’une ligne sert ensuite à
`review_local_suspended_monitoring_rule`. Chaque page est relue ; sa lecture
n’est pas une autorisation d’exécuter ou de reprendre une règle. Le compte doit
encore être propriétaire de la règle et autorisé sur la source. Le MCP exige en
plus un accès OAuth à cette source, vérifié avant et après lecture. La liste
vide ne révèle pas les règles d’un autre compte. Aucune de ces lectures
n’interroge ni ne modifie Sonarr ou Radarr.

### Retrouver la confirmation d’une simulation de surveillance

Si la réponse disparaît après la confirmation Web, le bouton « Vérifier cette
confirmation » renvoie la demande à l’identique, sans relance automatique.
L’enregistrement et son reçu sont écrits ensemble ; dans les dix minutes,
la même demande peut retrouver le même reçu après réouverture de la base.
Le MCP de recette accepte la même option avec `retry: { nonce, issuedAt }`
sur `record_demo_monitoring_simulation` : 32 caractères hexadécimaux minuscules
et date UTC ISO avec millisecondes. Réutiliser ces valeurs et les mêmes
arguments après une réponse perdue. Sans ce champ, les demandes sont
distinctes. Le reçu reste propre au compte et au canal ; si son contenu,
les droits, l’observation ou le délai ne correspondent plus, rien n’est
réenregistré. Aucun service externe n’est appelé.

### Prévisualiser l’annulation de plusieurs simulations

Dans le journal privé de recette, sélectionner jusqu’à huit entrées, puis
prévisualiser la sélection. Chaque ligne indique si l’inversion hypothétique
peut être affichée, si le délai de 30 jours est dépassé, si une simulation plus
récente existe ou si le suivi observé ne correspond plus. Une entrée absente,
non vérifiable ou qui n’est plus accessible ne donne aucun détail.

L’outil MCP de recette `preview_demo_monitoring_simulation_undo_batch` accepte
les mêmes identifiants distincts et rend une ligne par position demandée.
Le groupe est comparé à un seul instantané autorisé. Aucun appel à Arr, aucune
écriture dans le journal et aucune annulation réelle ne sont effectués.
