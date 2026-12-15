import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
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
    const result = await read(handle, before.size);
    if (
      !sameFile(before, await handle.stat({ bigint: true })) ||
      !sameFile(before, await lstat(file, { bigint: true }))
    )
      fail("Bundle file changed during verification");
    return result;
  } finally {
    await handle?.close();
  }
}

async function fingerprint(file, expectedBytes) {
  return safeFile(file, limit, async (handle, size) => {
    if (expectedBytes && size.toString() !== expectedBytes)
      fail("Image archive integrity check failed");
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

export async function verifyBundle(directory, trustedManifestSha) {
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
  const actual = await fingerprint(
    join(directory, archiveName),
    manifest.archive.bytes,
  );
  if (
    actual.bytes !== manifest.archive.bytes ||
    actual.sha256 !== manifest.archive.sha256
  )
    fail("Image archive integrity check failed");
  return manifest;
}

async function docker(args) {
  return (
    await spawn("docker", args, { timeout: 240_000, maxBuffer: 1024 * 1024 })
  ).stdout.trim();
}

async function requireLocalDocker(run) {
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
  if (!/^(?:unix:\/\/\/|npipe:\/\/\/)/u.test(host ?? ""))
    fail("A local Docker daemon is required");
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
  await requireLocalDocker(run);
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
    return { platform, manifestSha256: sha256(content) };
  } catch (error) {
    // Never attempt cleanup of a pre-existing directory; mkdir above must succeed first.
    await rm(output, { recursive: true, force: true });
    throw error;
  }
}

async function inspectReceiver(
  directory,
  trustedManifestSha,
  run,
  requireLoaded,
) {
  const bundle = await verifyBundle(directory, trustedManifestSha);
  await requireLocalDocker(run);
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

export async function reviewFirstStart(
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

async function main(args) {
  const [mode, directory, ...values] = args;
  if (mode === "export" && directory && values.length === 3)
    return exportBundle(directory, ...values);
  if (mode === "verify" && directory && values.length === 1)
    return verifyBundle(directory, values[0]);
  if (mode === "preflight" && directory && values.length === 1)
    return preflightBundle(directory, values[0]);
  if (mode === "verify-loaded" && directory && values.length === 1)
    return verifyLoadedBundle(directory, values[0]);
  if (mode === "ready-kit" && directory && values.length === 2)
    return prepareKitEnvironment(directory, values[0], values[1]);
  if (mode === "review-first-start" && directory && values.length === 3) {
    const report = await reviewFirstStart(directory, ...values);
    if (report.status === "blocked") process.exitCode = 4;
    return report;
  }
  fail(
    "Expected export <new-directory> <linux/amd64|linux/arm64> <server-tag> <init-tag>, verify/preflight/verify-loaded <directory> <manifest-sha256>, ready-kit <directory> <manifest-sha256> <new-env-file>, or review-first-start <directory> <manifest-sha256> <env-file> <new-project>",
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
