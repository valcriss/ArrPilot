# Candidat interne : téléchargement explicite d'une release

État : socle interne dormant, non routé, non qualifié en production.
Périmètre REL-005/006, AC-07-02/04.

## Contrat natif épinglé, limites

Les deux contrôleurs natifs v3 épinglés utilisent le couple `IndexerId`,
`Guid` pour retrouver une décision précédemment mise en cache par la
recherche interactive :

- [Sonarr 4.0.20.3014 — ReleaseController](https://github.com/Sonarr/Sonarr/blob/v4.0.20.3014/src/Sonarr.Api.V3/Indexers/ReleaseController.cs)
- [Radarr 7.0.3.10918 — ReleaseController](https://github.com/Radarr/Radarr/blob/v7.0.3.10918/src/Radarr.Api.V3/Indexers/ReleaseController.cs)

Les ressources acceptent des options d'override/remappage : elles sont
interdites dans ArrPilot. Seul le couple natif provenant de la toute dernière
recherche exacte peut traverser le canal `POST /api/v3/release` sur la
connexion TLS approuvée ; jamais un GUID, une URL, une qualité, un ID de
client ou une cible fournis à la main. Le GUID n'est pas une destination de
requête. La réponse 200 qui renvoie le même couple est un accusé,
pas une observation du transfert, de la file ou de l'importation.
Une réponse absente, accès perdu ou identifiant contradictoire est inconnue ;
ni répétition ni contournement de rejet. Les deux contrôleurs se fondent
sur leur cache natif : ArrPilot ne peut pas verrouiller les autres clients
qui interrogent Arr. Une exclusion entre recherches ArrPilot d'une même
source protège la séquence locale. La qualification native doit démontrer
les limites de l'association au média et la sécurité d'un grab exact, sans
accès réseau externe ni téléchargement réel.

## Exigences avant exposition

- Relecture de la référence de préparation liée au propriétaire, session,
  instance, révision, média exact, et confirmation de grab séparée de la
  sélection consultative. Recherche fraîche, seule identité concordante,
  couverture complète, état natif approuvé, sans rejet ni pack supérieur.
  Ne jamais réutiliser une sélection périmée ou substituer un rang.
- Les valeurs natives GUID/indexer restent hors pages, historique, logs,
  SQLite et outils publics. Une capacité interne transitoire, à usage
  unique, les transmet à l'adaptateur seulement dans le callback de
  qualification. Avant de l'utiliser, revalider droit dédié, compte,
  consentement, source, révision et preuve de réservation/claim/admission.
- Le premier socle refuse toute preuve de doublon incertaine : il exige
  des pages natives filtrées file/historique complètes et vides, observées
  après la nouvelle recherche (fenêtre 30 s). Une page non vide, tronquée,
  indisponible ou avec correspondance bloque cette tranche. Étendre ensuite
  la preuve aux entrées comparables et aux pages bornées, sans assimiler
  « pas de correspondance observée » à une absence de doublon.
- Droit grab dédié, distinct de recherche automatique, historique durable
  et réconciliation sûre après admission : le registre actuel refuse encore
  le grab d'une source active. Ne pas réutiliser l'epoch ciblé ni activer
  ce chemin avant les contrôles d'autorité, la récupération après crash et
  la qualification native en fixture isolée.

Le socle interne comprend désormais la nouvelle migration de droits
`arr_release_grab_grants` et l'epoch dédié des reçus. L'approbation MFA,
l'activation, la révision, le pin et le retrait sont indépendants du droit
de recherche automatique ; une source peut garder son droit de lecture sans
recevoir ce droit d'écriture. La révocation annule les réservations et
conserve les admissions incertaines, la restauration supprime l'approbation.
Le coordinateur dormant réutilise le registre de commande existant et
vérifie ces conditions à chaque admission/lecture de clé. Sa qualification
native vaut faux par défaut. Il reste à relier la toute dernière recherche
vérifiée au callback transitoire, à construire le droit de canal et les
revues Web/MCP explicites, et à prouver la vraie demande native en recette
isolée, sans récupération de média réel.
