# MCP : Claude et ChatGPT

::: warning Qualification en attente
Les tests SDK MCP et de compatibilité native ne prouvent pas la connexion des clients Claude et ChatGPT réels. Aucun endpoint public approuvé n'est fourni dans ce guide de développement. N'ouvrez pas de tunnel et ne modifiez pas un proxy de production pour tester une fixture.
:::

Commencez par le [parcours OAuth HTTPS privé et les tests SDK isolés](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md). Connectez-vous via le flux d'autorisation configuré ; approuvez uniquement le client, la source et le scope voulus. Aucune clé API, clé d'installation, jeton OAuth ou secret ne doit entrer dans la conversation.

Pour qualifier les vrais clients, utilisez un endpoint HTTPS de test approuvé séparément et deux droits de sources disjoints. Vérifiez découverte, autorisation, lecture du catalogue, refus d'une source non accordée, révocation et absence d'écriture sans confirmation. Notez client/version, build exact, résultat attendu et réel, sans jeton. Voir [issue #28](https://github.com/valcriss/ArrPilot/issues/28).

## Exemples de conversation sur le catalogue de test

Ces demandes sont à essayer sur une fixture contrôlée ; elles ne constituent pas des tests clients réels réussis.

- « Montre-moi les films qui correspondent à ce titre. Vérifie ce qui existe déjà sans rien ajouter. »
- « Quels épisodes manquent ? Sépare les sources indisponibles. »
- « Affiche le calendrier de la semaine prochaine et signale toute couverture partielle. »
- « Explique le dernier problème observé pour ce transfert exact. Ne relance rien et ne supprime rien. »
- « Prépare l'ajout sans surveillance de ce film précis et montre-moi la configuration. Attends ma confirmation. »

Si une recherche interactive de releases est disponible, laissez-la consultative ; la sélection est une opération distincte explicitement autorisée. Ne contournez jamais les droits de source.

[Recette et limites](/fr/acceptance).
