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

## Test sources

Create Sonarr and Radarr drafts independently. Save the private HTTPS address and key in each draft, not in chat or logs. Stop the listener and create the exact private approval file described in the [private source recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md). The actual key is not included in that file; the fingerprint, pinned address and URL must match. If using a test CA, configure its public certificate and keep TLS verification enabled.

Restart the source setup command using the approved file. Read only the explicitly approved source. An empty catalogue is a valid result, different from access denied or unavailable. Check the [compatibility matrix](https://github.com/valcriss/ArrPilot/blob/main/docs/arr-compatibility.md).

## Roles and maintenance

Grant only needed source access; Web and MCP revalidate current permissions independently. Revoke when access is no longer needed. Keep automated search, polling and external notifications off until configured in a test scope. Do not infer consent to write from a read grant.

For backups and restoration use the [local Docker operator and recovery recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/local-docker.md). Keep encryption keys separately. An archive restoration requires access/session quarantine and revalidation of sources; it is not permission to resume old automation.

Next: [user guide](/user-guide).
