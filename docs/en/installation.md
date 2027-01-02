# Installation and first private test

::: warning Development candidate
There is no stable production release. The root Compose file is a production-shaped candidate configuration, not a qualified public deployment; use the separate isolated rehearsal for private testing. Do not expose the loopback setup listener or connect personal media services to a test fixture.
:::

## Prerequisites

For a checkout, use the Node version from `.node-version` and pnpm from `package.json`, a private non-root Linux directory, and a disposable database. For Docker, use the exact matched runtime/initializer images and CPU architecture.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Follow the [private first-read walkthrough](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md) to create a fresh database and an independent 32-byte installation key. The key must remain separate from the backup, readable only by the intended operator; never replace it when reopening a configured database.

## Docker rehearsal (offline)

Copy `docker/installation-rehearsal.env.example` to a new private `.env` and select both already-loaded image references from the same build. The separate rehearsal Compose does not pull images or publish ports. Render and review it using the [preflight recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/docker-installation-preflight.md), then, only on that disposable installation:

```sh
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile maintenance run --rm --no-deps --pull never first-run
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight up -d --no-deps --no-build --pull never server
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight ps
```

Offline Prisma migration may take up to five minutes. If `DATABASE_MIGRATION_TIMEOUT` appears, check host resources and stop concurrent maintenance before retrying. Do not delete the existing database: an expired migration must not publish a new partial database.

First run also sets the initial installation preferences (language `fr` or `en` and an IANA timezone). Production Compose supplies `ARRPILOT_DEFAULT_LANGUAGE` and `TZ`; the standalone initializer defaults to `en` and `UTC` when omitted. `first-run` never changes an existing database. To repair an older database missing preferences, stop the runtime and use the explicit `repair-settings` maintenance command documented in the production guide; existing preferences and accounts are preserved.

A healthy process is not proof of full application readiness. Stop it with the same project and `docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight stop server`. Do not remove the named volume.

The [GHCR candidate recipe](https://github.com/valcriss/ArrPilot/blob/main/docker/recette/README.md) describes the separate candidate packages, exact digests and evidence required for a release. Never use an unverified tag or claim it is a stable production version. HTTPS proxying and external client approval are separate qualification work.

## Prepare a secure production configuration (offline)

`node apps/server/dist/local-admin.js preflight-production` checks preparation for a future single HTTPS-edge installation without opening a port or database. Run it as the intended non-root Linux service identity, with the **internal** absolute `ARRPILOT_DATA_PATH` and `ARRPILOT_BACKUP_PATH`: separate, owned by that identity, mode `0700`. Supply each independent secret as 64 lowercase hexadecimal digits or a private `_FILE` outside both persistent directories. Never supply both a value and a file. Files must be owner-only, without symlinks or extra hard links. The check compares actual secret material without exposing it.

Use a canonical HTTPS origin (DNS name, no path or trailing slash), only the trusted edge's specific IPs/CIDRs (`ARRPILOT_TRUST_PROXY`), loopback publication and a valid host port. For a shared Docker proxy network, actual removal of the published port still needs separate verification. Never trust `true`, `*`, a whole address family or forwarding headers from an untrusted client.

Exit `0` and `configuration-and-local-access-checked` prove **neither production startup, TLS, proxy traffic nor the database**. Exit `3` indicates a blocked check. The redacted report includes no supplied values, keys or paths. See the [production-shaped deployment candidate](https://github.com/valcriss/ArrPilot/blob/main/docker/production/README.md) for the separate root configuration; do not expose it to the Internet before qualification.

The internal `assembleProductionWebRuntime` capability additionally requires an explicit `ARRPILOT_RUNTIME_MODE=production`, the verified SQLite installation, confirmed administrator MFA and the packaged Web bundle. It admits a trusted HTTPS edge, binds browser cookies to the admitted installation secret, and permits authenticated listing and creation of **disabled** instance drafts (credentials encrypted, exact live administrator session checked in the write transaction). No source is contacted or activated. Logout revokes the exact persisted session. Default startup remains the existing loopback foundation. Explicit production mode now selects this Web service and binds the internal port 8080; a bad declaration, missing lease or setup fails startup rather than falling back. The separate `docker/production/compose.web-admission.example.yml` is a qualification-only example using an exact locally loaded image and loopback host publication; do not expose it publicly. `/health/live` proves the listener is available, not readiness. MCP is disabled unless explicitly enabled with a separately approved source file; the external client and deployment are not yet qualified. `/health/ready` remains false.

An optional `ARRPILOT_SOURCE_APPROVAL_FILE` is an explicit operator approval, not browser-supplied configuration. Use the separate Web sources qualification overlay with an owner-only 0600 regular file outside the persisted data and backups, containing a version-1 source list: exact draft ID, canonical HTTPS endpoint (or explicit private HTTP read-only opt-in described below), pinned private IP and SHA-256 of its existing API key. The started service permits read-only connection testing/activation and an explicit set of bounded catalogue/diagnostics reads; connection activation/disabling changes local state only. It refuses unapproved or altered bindings and performs no upstream Arr write. Other mutations, automated jobs and external OAuth/MCP remain unqualified. Never include a real approval or key in a repository or test.

Production accepts explicit private HTTP only for an operator-approved, canonical private IP pin and source file entry with `allowPlainHttp: true`. It is read-only, never an HTTPS fallback, and the API key is transmitted without encryption on the explicitly isolated private network. Use a fixed private address, prefer HTTPS, and do not expose Arr or permit untrusted neighbors. The production-only read channel verifies the peer before releasing the key; writing remains refused. See the [candidate deployment guide](https://github.com/valcriss/ArrPilot/blob/main/docker/production/README.md).

### Qualify the transport before public exposure

The local rehearsal uses a real TLS edge with certificate verification and internal HTTP routes. Browser admission shares transport guards between loopback and HTTPS-edge modes, keeps the cookies separate and allows external navigation only to the login page. Client-supplied forwarding headers never establish identity; login and data still require account authentication and authorization.

The OAuth/MCP rehearsal uses a fictional HTTPS DNS name, a static client registration and exact callback, a real OIDC provider with PKCE and separate synthetic approval. The SDK reads the synthetic catalogue with the issued token only; revoking one source preserves the other, and ending the approving session invalidates the token. These rehearsal routes are **not mounted on default startup**. OAuth keys and state are ephemeral, there is no production or dynamic registration, real client or personal data. Persistent storage, Web authentication and consent must still be integrated, and actual proxies and installation qualified before exposing the service.

### Persistent Web session rehearsal

`startPersistentWebRehearsal` now owns a real verified SQLite database under an exclusive lease. It refuses to listen if installation is incomplete, an administrator with confirmed MFA is absent, configuration is unexpected or the hostname is not fictional. It is not mounted by default startup or by a public production configuration.

The admitted encryption material is not re-read; an independent key derived from the session secret binds Secure cookies to this installation. A separately derived HMAC domain protects consent against forged requests. A test account completes password and real TOTP, retains its session after restart, and loses access on session-key rotation or logout. Logout revokes only the authenticated session in the database.

The optional fixture connects this real Web session, explicit CSRF-protected consent and persisted SQLite grants on synthetic sources to the rehearsal OIDC provider. The SDK reads only the selected source, not every source granted to the account. Logout invalidates the token and remains effective after restart. The issuer and catalogue remain local fixtures: no personal Arr source, dynamic registration or production OAuth-state persistence. Native image qualification and actual proxy startup remain necessary.

### Durable OAuth state (explicit rehearsal)

The rehearsal database supports OAuth provider state under the exclusive startup lease. Identifiers are HMAC-indexed for the exact issuer; payloads and signing keys are encrypted and authenticated, with no reusable token stored in clear text. Expiry, atomic code consumption, capacity bounds and grant revocation are checked in SQLite. Recovery clears this state and its key binding; changing the origin or keys refuses to reopen the previous state.

The OIDC provider only receives this capability through the explicit fictional-fixture flag. State storage alone is not consent: without the second explicit option, the in-memory approval policy cannot reauthorize a bearer after restart.

The second fictional-fixture option, `persistReadConsent: true`, requires `persistOAuthState: true`. It persists **read-only** consent for the exact client/issuer, persisted Web session and individually selected sources. Restart preserves the grant only while that session and its current rights remain valid. Another approval does not expand an existing grant; removing and regranting a source cannot revive its previous authorization, while the other approved sources remain available. Role, activation or connection changes and logout of the exact session invalidate the affected access. Recovery clears consent. Reusable OAuth identifiers are not stored in clear text.

This rehearsal is deliberately restricted to fictional DNS, two synthetic sources, one session and short lifetimes; it does not qualify dynamic registration, actual refresh-token rotation/revocation, real clients or public startup. Do not edit secrets or SQLite data to circumvent failed admission.

### Refresh-token rotation (explicit rehearsal)

The third flag, `exerciseRefreshRotation: true`, requires both fictional persistence capabilities. It enables a static client registration and short rehearsal lifetimes, not production lifetimes or dynamic registration. Code exchange and refresh re-read exact consent, session and source rights. A refresh token is consumed atomically and replaced. Replay fences the affected family; a durable revocation barrier also rejects late issuance after a concurrent replay. The HTTPS rehearsal also submits two refresh requests concurrently with the same token: at most one response can succeed, no token in that family is usable after both responses, and the other family remains independent, including after restart. A revocation conflict returns `invalid_grant`, distinct from a storage outage. Exhausting the bounded barrier puts the provider on hold rather than permitting an unrecorded revocation. Recovery clears this state and does not reactivate an old token. Security-notification UI, CIMD, production lifetimes and real-client trials remain separate.

### Dynamic client registration (explicit rehearsal)

The fourth flag, `exerciseDynamicRegistration: true`, also requires the refresh rehearsal. It makes the OIDC provider's actual DCR available on the fictional HTTPS origin, exclusively through the admitted proxy peer and loopback. The fictional HTTPS callback is configured exactly. Only public authorization-code/refresh clients, PKCE S256, one exact redirect URI and the read scope are admitted; network metadata fields, secrets, caller-selected client IDs and alternate authentication methods are refused before any resolution. The generated identifier is not evidence that the client is Claude or ChatGPT.

JSON bodies are limited to 4 KiB, at most eight registration attempts per minute per process, with a durable limit of 32 immutable clients and a 600-second lifetime. No registration-management API or token. Each registered client has its own persistent consent HMAC domain, session and source checks remain independent. Tokens are bound to one client; replay and logout cannot transfer that permission. This DCR rehearsal does not qualify actual client metadata or callbacks, production lifetimes, or public deployment.

### CIMD discovery (explicit rehearsal)

The synthetic `clientMetadataFixture` capability requires the admitted dynamic registration and rotation features. It configures exactly one HTTPS document under a fictional DNS name, its rehearsal trust certificate, and a callback on that origin. The OIDC provider advertises the CIMD draft implemented by the library; its fetch function is replaced with a transport that connects only to loopback, validates TLS name and CA, limits the deadline to 2.5 seconds and the document to 4 KiB, never follows redirects, and forwards no identifying headers. JSON is validated before reaching the provider: exact URL identifier, exact callback and read grant, no secrets, secondary URLs or remote keys. Concurrent requests for the same document share one bounded retrieval; individual responses are reconstructed.

Consent displays the exact client URI and binds it to its database HMAC domain, with the same session and source checks as DCR. Document authority is rechecked on access and results are checked after reading; concurrent consent checks are serialized through a bounded fail-closed lease queue. A metadata-document client and a separate DCR client can coexist without sharing rights or refresh families. This rehearsal does not qualify public DNS resolution or actual client metadata and must not be used as a production transport.

### Actual client interoperability (preparation, not enabled)

The [OpenAI authentication guide](https://developers.openai.com/plugins/build/auth) specifies the stable CIMD identifier `https://chatgpt.com/oauth/client.json` and stable callback `https://chatgpt.com/connector_platform_oauth_redirect` when RFC 9207 issuer identification is actually satisfied. Authorization responses need the exact issuer, including redirectable errors. A caller-supplied name is not proof of ChatGPT's identity. ChatGPT publishes a list of supported client authentication methods; select `none` only when explicitly advertised and locally admitted. A legacy `private_key_jwt` preference does not authorize an arbitrary secondary key URL or network-policy bypass. Other URIs shown for a connector configuration are not interchangeable.

The [Claude remote connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) describes CIMD, DCR and manual registration, including the `https://claude.ai/api/mcp/auth_callback` callback for a manually configured client and the need for refresh tokens. Do not infer an unverified Claude CIMD URL. These references define interoperability requirements for qualification; the rehearsal above uses fictional names exclusively. Public access and real clients have not yet been qualified.

### Explicit production-shaped OAuth/MCP read qualification

The separate `compose.web-mcp.example.yml` overlay enables `ARRPILOT_PRODUCTION_MCP=1` only with an admitted installation and an operator-owned private source approval file. It is not a public release. The provider requires `library:read` and admits explicitly consented `calendar:read`, `statistics:read`, `downloads:read` and `history:read`. Existing library-only grants cannot gain scopes through refresh; optional catalogue fields and tools require their exact scopes. Explicit `health:read` and `diagnostics:read` additionally admit pinned stored observations only. Separately requested and consented `preferences:read` exposes read-only own/shared lists, watch status, tastes and personal item preferences within the approved sources, without writes. Read access also includes quality goals, schedule and notification settings, stored internal notifications and bounded group previews; it never creates, evaluates, schedules or marks a notice read. Known Radarr collections require `library:read`. Separately consented `media:search` admits only user-requested metadata lookups (Arr may contact its metadata provider) and exact consultative addition preparation, not addition, monitoring or downloads. Separately consented `supervision:read` exposes own command receipts, scheduled rules and maintenance windows of approved sources; accepted receipts do not prove transfer or disk presence, and no dispatch, retry or mutation is available. Separately consented `quality:read` admits native profile and declared compliance analysis plus wanted missing/cutoff pages. Queue triage additionally requires `downloads:read`. No targeted-search preparation or profile mutation. Native download and media diagnostics require both `downloads:read` and `history:read`; observing native state of an own command receipt additionally requires `supervision:read`. These reads require current source activation, do not reconcile or retry, and do not prove transfer or disk presence. The grouped calendar (one or two sources with an optional MCP App) requires `calendar:read`; watch-filtered and personal-list calendars additionally require `preferences:read`. Monitoring summaries require `supervision:read`, and advisory recommendations additionally require `preferences:read`. These views do not perform searches, writes, or infer broadcast/physical file availability. Optional `ARRPILOT_PRODUCTION_OBSERVATIONS=1` collects source health, download and library trend observations; default disabled; it never runs interactive release searches or writes. Explicitly consented `releases:search` supports only user-requested native observations and cached comparisons; write and grab authority remain unadmitted. It selects actual current source bindings after browser password/MFA consent, and retains independent user/client grants. The access token lasts 15 minutes; the refresh family has a rolling 90-day deadline extended only after verified refresh rotation. Ordinary reads never renew grants. Explicit logout, account/security changes, source binding changes, replay and user revocation remove the affected authority; passive Web session expiry alone does not grow or renew an OAuth grant. A restored backup purges all OAuth credentials and grants. Replay revocation records a private account security event, not an external notification. Client identifiers and grant/token state are protected in the durable store; API keys never leave ArrPilot.

ChatGPT's one exact CIMD URI uses pinned, conservatively vetted public IPv4 DNS answers and direct TLS (2.5 seconds and 4 KiB, no redirects or secondary URLs). Immutable dynamic registrations use exact admitted callback URIs and are labelled registered clients, not assumed to be Claude or ChatGPT. An optional manual client requires both exact configured values. A production-shaped local test verifies real PKCE, persisted MFA, consent, opaque MCP initialization and refresh replay without contacting an actual vendor or private Arr service. The real client and container/proxy rollout remain separate evidence requirements.

Next: [administrator setup](/administration).

### PWA installation and offline mode

The production HTTPS route supplies a local manifest and icons. Login and dashboard register a network-only service worker for supported browsers. On network failure, only exact / and /login navigations can return a static offline page. No authenticated content, API payload, token, cookie or OAuth/MCP request is cached or replayed. Other paths remain unavailable. Real iOS/Android installation and browser acceptance remain to be qualified.

An optional explicit `releases:search` grant allows user-requested native interactive release lookups through one approved source and cached read-only comparison. It is not a grant to add, grab, download or change monitoring.

### Native Web addition qualification opt-in

The separate experimental `ARRPILOT_PRODUCTION_NATIVE_ADDITIONS=1` option (default **0**) in the source overlay is limited to Web qualification against explicitly pinned HTTPS sources. It adds no MCP write scopes. An administrator must approve addition on each instance from a recent MFA sign-in; custom roles require `library:read`, `media:search` and `media:add` or `series:add`, source write access and a separate native approval. Live MFA session and authority are checked before each effect. Singleton Radarr 7.0.3.10918 additions and **unmonitored-only** Sonarr 4.0.20.3014 additions are qualified within these limits; confirmation is separate from preview. Do not enable on a user instance for automated tests. Other writes, batches and release searches remain unavailable.

**Native Web monitoring (explicit qualification).** `ARRPILOT_PRODUCTION_NATIVE_MONITORING=1` is independent of native addition, disabled by default, and requires the mounted source approval file. Only exact Web monitoring requests for one movie or episode on pinned HTTPS versions are admitted after a distinct native source grant and MFA proof. No other native operation family or MCP write scope is enabled.
