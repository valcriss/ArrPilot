# Recette de charge de la médiathèque · AC-08-04

La cible V1 est de **10 000 films et 50 000 épisodes**. Ce document prépare
la recette ; le parcours privé actuel ne valide pas cette capacité.

## Point de départ

- Une lecture du catalogue privé accepte jusqu’à 512 titres et 1 Mio par
  source. En cas de dépassement, pas de troncature ni de catalogue vide
  de substitution.
- La lecture d’épisodes est réservée à une série explicitement observée.
  Elle accepte jusqu’à 1 500 épisodes et 1 Mio par série ; le client reçoit
  une page, pas tout le corps de la réponse.
- Le test de référence utilise 10 000 lignes de films dans une réponse
  de moins de 1 Mio pour isoler le plafond de lignes. Il vérifie aussi
  une série de 500 épisodes et le refus à 1 501 épisodes. Une seconde
  référence rejoue 100 lectures indépendantes de 500 épisodes et vérifie
  que les 10 000 états de fichier inconnus restent inconnus. Ce test
  utilise un transport simulé ; il ne valide ni les performances du
  système complet ni une lecture globale de toutes les séries.

## Sonde des sources natives

Le job Docker Linux prépare un profil séparé avec les versions natives
épinglées, dans un espace réseau limité à la boucle locale et sous un
compte non privilégié. Il conserve le test habituel à 512 titres intact.
La sonde vérifie le comptage du jeu synthétique, lit la liste des séries
et demande séparément les épisodes des 100 séries. Chaque réponse doit
couvrir exactement cinq saisons de 100 épisodes, sans doublon. Le bilan
agrège les 50 000 lignes et les octets, avec trois mesures de taille
(première, médiane, dernière) pour rendre le résultat comparable.
Côté films, elle compte les lignes si la réponse tient sous 1 Mio ; sinon
elle s’arrête au premier octet au-delà de cette limite. La sortie ne
contient que les tailles, les comptages et le statut, ni chemin, ni
titre, ni clé. Elle ne modifie aucun plafond de lecture d’ArrPilot.

C’est une mesure des sources, pas un test complet ArrPilot ou un
engagement de performances à cette taille.

## Recette à construire

1. Générer des fixtures reproductibles isolées : 10 000 films, 100 séries
   de 500 épisodes, plusieurs versions d’une même œuvre, fichiers absents
   et inconnus. Prévoir une distribution déséquilibrée et mesurer aussi
   la taille des réponses, indépendamment du nombre de lignes.
2. Vérifier les capacités des versions Sonarr/Radarr prises en charge
   sur les vraies images, sans supposer que leurs API paginent toutes les
   collections. Si une collection n’est pas paginable nativement, prouver
   que la projection en lecture bornée reste sûre ; ne pas relever le
   plafond existant pour servir une réponse entière par défaut.
3. Vérifier séparément la première page et la suite, les filtres, la
   déduplication et un détail de série demandé. Relever le pic de mémoire,
   le temps par opération, le nombre de lectures et les octets. Une vue
   globale ne déclenche pas une lecture d’épisodes par série.
4. Mettre une source en panne puis retirer son consentement pendant une
   lecture. Vérifier que les observations non autorisées ne sont pas
   utilisées, que le bilan n’annonce pas de total complet, et qu’un
   champ inconnu ne devient pas un fichier absent.
5. Conserver les preuves agrégées, pas une copie persistante du
   catalogue ni des résultats d’un utilisateur. Exécuter sur des
   moteurs isolés AMD64 et ARM64. Aucun vrai compte ou fichier média.

Ne pas fermer AC-08-04 tant que ce parcours n’a pas été démontré à
la taille cible, avec les échecs partiels et la révocation.

### Lecture progressive de contrôle côté Radarr

Le contrôleur épinglé Radarr 7.0.3.10918 ne propose pas de pagination sur
`GET /api/v3/movie`. Si la réponse native dépasse 1 Mio, la sonde de test
relance cette lecture sur la même base jetable et valide un objet JSON à
la fois. Elle impose 32 Mio au total, 64 Kio par objet, 10 000 lignes et
32 niveaux d'imbrication. Seuls le nombre de lignes, le volume total et
la taille maximale d'une ligne sont publiés, après validation de la fin
du flux. Aucun plafond Web/MCP n'est modifié. Ce test n'établit ni la
mémoire maximale du serveur Radarr ni les performances du produit.

### Recette mixte interne

La recette synthétique `private-mixed-catalogue-load.test.ts` relie
l'admission des sources, les lecteurs et la projection mixte. Les
transports sont simulés : elle ne remplace pas un essai du produit
déployé sur des sources natives.

Elle vérifie une page interne de fin sur 10 000 films, sans changer
le schéma de pagination Web/MCP. Une source inaccessible ou dont
l'autorisation est révoquée ne fournit ni lignes ni comptage, et
l'autre source conserve son résultat. La liste mixte ne fait pas de
lecture d'épisodes implicite. La recette ouvre ensuite les 100 séries
une par une et contrôle 50 000 épisodes, dont 10 000 aux états de
fichier inconnus. Une autorisation retirée bloque les lectures suivantes.

### Native sources through the verified reader

The isolated Linux matrix additionally routes the pinned, disposable Sonarr and
Radarr datasets through the compiled ArrPilot reader over real TLS. The relay
accepts only the fixture's exact authenticated GET routes and streams Radarr
with bounded chunks. It does not expose a product endpoint or alter the
ordinary transport's 1 MiB limit.

The rehearsal checks 100 series, 100 independent episode reads (50,000 rows)
and the final internal page of 10,000 films. It checks that the ordinary
buffered Radarr read still reports its limit, that permission revoked before
publication exposes no projected rows, and that stopping Radarr leaves a
partial result with Sonarr still observed. Only aggregated counts are printed.
This is isolated fixture evidence, not a Web/MCP page-limit change or a test of
a personal server.

For the local administrator MCP trial, `read_local_arr_catalogue_page` accepts
`extendedRadarr: true` for one explicitly approved Radarr source. The projection
uses the verified stream once, filters before counting and paging, and returns
at most 20 titles. At full size page 500 is the last page. Consent and the
stored source revision are checked again before returning the page. Unavailable
or rejected reads are not empty results. The Web view, Sonarr, and the mixed
catalogue and agenda keep their previous limits and do not use this option.
No operation is added to the source other than its existing read-only GETs.

The Linux native rehearsal additionally drives the actual loopback MCP endpoint
with the official SDK and the same pinned Radarr source over verified TLS. A
fixture token verifier isolates consent and read behavior; this check does not
replace the separate OAuth issuance/PKCE tests. It checks refusal before
consent and after removal, page 500 of the 10,000 films with 20 returned rows,
and an exact TMDB filter returning one row. The relay checks exact GET counts
so denied SDK calls cannot fall back to an upstream read.

The private Web source setup also has a separate Radarr catalogue browser.
It requests a fresh server page for one selected Radarr source and filters
by title or exact TMDB identity before returning at most 20 titles. This
path requires a current administrator session, matching Origin and CSRF
value, and an approved source revision. It does not expose an observation
token or enable actions. Leaving the view, changing the filter, a failed
read, or local expiration clears the displayed rows. Existing mixed,
Sonarr and source-approval workflows keep their previous behavior.

## Mesures reproductibles de performance

La [recette performance et accessibilité](performance-and-accessibility.md)
ajoute une mesure du lecteur compilé en transport simulé, sans appels externes,
aux tailles de 10 000 films et 50 000 épisodes, ainsi que l'observation du
démarrage privé après migration. La preuve reste distincte d'un benchmark
complet de latence native ou d'une recette de production.
