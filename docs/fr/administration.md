# Administration et droits sur les sources

Utilisez un terminal privé, sans enregistrement ni redirection. Dans le parcours dépôt cloné avec base neuve migrée et clé d'installation :

```sh
node apps/server/dist/local-admin.js bootstrap-token
node apps/server/dist/local-admin.js bootstrap-terminal
node apps/server/dist/local-admin.js totp-terminal
unset ARRPILOT_PRIVATE_ARR_APPROVAL_FILE
node apps/server/dist/local-admin.js source-setup-serve
```

Le jeton est à usage unique et expire. Saisissez jeton, courriel et mot de passe aux invites uniquement. Inscrivez l'authentificateur, puis utilisez un nouveau code TOTP sur l'écran local dont la commande affiche l'adresse. Ne publiez ni ne proxifiez ce listener.

## Remplacement local de l’authentificateur administrateur

Pour un compte administrateur **déjà actif et doté d’un facteur TOTP confirmé**, arrêtez le runtime et utilisez un terminal privé interactif, avec la base existante et le même fichier de clé de chiffrement privé. La commande `node apps/server/dist/local-admin.js totp-rotate-terminal` demande le courriel, le mot de passe actuel et une confirmation explicite, puis présente une seule URI de configuration et attend le code du nouvel authentificateur.

L'ancien facteur reste confirmé tant que le nouveau code n'est pas accepté. En cas d'annulation ou de refus avant commit, aucun remplacement ni révocation. Le succès remplace le facteur et révoque immédiatement les sessions Web et les grants OAuth de ce compte dans une transaction ; les comptes et droits d'instance restent inchangés. Le code de confirmation est consommé : utiliser un nouveau code à la prochaine connexion. En cas d'interruption ambiguë, vérifier l'état avant de relancer. Ce parcours n'est accessible ni par Web ni par MCP, ne désactive pas le MFA et ne récupère pas un mot de passe perdu ou une clé de chiffrement perdue. N'enregistrez pas l'URI, le mot de passe ou les codes. Le journal personnel enregistre l'enrôlement confirmé du nouveau facteur.

## Création et désactivation locales des comptes

Sur une installation existante arrêtée, l'opérateur peut créer un compte avec `node apps/server/dist/local-admin.js account-create-terminal` ou désactiver un autre compte avec `node apps/server/dist/local-admin.js account-disable-terminal`, dans un terminal privé avec la clé d'installation existante. L'administrateur actif doit prouver son mot de passe **et** un nouveau code TOTP ; la preuve est consommée lors de la transition atomique. Aucune inscription publique ni route MCP de gestion de comptes.

Pour créer un compte, choisissez explicitement administrator, user ou observer. Le destinataire doit saisir son propre mot de passe et inscrire son authentificateur en privé : le parcours actuel exige un TOTP confirmé pour toute nouvelle connexion. La création est atomique après preuve du nouveau code, sans rôle implicite ni aucun droit d'instance par défaut. Les droits doivent être attribués séparément. La désactivation ne peut viser le compte administrateur qui effectue l'opération et protège le dernier administrateur actif ; les sessions et grants OAuth de la cible sont invalidés, les droits stockés ne confèrent plus d'accès à un compte inactif. Les deux opérations laissent un événement durable avec l'identifiant de l'acteur, de la cible, le rôle et la date, sans e-mail ni secret. L'invitation à distance, la gestion Web, la suppression et la politique MFA facultative ne sont pas livrées par ce parcours local.

### Changer mon mot de passe depuis le Web

Le titulaire d’un compte connecté avec MFA confirmé peut changer son propre mot de passe depuis le panneau de sécurité. Il saisit le mot de passe actuel, le nouveau mot de passe (12 à 128 caractères), sa confirmation, et un code TOTP frais. Le changement est atomique : consommation du code, remplacement du hachage Argon2id, révocation des sessions Web et autorisations MCP du compte, invalidation des codes de secours et liens de réinitialisation concernés. Le facteur TOTP, les rôles, les droits Arr et les autres comptes restent inchangés. Un événement personnel « Mot de passe modifié » est enregistré ; aucune donnée d’authentification n’est journalisée. Le succès déconnecte le titulaire, qui doit se reconnecter normalement. La requête est limitée par IP et identité et exige une origine HTTPS autorisée. En cas d’interruption ambiguë, vérifier si le nouveau mot de passe fonctionne avant de réessayer.

### Mes sessions Web

Le panneau « Mes sessions Web » de la vue d'ensemble indique les sessions actives du compte connecté, avec dates de création, dernière activité enregistrée et expiration, par pages de 30. La session actuelle est identifiée en tête. La fermeture d'une session ou de toutes les sessions nécessite une confirmation. La fermeture globale invalide aussi les anciennes sessions non révoquées, sans toucher les autres comptes ni les autorisations MCP. La session actuelle fermée entraîne la déconnexion et l'expiration des cookies. Les identifiants de session sont opaques ; aucun jeton, digest, e-mail ou adresse IP n'est affiché ou renvoyé. Toutes les opérations exigent une session active du titulaire, sous le même contrôle d'origine HTTPS que la connexion. Une session normale expire au plus tard après 24 h. L’option « Rester connecté » au moment de la preuve du mot de passe porte cette limite absolue à 30 jours maximum, sans dispenser du second facteur. Une session prolongée expire aussi après 24 h sans activité enregistrée. Seule une interaction réelle au premier plan sur l’application Web déclenche la mise à jour de la dernière activité côté serveur (au plus une par minute) ; le rafraîchissement automatique, les ressources et les sondes ne prolongent pas la session. L’échéance absolue n'est jamais repoussée.

### Codes de secours à usage unique

Sur l'installation arrêtée, `node apps/server/dist/local-admin.js recovery-codes-terminal` permet au titulaire d'un compte confirmé de générer dix codes de secours pour son propre compte. Mot de passe et TOTP actuels sont obligatoires, suivis d'une confirmation explicite. Les anciens codes sont invalidés ; les nouveaux codes aléatoires sont affichés une seule fois et stockés uniquement hachés. Conserve-les en lieu sûr, jamais dans les arguments, journaux ou fichiers partagés. À la connexion Web de production, utilise le mot de passe puis « Utiliser un code de secours » à la place du TOTP : un code est consommé atomiquement en créant une session normale, sans modifier ni désactiver le TOTP. Les tentatives TOTP et secours partagent la même limite. Changement de rôle, mot de passe, facteur MFA, désactivation ou restauration invalident les codes concernés. La gestion Web des codes et les passkeys restent à livrer.

### Réinitialisation par lien

Un administrateur actif peut préparer, sur l'installation arrêtée, `node apps/server/dist/local-admin.js password-reset-issue-terminal` en prouvant son mot de passe et son TOTP. Le lien doit être transmis en privé au titulaire : `https://<hôte>/password-reset#<jeton>` (jeton aléatoire affiché une fois, haché au repos, 30 min). Le titulaire garde son authentificateur actuel et saisit son code frais avec son nouveau mot de passe. La consommation est atomique : anciennes sessions et autorisations OAuth révoquées, droits Arr et MFA conservés. Une réinitialisation ne crée aucune session ; la connexion normale reste nécessaire. Trois émissions et trois tentatives par compte et par heure maximum, avec limitation des échecs par IP/jeton ; aucune recherche publique par e-mail ni émission SMTP. `password-reset-cancel-terminal` annule un lien ; restauration, désactivation et changement des identifiants/MFA invalident les liens concernés.

### Invitations locales à usage unique

Sur l'installation arrêtée, l'administrateur actif peut préparer une invitation avec `node apps/server/dist/local-admin.js invitation-issue-terminal` dans un terminal hôte privé, en prouvant son mot de passe et son TOTP. L'identité et le rôle intégré sont fixés par l'émetteur. Le jeton est aléatoire, affiché une seule fois, conservé uniquement sous forme de condensat et expire après 48 heures. Réémettre remplace le précédent ; `invitation-cancel-terminal` l'annule. Le destinataire utilise `invitation-accept-terminal` avec la clé d'installation existante, saisit le jeton et choisit son mot de passe et son authentificateur en privé ; aucun compte ni droit source n'est créé avant confirmation du nouveau TOTP. Le succès consomme l'invitation dans la même transaction que le compte et l'audit. L’émission, le remplacement, l’annulation et la consommation laissent un événement durable (identifiant d’invitation, acteur, rôle, date, aucune identité e-mail ou jeton). Un émetteur désactivé, déclassé ou dont les identifiants/MFA ont changé rend le jeton inutilisable. Une restauration invalide toutes les invitations encore en attente dans l’archive, sans réactiver un jeton révoqué ou consommé ; l’aperçu indique leur nombre et l’historique d’audit reste conservé. Ne jamais coller le jeton dans un journal ou un argument de commande ; transmettre uniquement de façon sécurisée au destinataire. L'administrateur peut également remettre au destinataire, en privé, le lien HTTPS de l'installation sous la forme `https://<hôte>/invitation#<jeton>` (le jeton doit rester dans le fragment après `#`, jamais dans une query ou un chemin). Le parcours Web reprend l'identité et le rôle de l'invitation ; le destinataire choisit son mot de passe, ajoute la clé TOTP dans son authentificateur et confirme un code dans une tentative privée de deux minutes. Aucune session n'est créée : la connexion normale reste nécessaire. L'envoi SMTP et l'inscription publique ne sont pas fournis.

### Annuaire des comptes en lecture seule

Dans l'interface Web, la rubrique « Instances » présente l'annuaire des comptes uniquement pour une session administrateur active et confirmée par MFA. Il affiche par pages de 50 les identités normalisées, rôles, états actif/désactivé et état du second facteur, sans hash, identifiant interne, jeton, secret ou droit source. Une session non administratrice ou révoquée ne reçoit aucune ligne. La création et la désactivation restent des opérations du terminal privé ; aucun accès MCP ni inscription publique.

## Récupération locale du mot de passe

Sur l’installation arrêtée, le titulaire d’un compte actif doté d’un rôle intégré (administrator, user, observer) peut remplacer son propre mot de passe en lançant `node apps/server/dist/local-admin.js password-reset-terminal` dans un terminal hôte privé, avec la clé d’installation existante et son authentificateur TOTP déjà confirmé. Le code frais et la confirmation explicite sont exigés ; la preuve locale expire après deux minutes. Le mot de passe est haché avec le profil Argon2id existant. Le succès consomme le code, révoque les sessions Web et les grants OAuth du compte, et inscrit un événement dans le journal personnel. Ni le facteur confirmé, ni les rôles, ni les droits source d'un autre compte ne sont modifiés. Se reconnecter avec un nouveau code. Cette voie ne récupère pas un authentificateur ou une clé perdue, et n'active pas un compte désactivé ; aucun lien de réinitialisation distant, inscription publique ou route MCP ne sont livrés ici. En cas d'interruption ambiguë vérifier l'état avant de relancer. Ne jamais transmettre les codes ou mots de passe dans les arguments ou les journaux.

## Sources de test

Créez des brouillons Sonarr et Radarr indépendants. Enregistrez l'adresse HTTPS privée et la clé dans chaque brouillon, jamais dans la conversation ou les journaux. Arrêtez l'écran et créez le fichier d'approbation exact décrit dans le [parcours privé](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md). Il ne comprend pas la clé elle-même ; son empreinte, son IP et son URL doivent correspondre. Avec une CA de test, configurez son certificat public sans désactiver TLS.

Relancez la commande de configuration avec le fichier approuvé et lisez uniquement la source explicitement autorisée. Un catalogue vide est un résultat valide, distinct d'un refus ou d'une indisponibilité. Consultez la [matrice de compatibilité](https://github.com/valcriss/ArrPilot/blob/main/docs/arr-compatibility.md).

## Rôles et maintenance

Accordez seulement les droits nécessaires par instance ; Web et MCP contrôlent les autorisations courantes. Révoquez les accès inutiles. Gardez recherches planifiées, collecte et notifications externes désactivées jusqu'à configuration en recette. Un droit de lecture n'autorise pas une écriture.

Sauvegardez et restaurez selon le [guide opérateur Docker](https://github.com/valcriss/ArrPilot/blob/main/docs/local-docker.md). Conservez les clés à part. Une restauration invalide les accès concernés et nécessite de requalifier les sources, elle n'autorise pas la reprise automatique des anciennes règles.

## Vérifications périodiques du dépôt

Le workflow **CI** est également planifié le dimanche à 03 h 41 UTC : mêmes contrôles obligatoires que les PR, tests Playwright existants, benchmarks, liens documentaires et restauration native isolée. **Arr compatibility** est planifié le dimanche à 03 h 17 UTC avec les binaires officiels épinglés et des données fictives. Seules les anciennes exécutions d'une même PR peuvent être annulées automatiquement ; les exécutions de main, manuelles et la publication de candidats restent indépendantes.

**Published image review** est planifié chaque jour à 02 h 23 UTC. Il inventorie les releases GitHub officielles publiées de version numérique exacte, résout les deux plateformes Linux, puis scanne chaque digest unique anonymement avec Trivy épinglé. Le rapport distingue absence de release, analyse incomplète, absence de résultats hauts/critiques et revue nécessaire. Une analyse incomplète échoue ; les constats sont visibles dans le résumé et l'artefact conservé 30 jours. Les tags de candidats, les tags orphelins sans release GitHub publiée et les images d'installations personnelles ne sont pas inventoriés.

**Weekly upstream review** est planifié le dimanche à 04 h 53 UTC : rapport pnpm des dépendances npm obsolètes et comparaison documentaire des lectures OpenAPI sélectionnées avec les releases stables officielles Sonarr/Radarr. Aucun changement de lockfile ni de versions natives ; une différence exige une revue, elle ne prouve pas une incompatibilité binaire. Les rapports sont conservés 30 et 90 jours, sans création automatique d'issues. Aucun de ces parcours périodiques ne publie de tag, d'image ou de release.

Suite : [utiliser ArrPilot](/fr/user-guide).
