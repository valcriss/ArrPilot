import { Buffer } from "node:buffer";
import { execFile, spawn as startProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { promisify } from "node:util";

const archiveName = "images.tar";
const manifestName = "images.manifest.json";
const limit = 8n * 1024n ** 3n;
const digest = /^[a-f0-9]{64}$/u;
const imageId = /^sha256:[a-f0-9]{64}$/u;
const gitRevision = /^[a-f0-9]{40}$/u;
const revisionLabel = "org.opencontainers.image.revision";
const roleLabel = "org.arrpilot.kit.role";
const bundleV1 = "arrpilot-offline-images-v1";
const bundleV2 = "arrpilot-offline-images-v2";
const safeAlias = /^arrpilot-local:[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/u;
const platforms = new Set(["linux/amd64", "linux/arm64"]);
const spawn = promisify(execFile);

class BundleError extends Error {}
function fail(message) {
  throw new BundleError(message);
}

export function validAlias(value) {
  return (
    typeof value === "string" &&
    safeAlias.test(value) &&
    !value.toLowerCase().endsWith(":latest")
  );
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function sameFile(a, b) {
  return ["dev", "ino", "size", "mtimeNs", "ctimeNs"].every(
    (key) => a[key] === b[key],
  );
}

async function safeFile(file, max, read) {
  let handle;
  try {
    const listed = await lstat(file, { bigint: true });
    if (!listed.isFile()) fail("Bundle file must be a regular file");
    handle = await open(
      file,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const before = await handle.stat({ bigint: true });
    if (
      !before.isFile() ||
      before.nlink !== 1n ||
      before.size <= 0n ||
      before.size > max ||
      !sameFile(listed, before)
    )
      fail("Invalid or oversized bundle file");
    const unchanged = async () => {
      if (
        !sameFile(before, await handle.stat({ bigint: true })) ||
        !sameFile(before, await lstat(file, { bigint: true }))
      )
        fail("Bundle file changed during verification");
    };
    const result = await read(handle, before.size, unchanged);
    await unchanged();
    return result;
  } finally {
    await handle?.close();
  }
}

async function fingerprint(file) {
  return safeFile(file, limit, async (handle, size) => {
    const hash = createHash("sha256");
    for await (const chunk of handle.createReadStream({ autoClose: false }))
      hash.update(chunk);
    return { bytes: size.toString(), sha256: hash.digest("hex") };
  });
}

function validManifest(m) {
  return (
    ((m?.format === bundleV1 && m.revision === undefined) ||
      (m?.format === bundleV2 &&
        typeof m.revision === "string" &&
        m.revision.length === 40 &&
        gitRevision.test(m.revision))) &&
    platforms.has(m.platform) &&
    m.archive?.name === archiveName &&
    typeof m.archive.bytes === "string" &&
    /^[1-9][0-9]{0,9}$/u.test(m.archive.bytes) &&
    BigInt(m.archive.bytes) <= limit &&
    typeof m.archive.sha256 === "string" &&
    digest.test(m.archive.sha256) &&
    validAlias(m.server?.ref) &&
    validAlias(m.initializer?.ref) &&
    m.server.ref !== m.initializer.ref &&
    typeof m.server.id === "string" &&
    imageId.test(m.server.id) &&
    typeof m.initializer.id === "string" &&
    imageId.test(m.initializer.id) &&
    m.server.id !== m.initializer.id
  );
}

async function readVerifiedManifest(directory, trustedManifestSha) {
  if (
    typeof trustedManifestSha !== "string" ||
    !digest.test(trustedManifestSha)
  )
    fail("An independently recorded manifest SHA-256 is required");
  const content = await safeFile(
    join(directory, manifestName),
    16_384n,
    async (handle) => handle.readFile(),
  );
  if (sha256(content) !== trustedManifestSha)
    fail("Manifest SHA-256 does not match");
  let manifest;
  try {
    manifest = JSON.parse(content.toString("utf8"));
  } catch {
    fail("Malformed manifest");
  }
  if (!validManifest(manifest)) fail("Unsupported or invalid manifest");
  return manifest;
}

async function withVerifiedArchive(directory, manifest, operation = () => {}) {
  return safeFile(
    join(directory, archiveName),
    limit,
    async (handle, size, unchanged) => {
      if (size.toString() !== manifest.archive.bytes)
        fail("Image archive integrity check failed");
      const hash = createHash("sha256");
      // Positioned reads keep the descriptor at byte zero for Docker's stdin.
      for await (const chunk of handle.createReadStream({
        start: 0,
        autoClose: false,
      }))
        hash.update(chunk);
      if (hash.digest("hex") !== manifest.archive.sha256)
        fail("Image archive integrity check failed");
      await unchanged();
      return operation(handle, unchanged);
    },
  );
}

export async function verifyBundle(directory, trustedManifestSha) {
  const bundle = await readVerifiedManifest(directory, trustedManifestSha);
  await withVerifiedArchive(directory, bundle);
  return bundle;
}

async function docker(args) {
  return (
    await spawn("docker", args, { timeout: 240_000, maxBuffer: 1024 * 1024 })
  ).stdout.trim();
}

async function requireLocalDocker(run, linuxOnly = false) {
  let context = process.env.DOCKER_CONTEXT;
  if (!context && !process.env.DOCKER_HOST)
    context = await run(["context", "show"]);
  let host = process.env.DOCKER_HOST;
  if (context) {
    if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/u.test(context))
      fail("Invalid Docker context");
    host = await run([
      "context",
      "inspect",
      "--format",
      "{{.Endpoints.docker.Host}}",
      context,
    ]);
  }
  const local = linuxOnly ? /^unix:\/\/\//u : /^(?:unix:\/\/\/|npipe:\/\/\/)/u;
  if (!local.test(host ?? "")) fail("A local Docker daemon is required");
}

async function inspectImage(run, ref, optional = false) {
  let value;
  try {
    value = await run(["image", "inspect", "--format", "{{json .}}", ref]);
  } catch (error) {
    const reason = typeof error.stderr === "string" ? error.stderr.trim() : "";
    if (
      optional &&
      [
        "Error response from daemon: No such image: " + ref,
        "Error response from daemon: No such object: " + ref,
        "Error: No such image: " + ref,
      ].includes(reason)
    )
      return null;
    fail("Unable to inspect the requested local image");
  }
  const image = JSON.parse(value);
  if (
    typeof image?.Id !== "string" ||
    !imageId.test(image.Id) ||
    !platforms.has(image.Os + "/" + image.Architecture)
  )
    fail("Unsupported local image metadata");
  return {
    ref,
    id: image.Id,
    platform: image.Os + "/" + image.Architecture,
    revision: image.Config?.Labels?.[revisionLabel],
    role: image.Config?.Labels?.[roleLabel],
  };
}

export async function exportBundle(
  directory,
  platform,
  server,
  initializer,
  run = docker,
  expectedRevision,
) {
  if (
    !platforms.has(platform) ||
    !validAlias(server) ||
    !validAlias(initializer) ||
    server === initializer
  )
    fail(
      "Specify two distinct local test aliases and a supported Linux platform",
    );
  if (expectedRevision !== undefined && !gitRevision.test(expectedRevision))
    fail("A full committed Git revision is required for the private kit");
  await requireLocalDocker(run, expectedRevision !== undefined);
  const a = await inspectImage(run, server);
  const b = await inspectImage(run, initializer);
  if (a.platform !== platform || b.platform !== platform || a.id === b.id)
    fail("Image platform or identity does not match the requested pair");
  if (
    typeof a.revision !== "string" ||
    a.revision.length !== 40 ||
    !gitRevision.test(a.revision) ||
    a.revision !== b.revision ||
    a.role !== "server" ||
    b.role !== "initializer"
  )
    fail("Image roles must match and declare the same full source revision");

  if (expectedRevision !== undefined && a.revision !== expectedRevision)
    fail("Both images must match the requested private kit revision");

  const output = resolve(directory);
  await mkdir(output, { mode: 0o700 });
  const imageFile = join(output, archiveName);
  try {
    await run([
      "image",
      "save",
      "--platform",
      platform,
      "--output",
      imageFile,
      server,
      initializer,
    ]);
    const now = await Promise.all([
      inspectImage(run, server),
      inspectImage(run, initializer),
    ]);
    if (
      now[0].id !== a.id ||
      now[1].id !== b.id ||
      now.some((image) => image.platform !== platform)
    )
      fail("A local image alias changed during export");
    const f = await fingerprint(imageFile);
    const manifest = {
      format: bundleV2,
      revision: a.revision,
      platform,
      archive: { name: archiveName, ...f },
      server: { ref: a.ref, id: a.id },
      initializer: { ref: b.ref, id: b.id },
    };
    const content = JSON.stringify(manifest, null, 2) + "\n";
    await writeFile(join(output, manifestName), content, {
      mode: 0o600,
      flag: "wx",
    });
    const manifestSha256 = sha256(content);
    if (expectedRevision === undefined) return { platform, manifestSha256 };
    const kit = join(output, "private-read.zip");
    try {
      await spawn(
        "python3",
        [kitExtractor, kit, "--revision", expectedRevision, "--from-git"],
        {
          timeout: 15_000,
          maxBuffer: 16_384,
        },
      );
    } catch {
      fail(
        "The private configuration ZIP could not be built from that revision",
      );
    }
    const kitSha256 = await safeFile(kit, 256n * 1024n, async (handle) =>
      sha256(await handle.readFile()),
    );
    return {
      status: "private-kit-exported",
      platform,
      revision: expectedRevision,
      manifestSha256,
      kitSha256,
    };
  } catch (error) {
    // Never attempt cleanup of a pre-existing directory; mkdir above must succeed first.
    await rm(output, { recursive: true, force: true });
    throw error;
  }
}

/** Package only a matching, already built local pair. No container or registry. */
export function exportPrivateKit(
  directory,
  platform,
  server,
  initializer,
  revision,
  run = docker,
) {
  if (typeof revision !== "string" || !gitRevision.test(revision))
    fail("A full committed Git revision is required for the private kit");
  return exportBundle(directory, platform, server, initializer, run, revision);
}

async function inspectReceiver(
  directory,
  trustedManifestSha,
  run,
  requireLoaded,
) {
  const bundle = await verifyBundle(directory, trustedManifestSha);
  return inspectReceiverImages(bundle, run, requireLoaded);
}

async function inspectReceiverImages(
  bundle,
  run,
  requireLoaded,
  linuxOnly = false,
) {
  await requireLocalDocker(run, linuxOnly);
  const daemon = await run([
    "info",
    "--format",
    "{{.OSType}}/{{.Architecture}}",
  ]);
  const platform = new Map([
    ["linux/x86_64", "linux/amd64"],
    ["linux/amd64", "linux/amd64"],
    ["linux/aarch64", "linux/arm64"],
    ["linux/arm64", "linux/arm64"],
  ]).get(daemon);
  if (platform !== bundle.platform)
    fail("Docker daemon platform does not match the bundle");
  for (const role of ["server", "initializer"]) {
    const image = bundle[role];
    const current = await inspectImage(run, image.ref, true);
    if (!current && requireLoaded)
      fail("A verified image must be loaded before preparing the kit");
    if (
      current &&
      (current.id !== image.id || current.platform !== bundle.platform)
    )
      fail("A local alias already points to another image");
    if (
      current &&
      bundle.format === bundleV2 &&
      (current.revision !== bundle.revision || current.role !== role)
    )
      fail("Loaded image roles or source revision do not match the bundle");
  }
  return bundle;
}

export function preflightBundle(directory, trustedManifestSha, run = docker) {
  return inspectReceiver(directory, trustedManifestSha, run, false);
}

export async function verifyLoadedBundle(
  directory,
  trustedManifestSha,
  run = docker,
) {
  const { platform, server, initializer, revision } = await inspectReceiver(
    directory,
    trustedManifestSha,
    run,
    true,
  );
  return {
    status: "loaded-images-verified",
    platform,
    server,
    initializer,
    revision: revision ?? null,
  };
}

function kitVariables(bundle) {
  return [
    ["ARRPILOT_KIT_SERVER_REPOSITORY", "arrpilot-local"],
    ["ARRPILOT_KIT_SERVER_TAG", bundle.server.ref.split(":")[1]],
    ["ARRPILOT_KIT_INIT_REPOSITORY", "arrpilot-local"],
    ["ARRPILOT_KIT_INIT_TAG", bundle.initializer.ref.split(":")[1]],
  ];
}

function kitEnv(vars) {
  return vars.map(([name, value]) => name + "=" + value + "\n").join("");
}

async function verifiedKitContext(
  directory,
  trustedManifestSha,
  envFile,
  project,
  run = docker,
) {
  if (
    typeof project !== "string" ||
    !/^[a-z0-9][a-z0-9_-]{0,62}$/u.test(project) ||
    /\s/u.test(project)
  )
    fail("An explicit disposable Compose project name is required");
  const bundle = await inspectReceiver(
    directory,
    trustedManifestSha,
    run,
    true,
  );
  const vars = kitVariables(bundle);
  if (
    vars.some(
      ([key, value]) =>
        process.env[key] !== undefined && process.env[key] !== value,
    )
  )
    fail("Exported image settings do not match the verified kit");
  const text = await safeFile(envFile, 4096n, (handle) => handle.readFile());
  if (!text.equals(Buffer.from(kitEnv(vars))))
    fail("The kit environment must match the verified images exactly");
  return bundle;
}

export async function reviewFirstStart(
  directory,
  trustedManifestSha,
  envFile,
  project,
  run = docker,
) {
  const bundle = await verifiedKitContext(
    directory,
    trustedManifestSha,
    envFile,
    project,
    run,
  );
  // By name even without a Compose label, since a prior operation could
  // have created the expected data volume outside the shipped Compose file.
  const expected = project + "_fixture-data";
  const label = "label=com.docker.compose.project=" + project;
  const [named, volumes, containers] = await Promise.all([
    run([
      "volume",
      "ls",
      "--filter",
      "name=" + expected,
      "--format",
      "{{.Name}}",
    ]),
    run(["volume", "ls", "--filter", label, "--format", "{{.Name}}"]),
    run(["container", "ls", "--all", "--filter", label, "--format", "{{.ID}}"]),
  ]);
  const volumeOccupied =
    named.split(/\r?\n/u).includes(expected) || volumes.trim() !== "";
  const containerOccupied = containers.trim() !== "";
  return {
    status:
      volumeOccupied || containerOccupied
        ? "blocked"
        : "no-project-resources-observed",
    platform: bundle.platform,
    images: "verified",
    revision: bundle.revision ?? null,
    environment: "matched",
    volume: volumeOccupied ? "present" : "none-observed",
    container: containerOccupied ? "present" : "none-observed",
    exclusive: false,
    runtimeBoot: "not-checked",
    effect: "none",
  };
}

const containerShape = `{
  "id":{{json .Id}},
  "image":{{json .Image}},
  "project":{{json (index .Config.Labels "com.docker.compose.project")}},
  "service":{{json (index .Config.Labels "com.docker.compose.service")}},
  "user":{{json .Config.User}},
  "network":{{json .HostConfig.NetworkMode}},
  "readOnly":{{json .HostConfig.ReadonlyRootfs}},
  "privileged":{{json .HostConfig.Privileged}},
  "ports":{{json .HostConfig.PortBindings}},
  "publishAll":{{json .HostConfig.PublishAllPorts}},
  "capAdd":{{json .HostConfig.CapAdd}},
  "capDrop":{{json .HostConfig.CapDrop}},
  "security":{{json .HostConfig.SecurityOpt}},
  "mounts":{{json .Mounts}},
  "state":{{json .State.Status}},
  "startedAt":{{json .State.StartedAt}},
  "restarts":{{json .RestartCount}},
  "health":{{if .State.Health}}{{json .State.Health.Status}}{{else}}null{{end}}
}`;
const volumeShape = `{
  "name":{{json .Name}},
  "driver":{{json .Driver}},
  "scope":{{json .Scope}},
  "options":{{json .Options}},
  "project":{{json (index .Labels "com.docker.compose.project")}},
  "volume":{{json (index .Labels "com.docker.compose.volume")}}
}`;
const emptyRecord = (value) =>
  value === null ||
  (value !== undefined &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.keys(value).length === 0);
const stringLines = (value) => value.split(/\r?\n/u).filter(Boolean);

async function reviewKitRuntime(
  directory,
  trustedManifestSha,
  envFile,
  project,
  observeReadiness,
  run,
) {
  const bundle = await verifiedKitContext(
    directory,
    trustedManifestSha,
    envFile,
    project,
    run,
  );
  const expected = project + "_fixture-data";
  const label = "label=com.docker.compose.project=" + project;
  const reports = (status, reason, liveness = "not-checked") => ({
    status,
    reason,
    platform: bundle.platform,
    revision: bundle.revision ?? null,
    images: "verified",
    environment: "matched",
    liveness,
    applicationReadiness: "not-checked",
    exclusive: false,
    effect: "none",
  });
  const inventory = async () => {
    const [containers, volumes] = await Promise.all([
      run([
        "container",
        "ls",
        "--all",
        "--no-trunc",
        "--filter",
        label,
        "--format",
        "{{.ID}}",
      ]),
      run(["volume", "ls", "--filter", label, "--format", "{{.Name}}"]),
    ]);
    return {
      containers: stringLines(containers),
      volumes: stringLines(volumes),
    };
  };
  const initial = await inventory();
  const [id] = initial.containers;
  if (initial.containers.length === 0)
    return reports("blocked", "no-project-container");
  if (
    initial.containers.length !== 1 ||
    !digest.test(id) ||
    initial.volumes.length !== 1 ||
    initial.volumes[0] !== expected
  )
    return reports("blocked", "unexpected-project-resources");
  const readContainer = async () =>
    JSON.parse(
      await run(["container", "inspect", "--format", containerShape, id]),
    );
  const [container, volume] = await Promise.all([
    readContainer(),
    run(["volume", "inspect", "--format", volumeShape, expected]).then(
      JSON.parse,
    ),
  ]);
  if (
    container?.id !== id ||
    container.image !== bundle.server.id ||
    container.project !== project ||
    container.service !== "server"
  )
    return reports("blocked", "runtime-identity-mismatch");
  const mounts = Array.isArray(container.mounts) ? container.mounts : [];
  const persistent = mounts.filter((mount) => mount?.Type !== "tmpfs");
  const scratch = mounts.filter((mount) => mount?.Type === "tmpfs");
  const mount = persistent[0];
  if (
    volume?.name !== expected ||
    volume.project !== project ||
    volume.volume !== "fixture-data" ||
    volume.driver !== "local" ||
    volume.scope !== "local" ||
    !emptyRecord(volume.options) ||
    persistent.length !== 1 ||
    scratch.length > 1 ||
    scratch.some((m) => m.Destination !== "/tmp") ||
    mount?.Type !== "volume" ||
    mount.Name !== expected ||
    mount.Destination !== "/var/lib/arrpilot" ||
    mount.RW !== true
  )
    return reports("blocked", "runtime-volume-mismatch");
  if (
    container.user !== "10001:10001" ||
    container.network !== "none" ||
    container.readOnly !== true ||
    container.privileged !== false ||
    container.publishAll !== false ||
    !emptyRecord(container.ports) ||
    !(
      container.capAdd === null ||
      (Array.isArray(container.capAdd) && container.capAdd.length === 0)
    ) ||
    !Array.isArray(container.capDrop) ||
    container.capDrop.length !== 1 ||
    container.capDrop[0] !== "ALL" ||
    !Array.isArray(container.security) ||
    container.security.length !== 1 ||
    !["no-new-privileges", "no-new-privileges:true"].includes(
      container.security[0],
    )
  )
    return reports("blocked", "runtime-isolation-mismatch");
  if (container.state !== "running")
    return reports("blocked", "container-not-running");
  if (container.health !== "healthy")
    return reports("blocked", "no-healthy-process-observed");
  let readiness = "unverified";
  if (observeReadiness) {
    try {
      const probe = await run([
        "container",
        "exec",
        "--user",
        "10001:10001",
        id,
        "node",
        "/app/docker/local-readiness-probe.mjs",
      ]);
      if (probe === "not-ready") readiness = probe;
    } catch {
      // The exact image may predate the probe or the container may have stopped.
    }
  }
  const [checked, observed] = await Promise.all([inventory(), readContainer()]);
  if (
    checked.containers.length !== 1 ||
    checked.containers[0] !== id ||
    checked.volumes.length !== 1 ||
    checked.volumes[0] !== expected ||
    JSON.stringify(observed) !== JSON.stringify(container)
  )
    return reports("blocked", "runtime-changed-during-review");
  if (observeReadiness)
    return {
      ...reports(
        "kit-readiness-observed",
        "exact-runtime-and-volume",
        "docker-healthy",
      ),
      applicationReadiness: readiness,
    };
  return reports(
    "isolated-kit-running-observed",
    "exact-runtime-and-volume",
    "docker-healthy",
  );
}

export function reviewRunningKit(
  directory,
  trustedManifestSha,
  envFile,
  project,
  run = docker,
) {
  return reviewKitRuntime(
    directory,
    trustedManifestSha,
    envFile,
    project,
    false,
    run,
  );
}

export function reviewKitReadiness(
  directory,
  trustedManifestSha,
  envFile,
  project,
  run = docker,
) {
  return reviewKitRuntime(
    directory,
    trustedManifestSha,
    envFile,
    project,
    true,
    run,
  );
}

export async function prepareKitEnvironment(
  directory,
  trustedManifestSha,
  destination,
  run = docker,
) {
  const bundle = await inspectReceiver(
    directory,
    trustedManifestSha,
    run,
    true,
  );
  try {
    await writeFile(destination, kitEnv(kitVariables(bundle)), {
      mode: 0o600,
      flag: "wx",
    });
  } catch (error) {
    if (error?.code === "EEXIST")
      fail("The kit environment file already exists");
    throw error;
  }
  return { status: "kit-ready", platform: bundle.platform };
}

// Operator rehearsal, not the separate closed Compose test kit.
export async function preparePrivateKitEnvironment(
  directory,
  trustedManifestSha,
  destination,
  run = docker,
) {
  const bundle = await inspectReceiver(
    directory,
    trustedManifestSha,
    run,
    true,
  );
  return writePrivateKitEnvironment(bundle, destination);
}

async function writePrivateKitEnvironment(bundle, destination) {
  if (bundle.format !== bundleV2)
    fail("A revision-bound private image bundle is required");
  if (!(await lstat(destination)).isDirectory())
    fail("The destination must be the previously extracted kit directory");
  const kitRevision = await safeFile(
    join(destination, "REVISION"),
    41n,
    (handle) => handle.readFile(),
  );
  if (!kitRevision.equals(Buffer.from(bundle.revision + "\n")))
    fail("The extracted kit revision does not match the loaded image pair");
  const env = kitEnv([
    ["ARRPILOT_INSTALL_SERVER_IMAGE", bundle.server.ref],
    ["ARRPILOT_INSTALL_INIT_IMAGE", bundle.initializer.ref],
    ["ARRPILOT_INSTALL_INTERNAL_PORT", "8080"],
  ]);
  try {
    await writeFile(join(destination, ".env"), env, {
      mode: 0o600,
      flag: "wx",
    });
  } catch (error) {
    if (error?.code === "EEXIST")
      fail("The private kit .env already exists; it was not changed");
    throw error;
  }
  return {
    status: "private-kit-environment-prepared",
    platform: bundle.platform,
    revision: bundle.revision,
  };
}

const kitExtractor = fileURLToPath(
  new URL("../build-private-read-kit.py", import.meta.url),
);

async function extractPrivateKit(
  directory,
  destination,
  revision,
  kitSha,
  resume = false,
) {
  try {
    await spawn(
      "python3",
      [
        kitExtractor,
        join(directory, "private-read.zip"),
        "--revision",
        revision,
        "--sha256",
        kitSha,
        resume ? "--verify-existing" : "--extract-to",
        destination,
      ],
      { timeout: 15_000, maxBuffer: 16_384 },
    );
  } catch {
    fail(
      resume
        ? "The resume directory does not match the verified private ZIP or already contains .env"
        : "The private ZIP could not be verified and extracted into a new directory",
    );
  }
}

function loadVerifiedArchive(handle) {
  return new Promise((resolveLoad, rejectLoad) => {
    const child = startProcess("docker", ["image", "load", "--quiet"], {
      stdio: [handle.fd, "ignore", "ignore"],
      timeout: 240_000,
      killSignal: "SIGKILL",
    });
    const refused = () =>
      rejectLoad(
        new BundleError(
          "Docker could not load the verified archive; local image state may have changed",
        ),
      );
    child.once("error", refused);
    child.once("close", (code) => (code === 0 ? resolveLoad() : refused()));
  });
}

async function readPrivateTransfer(
  directory,
  trustedManifestSha,
  trustedKitSha,
) {
  if (typeof trustedKitSha !== "string" || !digest.test(trustedKitSha))
    fail("An independently recorded kit SHA-256 is required");
  const bundle = await readVerifiedManifest(directory, trustedManifestSha);
  const nativePlatform = new Map([
    ["x64", "linux/amd64"],
    ["arm64", "linux/arm64"],
  ]).get(process.arch);
  if (process.platform !== "linux" || nativePlatform !== bundle.platform)
    fail("Use a native Linux host matching the private image bundle");
  if (bundle.format !== bundleV2)
    fail("A revision-bound private image bundle is required");
  return bundle;
}

async function verifyPrivateZip(directory, revision, kitSha) {
  try {
    await spawn(
      "python3",
      [
        kitExtractor,
        join(directory, "private-read.zip"),
        "--revision",
        revision,
        "--sha256",
        kitSha,
        "--verify-only",
      ],
      { timeout: 15_000, maxBuffer: 16_384 },
    );
  } catch {
    fail("The private ZIP did not pass verification; nothing was imported");
  }
}

async function reviewReceiveDestination(
  directory,
  destination,
  revision,
  kitSha,
) {
  const local = resolve(destination);
  let entry;
  try {
    entry = await lstat(local);
  } catch (error) {
    if (error?.code === "ENOENT") return "receive-new";
    throw error;
  }
  if (!entry.isDirectory()) return "destination-occupied";
  try {
    await extractPrivateKit(directory, local, revision, kitSha, true);
    return "resume-extracted";
  } catch (error) {
    if (error instanceof BundleError) return "destination-occupied";
    throw error;
  }
}

/** Check the complete transfer and local engine without extracting or importing. */
export async function preflightPrivateKit(
  directory,
  trustedManifestSha,
  trustedKitSha,
  { run = docker, destination } = {},
) {
  directory = resolve(directory);
  const bundle = await readPrivateTransfer(
    directory,
    trustedManifestSha,
    trustedKitSha,
  );
  const next = await withVerifiedArchive(
    directory,
    bundle,
    async (_handle, unchanged) => {
      await verifyPrivateZip(directory, bundle.revision, trustedKitSha);
      await inspectReceiverImages(bundle, run, false, true);
      await unchanged();
      if (destination !== undefined)
        return reviewReceiveDestination(
          directory,
          destination,
          bundle.revision,
          trustedKitSha,
        );
      return undefined;
    },
  );
  return {
    status: "private-kit-preflight-passed",
    platform: bundle.platform,
    revision: bundle.revision,
    ...(next === undefined ? {} : { next }),
  };
}

/** Explicit local import only. Never starts a service or publishes an image. */
export async function receivePrivateKit(
  directory,
  trustedManifestSha,
  trustedKitSha,
  destination,
  {
    run = docker,
    load = loadVerifiedArchive,
    unpack = extractPrivateKit,
    resume = false,
  } = {},
) {
  const bundle = await readPrivateTransfer(
    directory,
    trustedManifestSha,
    trustedKitSha,
  );
  // Resolve CLI paths before passing them to the extractor. Its mkdir
  // refuses an existing target; neither the target nor tags are deleted.
  directory = resolve(directory);
  destination = resolve(destination);
  await withVerifiedArchive(directory, bundle, async (handle, unchanged) => {
    await inspectReceiverImages(bundle, run, false, true);
    await unpack(
      directory,
      destination,
      bundle.revision,
      trustedKitSha,
      resume,
    );
    await unchanged();
    await load(handle);
  });
  await inspectReceiverImages(bundle, run, true, true);
  if (resume)
    await unpack(directory, destination, bundle.revision, trustedKitSha, true);
  await writePrivateKitEnvironment(bundle, destination);
  return {
    status: resume ? "private-kit-resumed" : "private-kit-received",
    platform: bundle.platform,
    revision: bundle.revision,
  };
}

async function main(args) {
  const [mode, directory, ...values] = args;
  if (mode === "export" && directory && values.length === 3)
    return exportBundle(directory, ...values);
  if (mode === "export-private-kit" && directory && values.length === 4)
    return exportPrivateKit(directory, ...values);
  if (mode === "verify" && directory && values.length === 1)
    return verifyBundle(directory, values[0]);
  if (mode === "preflight" && directory && values.length === 1)
    return preflightBundle(directory, values[0]);
  if (mode === "verify-loaded" && directory && values.length === 1)
    return verifyLoadedBundle(directory, values[0]);
  if (mode === "ready-kit" && directory && values.length === 2)
    return prepareKitEnvironment(directory, values[0], values[1]);
  if (mode === "ready-private-kit" && directory && values.length === 2)
    return preparePrivateKitEnvironment(directory, values[0], values[1]);
  if (mode === "preflight-private-kit" && directory && values.length === 2)
    return preflightPrivateKit(directory, ...values);
  if (mode === "preflight-private-kit" && directory && values.length === 3) {
    const report = await preflightPrivateKit(directory, values[0], values[1], {
      destination: values[2],
    });
    if (report.next === "destination-occupied") process.exitCode = 4;
    return report;
  }
  if (mode === "receive-private-kit" && directory && values.length === 3)
    return receivePrivateKit(directory, ...values);
  if (mode === "resume-private-kit" && directory && values.length === 3)
    return receivePrivateKit(directory, ...values, { resume: true });
  if (mode === "review-first-start" && directory && values.length === 3) {
    const report = await reviewFirstStart(directory, ...values);
    if (report.status === "blocked") process.exitCode = 4;
    return report;
  }
  if (mode === "review-running-kit" && directory && values.length === 3) {
    const report = await reviewRunningKit(directory, ...values);
    if (report.status === "blocked") process.exitCode = 4;
    return report;
  }
  if (mode === "review-kit-readiness" && directory && values.length === 3) {
    const report = await reviewKitReadiness(directory, ...values);
    // The closed kit does not advertise an application-ready contract yet.
    process.exitCode = 4;
    return report;
  }
  fail(
    "Expected export <new-directory> <linux/amd64|linux/arm64> <server-tag> <init-tag>, export-private-kit <new-directory> <platform> <server-tag> <init-tag> <revision>, verify/preflight/verify-loaded <directory> <manifest-sha256>, ready-kit <directory> <manifest-sha256> <new-env-file>, ready-private-kit <directory> <manifest-sha256> <extracted-kit-directory>, preflight-private-kit <directory> <manifest-sha256> <kit-sha256> [destination], receive-private-kit <directory> <manifest-sha256> <kit-sha256> <new-directory>, resume-private-kit <directory> <manifest-sha256> <kit-sha256> <existing-kit>, review-first-start <directory> <manifest-sha256> <env-file> <new-project>, review-running-kit <directory> <manifest-sha256> <env-file> <project>, or review-kit-readiness <directory> <manifest-sha256> <env-file> <project>",
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    process.stdout.write(
      JSON.stringify(await main(process.argv.slice(2))) + "\n",
    );
  } catch (error) {
    // Child process failure details and raw JSON/FS errors can include local paths.
    const expected = error instanceof BundleError;
    process.stderr.write(
      (expected ? error.message : "Offline image bundle operation refused") +
        "\n",
    );
    process.exitCode = 1;
  }
}
