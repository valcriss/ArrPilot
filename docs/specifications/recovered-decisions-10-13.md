# Cadrage retrouvé : parties 10 à 13

Réconciliation de P0-06 / #6, à partir des quatre parties du cadrage et de leur validation du 6 décembre 2026. Cette annexe précise les points signalés comme partiellement récupérés dans [la consolidation](consolidation-notes.md). Elle ne remplace ni les chapitres canoniques ni leurs identifiants. Les noms d'outils, les exemples JSON et les objectifs chiffrés ne constituent pas des contrats publiés. Les paramètres proposés restent configurables lorsque prévu.

## 10 : contenus manquants

- §10.3–10.8 : filtres par type, instance, surveillance, ancienneté, genre, série/saison, récupération en cours, priorité, favoris, listes, visionnage, dernière tentative et motif observé. L'ancienneté distingue sortie/diffusion, ajout, activation de la surveillance et première absence observée ; elle ne se déduit pas de l'année de sortie. Indiquer les dates certaines, estimées ou inconnues. Certitude : confirmé, probable, possible, inconnu.
- §10.13–10.16 : présenter le périmètre et les exclusions avant une recherche automatique groupée, puis utiliser la sélection conversationnelle prévue. Valeur initiale de 50 contenus par opération, configurable ; le plafond distinct des recherches interactives reste applicable. Recherches planifiées : intervalle initial de 24 h par contenu, 10 contenus par exécution, concurrence 1 par instance et 50 contenus par jour au total ; suspendre en cas de panne d'instance ou de problème critique d'indexeur, exclure les contenus déjà disponibles ou en transfert.
- §10.20 : tentatives 12 mois, statistiques agrégées 24 mois ; premières absences tant que justifiées. Paramètres personnels conservés jusqu'à suppression, résultats et diagnostics en cache borné.

## 11 : qualité et améliorations

- §11.14–11.16 : objectifs personnels distincts des profils natifs (résolution, homogénéité, audio, part des contenus à la cible). Désactiver les règles planifiées par défaut et partager les quotas du chapitre 10 entre manquants et améliorations. Les exemples hebdomadaires, mensuels et toutes les 48 h ne sont pas des tâches activées. Avant une opération d'amélioration, indiquer qu'un fichier existant pourra être remplacé par Arr lors de l'importation.
- §11.19 : historique des changements de profils et des recherches 12 mois, statistiques de qualité 24 mois, profils actuels, formats et caractéristiques des fichiers en cache temporaire, objectifs et règles tant qu'ils existent. Pas de stockage de fichiers multimédias.

## 12 : diagnostics et incidents

- §12.5–12.6 : indicateur de santé interne 0–100 avec pondérations initiales 20/20/20/15/15/10 pour services, indexeurs, clients de téléchargement, stockage, profils et surveillance. Exclure les données indisponibles du score en affichant sa couverture ; un problème critique reste visible. Distinguer gravité (critique, erreur, avertissement, information, optimisation facultative) et certitude.
- §12.17–12.21 : connectivité toutes les 60 s ; diagnostic rapide horaire, anomalies toutes les 6 h, approfondi quotidien, analyse et rapport hebdomadaires, selon les réglages. Diagnostics planifiés consultatifs et sans sollicitation d'indexeur par défaut. Incident : détecté, ouvert, acquitté, résolution en cours, résolution détectée, résolu ; réouverture possible. Acquitter ne résout pas. Les rapports indiquent périmètre, date, provenance, certitude, preuves, recommandations, données partielles et effets éventuels. Le JSON illustratif ne définit pas la version finale du contrat.
- §12.23 : diagnostics manuels 90 jours, périodiques détaillés 30 jours, incidents 12 mois, score agrégé 24 mois, actions selon la politique d'audit.

## 13 : file et historique

- §13.5 : SSE partagé avec l'interface web, cadence d'affichage cible de 5 s lorsqu'elle est ouverte ; consultation MCP à la demande (un instantané), collecte arrière-plan 30 s, file vide 60 s, espacement progressif si l'instance ne répond pas. Ne pas faire interroger les instances Arr indépendamment par chaque fenêtre ouverte.
- §13.7 : premiers seuils configurables : absence de progrès 30 min, blocage potentiel 2 h, blocage prolongé 12 h ; attente d'import 30 min, import potentiellement bloqué 2 h et erreur explicite visible immédiatement. Tenir compte de l'état réel et des pauses volontaires.
- §13.8 : V1 : lecture, actualisation, diagnostic, comparaison d'alternatives compatibles, relance autorisée via Arr et priorité personnelle. Pas de pause/reprise, limite de vitesse, suppression de transfert ou de fichiers temporaires, ni blocage de release par ArrPilot.
- §13.20–13.22 : dédupliquer les transferts physiques (dont packs et clients partagés) quand l'identité est établie, sinon signaler l'incertitude. Progression détaillée 7 j ; historique des téléchargements/importations 12 mois ; commandes ArrPilot 90 j ; agrégats quotidiens 24 mois ; incidents 12 mois.

## Validation à l'implémentation

L'intégration doit encore vérifier que les versions d'Arr fournissent les données requises, calibrer l'observation et distribuer les fonctions dans le catalogue MCP final. Les chapitres suivants conservent leurs contraintes de sécurité, droits et rétention. Ces précisions ne permettent ni de contourner un profil ni de lancer une action non autorisée.
