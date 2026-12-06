# 11 — Qualité, conformité et objectifs d'amélioration

<a id="qua-001"></a>

**QUA-001 — Source de vérité.** Analyser, expliquer et comparer les profils de qualité et formats personnalisés configurés dans Sonarr/Radarr, sans créer un moteur concurrent de décision de téléchargement. Respecter les qualités autorisées, ordre/groupes, cible/cutoff, autorisation d'améliorations, score minimum et cible de score, selon données et sémantique de la version. Aucun outil web/MCP ne modifie les définitions des profils ou formats dans Arr. Ne pas assimiler « résolution plus élevée » à « meilleure selon le profil ».

<a id="qua-002"></a>

**QUA-002 — Dimensions.** Qualité native, résolution, source (WEB-DL, BluRay, etc.), codecs vidéo/audio, canaux, langues, sous-titres lorsque déclarés, HDR, débit, taille, score et formats personnalisés, profil, cible et possibilités d'amélioration. Distinguer qualité annoncée d'une release, caractéristiques déduites et fichier réellement importé. Pas d'analyse physique (ffprobe, accès filesystem distant) en V1. Données absentes = inconnues ; aucune affirmation sur une langue ou un format non observé.

<a id="qua-003"></a>

**QUA-003 — Conformité.** Fournir des états explicites et éventuellement combinables : cible atteinte, acceptable mais améliorable, non conforme, score insuffisant, cible de score non atteinte, améliorations désactivées, non surveillé, indéterminé. Distinguer conformité du fichier, atteinte de la cible et possibilité effective d'amélioration (monitoring, upgrades, disponibilité des informations). Si plusieurs axes se contredisent, expliquer les axes plutôt qu'inventer un score universel. Calculer à partir des informations natives lorsque possible ; sinon conserver l'incertitude. Afficher la raison, profil appliqué, observation et source.

<a id="qua-004"></a>

**QUA-004 — Comparaison et recherche.** Comparer fichier existant et releases compatibles, profils et versions multi-instances ; détailler différences de qualité, score, formats, langues, taille et incertitudes. Rechercher des améliorations via les outils REL et commandes Arr autorisées ; une recherche interactive seule ne déclenche jamais un grab. Aucun bypass des rejets, aucun remplacement forcé ni suppression de fichiers. Avertir qu'une amélioration native peut remplacer une version existante. Les résultats rejetés restent consultables avec motif.

<a id="qua-005"></a>

**QUA-005 — Tableau de bord.** Nombre/proportion de films et épisodes à la cible, sous-cibles, améliorables, non conformes, non surveillés et indéterminés ; répartition par instance, profil, qualité, score, codecs, langues, source et HDR si connus. Filtres, tri, pagination, détails et exports protégés. Distinguer œuvres uniques et exemplaires par instance. Présenter les dénominateurs et l'étendue observée ; exclure ou identifier les inconnus dans les pourcentages. Historique agrégé quotidien et évolution des objectifs ; pas de passé inventé. Historiser les profils seulement pour expliquer les changements observés.

<a id="qua-006"></a>

**QUA-006 — Objectifs personnels.** Permettre des objectifs de complétude ou de qualité associés à une liste, série, film, collection, instance ou groupe explicitement sélectionné. Conserver créateur, référence, état, critères, progression et échéance éventuelle ; un objectif personnel n'est pas une modification de profil Arr. Évaluer par planificateur et notifier les résultats selon préférences. L'objectif ne déclenche aucune action d'écriture tant qu'une règle explicitement autorisée n'est pas créée.

<a id="qua-007"></a>

**QUA-007 — Améliorations planifiées.** Autoriser des règles ciblées de recherche d'amélioration, selon les critères natifs et les droits en vigueur. Reprendre le planificateur, quotas, délais minimaux, vérification des commandes/téléchargements en cours, backoff et maintenance. Les limites générales du chapitre 7 et celles des recherches planifiées du chapitre 10 bornent le comportement ; les valeurs propres à la qualité qui ne sont pas confirmées dans le cadrage récupérable seront fixées avant implémentation sans élargir les effets. Suspendre si cible atteinte, droits révoqués ou conflit ; aucune modification de profil pour atteindre l'objectif.

<a id="qua-008"></a>

**QUA-008 — Surface MCP.** Outils consultatifs de synthèse qualité, distribution, profils/formats, conformité d'un média, listes de contenus améliorables, comparaison des versions et des releases, analyse des scores, diagnostics et progression d'objectifs. Écritures explicitement séparées pour objectifs et règles de recherche, sous permissions. Noms de travail : `get_quality_summary`, `get_quality_statistics`, `get_media_quality_status`, `get_upgrade_candidates`, `compare_media_quality`, `explain_quality_profile`, `get_quality_goals`, `create_quality_goal`, `create_quality_upgrade_rule`. Le catalogue final couvre les fonctions sans dupliquer les outils existants.

## Validation de chapitre

- **AC-11-01** — Tester cutoff atteint ou non, qualités groupées, score minimum/cible, upgrades désactivés et média non surveillé.
- **AC-11-02** — Comparer une release de résolution supérieure mais rejetée par le profil ; aucune possibilité de forcer le grab.
- **AC-11-03** — Afficher audio/langue/HDR inconnus et stats sans faux dénominateur ; préserver l'isolation des instances.
- **AC-11-04** — Tester objectif atteint, modification externe du profil, planificateur et révocation ; aucune modification de définition de profil.

> Note de consolidation : le modèle de conformité et les dimensions d'analyse ont été retrouvés dans le cadrage. La granularité exacte des seuils propres aux recherches d'amélioration et les noms de certains outils ne sont pas intégralement récupérables ; les règles transversales validées priment, et ces paramètres devront être vérifiés avant codage.
