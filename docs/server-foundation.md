# Socle HTTP / HTTP foundation

## Français

Le serveur de ce lot écoute uniquement sur `127.0.0.1`. Le port est lu au
démarrage, dans cet ordre : `ARRPILOT_PORT`, ancien `PORT`, puis `3000`.
Le paramètre prioritaire doit être un entier décimal de 1 à 65535, sans
espaces, signe ou exposant ; une valeur invalide arrête le démarrage sans
afficher la valeur reçue. Le bind Docker et le proxy de confiance ne sont
pas configurables dans ce lot.

- `GET /api/v1/` renvoie `200 {"service":"arrpilot","apiVersion":"v1"}`.
- `GET /health/live` renvoie `200 {"status":"ok"}`.
- `GET /health/ready` renvoie toujours `503 {"status":"not_ready"}` tant que
  les prérequis réels ne sont pas branchés.
- Les réponses gérées par le serveur ont un en-tête `X-Request-Id` généré
  localement. Un identifiant fourni par le client n’est pas repris.
- Les erreurs des routes utilisent `{"error":{"code":"NOT_FOUND","requestId":"…"}}`.
  Autres codes : `INVALID_REQUEST` (400), `PAYLOAD_TOO_LARGE` (413),
  `URI_TOO_LONG` (414), `UNSUPPORTED_MEDIA_TYPE` (415) et `INTERNAL_ERROR` (500). Aucun message
  technique ou contenu de requête n’est renvoyé. Les requêtes rejetées
  avant d’atteindre Fastify ne relèvent pas de ce contrat.

La route de version n’indique pas si les dépendances sont prêtes. Aucune
route métier, base de données ou authentification n’est branchée.
L’identifiant de requête n’est ni une identité ni une permission.

## English

This server listens on `127.0.0.1` only. It reads the port at startup from
`ARRPILOT_PORT`, legacy `PORT`, or defaults to `3000`, in that order. The
first configured value must be a decimal integer from 1 to 65535 with no
whitespace, sign or exponent. Startup rejects invalid values without
printing them. Docker bind configuration and trusted proxies are out of scope.

The liveness probe at `GET /health/live` returns 200; readiness at
`GET /health/ready` remains 503 until real prerequisites are wired. Responses
handled by the server carry a server-generated `X-Request-Id`, not a value
supplied by the caller. Route errors expose only a stable code and request ID;
the codes and statuses are listed above. Requests rejected before reaching
Fastify are outside this contract.

`GET /api/v1/` identifies the service and REST version, not readiness. There
are no business routes, persistence or authentication. The request ID is
for correlation, not identity or permission.

## Export OpenAPI / OpenAPI export

Le document OpenAPI 3.1 provient des mêmes contrats Zod que les réponses
du serveur. Il décrit la version REST et les deux sondes, avec exemples,
statuts et identifiant de requête. Aucun endpoint HTTP ne sert cet export
ou une interface Swagger.

The OpenAPI 3.1 document is generated from the same Zod contracts as the
server responses. It covers the API version and both probes, including
examples, statuses and request IDs. Neither the export nor Swagger is
served over HTTP.

```sh
pnpm --filter @arrpilot/server... build
pnpm --filter @arrpilot/server exec node dist/print-openapi.js > arrpilot-openapi.json
```

## Contexte d’exécution / Execution context

Les requêtes web partent d’un contexte anonyme : la source est fixée côté
serveur et l’identifiant de corrélation démarre avec l’identifiant de la
requête. Les en-têtes ne décident ni de l’acteur, ni de la délégation, ni
des droits. Le socle partagé dans `@arrpilot/core` ne dépend pas de Fastify.
Il décrit les futurs acteurs utilisateur et système sans les créer pour les
requêtes anonymes. Aucune authentification ni autorisation n’est ajoutée.

Web requests start with an anonymous context. The source is set by the
server; the correlation ID starts with the request ID. Request headers
cannot assert an actor, delegation or permissions. The shared type in
`@arrpilot/core` is independent of Fastify. It describes future user and
system actors without creating them for anonymous requests. It adds no
authentication or authorization.

### Contrôle interne de l’origine Web derrière un proxy

Le module d’admission des futures mutations d’authentification distingue les
connexions directes et un seul proxy HTTPS de confiance. Ce module n’ouvre
aucune route et ne change pas l’écoute du serveur. En mode proxy, l’adresse IP
réelle du pair TCP immédiat doit correspondre à l’une des adresses exactes
ou à l’un des réseaux CIDR déclarés (IPv4 ou IPv6). Déclarer l’adresse de
réseau, sans bits hôte, et une plage minimale. Les adresses IPv4 rapportées
par une socket IPv6 sont traitées comme IPv4 : déclarer leurs plages en IPv4.
Les listes universelles sont refusées. La configuration Compose et les essais
sur les reverse proxies restent à livrer.

Le proxy de bord doit préserver le `Host` canonique, retirer les métadonnées de
transfert reçues du client et écrire une seule valeur `X-Forwarded-Proto: https`
et un seul `X-Forwarded-For` contenant uniquement l’adresse IP du client qu’il a
observée. Ne pas ajouter le client à une chaîne apportée par la requête.
`Forwarded`, `Via`, `X-Real-IP` et les autres `X-Forwarded-*` ne sont pas
acceptés pour ces mutations. L’origine du navigateur est vérifiée séparément.
La future configuration devra empêcher tout autre accès au port d’amont.
