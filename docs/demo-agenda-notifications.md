# Rejouer le parcours Agenda et Notifications

Ce parcours tourne sur la boucle locale avec des films, séries et comptes
fictifs. Il ne nécessite aucune instance réelle et n’envoie rien.

## Lancer le scénario

Depuis la racine du dépôt, après [installation des dépendances](local-demo.md) :

```sh
pnpm build
node apps/server/test/local-demo-harness.mjs --calendar-storage
```

Ouvre l’adresse locale affichée et connecte-toi avec les identifiants fictifs.
Dans un deuxième terminal, exécute
`node apps/server/test/local-demo-harness.mjs --code` pour le second facteur.
Garde les secrets et jetons du terminal hors des copies d’écran et des journaux
partagés. Pour repartir de zéro, arrête puis relance la démo : elle crée une
nouvelle base temporaire.

## Suivre la même annonce de bout en bout

1. Dans **Instances**, clique **Simuler un relevé avec changements**. Dans
   **Agenda**, retrouve le changement de date du 12 au 13 décembre 2026 pour
   **Les Archives de l’Est · S01E02**, source `sonarr-east`. Ce déplacement
   n’indique pas qu’un fichier a été importé.
2. Ouvre **Notifications** : trois observations non lues, dont une diffusion
   déplacée et deux apparitions de fichiers. Sur **Horaire modifié**, ouvre
   **Voir le détail**, puis **Voir cette annonce dans l’Agenda**. La vue ne
   montre que la copie de Sonarr Est, datée du 13 décembre. Retourne dans
   **Notifications** : les trois observations sont toujours non lues.
3. Filtre la liste sur `sonarr-east`, puis clique **Marquer les non-lues
   affichées (2)**. L’autre source n’est pas marquée. Dans **Ouvrir les
   préférences**, choisis la même source, **Horaire modifié**, une fréquence
   hebdomadaire, l’heure **07:45** et le fuseau **UTC**, puis enregistre.
4. Clique **Simuler l’échéance enregistrée**. La démo indique un total de **1**
   et confirme qu’elle n’a rien envoyé. Rejoue l’action : elle indique
   **Échéance déjà simulée pour ce compte**.

Si tu utilises un client MCP local, connecte-le au `mcpUrl` avec le jeton
de fixture du même compte. À l’étape 2, compare les résultats de
`get_demo_notifications` et de `preview_demo_notification_digest` avec
`{"source":"sonarr-east","kind":"schedule-changed"}` : une observation,
un exemple relatif à S01E02, le même changement de date. Ouvre aussi **Historique des comparaisons** et appelle
`get_demo_comparison_history` avec `{"source":"sonarr-east","limit":1}` :
la source a un horaire modifié et un fichier apparu dans ce relevé.
Ces lectures ne marquent rien et ne simulent ni n’envoient de récapitulatif.
Sous `--calendar-storage`, les cinq derniers résumés restent lisibles
après réouverture de la connexion SQLite de test. L’accès à chaque
source reste vérifié à la lecture. Une panne de l’historique est signalée
sans masquer les observations récentes autorisées ; la lecture MCP de
l’historique indique une erreur, pas une liste vide. Arrêter la démo efface
cet historique.

## Preuves et limites

| Critère  | Vérifié en démo                                                                                                                                                                               | Reste hors de cette preuve                                                             |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| AC-09-01 | Horloge fixe, UTC et changements d’heure ; dates sans heure ; anciennes et nouvelles annonces ; regroupement sans confondre finale et fichiers complets.                                      | Collecte et historique sur une installation réelle.                                    |
| AC-09-02 | Filtres et résultats partiels ; droits retirés ou relevé remplacé refusés ; rotation et révocation du secret iCal sur la boucle locale.                                                       | Abonnement utilisé par un vrai client calendrier et stockage d’installation.           |
| AC-09-03 | Récapitulatif à la demande ; même échéance refusée après fermeture et réouverture de la connexion SQLite, dans le même processus ; reçu minimal réutilisé après l’arrêt du processus de test. | Redémarrage complet de l’application, programmation, échec SMTP et historique durable. |
| AC-09-04 | Aucun envoi réel des scénarios ; données fictives uniquement.                                                                                                                                 | Les futures voies de livraison auront besoin de leurs propres tests isolés.            |

Scénarios automatisés :

```sh
pnpm --filter @arrpilot/server test:fixture-digest-process
pnpm exec playwright test tests/e2e/calendar-storage.spec.mjs
pnpm exec playwright test tests/e2e/local-demo.spec.mjs -g 'the internal demo inbox'
```

Le test Node démarre deux processus distincts sur un fichier jetable. Le second
recrée les préférences en mémoire : le même compte ne reçoit pas de second
total, l’autre compte reste indépendant et un accès retiré ne donne rien.
Le fichier ne contient que les couples compte et instant UTC. Aucun serveur
ou canal de livraison n’est démarré par ce test.

Le premier test navigateur reprend le trajet dans un seul navigateur, puis vérifie la
déduplication après réouverture SQLite et l’isolation des marques de lecture
entre comptes. Il vérifie aussi la lecture, la rotation et la révocation iCal.
Le second compare Web et MCP et couvre notamment le retrait de droits et le
changement de relevé entre le détail et l’arrivée dans l’Agenda. La réouverture
de SQLite se fait par le canal privé du test, pas par l’interface ou le MCP.

La démo couvre une partie des issues [#37](https://github.com/valcriss/ArrPilot/issues/37)
et [#38](https://github.com/valcriss/ArrPilot/issues/38). Elle n’est pas la
validation complète du [chapitre calendrier](specifications/09-calendar.md#validation-de-chapitre).

## Recette locale de l’abonnement privé

Ce contrôle complète les preuves de la démo pour CAL-006 / AC-09-02. Il compose le vrai collecteur privé Sonarr/Radarr, le sérialiseur iCal et une base SQLite temporaire. Un client HTTP télécharge le calendrier via le vrai routeur Web local sur un port éphémère `127.0.0.1`, avec des sources fictives. Le jeton est transmis par en-tête, jamais par URL. Sans injection explicite du service, la route reste désactivée. Après fermeture et réouverture de la base, le client retrouve les mêmes événements ; la rotation invalide l’ancien lien et le retrait des droits ou la révocation ne renvoient ni calendrier partiel ni nouvelle lecture des sources.

```sh
pnpm exec vitest run apps/server/src/application/private-arr-draft-inspection.test.ts
```

Le port et le lien ne vivent que pendant le test. Le démarrage normal n’active pas cette route de recette. Aucune base utilisateur, migration, configuration d’un client agenda ni publication n’est incluse. Le futur flux devra également être vérifié avec l’authentification, la configuration et les logs réels de l’application.

### Private subscription rehearsal (English)

The same command exercises the private collector, iCal serializer and a disposable SQLite database through the local Web router on a test-only loopback listener with fictional sources. The credential stays in an authorization header and the route is disabled without explicit service injection. It verifies stable events after reopening the database, rejects the old link after rotation, and serves no calendar or source reads after losing permission or revoking the subscription. No production endpoint, user database, migration, calendar-client setup or deployment is included.
