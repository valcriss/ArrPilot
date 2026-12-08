# Security policy

No stable version is available yet. Do not expose a development build to the internet or use production Arr credentials for development.

Use the repository's [private vulnerability reporting page](https://github.com/valcriss/ArrPilot/security/advisories/new) when available. If it is unavailable, contact the maintainer privately to request a secure reporting channel. Do not open a public issue or post secrets, tokens, private URLs or personal data in a report.

Include affected version or commit, component, potential impact and enough information for maintainers to investigate safely. Test only with authorization and isolated instances. See the [security requirements](docs/specifications/17-security.md).

## Local first-run bootstrap

The first-run service is internal. The normal application listener, production
proxy and MCP must not expose it. The dedicated setup listener
must be explicitly started on a concrete loopback interface and must not be
published, proxied or shared with the main application. A connection from a
local proxy is not proof of direct browser access. The Docker onboarding path
must demonstrate that this separation holds; do not make a local bootstrap
endpoint reachable through a container's public application listener.

Before reading credentials, setup POSTs must match the dedicated listener's
socket and exact Host and Origin. Duplicate or unsolicited forwarding metadata
are refused. This check is not authentication: the one-time token and atomic
creation still apply. The setup transport has its own budget of five admitted requests in a rolling
30-second window before reading a body. This protects local setup work, not
login or the regular application, and is not a substitute for the token.
The internal session checks the existing token expiry under the database startup
lease before binding. It never renews the token and closes no later than that
expiry or 15 minutes after opening, whichever is earlier. It also stops after
the first successful creation, after sending the response, or when explicitly
closed. Shutdown stops new work and releases the lease after in-flight database
operations have settled. Only integration tests and the explicit interactive
`bootstrap-serve` development command start this session. The command prints
only a loopback origin and takes no credentials from arguments. The page on
that listener is a read-only navigation with the same direct-socket and Host
checks, independent of POST admission. It uses no external assets, permits
only its exact script and style through CSP, blocks framing and native form
submission, and sends credentials in a same-origin POST body only. There is no
production activation.
