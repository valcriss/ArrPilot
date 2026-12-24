# Persistent monitoring rules — candidate safety contract

Refs P9-01 / #46, MON-004, MON-005, AC-06-02. **Internal foundation only**:
no Web/MCP creation route, scheduler worker, automatic monitoring change or
background native key access is enabled by this tranche. The earlier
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
identity are rejected. Recording does not dispatch; only a future qualified
worker may claim a due rule. Owner read/cancel uses his current MFA-bound
session, but cancellation requires no continuing native write grant and
does not implicitly restore state. Audit events distinguish actor/system.
Restoration invalidates scheduled rules, preview counts them and the restored
database verifier rejects any remaining scheduled automation. No passwords,
sessions, OAuth tokens, API keys, native path values or file contents are
persisted in an automation rule.

## Required before exposing any creation or starting a worker

1. **One-use interactive proof.** Web and MCP review must use the exact
   current MFA-bound source-scoped grant, read full native context via pinned
   TLS, and re-read the authority/fence before/after. An ephemeral review
   belongs to actor, source, session, capability and channel. Confirmation
   consumes the exact review once and rechecks the digest/context before
   registration. A recommendation or existing interactive permission alone
   is not approval for unattended execution. Profile-cutoff must remain
   unavailable until the verified native quality/profile observation is wired.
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

This foundation deliberately does not claim MON-004 fully complete. The
automatic execution stage is the remaining security-critical work.
