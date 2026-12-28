# Webhooks entrants Arr — recette privée / private trial

## Français

ADP-009 / P8-03 ([#45](https://github.com/valcriss/ArrPilot/issues/45)).
Ce parcours est **facultatif**, désactivé par défaut et réservé au
serveur de recette local `source-setup-serve` / `mcp-trial-serve`.
Il ne modifie ni Sonarr ni Radarr, ne démarre pas de téléchargement
et ne configure pas automatiquement une connexion dans Arr. Le
démarrage normal de l'application et le proxy public n'exposent pas
cette route.

### Qualification native

Les versions épinglées
[Sonarr 4.0.20.3014](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Notifications/Webhook/WebhookSettings.cs)
et [Radarr 7.0.3.10918](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/Notifications/Webhook/WebhookSettings.cs)
permettent un en-tête personnalisé (paramètre avancé Headers). Leurs
[émetteurs Sonarr](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/NzbDrone.Core/Notifications/Webhook/WebhookProxy.cs)
et [Radarr](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/NzbDrone.Core/Notifications/Webhook/WebhookProxy.cs)
envoient du JSON par POST et recopient ces en-têtes.
Les tests utilisent les binaires officiels épinglés et leur opération
**Test** dans une machine sans réseau externe : le secret incorrect est
refusé, le bon secret accepté, aucun fournisseur de notification n'est
enregistré. Pour toute autre version, la réception est refusée jusqu'à
qualification ; la collecte indépendante reste utilisable.

### Configuration manuelle (uniquement recette isolée)

1. Activer d'abord la source en lecture seule avec l'approbation HTTPS
   épinglée existante. Arrêter la recette. Relever, depuis une console
   d'administration locale autorisée, l'identité de son activation
   actuelle. La base SQLite peut être consultée **en lecture seule**
   pour cette unique référence, sans modifier la base :
   `SELECT instance_id, activation_id FROM arr_instance_connections;`.
2. Créer un secret aléatoire différent pour chaque instance, de 32 octets
   encodés en 64 caractères hexadécimaux minuscules. Ne jamais utiliser
   la clé API Arr, ni un mot de passe utilisateur. Calculer le SHA-256
   de la chaîne hexadécimale ASCII (sans retour à la ligne), par exemple
   `printf %s "$WEBHOOK_SECRET" | sha256sum`. Conserver le secret
   uniquement dans un gestionnaire de secrets et dans le champ Headers
   de l'instance Arr de recette.
3. Dans l'entrée de cette source du fichier d'approbation privé
   (permissions 0600, hors Git), ajouter uniquement :

   ```json
   {
     "webhook": {
       "activationId": "<UUID de l'activation courante>",
       "secretSha256": "<64 caractères du SHA-256>"
     }
   }
   ```

   Le fichier reste en version 1. Les condensats doivent être distincts
   des clés API et des autres webhooks. Après désactivation/restauration
   ou nouvelle activation, renouveler le secret et sa liaison
   explicitement ; l'ancienne configuration est refusée.

4. Redémarrer la recette avec les paramètres habituels, plus
   `ARRPILOT_ACTIVE_LOCAL_SOURCES=1`, `ARRPILOT_HEALTH_MONITOR=1` et
   `ARRPILOT_ARR_WEBHOOKS=1`. Sans collecte indépendante ou sans
   approbation épinglée, cette option est refusée.
5. Pour une instance de test **sur la même boucle locale**, dans
   Settings → Connect → Webhook, URL
   `http://127.0.0.1:<port local affiché>/arrpilot/webhook/arr/<sourceId>`,
   méthode POST, en-tête avancé `X-ArrPilot-Webhook-Secret` avec le secret
   propre à la source. Ne pas placer le secret dans l'URL, et laisser les
   champs Username et Password vides. Cliquer sur Test. Le test ne crée
   aucune observation métier. Choisir ensuite les événements souhaités
   de la recette. Si Arr n'est pas sur la même boucle locale, **ne pas
   exposer cette route ou transmettre le secret en HTTP réseau** ;
   conserver la collecte existante. Une exposition HTTPS privée
   authentifiée nécessite une validation de transport séparée.

### Contrat de réception et de lecture

Le POST n'est admis qu'en boucle locale directe, sur l'autorité exacte,
sans en-têtes de proxy, cookie, secret d'URL ou authentification HTTP
alternée. Le corps JSON UTF-8 est limité à 64 Kio et la lecture à 5 s ;
pas de compression ni longueur ambiguë. Le secret propre à la source est
comparé en temps constant, l'activation et la version revérifiées avant
et après lecture. Limites en mémoire : 120 requêtes/minute globales, 12
authentifiées/minute/source, 16 admissions en parallèle, un travail de
réconciliation par source et quatre globalement, empreintes HMAC temporaires des doublons
pendant cinq minutes (128 au plus/source). Une saturation refuse la
demande sans supprimer une preuve récente. Un redémarrage ne prouve
pas l'absence de doublon ; aucune écriture native ne peut être rejouée.

Les événements natifs sont normalisés en trois types de signal :
santé, catalogue, transfert. Un signal n'est pas une preuve d'import,
d'échec, de disponibilité ou de commande. Les données déclarées dans le
webhook (titres, chemins, URL, messages, identifiants de téléchargement)
ne sortent pas de l'admission. La santé déclenche le collecteur natif
existant ; les autres signaux déclenchent des GET bornés du média
film/série exact, de la file et de l'historique filtrés, avec statut/version,
droits, identité TLS et lien d'activation revérifiés. Les réponses
partielles/absentes ou le média supprimé restent non vérifiés. Le
fichier déclaré est distinct de la présence disque et aucune relation
causale au webhook ou au reçu n'est établie.

L'application publie seulement une observation normalisée dans un bus
local borné (dernière observation par source, non persistée) ; la
supervision conserve ses observations API habituelles. Dans la liste
Web des sources actives autorisées, après actualisation, la dernière
vérification API issue d'un webhook affiche date, état API, couverture
de file/historique et fichier déclaré sans identifiant brut, secret,
URL ni preuve causale. En l'absence d'événement, les vues et le polling
de santé de 60 s fonctionnent indépendamment. Aucun webhook sortant,
aucun SSE global ni journal durable des webhooks n'est introduit ici.

Codes HTTP sans corps : 204 Test/duplicata, 202 signal adéquat admis
(non nécessairement réconcilié), 400 payload invalide, 401 secret ou
liaison refusés, 403 transport refusé, 404 route/méthode non valide,
413 taille, 415 type, 429 saturation, 503 indisponible. Aucun détail
natif ni secret n'est journalisé.

## English

Optional pinned incoming Arr webhook trial (ADP-009 / #45). Disabled by
default, local loopback only; not registered by the normal server or a
public proxy. Sonarr 4.0.20.3014 and Radarr 7.0.3.10918 have verified
custom-header POST Test support; other versions remain polling-only.
The test uses disposable isolated native services, not user instances.

Manually activate a read-only approved source, stop the trial, and obtain
its current activation UUID using a local read-only query of
`arr_instance_connections` (see above). Generate a distinct 32-byte
random secret encoded as 64 lower-case hex characters. Store **only**
the SHA-256 digest of those ASCII characters (no newline) and current
`activationId` in the source's optional `webhook` approval object.
Keep the raw secret out of URLs, logs, browser responses, Git and Arr API
keys. A new activation/restore requires a new explicit secret and binding.

Start the private source trial with
`ARRPILOT_ACTIVE_LOCAL_SOURCES=1`, `ARRPILOT_HEALTH_MONITOR=1` and
`ARRPILOT_ARR_WEBHOOKS=1` plus the existing pinned approval.
On the same isolated loopback, configure Arr Settings → Connect →
Webhook, POST to
`http://127.0.0.1:<local port>/arrpilot/webhook/arr/<sourceId>`,
advanced header `X-ArrPilot-Webhook-Secret` holding the raw secret,
no username/password. Test first. For a remote instance, retain polling;
never expose the trial route or transmit the secret across an insecure
network. A private HTTPS ingress needs independent transport qualification.

The receiver bounds content (64 KiB, 5 s), rate (120/min globally,
12/min/source), concurrency and keyed duplicate retention (5 minutes,
128/source), verifies an exact pinned activation, kind and version, and
discards arbitrary payload fields. It normalizes health/catalogue/transfer
hints; the existing health collector or source-scoped native GETs
reconcile independent API observations. A webhook is not a trusted
completion, import, availability or write authorization. One sanitized
latest observation per source is published to the in-memory bus and shown
on refresh in the authorized active-source Web view. Polling, authenticated
read-only Web/MCP views and durable health history remain independent.
No global SSE, webhook event persistence, outbound notification or
automatic native configuration/publishing is added by this recipe.
