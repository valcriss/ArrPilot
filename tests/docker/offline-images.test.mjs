import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import process from "node:process";
import { test } from "node:test";
import {
  exportBundle,
  exportPrivateKit,
  preflightBundle,
  verifyLoadedBundle,
  prepareKitEnvironment,
  preparePrivateKitEnvironment,
  receivePrivateKit,
  reviewFirstStart,
  reviewRunningKit,
  reviewKitReadiness,
  validAlias,
  verifyBundle,
} from "../../docker/test-kit/offline-images.mjs";

const server = "arrpilot-local:smoke";
const initializer = "arrpilot-local:init";
const a = "sha256:" + "1".repeat(64);
const b = "sha256:" + "2".repeat(64);
const platform = "linux/amd64";
const revision = "a".repeat(40);
const archive = "images.tar";
const manifestFile = "images.manifest.json";

function fixtureDocker({
  ids = new Map([
    [server, a],
    [initializer, b],
  ]),
  arch = "amd64",
  savePlatform = platform,
  daemon = "linux/x86_64",
  endpoint = "unix:///var/run/docker.sock",
  imageRevision = revision,
  initializerRevision = imageRevision,
  initializerRole = "initializer",
  changeAfterSave = false,
  failSave = false,
} = {}) {
  const calls = [];
  let saved = false;
  const run = async (args) => {
    calls.push(args);
    const [noun, verb] = args;
    if (noun === "context") return verb === "show" ? "default" : endpoint;
    if (noun === "info") return daemon;
    if (verb === "save") {
      assert.deepEqual(args.slice(0, 5), [
        "image",
        "save",
        "--platform",
        savePlatform,
        "--output",
      ]);
      assert.deepEqual(args.slice(6), [server, initializer]);
      await writeFile(args[5], "fixture image bytes\n");
      if (failSave) throw new Error("fixture save failure");
      saved = true;
      return "";
    }
    assert.equal(verb, "inspect");
    const ref = args.at(-1);
    const id = saved && changeAfterSave && ref === server ? b : ids.get(ref);
    if (!id)
      throw Object.assign(new Error("not found"), {
        stderr: "Error response from daemon: No such image: " + ref,
      });
    return JSON.stringify({
      Id: id,
      Os: "linux",
      Architecture: arch,
      Config: {
        Labels: {
          "org.opencontainers.image.revision":
            ref === server ? imageRevision : initializerRevision,
          "org.arrpilot.kit.role": ref === server ? "server" : initializerRole,
        },
      },
    });
  };
  return { run, calls };
}

async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-offline-images-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test("exports exactly the two fixture images and binds a separately verified manifest to the tar", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "out");
  const { run } = fixtureDocker();
  const exported = await exportBundle(
    target,
    platform,
    server,
    initializer,
    run,
  );
  assert.deepEqual(
    (await readdir(target)).sort(),
    [manifestFile, archive].sort(),
  );
  const verified = await verifyBundle(target, exported.manifestSha256);
  assert.equal(verified.platform, platform);
  assert.equal(verified.revision, revision);
  assert.equal(verified.format, "arrpilot-offline-images-v2");
  assert.deepEqual(verified.server, { ref: server, id: a });
  assert.deepEqual(verified.initializer, { ref: initializer, id: b });
  await assert.rejects(
    exportBundle(target, platform, server, initializer, run),
    { code: "EEXIST" },
  );
  assert.deepEqual(
    await verifyBundle(target, exported.manifestSha256),
    verified,
  );
  await assert.rejects(
    verifyBundle(target, "f".repeat(64)),
    /Manifest SHA-256 does not match/,
  );
  const data = await readFile(join(target, archive));
  data[0] ^= 0xff;
  await writeFile(join(target, archive), data);
  await assert.rejects(
    verifyBundle(target, exported.manifestSha256),
    /Image archive integrity check failed/,
  );
});

test("exports an exact private kit and the independent hashes without loading or starting images", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "export");
  const actualRevision = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: new URL("../../", import.meta.url),
    encoding: "utf8",
  }).trim();
  const { run, calls } = fixtureDocker({ imageRevision: actualRevision });
  const result = await exportPrivateKit(
    target,
    platform,
    server,
    initializer,
    actualRevision,
    run,
  );
  assert.equal(result.status, "private-kit-exported");
  assert.equal(result.revision, actualRevision);
  assert.equal(result.platform, platform);
  assert.equal(
    (await verifyBundle(target, result.manifestSha256)).revision,
    actualRevision,
  );
  assert.equal(
    createHash("sha256")
      .update(await readFile(join(target, "private-read.zip")))
      .digest("hex"),
    result.kitSha256,
  );
  assert.deepEqual(
    (await readdir(target)).sort(),
    [archive, manifestFile, "private-read.zip"].sort(),
  );
  assert.equal((await stat(target)).mode & 0o777, 0o700);
  assert.equal(
    calls.some(
      ([command, sub]) =>
        command === "run" ||
        (command === "image" && ["load", "pull", "push"].includes(sub)),
    ),
    false,
  );
  await assert.rejects(
    exportPrivateKit(
      target,
      platform,
      server,
      initializer,
      actualRevision,
      run,
    ),
    { code: "EEXIST" },
  );
  assert.equal(
    (await verifyBundle(target, result.manifestSha256)).revision,
    actualRevision,
  );
});

test("rejects a mismatched revision before saving and cleans only its own failed destination", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "export");
  const { run, calls } = fixtureDocker();
  await assert.rejects(
    exportPrivateKit(
      target,
      platform,
      server,
      initializer,
      "b".repeat(40),
      run,
    ),
    /must match/,
  );
  assert.equal(
    calls.some(([command, sub]) => command === "image" && sub === "save"),
    false,
  );
  await assert.rejects(stat(target), { code: "ENOENT" });
  // The fake image revision is syntactically valid but is not a commit.
  await assert.rejects(
    exportPrivateKit(target, platform, server, initializer, revision, run),
    /ZIP could not be built/,
  );
  await assert.rejects(stat(target), { code: "ENOENT" });
});

test("checks receiver platform and alias collisions without loading anything", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "out");
  const initial = fixtureDocker();
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    initial.run,
  );
  for (const ids of [
    new Map(),
    new Map([
      [server, a],
      [initializer, b],
    ]),
  ]) {
    const receiver = fixtureDocker({ ids });
    const result = await preflightBundle(target, manifestSha256, receiver.run);
    assert.equal(result.platform, platform);
    assert.ok(
      receiver.calls.every(
        (args) => !args.includes("load") && !args.includes("save"),
      ),
    );
  }
  await assert.rejects(
    preflightBundle(
      target,
      manifestSha256,
      fixtureDocker({ daemon: "linux/aarch64" }).run,
    ),
    /platform does not match/,
  );
  await assert.rejects(
    preflightBundle(
      target,
      manifestSha256,
      fixtureDocker({ ids: new Map([[server, b]]) }).run,
    ),
    /alias already points/,
  );
});

test("fails closed on a malformed manifest, path change, save failure, or incorrect image choices", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "out");
  for (const invalid of [
    "arrpilot-local",
    "arrpilot-local:latest",
    "registry.example:tag",
    "--output",
  ])
    assert.equal(validAlias(invalid), false);
  await assert.rejects(
    exportBundle(target, platform, server, server, fixtureDocker().run),
    /two distinct/,
  );
  await assert.rejects(
    exportBundle(
      target,
      platform,
      server,
      initializer,
      fixtureDocker({ arch: "arm64" }).run,
    ),
    /platform or identity/,
  );
  await assert.rejects(
    exportBundle(
      target,
      platform,
      server,
      initializer,
      fixtureDocker({ changeAfterSave: true }).run,
    ),
    /alias changed/,
  );
  await assert.rejects(
    exportBundle(
      target,
      platform,
      server,
      initializer,
      fixtureDocker({ failSave: true }).run,
    ),
    /save failure/,
  );
  assert.deepEqual(await readdir(parent), []);
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    fixtureDocker().run,
  );
  await rm(join(target, archive));
  await writeFile(join(parent, "unrelated"), "fixture image bytes\n");
  await symlink(join(parent, "unrelated"), join(target, archive));
  await assert.rejects(verifyBundle(target, manifestSha256), /regular file/);
  const bytes = JSON.stringify({ format: "future" });
  const sha = createHash("sha256").update(bytes).digest("hex");
  await writeFile(join(target, manifestFile), bytes);
  await assert.rejects(
    verifyBundle(target, sha),
    /Unsupported or invalid manifest/,
  );
});

test("writes a fresh Compose environment only after checking both already loaded image IDs", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "out");
  const env = join(parent, "images.env");
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    fixtureDocker().run,
  );
  await assert.rejects(
    prepareKitEnvironment(
      target,
      manifestSha256,
      env,
      fixtureDocker({ ids: new Map() }).run,
    ),
    /must be loaded/,
  );
  await assert.rejects(readFile(env), { code: "ENOENT" });
  await assert.rejects(
    prepareKitEnvironment(
      target,
      manifestSha256,
      env,
      fixtureDocker({ ids: new Map([[server, b]]) }).run,
    ),
    /alias already points/,
  );
  await assert.rejects(readFile(env), { code: "ENOENT" });
  assert.deepEqual(
    await prepareKitEnvironment(
      target,
      manifestSha256,
      env,
      fixtureDocker().run,
    ),
    { status: "kit-ready", platform },
  );
  assert.equal(
    await readFile(env, "utf8"),
    "ARRPILOT_KIT_SERVER_REPOSITORY=arrpilot-local\nARRPILOT_KIT_SERVER_TAG=smoke\nARRPILOT_KIT_INIT_REPOSITORY=arrpilot-local\nARRPILOT_KIT_INIT_TAG=init\n",
  );
  await writeFile(env, "previous fixture");
  await assert.rejects(
    prepareKitEnvironment(target, manifestSha256, env, fixtureDocker().run),
    /already exists/,
  );
  assert.equal(await readFile(env, "utf8"), "previous fixture");
});

test("reports the exact installed pair without writing a kit environment or loading images", async (t) => {
  const parent = await mkdtemp(join(tmpdir(), "arrpilot-loaded-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const target = join(parent, "bundle");
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    fixtureDocker().run,
  );
  const local = fixtureDocker();
  const report = await verifyLoadedBundle(target, manifestSha256, local.run);
  assert.deepEqual(report, {
    status: "loaded-images-verified",
    platform,
    revision,
    server: { ref: server, id: a },
    initializer: { ref: initializer, id: b },
  });
  assert.deepEqual(await readdir(parent), ["bundle"]);
  await assert.rejects(
    verifyLoadedBundle(
      target,
      manifestSha256,
      fixtureDocker({ ids: new Map() }).run,
    ),
    /must be loaded/u,
  );
});

test("reviews the exact first-start environment and refuses an occupied project without starting anything", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "out");
  const envFile = join(parent, "images.env");
  const { run } = fixtureDocker();
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    run,
  );
  await prepareKitEnvironment(target, manifestSha256, envFile, run);
  const envContent = await readFile(envFile);
  const project = "arrpilot-fixture-01";
  const expected = project + "_fixture-data";
  const projectLabel = "label=com.docker.compose.project=" + project;
  let named = expected + "-other";
  let volumes = "";
  let containers = "";
  const commands = [];
  const receiver = async (args) => {
    commands.push(args);
    const key = args[3];
    if (args[0] === "volume") {
      assert.deepEqual(args.slice(0, 3), ["volume", "ls", "--filter"]);
      if (key === "name=" + expected) return named;
      assert.equal(key, projectLabel);
      return volumes;
    }
    if (args[0] === "container") {
      assert.deepEqual(args, [
        "container",
        "ls",
        "--all",
        "--filter",
        projectLabel,
        "--format",
        "{{.ID}}",
      ]);
      return containers;
    }
    return run(args);
  };
  const review = (file = envFile, name = project) =>
    reviewFirstStart(target, manifestSha256, file, name, receiver);
  assert.deepEqual(await review(), {
    status: "no-project-resources-observed",
    platform,
    images: "verified",
    revision,
    environment: "matched",
    volume: "none-observed",
    container: "none-observed",
    exclusive: false,
    runtimeBoot: "not-checked",
    effect: "none",
  });
  named += "\n" + expected;
  assert.equal((await review()).volume, "present");
  assert.equal((await review()).status, "blocked");
  named = "";
  volumes = "other-project-labeled-volume";
  assert.equal((await review()).volume, "present");
  volumes = "";
  containers = "stopped-fixture-id";
  assert.equal((await review()).container, "present");
  assert.equal((await review()).status, "blocked");
  await assert.rejects(review(envFile, "bad-project\n"), /disposable Compose/);
  const envLink = join(parent, "linked.env");
  await symlink(envFile, envLink);
  await assert.rejects(review(envLink), /regular file/);
  const ambient = "ARRPILOT_KIT_SERVER_TAG";
  const original = process.env[ambient];
  try {
    process.env[ambient] = "wrong-local-alias";
    await assert.rejects(review(), /Exported image settings/);
  } finally {
    if (original === undefined) delete process.env[ambient];
    else process.env[ambient] = original;
  }
  assert.deepEqual(await readFile(envFile), envContent);
  await writeFile(envFile, envContent.toString().replace("=smoke", "=other"));
  await assert.rejects(review(), /environment must match/);
  const allowed = new Set([
    "context show",
    "context inspect",
    "info --format",
    "volume ls",
    "container ls",
    "image inspect",
  ]);
  assert.ok(commands.every((args) => allowed.has(args.slice(0, 2).join(" "))));
});

test("refuses mixed source revisions or roles, while legacy bundles do not claim a revision", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "out");
  for (const options of [
    { initializerRevision: "b".repeat(40) },
    { initializerRole: "server" },
    { imageRevision: null },
  ]) {
    const { run, calls } = fixtureDocker(options);
    await assert.rejects(
      exportBundle(target, platform, server, initializer, run),
      /roles must match and declare the same full source revision/u,
    );
    assert.ok(calls.every((args) => !args.includes("save")));
  }
  assert.deepEqual(await readdir(parent), []);
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    fixtureDocker().run,
  );
  await assert.rejects(
    verifyLoadedBundle(
      target,
      manifestSha256,
      fixtureDocker({ initializerRevision: "b".repeat(40) }).run,
    ),
    /roles or source revision do not match/,
  );
  await assert.rejects(
    preflightBundle(
      target,
      manifestSha256,
      fixtureDocker({ initializerRole: "server" }).run,
    ),
    /roles or source revision do not match/,
  );

  const manifest = await verifyBundle(target, manifestSha256);
  const { revision: declared, ...oldFields } = manifest;
  assert.equal(declared, revision);
  const legacy =
    JSON.stringify({ ...oldFields, format: "arrpilot-offline-images-v1" }) +
    "\n";
  await writeFile(join(target, manifestFile), legacy);
  const legacySha = createHash("sha256").update(legacy).digest("hex");
  const old = await verifyLoadedBundle(
    target,
    legacySha,
    fixtureDocker({ imageRevision: null }).run,
  );
  assert.equal(old.revision, null);
  assert.equal(old.server.id, a);
  assert.equal(old.initializer.id, b);
});

test("binds a healthy isolated container to the exact verified kit without claiming readiness", async (t) => {
  const parent = await setup(t);
  const target = join(parent, "exported");
  const env = join(parent, "kit.env");
  const { run } = fixtureDocker();
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    run,
  );
  await prepareKitEnvironment(target, manifestSha256, env, run);
  const project = "arrpilot-observed-kit";
  const name = project + "_fixture-data";
  const id = "e".repeat(64);
  const exact = {
    id,
    image: a,
    project,
    service: "server",
    user: "10001:10001",
    network: "none",
    readOnly: true,
    privileged: false,
    ports: {},
    publishAll: false,
    capAdd: null,
    capDrop: ["ALL"],
    security: ["no-new-privileges:true"],
    mounts: [
      {
        Type: "volume",
        Name: name,
        Destination: "/var/lib/arrpilot",
        RW: true,
      },
    ],
    state: "running",
    startedAt: "2026-12-16T02:45:00.000000000Z",
    restarts: 0,
    health: "healthy",
  };
  const expectedVolume = {
    name,
    project,
    volume: "fixture-data",
    driver: "local",
    scope: "local",
    options: null,
  };
  let volume = expectedVolume;
  let listed = id;
  let result = exact;
  let reads = 0;
  let race = false;
  let probeOutput = "not-ready";
  let probes = 0;
  const inspectOnly = async (args) => {
    if (args[1] === "exec") {
      assert.deepEqual(args, [
        "container",
        "exec",
        "--user",
        "10001:10001",
        id,
        "node",
        "/app/docker/local-readiness-probe.mjs",
      ]);
      probes++;
      if (probeOutput === null) throw new Error("local process disappeared");
      return probeOutput;
    }
    assert.ok(["ls", "inspect", "show", "--format"].includes(args[1]));
    if (args[0] === "container" && args[1] === "ls") return listed;
    if (args[0] === "volume" && args[1] === "ls") return name;
    if (args[0] === "container") {
      assert.equal(args.at(-1), id);
      reads++;
      return JSON.stringify(
        race && reads % 2 === 0 ? { ...result, restarts: 1 } : result,
      );
    }
    if (args[0] === "volume") {
      assert.equal(args.at(-1), name);
      return JSON.stringify(volume);
    }
    return run(args);
  };
  const review = () =>
    reviewRunningKit(target, manifestSha256, env, project, inspectOnly);
  assert.deepEqual(await review(), {
    status: "isolated-kit-running-observed",
    reason: "exact-runtime-and-volume",
    platform,
    revision,
    images: "verified",
    environment: "matched",
    liveness: "docker-healthy",
    applicationReadiness: "not-checked",
    exclusive: false,
    effect: "none",
  });
  for (const [altered, reason] of [
    [{ image: b }, "runtime-identity-mismatch"],
    [{ service: "operator" }, "runtime-identity-mismatch"],
    [
      { mounts: [...exact.mounts, { Type: "bind" }] },
      "runtime-volume-mismatch",
    ],
    [
      { ports: { "3451/tcp": [{ HostPort: "3451" }] } },
      "runtime-isolation-mismatch",
    ],
    [{ network: "bridge" }, "runtime-isolation-mismatch"],
    [{ capAdd: ["NET_ADMIN"] }, "runtime-isolation-mismatch"],
    [{ user: "0" }, "runtime-isolation-mismatch"],
    [{ state: "exited" }, "container-not-running"],
    [{ health: "starting" }, "no-healthy-process-observed"],
  ]) {
    result = { ...exact, ...altered };
    const observed = await review();
    assert.equal(observed.status, "blocked");
    assert.equal(observed.reason, reason);
    assert.equal(observed.applicationReadiness, "not-checked");
  }
  result = exact;
  volume = { ...expectedVolume, options: { type: "nfs" } };
  assert.equal((await review()).reason, "runtime-volume-mismatch");
  volume = expectedVolume;
  listed = "";
  assert.equal((await review()).reason, "no-project-container");
  listed = id + "\n" + "f".repeat(64);
  assert.equal((await review()).reason, "unexpected-project-resources");
  listed = id;
  race = true;
  reads = 0;
  assert.equal((await review()).reason, "runtime-changed-during-review");
  assert.equal(probes, 0);
  race = false;
  const readiness = () =>
    reviewKitReadiness(target, manifestSha256, env, project, inspectOnly);
  assert.deepEqual(await readiness(), {
    status: "kit-readiness-observed",
    reason: "exact-runtime-and-volume",
    platform,
    revision,
    images: "verified",
    environment: "matched",
    liveness: "docker-healthy",
    applicationReadiness: "not-ready",
    exclusive: false,
    effect: "none",
  });
  for (const unexpected of ["ready", "not-ready\nextra", null]) {
    probeOutput = unexpected;
    assert.equal((await readiness()).applicationReadiness, "unverified");
  }
  assert.equal(probes, 4);
  result = { ...exact, state: "exited" };
  assert.equal((await readiness()).applicationReadiness, "not-checked");
  result = { ...exact, network: "bridge" };
  assert.equal((await readiness()).reason, "runtime-isolation-mismatch");
  assert.equal(probes, 4);
  result = exact;
  race = true;
  reads = 0;
  assert.equal((await readiness()).reason, "runtime-changed-during-review");
  assert.equal(probes, 5);
});

test("the packaged probe recognizes only the exact current loopback readiness contract", async () => {
  const { observeLocalReadiness } =
    await import("../../docker/local-readiness-probe.mjs");
  const calls = [];
  const json = (body, status = 503) =>
    new globalThis.Response(body, {
      status,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  const result = await observeLocalReadiness(
    "127.0.0.1",
    3451,
    async (url, options) => {
      calls.push(url);
      assert.equal(options.method, "GET");
      assert.equal(options.redirect, "error");
      assert.equal(options.headers.Accept, "application/json");
      assert.ok(options.signal instanceof globalThis.AbortSignal);
      return json('{"status":"not_ready"}');
    },
  );
  assert.equal(result, "not-ready");
  assert.deepEqual(calls, ["http://127.0.0.1:3451/health/ready"]);
  const never = () => assert.fail("invalid inputs should not be requested");
  assert.equal(
    await observeLocalReadiness("0.0.0.0", 3451, never),
    "unverified",
  );
  assert.equal(
    await observeLocalReadiness("127.0.0.1", 65536, never),
    "unverified",
  );
  for (const fake of [
    () => json('{"status":"not_ready","details":"local-secret"}'),
    () => json('{"status":"not_ready"}', 200),
    () => json('{"status":"ready"}', 200),
    () => json('{"status":"not_ready"}' + " ".repeat(128)),
    () => json('{"status":', 503),
    () => new globalThis.Response('{"status":"not_ready"}', { status: 503 }),
    () => {
      throw new Error("unexpected local error");
    },
  ])
    assert.equal(
      await observeLocalReadiness("127.0.0.1", 3451, fake),
      "unverified",
    );
});

test("prepares exact private trial image references after matching revision and identity checks", async (t) => {
  const root = await setup(t);
  const target = join(root, "transfer");
  const extracted = join(root, "extracted");
  const env = join(extracted, ".env");
  const { run } = fixtureDocker();
  const { manifestSha256 } = await exportBundle(
    target,
    platform,
    server,
    initializer,
    run,
  );
  await mkdir(extracted);
  await writeFile(join(extracted, "REVISION"), "b".repeat(40) + "\n");
  await assert.rejects(
    preparePrivateKitEnvironment(target, manifestSha256, extracted, run),
    /revision does not match/u,
  );
  await assert.rejects(stat(env), { code: "ENOENT" });
  await writeFile(join(extracted, "REVISION"), revision + "\n");
  for (const bad of [
    fixtureDocker({ ids: new Map([[server, a]]) }),
    fixtureDocker({ imageRevision: "b".repeat(40) }),
    fixtureDocker({ endpoint: "ssh://example.invalid" }),
  ]) {
    await assert.rejects(
      preparePrivateKitEnvironment(target, manifestSha256, extracted, bad.run),
    );
    assert.ok(
      bad.calls.every(([noun, verb]) => noun !== "image" || verb === "inspect"),
    );
    await assert.rejects(stat(env), { code: "ENOENT" });
  }
  const symlinked = join(root, "linked");
  await symlink(extracted, symlinked);
  await assert.rejects(
    preparePrivateKitEnvironment(target, manifestSha256, symlinked, run),
    /extracted kit directory/u,
  );
  assert.deepEqual(
    await preparePrivateKitEnvironment(target, manifestSha256, extracted, run),
    {
      status: "private-kit-environment-prepared",
      platform,
      revision,
    },
  );
  assert.equal((await stat(env)).mode & 0o777, 0o600);
  assert.equal(
    await readFile(env, "utf8"),
    `ARRPILOT_INSTALL_SERVER_IMAGE=${server}\nARRPILOT_INSTALL_INIT_IMAGE=${initializer}\nARRPILOT_INSTALL_INTERNAL_PORT=8080\n`,
  );
  await writeFile(env, "keep user settings\n");
  await assert.rejects(
    preparePrivateKitEnvironment(target, manifestSha256, extracted, run),
    /already exists/u,
  );
  assert.equal(await readFile(env, "utf8"), "keep user settings\n");
});

const nativeArch = process.arch === "arm64" ? "arm64" : "amd64";
const nativePlatform = "linux/" + nativeArch;
function nativeFixtureDocker(options = {}) {
  return fixtureDocker({
    arch: nativeArch,
    daemon: nativePlatform,
    savePlatform: nativePlatform,
    ...options,
  });
}

test("preflights and receives a private kit using two scripts outside a checkout", async (t) => {
  const root = await setup(t);
  const trustedTools = join(root, "trusted-tools", "docker");
  await mkdir(join(trustedTools, "test-kit"), { recursive: true });
  const receiverPath = join(trustedTools, "test-kit", "offline-images.mjs");
  const builder = new URL(
    "../../docker/build-private-read-kit.py",
    import.meta.url,
  );
  await copyFile(builder, join(trustedTools, "build-private-read-kit.py"));
  await copyFile(
    new URL("../../docker/test-kit/offline-images.mjs", import.meta.url),
    receiverPath,
  );
  const receiver = await import(pathToFileURL(receiverPath).href);
  const target = join(root, "transfer");
  const { manifestSha256 } = await exportBundle(
    target,
    nativePlatform,
    server,
    initializer,
    nativeFixtureDocker().run,
  );
  const kit = join(target, "private-read.zip");
  execFileSync("python3", [
    fileURLToPath(builder),
    kit,
    "--revision",
    revision,
  ]);
  const kitSha = createHash("sha256")
    .update(await readFile(kit))
    .digest("hex");
  const before = (await readdir(target)).sort();
  const ids = new Map();
  const local = nativeFixtureDocker({ ids });
  assert.deepEqual(
    await receiver.preflightPrivateKit(target, manifestSha256, kitSha, {
      run: local.run,
    }),
    {
      status: "private-kit-preflight-passed",
      platform: nativePlatform,
      revision,
    },
  );
  assert.ok(local.calls.length > 0);
  assert.ok(
    local.calls.every(([noun, verb]) => noun !== "image" || verb === "inspect"),
  );
  for (const [manifest, zip] of [
    [manifestSha256, "0".repeat(64)],
    ["0".repeat(64), kitSha],
  ]) {
    await assert.rejects(
      receiver.preflightPrivateKit(target, manifest, zip, {
        run: () => assert.fail("an invalid artifact must not reach Docker"),
      }),
    );
  }
  assert.deepEqual((await readdir(target)).sort(), before);
  assert.deepEqual((await readdir(root)).sort(), ["transfer", "trusted-tools"]);
  const destination = join(root, "received");
  const report = (path) =>
    receiver.preflightPrivateKit(target, manifestSha256, kitSha, {
      run: local.run,
      destination: path,
    });
  assert.deepEqual(await report(destination), {
    status: "private-kit-preflight-passed",
    platform: nativePlatform,
    revision,
    next: "receive-new",
  });
  const extracted = join(root, "extracted");
  execFileSync("python3", [
    fileURLToPath(builder),
    kit,
    "--revision",
    revision,
    "--sha256",
    kitSha,
    "--extract-to",
    extracted,
  ]);
  assert.equal((await report(extracted)).next, "resume-extracted");
  await assert.rejects(stat(join(extracted, ".env")), { code: "ENOENT" });
  await writeFile(join(extracted, "not-in-the-original"), "local-only");
  assert.equal((await report(extracted)).next, "destination-occupied");
  assert.equal(
    await readFile(join(extracted, "not-in-the-original"), "utf8"),
    "local-only",
  );
  const link = join(root, "link");
  await symlink(extracted, link);
  assert.equal((await report(link)).next, "destination-occupied");
  await assert.rejects(stat(destination), { code: "ENOENT" });
  assert.ok(
    local.calls.every(([noun, verb]) => noun !== "image" || verb === "inspect"),
  );
  assert.deepEqual(
    await receiver.receivePrivateKit(
      target,
      manifestSha256,
      kitSha,
      destination,
      {
        run: local.run,
        async load() {
          assert.equal(
            await readFile(join(destination, "REVISION"), "utf8"),
            revision + "\n",
          );
          await assert.rejects(stat(join(destination, ".env")), {
            code: "ENOENT",
          });
          ids.set(server, a);
          ids.set(initializer, b);
        },
      },
    ),
    { status: "private-kit-received", platform: nativePlatform, revision },
  );
  assert.equal((await stat(join(destination, ".env"))).mode & 0o777, 0o600);
  assert.equal((await report(destination)).next, "destination-occupied");
});

test("receives only a separately verified private kit, then admits the exact loaded pair", async (t) => {
  const root = await setup(t);
  const target = join(root, "transfer");
  const destination = join(root, "received");
  const env = join(destination, ".env");
  const { manifestSha256 } = await exportBundle(
    target,
    nativePlatform,
    server,
    initializer,
    nativeFixtureDocker().run,
  );
  const kitSha = "c".repeat(64);
  const ids = new Map();
  const local = nativeFixtureDocker({ ids });
  const steps = [];
  const deps = {
    run: local.run,
    async unpack(dir, dest, imageRevision, trustedKitSha) {
      assert.deepEqual(
        [dir, dest, imageRevision, trustedKitSha],
        [target, destination, revision, kitSha],
      );
      steps.push("extract");
      await mkdir(dest);
      await writeFile(join(dest, "REVISION"), revision + "\n");
    },
    async load(handle) {
      assert.deepEqual(steps, ["extract"]);
      await assert.rejects(stat(env), { code: "ENOENT" });
      const first = Buffer.alloc(7);
      assert.equal((await handle.read(first)).bytesRead, 7);
      assert.equal(first.toString(), "fixture");
      ids.set(server, a);
      ids.set(initializer, b);
      steps.push("load");
    },
  };
  assert.deepEqual(
    await receivePrivateKit(target, manifestSha256, kitSha, destination, deps),
    { status: "private-kit-received", platform: nativePlatform, revision },
  );
  assert.deepEqual(steps, ["extract", "load"]);
  assert.equal((await stat(env)).mode & 0o777, 0o600);
  assert.match(
    await readFile(env, "utf8"),
    /SERVER_IMAGE=arrpilot-local:smoke/u,
  );
  assert.ok(
    local.calls.every(([noun, verb]) => noun !== "image" || verb === "inspect"),
  );
});

test("refuses conflicting, substituted, or unverified inputs without starting Docker import", async (t) => {
  const root = await setup(t);
  const target = join(root, "transfer");
  const destination = join(root, "received");
  const { manifestSha256 } = await exportBundle(
    target,
    nativePlatform,
    server,
    initializer,
    nativeFixtureDocker().run,
  );
  const kitSha = "c".repeat(64);
  const load = () => assert.fail("must not import");
  const unpack = () => assert.fail("must not extract");
  await assert.rejects(
    receivePrivateKit(target, manifestSha256, "missing", destination, {
      run: () => assert.fail("must not use Docker"),
      unpack,
      load,
    }),
    /kit SHA-256/u,
  );
  for (const local of [
    nativeFixtureDocker({ ids: new Map([[server, b]]) }),
    nativeFixtureDocker({ endpoint: "npipe:////./pipe/docker_engine" }),
  ]) {
    await assert.rejects(
      receivePrivateKit(target, manifestSha256, kitSha, destination, {
        run: local.run,
        unpack,
        load,
      }),
      /local alias|local Docker daemon/u,
    );
  }
  const local = nativeFixtureDocker({ ids: new Map() });
  await assert.rejects(
    receivePrivateKit(target, manifestSha256, kitSha, destination, {
      run: local.run,
      unpack: async () => {
        throw new Error("invalid ZIP");
      },
      load,
    }),
    /invalid ZIP/u,
  );
  await assert.rejects(
    receivePrivateKit(target, manifestSha256, kitSha, destination, {
      run: local.run,
      async unpack() {
        await rename(join(target, archive), join(target, "original.tar"));
        await writeFile(join(target, archive), "fixture image bytes\n");
      },
      load,
    }),
    /changed during verification/u,
  );
  await assert.rejects(stat(join(destination, ".env")), { code: "ENOENT" });
});

test("does not write the private environment when loaded metadata fails verification", async (t) => {
  const root = await setup(t);
  const target = join(root, "transfer");
  const destination = join(root, "received");
  const { manifestSha256 } = await exportBundle(
    target,
    nativePlatform,
    server,
    initializer,
    nativeFixtureDocker().run,
  );
  const ids = new Map();
  const local = nativeFixtureDocker({ ids, initializerRole: "server" });
  await assert.rejects(
    receivePrivateKit(target, manifestSha256, "c".repeat(64), destination, {
      run: local.run,
      async unpack() {
        await mkdir(destination);
        await writeFile(join(destination, "REVISION"), revision + "\n");
      },
      async load() {
        ids.set(server, a);
        ids.set(initializer, b);
      },
    }),
    /roles or source revision/u,
  );
  await assert.rejects(stat(join(destination, ".env")), { code: "ENOENT" });
});

test("rechecks an existing private kit before and after resuming a partial load", async (t) => {
  const root = await setup(t);
  const target = join(root, "transfer");
  const destination = join(root, "extracted");
  const env = join(destination, ".env");
  const { manifestSha256 } = await exportBundle(
    target,
    nativePlatform,
    server,
    initializer,
    nativeFixtureDocker().run,
  );
  await mkdir(destination, { mode: 0o700 });
  await writeFile(join(destination, "REVISION"), revision + "\n");
  const ids = new Map([[server, a]]);
  const steps = [];
  const deps = {
    resume: true,
    run: nativeFixtureDocker({ ids }).run,
    async unpack(_dir, _dest, _revision, _sha, resume) {
      assert.equal(resume, true);
      steps.push("verify");
      await assert.rejects(stat(env), { code: "ENOENT" });
      if (steps.length === 3) throw new Error("local file changed during load");
    },
    async load() {
      assert.equal(ids.has(initializer), false);
      steps.push("load");
      ids.set(initializer, b);
    },
  };
  await assert.rejects(
    receivePrivateKit(
      target,
      manifestSha256,
      "c".repeat(64),
      destination,
      deps,
    ),
    /local file changed/u,
  );
  assert.deepEqual(steps, ["verify", "load", "verify"]);
  await assert.rejects(stat(env), { code: "ENOENT" });
});
