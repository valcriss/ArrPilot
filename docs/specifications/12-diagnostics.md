# 12 — Diagnostic intelligent, recommandations et incidents

<a id="dia-001"></a>

**DIA-001 — Finalité.** Expliquer pourquoi un contenu manque, une release est rejetée, une amélioration ne se produit pas, une commande échoue, un téléchargement stagne ou une importation est bloquée. ArrPilot rassemble les faits, applique des règles déterministes et fournit des éléments explicables ; Claude/ChatGPT peuvent reformuler. Aucun LLM local, aucune garantie de trouver une cause si les services ne la remontent pas.

<a id="dia-002"></a>

**DIA-002 — Niveaux de diagnostic.** Diagnostic rapide (état, surveillance, dates, profil, file, santé et erreurs accessibles), approfondi (corrélation avec historique, configurations et observations supplémentaires) et interactif (recherche de releases consultative sur demande explicite, analyse des motifs). Périmètres : film, épisode, saison, série, téléchargement, instance et synthèse multi-instances. Les diagnostics rapides et approfondis planifiés de santé restent sans effet de téléchargement. Respecter les quotas et isoler les instances non disponibles.

<a id="dia-003"></a>

**DIA-003 — Structure d'un constat.** Identifiant de règle, ressource/instance, catégorie, gravité, état, constat, source et date d'observation, éléments de preuve, niveau de certitude, conséquences, recommandation et limites. Normalisation proposée : information, avertissement, erreur, critique ; fait remonté, dérivé, probable/possible ou inconnu. Ne pas présenter une hypothèse comme certaine. Conserver le motif natif utile, traduit sans en modifier le sens, sans secret. Plusieurs causes peuvent coexister ; distinguer cause primaire et symptômes si preuve suffisante.

<a id="dia-004"></a>

**DIA-004 — Catalogue de règles.** Examiner disponibilité/date de sortie, surveillance globale/effective, épisode non suivi, fichier existant, qualité et formats/score, taille, profils et dossiers racines, indexeurs et clients signalés par Arr, absence de résultat compatible, rejet natif, commandes et téléchargements en cours, importation, stockage, droits, version et connectivité. Règles communes ou spécifiques à l'adaptateur ; pas d'interrogation directe d'un indexeur/client ni d'accès aux fichiers. Un résultat vide ne signifie pas que le média n'existe nulle part. Les observations obsolètes et sources inaccessibles sont indiquées.

<a id="dia-005"></a>

**DIA-005 — Recommandations et corrections.** Proposer des actions hiérarchisées et expliquer leurs conséquences. Actions autorisées : consultation, recherche interactive, lancement ciblé d'une recherche automatique si explicitement demandé, modification de surveillance dans les limites MON, et autres outils métier déjà autorisés. Ne jamais corriger automatiquement les profils, clés, indexeurs, clients de téléchargement ou stockage ni supprimer un fichier. Ne pas réessayer une écriture ambiguë ; la confirmation éventuelle est conversationnelle, pas un écran web. Les actions non supportées sont décrites comme interventions manuelles dans le service d'origine, pas exécutées.

<a id="dia-006"></a>

**DIA-006 — Incidents.** Centre d'incidents commun avec supervision : créer, regrouper/dédupliquer les problèmes récurrents sur une même instance/ressource/règle, conserver première/dernière observation, gravité, historique, statut et résolution observée. Ne pas multiplier les alertes identiques à chaque polling. Distinguer acquittement humain et résolution technique, et rouvrir si le problème revient. États de travail à normaliser dans les contrats : ouvert, acquitté/en traitement, résolu ; maintenance ou suspension si applicable. Respecter les droits sur les instances et le caractère administratif des actions de configuration.

<a id="dia-007"></a>

**DIA-007 — Rapports et collecte.** Rapports rapides, approfondis et synthèses périodiques ; accès web et MCP selon permissions. Réutiliser cache, planificateur et circuit breaker, diagnostics techniques rapides toutes les heures, approfondis toutes les 24 h par défaut (chapitre 14). Les diagnostics à la demande peuvent actualiser les observations dans les limites autorisées. Incidents et historique 12 mois par défaut ; statistiques 24 mois lorsqu'agrégées. Notifications de création, évolution importante et résolution, dédupliquées, configurables. Pas de données historiques prétendument complètes avant installation.

<a id="dia-008"></a>

**DIA-008 — Extensibilité et outils.** Règles typées et testées par adaptateur (`DiagnosticRule`, capacités requises, sortie normalisée). Surface MCP : diagnostiquer média/instance/téléchargement, expliquer les rejets, lister constats et incidents, consulter détail/historique, produire rapport et recommandations. `diagnose_media`, `diagnose_instance` et `get_release_rejections` sont des noms de travail ; le catalogue final regroupe les fonctions. Ne pas exposer de traces internes, URL sensibles ou clés ; données externes échappées et considérées non fiables.

## Validation de chapitre

- **AC-12-01** — Simuler épisode non surveillé, film futur, profil restrictif, score insuffisant, indexeur indisponible, importation bloquée, stockage faible et panne partielle.
- **AC-12-02** — Vérifier que les faits et hypothèses sont séparés ; absence de résultat n'est pas une preuve d'absence universelle.
- **AC-12-03** — Créer puis dédupliquer un incident, acquitter sans prétendre résoudre, détecter récupération et récidive ; contrôler les notifications et droits.
- **AC-12-04** — Un diagnostic ne déclenche aucune recherche automatique ou téléchargement sans choix explicite ; test de masquage de secrets dans les erreurs externes.

> Note de consolidation : les textes intégraux de la partie 12 ne sont pas disponibles dans le contexte récupéré. Les niveaux de diagnostic, règles, recommandations, incidents, historique et séparation des effets sont confirmés par les chapitres connexes validés. Les libellés exacts des gravités/états, champs de rapport et noms détaillés des outils constituent une normalisation à confirmer, non une retranscription mot à mot.
