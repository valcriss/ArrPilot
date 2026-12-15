import { Buffer } from "node:buffer";
import { createHash, createSecretKey } from "node:crypto";
import { readFile, statfs } from "node:fs/promises";
import { createSealedRecoveryArchive } from "../src/local-recovery-sealed.mjs";
import { applyMigrations } from "./prisma-fixture.mjs";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  inspectLocalRecoveryCoverage,
  summarizeLocalRecoveryCoverage,
} from "../src/local-recovery-coverage.mjs";

const id = (at) => at.replaceAll(":", "-") + ".arrpilot.enc";
const verified = (at) => ({
  name: id(at),
  status: "keep",
  restorePreview: { archiveId: id(at) },
});
const report = (
  asOf,
  entries,
  timeZone = "Europe/Paris",
  protectedWithoutDate = 0,
) =>
  summarizeLocalRecoveryCoverage({
    asOf,
    timeZone,
    entries,
    protectedWithoutDate,
  });

test("assigns an early morning archive to the previous local 03:00 window", () => {
  const early = "2026-03-29T00:59:59Z"; // 01:59:59 before the DST jump
  const due = "2026-03-29T01:00:00Z"; // 03:00 immediately after the jump
  const result = report("2026-03-29T01:00:00Z", [
    verified(early),
    verified(due),
  ]);
  assert.deepEqual(result.days.slice(0, 2), [
    {
      day: "2026-03-29",
      status: "verified-archive-observed",
      archiveId: id(due),
    },
    {
      day: "2026-03-28",
      status: "verified-archive-observed",
      archiveId: id(early),
    },
  ]);
  assert.equal(result.days.length, 7);
  assert.equal(result.status, "attention");
  assert.equal(result.scheduler, "not-checked");
  assert.equal(result.installationKey, "not-checked");
});

test("chooses the newest authenticated archive but keeps gaps and deferred verification visible", () => {
  const latest = "2026-12-15T07:00:00Z";
  const result = report("2026-12-15T09:00:00Z", [
    verified("2026-12-15T06:00:00Z"),
    verified(latest),
    verified("2026-12-15T11:00:00Z"),
    { name: id("2026-12-14T07:00:00Z"), status: "protected" },
  ]);
  assert.deepEqual(result.days.slice(0, 3), [
    {
      day: "2026-12-15",
      status: "verified-archive-observed",
      archiveId: id(latest),
    },
    { day: "2026-12-14", status: "unverified" },
    { day: "2026-12-13", status: "no-archive-observed" },
  ]);
  assert.equal(result.status, "attention");
});

test("only reports full coverage if all seven windows contain evidence", () => {
  const at = "2026-12-15T08:00:00Z";
  const rows = Array.from({ length: 7 }, (_, i) =>
    verified(
      new Date(Date.parse(at) - i * 86_400_000)
        .toISOString()
        .replace(".000Z", "Z"),
    ),
  );
  assert.equal(report(at, rows).status, "covered");
  const ambiguous = report(at, rows.slice(0, 6), "UTC", 1);
  assert.equal(ambiguous.days.at(-1).status, "unverified");
  assert.equal(ambiguous.status, "attention");
  assert.equal(
    report("2026-12-15T02:59:59Z", [], "UTC").days[0].day,
    "2026-12-14",
  );
});

test("ignores plaintext; invalid ciphertext and undated sealed files do not prove coverage", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "arrpilot-coverage-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await writeFile(join(directory, "personal-note.arrpilot"), "ignored", {
    mode: 0o600,
  });
  const asOf = "2026-12-15T09:00:00Z";
  let keyReads = 0;
  const options = {
    asOf,
    timeZone: "UTC",
    sealed: {
      scratch: "/dev/shm",
      loadKey: async () => {
        keyReads++;
        throw Error("not available");
      },
    },
  };
  const clean = await inspectLocalRecoveryCoverage(directory, options);
  assert.equal(clean.days[0].status, "no-archive-observed");
  assert.equal(keyReads, 0);
  await writeFile(join(directory, id("2026-12-15T07:00:00Z")), "unverified", {
    mode: 0o600,
  });
  await mkdir(join(directory, "private-undated.arrpilot.enc"));
  const names = (await readdir(directory)).sort();
  const result = await inspectLocalRecoveryCoverage(directory, options);
  assert.equal(result.days[0].status, "unverified");
  assert.equal(result.days.at(-1).status, "unverified");
  assert.doesNotMatch(
    JSON.stringify(result),
    /private-undated|personal-note|unavailable/,
  );
  assert.deepEqual((await readdir(directory)).sort(), names);
  assert.deepEqual(
    await inspectLocalRecoveryCoverage(directory, {
      ...options,
      timeZone: "wrong",
    }),
    {
      status: "blocked",
      reason: "invalid-time",
    },
  );
});

test("authenticates a real sealed test snapshot without a destination or plaintext residue", async (t) => {
  const tempfs =
    (await statfs(tmpdir(), { bigint: true })).type === 0x01021994n
      ? tmpdir()
      : "/dev/shm";
  if (
    (await statfs(tempfs, { bigint: true }).catch(() => null))?.type !==
    0x01021994n
  ) {
    t.skip("requires a Linux tmpfs for private plaintext scratch");
    return;
  }
  const root = await mkdtemp(join(tempfs, "arrpilot-coverage-verification-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "archives");
  const scratch = join(root, "scratch");
  const source = join(root, "test.sqlite");
  await mkdir(directory, { mode: 0o700 });
  await mkdir(scratch, { mode: 0o700 });
  applyMigrations(source);
  const loadKey = () => createSecretKey(Buffer.alloc(32, 63));
  const created = "2026-12-15T07:00:00Z";
  const archive = await createSealedRecoveryArchive(
    source,
    directory,
    scratch,
    Date.parse(created),
    loadKey,
  );
  const fingerprint = async (path) =>
    createHash("sha256")
      .update(await readFile(path))
      .digest("hex");
  const before = await Promise.all([
    fingerprint(source),
    fingerprint(join(directory, archive)),
  ]);
  const options = {
    asOf: "2026-12-16T03:01:00Z",
    timeZone: "UTC",
    sealed: { scratch, loadKey },
  };
  const result = await inspectLocalRecoveryCoverage(directory, options);
  assert.deepEqual(result.days.slice(0, 2), [
    { day: "2026-12-16", status: "no-archive-observed" },
    {
      day: "2026-12-15",
      status: "verified-archive-observed",
      archiveId: archive,
    },
  ]);
  const wrong = await inspectLocalRecoveryCoverage(directory, {
    ...options,
    sealed: { scratch, loadKey: () => createSecretKey(Buffer.alloc(32, 64)) },
  });
  assert.equal(wrong.days[1].status, "unverified");
  assert.deepEqual(await readdir(scratch), []);
  assert.deepEqual(await readdir(directory), [archive]);
  assert.deepEqual(
    await Promise.all([
      fingerprint(source),
      fingerprint(join(directory, archive)),
    ]),
    before,
  );
});
