import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import {
  chmod,
  copyFile,
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  truncate,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createLocalRecoveryArchive } from "../src/local-recovery-archive.mjs";
import { previewLocalRecoveryRetention } from "../src/local-recovery-retention.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";

const settings = { asOf: "2026-12-13T23:15:00Z", timeZone: "Europe/Paris" };

function name(at) {
  return at.replaceAll(":", "-") + ".arrpilot";
}

async function setup(t) {
  const parent = await mkdtemp(join(tmpdir(), "arrpilot-retention-"));
  t.after(() => rm(parent, { recursive: true, force: true }));
  const db = join(parent, "db.sqlite");
  const directory = join(parent, "archives");
  await mkdir(directory);
  applyMigrations(db);
  const original = join(directory, "recovery.arrpilot");
  await createLocalRecoveryArchive(db, original);
  return {
    directory,
    original,
    add: async (at) => {
      const file = join(directory, name(at));
      await copyFile(original, file);
      return file;
    },
  };
}

function byDate(plan, at) {
  const match = plan.entries.find((entry) => entry.name === name(at));
  assert.ok(match, "expected the specified dated archive");
  const { status, reasons } = match;
  return { status, reasons };
}

test("classifies across local midnight and selects one latest archive per rolling bucket", async (t) => {
  const { directory, add } = await setup(t);
  for (const at of [
    "2026-12-13T23:10:00Z", // Monday in Paris, Sunday in UTC
    "2026-12-13T22:40:00Z",
    "2026-12-13T22:35:00Z",
    "2026-12-07T08:00:00Z",
    "2026-12-06T22:00:00Z",
    "2026-11-29T22:00:00Z",
    "2026-11-22T22:00:00Z",
    "2026-11-02T22:00:00Z",
    "2026-07-01T22:00:00Z",
    "2026-06-30T21:59:59Z",
  ]) {
    await add(at);
  }
  const names = (await readdir(directory)).sort();
  const before = await Promise.all(
    names.map((file) => readFile(join(directory, file))),
  );
  // This changes mtime to a recent date without changing the retention date.
  await utimes(join(directory, name("2026-06-30T21:59:59Z")), 0, 1_798_000_000);
  const paris = await previewLocalRecoveryRetention(directory, settings);
  const utc = await previewLocalRecoveryRetention(directory, {
    ...settings,
    timeZone: "UTC",
  });
  assert.equal(paris.mode, "preview");
  assert.deepEqual(paris.policy, { daily: 7, weekly: 4, monthly: 6 });
  assert.equal(paris.protectedWithoutDate, 1);
  assert.deepEqual(byDate(paris, "2026-12-13T23:10:00Z"), {
    status: "keep",
    reasons: ["daily", "weekly", "monthly"],
  });
  assert.deepEqual(byDate(paris, "2026-12-13T22:40:00Z"), {
    status: "keep",
    reasons: ["daily", "weekly"],
  });
  assert.deepEqual(byDate(utc, "2026-12-13T22:40:00Z"), {
    status: "outside-policy",
    reasons: [],
  });
  assert.equal(byDate(paris, "2026-12-07T08:00:00Z").status, "outside-policy");
  assert.deepEqual(byDate(utc, "2026-12-07T08:00:00Z").reasons, ["daily"]);
  assert.deepEqual(byDate(paris, "2026-12-06T22:00:00Z").reasons, ["weekly"]);
  assert.deepEqual(byDate(paris, "2026-11-29T22:00:00Z").reasons, [
    "weekly",
    "monthly",
  ]);
  assert.deepEqual(byDate(paris, "2026-11-22T22:00:00Z").reasons, []);
  assert.deepEqual(byDate(paris, "2026-11-02T22:00:00Z").reasons, []);
  assert.deepEqual(byDate(paris, "2026-07-01T22:00:00Z").reasons, ["monthly"]);
  assert.equal(byDate(paris, "2026-06-30T21:59:59Z").status, "outside-policy");
  assert.deepEqual((await readdir(directory)).sort(), names);
  assert.deepEqual(
    await Promise.all(names.map((file) => readFile(join(directory, file)))),
    before,
  );
});

test("compares a custom retention policy on the same untouched inventory", async (t) => {
  const { directory, add } = await setup(t);
  const recent = "2026-12-13T23:10:00Z";
  const older = "2026-12-05T23:10:00Z";
  const recentFile = await add(recent);
  const olderFile = await add(older);
  const before = await Promise.all(
    [recentFile, olderFile].map((file) => readFile(file)),
  );
  const standard = await previewLocalRecoveryRetention(directory, settings);
  const policy = { daily: 10, weekly: 1, monthly: 1 };
  const custom = await previewLocalRecoveryRetention(directory, {
    ...settings,
    policy,
  });
  assert.deepEqual(custom.policy, policy);
  assert.notEqual(custom.policy, policy);
  assert.deepEqual(byDate(standard, older), {
    status: "keep",
    reasons: ["weekly"],
  });
  assert.deepEqual(byDate(custom, older), {
    status: "keep",
    reasons: ["daily"],
  });
  assert.deepEqual(
    await Promise.all([recentFile, olderFile].map((file) => readFile(file))),
    before,
  );
  const later = await previewLocalRecoveryRetention(directory, {
    asOf: "2027-12-01T00:00:00Z",
    timeZone: "Europe/Paris",
    policy,
  });
  assert.deepEqual(byDate(later, recent), {
    status: "keep",
    reasons: ["latest-verified"],
  });
});

test("rejects malformed or out-of-range policies before scanning archives", async () => {
  for (const policy of [
    null,
    "7/4/6",
    { daily: 7 },
    { daily: 7, weekly: 4, monthly: 6, extra: 1 },
    { daily: "7", weekly: 4, monthly: 6 },
    { daily: 0, weekly: 4, monthly: 6 },
    { daily: 91, weekly: 4, monthly: 6 },
    { daily: 7, weekly: 53, monthly: 6 },
    { daily: 7, weekly: 4, monthly: 37 },
    { daily: 7.5, weekly: 4, monthly: 6 },
  ]) {
    await assert.rejects(
      previewLocalRecoveryRetention("/absent-fixture-collection", {
        ...settings,
        policy,
      }),
      { code: "RECOVERY_RETENTION_POLICY" },
    );
  }
});

test("handles both DST boundaries using the local calendar and keeps the last good archive even when old", async (t) => {
  const { directory, add } = await setup(t);
  for (const [month, day, early, late] of [
    ["03", "29", "00:30:00", "01:30:00"], // spring transition skips an hour
    ["10", "25", "00:30:00", "01:30:00"], // autumn local 02:30 occurs twice
  ]) {
    const earlier = `2026-${month}-${day}T${early}Z`;
    const later = `2026-${month}-${day}T${late}Z`;
    await add(earlier);
    await add(later);
    const plan = await previewLocalRecoveryRetention(directory, {
      timeZone: "Europe/Paris",
      asOf: `2026-${month}-${day}T01:45:00Z`,
    });
    assert.equal(byDate(plan, later).status, "keep");
    assert.equal(byDate(plan, earlier).status, "outside-policy");
  }
  const laterPlan = await previewLocalRecoveryRetention(directory, {
    asOf: "2027-12-01T00:00:00Z",
    timeZone: "Europe/Paris",
  });
  assert.deepEqual(byDate(laterPlan, "2026-10-25T01:30:00Z").reasons, [
    "latest-verified",
  ]);
});

test("never puts bad, unsafe, oversized, future or undated archives outside policy", async (t) => {
  const { directory, original, add } = await setup(t);
  const tampered = "2026-12-12T10:01:00Z";
  const wrongSchema = "2026-12-12T10:02:00Z";
  const softLink = "2026-12-12T10:03:00Z";
  const hardLink = "2026-12-12T10:04:00Z";
  const broadMode = "2026-12-12T10:05:00Z";
  const future = "2026-12-14T05:10:00Z";
  const oversized = "2026-12-12T10:06:00Z";
  const valid = "2026-12-12T10:00:00Z";
  const file = await add(tampered);
  const data = await readFile(file);
  data[data.length - 1] ^= 1;
  await writeFile(file, data);
  const payload = Buffer.from("Not SQLite");
  const manifest = Buffer.from(
    JSON.stringify({
      format: "arrpilot-local-sqlite",
      version: 1,
      payloadBytes: payload.length,
      sha256: createHash("sha256").update(payload).digest("hex"),
    }),
  );
  const prefix = Buffer.concat([
    Buffer.from("ARRPILOT-SQLITE-ARCHIVE\n"),
    Buffer.alloc(4),
  ]);
  prefix.writeUInt32BE(manifest.length, prefix.length - 4);
  await writeFile(
    join(directory, name(wrongSchema)),
    Buffer.concat([prefix, manifest, payload]),
    { mode: 0o600 },
  );
  await symlink(original, join(directory, name(softLink)));
  await link(original, join(directory, name(hardLink)));
  await chmod(await add(broadMode), 0o644);
  await add(future);
  await truncate(await add(oversized), 513 * 1024 ** 2);
  await add(valid);
  await copyFile(original, join(directory, name("2026-02-29T10:02:00Z")));
  await copyFile(original, join(directory, "private-client-name.arrpilot"));
  const plan = await previewLocalRecoveryRetention(directory, settings);
  assert.equal(plan.protectedWithoutDate, 3);
  assert.equal(JSON.stringify(plan).includes("private-client-name"), false);
  for (const [at, reason] of [
    [tampered, "verification-failed"],
    [wrongSchema, "verification-failed"],
    [softLink, "unsafe-entry"],
    [hardLink, "unsafe-entry"],
    [broadMode, "unsafe-entry"],
    [future, "future-date"],
    [oversized, "verification-limit"],
  ]) {
    assert.deepEqual(byDate(plan, at), {
      status: "protected",
      reasons: [reason],
    });
  }
  assert.equal(byDate(plan, valid).status, "keep");
});

test("rejects ambiguous time inputs and refuses a partial inventory beyond its limit", async (t) => {
  const { directory } = await setup(t);
  for (const options of [
    { ...settings, asOf: "2026-02-29T12:00:00Z" },
    { ...settings, asOf: "2026-12-14T00:00:00+01:00" },
    { ...settings, asOf: "2026-12-14T24:00:00Z" },
    { ...settings, timeZone: "+01:00" },
    { ...settings, timeZone: "Europe/Invalid" },
  ]) {
    await assert.rejects(previewLocalRecoveryRetention(directory, options), {
      code: "RECOVERY_RETENTION_TIME",
    });
  }
  await Promise.all(
    Array.from({ length: 256 }, (_, i) =>
      writeFile(join(directory, `ignored-${i}`), ""),
    ),
  );
  await assert.rejects(previewLocalRecoveryRetention(directory, settings), {
    code: "RECOVERY_INVENTORY_LIMIT",
  });
});

test("caps the aggregate verification budget and protects deferred entries", async (t) => {
  const { directory, add } = await setup(t);
  for (let minute = 5; minute > 0; minute--) {
    const at = `2026-12-12T10:0${minute}:00Z`;
    const file = join(directory, name(at));
    // Sparse fixtures: charge their full declared size to the budget, even
    // though verification will reject their missing magic after a short read.
    await writeFile(file, "", { mode: 0o600 });
    await truncate(file, 512 * 1024 ** 2);
  }
  await add("2026-12-12T10:00:00Z");
  const plan = await previewLocalRecoveryRetention(directory, settings);
  assert.deepEqual(
    plan.entries.map(({ status, reasons }) => [status, ...reasons]),
    [
      ["protected", "verification-failed"],
      ["protected", "verification-failed"],
      ["protected", "verification-failed"],
      ["protected", "verification-failed"],
      ["protected", "verification-limit"],
      ["protected", "verification-limit"],
    ],
  );
});
