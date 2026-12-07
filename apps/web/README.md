# Interface web (jalon P1)

`pnpm --filter @arrpilot/web dev` démarre le client React/Vite sur la boucle locale.
`pnpm build` puis `pnpm test:e2e` testent le client compilé dans Chromium.

Le tableau de bord, les films, les séries, la file, les instances et l'aperçu MCP
utilisent exclusivement des données fictives. Les scénarios « Panne partielle » et
« Sans instance » ne déclenchent aucune requête serveur ; la sélection MCP ne
produit aucun effet. La distribution via Fastify, les données réelles,
l'authentification et le routage permanent ne font pas partie de ce jalon.
