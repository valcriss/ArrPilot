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
  configuration privée décrite dans [recette locale](../local-private-read.md)
  ou dans l'option HTTPS de production ci-dessous.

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

## Prometheus via l'edge HTTPS de production (option indépendante)

Le runtime de production désactive `/metrics` par défaut (HTTP 404 après
admission de l'edge). L'opérateur peut ajouter l'overlay
`docker/production/compose.web-metrics.example.yml` à la composition
de production déjà validée. Fournir `ARRPILOT_METRICS_TOKEN_HOST_FILE`
avec un chemin absolu vers un fichier indépendant, canonique, régulier,
sans lien symbolique ni lien physique, mode 0600, appartenant à l'UID du
service (10001 pour l'image fournie). Il doit être hors des répertoires
de données et de sauvegarde. Le token contient `mtr1_` suivi de 32 octets
aléatoires encodés en base64url canonique sans padding. Générer séparément
ce secret, ne pas réutiliser les clés de chiffrement, session ou approbation
des sources, ni l'afficher dans les logs. L'overlay ne change aucun port,
réseau ni droit sur les sources. Un fichier invalide bloque l'admission.
La rotation du token requiert une nouvelle admission du runtime et la
mise à jour de la configuration du collecteur.

Depuis un collecteur autorisé par le proxy HTTPS privé, exemple (nom fictif) :

```yaml
scrape_configs:
  - job_name: arrpilot-production
    scheme: https
    metrics_path: /metrics
    scrape_interval: 60s
    authorization:
      type: Bearer
      credentials_file: /run/secrets/arrpilot_metrics
    static_configs:
      - targets: ["arrpilot.example.com:443"]
```

Le certificat TLS doit rester vérifié. Restreindre l'accès au collecteur
dans le proxy et ne jamais rendre la route publique pour faciliter le
scrape. Le bearer dédié est exigé même sur une connexion admise ; les
cookies Web et jetons OAuth ne le remplacent pas. Les valeurs sont
uniquement des agrégats locaux, sans nom, compte, titre, release ou
secret dans les labels. Les mesures non observées sont absentes ; le
scrape ne déclenche aucun appel Arr et ne change pas la disponibilité
locale. Un scrape concurrent ou interrompu peut recevoir 503.

## Détails de santé administrateur

Le point `GET /health/details` du runtime HTTPS et le panneau « Santé
d’ArrPilot » dans Instances restent disponibles même sans source Arr
approuvée. Ils exigent une session administrateur intégrée avec MFA
courante, vérifiée à chaque lecture. Les cookies révoqués et les autres
rôles n'obtiennent pas le rapport ; le bearer Prometheus ne remplace
pas cette session. Il ne s'agit pas d'une vérification complète de
l'installation : les agrégats locaux de processus, SQLite, état des
sources, alertes et commandes ne déclenchent aucun appel Arr. Une
sauvegarde non observée reste inconnue, un collecteur non activé ne
vaut pas preuve de disponibilité. Aucune mise en route de sauvegarde
ou de collecte, aucun changement de paramètre n'est possible ici.

## Sauvegarde quotidienne activée explicitement

Le runtime de production peut activer le même cycle de sauvegarde
SQLite scellée via l'overlay indépendant
`docker/production/compose.web-backup.example.yml` (voir les guides
d'installation pour stockage, clé, limite mémoire et rétention).
Ni le panneau santé ni Prometheus ne déclenchent de sauvegarde.
Lorsque le cycle est activé, le rapport administrateur MFA sépare la
date du dernier succès historique de la preuve d'intégrité actuelle
de l'archive, indique les tentatives et le retard >48 h. Les mêmes
agrégats protégés sont disponibles par bearer Prometheus :
`arrpilot_backup_enabled`, `arrpilot_backup_archive_verified`,
`arrpilot_backup_overdue` et, lorsqu'elle est observée,
`arrpilot_backup_last_success_timestamp_seconds`. Une preuve absente
ou modifiée n'est jamais un nouveau succès ; aucun nom ou chemin
d'archive, aucune clé, aucun contenu de données n'est divulgué.
