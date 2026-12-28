# Supervision externe optionnelle

Aucune dépendance à Grafana, Prometheus ou Uptime Kuma. Les endpoints
publics renvoient uniquement un état minimal. Ne jamais exposer les
routes privées de la recette localement en dehors du périmètre prévu.

- **Processus** : `GET /health/live`, HTTP 200 et `{"status":"ok"}`
  si le serveur répond.
- **Disponibilité locale** : `GET /health/ready`, HTTP 200 si la
  recette privée peut vérifier la base sous son verrou, sinon HTTP 503
  avec `{"status":"not_ready"}`. Le serveur standard sans dépendances
  actives reste en état non prêt. Une panne Sonarr/Radarr ne rend pas à
  elle seule ArrPilot non prêt.
- **Détails** : `GET /health/details` exige une session administrateur
  MFA ; ne pas copier ses cookies dans un outil de supervision.
- **Métriques** : `GET /metrics` exige le bearer dédié et la
  configuration privée décrite dans [recette locale](../local-private-read.md).

## Grafana

Importer [arrpilot-grafana.json](arrpilot-grafana.json) puis sélectionner
la source Prometheus locale déjà configurée. Le dashboard n'inclut ni
URL, ni secret, ni label d'identification. Les graphiques quotidiens
MCP sont des jauges UTC, jamais des compteurs utilisés avec `rate()`.
Les mesures non observées restent absentes et les panneaux affichent
« Inconnu ». Le fichier JSON est un exemple importable, sans déploiement
automatique ni dépendance à un compte Grafana.

## Uptime Kuma

Créer, si souhaité, deux moniteurs de type HTTP(s) depuis le même réseau
privé autorisé : un sur `/health/live` et un sur `/health/ready`.
Attendre HTTP 200, intervalle 60 secondes, trois vérifications avant
alerte. Aucune authentification pour ces deux résultats minimaux, aucune
requête aux services Arr. Sur la recette loopback stricte, le moniteur
doit partager le même espace réseau local ; ne pas ouvrir un port,
ajouter un proxy ni réutiliser un secret pour rendre le moniteur
accessible. Le test standard de santé Docker reste distinct de la
disponibilité native des sources. Un ArrPilot arrêté ne peut pas
émettre sa propre alerte ; le moniteur externe indépendant est le
complément approprié.
