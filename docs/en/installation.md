# Installation and first private test

::: warning Development candidate
There is no stable production release. The root Compose file is an isolated rehearsal, not a public deployment. Do not expose the loopback setup listener or connect personal media services to a test fixture.
:::

## Prerequisites

For a checkout, use the Node version from `.node-version` and pnpm from `package.json`, a private non-root Linux directory, and a disposable database. For Docker, use the exact matched runtime/initializer images and CPU architecture.

```sh
pnpm install --frozen-lockfile
pnpm build
```

Follow the [private first-read walkthrough](https://github.com/valcriss/ArrPilot/blob/main/docs/local-private-read.md) to create a fresh database and an independent 32-byte installation key. The key must remain separate from the backup, readable only by the intended operator; never replace it when reopening a configured database.

## Docker rehearsal (offline)

Copy `.env.example` to a new private `.env` and select both already-loaded image references from the same build. The checked-in root Compose does not pull images or publish ports. Render and review it using the [preflight recipe](https://github.com/valcriss/ArrPilot/blob/main/docs/docker-installation-preflight.md), then, only on that disposable installation:

```sh
docker compose --env-file .env --profile maintenance run --rm --no-deps --pull never first-run
docker compose --env-file .env --profile preflight up -d --no-deps --no-build --pull never server
docker compose --env-file .env --profile preflight ps
```

A healthy process is not proof of full application readiness. Stop it with the same project and `docker compose --env-file .env --profile preflight stop server`. Do not remove the named volume.

The [GHCR candidate recipe](https://github.com/valcriss/ArrPilot/blob/main/docker/recette/README.md) describes the separate candidate packages, exact digests and evidence required for a release. Never use an unverified tag or claim it is a stable production version. HTTPS proxying and external client approval are separate qualification work.

## Prepare a secure production configuration (offline)

`node apps/server/dist/local-admin.js preflight-production` checks preparation for a future single HTTPS-edge installation without opening a port or database. Run it as the intended non-root Linux service identity, with the **internal** absolute `ARRPILOT_DATA_PATH` and `ARRPILOT_BACKUP_PATH`: separate, owned by that identity, mode `0700`. Supply each independent secret as 64 lowercase hexadecimal digits or a private `_FILE` outside both persistent directories. Never supply both a value and a file. Files must be owner-only, without symlinks or extra hard links. The check compares actual secret material without exposing it.

Use a canonical HTTPS origin (DNS name, no path or trailing slash), only the trusted edge's specific IPs/CIDRs (`ARRPILOT_TRUST_PROXY`), loopback publication and a valid host port. For a shared Docker proxy network, actual removal of the published port still needs separate verification. Never trust `true`, `*`, a whole address family or forwarding headers from an untrusted client.

Exit `0` and `configuration-and-local-access-checked` prove **neither production startup, TLS, proxy traffic nor the database**. Exit `3` indicates a blocked check. The redacted report includes no supplied values, keys or paths. The root Compose file remains an isolated rehearsal; do not expose it to the Internet.

### Qualify the transport before public exposure

The local rehearsal uses a real TLS edge with certificate verification and internal HTTP routes. Browser admission shares transport guards between loopback and HTTPS-edge modes, keeps the cookies separate and allows external navigation only to the login page. Client-supplied forwarding headers never establish identity; login and data still require account authentication and authorization.

The OAuth/MCP rehearsal uses a fictional HTTPS DNS name, a static client registration and exact callback, a real OIDC provider with PKCE and separate synthetic approval. The SDK reads the synthetic catalogue with the issued token only; revoking one source preserves the other, and ending the approving session invalidates the token. These rehearsal routes are **not mounted on default startup**. OAuth keys and state are ephemeral, there is no production or dynamic registration, real client or personal data. Persistent storage, Web authentication and consent must still be integrated, and actual proxies and installation qualified before exposing the service.

Next: [administrator setup](/administration).
