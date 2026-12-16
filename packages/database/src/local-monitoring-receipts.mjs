import { createHash } from "node:crypto";
import { lstat, open, realpath } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { rehearseLocalMonitoringRule } from "./local-monitoring-rule-review.mjs";

const applicationId = 0x4152504d;
const maxReceipts = 128;

function fail(code) {
  throw Object.assign(new Error(code), { code });
}

async function identity(path, type) {
  const stat = await lstat(path, { bigint: true });
  if (
    type === "directory"
      ? !stat.isDirectory()
      : !stat.isFile() || stat.nlink !== 1n
  )
    fail("RECOVERY_MONITORING_RECEIPT_PATH");
  return `${stat.dev}:${stat.ino}`;
}

async function parentContains(parent, start) {
  for (let path = start; ; path = dirname(path)) {
    if ((await identity(path, "directory")) === parent) return true;
    if (path === dirname(path)) return false;
  }
}

async function verifyPaths(database, journal) {
  const root = dirname(journal);
  const source = dirname(database);
  if (
    database !== resolve(database) ||
    journal !== resolve(journal) ||
    (await realpath(database)) !== database ||
    (await realpath(root)) !== root ||
    (await parentContains(await identity(root, "directory"), source)) ||
    (await parentContains(await identity(source, "directory"), root))
  )
    fail("RECOVERY_MONITORING_RECEIPT_PATH");
  const directory = await lstat(root);
  if ((directory.mode & 0o077) !== 0) fail("RECOVERY_MONITORING_RECEIPT_PATH");
  return identity(database, "file");
}

async function requirePrivateFile(path, optional = false) {
  const stat = await lstat(path).catch((error) => {
    if (optional && error?.code === "ENOENT") return null;
    throw error;
  });
  if (stat && (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o077) !== 0))
    fail("RECOVERY_MONITORING_RECEIPT_PATH");
  return stat;
}

function record(db, source, requestId, digest, state) {
  db.exec(
    "PRAGMA trusted_schema = OFF; PRAGMA synchronous = FULL; BEGIN IMMEDIATE",
  );
  try {
    const { application_id: id } = db.prepare("PRAGMA application_id").get();
    if (id === 0 && !db.prepare("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
      db.exec(`
        PRAGMA application_id = ${applicationId};
        CREATE TABLE fixture_source (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), fingerprint TEXT NOT NULL);
        CREATE TABLE monitoring_receipt (request_id TEXT NOT NULL PRIMARY KEY, digest TEXT NOT NULL, state TEXT NOT NULL);
      `);
      db.prepare("INSERT INTO fixture_source VALUES (1, ?)").run(source);
    } else if (id !== applicationId) {
      fail("RECOVERY_MONITORING_RECEIPT_FORMAT");
    }
    const bound = db
      .prepare("SELECT fingerprint FROM fixture_source WHERE singleton = 1")
      .get();
    if (bound?.fingerprint !== source)
      fail("RECOVERY_MONITORING_RECEIPT_SOURCE");
    const previous = db
      .prepare(
        "SELECT digest, state FROM monitoring_receipt WHERE request_id = ?",
      )
      .get(requestId);
    let status;
    if (previous) {
      if (previous.digest !== digest) status = "request-conflict";
      else if (previous.state !== state) status = "result-changed";
      else status = "recovered";
    } else if (
      db.prepare("SELECT COUNT(*) AS n FROM monitoring_receipt").get().n >=
      maxReceipts
    ) {
      status = "journal-full";
    } else {
      db.prepare("INSERT INTO monitoring_receipt VALUES (?, ?, ?)").run(
        requestId,
        digest,
        state,
      );
      status = "recorded";
    }
    db.exec("COMMIT");
    return status;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/** Opt-in, one-shot receipt in a dedicated local test journal, not a workflow log.
 * A repeat actively rechecks the supplied scenario; it cannot return a stale
 * prior result. Only the request fingerprint and result label are persisted. */
export async function rehearseLocalMonitoringWithReceipt({
  database,
  journal,
  requestId,
  ruleId,
  scenarioAt,
  assumedState,
  assumedEpisodes = [],
}) {
  if (
    typeof requestId !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/u.test(requestId) ||
    /\s/u.test(requestId)
  )
    fail("RECOVERY_MONITORING_RECEIPT_ID");
  const source = await verifyPaths(database, journal);
  const result = await rehearseLocalMonitoringRule(
    database,
    ruleId,
    scenarioAt,
    assumedState,
    assumedEpisodes,
  );
  if (result.state === "not-found") return { status: "not-found", requestId };
  if ((await verifyPaths(database, journal)) !== source)
    fail("RECOVERY_MONITORING_RECEIPT_SOURCE");
  const digest = createHash("sha256")
    .update(
      JSON.stringify([
        ruleId,
        scenarioAt,
        assumedState,
        [...assumedEpisodes].sort(),
      ]),
    )
    .digest("hex");
  // No symlink or unrelated database is adopted. The directory must be private
  // and dedicated to this operator and disposable fixture.
  await requirePrivateFile(journal, true);
  for (const suffix of ["-journal", "-wal", "-shm"])
    await requirePrivateFile(journal + suffix, true);
  const handle = await open(journal, "wx", 0o600).catch((error) => {
    if (error?.code === "EEXIST") return null;
    throw error;
  });
  await handle?.close();
  await requirePrivateFile(journal);

  const db = new DatabaseSync(journal, { allowExtension: false, timeout: 500 });
  try {
    const status = record(db, source, requestId, digest, result.state);
    return status === "recorded" || status === "recovered"
      ? { status, requestId, result }
      : { status, requestId };
  } finally {
    db.close();
  }
}
