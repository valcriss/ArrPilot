import assert from "node:assert/strict";
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inspectLocalRecoveryTarget } from "../src/local-recovery-target.mjs";

async function fixture(t) {
  const parent = await realpath(tmpdir());
  const path = await mkdtemp(join(parent, "arrpilot-target-"));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}

test("observes an empty mount or its empty data directory without creating anything", async (t) => {
  const root = await fixture(t);
  assert.deepEqual(await inspectLocalRecoveryTarget(root), {
    status: "observed-empty",
    layout: "empty-volume",
    exclusive: false,
    effect: "none",
  });
  assert.deepEqual(await readdir(root), []);
  const data = join(root, "data");
  await mkdir(data);
  assert.deepEqual(await inspectLocalRecoveryTarget(root), {
    status: "observed-empty",
    layout: "empty-data-directory",
    exclusive: false,
    effect: "none",
  });
  assert.deepEqual(await readdir(data), []);
});

test("refuses a populated target without leaking names or modifying files", async (t) => {
  for (const name of [
    "arrpilot.sqlite",
    "arrpilot.sqlite-wal",
    "arrpilot.sqlite.arrpilot-maintenance.lock",
    "other-entry",
  ]) {
    const root = await fixture(t);
    const data = join(root, "data");
    await mkdir(data);
    const artifact = join(data, name);
    await writeFile(artifact, "not read by the inspection");
    assert.deepEqual(await inspectLocalRecoveryTarget(root), {
      status: "blocked",
      reason: "volume-not-empty",
      exclusive: false,
      effect: "none",
    });
    assert.equal(
      await readFile(artifact, "utf8"),
      "not read by the inspection",
    );
    assert.deepEqual(await readdir(data), [name]);
  }
});

test("does not follow a linked data directory or an unsafe mount path", async (t) => {
  const root = await fixture(t);
  const external = await fixture(t);
  await symlink(external, join(root, "data"), "dir");
  assert.equal(
    (await inspectLocalRecoveryTarget(root)).reason,
    "unsafe-volume",
  );
  assert.equal(
    (await inspectLocalRecoveryTarget(join(root, "data"))).reason,
    "unsafe-volume",
  );
  assert.equal(
    (await inspectLocalRecoveryTarget(root + "/../")).reason,
    "unsafe-volume",
  );
  assert.equal((await inspectLocalRecoveryTarget("/")).reason, "unsafe-volume");
  assert.equal(
    (await inspectLocalRecoveryTarget(join(root, "missing"))).reason,
    "volume-unavailable",
  );
});
