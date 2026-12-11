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
