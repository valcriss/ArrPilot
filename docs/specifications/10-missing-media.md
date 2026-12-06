# 10 — Contenus manquants, priorités et recherches ciblées

<a id="mis-001"></a>

**MIS-001 — Définition.** Distinguer les contenus enregistrés mais sans fichier déclaré, ceux effectivement surveillés et éligibles, ceux non surveillés, les sorties à venir, les dates inconnues, les transferts/importations en cours et les fichiers présents sous la qualité cible. Le dernier cas relève de l'amélioration de qualité, pas de l'absence de fichier. Un média non enregistré est un manque de collection ou de liste, pas nécessairement un manque signalé par Arr. Le comptage actionnable exclut par défaut les contenus futurs, non surveillés ou déjà en cours ; les autres restent consultables séparément.

<a id="mis-002"></a>

**MIS-002 — Éligibilité.** Pour un épisode, tenir compte de la date de diffusion, des spéciaux et du monitoring effectif. Pour un film, utiliser le seuil de disponibilité minimale de Radarr et les dates connues sans prétendre qu'une release existe. Distinguer une information confirmée, probable, possible ou inconnue selon la provenance des observations. Une panne API ne prouve pas l'absence du contenu. Distinguer absence déclarée d'un fichier et absence physique non vérifiée.

<a id="mis-003"></a>

**MIS-003 — Complétude multi-instances.** Afficher manquants par instance et par œuvre ; une copie présente dans Radarr HD ne satisfait pas automatiquement un objectif 4K. Pour une saison, comparer épisodes connus et diffusés, épisodes surveillés et fichiers ; afficher numérateur et dénominateur, dates inconnues et épisodes futurs séparément. Identifier séries terminées incomplètes, collections incomplètes, saisons partiellement disponibles et trous au milieu d'une saison. Ne pas supposer que les métadonnées de collection sont exhaustives.

<a id="mis-004"></a>

**MIS-004 — Tableau et filtres.** Vue web/MCP par film, série, saison et épisode, instance, durée d'attente, année, genre, statut, surveillance, priorité, qualité cible, présence d'un téléchargement et cause identifiée. Trier par ancienneté, priorité, date de sortie, complétude, dernières tentatives ou difficulté observable. Afficher l'âge depuis l'éligibilité connue ou la première observation ; ne pas assimiler date d'ajout et date de disparition du fichier. Permettre l'exploration des éléments exclus, non surveillés et à venir.

<a id="mis-005"></a>

**MIS-005 — Priorités et exclusions.** Priorité personnelle et possibilité d'ignorer ou différer un contenu dans ArrPilot, avec durée/échéance et raison facultative. Cela ne modifie pas la surveillance dans Arr ni les préférences d'un autre utilisateur. Les exclusions sont visibles et réversibles ; les règles globales, si administratives, restent explicitement distinctes. Les suggestions de priorité sont consultatives et ne créent pas de recherche ou automatisation.

<a id="mis-006"></a>

**MIS-006 — Recherches manuelles.** Proposer une recherche interactive, un diagnostic ou une recherche automatique Arr ciblée en distinguant leurs effets. L'utilisateur choisit les éléments ou un ensemble explicitement délimité. Maximum initial 50 contenus par recherche groupée de manquants ; limite de 10 pour une opération de recherche interactive de releases (REL-007) toujours applicable. Afficher ceux déjà en file, devenus disponibles, non surveillés ou incompatibles et ne pas modifier silencieusement leur monitoring. Aucun contournement des profils, des quotas ou des droits.

<a id="mis-007"></a>

**MIS-007 — Recherches planifiées.** Automatisations explicitement autorisées et désactivées par défaut en l'absence de règle utilisateur. Périmètre et filtres, fréquence, priorité, limites, créateur, état et prochaine exécution persistés. Valeurs initiales : 10 contenus par exécution, délai minimal 24 h par contenu, maximum 50/jour, concurrence 1 par instance pour les recherches planifiées ; plafonds configurables et soumis aux limites générales. Suspendre en maintenance, si droits révoqués, instance indisponible ou configuration incohérente. Éviter les recherches redondantes avec commandes déjà actives, téléchargements ou importations. Arrêter lorsque le fichier est présent ; backoff et reprises progressives. Pas de relance aveugle d'une commande dont le résultat est inconnu.

<a id="mis-008"></a>

**MIS-008 — Historique et statistiques.** Enregistrer tentatives effectuées par ArrPilot, date, déclencheur, périmètre, réponse de commande et observations ultérieures ; distinguer historique natif Arr et historique propre, qui peut être incomplet. Aucun résultat de recherche enregistré comme certitude universelle. Historique des tentatives 12 mois, statistiques agrégées 24 mois ; tendances, anciens manquants, résolutions et délais, sans reconstituer le passé avant installation. Notifications selon préférences, notamment nouvelle disponibilité et objectifs atteints.

<a id="mis-009"></a>

**MIS-009 — Surface MCP.** Exposer synthèse et liste filtrée des films/épisodes manquants, détail et ancienneté, séries/collections incomplètes, priorités/exclusions, préparation et lancement de recherche ciblée/groupée, historique des tentatives, statistiques et règles planifiées. Noms de travail possibles : `get_missing_media`, `get_missing_summary`, `get_incomplete_seasons`, `get_missing_search_history`, `set_media_priority`, `set_missing_exclusion`, `trigger_missing_search`, `create_missing_search_rule`. Rattacher les écritures aux scopes appropriés et à la confirmation conversationnelle.

## Validation de chapitre

- **AC-10-01** — Tester film futur, épisode diffusé, spécial, date inconnue, non-surveillance effective, transfert en cours et qualité insuffisante.
- **AC-10-02** — Compter correctement deux copies dans des instances distinctes ; vérifier complétude d'une saison en cours et série terminée.
- **AC-10-03** — Rechercher explicitement un lot, dédupliquer les commandes, appliquer délais/plafonds et ne pas écraser les profils.
- **AC-10-04** — Simuler reprise de règle, révocation, échec partiel et importation ; vérifier historique et statistiques sans données fictives.

> Note de consolidation : les catégories, degrés de certitude, plafonds de recherche et rétentions sont retrouvés dans les décisions du cadrage. La terminologie fine des états et les noms MCP ci-dessus sont normalisés pour cohérence avec les autres chapitres ; la liste originale mot à mot n'est pas disponible intégralement.
