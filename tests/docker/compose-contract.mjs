import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const [project, mode, renderedFile, archiveName] = process.argv.slice(2);
assert.match(project, /^arrpilot-(?:compose|offline-kit)-[a-z0-9]+$/);
assert.ok(["base", "overlay", "kit", "kit-recovery"].includes(mode));
assert.ok(renderedFile, "Expected a completed Compose rendering file");
// The CI shell may create a nonblocking stdin pipe; use the complete file
// rather than performing a synchronous read on an inherited descriptor.
const model = JSON.parse(readFileSync(renderedFile, "utf8"));
assert.equal(model.name, project);
const kit = mode === "kit" || mode === "kit-recovery";
const recovery = mode === "kit-recovery";
const jobs = {
  "backup-rehearsal": "backup",
  "preview-recovery": "preview",
  "doctor-recovery": "doctor",
  "coverage-recovery": "coverage",
  "retention-recovery": "retention",
  "restore-rehearsal": "restore",
};
if (recovery) {
  assert.match(archiveName, /^arrpilot-offline-kit-[a-z0-9]+-archive$/u);
  const archives = model.volumes["fixture-archive"];
  assert.equal(archives.name, archiveName);
  assert.equal(archives.external, true);
  assert.ok(!archives.driver_opts && !archives.driver);
}
assert.deepEqual(
  Object.keys(model.services).sort(),
  kit
    ? [
        "first-run",
        "operator",
        "server",
        ...(recovery ? Object.keys(jobs) : []),
      ].sort()
    : ["first-run", "server"],
);
assert.deepEqual(
  Object.keys(model.volumes).sort(),
  recovery ? ["fixture-archive", "fixture-data"] : ["fixture-data"],
);
assert.deepEqual(Object.keys(model.networks ?? {}), []);

const repo = fileURLToPath(new URL("../../", import.meta.url));
const volume = model.volumes["fixture-data"];
assert.equal(volume.name, project + "_fixture-data");
assert.ok(!volume.external && !volume.driver_opts);
assert.ok(!volume.driver || volume.driver === "local");

for (const [name, service] of Object.entries(model.services)) {
  assert.equal(service.network_mode, "none");
  assert.equal(service.user, "10001:10001");
  assert.equal(service.read_only, true);
  assert.equal(service.init, true);
  assert.deepEqual(service.cap_drop, ["ALL"]);
  assert.deepEqual(service.security_opt, ["no-new-privileges:true"]);
  assert.deepEqual(service.tmpfs, ["/tmp:rw,noexec,nosuid,nodev,size=64m"]);
  assert.equal(service.pull_policy, "never");
  assert.equal(service.restart, "no");
  assert.ok(["1m0s", "1m", "60s"].includes(service.stop_grace_period));
  assert.ok(!service.privileged);
  for (const field of [
    "ports",
    "networks",
    "devices",
    "cap_add",
    "depends_on",
    "secrets",
    "env_file",
  ]) {
    assert.equal(Object.keys(service[field] ?? {}).length, 0, field);
  }
  if (name in jobs) {
    assert.equal(service.image, process.env.ARRPILOT_LOCAL_INIT_IMAGE);
    assert.deepEqual(service.profiles, ["recovery"]);
    assert.deepEqual(service.environment ?? {}, {});
    assert.deepEqual(service.entrypoint, [
      "node",
      "/workspace/packages/database/tools/local-recovery-image.mjs",
      "--kit-" + jobs[name],
    ]);
    assert.deepEqual(service.command, []);
    assert.deepEqual(service.logging, { driver: "none" });
    for (const field of ["build", "container_name", "pid", "ipc"])
      assert.equal(service[field] ?? undefined, undefined, field);
    assert.deepEqual(
      service.volumes.map(({ type, source, target, read_only, ...extras }) => {
        assert.equal(type, "volume");
        assert.ok(!extras.bind);
        const noCopy =
          name === "backup-rehearsal"
            ? source === "fixture-data"
            : source === "fixture-archive";
        assert.deepEqual(extras.volume ?? {}, noCopy ? { nocopy: true } : {});
        return [source, target, read_only ?? false];
      }),
      [
        ...([
          "preview-recovery",
          "doctor-recovery",
          "coverage-recovery",
          "retention-recovery",
        ].includes(name)
          ? []
          : [["fixture-data", "/var/lib/arrpilot", false]]),
        [
          "fixture-archive",
          "/var/lib/arrpilot-archive",
          name !== "backup-rehearsal",
        ],
      ],
    );
    continue;
  }
  if (kit) {
    for (const field of ["build", "container_name", "pid", "ipc"]) {
      // An omitted field may be represented as null by some Compose versions.
      assert.equal(service[field] ?? undefined, undefined, field);
    }
    if (name === "operator") {
      assert.deepEqual(service.entrypoint, [
        "node",
        "/app/apps/server/dist/local-admin.js",
      ]);
      assert.deepEqual(service.command, ["--help"]);
      assert.equal(service.logging?.driver, "none");
      assert.deepEqual(service.logging?.options ?? {}, {});
    } else {
      assert.equal(service.entrypoint ?? undefined, undefined);
      assert.equal(service.command ?? undefined, undefined);
      assert.equal(service.logging?.driver, "json-file");
    }
  } else {
    assert.equal(resolve(service.build.context), resolve(repo));
  }
  assert.equal(service.volumes.length, 1);
  const [mount] = service.volumes;
  assert.equal(mount.type, "volume");
  assert.equal(mount.source, "fixture-data");
  assert.equal(mount.target, "/var/lib/arrpilot");
  assert.ok(
    !mount.read_only && !mount.bind && !Object.keys(mount.volume ?? {}).length,
  );
  assert.equal(
    service.labels?.["org.arrpilot.local-smoke"],
    mode === "overlay" ? "true" : undefined,
    name,
  );
}

const server = model.services.server;
assert.equal(server.image, process.env.ARRPILOT_LOCAL_SERVER_IMAGE);
if (!kit) assert.equal(server.build.target, "runtime");
assert.deepEqual(server.profiles ?? [], []);
assert.deepEqual(server.environment, {
  ARRPILOT_DATABASE_FILE: "/var/lib/arrpilot/data/arrpilot.sqlite",
  ARRPILOT_PORT: "3451",
});

const initializer = model.services["first-run"];
assert.equal(initializer.image, process.env.ARRPILOT_LOCAL_INIT_IMAGE);
if (!kit) assert.equal(initializer.build.target, "local-init");
assert.deepEqual(initializer.profiles, ["maintenance"]);
assert.deepEqual(initializer.environment ?? {}, {});

if (kit) {
  const operator = model.services.operator;
  assert.equal(operator.image, server.image);
  assert.deepEqual(operator.profiles, ["operator"]);
  assert.deepEqual(operator.environment, {
    ARRPILOT_DATABASE_FILE: server.environment.ARRPILOT_DATABASE_FILE,
  });
}
