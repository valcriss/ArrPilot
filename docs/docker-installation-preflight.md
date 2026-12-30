# Rehearse a Docker installation

The separate `docker/installation-rehearsal.compose.yml` is an isolated
installation rehearsal, **not a production deployment**. In the extracted private
read kit, this file retains the name `docker-compose.yml`. It uses two images already loaded on the host: a
runtime and a separate initializer from the same build and native CPU
architecture. It does not build, pull or expose an image. The container has no
external network and publishes no port. The Web interface, MCP and Arr
connections are not enabled by this configuration.

## Choose the inputs and review the plan

Run the following examples from the repository root. In an extracted kit,
use `-f docker-compose.yml` instead; its content is identical.

From the repository, copy `docker/installation-rehearsal.env.example` to a
private `.env` (the extracted kit retains `.env.example`) and fill in the two image references. Use the
exact tags or digests of the local images, not `latest`. For example, ArrPilot's
local CI builds `arrpilot-local:smoke` and `arrpilot-local:init`. These are
examples for a matching local build, not published image names. Do not copy
production secrets, proxy settings or Arr URLs into this rehearsal.

Verify that the images are available, then render the same Compose profiles
that will be used. The optional checked-in review tool needs Node, but the
container does not require Node on the host.

```sh
docker image inspect arrpilot-local:smoke arrpilot-local:init >/dev/null
# Use a private, disposable rendered file; do not paste it into a public log.
rendered=$(mktemp)
result=0
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight --profile maintenance --profile operator \
  config --format json > "$rendered" &&
  node docker/installation-preflight.mjs "$rendered" || result=$?
rm -f -- "$rendered"
test "$result" = 0
```

Use the names you selected if they are different from the example. Expect
`isolated-plan` with `readiness: not-assessed`. The review checks the image
references, runtime and maintenance profiles, port range, network isolation,
permissions and dedicated named volume. It does not confirm the provenance of
the image, HTTPS reachability, a proxy, or production readiness.

## Initialize, start and stop

On a fresh **test** installation, run the initializer once while the server is
stopped. Then start the runtime without an image build or pull:

```sh
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile maintenance run --rm --no-deps --pull never first-run
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight up -d --no-deps --no-build --pull never server
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight ps
```

The image probes process liveness inside the container. A healthy process is
not the same as a ready deployment: the application still answers
`/health/ready` with `503 not_ready` and does not expose a public login. The
initializer does not run implicitly when the server starts. Stopping or
recreating the service does not erase the named installation volume.

```sh
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight stop server
```

Do not use `down --volumes` on a volume you want to keep. CI uses a unique
temporary project and checks initialization, startup, clean shutdown and
persistence after recreating the container, without accessing an Arr instance.

## Set up the first administrator from a private terminal

Use a non-recorded terminal on the Docker host. Keep the Web rehearsal
stopped and run the initializer first. Use the same Compose project and
`.env` file for each step. The dedicated `operator` container has no
network access, published port or persistent Docker logs. Use neither
`-T` nor redirection or a terminal logging program for the interactive
commands.

```sh
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight stop server
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile operator run --rm --no-deps --pull never operator bootstrap-token
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile operator run --rm --no-deps --pull never operator bootstrap-terminal
```

The token is displayed once and expires. Enter it, the administrator email
and the password at the prompts, not in command arguments. None of those
answers are echoed. The password must be entered twice. The token can be
used for only one successful setup, and these commands do not reset an
existing administrator. Don't paste multiple answers into one prompt.

Prepare a **dedicated rehearsal key** in a private local file before
enrolling the authenticator. The file must contain 32 random bytes encoded
as 64 hex characters (for example, generate it with
`(umask 077; set -C; openssl rand -hex 32 > /private/path/arrpilot-operator.key)`
using a new path). Keep it readable by the container's user (UID/GID
10001 on a standard Linux Docker host) and inaccessible to group and
other users (mode `0600` or stricter). Do not loosen permissions to make
a mount work. With user namespace mapping, use a host filesystem and file
ownership that preserve the private mode and allow that mapped user to
read. Keep the file separate from the database backup.

```sh
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile operator run --rm --no-deps --pull never \
  --volume /private/path/arrpilot-operator.key:/run/arrpilot-operator.key:ro \
  --env ARRPILOT_ENCRYPTION_KEY_FILE=/run/arrpilot-operator.key \
  operator totp-terminal
```

Enter the same email and current password. The terminal shows an
authenticator setup URI only after verification. Import it in your local
authenticator, or manually enter its `secret` using a time-based account
with SHA-1, six digits and a 30-second period. Do not copy the URI into an
online QR generator, logs or chat. Enter the code the authenticator shows
to complete the enrollment, then clear the terminal scrollback. Keep the
key securely if you want to use this factor again. The encryption key is
not supplied in the environment or stored in the Compose configuration;
only the private mounted file path is supplied to the one-off container.

Press Ctrl+C to cancel. A command gives you up to five minutes. If you
cancel after the URI appears, or the code is refused, there is no
confirmed factor. The existing pending enrollment must expire before you
can start a fresh one. An already confirmed factor cannot be replaced by
this command. Use the doctor below to check the state before retrying.

## Verify the first administrator and 2FA

On the same temporary Compose volume, the native test creates the first
administrator through the existing private bootstrap, enrolls two-factor
authentication and recreates the normal server. The confirmed factor and
administrator persist; the normal process still does not serve the setup,
login or MCP routes. With that process stopped, a one-off container runs the
actual packaged private preview and proves that a fresh authenticator code
opens the preview, a password alone cannot, and a used code or an old preview
cookie cannot be reused. The script removes its temporary test credentials. CI also runs the private
terminal commands on a separate temporary volume: it cancels both setup
commands, verifies the proof cannot be reused, confirms 2FA from a real
PTY, and checks that the operator container cannot save a Docker log.

To inspect a stopped rehearsal, run the packaged doctor without unlocking
the database for writes. The result distinguishes a missing first
administrator, unconfirmed 2FA and a confirmed factor, without showing any
credentials:

```sh
docker compose --project-directory . -f docker/installation-rehearsal.compose.yml --env-file .env --profile preflight run --rm --no-deps --pull never \
  --entrypoint node server /app/apps/server/dist/local-admin.js doctor
```

These commands do not enable a host browser entry point. Do not copy the
test harness or its credentials into a real installation.

The production distribution and ingress are a later step: a release-matched
image and package, serving an authenticated interface, verifying reverse-proxy
and HTTPS behavior, and managing real deployment secrets. The rehearsal is
separate from the [local source-build smoke](local-docker.md) and the portable
[offline test kit](../docker/test-kit/README.md).
