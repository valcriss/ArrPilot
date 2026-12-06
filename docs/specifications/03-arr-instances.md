# 03 — Configuration et gestion des instances Arr

<a id="arr-001"></a>

**ARR-001 — Multi-instances.** Nombre non plafonné fonctionnellement d'instances Sonarr et Radarr ; chaque instance a un identifiant stable, type, nom, description, couleur, URL de base avec sous-chemin éventuel, secret API chiffré, état, timeout, configuration TLS et indication de défaut. L'administrateur peut créer, tester, modifier, désactiver, supprimer la configuration et invalider le cache depuis le web. Supprimer une instance ArrPilot ne supprime aucun média ni paramètre dans Arr. Aucune administration d'instance via MCP.

<a id="arr-002"></a>

**ARR-002 — Assistant.** Quatre étapes : connexion, test, paramètres métier par défaut, activation. Tester DNS/connectivité HTTP, authentification, version et capacités, profils, formats, dossiers racines, tags et disponibilité des références. Une configuration invalide peut rester en brouillon mais n'est pas utilisable en écriture. Afficher des erreurs précises sans secrets. Après une modification critique, tester à nouveau ; ne pas remplacer silencieusement un profil ou dossier disparu.

<a id="arr-003"></a>

**ARR-003 — Configuration Sonarr.** Profil de qualité, dossier racine, mode de surveillance, recherche après ajout, dossiers par saison, type de série standard/anime/daily, tags ; réglages de futures saisons lorsque supportés. Préférences distinctes pour anime possibles.

<a id="arr-004"></a>

**ARR-004 — Configuration Radarr.** Profil de qualité, dossier racine, disponibilité minimale, surveillance, recherche après ajout et tags. Lecture des profils et formats natifs ; aucune modification de leur définition. Les valeurs sont référencées par identifiant natif et validées à l'exécution.

<a id="arr-005"></a>

**ARR-005 — Résolution de destination.** Priorité : instance explicitement demandée > préférence utilisateur > défaut installation > seule instance accessible > demander une sélection. Une instance explicitement demandée inaccessible, non autorisée ou incompatible ne déclenche aucun fallback automatique. Pour les paramètres métier : valeur explicite > préférence utilisateur > défaut instance ; si aucune valeur valide, retourner une erreur de configuration exploitable. Les défauts ne peuvent pas excéder les permissions.

<a id="arr-006"></a>

**ARR-006 — Identité et doublons.** Identifier films par TMDB, séries par TVDB, avec IMDb lorsque disponible. Empêcher les doublons dans une même instance, autoriser une seconde version dans une autre instance après choix explicite. Afficher les présences dans les autres instances autorisées uniquement. Un identifiant numérique natif doit toujours être associé à son instance.

<a id="arr-007"></a>

**ARR-007 — Connexions.** HTTP interne Docker/LAN selon configuration, HTTPS validé par défaut, CA personnalisée et exception explicite par instance pour certificat autosigné, authentification HTTP additionnelle facultative si nécessaire. Clé API dans l'en-tête, pas dans les logs/URL ; pas d'URL arbitraire issue de MCP. Préserver le sous-chemin. Restrictions SSRF : chapitre 17. Les instances n'ont pas besoin d'être exposées publiquement. Distinguer localhost du conteneur et réseau hôte.

<a id="arr-008"></a>

**ARR-008 — Détection et résilience.** Vérification périodique 60 s, backoff et isolation des erreurs par instance. Détecter version et capacités, distinguer accessible, dégradé, authentification invalide, incompatible, configuration invalide, maintenance, désactivé, brouillon et inconnu. Retenter automatiquement les lectures uniquement par défaut ; toute écriture dont l'issue est incertaine doit être réconciliée avant répétition. Une panne ne bloque pas les autres instances.

<a id="arr-009"></a>

**ARR-009 — Cache.** Version/capacités 1 h ; profils/formats/dossiers/tags 5 min ; bibliothèque/statistiques/espace disque consultatif 60 s ; santé 30 s ; file instantanée récente ou actualisation ; releases fraîches pour la sélection, session temporaire. Pas de duplication persistante du catalogue. Cache mémoire borné, invalidation immédiate après écriture ou changement de droits, données périmées explicitement signalées ; configuration invalidée ne doit pas être utilisée pour une écriture.

<a id="arr-010"></a>

**ARR-010 — Outils et administration.** Fonctions MCP consultatives à couvrir : `list_instances`, `get_instance_details`, profils, dossiers racines, formats personnalisés, tags, capacités, santé et espace disque (`get_instance_health` et équivalents). Le catalogue final peut regrouper les fonctions selon chapitre 15, sans en perdre. Page web avec onglets connexion/défauts/profils/permissions/santé/historique ; clé masquée et remplaçable. Les permissions filtrent aussi la découverte des capacités.

## Validation de chapitre

- **AC-03-01** — Configurer deux Sonarr et deux Radarr, avec profils, chemins et préférences distincts ; tester une URL avec sous-chemin et une instance HTTPS privée.
- **AC-03-02** — Refuser une clé invalide et un profil disparu ; tester l'ordre exact des défauts et absence de fallback non demandé.
- **AC-03-03** — Empêcher un doublon dans la même instance, signaler une présence ailleurs sans dévoiler d'instance interdite.
- **AC-03-04** — Simuler panne, timeout, version inconnue, révocation, DNS/SSRF et redémarrage ; autres services disponibles.
