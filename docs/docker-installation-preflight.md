# Rehearse a Docker installation

The root `docker-compose.yml` is an isolated installation rehearsal, **not a
production deployment**. It uses two images already loaded on the host: a
runtime and a separate initializer from the same build and native CPU
architecture. It does not build, pull or expose an image. The container has no
external network and publishes no port. The Web interface, MCP and Arr
connections are not enabled by this configuration.

## Choose the inputs and review the plan

Copy `.env.example` to `.env` and fill in the two image references. Use the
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
docker compose --env-file .env --profile preflight --profile maintenance \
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
docker compose --env-file .env --profile maintenance run --rm --no-deps --pull never first-run
docker compose --env-file .env --profile preflight up -d --no-deps --no-build --pull never server
docker compose --env-file .env --profile preflight ps
```

The image probes process liveness inside the container. A healthy process is
not the same as a ready deployment: the application still answers
`/health/ready` with `503 not_ready` and does not expose a public login. The
initializer does not run implicitly when the server starts. Stopping or
recreating the service does not erase the named installation volume.

```sh
docker compose --env-file .env --profile preflight stop server
```

Do not use `down --volumes` on a volume you want to keep. CI uses a unique
temporary project and checks initialization, startup, clean shutdown and
persistence after recreating the container, without accessing an Arr instance.

The production distribution and ingress are a later step: a release-matched
image and package, serving an authenticated interface, verifying reverse-proxy
and HTTPS behavior, and managing real deployment secrets. The rehearsal is
separate from the [local source-build smoke](local-docker.md) and the portable
[offline test kit](../docker/test-kit/README.md).
