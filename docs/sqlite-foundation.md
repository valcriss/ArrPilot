# Socle SQLite / SQLite foundation

## Français

La première migration crée les réglages non sensibles de l’installation,
sans compte, secret, configuration Arr ou contenu média. Son exécution
n’est pas lancée par le serveur. L’état de disponibilité ne
change pas et aucune base en service ne doit être utilisée pour tester ce lot.

Le test crée une base temporaire, exécute la migration Prisma versionnée
puis la relance pour contrôler que les données ne sont pas modifiées.
Il vérifie aussi qu’une sauvegarde SQLite native capture les écritures
validées dans le journal WAL avant un changement ultérieur. Il ne valide
pas la procédure de sauvegarde ou de restauration de production.

## English

The baseline migration creates non-sensitive installation settings, without
users, secrets, Arr configuration or media content. The server does not run it at
startup or use it to mark readiness. Do not exercise this slice against a live database.

The test creates a temporary database, deploys the versioned Prisma migration
and runs it again to check that data is preserved. It also checks that a
native SQLite backup includes committed writes in the WAL before a later
update. This is not a production backup or restore workflow.

```sh
pnpm --filter @arrpilot/database test:migrations
```

La CLI Prisma est épinglée à une version stable de la branche 7 ; les scripts
d’installation de Prisma et de son paquet moteur restent désactivés.
La CLI peut récupérer le moteur par le mécanisme officiel à la première
exécution. `node:sqlite` sert uniquement aux vérifications de ce lot et
au contrôle du schéma.

The Prisma CLI is pinned to a stable version of the 7.x series. Prisma and
engine install scripts stay disabled. On its first run the CLI may retrieve
its engine through the official mechanism. `node:sqlite` is used only by the
schema checks and tests.

L’override temporaire d’`effect` ne cible que la dépendance de
`@prisma/config@7.10.1` et doit être réévalué à la mise à jour de Prisma.
The temporary `effect` override only applies to the dependency of
`@prisma/config@7.10.1`. Reassess it when updating Prisma.
[Advisory / avis de sécurité](https://github.com/advisories/GHSA-7589-6fvf-x4pw).

## Sauvegarde avant migration / Pre-migration snapshot

Le prototype crée un snapshot natif dans un répertoire temporaire privé
sur le même volume que la destination, contrôle son intégrité, puis publie
le fichier par lien physique sans écraser un fichier existant. La migration
n’est appelée qu’après ces vérifications. Si elle échoue, le snapshot reste
disponible. La restauration écrit uniquement vers un nouveau fichier et
rejette les sources endommagées.

Le test fait une mise à niveau Prisma sur une base déjà initialisée au
moyen d’une deuxième migration **fictive**, ajoutée seulement au scénario de
test. Le fichier restauré conserve les données et le schéma antérieurs,
tandis que la source reste dans son état post-migration.

The prototype stages a native snapshot in a private directory on the
destination filesystem, checks SQLite integrity, then publishes via a hard
link that cannot replace an existing file. Migration runs only after these
steps. A failed migration leaves the snapshot in place. Restoration rejects
a damaged snapshot and writes only to a new file. The upgrade test applies
a second, fixture-only Prisma migration to an initialized database and
verifies the earlier data and schema in a separate restored file.

**Limites / Limits:** outil interne testé sur des fichiers temporaires.
Pas de bascule de base, de vérification des clés ou de compatibilité, de
verrou global avec le serveur, ni de qualification après coupure de courant. Le
système de fichiers doit accepter les liens physiques. / Internal tool
tested on temporary files only. No live switch, key or compatibility check,
shared server startup lock, or power-loss qualification. The filesystem must support hard
links.

## Verrou de maintenance / Maintenance lock

Un répertoire adjacent `<base>.arrpilot-maintenance.lock` empêche deux
opérations ArrPilot coopératives d’utiliser la même base. La migration le
garde de la vérification de la sauvegarde jusqu’au retour du migrateur ;
la restauration verrouille son fichier de destination. Les chemins
symboliques vers une même base sont résolus avant la prise du verrou.
En cas de concurrence, l’opération échoue sans attente. Une interruption
peut laisser le verrou : il n’expire pas. Ne le retirer qu’hors ligne,
après avoir confirmé l’arrêt de tous les processus et contrôlé l’état de
la base et de la sauvegarde.

An adjacent directory acts as a cooperative lock per database path.
Migration holds it through snapshot verification and the migration
callback; restore locks its destination. Symbolic aliases resolve to the
same database. There is no waiting or automatic expiry. After an abrupt
exit, only clear it offline after confirming all processes have stopped
and checking the database and backup.

Ce verrou ne protège pas contre un outil SQLite externe, plusieurs chemins
liés par lien physique ou un système de fichiers réseau. / This does not lock external SQLite tools, hard-linked
database aliases or network filesystems. A server with a verified database holds this lock until it closes.

## Contrôle du schéma / Schema check

Le contrôle interne ouvre en lecture seule un fichier existant, vérifie
l’intégrité SQLite et exige un historique Prisma complet correspondant
aux migrations livrées (nom et empreinte), ainsi que la table et les
colonnes attendues pour les réglages. Il refuse un historique inconnu,
abandonné ou incomplet, et n’applique ni réparation ni migration.
Il ne s’agit pas d’une comparaison exhaustive des contraintes SQL.
Les tests utilisent une vraie base Prisma temporaire, y compris en WAL.

The internal check opens an existing file read-only, verifies SQLite
integrity, requires a complete Prisma ledger matching the shipped
migrations (name and checksum), and checks the expected settings table
and columns. It rejects unknown, rolled-back, or incomplete history and
does not repair or migrate. It is not a full SQL constraint comparison.
Tests use a real temporary Prisma database, including WAL mode.

Lorsque `ARRPILOT_DATABASE_FILE` désigne un fichier existant par chemin
local absolu, le serveur vérifie son schéma une fois, avant de servir
des requêtes, sous le même verrou que la maintenance. Sans ce réglage,
aucun accès à la base. En cas d’échec, le journal indique seulement un
code et les sondes restent publiques sans détail : vie à 200,
disponibilité à 503. Un contrôle réussi ne suffit pas à rendre le
serveur disponible. Si le contrôle réussit, le serveur conserve le
verrou jusqu’à sa fermeture, y compris si l’ouverture du port échoue.
Une base non conforme ne reste pas verrouillée par le serveur de
diagnostic. SQLite peut gérer les fichiers auxiliaires WAL même en
lecture seule.

When `ARRPILOT_DATABASE_FILE` specifies an existing file as an absolute
local path, the server verifies its schema once under the maintenance
lock before handling requests. If unset, no database is opened.
Failure logs only a fixed code; probes still report liveness (200)
and not-ready (503) without database details. A successful check alone
does not make the server ready. When verification succeeds, the server
holds the lock until it shuts down, including cleanup if opening the
listening port fails. The diagnostic server does not hold a lock on
an incompatible database. SQLite may maintain WAL sidecars even when
opened read-only.

## Lecture interne via Prisma / Internal Prisma reader

Le lecteur interne génère le client Prisma 7.10.1 sans URL de base.
Sous le verrou de maintenance, il vérifie le schéma, puis ouvre la base
existante avec le pilote SQLite local en lecture seule. Il ne lit que
la langue et le fuseau horaire, retourne `null` si la ligne n’existe pas,
puis ferme la connexion. Au démarrage, le serveur réutilise son propre
verrou et garde la valeur en mémoire pour son usage interne. Une lecture
en échec libère le verrou et laisse le serveur en mode diagnostic ;
une ligne absente laisse les réglages non initialisés. Rien n’est écrit
ni exposé par une route HTTP.

The internal reader generates Prisma Client 7.10.1 without a database
URL. It verifies the schema under the maintenance lock, then opens the
existing file with the local SQLite driver in read-only mode. It reads
only locale and time zone, returns `null` for an absent settings row,
and closes the connection. At startup, the server reuses its own lease
and retains the value internally. If the read fails it releases the
lock and remains in diagnostic mode; a missing row leaves settings
uninitialized. No database rows are written and no HTTP route exposes it.

Le client et l’adaptateur Prisma sont épinglés ensemble. pnpm autorise
uniquement le script de construction de `better-sqlite3@12.11.1` pour ce
pilote natif ; une autre version nécessite de réexaminer cette exception.
Les scripts d’installation bloqués le restent. / The Prisma client and
adapter versions match. The native driver's install exception is pinned to
`better-sqlite3@12.11.1`; reassess it before changing the version.
Previously blocked install scripts stay blocked.
[Prisma SQLite v7](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/sqlite).

```sh
pnpm --filter @arrpilot/database test:settings
```

## Activation WAL hors ligne / Offline WAL activation

Une opération interne peut activer WAL sur une base SQLite locale déjà
migrée. Elle vérifie d’abord le schéma sous le verrou de maintenance,
ouvre le fichier existant sans autoriser sa création et vérifie le mode
renvoyé par SQLite. Le mode persiste après fermeture ; le réappliquer
ne change pas les données. Un verrou serveur ou une connexion SQLite
qui empêche le changement produit un refus plutôt qu’une attente.
L’opération n’est appelée ni par le serveur ni par une commande publique.

An internal operation can enable WAL for an existing, migrated local
SQLite database. It verifies the schema under the maintenance lock,
opens the existing file without permitting creation, and checks the
mode that SQLite returns. The mode persists after closing; reapplying
it does not change application data. A server lease or SQLite contention
that prevents the switch fails without waiting. Server startup and public
commands do not call this operation.

Le moteur utilisé pour ce changement doit être SQLite 3.51.3 ou ultérieur.
Utiliser un système de fichiers local privé et traiter les fichiers
`-wal` et `-shm` comme des fichiers de la base. / The engine that performs
the switch must be SQLite 3.51.3 or later. Use a private local filesystem
and treat the `-wal` and `-shm` sidecars as part of the database.
[SQLite WAL](https://sqlite.org/wal.html) · [SQLite URI filenames](https://sqlite.org/uri.html).

## Transactions Prisma hors ligne / Offline Prisma transactions

Le module interne des réglages peut exécuter une transaction courte
sur une base locale existante. Il vérifie d’abord le schéma sous verrou,
puis exige que WAL soit déjà activé et que le moteur du pilote Prisma
soit compatible. Le test vérifie que les modifications intermédiaires
ne sont pas visibles depuis une autre connexion, qu’un succès valide
l’ensemble et qu’une violation de contrainte annule tout. Il n’existe
ni route d’écriture, ni initialisation ou migration automatique.

The internal settings module can run a short transaction against an
existing local database. It verifies the schema under the maintenance
lock, then requires WAL to be enabled and the Prisma driver's SQLite
engine to be supported. The test checks that another connection cannot
see interim writes, that success commits the full change, and that a
constraint violation rolls it all back. There is no write endpoint or
automatic setup or migration.
[Prisma Client transaction options](https://www.prisma.io/docs/orm/v7/reference/prisma-client-reference).

## Comptes et rôles / Accounts and roles

Une migration additive introduit les comptes et les trois définitions de
rôle intégrées (administrateur, utilisateur, observateur). Aucun compte
n’est créé au déploiement, et aucun mot de passe, jeton ou autre secret
n’est stocké par cette migration. Chaque compte futur devra avoir un état
explicite, un email normalisé unique et une référence valide à un rôle.
La normalisation complète de l’email, la gestion des permissions, le
bootstrap protégé et la protection du dernier administrateur relèvent des
lots d’authentification suivants. Il n’existe pas de route d’inscription.

An additive migration adds account storage and the three built-in role
definitions (administrator, user, observer). It creates no users and stores
no passwords or other secrets. Future accounts require an explicit state,
unique normalized email, and a valid role reference. Full email
normalization, authorization, protected bootstrap, and last-admin
protection belong to later authentication slices. There is no signup route.

Les tests appliquent la migration à une base vierge et à une copie
initialisée avec la première migration. Ils vérifient la conservation
des réglages dans la base mise à niveau et dans la sauvegarde préalable.
Les rôles ne sont pas des autorisations à ce stade. / Tests deploy to a
fresh database and upgrade a copy initialized with the first migration.
They verify that settings are preserved in both the upgraded database
and its pre-migration snapshot. Roles do not grant permissions yet.

## Sessions web / Web sessions

Une migration additive prépare le stockage privé des sessions web
([AUTH-005](specifications/02-users-and-authentication.md#auth-005)). Une ligne
référence un compte et sépare l’identifiant de gestion de l’empreinte unique
de 32 octets du futur secret. Elle conserve création, dernière activité,
échéance absolue (au plus 30 jours) et révocation. Elle ne contient pas le
secret brut et ne crée aucune session. Les contrôles d’inactivité de 24 h,
d’état du compte et de révocation seront appliqués à chaque lecture par le
service, avec les règles de connexion, MFA et cookies. Cette migration
n’autorise aucune connexion, ne pose aucun cookie et ne change pas le MCP.

An additive migration prepares private web session storage. A row is tied to
one account and separates its management ID from the unique 32-byte digest
of the future credential. It tracks creation, activity, an absolute expiry
no more than 30 days out, and revocation. No raw session credential or new
session is stored by the migration. Checking inactivity, account state and
revocation on each lookup, plus sign-in, MFA and cookies, are future work.

Le futur identifiant secret a son propre préfixe et son propre contexte
SHA-256, distincts du bootstrap. Le serveur compare les dates de la session
à une valeur d’horloge explicite : ni compte désactivé ni session révoquée ou
expirée ne sont recevables. Ces fonctions internes n’émettent ni ne
renouvellent de session réelle. / The credential uses its own format and
SHA-256 context. Internal lifetime checks reject inactive accounts and
revoked or expired sessions, and do not issue or renew a real session.

La lecture privée exige le verrou du serveur et ouvre SQLite en lecture
seule. Elle recherche l’empreinte et vérifie que le compte est actif et la
session non révoquée dans une seule lecture. Le service interne applique ses
échéances après la requête ; un résultat valide ne contient que l’identifiant
du compte et n’accorde aucun droit ni ne prolonge la session.

## Durable command provenance (no native dispatch installed)

The additive command-ledger migration creates a minimal ArrPilot journal for
explicit media command intents. It does not activate sources, supply an Arr
adapter, grant an OAuth scope, or install a Web/MCP command endpoint. The
private read-only kit still cannot download or write. The internal
`runArrCommandLedger` capability belongs to a verified startup database
lease. Future callers must authenticate the user, confirm the exact intended
action through Web/MCP, verify the approved source binding and fresh native
compatibility/duplicate evidence independently, and revalidate the live
channel write scope immediately before any external transport.

The repository rechecks active built-in administrator/user, enabled source
with matching native kind, current explicit `write` grant, and **no draft**.
Observer/read-only, disabled, foreign or revoked sources are not eligible.
Read access is limited to the creator and a currently visible source with
read/write grant; the inventory is source-specific and cursor-bounded. Rows
store only an opaque UUID for the logical operation, creator/source, exact
native media coordinates, operation/channel, normalized states/reasons,
timestamps and an optional native command ID for an acknowledged targeted
search. No raw release, GUID, URL, title, download ID, credential, token,
or result cache is persisted. Only a domain-separated digest of the one-time
internal claim ID is persisted; the raw claim ID is returned once to the
internal claimant and never appears in a public receipt.

### State and retry contract

- `reserved`: explicit local intent, **not sent**. Same UUID and exact
  intent replays the receipt, never grants another dispatch; conflicting
  same-key inputs and foreign identities cannot retarget it.
- `dispatching`: durable dispatch intent before transport. Atomic claiming
  selects one caller, and a second atomic one-time admission rechecks current
  source/grant and records the local admission timestamp. Neither proves
  that an external command was sent.
- `accepted`: a trusted adapter has acknowledged acceptance, not completion,
  transfer or file presence. A targeted search requires a positive native
  command ID, a release grab does not invent one.
- `rejected`: a trusted adapter has proven explicit refusal.
- `outcome-unknown`: ambiguous response, interrupted dispatch, or lost
  authorization; **no automatic resend**. A conflicting later observation
  requires a separate reconciliation path.
- `cancelled-before-dispatch`: a reservation never claimed for transport,
  cancelled by its owner or on restart.

Every state transition and its normalized event is committed together under
an exclusive startup lease and an immediate SQLite transaction in verified
WAL mode, with FULL synchronous durability for dispatch-intent/admission.
The unique pending-target index blocks a second unresolved command for the
same source/native item (including another actor, operation, or differently
reported parent coordinates). Acceptance remains blocking until independent terminal native evidence is
explicitly verified and recorded on the original activation. The accepted
state and original events remain unchanged; reconciliation is a separate
durable witness, not a transfer or file result. A cross-owner 24-hour cooldown
after acceptance still blocks a new targeted search even after reconciliation.
An uncertain result is not unlocked by time alone. Events remain ordered by their stable IDs, not inferred time
intervals. Read receipts explicitly say transfer/file not checked.

Startup never retries a request. Previously reserved intents are cancelled,
and unresolved dispatch intents become outcome-unknown; this recovery must
succeed before the startup lease is returned. A source revoked during
transport cannot authorize another attempt or expose its receipt; the
exact outstanding claim can only record uncertainty.

Fresh installations start with an empty journal. Migrating an existing
installation holds command writes pending future explicit reconciliation
review. Restoring any snapshot also holds commands independently of
source/grant reactivation, and quarantines both reserved and dispatching
rows as outcome-unknown because a snapshot may predate a later dispatch.
The recovery preview includes `commandsQuarantined` and
`commandWritesHeld`. An explicit local MFA administrator review may release
only the migration hold when the command journal is genuinely empty.
The current hold and absence of _any_ receipts are checked atomically with
the administrator session inside the SQLite transaction. One durable witness
stores the reviewer identity (nullable if later deleted), timestamp and
`empty-migration-journal` evidence; no session token, credential or command
is stored. A restoration remains held, even if a historical review exists;
a migration hold with any receipts remains held too. No source authorization,
native command, scheduled rule or replay is conferred by this review.

The coordinator's protocol is tested with a disposable SQLite database
and an injected fictional transport (success/refusal/timeout and replay).
No real Sonarr/Radarr command is issued, and the fixture is not a production
transport. Native command execution, live source configuration, permission
reconciliation and a user-facing historical command view remain separate
work.

### Manual batch provenance

For grouped targeted searches, each admitted singleton intent can retain
an exact confirmed batch reference, position and bounded group size. The
owner/source/reference/position key is unique; replays cannot substitute
another target or rewrite group metadata. The journal filters by that
reference without exposing other owners or inventing unattempted items.
Group dispatch is ordered and bounded, with no automatic resume or retry
of uncertain commands. Native acceptance remains distinct from transfer
or file evidence.

### Scheduled searches: disabled configuration foundation (MIS-007 / QUA-007)

A scheduled-search draft persists one exact source activation, interactive
write epoch, author, explicit missing/upgrade mode, selected native identities,
profile-revision digests, priority order, proposed next execution and limits.
The initial configuration is conservative: 1–25 explicit identities, up to 10
per run and 50 per rolling 24 hours, at least 24 hours between attempts on a
content and one scheduled execution per instance. The draft's proposed daily
(or less frequent) cadence is not a running schedule.

Draft storage is under the same verified startup lease and immediate durable
SQLite transaction as local source admission. It requires the current MFA
administrator session and exact enabled source/write grant. Read is scoped to
that owner and current activation/epoch; revocation blocks stale reads and
new submissions. Cancellation requires the current owner/session but does
not need continuing source write access. The database permits only draft or
cancelled states: there is no promotion, scheduler consent, native command,
session reuse, or dispatch path in this tranche. Restore cannot turn a draft
into an active rule and an old activation/epoch cannot authorize a new one.

A pure, non-executing eligibility preview evaluates a hypothetical separate
scheduler consent, current creator permission, bound source/epoch/version,
maintenance, ledger hold, quotas, native evidence freshness and exact target
identity. It excludes active/ambiguous queues and commands, unknown profiles,
changed profile digests, non-monitored/excluded/achieved targets and cooldown.
It is not a reservation or live authorization. The future execution path must
derive observations from verified native data, reserve atomically across
owners and rules, use distinct scheduler provenance and inspect the same
state again before any dispatch. Unknown results must never be replayed.
The local Web UI exposes an explicit disabled-draft review/save/list/cancel workflow. No MCP creation, activation or automatic execution is exposed.

### Durable scheduler admission and command provenance

The scheduler stores its own explicit consent bound to the exact immutable
draft configuration digest, creator, activation, epoch and version. The
session-backed approval and cancellation boundaries are separate from draft
saving and from the interactive targeted-search write grant. A trusted
one-cycle worker uses only an opaque run claim; it never creates or reuses
a browser session or MCP confirmation. A single active run per source is
enforced by a partial unique index. Each deterministic singleton reservation
counts toward 10 per run, the configured rule limit and the global maximum of
50 per rolling 24-hour window. The same shared command ledger and global
unresolved-target index cover Web, MCP and scheduler. The scheduler checks
its configured cooldown against admitted attempts from any actor and
reservation history before admitting any new target.

A schema migration preserves all prior manual receipts, event IDs and the
global conflict index. Scheduler receipts carry an immutable scheduler run
link and scheduler reservation/dispatch origin; the ordinary interactive
ledger parser cannot reserve, claim, admit or settle a scheduler receipt.
The existing independent, owner-scoped terminal reconciliation remains
available without resending the command. A running claim expires rather than
being replayed. Revocation, source disable, startup interruption, restoration
or ambiguous transport quarantine unfinished work and suspend the affected
rule. Temporary maintenance or source unavailability uses bounded backoff;
a completed cycle calculates the next occurrence from now and never catches
up or automatically resends uncertain results.

The internal worker's source observations use verified TLS, exact fresh
assigned profile fingerprint, Wanted membership and complete queue identities,
native search cooldown and owner-specific exclusions. It reobserves after
durable admission and before a singleton POST. If any observation changes
or is incomplete, it does not dispatch. Tests use fictional source fixtures.
The worker remains uninstalled in the running product until the separate
explicit user-facing scheduler approval and authoritative maintenance/health
provider are wired; draft creation alone still cannot activate anything.
