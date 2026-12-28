# Utiliser ArrPilot en recette

## Catalogue, surveillance et bibliothèque

Lisez le catalogue et les métadonnées de la source choisie, puis sélectionnez exactement le film, la série ou l'épisode. Consultez profils, dossiers et disponibilité avant une écriture. Une préparation ou une revue n'est pas une commande exécutée. Droits, version et cible sélectionnée doivent toujours correspondre lors de la demande.

- Parcourez et recherchez sans télécharger.
- Relisez la configuration d'un ajout de film ou de série avant confirmation explicite.
- Distinguez la surveillance d'épisode/saison d'une recherche.
- Consultez les contenus manquants, la qualité, le calendrier et la bibliothèque avec source et dates d'observation.
- Distinguez une commande ou un transfert remonté d'un fichier importé.

## Téléchargements et diagnostic

Les outils intégrés `diagnose_instance`, `diagnose_download` et `get_diagnostic_report` utilisent une source et un contexte de file autorisés. File partielle, historique inaccessible ou observation périmée ne prouvent pas un transfert réussi ; un résultat natif vide ne prouve pas l'absence universelle. Consultez le [guide des diagnostics](https://github.com/valcriss/ArrPilot/blob/main/docs/download-observation-recipe.md).

La capture périodique de rapports et les épisodes d'incidents par transfert masqué seront intégrés seulement après CI et fusion des PR concernées. Consultez la branche et [l'état de recette](/fr/acceptance) plutôt que de présumer leur disponibilité en release.

## Contrôles de sécurité

Une recherche de release reste consultative. La sélection explicite exige la bonne source et le bon candidat avec un droit courant approuvé ; testez l'absence de rejeu après réponse ambiguë. La pause directe du client, l'effacement et la suppression de médias ne font pas partie du périmètre V1.

À lire : [parcours privés et commandes](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md), [compatibilité native](https://github.com/valcriss/ArrPilot/blob/main/docs/arr-compatibility.md).
