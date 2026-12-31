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
