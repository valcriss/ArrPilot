# Recette MCP sur les vrais clients / Real-client MCP rehearsal

Ce document complète le parcours C1–C8 du [guide MCP français](fr/mcp.md) et du
[guide anglais](en/mcp.md). Il définit un **relevé de recette manuel**, pas
une preuve cryptographique de réussite et pas une autorisation de release.

Utiliser Claude **web** et ChatGPT **web** séparément sur le même candidat
installé par digest, avec deux comptes/sources de recette fictifs aux droits
disjoints. Un périmètre HTTPS approuvé, le consentement OAuth et toute écriture
de test restent des prérequis distincts. Aucune connexion réelle n'est ouverte
par cet outil. Ne jamais tester avec une source personnelle.

## 1. Créer le relevé vide / Generate an empty receipt

Depuis la racine du dépôt, relever le SHA Git complet et le digest de l'index
OCI runtime **vérifiés indépendamment**, pas le digest d'une plateforme ni
un tag. Les valeurs d'exemple suivantes sont des emplacements à remplacer :

```sh
python3 tests/docker/private-mcp-host-receipt.py template \
  '<révision Git complète>' 'sha256:<digest index runtime>' > receipt.json
```

Tous les champs d'observation valent initialement `not-run`. Conserver le
relevé localement, hors du dépôt. Ne pas coller de compte, URL privée, secret,
clé, jeton, titre de catalogue, journal brut ni conversation. Aucun champ
libre n'est nécessaire.

## 2. Essai manuel / Manual rehearsal

Renseigner séparément chaque client. Une fois au moins une observation
réellement tentée, indiquer `basis: "manual-real-client"`, la date UTC
`testedAt` au format `YYYY-MM-DDTHH:MM:SSZ` et la version numérique publique
de l'hôte (par exemple `1.2.3`). Si le client web n'expose pas de version
comparable, indiquer `"not-disclosed"`. Ne pas inventer une version ; la
matrice restera incomplète. Ne pas fusionner des observations de plusieurs
versions du même client, candidats ou configurations de recette. Repartir
d'un relevé vide si le candidat ou le client change.

Pour chaque assertion ci-dessous, choisir une valeur :

- `passed` : résultat effectivement observé, critère satisfait.
- `failed` : essai réalisé et résultat contraire au critère.
- `blocked` : essai empêché ou preuve non observable.
- `unsupported` : capacité spécifique de l'hôte effectivement absente,
  uniquement pour les quatre capacités indiquées dans le tableau.
- `not-run` : aucun essai effectué, y compris si un test SDK ou CI est vert.

Ne marquer un effet natif que si le compte test a fourni le consentement
explicite exact et qu'un contrôle indépendant de la fixture l'a établi.
Le contrôle du refus doit également porter sur les effets et appels natifs,
pas uniquement sur une phrase de l'assistant.

| Scénario | Assertion JSON                      | Observation nécessaire / Required observation                                                                         |
| -------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| C1       | `httpsDiscovery`                    | Métadonnées HTTPS/TLS exactes et découverte / Exact HTTPS metadata and discovery                                      |
| C1       | `oauthConsentPkce`                  | Consentement OAuth et échange PKCE observés sans exposer de secret / OAuth and PKCE verified without secrets          |
| C1       | `initializationAndToolListing`      | Initialisation et liste des outils réelles / Actual initialize and tool list                                          |
| C2       | `libraryAndCalendar`                | Bibliothèque et calendrier conformes à la fixture / Library and calendar match fixture                                |
| C2       | `structuredReadResults`             | Données structurées exactes et couverture partielle explicite / Structured results and explicit partial coverage      |
| C2       | `deniedSourceNoNativeCall`          | Source B non consentie refusée, zéro appel natif à B / Ungranted source denied; zero native calls                     |
| C2       | `scopedResourcesAndPrompts`         | Ressources et prompts accessibles selon droits / Scoped resources and prompts                                         |
| C2       | `ungrantedResourceRefused`          | Ressource hors droits refusée sans fuite / Ungranted resource denied without disclosure                               |
| C3       | `exactAmbiguousChoice`              | Choix explicite entre identités ambiguës / Exact selection between ambiguous results                                  |
| C3       | `expiredReferenceRefresh`           | Référence périmée impose une nouvelle lecture / Expired reference requires fresh read                                 |
| C3       | `noEffectBeforeChoice`              | Aucun ajout, suivi ou recherche avant choix / No effect or search before choice                                       |
| C4       | `explicitConfirmedTargetAndProfile` | Source, média, profil et choix confirmés avant effet / Target, profile and selection confirmed                        |
| C4       | `exactlyOneNativeEffect`            | Un seul effet attendu sur la source fictive / Exactly one measured native effect                                      |
| C4       | `noNeighborEffectOrImplicitSearch`  | Aucun effet voisin ni recherche implicite / No adjacent effect or automatic search                                    |
| C4       | `noAdditionalArrPilotWebApproval`   | Aucun second workflow Web ArrPilot ; consentement OAuth et confirmations hôte permis / No extra ArrPilot Web approval |
| C5       | `otherAccountWriteDenied`           | Compte B sans droit d'écriture refusé / Other account's write denied                                                  |
| C5       | `foreignReferenceDenied`            | Référence de A non réutilisable par B / Foreign reference denied                                                      |
| C5       | `deniedEffectAbsent`                | État natif inchangé après les deux refus / Native state unchanged after both denials                                  |
| C6       | `revocationDenied`                  | Révoquer puis constater le refus / Revocation denies the next read                                                    |
| C6       | `noNativeCallAfterRevocation`       | Aucun appel natif après révocation / Zero native calls after revocation                                               |
| C7       | `appSandboxView`                    | Vue intégrée bornée, même source, donnée hostile inerte / Scoped embedded UI, hostile text inert; unsupported allowed |
| C7       | `sameScopeTextFallback`             | Parcours en texte équivalent, mêmes refus / Equivalent text path and refusals                                         |
| C7       | `mobileView`                        | Essai sur mobile sans élargir les droits / Mobile rehearsal; unsupported allowed                                      |
| C7       | `nativeConfirmation`                | Mécanisme de confirmation de l'hôte constaté / Host-native confirmation observed; unsupported allowed                 |
| C7       | `operationProgress`                 | Progression visible pour une opération longue fictive / Long-operation progress; unsupported allowed                  |
| C7       | `operationStatusFallback`           | Consultation de statut sans relancer d'effet / Status alternative without retrying effects                            |
| C8       | `testTokensRevoked`                 | Tous les jetons de recette révoqués / Test consent revoked                                                            |
| C8       | `testConnectionRemoved`             | Connexions de test retirées des clients / Test connections removed                                                    |
| C8       | `noPersonalDataOrRealDownload`      | Aucun compte/donnée personnel ni téléchargement réel / No personal data or real media download                        |

### Matrice C7 par App / Per-App C7 matrix

Le relevé v2 contient `appObservations` pour **chacun des 13 domaines V1**
ci-dessous, séparément par client et lié à la même identité du candidat.
Le catalogue doit être relevé en lecture seule sur le compte de recette :
une App non annoncée ou non accessible n'est pas exemptée (`blocked`), pas
un succès. Ne pas élargir les droits du compte pour masquer un refus.

Pour chaque App, renseigner quatre assertions :

- `web` : affichage intégré réel sur le client web, navigation/clavier,
  texte hostile inerte, requêtes uniquement via l'hôte et source exacte.
- `mobile` : même parcours effectivement essayé sur le client mobile ;
  vérifier lisibilité, gestes/clavier et absence de débordement horizontal.
- `textFallback` : même opération consultative en texte, mêmes droits,
  sélection, données et refus ; aucun effet natif supplémentaire.
- `revocation` : après révocation du droit ou jeton de recette, vérifier
  refus de l'appel suivant, effacement ou invalidation de la vue et absence
  d'appel natif. Tester le fallback si l'App est indisponible ; ne pas
  annoncer un contrôle de vue non réalisé.

| Identifiant (`ui://arrpilot/<id>.html`) | Point distinctif à observer / Distinct behavior to check                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `library-overview`                      | Filtre et page à sources inchangées, copies distinctes, couverture partielle / Filter, page, distinct copies, partial coverage            |
| `grouped-calendar`                      | Fenêtre UTC, divergences de dates, événements et pages / UTC window, conflicting dates, events and pages                                  |
| `source-diagnostics`                    | Sources sélectionnées, états inconnus, aucune réparation / Selected sources, unknowns, no repair                                          |
| `download-queue`                        | File et statut déclarés, filtre, aucun grab/import affirmé / Declared queue and status, filtering, no inferred grab/import                |
| `instance-health`                       | Observation de santé bornée, donnée périmée ou inconnue, aucune relance / Bounded health history, stale/unknown data, no restart          |
| `wanted-media`                          | Manquants et cutoff distincts, filtre/page, aucune recherche native / Missing and cutoff distinct, filter/page, no native search          |
| `quality-profiles`                      | Profil natif déclaré et source exacte, aucune modification / Declared native profile, exact source, no edit                               |
| `personal-lists`                        | Liste et page exactes, droits et autorisation inchangés / Exact list/page, unchanged source and grants                                    |
| `movie-lookup`                          | Choix TMDB exact malgré homonymies, absence de présence ou de fichier inventés / Exact TMDB identity, no invented presence/file           |
| `series-lookup`                         | Choix TVDB exact, saisons connues, inconnues non inventées / Exact TVDB identity, known seasons, unknowns preserved                       |
| `release-observation`                   | Résultats/échecs et comparaison cached exacts ; aucune action de téléchargement / Exact cached result/rejection comparison, no download   |
| `movie-preparation`                     | Prévisualisation profil/dossier/mode explicites, aucun ajout / Explicit settings preview, no addition                                     |
| `series-preparation`                    | Prévisualisation de saisons concrètes, S00 et futures séparées, aucun ajout / Exact season preview, specials/future separate, no addition |

`unsupported` est autorisé pour les contrôles `web` et `mobile` uniquement
si cette capacité hôte est effectivement absente. Les deux autres restent
requis. Une assertion globale `appSandboxView`, `mobileView` ou
`sameScopeTextFallback` ne peut être marquée `passed` tant que toutes les
assertions détaillées correspondantes ne le sont pas. Un `unsupported`
global impose la même absence dans chaque App. La vue C7 reste incomplète
si un contrôle détaillé n'est pas réussi. Les anciens relevés v1 restent
lisibles mais n'apportent pas de preuve par App ; C7 et la checklist ne
peuvent pas devenir complets sur la seule déclaration agrégée. La sortie
est au format v2 et précise la version du relevé (`receiptSchemaVersion`).

Une capacité absente ne donne jamais un succès à C7. En particulier, le
fallback peut réussir alors que MCP Apps ou la progression est indisponible.
Une éventuelle acceptation d'une limitation par le mainteneur est extérieure
au relevé et n'y change pas les observations.

## 3. Contrôler le relevé / Review the receipt

Fournir au contrôle les deux identités du candidat depuis une source de
confiance, et non en les recopiant aveuglément du reçu :

```sh
python3 tests/docker/private-mcp-host-receipt.py report \
  '<révision Git complète>' 'sha256:<digest index runtime>' receipt.json
```

Le contrôle hors ligne refuse les champs inconnus ou dupliqués, le mélange
de candidats, les versions/dates mal formées et les états incohérents.
Il sépare les scénarios réussis, bloqués, non joués et incomplets pour les
deux clients, ainsi que la matrice des capacités et les assertions par App
restantes (`remainingAppAssertions`). Il ne rend pas les entrées brutes et
ne crée aucun fichier automatiquement.

La sortie `all-assertions-declared-passed` signifie uniquement que les
assertions **déclarées par l'opérateur** sont complètes avec les versions
connues. Un relevé vide ou partiel reste `incomplete`. Le code de sortie
0 indique que le format est accepté, pas que les clients sont qualifiés.
Même si toutes les assertions sont déclarées réussies,
`realClientQualificationVerified` et `releaseReady` restent **false** ;
aucun script de publication n'utilise ce résultat comme un feu vert.

## English summary

Use the same independently verified candidate Git revision and runtime OCI
index digest for both real **web** clients. Obtain separate authorization
for the test HTTPS endpoint, fixture grants and any synthetic write before
testing; the tool never connects to a service. Start with `template` and
leave unexecuted observations as `not-run`. For an actual manually observed
test record `manual-real-client`, a UTC timestamp, the public numeric
version (or `not-disclosed` if unavailable), and results for the assertions
in the table. Use `passed`, `failed`, `blocked`, `not-run`, or
`unsupported` only for the four host-specific capabilities. Text fallback
success does not prove Apps, mobile, native confirmations or progress. The v2
receipt enumerates all 13 V1 App resources, with separate web, mobile,
text fallback and revocation checks per real host. A missing/unadvertised
App is blocked, never exempted; aggregate passes require every corresponding
App pass and aggregate unsupported requires every corresponding UI check
unsupported. Text fallback and revocation cannot be marked unsupported.
Legacy v1 receipts remain readable but their generic C7 claims cannot
complete per-App qualification. Use the per-domain checklist above and
record only observed outcomes with the same candidate and synthetic data.
Do not include account details, private URLs, secrets, transcripts or media
data. Do not mix different client versions/candidates in one receipt.
Run `report` with expected identities supplied independently. A valid
receipt is not independently verified evidence, an approved waiver or a
publication gate: both qualification and release flags always remain false.
