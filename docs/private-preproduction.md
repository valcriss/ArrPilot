# Recette de préproduction privée / Private preproduction rehearsal

Ce contrôle prépare [#18](https://github.com/valcriss/ArrPilot/issues/18) et
[PLN-004](specifications/22-documentation-and-roadmap.md#pln-004). Il compare
les identités réellement chargées dans la recette du kit, sans publier
d’image, créer de tag ou démarrer une installation utilisateur.

## Vérifier les deux plateformes

1. Sur GitHub Actions, relève la révision complète et l’identifiant du run
   de CI. Vérifie que le run et les deux jobs **Local Docker smoke** sont
   réussis. Les deux jobs reconstruisent depuis la même révision, mais
   chacun teste sa propre paire d’images natives et son propre volume vierge.
2. Télécharge les deux petits artefacts `arrpilot-private-candidate-amd64-N`
   et `arrpilot-private-candidate-arm64-N` depuis **ce run exact**. Utilise
   le dernier essai réussi de chaque job. Une relance ciblée peut donner des
   numéros d’essai différents. N’utilise pas d’artefact d’un autre run.
3. Extrais chaque reçu dans un dossier distinct et compare-les depuis le
   dépôt de confiance à la même révision :

```sh
python3 tests/docker/private-candidate-evidence.py compare \
  '<révision Git complète>' '<identifiant numérique du run>' \
  amd64/arrpilot-private-candidate.json arm64/arrpilot-private-candidate.json
```

Le reçu identifie les deux ID locaux d’image, les empreintes des archives et
le run. Il ne contient ni image, ni volume, ni configuration, ni secret.
Conserve les liens du run et des jobs avec le résultat : le JSON seul n’est
pas signé. Le vérificateur n’appelle aucun service et ne vérifie pas les
conclusions GitHub à ta place. Un ID d’image Docker local n’est pas le digest
d’un manifeste OCI publié. Le résultat garde toujours `releaseReady: false`.

## Ce qu’il reste à valider

- Compose de production et digests OCI du candidat exact, avec preuve que les
  mêmes images ont été testées, scannées et relues depuis le registre.
- Retour arrière depuis la précédente version effectivement distribuée, avec
  version de schéma compatible et sauvegarde propre à la préproduction. Un
  essai réussi avec une révision historique ne remplace pas ce contrôle.
- Docker Desktop, connexion de Claude et ChatGPT, et essai utilisateur dans
  un environnement prévu à cet effet. Rien n’est lancé sur les instances
  personnelles par cette recette.

## English summary

Check the green CI run and both successful **Local Docker smoke** jobs.
Download the two small receipts from that run, using the last successful
attempt for each platform. Run the above command with the exact revision and
run ID. Receipts record local image IDs, transfer hashes and run metadata,
not images, secrets, OCI manifest digests or an approval to release.
The comparator runs offline and does not independently verify the GitHub
job conclusions. Production Compose, registry and rollback, Docker Desktop,
and real client acceptance are separate checks. No image or tag is published.
