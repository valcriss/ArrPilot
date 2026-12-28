# Recette et limites connues

Les [exigences](https://github.com/valcriss/ArrPilot/blob/main/docs/specifications/index.md), la [traçabilité](https://github.com/valcriss/ArrPilot/blob/main/docs/specifications/traceability.md) et la [checklist de recette](https://github.com/valcriss/ArrPilot/blob/main/docs/specifications/acceptance-criteria.md) font foi. Ce guide n'est pas un procès-verbal de recette. Vérifiez la révision actuelle exacte sans déduire la complétude d'une CI verte ou d'une estimation.

| Parcours                   | Preuve nécessaire avant stable                                                                                              |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Installation               | Images natives AMD64/ARM64, digests exacts, pull anonyme et démarrage isolé, migration et restauration.                     |
| Administration des sources | MFA, droits disjoints, refus TLS, révocation ; aucune fuite de secret.                                                      |
| Lectures et écritures      | Cible, profil et droit explicites, aucune recherche involontaire, absence de rejeu après timeout ; preuves natives.         |
| Téléchargements            | Distinction reçu, transfert, import et fichier déclaré ; preuves partielles explicites. Pas de preuve de grab réel déduite. |
| Diagnostics                | Constats source/média, file/historique exacts, conditions et recommandations ; faits distincts d'hypothèses.                |
| Clients                    | OAuth réel Claude et ChatGPT, lecture et confirmation ; SDK de recette ≠ qualification client.                              |
| Performances et interface  | Benchmark bibliothèque volumineuse reproductible, bureau/mobile, accessibilité et plusieurs navigateurs.                    |
| Release                    | Accord explicite du mainteneur, documentation versionnée, migration, scans/digests et recette privée.                       |

Suivre : [#28 clients](https://github.com/valcriss/ArrPilot/issues/28), [#33 sélection release](https://github.com/valcriss/ArrPilot/issues/33), [#48 diagnostic](https://github.com/valcriss/ArrPilot/issues/48), [#49 incidents](https://github.com/valcriss/ArrPilot/issues/49), [#56–58 finalisation](https://github.com/valcriss/ArrPilot/issues/58). Ne cochez aucun critère sans preuves exactes et validation du mainteneur.

Consultez la [recette reproductible performance et accessibilité](https://github.com/valcriss/ArrPilot/blob/main/docs/performance-and-accessibility.md) pour le périmètre et les limites des fixtures. Les contrôles automatisés ne remplacent pas la recette manuelle clavier et lecteur d’écran.
