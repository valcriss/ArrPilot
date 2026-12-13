import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";

import { reviewInstallationCompose } from "../../docker/installation-preflight.mjs";

function model() {
  const security = {
    network_mode: "none",
    pull_policy: "never",
    restart: "no",
    user: "10001:10001",
    init: true,
    read_only: true,
    cap_drop: ["ALL"],
    security_opt: ["no-new-privileges:true"],
    tmpfs: ["/tmp:rw,noexec,nosuid,nodev,size=64m"],
    stop_grace_period: "1m0s",
    logging: {
      driver: "json-file",
      options: { "max-size": "10m", "max-file": "5" },
    },
    volumes: [
      {
        type: "volume",
        source: "installation-data",
        target: "/var/lib/arrpilot",
      },
    ],
    entrypoint: null,
    command: null,
  };
  return {
    name: "arrpilot-install-test",
    services: {
      server: {
        ...JSON.parse(JSON.stringify(security)),
        image: "arrpilot-local:smoke",
        profiles: ["preflight"],
        environment: {
          ARRPILOT_DATABASE_FILE: "/var/lib/arrpilot/data/arrpilot.sqlite",
          ARRPILOT_PORT: "8080",
        },
      },
      operator: {
        ...JSON.parse(JSON.stringify(security)),
        image: "arrpilot-local:smoke",
        profiles: ["operator"],
        entrypoint: ["node", "/app/apps/server/dist/local-admin.js"],
        command: ["--help"],
        logging: { driver: "none" },
        environment: {
          ARRPILOT_DATABASE_FILE: "/var/lib/arrpilot/data/arrpilot.sqlite",
        },
      },
      "first-run": {
        ...JSON.parse(JSON.stringify(security)),
        image: "arrpilot-local:init",
        profiles: ["maintenance"],
      },
    },
    volumes: {
      "installation-data": { name: "arrpilot-install-test_installation-data" },
    },
  };
}

test("recognizes an isolated plan without asserting deployment readiness", () => {
  const data = model();
  const expected = {
    status: "isolated-plan",
    checks: {
      project: true,
      services: true,
      images: true,
      isolation: true,
      volume: true,
      settings: true,
    },
    readiness: "not-assessed",
  };
  assert.deepEqual(reviewInstallationCompose(data), expected);
  data.services.server.image =
    "ghcr.io/valcriss/arrpilot@sha256:" + "1".repeat(64);
  data.services.operator.image = data.services.server.image;
  assert.deepEqual(reviewInstallationCompose(data), expected);
  const localRegistry = model();
  localRegistry.services.server.image = "example.invalid:5000/arrpilot:1.2.3";
  localRegistry.services.operator.image = localRegistry.services.server.image;
  assert.deepEqual(reviewInstallationCompose(localRegistry), expected);
});

test("rejects interpreted environment, mutable references, shared storage, external network and unreviewed service changes", () => {
  for (const [check, edit] of [
    [
      "project",
      (data) => {
        data.name = "INVALID";
      },
    ],
    [
      "images",
      (data) => {
        data.services.server.image = "arrpilot-local";
      },
    ],
    [
      "images",
      (data) => {
        data.services.server.image = "arrpilot-local:latest";
      },
    ],
    [
      "images",
      (data) => {
        data.services.server.image = data.services["first-run"].image;
      },
    ],
    [
      "isolation",
      (data) => {
        data.services.server.ports = [{ target: 8080, published: 8080 }];
      },
    ],
    [
      "isolation",
      (data) => {
        data.services.server.network_mode = "host";
      },
    ],
    [
      "isolation",
      (data) => {
        data.services.server.healthcheck = { disable: true };
      },
    ],
    [
      "isolation",
      (data) => {
        data.services["first-run"].command = ["alternative"];
      },
    ],
    [
      "isolation",
      (data) => {
        data.services["first-run"].cap_add = ["NET_ADMIN"];
      },
    ],
    [
      "isolation",
      (data) => {
        data.services.server.pull_policy = "always";
      },
    ],
    [
      "isolation",
      (data) => {
        data.services.operator.logging.driver = "json-file";
      },
    ],
    [
      "settings",
      (data) => {
        data.services.operator.environment.ARRPILOT_ENCRYPTION_KEY_FILE =
          "/must/not/be/preconfigured";
      },
    ],
    [
      "volume",
      (data) => {
        data.volumes["installation-data"].external = true;
      },
    ],
    [
      "volume",
      (data) => {
        data.services.server.volumes[0].type = "bind";
      },
    ],
    [
      "volume",
      (data) => {
        data.services["first-run"].volumes[0].read_only = true;
      },
    ],
    [
      "volume",
      (data) => {
        data.volumes["installation-data"].name = "old-volume";
      },
    ],
    [
      "services",
      (data) => {
        data.services["first-run"].profiles = [];
      },
    ],
    [
      "services",
      (data) => {
        data.services.proxy = {};
      },
    ],
    [
      "settings",
      (data) => {
        data.services.server.environment.ARRPILOT_PORT = "65536";
      },
    ],
    [
      "settings",
      (data) => {
        data.services.server.environment.ARRPILOT_ENCRYPTION_KEY =
          "must-not-echo";
      },
    ],
  ]) {
    const data = model();
    edit(data);
    const report = reviewInstallationCompose(data);
    assert.equal(report.status, "needs-review", check);
    assert.equal(report.checks[check], false, check);
    assert.equal(report.readiness, "not-assessed");
  }
  assert.equal(reviewInstallationCompose(null).status, "needs-review");
});

test("CLI separates configuration failures from unreadable input without echoing any contents", () => {
  const tmp = mkdtempSync(join(tmpdir(), "arrpilot-test-installation-"));
  const file = join(tmp, "private-example.json");
  const script = fileURLToPath(
    new URL("../../docker/installation-preflight.mjs", import.meta.url),
  );
  const run = () =>
    spawnSync(process.execPath, [script, file], { encoding: "utf8" });
  try {
    writeFileSync(file, JSON.stringify(model()));
    assert.equal(run().status, 0);
    const data = model();
    const marker = "must-not-echo-private-value";
    data.services.server.environment.ARRPILOT_SECRET = marker;
    writeFileSync(file, JSON.stringify(data));
    const rejected = run();
    assert.equal(rejected.status, 1);
    assert.equal(JSON.parse(rejected.stdout).checks.settings, false);
    assert.ok(!(rejected.stdout + rejected.stderr).includes(marker));
    assert.ok(!(rejected.stdout + rejected.stderr).includes(file));
    writeFileSync(file, marker);
    assert.deepEqual(
      [run().status, run().stdout, run().stderr],
      [2, "", "Installation configuration unavailable or invalid.\n"],
    );
    writeFileSync(file, " ".repeat(65_537));
    assert.equal(run().status, 2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
