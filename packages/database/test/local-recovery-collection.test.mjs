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
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createSecretEnvelope } from "@arrpilot/security";
import { previewRestoreImpact } from "../src/local-recovery-impact.mjs";
import {
  createDatedRecoveryArchive,
  previewDatedRecoveryArchive,
  restoreDatedRecoveryArchive,
  verifyDatedRecoveryArchive,
} from "../src/local-recovery-collection.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";
import { withDatabaseMaintenance } from "../src/maintenance-lock.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const firstTime = Date.parse("2026-12-13T23:10:00.789Z");
const nextTime = Date.parse("2026-12-13T23:11:00.000Z");
const first = "2026-12-13T23-10-00Z.arrpilot";
const later = "2026-12-13T23-11-00Z.arrpilot";

async function setup(t) {
  const temp = await mkdtemp(join(tmpdir(), "arrpilot-collection-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const root = await realpath(temp);
  const collection = join(root, "archives");
  await mkdir(collection, { mode: 0o700 });
  const source = join(root, "source.sqlite");
  const restored = join(root, "restored.sqlite");
  applyMigrations(source);
  const db = new DatabaseSync(source);
  try {
    db.prepare("INSERT INTO installation_settings VALUES (1, ?, ?)").run(
      "fr",
      "Europe/Paris",
    );
  } finally {
    db.close();
  }
  return { collection, source, restored, root };
}

function timeZone(path) {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return db
      .prepare("SELECT timeZone FROM installation_settings WHERE id = 1")
      .get().timeZone;
  } finally {
    db.close();
  }
}

test("creates dated entries and restores the explicit older choice, not the latest", async (t) => {
  const { collection, source, restored } = await setup(t);
  assert.equal(
    await createDatedRecoveryArchive(source, collection, firstTime),
    first,
  );
  const original = await readFile(join(collection, first));
  const db = new DatabaseSync(source);
  try {
    db.prepare(
      "UPDATE installation_settings SET timeZone = ? WHERE id = 1",
    ).run("UTC");
  } finally {
    db.close();
  }
  assert.equal(
    await createDatedRecoveryArchive(source, collection, nextTime),
    later,
  );
  const newest = await readFile(join(collection, later));
  assert.notDeepEqual(original, newest);
  await assert.rejects(
    createDatedRecoveryArchive(source, collection, firstTime + 1),
    { code: "RECOVERY_TARGET_EXISTS" },
  );
  const view = await previewLocalRecoveryRetention(collection, {
    asOf: "2026-12-13T23:15:00Z",
    timeZone: "Europe/Paris",
  });
  assert.deepEqual(
    view.entries.map(({ name, status }) => [name, status]),
    [
      [later, "keep"],
      [first, "outside-policy"],
    ],
  );

  await verifyDatedRecoveryArchive(collection, first);
  assert.deepEqual(await previewDatedRecoveryArchive(collection, first), {
    status: "archive-verified",
    archive: first,
    format: "plain",
    installationKey: "keys-not-required",
    preserved: { accounts: 0, confirmedFactors: 0 },
    reset: {
      sessionsInvalidated: 0,
      grantsRemoved: 0,
      sourcesDisabled: 0,
      monitoringRulesSuspended: 0,
      pendingFactorsDiscarded: 0,
      bootstrapTokensCleared: 0,
      commandsQuarantined: 0,
      commandWritesHeld: 1,
      scheduledRulesSuspended: 0,
      schedulerRunsQuarantined: 0,
      healthIncidentsQuarantined: 0,
      healthTrackersCleared: 0,
      healthAlertsQuarantined: 0,
      downloadIncidentsQuarantined: 0,
      downloadExternalPreferencesDisabled: 0,
      notificationRoutesDisabled: 0,
      notificationDeliveriesQuarantined: 0,
      calendarExternalPreferencesDisabled: 0,
      calendarClaimsQuarantined: 0,
    },
  });
  await restoreDatedRecoveryArchive(collection, first, restored);
  assert.equal(timeZone(restored), "Europe/Paris");
  assert.equal(timeZone(source), "UTC");
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_TARGET_EXISTS" },
  );
  assert.equal(timeZone(restored), "Europe/Paris");
  assert.deepEqual(await readFile(join(collection, first)), original);
  assert.deepEqual(await readFile(join(collection, later)), newest);
  assert.deepEqual((await readdir(collection)).sort(), [first, later]);
});

test("rejects filenames outside the exact dated collection and does not fall back", async (t) => {
  const { collection, source, restored } = await setup(t);
  await createDatedRecoveryArchive(source, collection, nextTime);
  for (const value of [
    "",
    "latest",
    "recovery.arrpilot",
    "../" + later,
    "sub/" + later,
    "sub\\" + later,
    join(collection, later),
    later + "\n",
    later + "\0",
    "2026-02-29T23-10-00Z.arrpilot",
    "2026-12-13T24-10-00Z.arrpilot",
  ]) {
    await assert.rejects(verifyDatedRecoveryArchive(collection, value), {
      code: "RECOVERY_ARCHIVE_ID",
    });
    await assert.rejects(
      restoreDatedRecoveryArchive(collection, value, restored),
      { code: "RECOVERY_ARCHIVE_ID" },
    );
  }
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, first, restored),
    { code: "RECOVERY_ARCHIVE_UNAVAILABLE" },
  );
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readdir(collection), [later]);
});

test("protects new destinations from corrupt, linked, unsupported or busy selections", async (t) => {
  const { collection, source, restored, root } = await setup(t);
  await createDatedRecoveryArchive(source, collection, firstTime);
  const firstPath = join(collection, first);
  const laterPath = join(collection, later);
  const original = await readFile(firstPath);
  const invalid = Buffer.from(original);
  invalid[invalid.length - 1] ^= 1;
  await writeFile(laterPath, invalid, { mode: 0o600 });
  await assert.rejects(previewDatedRecoveryArchive(collection, later), {
    code: "RECOVERY_ARCHIVE_INTEGRITY",
  });
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_ARCHIVE_INTEGRITY" },
  );
  const version = original.indexOf('"version":1') + '"version":'.length;
  invalid[version] = 50;
  await writeFile(laterPath, invalid);
  await assert.rejects(verifyDatedRecoveryArchive(collection, later), {
    code: "RECOVERY_ARCHIVE_FORMAT",
  });
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_ARCHIVE_FORMAT" },
  );
  await rm(laterPath);
  await symlink(firstPath, laterPath);
  await assert.rejects(
    restoreDatedRecoveryArchive(collection, later, restored),
    { code: "RECOVERY_ARCHIVE_UNAVAILABLE" },
  );
  const linkedCollection = join(root, "alias");
  await symlink(collection, linkedCollection);
  await assert.rejects(verifyDatedRecoveryArchive(linkedCollection, first), {
    code: "RECOVERY_UNSAFE_PATH",
  });

  await withDatabaseMaintenance(firstPath, async () => {
    await assert.rejects(
      restoreDatedRecoveryArchive(collection, first, restored),
      { code: "DATABASE_MAINTENANCE_LOCKED" },
    );
  });
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readFile(firstPath), original);
});

test("previews the exact restore reset without changing the source, archive or destination", async (t) => {
  const { collection, source, restored } = await setup(t);
  const loadVault = () =>
    createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 12)]]),
    );
  const db = new DatabaseSync(source);
  const email = "preview-fixture@example.invalid";
  try {
    db.prepare(
      "INSERT INTO user_accounts VALUES ('admin-preview', ?, 1, 'administrator', CURRENT_TIMESTAMP)",
    ).run(email);
    db.prepare(
      "INSERT INTO user_accounts VALUES ('observer-preview', 'observer@example.invalid', 1, 'observer', CURRENT_TIMESTAMP)",
    ).run();
    const factor = Buffer.alloc(20, 2);
    try {
      const confirmed = loadVault().seal(factor, {
        purpose: "totp",
        recordId: "confirmed-factor",
        ownerId: "admin-preview",
      });
      const pending = loadVault().seal(factor, {
        purpose: "totp",
        recordId: "pending-factor",
        ownerId: "observer-preview",
      });
      db.prepare(
        "INSERT INTO totp_factors VALUES ('confirmed-factor', 'admin-preview', ?, 1, 2, 0)",
      ).run(confirmed);
      db.prepare(
        "INSERT INTO totp_factors VALUES ('pending-factor', 'observer-preview', ?, 1, NULL, NULL)",
      ).run(pending);
    } finally {
      factor.fill(0);
    }
    db.prepare(
      "INSERT INTO arr_instances VALUES ('enabled-fixture','sonarr','fixture',1), ('disabled-fixture','radarr','fixture',0)",
    ).run();
    db.prepare(
      `INSERT INTO monitoring_rule_intents VALUES
         ('planned', 'admin-preview', 'enabled-fixture', 501, 0, 1, 2000, 'scheduled', NULL),
         ('already-paused', 'admin-preview', 'enabled-fixture', 502, 1, 0, 3000, 'suspended', 'operator'),
         ('unfinished', 'admin-preview', 'enabled-fixture', 503, 0, 1, 4000, 'draft', NULL),
         ('cancelled', 'admin-preview', 'enabled-fixture', 504, 1, 0, 5000, 'cancelled', NULL)`,
    ).run();
    db.prepare(
      "INSERT INTO arr_instance_grants VALUES ('admin-preview','enabled-fixture','read')",
    ).run();
    db.prepare(
      "INSERT INTO web_sessions VALUES ('archive-session','admin-preview',?,1,1,100,NULL)",
    ).run(Buffer.alloc(32, 5));
    db.prepare(
      "UPDATE bootstrap_state SET token_digest = ?, expires_at_ms = 100 WHERE id = 1",
    ).run("22".repeat(32));
  } finally {
    db.close();
  }
  assert.equal(
    await createDatedRecoveryArchive(source, collection, firstTime),
    first,
  );
  const archive = join(collection, first);
  const sourceBytes = await readFile(source);
  const archiveBytes = await readFile(archive);
  await chmod(collection, 0o500);
  t.after(() => chmod(collection, 0o700).catch(() => undefined));
  await assert.rejects(previewDatedRecoveryArchive(collection, first), {
    code: "RECOVERY_KEY_UNAVAILABLE",
  });
  await assert.rejects(
    previewDatedRecoveryArchive(collection, "latest", loadVault),
    {
      code: "RECOVERY_ARCHIVE_ID",
    },
  );
  const preview = await previewDatedRecoveryArchive(
    collection,
    first,
    loadVault,
  );
  assert.deepEqual(preview, {
    status: "archive-verified",
    archive: first,
    format: "plain",
    installationKey: "keys-verified",
    preserved: { accounts: 2, confirmedFactors: 1 },
    reset: {
      sessionsInvalidated: 1,
      grantsRemoved: 1,
      sourcesDisabled: 1,
      monitoringRulesSuspended: 1,
      pendingFactorsDiscarded: 1,
      bootstrapTokensCleared: 1,
      commandsQuarantined: 0,
      commandWritesHeld: 1,
      scheduledRulesSuspended: 0,
      schedulerRunsQuarantined: 0,
      healthIncidentsQuarantined: 0,
      healthTrackersCleared: 0,
      healthAlertsQuarantined: 0,
      downloadIncidentsQuarantined: 0,
      downloadExternalPreferencesDisabled: 0,
      notificationRoutesDisabled: 0,
      notificationDeliveriesQuarantined: 0,
      calendarExternalPreferencesDisabled: 0,
      calendarClaimsQuarantined: 0,
    },
  });
  assert.equal(JSON.stringify(preview).includes(email), false);
  assert.deepEqual(await readdir(collection), [first]);
  await assert.rejects(stat(restored), { code: "ENOENT" });
  assert.deepEqual(await readFile(source), sourceBytes);
  assert.deepEqual(await readFile(archive), archiveBytes);
  await chmod(collection, 0o700);
  await restoreDatedRecoveryArchive(collection, first, restored, loadVault);
  const after = previewRestoreImpact(restored, first, "plain", "keys-verified");
  assert.deepEqual(after.preserved, preview.preserved);
  assert.ok(Object.values(after.reset).every((count) => count === 0));
  const recovered = new DatabaseSync(restored, { readOnly: true });
  try {
    assert.deepEqual(
      recovered
        .prepare(
          "SELECT id, status, suspension_reason FROM monitoring_rule_intents ORDER BY id",
        )
        .all()
        .map((row) => Object.values(row)),
      [
        ["already-paused", "suspended", "operator"],
        ["cancelled", "cancelled", null],
        ["planned", "suspended", "restored"],
        ["unfinished", "draft", null],
      ],
    );
  } finally {
    recovered.close();
  }
  assert.deepEqual(await readFile(source), sourceBytes);
  assert.deepEqual(await readFile(archive), archiveBytes);
});
