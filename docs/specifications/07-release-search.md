# 07 — Recherche interactive de releases et téléchargement explicite

<a id="rel-001"></a>

**REL-001 — Types d'opération.** Trois opérations séparées : recherche interactive consultative ; recherche automatique native Arr pouvant lancer un téléchargement ; demande de téléchargement d'une release précise. En cas d'ambiguïté rester en lecture seule. La recherche interactive seule n'ajoute pas, ne modifie pas la surveillance et ne déclenche pas de téléchargement. Une recherche sur contenu non surveillé est possible si supportée, sans modifier la surveillance.

<a id="rel-002"></a>

**REL-002 — Périmètres.** Film, épisode, saison, série, plusieurs contenus, manquants et améliorations ; vérifier la portée exacte des packs. Un pack de saison ou série ne doit pas être proposé comme un seul épisode sans signaler les contenus supplémentaires. Aucun téléchargement groupé implicite. Utiliser exclusivement les API Arr prévues, jamais un indexeur ou client directement.

<a id="rel-003"></a>

**REL-003 — Résultats.** Afficher nom de release, qualité, résolution, source, codec vidéo/audio, langues, HDR, taille, groupe, indexeur, protocole, date/âge, score de formats personnalisés, formats reconnus, motifs de rejet, correspondance film/épisodes/saison et périmètre du pack, selon données disponibles. Distinguer métadonnées déduites du titre et caractéristiques réellement vérifiées d'un fichier importé. Ordre natif Arr par défaut ; filtres et tris modifient seulement la présentation. Afficher par défaut les résultats compatibles et le nombre de rejets ; vue des rejetés et raisons traduites avec texte original si disponible.

<a id="rel-004"></a>

**REL-004 — Respect des règles.** Respecter le profil, cutoff, améliorations, disponibilité, scores et rejets natifs. Ne pas reclasser arbitrairement une release rejetée comme compatible. Aucun outil ne contourne les restrictions ni ne modifie les profils. Expliquer les règles et, si nécessaire, inviter l'utilisateur à modifier directement son service Arr. Comparaison avec le fichier existant : différences connues de qualité/taille/langues/score ; avertir qu'une amélioration native peut remplacer le fichier existant.

<a id="rel-005"></a>

**REL-005 — Sélection sécurisée.** Références de résultats liées à l'utilisateur, l'instance, le média et la session de recherche ; TTL 15 minutes. Pagination 10 par défaut, 30 max. Résultats non conservés durablement ; si expiration, refaire la recherche et identifier précisément la même release avant toute action, sans substitution silencieuse. Les références ne sont pas des autorisations, les droits et la compatibilité sont revérifiés avant le grab. Aucun paramètre ne permet de fournir une URL de téléchargement arbitraire. Confirmation conversationnelle ou sélection explicite dans une MCP App, sans workflow d'approbation web.

<a id="rel-006"></a>

**REL-006 — Exécution.** Avant demande de grab, vérifier portée exacte, droit d'écriture, instance, session, résultat, absence de rejet et éventuel doublon dans la file/historique. Une release rejetée est bloquée, même si l'utilisateur insiste. Distinguer accepté, mis en file, transfert observé, terminé côté client, importation, fichier disponible, échec et résultat inconnu. Une demande acceptée par Arr ne garantit ni transfert ni importation. Réconcilier les écritures ambiguës, protéger contre les doubles appels.

<a id="rel-007"></a>

**REL-007 — Limites.** Deux recherches interactives simultanées par utilisateur, trois par instance, timeout initial 90 s, groupe interactif de 10 contenus max configurable. Mutualiser les recherches identiques compatibles avec les permissions ; annuler une opération en attente lorsque possible. Limites globales et planificateur coordonnés. Résultats partiels indiquant instances/éléments en échec ; aucun résultat n'équivaut pas à échec réseau. Le cache de présentation n'autorise jamais une écriture fondée sur une ancienne compatibilité.

<a id="rel-008"></a>

**REL-008 — Outils métier à couvrir.** `search_movie_releases`, `search_episode_releases`, `search_season_releases`, `search_series_releases`, `get_release_details`, `filter_release_results`, `compare_releases`, `compare_release_with_existing_file`, `get_release_rejections`, `refresh_release_search`, `prepare_release_download`, `grab_release`, `grab_multiple_releases`, `trigger_movie_search`, `trigger_episode_search`, `trigger_season_search`, `trigger_series_search`, `get_search_status`. Les contrats finaux pourront regrouper ces fonctions ; un outil de lecture ne doit jamais être converti en outil de grab implicite.

## Validation de chapitre

- **AC-07-01** — Recherche interactive via MCP : aucun grab et aucun changement de surveillance dans l'instance de test.
- **AC-07-02** — Release rejetée, référence expirée, autre utilisateur/instance, pack plus large, doublon : refus ou choix explicite approprié.
- **AC-07-03** — Comparer score et qualité natifs, motifs de rejet et données inconnues ; aucune modification de profil.
- **AC-07-04** — Simuler timeout après envoi, résultat partiel, quotas et annulation ; pas de double téléchargement involontaire.
