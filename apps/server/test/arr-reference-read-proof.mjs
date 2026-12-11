import assert from "node:assert/strict";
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

export async function checkArrReferenceLists(kind, options) {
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
  const availableProfiles = await profiles();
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
