# Jeton du premier administrateur

Première brique interne pour [AUTH-001](specifications/02-users-and-authentication.md#auth-001)
et le parcours local du [chapitre 21](specifications/21-deployment.md).

`@arrpilot/security/bootstrap-token` produit un jeton opaque de 256 bits aléatoires
en Base64URL canonique et son empreinte SHA-256 préfixée par le contexte ArrPilot
bootstrap v1. Seule l'empreinte doit être conservée. Le futur canal CLI local
délivrera le jeton ; ne jamais le passer par les logs, une URL, le MCP ou
une configuration persistante. Le vérificateur compare les empreintes en temps
constant après validation stricte du format.

La correspondance cryptographique ne donne aucun droit à elle seule. Il reste à
choisir et documenter la durée de validité (non fixée dans les spécifications),
puis à imposer l'expiration et la consommation dans la même transaction que
la création du premier administrateur. Un bootstrap terminé doit rester fermé,
même si le compte initial change. Aucune CLI, route ou écriture en base n'est
ajoutée ici ; aucun compte ni jeton d'installation n'est créé par cette mise à jour.

La migration SQLite ajoute un singleton sans compte ni empreinte préremplie.
Elle distingue l'état initial, le jeton en attente et l'initialisation terminée ;
les dates sont des entiers en millisecondes depuis l'époque Unix. Une fois
l'initialisation enregistrée, le singleton ne peut plus être modifié, supprimé
ni remplacé par les écritures SQL ordinaires. Elle ne contient aucune logique
de création de compte : le futur service devra vérifier le jeton et inscrire
la clôture avec le premier administrateur dans une transaction unique. Aucun
état n'est lu par une route publique dans ce lot.

Le futur service de création du compte s'appuiera sur
`account_password_credentials`, une table séparée liée à un compte et vide
à la migration. Elle accepte une enveloppe Argon2id bornée, pas de mot de
passe en clair ; le module de sécurité reste responsable de la validation
exacte du profil et de la vérification. La migration ne crée aucun compte et
n'ajoute pas de nouvel accès HTTP, CLI ou MCP.
