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

Next: [administrator setup](/administration).
