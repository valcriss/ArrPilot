# Socle HTTP / HTTP foundation

## Français

Le serveur de ce lot écoute uniquement sur `127.0.0.1`. Le port est lu au
démarrage, dans cet ordre : `ARRPILOT_PORT`, ancien `PORT`, puis `3000`.
Le paramètre prioritaire doit être un entier décimal de 1 à 65535, sans
espaces, signe ou exposant ; une valeur invalide arrête le démarrage sans
afficher la valeur reçue. Le bind Docker et le proxy de confiance ne sont
pas configurables dans ce lot.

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

Aucune route métier, documentation OpenAPI, base de données ou
authentification n’est introduite par cette PR. L’identifiant de requête
prépare la corrélation ; ce n’est ni une identité ni une permission.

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

This slice adds no business routes, OpenAPI documentation, persistence or
authentication. The request ID is for correlation, not identity or permission.
