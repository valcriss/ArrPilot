# Listes personnelles

P6-03 / LIB-006.

Une liste appartient à un compte et contient des références externes canoniques (film TMDB, série TVDB), même lorsqu'aucune copie n'est enregistrée. Un intitulé optionnel est une déclaration fournie par le propriétaire, pas une métadonnée vérifiée. Aucune référence d'instance, chemin, fichier ou identifiant natif n'est stocké. Les favoris et « À voir » ont une clé unique par compte ; les listes personnalisées sont distinctes.

Les liens de partage sont privés par défaut, lecture seule et destinés à un compte actif explicitement choisi (identifiant fourni par le destinataire). Un partage ne délègue jamais l'accès à une instance ou aux métadonnées natives. Seul le propriétaire voit les identifiants des destinataires. Le retrait/suppression ne touche aucune instance. Pas de partage public.

Bornes : 100 listes par propriétaire, 1000 entrées par liste, 20 partages explicites par liste ; pagination 20 et ordre explicite. L'acteur est toujours issu de la session/du consentement. Chaque écriture requiert un rôle autorisé, la session courante et un contrôle de version (sauf création), y compris le réordonnancement, le retrait et la révocation. Le consentement MCP est revérifié synchrone avant la validation SQLite ; un conflit nécessite une nouvelle lecture et décision.

## Parcours actif Web / MCP local

- Web actif : « Listes personnelles » → lire, créer (favoris, à voir, personnalisé), ouvrir, ajouter une référence externe, réordonner, retirer, renommer, partager en lecture seule ou retirer le partage, supprimer. Confirmer l'opération exacte avant mutation. Ouvrir à nouveau en cas de conflit.
- `read_personal_lists` : opération `list` ou `read` avec page, source approuvée comme ancre d'autorisation (sans requête native). La source ne définit pas la propriété de la liste.
- `update_personal_list` : opérations `create`, `rename`, `delete`, `add-item`, `remove-item`, `move-item`, `share`, `unshare`. Requiert `confirmedByUser: true`, `expectedVersion` pour une liste existante. Les utilisateurs observateurs et destinataires ne peuvent pas éditer les listes partagées.
- `check_personal_list_presence` : observation explicite et fraîche d'une page dans une seule source autorisée. Correspondance exacte TMDB pour Radarr / TVDB pour Sonarr ; si une identité native manque, l'absence devient inconnue, un type incompatible est distinct. Revalide la visibilité et version de la liste après lecture. Aucune preuve de présence globale, de fichier ou de visionnage.
- Export JSON Web de la page après une nouvelle lecture autorisée ; nom, type, version, page, total et références uniquement. Le MCP retourne la même page structurée. Les lectures nécessitent `preferences:read` ; les écritures exigent aussi `preferences:write`.

Tests : SQLite réel, CAS, session et garde OAuth, rôle/partage/révocation, ordre, suppression et redémarrage ; projection/portée de présence, transfert des scopes au runtime OAuth, navigateur bureau/mobile et qualification native isolée dans la CI. Aucun moteur de recommandation ou action Arr ajouté.

## Recette transversale AC-08-03

Le test SQLite réel `shared library list journey preserves private watch state and source grants through item removal` couvre une liste privée, son partage en lecture seule, deux comptes déclarant des états de visionnage différents sur le même film, le refus sur une autre source dont le droit est absent, puis le retrait de l'élément et le redémarrage. Les droits, instances et connexions sont comparés avant/après sans modification. Ce test prouve l'isolation et l'absence de mutation de configuration au niveau de la persistance.

La recette `arr-active-connection.test.mjs` complète cette preuve sur la véritable route HTTP : deux sessions SQLite distinctes, CSRF non interchangeable, deux administrateurs de recette dont l'un ne dispose que du droit Radarr, partage en lecture seule et états de visionnage indépendants. Les opérations locales n'émettent aucune requête Arr ; l'observation explicite de présence passe par TLS. Le retrait est suivi d'une nouvelle lecture du catalogue de recette identique et la révocation interdit toute lecture au destinataire. Ce transport utilise un serveur Arr simulé sur TLS, pas le binaire natif. La preuve multi-utilisateur via SDK MCP sur une source native reste à établir.

La même recette traverse désormais deux clients SDK MCP réels sur le listener HTTP local, avec deux jetons de recette vérifiés par un adaptateur isolé, des consentements distincts et les sessions SQLite correspondantes. Elle vérifie la confidentialité avant partage, la lecture sans droit d'édition après partage, le refus d'une source non accordée et la présence par lecture TLS. Le destinataire ne peut pas retirer l'élément du propriétaire au moyen du SDK ; il peut modifier son état de visionnage propre, visible sur Web et sans modifier celui du propriétaire. La révocation du droit Radarr bloque les lectures SDK et Web sans appel natif, et le retrait local ne change pas le catalogue. Le vérificateur de jetons est synthétique et le serveur Arr est simulé : ce test ne valide ni une connexion OIDC multi-comptes ni le binaire Arr natif. Le parcours OIDC local existant reste limité à un administrateur configuré ; sa généralisation n'est pas revendiquée.
