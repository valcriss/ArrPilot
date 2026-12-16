# ArrPilot

Open-source, self-hosted MCP server and web interface for Sonarr and Radarr. Planned official clients: Claude and ChatGPT.

**Development status:** the [local demo](docs/local-demo.md) supports two-factor
sign-in, simulated Sonarr/Radarr catalogues and read-only MCP using the same
source permissions as the Web interface. The demo binds to loopback only.
It does not activate or connect to live Arr instances. There is no production
release or public MCP endpoint.

- [Lire en français](LIRE_MOI.md)
- [Functional and technical specifications](docs/specifications/index.md)
- [Development backlog](BACKLOG.md)
- [GitHub issues](https://github.com/valcriss/ArrPilot/issues)

## Developer quick start

Install the Node.js version in `.node-version` and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:coverage
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
pnpm dev
```

With the local server running, `http://127.0.0.1:3000/health/live` returns 200. `/health/ready` intentionally returns 503 until startup dependencies are implemented. The checks do not require real media servers or secrets.

The [local Docker smoke test](docs/local-docker.md) checks the non-root server
image without publishing a port or connecting to any Arr instance.

The [Docker installation rehearsal](docs/docker-installation-preflight.md)
uses the root Compose file with preloaded images. It does not publish an
address or configure a production instance.

For a checkout-based first read rather than the simulated demo, see the
[private local Sonarr/Radarr walkthrough](docs/local-private-read.md).

## Try the local demo

The [combined Sonarr and Radarr walkthrough in French](docs/local-demo.md#rejouer-le-parcours-sonarr-et-radarr-ensemble)
shows how to go from the local library to missing episodes and paged synthetic
film candidates, then see what changes during a simulated outage. No real
instances or downloads are involved.

Use `node apps/server/test/local-demo-harness.mjs --draft-publication` to validate
the seeded Sonarr draft and add it to the demo library without activating it.
The test administrator can then grant and revoke read access for the fixture
observer. Web and local MCP show the same authorized catalogue. The optional
`--draft-https-publication` mode verifies TLS on each read. A rejected
certificate stops the transport before it requests a key or sends HTTP. See the
[fixture-only workflow](docs/local-demo.md#partager-une-source-de-test-en-lecture-seule).

## Local bootstrap development command

On a migrated local **development** database with WAL enabled, stop the server
and set `ARRPILOT_DATABASE_FILE` to that database's absolute path. From the
repository root after `pnpm build`, use a private, interactive terminal:

```sh
node apps/server/dist/local-admin.js bootstrap-token
```

The token is displayed once, expires after 15 minutes, and replaces any previous
pending token. Only its digest and expiration are stored. Do not pipe or
redirect the command, use a recorded or shared terminal, or paste its output
into logs, shell arguments or chat.

For local integration development only, run the following separately in an
interactive terminal while the token is still active:

```sh
node apps/server/dist/local-admin.js bootstrap-serve
```

Open the temporary loopback origin printed in the terminal. The local
first-account screen asks for the token, email and a new password. The
command refuses redirection and does not start the main server. It stops on Ctrl+C, at the existing token's
expiry, or once the administrator is created. Do not proxy or publish this
listener. The setup screen only creates the first account; sign-in and the
rest of the onboarding are not available through this command.
