# Hachage des mots de passe / Password hashing

## Français

Le module interne utilise Argon2id asynchrone de Node.js, sans nouvelle
dépendance native. Le profil de départ est versionné : sel aléatoire de
16 octets, empreinte de 32 octets, mémoire de 64 Mio, 3 passes et une
voie parallèle. La vérification ne lance aucun calcul si le format ou les
paramètres ne correspondent pas au profil accepté ; elle compare ensuite
les empreintes de même taille en temps constant.

Les phrases de passe de 12 à 128 caractères Unicode sont acceptées sans
règle de composition, suppression des espaces ni normalisation. Ce module
ne persiste lui-même rien et ne crée aucun compte.
Avant l’authentification publique, il reste à mesurer le coût sur
ARM64 et petit serveur, limiter la concurrence et les tentatives,
et éviter de révéler si un compte existe.

## English

The internal module uses Node.js asynchronous Argon2id, with no new
native dependency. The versioned starting profile has a random
16-byte salt, a 32-byte digest, 64 MiB of memory, 3 passes, and one lane.
Verification accepts only the supported format and cost before deriving
anything, then compares equal-size digests in constant time.

Passphrases are 12–128 Unicode characters, with no composition rules,
trimming, or normalization. This module does not persist data or create an
account itself. Before public login, measure cost on ARM64 and small
servers, bound concurrency and attempts, and prevent account enumeration.

[Node.js crypto](https://nodejs.org/download/release/latest-v24.x/docs/api/crypto.html#cryptoargon2algorithm-parameters-callback)
· [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html)
· [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

## Vérification de connexion / Login verification

La vérification du mot de passe web est une opération interne distincte.
Pour une phrase de passe admissible, un compte absent ou désactivé, une
empreinte malformée ou une lecture indisponible passent par un calcul factice
du même profil Argon2id. Son résultat ne valide jamais un compte. Cela réduit
les écarts de travail cryptographique, sans garantir un temps de réponse
identique. Il n’y a ni route, ni cookie, ni authentification complète à ce
stade : les limites et le MFA doivent être appliqués avant de l’exposer.

The private web password check runs the same bounded Argon2id work for a
supported input when there is no usable account credential. A synthetic
match never verifies an account. This is only a password factor, not a
public sign-in flow, session, or authorization.

En SQLite, l’empreinte reste dans le module privé. Le serveur lit le compte
actif avec le verrou de démarrage, libère le créneau de lecture pendant
Argon2id, puis revérifie le même compte et la même empreinte sous ce verrou
avant de confirmer le facteur. Les lectures échouent à la fermeture ou si
le compte a changé. Aucun résultat de cette vérification ne crée de session
ni ne donne accès à l’application.
