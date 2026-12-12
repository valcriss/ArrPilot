import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import {
  createDatedRecoveryArchive,
  preflightDatedRecoveryArchive,
  restoreDatedRecoveryArchive,
} from "../src/local-recovery-collection.mjs";
import { checkLocalRecoveryKeys } from "../src/local-recovery-keys.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const at = Date.parse("2026-12-13T23:10:00Z");
const base = "installation-v1";
const totp = {
  purpose: "totp",
  ownerId: "test-owner",
  recordId: "test-factor",
};
const draft = {
  purpose: "arr-api-key",
  ownerId: "arrpilot-instance",
  recordId: "test-arr",
};

function fixtureVault(fill = 42, keyId = base) {
  const key = Buffer.alloc(32, fill);
  try {
    return createSecretEnvelope(keyId, new Map([[keyId, key]]));
  } finally {
    key.fill(0);
  }
}

async function setup(t) {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-keys-"));
  const root = await realpath(temp);
  const collection = join(root, "archives");
  await mkdir(collection, { mode: 0o700 });
  t.after(async () => {
    await chmod(collection, 0o700);
    await rm(temp, { recursive: true, force: true });
  });
  const source = join(root, "source.sqlite");
  const restored = join(root, "restored.sqlite");
  applyMigrations(source);
  return { collection, source, restored };
}

function addFixture(
  source,
  {
    pending = false,
    totpKey = fixtureVault(),
    draftKey,
    draftCode = "synthetic-arr-token",
  } = {},
) {
  const db = new DatabaseSync(source);
  const factor = Buffer.alloc(20, 2);
  const apiKey = Buffer.from(draftCode);
  try {
    db.prepare(
      "INSERT INTO user_accounts VALUES (?, ?, 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run(totp.ownerId, "fixture@example.invalid");
    db.prepare("INSERT INTO totp_factors VALUES (?, ?, ?, 1, ?, ?)").run(
      totp.recordId,
      totp.ownerId,
      totpKey.seal(factor, totp),
      pending ? null : 2,
      pending ? null : 0,
    );
    if (draftKey) {
      db.prepare(
        "INSERT INTO arr_instances VALUES (?, 'radarr', 'Fixture', 0)",
      ).run(draft.recordId);
      db.prepare("INSERT INTO arr_instance_drafts VALUES (?, NULL, ?)").run(
        draft.recordId,
        draftKey.seal(apiKey, draft),
      );
    }
  } finally {
    factor.fill(0);
    apiKey.fill(0);
    db.close();
  }
}

test("preflights read-only and refuses to publish unless both retained secret types authenticate", async (t) => {
  const { collection, source, restored } = await setup(t);
  addFixture(source, { draftKey: fixtureVault() });
  const name = await createDatedRecoveryArchive(source, collection, at);
  const bytes = await readFile(join(collection, name));
  const loader = () => fixtureVault();
  await chmod(collection, 0o500);
  assert.equal(
    await preflightDatedRecoveryArchive(collection, name, loader),
    "keys-verified",
  );
  assert.deepEqual(await readdir(collection), [name]);
  await chmod(collection, 0o700);
  for (const [candidate, expected] of [
    [undefined, "RECOVERY_KEY_UNAVAILABLE"],
    [
      () => {
        throw new Error("Untrusted provider detail");
      },
      "RECOVERY_KEY_UNAVAILABLE",
    ],
    [() => fixtureVault(21), "RECOVERY_KEY_INCOMPATIBLE"],
    [() => fixtureVault(42, "wrong-purpose-key"), "RECOVERY_KEY_INCOMPATIBLE"],
  ]) {
    const sanitized = { code: expected, message: expected };
    await assert.rejects(
      preflightDatedRecoveryArchive(collection, name, candidate),
      sanitized,
    );
    await assert.rejects(
      restoreDatedRecoveryArchive(collection, name, restored, candidate),
      sanitized,
    );
    await assert.rejects(stat(restored), { code: "ENOENT" });
  }
  await restoreDatedRecoveryArchive(collection, name, restored, loader);
  assert.equal(await checkLocalRecoveryKeys(restored, loader), "keys-verified");
  assert.deepEqual(await readFile(join(collection, name)), bytes);
});

test("pending factors are discarded and never request an external key", async (t) => {
  const { collection, source, restored } = await setup(t);
  addFixture(source, { pending: true });
  const name = await createDatedRecoveryArchive(source, collection, at);
  let requested = 0;
  const loader = () => {
    requested++;
    return fixtureVault();
  };
  assert.equal(
    await preflightDatedRecoveryArchive(collection, name, loader),
    "keys-not-required",
  );
  await restoreDatedRecoveryArchive(collection, name, restored, loader);
  assert.equal(requested, 0);
  const db = new DatabaseSync(restored, { readOnly: true });
  try {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM totp_factors").get().n,
      0,
    );
  } finally {
    db.close();
  }
});

test("a valid first secret does not mask an incompatible draft or unusable decrypted bytes", async (t) => {
  const { collection, source, restored } = await setup(t);
  addFixture(source, { draftKey: fixtureVault(52) });
  const name = await createDatedRecoveryArchive(source, collection, at);
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, name, restored, () =>
      fixtureVault(),
    ),
    { code: "RECOVERY_KEY_INCOMPATIBLE" },
  );
  const db = new DatabaseSync(source);
  const invalid = Buffer.from("token with whitespace");
  try {
    db.prepare("UPDATE arr_instance_drafts SET api_key_envelope = ?").run(
      fixtureVault().seal(invalid, draft),
    );
  } finally {
    invalid.fill(0);
    db.close();
  }
  const after = await createDatedRecoveryArchive(source, collection, at + 1000);
  await assert.rejects(
    preflightDatedRecoveryArchive(collection, after, () => fixtureVault()),
    { code: "RECOVERY_KEY_INCOMPATIBLE" },
  );
  await assert.rejects(stat(restored), { code: "ENOENT" });
});

test("caps the number of retained secrets instead of reporting a partial check", async (t) => {
  const { source } = await setup(t);
  const db = new DatabaseSync(source);
  const vault = fixtureVault();
  const apiKey = Buffer.from("synthetic-token");
  try {
    db.exec("BEGIN");
    const putInstance = db.prepare(
      "INSERT INTO arr_instances VALUES (?, 'radarr', 'Fixture', 0)",
    );
    const putDraft = db.prepare(
      "INSERT INTO arr_instance_drafts VALUES (?, NULL, ?)",
    );
    for (let i = 0; i <= 4096; i++) {
      const recordId = "test-draft-" + i;
      putInstance.run(recordId);
      putDraft.run(recordId, vault.seal(apiKey, { ...draft, recordId }));
    }
    db.exec("COMMIT");
  } finally {
    apiKey.fill(0);
    db.close();
  }
  await assert.rejects(
    checkLocalRecoveryKeys(source, () => vault),
    {
      code: "RECOVERY_KEY_LIMIT",
    },
  );
});
