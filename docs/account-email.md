# Identité e-mail / Account e-mail identity

## Français

Pour les futurs comptes ArrPilot, l’e-mail produit deux valeurs : une clé
de recherche unique sans distinction de casse ASCII, et une adresse de
livraison qui conserve la casse avant le `@`. Le domaine est converti en
ASCII (IDNA). Les points et les suffixes `+` sont conservés : ArrPilot
n’interprète pas les alias d’un fournisseur. La clé de recherche ne doit
pas remplacer l’adresse de livraison lors de l’envoi d’une invitation.

Ce périmètre accepte une partie locale ASCII non entourée de guillemets
et un nom de domaine à plusieurs labels, y compris les domaines
internationaux. Les adresses à partie locale Unicode (SMTPUTF8), les
littéraux IP, les commentaires et les caractères de contrôle ne sont pas
pris en charge. La validation de forme ne prouve ni l’existence de la boîte
ni sa possession. Ce module n’envoie rien, ne crée aucun compte et n’est
pas branché à une route. L’adresse de livraison n’est pas encore stockée.

## English

An ArrPilot account will use an ASCII case-insensitive lookup key, separate
from the delivery address, which preserves the case before `@`. Domain
names are converted to their ASCII IDNA form. Dots and `+` suffixes remain
part of the identity; provider-specific alias rules are not applied. The
lookup key must not substitute for the delivery address on invitations.

This slice accepts unquoted ASCII local parts and multi-label domain
names, including internationalized domains. Unicode local parts
(SMTPUTF8), IP literals, comments and control characters are unsupported.
Syntax does not prove mailbox existence or ownership. This module sends
nothing, creates no accounts and is not wired to a route. The delivery
address is not yet stored.

See [SMTP mailbox syntax and case](https://www.rfc-editor.org/rfc/rfc5321.html)
and [SMTPUTF8](https://www.rfc-editor.org/rfc/rfc6531.html).
