# Security policy

No stable version is available yet. Do not expose a development build to the internet or use production Arr credentials for development.

Use the repository's [private vulnerability reporting page](https://github.com/valcriss/ArrPilot/security/advisories/new) when available. If it is unavailable, contact the maintainer privately to request a secure reporting channel. Do not open a public issue or post secrets, tokens, private URLs or personal data in a report.

Include affected version or commit, component, potential impact and enough information for maintainers to investigate safely. Test only with authorization and isolated instances. See the [security requirements](docs/specifications/17-security.md).

## Local first-run bootstrap (planned transport)

The first-run service is internal. The normal application listener, production
proxy and MCP must not expose it. The dedicated setup listener, when implemented,
must be explicitly started on a concrete loopback interface and must not be
published, proxied or shared with the main application. A connection from a
local proxy is not proof of direct browser access. The Docker onboarding path
must demonstrate that this separation holds; do not make a local bootstrap
endpoint reachable through a container's public application listener.

Before reading credentials, setup POSTs must match the dedicated listener's
socket and exact Host and Origin. Duplicate or unsolicited forwarding metadata
are refused. This check is not authentication: the one-time token and atomic
creation still apply. Request size and admission limits, confidential
responses, and tests over the actual network boundary are required before
mounting the endpoint.
