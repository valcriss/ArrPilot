# Vue bibliothèque unifiée

P6-01 / #34, LIB-001/008/009. Une ou deux sources actives explicitement sélectionnées. Lecture fraîche, droits courants et révalidation de chaque révision avant retour. Une panne native ne doit pas masquer les autres observations ; une révocation ou une révision changée invalide le résultat. Aucune source non autorisée n'est contactée.

- Distinction entre titres connus distincts, occurrences/copies observées, copies sans identité, groupes présents dans plusieurs sources, états fichier déclaré/absent/inconnu et suivi par instance. TMDB film et TVDB série ne se mélangent jamais, même si les nombres d'identifiants sont identiques.
- Valeurs de stockage déclarées par instance (avec couverture, distributions par genre/année/résolution/source) uniquement, aucun total physique ou dédupliqué. Les doublons sont des œuvres identifiées présentes dans plusieurs sources, pas des fichiers physiques identiques. Aucune suppression, suggestion de suppression ou requête d'écriture.
- Web actif « Médiathèque unifiée » : choisir une/deux instances ; filtre film/série, doublons, pagination ; afficher couverture par source et œuvres connues. Export JSON de la page après nouvelle observation autorisée. Une source indisponible est explicitement signalée plutôt que comptée zéro.
- MCP local `get_library_summary` / `get_library_duplicates` : même observation, scope `library:read` et consentement de toutes les sources demandées. Page de vingt identités connues, copies par instance et titres déclarés, filtres de type. Les compteurs de couverture sont ceux des observations complètes des sources, pas d'un filtre de page.
- Bornes : deux sources, 10 000 films Radarr, 512 séries Sonarr par source et limite de flux respective. Une seule lecture groupée en cours, observations séquentielles, aucune réplication ou conservation de catalogue. Les copies sans identité restent dans la couverture mais pas dans la liste des œuvres dédupliquées.

Restent pour LIB-008 les widgets personnalisables persistants, l'intégration activité/importations récentes et les mesures de cache/charge groupée. La vue ci-dessus ne les prétend pas terminés.
