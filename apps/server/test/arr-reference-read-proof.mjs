import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { projectArrDefaultReferences } from "../dist/application/arr-default-references.js";
import {
  createLocalArrNativeProfileFixture,
  createLocalArrRootFolderFixture,
} from "../dist/infrastructure/local-arr-read-fixture.js";

function projectProfiles(profiles) {
  return (
    projectArrDefaultReferences({ profiles, folders: [] })?.profiles ?? null
  );
}

function projectFolders(folders) {
  return (
    projectArrDefaultReferences({ profiles: [], folders })?.folders ?? null
  );
}

export function createArrReferenceReader(kind, options) {
  const profiles = createLocalArrNativeProfileFixture(
    kind,
    projectProfiles,
    options,
  );
  const folders = createLocalArrRootFolderFixture(
    kind,
    projectFolders,
    options,
  );
  const refusedFolders = createLocalArrRootFolderFixture(kind, projectFolders, {
    ...options,
    key: "invalid-test-key-not-from-user",
  });
  return async (rejectFolders) => {
    try {
      return {
        profiles: await profiles(),
        folders: await (rejectFolders ? refusedFolders : folders)(),
      };
    } catch {
      return null;
    }
  };
}

// Pinned Sonarr 4.0.20.3014 seeds these sequentially from its
// ApplicationStartedEvent. The status route can respond before the final
// profile is inserted. Keep the read/parity checks strict after readiness.
export const pinnedSonarrDefaultProfileNames = Object.freeze([
  "Any",
  "SD",
  "HD-720p",
  "HD-1080p",
  "Ultra-HD",
  "HD - 720p/1080p",
]);

async function readFreshProfiles(read, expectedNames) {
  if (!expectedNames) return read();
  const expected = [...expectedNames].sort();
  const deadline = performance.now() + 5000;
  for (;;) {
    const profiles = await read();
    const names = profiles.map(({ name }) => name).sort();
    assert.equal(new Set(names).size, names.length, "Unique default profiles");
    assert.ok(
      names.every((name) => expected.includes(name)),
      "Unexpected native default quality profile",
    );
    if (names.length === expected.length) {
      assert.deepEqual(names, expected);
      return profiles;
    }
    assert.ok(
      performance.now() < deadline,
      "Native quality profile initialization did not finish",
    );
    await sleep(100);
  }
}

export async function checkArrReferenceLists(
  kind,
  options,
  expectedFreshNames,
) {
  const profiles = createLocalArrNativeProfileFixture(
    kind,
    projectProfiles,
    options,
  );
  const folders = createLocalArrRootFolderFixture(
    kind,
    projectFolders,
    options,
  );
  const availableProfiles = await readFreshProfiles(
    profiles,
    expectedFreshNames,
  );
  assert.ok(
    availableProfiles.length > 0,
    "Default native profiles must be present",
  );
  assert.deepEqual(
    await folders(),
    [],
    "A fresh instance has no configured root folders",
  );

  const denied = { ...options, key: "invalid-test-key-not-from-user" };
  let projected = 0;
  const count = (project) => (value) => {
    projected++;
    return project(value);
  };
  await assert.rejects(
    createLocalArrNativeProfileFixture(kind, count(projectProfiles), denied)(),
    { message: "Local fixture quality profiles unavailable" },
  );
  await assert.rejects(
    createLocalArrRootFolderFixture(kind, count(projectFolders), denied)(),
    { message: "Local fixture root folders unavailable" },
  );
  assert.equal(projected, 0, "A denied response must not reach the projection");

  assert.deepEqual(await profiles(), availableProfiles);
  assert.deepEqual(await folders(), []);
  return availableProfiles;
}
