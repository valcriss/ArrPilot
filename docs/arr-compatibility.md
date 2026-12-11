# Lire les résultats de compatibilité Arr

Dans [Arr compatibility](https://github.com/valcriss/ArrPilot/actions/workflows/sonarr-compat.yml),
ouvrir une exécution puis son onglet **Summary**. Les trois jobs comparent Sonarr seul, Radarr
seul et les deux ensemble. Le résumé indique les versions épinglées et le résultat propre à
chaque étape : installation, compilation, vérification des binaires et lecture via les adaptateurs.

Un binaire affiché est une version prévue pour le test, pas une preuve de réussite. Seule
la ligne **Isolated adapter read** à **Passed** atteste la lecture. **Failed**, **Not run** et
**Cancelled** distinguent un échec, une étape non exécutée et une interruption. Une interruption
du runner avant la rédaction du résumé peut empêcher son affichage : consulter alors l’état du job.

La lecture se déroule sur des données jetables, sans autre interface réseau que la boucle locale.
Elle ne valide ni une autre version, ni des identifiants ou instances réels, ni le MCP distant, ni
les écritures Arr ou les téléchargements de médias.

## Matrice des preuves

La [matrice versionnée](../apps/server/test/arr-compatibility-matrix.json) sépare la version
de l’application testée de l’API utilisée (préfixe `/api/v3`). La surface ArrPilot est
l’adaptateur local de recette en lecture seule, pas une déclaration de prise en charge
de toute l’API v3. Les chemins listés concernent les scénarios individuels ; un chemin
listé n’implique pas que tous ses paramètres ou toutes ses réponses soient vérifiés.

- **Sonarr seul** : état, séries, épisode surveillé sans fichier et file vide ou indisponible.
- **Radarr seul** : état, films et film fictif sans fichier, profils par défaut, collections
  vides et file vide ou indisponible.
- **Ensemble** : un identifiant natif identique ne mélange pas série et film. Radarr reste
  visible si Sonarr s’arrête ou si son droit de lecture est retiré. Ce scénario ne rejoue
  pas tous les contrôles individuels.

Le banc isolé lit les versions prévues dans cette matrice, vérifie les versions fournies
par la CI avant de lancer les processus, puis les compare à celles renvoyées par
les binaires. Une vérification OpenAPI complète reste à faire.
