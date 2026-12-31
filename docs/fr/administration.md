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
