# Interface web (jalon P1)

`pnpm --filter @arrpilot/web dev` démarre le client React/Vite sur la boucle locale.
`pnpm build` puis `pnpm test:e2e` testent le client compilé dans Chromium.

Le tableau de bord, les films, les séries, la file, les instances et l'aperçu MCP
utilisent exclusivement des données fictives. Les scénarios « Panne partielle » et
« Sans instance » ne déclenchent aucune requête serveur ; la sélection MCP ne
produit aucun effet. La distribution via Fastify, les données réelles,
l'authentification et le routage permanent ne font pas partie de ce jalon.

## English

Run `pnpm --filter @arrpilot/web dev` for the local demo. The FR/EN selector
switches interface labels without altering fictional titles or making requests.
`pnpm build` then `pnpm test:e2e` exercises both languages in Chromium and saves
one desktop and one mobile preview.
