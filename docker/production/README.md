# Configuration de déploiement candidate / Deployment candidate configuration

**Ce document prépare la qualification, pas la mise en production.** Aucune
release stable ni preuve de la disponibilité publique n'est annoncée. Le
Compose racine est distinct du kit de recette hors réseau, dont le contenu ne
change pas. Le démarrage de production exige une base initialisée, un premier
administrateur avec MFA et les deux secrets indépendants. `/health/live` ne
signifie jamais que `/health/ready` est positif.

## Préparer une installation neuve et isolée

1. Docker Engine Linux et Compose V2 ≥ 2.24.4. Utiliser uniquement le couple
   runtime/initialiseur GHCR dont les deux digests d'index, la révision, le SBOM,
   l'attestation, les pulls sans identifiants et les tests AMD64/ARM64 concordent
   avec le reçu candidat. Les packages candidats sont distincts d'une release.
2. Dans un répertoire privé hors du dépôt, disposer du Compose racine, de son
   exemple `.env` et des overlays correspondants à ce même commit. Créer les
   répertoires data, backups et secrets distincts, sans liens symboliques.
   `data` et `backups` doivent être des répertoires privés de mode 0700, détenus
   par l'UID/GID conteneur 10001. Les secrets sont des fichiers réguliers séparés,
   mode 0600, UID 10001, sans lien supplémentaire. Avec rootless/userns/NAS,
   adapter les propriétaires côté hôte à leur correspondance effective. Ne
   jamais assouplir les droits. Les chemins relatifs sont résolus à partir du
   premier Compose ; utiliser des chemins absolus sur Portainer.
3. Copier `.env.example` dans un nouveau `.env` mode 0600 et renseigner
   `ARRPILOT_IMAGE` et `ARRPILOT_INIT_IMAGE` (`repo@sha256:...` issus du même
   reçu), l'origine HTTPS exacte et le seul IP du proxy vu côté conteneur.
   `ARRPILOT_PORT` règle le port **hôte** en boucle locale ; le port interne
   reste 8080. Ne pas utiliser un réseau partagé entier comme proxy de confiance.
4. Générer séparément les deux valeurs de 32 octets via `openssl rand -hex 32`,
   directement dans de nouveaux fichiers privés, jamais dans le journal du
   terminal. Le fichier `docker/secrets/docker-compose.secrets.yml` les monte en
   lecture seule dans `/run/secrets`. Conserver la clé de chiffrement séparément
   des sauvegardes. Si vous choisissez les variables d'environnement à la place,
   ne combinez pas les modes et ne diffusez jamais le Compose résolu (les
   valeurs peuvent figurer dans `docker inspect`). Ne régénérez jamais une clé
   d'une base existante. Ne placez aucune vraie valeur dans le dépôt ou le ZIP.
5. Contrôler hors ligne le rendu `docker compose config --quiet` et les chemins.
   Examiner le modèle résolu dans un fichier privé, non dans des logs publics.
   Les exemples de proxy et de secrets sont à qualifier dans l'environnement
   cible avant toute activation de route ou exposition.

### Préparer le premier compte sans réseau

Chargez les images vérifiées avant les opérations. Utilisez un nom de projet
neuf et gardez le runtime arrêté. Les commandes de l'opérateur doivent être
exécutées sur un terminal privé non enregistré ; les réponses sont interactives.
Le nouveau mot de passe doit contenir entre 12 et 128 caractères.

```sh
docker compose -f docker-compose.yml -f docker/production/operator.compose.yaml \
  --profile maintenance run --rm --no-deps --pull never first-run
docker compose -f docker-compose.yml -f docker/production/operator.compose.yaml \
  --profile operator run --rm --no-deps --pull never operator bootstrap-token
docker compose -f docker-compose.yml -f docker/production/operator.compose.yaml \
  --profile operator run --rm --no-deps --pull never operator bootstrap-terminal
```

L'initialiseur écrit les préférences initiales (`ARRPILOT_DEFAULT_LANGUAGE`,
`TZ`) dans la nouvelle base avant sa publication atomique. Un nouveau premier
démarrage n'écrase pas une base existante. Si une ancienne installation est
incomplète uniquement parce que la ligne de préférences manque, arrêter le
runtime puis lancer explicitement avec l'image initialiseur vérifiée :

```sh
docker compose -f docker-compose.yml -f docker/production/operator.compose.yaml \
  --profile maintenance run --rm --no-deps --pull never --entrypoint node first-run \
  /workspace/packages/database/tools/initialize-local-image.mjs repair-settings
```

La commande retourne `settings-created` ou `settings-already-present`, ne
modifie jamais les préférences existantes, ni les comptes/MFA/sessions. Pour
un checkout local, le même mode explicite est disponible via
`node packages/database/tools/initialize-local-checkout.mjs repair-settings`
avec le chemin privé déjà configuré.

Pour le MFA, monter le **même** fichier de clé de chiffrement qui sera utilisé
par le runtime. Ne pas coller la clé ni l'URI TOTP dans un chat ou un journal.

```sh
docker compose -f docker-compose.yml -f docker/production/operator.compose.yaml \
  --profile operator run --rm --no-deps --pull never \
  -v /chemin/prive/secrets/encryption_key:/run/arrpilot-operator.key:ro \
  -e ARRPILOT_ENCRYPTION_KEY_FILE=/run/arrpilot-operator.key \
  operator totp-terminal
```

L'initialiseur et l'opérateur utilisent la même base que le runtime et ne
peuvent pas entrer en concurrence avec lui. Ils n'ont ni réseau ni port ni
journal Docker persistant. Le compte n'est pas créé automatiquement. Les
instructions relatives au token, à l'authenticator et à la vérification sont
[décrites ici](../../docs/docker-installation-preflight.md).

### Remplacement local de l’authentificateur confirmé

Uniquement pour un administrateur actif dont le mot de passe actuel et la clé d’installation privée restent disponibles. Arrêter le runtime et sauvegarder selon le guide opérateur. Utiliser le même Compose, le même volume de données et le même montage de clé privée que pour `totp-terminal`, avec la commande distincte `totp-rotate-terminal` dans le terminal interactif de l'opérateur (aucun argument contenant un secret). Confirmer explicitement l'opération et utiliser le nouveau code affiché par l'authentificateur. Le facteur précédent reste en place jusqu'à cette validation ; le succès révoque les sessions Web/grants OAuth concernés. Ne pas relancer l'initialiseur, supprimer la base, modifier les secrets ou réactiver une ancienne session.

### Gestion locale des comptes

Avec le runtime arrêté, le même montage de la clé privée et le volume existant, les commandes opérateur interactives `account-create-terminal` et `account-disable-terminal` permettent de créer un compte confirmé ou de désactiver un autre compte. L'administrateur doit prouver le mot de passe et le TOTP actuels ; le destinataire du nouveau compte enregistre en privé son mot de passe et son authentificateur. Aucun droit source implicite, aucun secret en argument, aucun accès possible via MCP. La désactivation cible un autre compte et révoque ses sessions/grants OAuth. Aucune suppression, invitation distante ou interface Web d'administration des comptes n'est livrée par ce parcours.

### Récupération locale du mot de passe

Runtime arrêté, même montage privé de la clé et volume existant, commande opérateur `password-reset-terminal`. Le compte actif prouve son authentificateur TOTP confirmé et choisit un nouveau mot de passe en privé. Confirmation explicite, preuve locale brève, révocation des sessions et grants OAuth du compte. Aucun argument secret, aucun facteur retiré, aucune route distante, pas de réactivation d'un compte désactivé. Ne jamais régénérer la clé ni relancer l'initialiseur pour récupérer un mot de passe.

### Invitations locales

Runtime arrêté, `recovery-codes-terminal` crée dix codes de secours pour le compte authentifié par mot de passe et TOTP actuels. Chaque code est haché et utilisé une fois comme deuxième facteur de connexion Web. Aucun changement de MFA ou des droits.

Runtime arrêté, `password-reset-issue-terminal` ou `password-reset-cancel-terminal` émet ou annule un lien de réinitialisation (30 min) pour un compte confirmé. Le destinataire utilise `https://<hôte>/password-reset#<jeton>` et son TOTP existant ; aucune session automatique. Aucun envoi SMTP.

Runtime arrêté, même volume et montage de clé privée, commandes `invitation-issue-terminal`, `invitation-cancel-terminal` et `invitation-accept-terminal`. L'émetteur prouve mot de passe + TOTP, fixe identité et rôle et reçoit le jeton privé à usage unique haché (48 h). Le destinataire saisit le jeton, son mot de passe et confirme le nouvel authentificateur avant toute création de compte. Ne transmettez jamais de jeton dans les arguments ou logs. Aucun accès MCP ni envoi SMTP. Un lien Web peut être transmis manuellement au destinataire : `https://<hôte>/invitation#<jeton>`, avec le jeton uniquement après le fragment `#`. Une restauration supprime toutes les invitations de l’archive, sans réactiver les anciens jetons ; l’aperçu indique leur nombre.

### Proxy HTTPS (qualification, sans routage automatique)

- **Proxy sur l'hôte** : le Compose publie uniquement `127.0.0.1:8080` par
  défaut. Nginx et Caddy ont des exemples séparés. Remplacer le domaine,
  certificats et port, vérifier leur syntaxe puis l'adresse IP effectivement
  observée par le backend (le pont Docker peut présenter une autre IP que
  127.0.0.1). Ne jamais autoriser le sous-réseau entier en guise de dépannage.
- **Traefik Docker** : l'overlay `docker/traefik/docker-compose.traefik.yml`
  retire entièrement `ports` avec `!reset []`. Le réseau externe dédié est
  explicitement fourni (`TRAEFIK_NETWORK`), les labels ciblent le nom DNS exact
  `ARRPILOT_DOMAIN` correspondant à l'origine HTTPS, pas un domaine joker.
  Vérifier la configuration statique d'entrée (pas de forwardedHeaders insecure,
  pas d'acceptation d'en-têtes provenant d'un client arbitraire) et la véritable
  IP du proxy. Le modèle d'en-têtes Traefik doit être testé en conditions réelles
  car l'ordre d'insertion/suppression dépend de la configuration du proxy.
- Aucune confiance dans un second proxy implicite. L'application accepte
  seulement `Host` d'origine, `X-Forwarded-Proto: https` et une seule adresse IP
  canonique `X-Forwarded-For` fournie par le proxy. Les autres en-têtes de
  transfert, valeurs multiples ou sources non approuvées sont refusés (même
  si le proxy n'a pas supprimé un en-tête atypique). Vérifier que les en-têtes
  injectés par le client sont écrasés, pas ajoutés, et que les flux MCP/SSE,
  redirects et cookies sont conservés sans mise en cache ni buffering.
  Nginx Proxy Manager exige la même configuration d'en-têtes, pas seulement
  une case à cocher. Sonarr/Radarr ne doivent jamais être publiés par ces labels.

Une fois le proxy qualifié **sur un candidat isolé**, effectuer la prévalidation
locale à l'aide de l'image exacte (ne pas démarrer le service public) :

```sh
docker compose -f docker-compose.yml -f docker/secrets/docker-compose.secrets.yml \
  run --rm --no-deps --pull never --entrypoint node arrpilot \
  /app/apps/server/dist/local-admin.js preflight-production
```

La prévalidation ne vérifie ni les droits de source Arr, ni les certificats,
ni les vrais clients OAuth. Le mode MCP et les sources sont désactivés dans
le Compose de base. Des overlays de qualification séparés explicitent ces
capacités et nécessitent une approbation locale de chaque source exacte ; ne
les ajoutez pas pour une installation initiale. La collecte de preuves doit
ensuite confirmer image, proxy, authentification, autorisation, client réel,
backup/restore et absence de régression avant toute ouverture externe.

### Preuves de transport locales

Le banc `tests/docker/production-proxy-envelope-ci.sh` vérifie les cinq
rendus Compose, puis utilise des exécutables Caddy et Traefik de versions
précises, téléchargements épinglés par SHA-256. Aucune installation de proxy,
connexion publique, émission de certificat public ou accès Arr. Le banc
utilise des certificats privés éphémères, une adresse de boucle locale et les
labels réellement rendus pour reproduire le middleware Traefik avec son
fournisseur de fichiers. Le garde de transport compilé accepte une requête
normale et une requête dont les métadonnées standard falsifiées ont été
écrasées, mais rejette un en-tête de transfert inconnu. Aucun domaine externe
n'est routé vers le backend de test. La même épreuve peut être rejouée avec Nginx via l'option `--nginx` et un
exécutable local vérifié ; les trois exemples ont passé cette épreuve locale.
L'intégration Docker provider/Traefik, les vrais certificats, les timeouts
et le déploiement restent à qualifier sur la cible.

### Connexion Arr privée explicitement autorisée (lecture seule)

Par défaut, le fichier d'approbation séparé exige HTTPS validé. Pour un
service HTTP **sur un réseau Docker/LAN privé maîtrisé** uniquement, le
mode de production accepte une entrée version 1 avec `allowPlainHttp: true`,
l'URL HTTP canonique exacte (avec le sous-chemin éventuel), l'adresse IP
privée fixe et le SHA-256 de la clé déjà enregistrée dans le brouillon. Une
URL HTTPS avec cette option, une IP publique/loopback/link-local, une adresse
non canonique ou un webhook sur une source HTTP sont refusés. Le fichier
reste strictement détenu par l'utilisateur du service (0600), monté hors
données/sauvegardes, inaccessible aux agents distants. Exemple **fictif** :

```json
{
  "version": 1,
  "sources": [
    {
      "draftId": "arr-11111111-1111-4111-8111-111111111111",
      "baseUrl": "http://sonarr:8989/private/",
      "address": "192.168.249.17",
      "keySha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "allowPlainHttp": true
    }
  ]
}
```

Le fichier complémentaire `docker/production/docker-compose.arr-network.yml`
attache seulement ArrPilot à un réseau privé **déjà existant** sélectionné
par `ARRPILOT_ARR_NETWORK`. L'overlay Traefik conserve son réseau distinct et
supprime toujours le port hôte. Aucun service Arr existant n'est modifié.

HTTP ne fournit ni confidentialité ni identité cryptographique du serveur :
la clé API circulera en clair **sur ce réseau privé**. Ne jamais utiliser un
réseau public, des voisins non fiables, une adresse susceptible d'être
réattribuée ou exposer Sonarr/Radarr par le proxy public. Utiliser de préférence
HTTPS, sinon une adresse fixe sur un réseau isolé dont l'opérateur maîtrise
l'accès. L'application connecte directement l'adresse approuvée (pas de
nouvelle résolution DNS, redirection ou changement automatique de cible),
contrôle l'IP/le port effectivement connectés avant la lecture de la clé et
réévalue les droits/sessions/activation. Changer d'adresse/URL impose une
désactivation, un nouveau test et une approbation explicite. Tous les droits
et transports d'écriture restent refusés pour HTTP ; le mode HTTPS et les
fonctionnalités de recette existantes ne sont pas assouplis. La migration
conserve les activations et consentements HTTPS existants, sans les réattribuer.
L'essai de qualification utilise une IP privée fictive isolée par namespace et
une source synthétique, jamais un endpoint Arr réel.

### Capacités MCP du consentement lecture bibliothèque

Le grant de production `library:read` permet de découvrir les seules instances
actives explicitement approuvées (`list_instances`), lire une page de catalogue,
chercher/filtrer/exporter les copies autorisées, consulter les épisodes,
rapprocher les catalogues et versions et consulter les ajouts récents. La liste
ne renvoie ni URL, IP, clé, autre compte ni droit d'écriture. Les résultats
sont filtrés par le grant OAuth réévalué, la permission active et le fichier de
pins ; la découverte ne contacte pas les instances. Les capacités et scopes
relatifs aux téléchargements, historique, diagnostics, recherches externes,
automatisation et écriture ne sont pas ajoutés par ce grant.

Pour les lectures complémentaires, le client doit demander et l'utilisateur
doit accepter explicitement les scopes `calendar:read` (dates et épisodes),
`statistics:read` (agrégats et stockage déclaré), `downloads:read` (file native)
et/ou `history:read` (historique natif et importations). Le consentement conservé
est immuable, lié au compte/client/sources et contrôlé à chaque lecture ; un
ancien grant bibliothèque ne gagne aucun nouveau droit lors du refresh. Les
outils complémentaires sont absents de la découverte sans leur scope, et les
filtres étendus du catalogue sont refusés avant tout contact source. Un
historique ancré dans la file nécessite également `downloads:read`. Les
scopes `health:read` et `diagnostics:read` donnent accès uniquement aux
observations et incidents enregistrés de ces mêmes sources : aucun appel
externe au moment du diagnostic. Le scope `preferences:read` doit être demandé et
consenti séparément ; listes personnelles/partagées, visionnage, goûts et
préférences restent consultatifs et soumis à la source approuvée. Les objectifs de qualité, leur calendrier et leurs notifications internes sont également consultables ; aucune création, évaluation ni modification de planification ou d’état lu. Les lectures exigent les révisions d’activation courantes. Les collections Radarr connues restent sous `library:read`. Le scope
`media:search`, explicitement consenti, autorise uniquement la recherche de
métadonnées demandée par l’utilisateur (Arr peut contacter son fournisseur) et
la préparation consultative d’un ajout. Ni ajout, ni surveillance, ni
téléchargement. Le scope séparé `releases:search` autorise uniquement une observation interactive explicitement demandée via Arr, ses pages et comparaisons consultatives ; aucun grab, aucune préparation ni écriture. Le scope `supervision:read` requiert un consentement distinct : journal propre
des commandes, règles planifiées et fenêtres de maintenance de la source
approuvée. Un reçu accepté ne prouve pas un téléchargement ni un fichier ;
aucune exécution, relance ou mutation.
Le scope explicite `quality:read` donne accès aux profils natifs, à la
conformité déclarée et aux listes manquants/cutoff. Le triage par file nécessite
aussi `downloads:read` ; aucune préparation de recherche ciblée ni mutation.
Le calendrier groupé (1–2 sources et MCP App facultative) exige `calendar:read`,
les calendriers filtrés par visionnage ou liste personnelle exigent en outre
`preferences:read`. Le résumé de surveillance exige `supervision:read` et
ses suggestions consultatives exigent aussi `preferences:read`. Les
déclarations ne prouvent ni diffusion ni fichier sur disque ; aucune recherche
ni écriture. Les diagnostics de média/téléchargement exigent `downloads:read`
et `history:read` conjointement ; observation d'un reçu propre de commande
exige aussi `supervision:read`, sans rapprochement ni relance.
Le mode d'observation périodique est désactivé par défaut ;
l'opérateur peut activer explicitement `ARRPILOT_PRODUCTION_OBSERVATIONS=1`
dans l'overlay des sources approuvées. Le cycle sérialisé relève santé,
file/historique et tendances de bibliothèque sous les permissions courantes ;
au plus quatre sources simultanées, seize sources par cycle, aucun appel
vers indexer, client de téléchargement ou service de mise à jour. La collecte
est arrêtée et attendue avant la libération de la base. L'absence de mesure
est inconnue, jamais équivalente à une source saine ou à une file vide. La
qualification de réseau privé réelle est effectuée en CI avec une source
synthétique, jamais un Arr utilisateur.

**Écriture des préférences personnelles MCP (qualification initiale).** `ARRPILOT_PRODUCTION_MCP_PREFERENCE_WRITE=1`, désactivée par défaut, exige aussi `ARRPILOT_PRODUCTION_MCP=1`, une source HTTPS épinglée et un nouveau consentement OAuth explicite `library:read preferences:read preferences:write`. Les comptes administrateur/utilisateur intégrés uniquement sont admis ; les observateurs et rôles personnalisés restent en lecture. L’outil `write_local_arr_personal_preference` modifie seulement la priorité, l’exclusion, la date de report et le motif personnels d’un film ou épisode dont les identifiants natifs exacts ont été relus. Présenter le changement exact à l’utilisateur, puis fournir `confirmedByUser: true`, la cible complète et `expectedVersion` retournée par la lecture. Un conflit ou résultat ambigu impose une nouvelle lecture et un nouvel accord, jamais un rejeu automatique. Le binding de source et le consentement courant sont contrôlés dans la transaction SQLite ; révoquer dans le panneau du compte. Aucun ajout, grab, commande Arr, liste, statut de visionnage, objectif ou notification en écriture. L’activation d’une nouvelle révision de source exige un nouveau consentement d’écriture. Les environnements HTTP privés restent en lecture seule. Pas de qualification des clients externes réels ni de release stable.

**Écriture des objectifs qualité personnels MCP (qualification initiale).** `ARRPILOT_PRODUCTION_MCP_QUALITY_GOAL_WRITE=1` est indépendant et désactivé par défaut. Il exige MCP, une source Radarr HTTPS épinglée et un nouveau consentement OAuth exact `library:read preferences:read quality:read quality:goals:write` par un propriétaire administrateur/utilisateur intégré avec MFA. Après confirmation explicite, `create_quality_goal`, `evaluate_quality_goal` et `manage_quality_goal` créent, évaluent, mettent en pause, reprennent ou suppriment uniquement un objectif personnel non planifié portant sur un seul film. Relire l’objectif et sa version avant les mutations, puis fournir `confirmedByUser: true`, la source exacte et la version attendue ; en cas de réponse ambiguë, relire avant tout nouvel accord. Aucun groupe, calendrier, notification, recherche, téléchargement ni écriture native Arr. Le changement de révision ou la révocation/recréation du droit source invalide le consentement, qui reste révocable dans le panneau compte. Les autres écritures MCP et les rôles personnalisés ne reçoivent pas cette capacité. Clients externes réels et recette finale restent à qualifier.

**Brouillons de recherche d’amélioration MCP (qualification initiale).** `ARRPILOT_PRODUCTION_MCP_QUALITY_UPGRADE_DRAFT=1`, indépendant et désactivé par défaut, exige MCP, l’option production de recherche ciblée, une seule source Radarr HTTPS épinglée et le nouveau consentement exact `library:read quality:read supervision:read quality:rules:write` d’un administrateur intégré avec MFA et droit source de recherche ciblée. Le client prépare un seul film surveillé avec fichier déclaré, profil autorisant l’amélioration et cible non atteinte. `prepare_quality_upgrade_rule` renvoie un aperçu borné à deux minutes ; montrer la sélection et les limites à l’utilisateur, puis fournir la preuve, son empreinte et `confirmedByUser: true` à `create_quality_upgrade_rule`. La définition native est relue ; la règle reste un brouillon désactivé, limitée à un élément par exécution/jour, sans exécution. `get_quality_upgrade_rule_drafts` et `get_quality_upgrade_rule_draft` relisent les brouillons courants du propriétaire. En cas de retour ambigu, consulter la liste avant une nouvelle confirmation. L’activation reste une décision Web distincte et explicitement autorisée ; aucune recherche, écriture Arr, élargissement de scope ou modification de profil. Révocation et changement d’époque invalident le consentement. Clients externes réels et recette finale restent à qualifier.

L’overlay des sources conserve l’écriture désactivée par défaut. L’opérateur peut explicitement activer `ARRPILOT_PRODUCTION_NATIVE_ADDITIONS=1` pour la recette Web des ajouts unitaires sur une source HTTPS approuvée, avec une autorisation d’ajout indépendante, une session MFA et une confirmation utilisateur distincte. Radarr 7.0.3.10918 : quatre modes qualifiés ; Sonarr 4.0.20.3014 : sans surveillance et sans recherche uniquement. Aucun ajout groupé, grab, modification de surveillance ou scope MCP d’écriture n’est admis par cette option. Ne pas l’activer sur une source réelle lors des tests.

## English summary

This is a candidate-only package, not a stable release. Use the root Compose
with the matching verified runtime and initializer digests and fresh private
0700 data/backup directories owned by UID 10001. Keys are independent 32-byte
hexadecimal secrets, stored outside data/backups in separate owner-only files;
use the secrets overlay or explicit environment values, not both. The offline
operator must initialize the database and enroll the first administrator/MFA
before starting the runtime. Never start the initializer concurrently with the
runtime. The base Compose only publishes host loopback; the Traefik overlay
removes it altogether for a dedicated proxy network. The trusted edge's exact
actual peer IP, canonical HTTPS origin, forwarded headers, real TLS, client
registration and read scopes must all be verified before allowing public use.
The server deliberately reports readiness false. Source and MCP overlays are
optional, separately approved qualification steps, not default permissions.

### Archive reproductible de configuration

`docker/production/build-deployment-kit.py arrpilot-deployment.zip --revision SHA --runtime REF --initializer REF`
prépare uniquement les fichiers suivis de ce commit et renseigne les deux
références d'images candidates exactes. Fournir les références d'un même reçu
vérifié ; le script ne vérifie pas lui-même les attestations GHCR. Le ZIP ne
contient ni données, ni clés, ni fichiers locaux, ni code à compiler ; il inclut
`REVISION` et `SHA256SUMS`. Après extraction dans un nouveau répertoire privé,
contrôler le SHA-256 externe puis `sha256sum --strict -c SHA256SUMS`. Le workflow de publication candidate conserve également ce ZIP et son reçu
vérifié dans l'artefact `candidate-deployment-config` après les deux pulls
natifs anonymes et attestations. L'archive candidate n'est pas une release
stable et ne doit pas être publiée comme telle.

The source overlay also accepts `ARRPILOT_PRODUCTION_NATIVE_MONITORING=1` (default `0`) independently of native additions. Only exact single movie/episode Web monitoring is admitted, subject to the separate source capability, role, MFA, explicit review/confirmation and pinned HTTPS. It does not expose batch/mode/policy/undo/rule operations, automatic search or MCP writes.

The source overlay also accepts `ARRPILOT_PRODUCTION_TARGETED_SEARCH=1` (default `0`), independently of other native flags. Only one monitored missing movie or episode can be explicitly prepared, reviewed and separately launched after pinned-source and exact role/MFA authorization. The native search may cause a transfer; no batch, specific-release grab, automatic resend or MCP write is enabled.

The source overlay also accepts `ARRPILOT_PRODUCTION_RELEASE_GRAB=1` (default `0`), independent of every other native flag. Exact compatible single release Web only, pinned source and separate live grant/MFA, fresh confirmation and completely empty target queue/history with no reported file. No pack, replace, arbitrary URL, MCP write or replay. Never activate on user sources in automated tests.

The separate Web group monitoring option `ARRPILOT_PRODUCTION_GROUP_MONITORING=1` is off by default and requires the native singleton monitoring option as well as operator-approved pinned HTTPS sources. It admits only exact 2–10 movie selections on one source or exact positions of one series; per-source native grants, live rights, explicit review and distinct confirmation still apply. No cross-source group, scheduler, file or MCP mutation is admitted.

**Politiques de surveillance Sonarr Web (qualification initiale).** `ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY=1` est indépendant et désactivé par défaut ; exige `ARRPILOT_PRODUCTION_NATIVE_MONITORING=1`, une source Sonarr HTTPS épinglée, un compte administrateur intégré avec droit source actuel et des autorisations locales indépendantes série/saison. Le panneau Séries permet de relire une série exacte, le drapeau global, la politique des futures saisons (`all`/`none`) ou le drapeau d’une saison précise (0 = spéciaux), de comparer avant/après, puis de confirmer. Une action ne change aucun autre drapeau, ne lance aucune recherche immédiate et ne déplace aucun fichier. Reçu propriétaire, observation sans rejeu et annulation conditionnelle par la preuve courante dans la fenêtre prévue. Un résultat incertain doit être observé, non renvoyé. Pas d’admission des rôles personnalisés pour ces deux contrats Web, ni groupes multi-instances, automatisation ou modes supplémentaires. Aucun déploiement public ni recette réelle revendiqué.

The MCP overlay also has a distinct default-off `ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE=1` switch. It requires the native monitoring source overlay/flag and explicitly approved HTTPS sources, built-in admin MFA, current source-specific native approval and fresh OAuth consent `library:read monitoring:write`. Only reviewed singleton movie/episode flags, exact confirmation, receipt and conditional inverse are admitted. No groups, mode, native search/download, custom-role or HTTP writes.

**Reviewed Sonarr series/future and season policies via MCP (separate opt-in, default off).** `ARRPILOT_PRODUCTION_MCP_POLICY_WRITE=1` requires production MCP and `ARRPILOT_PRODUCTION_SERIES_SEASON_POLICY=1` (which itself requires the native monitoring runtime). A new OAuth consent must explicitly include `series:policy` for exactly one global flag or future-season `all`/`none` change, or `season:policy` for exactly one season flag (season 0 requires explicit specials selection). Neither scope implies `monitoring:write` for episodes, group rights, scheduling, deletion or a different source. Built-in administrator MFA, a separate local native policy approval and exact pinned HTTPS Sonarr binding are mandatory. Inspect, review before/after, then submit the unchanged one-use proof with `confirmedByUser: true`; a confirmed activation may permit future automatic acquisition, but no explicit search, file move or unrelated flags are requested. The series policy operation parameter distinguishes global and future policy. Receipts and conditional inverse review are bound to their original grant, operation and source; an ambiguous response must never be resubmitted. Observe the exact native state without reissuing the command. After revocation consult the owner Web audit receipt; no new write authority. No real client, user instance or public deployment qualification is implied.

**Reviewed Sonarr episode monitoring modes via MCP (separate opt-in, default off).** `ARRPILOT_PRODUCTION_MCP_MODE_WRITE=1` requires `ARRPILOT_PRODUCTION_MCP_MONITORING_WRITE=1`, the native monitoring runtime and explicit OAuth consent `library:read monitoring:write monitoring:mode` for the exact approved pinned HTTPS Sonarr source. A built-in administrator with MFA selects one exact series, mode and additive or replacement strategy; the review permits at most 100 changed episodes in up to two independently admitted commands. Confirm the unchanged plan with `confirmedByUser: true`. No global, season or future flag, explicit search or file effect is requested. Results can be partial: never resume automatically or replay an ambiguous response. Per-step receipts require the original grant, exact series, review and digest; reconciliation is GET-only. After revocation consult the owner Web audit. This scope implies no group, policy or acquisition authority. Isolated network, actual clients and real source qualification remain separate.

**Reviewed native groups via MCP (separate opt-ins, default off).** `ARRPILOT_PRODUCTION_MCP_MONITORING_BULK_WRITE=1` requires the existing monitoring MCP switch; `ARRPILOT_PRODUCTION_MCP_ADDITION_BULK_WRITE=1` requires the existing addition MCP switch. Both retain approved pinned HTTPS sources, built-in administrator MFA, and source-specific native approval. Fresh consent must include the exact additional `monitoring:bulk`, `media:bulk` or `series:bulk` qualifier alongside the corresponding singleton scope. Each tool reviews an ordered plan of 2–20 exact items (one episode position per series entry), then requires the exact batch reference and digest plus explicit `confirmedByUser: true`. Each child has its own authorization and durable receipt; up to 20 child write admissions per actor per minute are shared with singleton writes. Outcome ambiguity stops the remaining plan. Retrieve the original receipt group with the same ordered plan and reference, including after process restart or legitimate token refresh; missing receipts are not proof that no write happened. Never replay a group or child to settle an ambiguous outcome. Use the existing owner Web receipt/reconciliation flow where applicable. No group scope grants mode, whole series/season, general download, deletion or custom-role writes. Movie addition search remains limited to the exact reviewed mode. No user instance or client qualification is implied.

**Native additions via MCP (separate opt-in).** `ARRPILOT_PRODUCTION_MCP_ADDITION_WRITE=1` requires `ARRPILOT_PRODUCTION_MCP=1`, `ARRPILOT_PRODUCTION_NATIVE_ADDITIONS=1`, an explicitly pinned HTTPS source, built-in admin MFA and existing separate local native addition approval. New consents `library:read media:search media:add` (Radarr) and `library:read media:search series:add` (Sonarr) are bound to exact client, source revision and approval epoch; read, preference and monitoring grants never acquire them. Present the exact target and destination review and obtain explicit confirmation (`confirmedByUser: true`) for one addition, with no implicit alternative. Radarr may request search only when selected in the confirmed mode. Sonarr is unmonitored, with no selected seasons or search. Receipts do not prove transfer; reconcile an uncertain response by reading, never retry. No batch addition, deletion, custom-role or HTTP writes. After revocation consult the owner Web receipt.

**Targeted commands via MCP (two independent opt-ins).** The MCP overlay defaults both `ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE` and `ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE` to `0`. Set the first to `1` only together with `ARRPILOT_PRODUCTION_MCP=1`, `ARRPILOT_PRODUCTION_TARGETED_SEARCH=1` and exact approved HTTPS sources; consent requires `library:read quality:read downloads:read releases:search preferences:read downloads:write`. This permits only a single explicitly reviewed missing film or episode, not queue controls. The second requires `ARRPILOT_PRODUCTION_RELEASE_GRAB=1` instead and separate `library:read releases:search release:grab` consent. Both need an existing operation-specific source approval and built-in administrator MFA. If both are requested, every selected source must be independently approved for both. The client must show the exact review and ask the user before launch/grab. Selection is scoped to the requesting grant; no native GUID, indexer ID or raw command is accepted. A native acknowledgment is not transfer/file evidence. Read the original receipt and reconcile by observation; never retry an uncertain command automatically. No batch, source mutation, replacement, arbitrary command or scheduler authority is granted.

**Grouped targeted MCP searches.** The distinct `ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_BULK_WRITE` defaults to 0 and requires `ARRPILOT_PRODUCTION_MCP_TARGETED_SEARCH_WRITE=1`. Explicit `downloads:bulk` consent qualifies 2–25 exact reviewed missing targets within one approved HTTPS source, with unchanged confirmed plan digest, independently admitted child commands, no replay after ambiguity and GET-only receipt reconciliation.

**Grouped MCP release grabs (separate opt-in, default off).** `ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_BULK_WRITE=1` requires the native runtime and `ARRPILOT_PRODUCTION_MCP_RELEASE_GRAB_WRITE=1`. The `release:bulk` consent is additional to `release:grab` and `releases:search`. Review each exact compatible release (2–10 within one approved HTTPS source), prepare the ordered plan, then explicitly confirm its unchanged digest. Every grab checks duplicate evidence, absence of an existing file and live authority again; any non-accepted or ambiguous result stops the remaining items. Child IDs are returned before submission so the original grant can read receipts without replay. No packs, replacement, automatic targeted search or claim of successful downloading. Receipts do not prove a transfer or file.

**Supervision administrative MCP en lecture seule.** Lorsque le MCP de production est activé, un administrateur intégré MFA peut demander un **nouveau** consentement exact `library:read supervision:read supervision:global`, sans autre scope. L’écran de consentement indique que les agrégats concernent toute l’installation, même au-delà des une ou deux sources sélectionnées comme ancrage. Au moins une source approuvée doit rester active. Les anciens grants `supervision:read` ne permettent pas cette lecture globale et ne l’acquièrent pas par rafraîchissement. Les outils `get_system_health`, `get_arrpilot_health`, `get_supervision_report`, `get_backup_status`, `get_supervision_notifications` et la ressource `arrpilot://system/health` vérifient le grant, le jeton et le rôle/MFA courants. Aucun appel Arr, identifiant de source, chemin, clé, modification, restauration ni substitution de jeton metrics. En l’absence de sauvegarde activée, l’état reste inconnu et désactivé. Les statistiques MCP par acteur/client relèvent du consentement distinct ci-dessous ; la recette avec clients réels reste à qualifier. Révoquer depuis les autorisations OAuth du compte.

**Statistiques MCP de production.** Les callbacks d’outils exécutés via un jeton OAuth de production vérifié alimentent des agrégats journaliers bornés (outil, acteur et client pseudonymisés par une clé dédiée à l’installation) : succès/erreurs du callback, latences minimale, maximale et moyenne. Aucun nom, e-mail, identifiant OAuth brut, token, conversation, paramètre ni résultat n’est stocké. Les refus avant exécution et observations perdues si la base est occupée ou fermée ne sont pas inclus ; il ne s’agit pas d’un journal exhaustif des requêtes. Les agrégats sont purgés au-delà de 24 mois au fil des enregistrements, et distincts des fixtures locales. Pour les lire via `get_mcp_statistics` (1/7/30/365 jours calendaires UTC), un administrateur intégré MFA demande un **nouveau** consentement exact `library:read supervision:read supervision:statistics`, sans autre scope. Les grants de supervision source et globale existants ne l’acquièrent pas par refresh. Les identifiants sont stables au sein de l’installation tant que sa clé ne change pas, pas des noms ou e-mails. Aucun accès aux instances Arr, aucune administration ou écriture via cet outil. Les métriques opérateur ne contiennent que les totaux de production, sans labels d’identité.

**Recurring searches (separate Web opt-in, default off).** Set `ARRPILOT_PRODUCTION_SCHEDULER=1` only with `ARRPILOT_PRODUCTION_TARGETED_SEARCH=1` and approved HTTPS sources. A built-in administrator with a recent MFA session (less than five minutes) must review exact monitored wanted targets, save a disabled draft and separately approve the persistent recurring rule in the Web wanted view. Legacy local rules are not enabled by this flag. The production consent binds the rule, exact source activation/write epoch, account assignment revision and confirmed factor; changing these facts blocks subsequent native effects. The worker respects maintenance, the global command hold, maximum 10 per run/50 daily/24-hour minimum per content and one run per instance; it stops rather than replaying ambiguity. The native search may initiate downloads. The MCP scheduler inventory remains read-only. No real source or client is connected by installation or qualification.

**Read-only personal quality goal evaluation (separate opt-in, default off).** Set `ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER=1` with private source approval. No native search or write opt-in is required. A built-in MFA goal owner explicitly configures daily or weekly observation of one approved HTTPS film; existing local schedules never gain production authority automatically. Each production claim verifies the actual goal version, current role/factor and source grant epoch. Revocation or changed profile suspends observation. Internal notices are optional personal records only, with no external delivery or native mutation.

**Selected film quality goals (Web only, separate opt-in).** `ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS=1` defaults to 0 and requires explicit source approval. Built-in active administrators/users may create and manually evaluate exactly 2–10 films from one pinned HTTPS source. No native writes, no automatic membership expansion, no group scheduling, no additional MCP authority.

**Scheduled evaluation of selected films.** `ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUP_SCHEDULER=1` is separate and disabled by default; requires both `ARRPILOT_PRODUCTION_QUALITY_GOAL_GROUPS=1` and `ARRPILOT_PRODUCTION_QUALITY_GOAL_SCHEDULER=1` plus approved HTTPS source. A built-in MFA owner must explicitly approve the exact group schedule; the runtime binds the ordered selection digest and independent authority revisions, and invalidates group consent on startup with the option disabled. Re-enabling never silently resumes an old rule. No native writes.

**Named Sonarr series quality goal (Web, separate opt-in).** `ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES=1`, off by default, lets a built-in administrator or user review and confirm the 1–25 currently known episodes of one exact series (TVDb and native ID) on one approved HTTPS source. Empty, oversized or unverified membership cannot create a goal. Manual progress covers the confirmed episodes; if membership changes, the goal requires review instead of silently expanding. Review and create a new goal. Scheduling requires the separate option below. No profile/monitoring change, search, download or new MCP authority.

**Sonarr aggregate references (separate opt-in).** `ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATES=1` defaults off and requires `ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES=1` and approved HTTPS sources. Built-in administrator/user can explicitly review and create a manual-only goal for a small complete Sonarr instance or their own series-only list, 1–25 series and 1–25 known episodes total, including the empty-series manifest. No mixed list, partial membership, native effect or new MCP write. Scheduling requires the separate option below.

**Scheduled Sonarr aggregate references (separate opt-in).** `ARRPILOT_PRODUCTION_QUALITY_GOAL_SERIES_AGGREGATE_SCHEDULER=1` defaults off, requires the manual aggregate option and independent named goal scheduler. Exact complete manifest (including zero-episode series) and target bindings must be revalidated and separately consented by the built-in MFA owner. Disabling only this option revokes aggregate authority without altering named singleton schedules; re-enable never silently resumes. Watcher uses read-only native evidence, suspends on membership drift, can notify internally. No native writes or MCP mutation.

**Named Radarr film reference goal (Web, separate opt-in).** `ARRPILOT_PRODUCTION_QUALITY_GOAL_FILM_REFERENCES=1`, off by default, lets a built-in administrator or user review and confirm the 1–25 films in a fully registered currently known collection, a Radarr instance or a personal film list they own. One approved HTTPS source; no partial set, unowned shared list, mixed list or automatic addition. Manual evaluation observes only the confirmed exact membership; changes require a fresh review. Scheduling requires the separate option below. No new MCP authority, profile/monitoring change or download.

**Named reference scheduling (separate opt-in).** `ARRPILOT_PRODUCTION_QUALITY_GOAL_NAMED_SCHEDULER=1` is off by default and requires the quality goal scheduler and at least one manual reference type (Sonarr series or Radarr film references). The built-in MFA owner explicitly confirms daily/weekly observation of the exact reviewed members, never silent expansion. Membership and live authority are checked before/after each observation; drift suspends the schedule and may produce an internal notice. Disabling the option or reference type revokes its consent and requires a fresh confirmation when restored. No download, search, profile/monitoring change or new MCP mutation.
