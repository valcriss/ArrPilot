# Persistent monitoring rules — candidate safety contract

Refs P9-01 / #46, MON-004, MON-005, AC-06-02. **Isolated opt-in candidate**: the separate worker and Web/MCP rule workflow
are disabled by default; qualification on pinned disposable native binaries
and all required checks must pass before integration. The earlier
monitoring_rule_intents records are offline recovery/review records; they do
not become scheduled executable rules through migration.

## Bounded first scopes

- Radarr: one already-registered film, exact native ID and TMDB, existing
  independently approved movie-monitoring grant.
- Sonarr: one already-registered series, exact native ID and TVDB, existing
  independently approved global-series monitoring-policy grant. Existing
  season/episode/future flags and series configuration are not modified by
  this rule. S00 condition positions must be explicitly opted in.
- Absolute UTC start; one-shot action, restore at explicit UTC time,
  restore after a duration measured from **observed start**, or restore on an
  exact file-presence/profile-cutoff condition. Sonarr condition positions
  are explicit, bounded to 20, and must remain present in verified evidence.
  Date/condition windows use integer UTC and a simulated clock in tests.
  A past restoration deadline must not cause a stale start.
- Native source version and activation, grant epoch, source revision,
  immutable media identity, configured monitoring flag and full stable
  configuration are fixed at review. File presence/file IDs are allowed to
  change when assessing conditions; profile-cutoff requires an independently
  bound profile revision and exact file evidence, not a guessed boolean.
  The condition projects no actionable change until positively satisfied.
- The pure planner produces deterministic start/restore IDs, not native
  commands. It compares a ledger-wide decision fence across all actors and
  matching native/external identities. Old unresolved decisions block a
  review. Later decisions (including refused decisions or decisions that
  restore flags) must suspend the rule, rather than silently overwrite them.
  A rule with the target already in the requested initial action state does
  not create an executable plan.

## Implemented durable foundation

An explicit confirmed, current MFA actor can register an exact canonical
reviewed rule **through the internal startup lease seam only**, within the
120-second review window. The immutable review digest, exact source-specific
authorization, grant epoch, gate and cross-ledger decision fence are rechecked
under a single SQLite write transaction. Duplicate active rules for either
identity are rejected. Recording does not dispatch; only the explicitly enabled worker may claim a due rule. Owner read/cancel uses his current MFA-bound
session, but cancellation requires no continuing native write grant and
does not implicitly restore state. Audit events distinguish actor/system.
Restoration invalidates scheduled rules, preview counts them and the restored
database verifier rejects any remaining scheduled automation. No passwords,
sessions, OAuth tokens, API keys, native path values or file contents are
persisted in an automation rule.

## Implemented trust boundaries and qualification checklist

1. **One-use interactive proof.** Web and MCP review must use the exact
   current MFA-bound source-scoped grant, read full native context via pinned
   TLS, and re-read the authority/fence before/after. An ephemeral review
   belongs to actor, source, session, capability and channel. Confirmation
   consumes the exact review once and rechecks the digest/context before
   registration. A recommendation or existing interactive permission alone
   is not approval for unattended execution. The configured quality cutoff uses a separately qualified native profile/file reader. It never substitutes the effective floor, resolution or a custom-format score. The observed selected profile revision, exact file pointer and complete target are checked before and after the observation.
2. **Durable rule claim.** The common SQLite scheduler must atomically claim
   one exact due start/restore under an immutable persisted approval and a
   bounded run identity, with creator, current active role/MFA factor, active
   source, relevant grant, activation, epoch, revision, global gate, maintenance
   and quotas revalidated. Normal reads can continue using current sessions;
   unattended execution must **never fabricate a web session or store/reuse
   an OAuth access token**. A dedicated rule-claim-bound native key seam
   obtains a key only after verifying the pinned channel and exact capability.
3. **Atomic admission with monitoring ledger.** A scheduler-origin child
   reservation must lock against existing interactive movie/series/season/
   episode decisions by exact source and either native/external identity.
   For restore, exclude only the exact own observed start receipt from the
   original decision fence and require that this receipt is bound to the
   same approved rule. Any unrelated later decision, including one refused
   or timestamp-tied, stops the rule. Claim and dispatch admission verify
   the same durable proof. Interactive web/mcp channel is the approval
   origin, not a claim that the scheduled dispatch was interactive; audit
   must explicitly link the scheduler rule/child and origin. Do not route a
   background task through an interactive-only ledger using invented credentials.
4. **Outcome and restart.** Before dispatch read full fresh evidence and
   require exact config/expected flag. After one native request, independent
   read must establish matching outcome before advancing to restore. Lost
   acknowledgement, crash at admission, or invalidated grant leave durable
   uncertain state and **no retry**. GET-only reconciliation is separate.
   Even if desired flags are found, do not claim causation. Restore uses the
   same exact checks and may suspend; an earlier native acknowledgement is
   never evidence of observed start. A cancelled rule never starts or
   restores implicitly. Restored archive schedules are suspended and need
   a new review/confirmation.
5. **Scheduling and visibility.** Reuse the common bounded SQLite scheduler
   loop; due dates checked every minute, condition next-check times at least
   15 minutes by default, configurable. Backoff on maintenance/availability
   without catch-up bursts; suspend grant/source/context conflicts explicitly.
   Owner-scoped status/history, pause/resume with new review, audit, tests
   for simulated time and restart, Web/MCP and pinned real synthetic native
   proof before exposing any runtime operation.

## Private local activation and operator use

The optional setting `ARRPILOT_MONITORING_AUTOMATION=1` is separate from
`ARRPILOT_SCHEDULED_SEARCH` and requires explicit active sources and the
private pinned source approval file. The same process holds the SQLite lease
and runs one bounded cycle per minute. The default is off. No enabled worker
is implied by a saved schedule, and no existing rule is silently reapproved
after lost outcome, source/grant changes or restoration.

In the Web active-source panel choose an existing exact movie/series, its two
IDs, a UTC-converted local date, the desired flag and restoration policy.
Review the original and desired flag, time and condition before confirming.
A confirmed record is not a native execution receipt. The list shows
scheduler-origin runs and any native receipt IDs; pause/cancel prevent future
work without implicitly restoring the flag. A future rule, or a rule paused
by its owner before any scheduler attempt, can be revised with a new review.
The old record stays active (or paused) until exact confirmation; the
transaction cancels it, registers the new immutable rule and links the two
receipts. A worker claim, even a deferred check, a changed source binding,
an expired start or a conflicting change blocks replacement. Started rules
cannot be revised or automatically restored: a new decision requires the
existing cancellation and exact review flow. Existing rules remain readable
when the worker is off.

MCP tool `manage_persistent_monitoring_rule` requires exactly
`library:read movie:monitor` or `library:read series:policy`, depending on the
target, and the same exact source-bound consent. The confirm operation must
include the original proof and rule ID and `confirmedByUser: true` only after
the user approves unattended execution. For a revision, include
`replacesRuleId` in prepare, show the prior schedule and proposed schedule, and
send that same prior ID with the new proof and new rule ID at confirmation.
The old receipt exposes `supersededBy`, and the new receipt `supersedes`.
No change is made by reviewing or discarding a revision. It does not store or reuse an OAuth
token. The configured profile quality cutoff is distinct from the effective quality floor and custom-format targets. Other axes remain outside this rule condition. Shared or ambiguous file pointers are unknown; a missing file is not qualified. The selected profile revision is bound to the reviewed context; later profile edits suspend rather than reinterpret the rule. This does not claim all MON-004/005 variants are complete.

Qualification: real local TLS + real SQLite start/restore and lost-response
recovery, independent native acceptance and GET, no-session background worker,
cross-ledger conflicts, restart quarantine, owner list/pause/cancel. The
pinned Radarr/Sonarr binary proof is included in compatibility CI and must be
verified at the exact candidate HEAD before use.
