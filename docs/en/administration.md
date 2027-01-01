# Administrator setup and source grants

Use a private terminal without output recording or redirection. For the checkout recipe with a fresh migrated database and an installation key:

```sh
node apps/server/dist/local-admin.js bootstrap-token
node apps/server/dist/local-admin.js bootstrap-terminal
node apps/server/dist/local-admin.js totp-terminal
unset ARRPILOT_PRIVATE_ARR_APPROVAL_FILE
node apps/server/dist/local-admin.js source-setup-serve
```

The token is one-time and expires. Enter the token, email and password only at the prompts. Enroll the authenticator, then use a new TOTP code on the local setup page printed by the command. Do not publish or proxy that listener.

## Local administrator authenticator replacement

For an **existing active administrator with a confirmed TOTP factor**, stop the runtime and use a private interactive terminal with the existing database and the same private encryption key file. The command `node apps/server/dist/local-admin.js totp-rotate-terminal` requests the email, current password and explicit confirmation, then displays one setup URI and asks for a code from the new authenticator.

The old factor stays confirmed until the new code is accepted. Cancellation or rejection before commit does not replace the factor or revoke access. Success atomically replaces the factor and revokes that account's Web sessions and OAuth grants; account records and instance grants remain unchanged. The confirmation code is consumed: use a fresh code on the next sign-in. If the operation is interrupted ambiguously, verify the state before retrying. This path is not available via Web or MCP, does not disable MFA, and cannot recover a lost password or encryption key. Do not record the URI, password or codes. The personal security history records enrollment of the newly confirmed factor.

## Local account creation and deactivation

With an existing installation stopped, use `node apps/server/dist/local-admin.js account-create-terminal` or `node apps/server/dist/local-admin.js account-disable-terminal` in a private terminal with the existing installation key. The active administrator must prove both the current password and a fresh TOTP code; the proof is consumed with the atomic account transition. There is no public registration or MCP account-management route.

For creation, explicitly choose administrator, user or observer. The recipient should enter their own password and enroll their own authenticator privately: this local creation path requires confirmed TOTP. Creation commits only after the new code is proven, with no implicit role or source grants. Grants are assigned separately. Deactivation cannot target the administering account itself and guards the last active administrator; target sessions and OAuth grants are invalidated, stored source rights confer no access to an inactive account. Both operations record a durable actor ID, target ID, role and timestamp without email or secrets. Remote invitations and MFA policy are separate paths. Account deletion is not implemented by this command.

### Change my password from the Web

A signed-in account holder can change their own password in the security panel. They enter the current password, a new password (12–128 characters), its confirmation and, if a factor is enrolled, a fresh TOTP code. A policy-admitted account without a factor proves its current password. The change is atomic: consume the code, replace the Argon2id hash, revoke the account's Web sessions and MCP grants, and invalidate affected recovery codes and reset links. The TOTP factor, roles, Arr permissions and other accounts are unchanged. A personal “Password changed” event is recorded without logging authentication material. Success signs the holder out, requiring normal sign-in. Requests are limited by IP and identity and require an admitted HTTPS origin. If interrupted ambiguously, check whether the new password works before retrying.

### My Web sessions

The “My Web sessions” panel on the overview lists the signed-in account's active sessions, showing creation, last recorded activity and expiry in pages of 30. The current session is identified first. Revoking one or all sessions requires confirmation. Global revocation also invalidates old unrevoked sessions without affecting other accounts or MCP grants. Revoking the current session signs the user out and expires the cookies. Session identifiers are opaque; no token, digest, email or IP address is returned or displayed. Every operation requires the account holder's live session and the same HTTPS origin checks as sign-in. A standard session expires no later than 24 hours after sign-in. Choosing “Stay signed in” with the password proof raises the absolute limit to at most 30 days, without bypassing the second factor. Extended sessions still expire after 24 hours without recorded activity. Only actual foreground Web interactions update last activity on the server (at most once per minute); background polling, assets and health checks never prolong sessions. The absolute expiry is never moved.

### Single-use recovery codes

With the installation stopped, `node apps/server/dist/local-admin.js recovery-codes-terminal` lets the holder of a confirmed account generate ten recovery codes for their own account. The current password and TOTP are required, followed by explicit confirmation. Previous codes become invalid; the random new codes are shown once and stored only as digests. Keep them securely, never in arguments, logs or shared files. At production Web sign-in, enter the password and choose “Use a recovery code” instead of TOTP: one code is consumed atomically with a normal session, without changing or disabling TOTP. TOTP and recovery-code attempts share the same limit. Role, password or factor changes, account deactivation and restoration invalidate affected codes. On the production Web security page, the account holder can view only the count of usable recovery codes and generate ten new codes with the current password, fresh TOTP and explicit replacement confirmation. The old set is invalidated atomically; the new codes are displayed once, without a URL or browser storage. Save them securely before hiding the display. If a response is interrupted, check the remaining count and regenerate with a fresh TOTP: the old codes may already be invalid. The operation does not change rights, sessions or the TOTP factor.

From the production Web security page over HTTPS, an account holder can enroll a WebAuthn passkey (built-in authenticator or compatible hardware key) after proof of the current password and fresh TOTP. At sign-in, a passkey can replace TOTP after password proof: user verification on the authenticator, a single-use challenge and the exact installation origin are required. TOTP remains active; private passkey key material stays with the authenticator. The owner-only list exposes management details only. Revocation also requires current password and fresh TOTP. Enrollment and revocation sign out that account, revoke its MCP grants and invalidate its recovery codes/reset links; other accounts are unchanged. Restoration invalidates archived passkeys to prevent resurrecting an old authenticator. Real hardware qualification remains outstanding.

### Two-factor authentication policy

By default administrators must use MFA, while an unenrolled user or observer may explicitly choose password-only sign-in. In Instances settings, an administrator with strong MFA can choose required for everyone, administrators (default), or optional by proving their current password and fresh TOTP. Optional never bypasses an enrolled factor. The last administrator with confirmed TOTP must retain it, and sensitive operations still require strong assurance. Tightening policy immediately invalidates incompatible sessions and OAuth grants without altering other accounts. An account newly required to enroll MFA proves its password, enrolls a first authenticator in a two-minute ceremony without obtaining a session, and then signs in normally. An eligible owner may also enroll their first factor from the security panel. Removing all factors requires fresh password and TOTP and explicit confirmation; policy and the last confirmed administrator cannot be violated. The affected account’s passkeys, recovery codes, sessions and grants are invalidated. Setup URIs and codes remain private and are never logged.

### Password reset by link

With the installation stopped, an active administrator can issue a reset using `node apps/server/dist/local-admin.js password-reset-issue-terminal`, proving their password and TOTP. Privately share `https://<host>/password-reset#<token>` with the account holder (random token shown once, hashed at rest, expires in 30 minutes). The holder keeps their existing authenticator and enters a fresh code with their new password. A genuinely unenrolled account may leave the code blank; the link is bound to the exact account credential, role and policy revision and never creates a session. Consumption is atomic: old sessions and OAuth grants are revoked, while Arr rights and MFA remain unchanged. No login session is created; normal sign-in is required. At most three issuances and three attempts per account per hour, with failure limits by IP and token; no public email lookup or SMTP issuance. `password-reset-cancel-terminal` cancels a link; restoration, account deactivation and credential or MFA changes invalidate affected links.

### Local single-use invitations

With the installation stopped, an active administrator can issue an invitation using `node apps/server/dist/local-admin.js invitation-issue-terminal` in a private host terminal, proving their password and current TOTP. The issuer fixes the identity and built-in role. The random token is shown once, stored only as a digest, and expires after 48 hours. Reissuing replaces the previous token; `invitation-cancel-terminal` cancels it. The recipient uses `invitation-accept-terminal` with the existing installation key, enters the token and privately chooses their password and authenticator. No account or source grant is created before proof of the new TOTP. Success consumes the invitation atomically with account creation and audit. Issue, replacement, cancellation and redemption record durable invitation ID, actor, role and timestamp without an email address or token. A disabled or demoted issuer, changed issuer credential or replaced issuer MFA invalidates the token. Restoration invalidates every pending invitation in the archive, including tokens revoked or consumed after the snapshot; the preview reports their count and historical audit events are retained. Never put the token in command arguments or logs; transmit it securely only to the intended recipient. An administrator can also privately share the installation's HTTPS link in the form `https://<host>/invitation#<token>` (keep the token in the fragment after `#`, never a query or path). The Web flow uses the fixed invited identity and role; the recipient chooses their password and enrolls a TOTP authenticator within a private two-minute attempt, or explicitly chooses no factor only when the current policy permits it for that role. No login session is created: normal sign-in is still required. SMTP delivery and public registration are not provided.

### Read-only account directory

In the Web Instances section, the account directory appears only for an active administrator session with confirmed MFA. It shows normalized identities, roles, active/disabled accounts and second-factor status in pages of 50, without hashes, internal IDs, tokens, secrets or source grants. Non-administrator and revoked sessions receive no rows. Creation and deactivation remain private terminal operations, with no MCP route or public registration.

## Local password recovery

With the installation stopped, an active account holder with a built-in role (administrator, user, observer) can replace their own password using `node apps/server/dist/local-admin.js password-reset-terminal` in a private host terminal with the existing installation key and their already-confirmed authenticator. A fresh TOTP code and explicit confirmation are required; the local proof expires after two minutes. The existing Argon2id profile hashes the new password. Success consumes the code, revokes the account's Web sessions and OAuth grants, and records a personal security event. The confirmed factor, roles, and source permissions remain unchanged, as do other accounts. Use a fresh code on the next sign-in. This cannot recover a lost authenticator or installation key, activate a disabled account, issue a remote reset link, or provide Web/MCP account administration. Verify state after an ambiguous interruption. Never place passwords or codes in command arguments or logs.

## Test sources

Create Sonarr and Radarr drafts independently. Save the private HTTPS address and key in each draft, not in chat or logs. Stop the listener and create the exact private approval file described in the [private source recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md). The actual key is not included in that file; the fingerprint, pinned address and URL must match. If using a test CA, configure its public certificate and keep TLS verification enabled.

Restart the source setup command using the approved file. Read only the explicitly approved source. An empty catalogue is a valid result, different from access denied or unavailable. Check the [compatibility matrix](https://github.com/valcriss/ArrPilot/blob/main/docs/arr-compatibility.md).

## Roles and maintenance

Grant only needed source access; Web and MCP revalidate current permissions independently. Revoke when access is no longer needed. Keep automated search, polling and external notifications off until configured in a test scope. Do not infer consent to write from a read grant.

For backups and restoration use the [local Docker operator and recovery recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/local-docker.md). Keep encryption keys separately. An archive restoration requires access/session quarantine and revalidation of sources; it is not permission to resume old automation.

## Periodic repository checks

The **CI** workflow is also scheduled for Sundays at 03:41 UTC: the same required PR checks, existing Playwright suite, benchmarks, documentation links and isolated native recovery. **Arr compatibility** is scheduled for Sundays at 03:17 UTC using pinned official binaries and synthetic data. Only older runs of the same PR can be cancelled automatically; main, manual and candidate publication runs remain independent.

**Published image review** is scheduled daily at 02:23 UTC. It inventories official published GitHub releases with exact numeric versions, resolves both Linux platforms and anonymously scans each unique digest with pinned Trivy. The report distinguishes no release, incomplete analysis, no high/critical findings and review required. An incomplete analysis fails; findings appear in the summary and artifact retained for 30 days. Candidate tags, orphan tags without a published GitHub release and personal installation images are not inventoried.

**Weekly upstream review** is scheduled for Sundays at 04:53 UTC: pnpm’s outdated npm dependency report and a document-only comparison of selected OpenAPI reads against official stable Sonarr/Radarr releases. Neither the lockfile nor native versions are changed; a difference requires review and does not establish binary incompatibility. Reports are retained for 30 and 90 days without automatically creating issues. None of these periodic paths publishes a tag, image or release.

Next: [user guide](/user-guide).
