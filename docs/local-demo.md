# Lancer la démo locale

Depuis la racine du dépôt, après installation des dépendances :

```sh
pnpm build
node apps/server/test/local-demo-harness.mjs
```

Le terminal affiche le lien local et les identifiants fictifs. Ouvre le lien,
connecte-toi, puis génère le code de test dans un second terminal :

```sh
node apps/server/test/local-demo-harness.mjs --code
```

La page affiche les séries récupérées au démarrage depuis un petit serveur
HTTP de test sur 127.0.0.1 qui imite [l’API Sonarr](https://sonarr.tv/docs/api/).
Le serveur de test est arrêté après lecture. Aucune vraie instance Sonarr
n’est nécessaire ni contactée. La démo ne rafraîchit pas encore les séries en
continu. Pour retrouver les mêmes données
avec un client MCP local, indique l’URL `mcpUrl` et le jeton Bearer
`fixtureMcpToken` fournis par le premier terminal. L’unique outil disponible,
`list_library_series`, ne fait qu’une lecture.

La démo démarre sur une adresse 127.0.0.1 et un port éphémère. Le démarrage
normal n’expose aucune de ces routes. Le compte, la base SQLite et le jeton MCP
sont réservés à cette démo. Ne pas réutiliser la configuration ou les identifiants
de production. Ctrl+C ferme la démo et supprime la base temporaire.

Test automatisé du même parcours sur Chromium ordinateur et mobile :

```sh
pnpm test:e2e tests/e2e/local-demo.spec.mjs
```
