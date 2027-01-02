import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { resetRestoredAccess } from "./local-recovery-impact.mjs";
import { expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecretEnvelope } from "@arrpilot/security";
import { readHealthCollectorBindingUnderLease as bind } from "./arr-health-observation.js";
import {
  recordDownloadObservationUnderLease as record,
  readDownloadObservationsUnderLease as history,
} from "./arr-download-observation.js";
const at = 1800000000000,
  m = 60000;
function fixture(beforeDownloadNotifications = false) {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-health-vt-"));
  const file = join(dir, "test.db"),
    db = new DatabaseSync(file, { allowExtension: false });
  db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
  const root = new URL("../prisma/migrations/", import.meta.url);
  for (const name of readdirSync(root, { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .filter(
      (name) =>
        !beforeDownloadNotifications ||
        name < "20261228100000_arr_download_notifications",
    )
    .sort())
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
  let now = at;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  const source = "arr-" + randomUUID(),
    activation = randomUUID();
  db.prepare(
    "INSERT INTO user_accounts VALUES (?,?,1,'administrator',CURRENT_TIMESTAMP)",
  ).run("admin", "admin@fixture.invalid");
  seedFictionalPasswordCredential(db, "admin", at - 2000);
  db.prepare(
    "INSERT INTO user_accounts VALUES (?,?,1,'observer',CURRENT_TIMESTAMP)",
  ).run("observer", "observer@fixture.invalid");
  const factorId = randomUUID();
  const envelope = createSecretEnvelope(
    "fixture",
    new Map([["fixture", Buffer.alloc(32, 32)]]),
  );
  db.prepare("INSERT INTO totp_factors VALUES (?,?,?,1,2,0)").run(
    factorId,
    "admin",
    envelope.seal(Buffer.alloc(20, 12), {
      purpose: "totp",
      ownerId: "admin",
      recordId: factorId,
    }),
  );
  db.prepare("INSERT INTO arr_instances VALUES (?,'radarr','Fixture',1)").run(
    source,
  );
  db.prepare("INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)").run(
    source,
    "https://fixture.invalid/",
    "fixture",
    "192.168.10.2",
    "7.0.3.10918",
    at,
    activation,
  );
  for (const user of ["admin", "observer"])
    db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')").run(
      user,
      source,
    );
  return {
    file,
    db,
    source,
    activation,
    now: () => now,
    advance: (ms: number) => (now += ms),
    close() {
      clock.mockRestore();
      db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

const queue = {
  total: 30,
  rows: 25,
  waiting: 10,
  downloading: 8,
  paused: 2,
  importing: 1,
  blocked: 1,
  failed: 1,
  other: 2,
  sizeKnown: 20,
  sizeBytes: 1000,
  remainingKnown: 10,
  remainingBytes: 500,
};
const page = {
  total: 2,
  rows: 2,
  grabs: 1,
  imports: 1,
  failures: 0,
  other: 0,
  dated: 2,
};
test("stores independent per-activation bounded aggregate slots, no raw row IDs, never sums repeated history events", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const sample = () => ({ observedAtMs: f.now(), queue, history: page });
    expect(record(f.file, b, sample())).toBe("recorded");
    expect(record(f.file, b, sample())).toBe("duplicate");
    expect(record(f.file, b, { ...sample(), nativeId: "PRIVATE" })).toBe(
      "denied",
    );
    expect(
      record(f.file, b, { ...sample(), queue: { ...queue, rows: 24 } }),
    ).toBe("denied");
    expect(
      record(f.file, b, {
        ...sample(),
        queue: { ...queue, downloadId: "PRIVATE" },
      }),
    ).toBe("denied");
    expect(
      record(f.file, b, { ...sample(), history: { ...page, dated: 3 } }),
    ).toBe("denied");
    expect(record(f.file, b, { ...sample(), observedAtMs: f.now() + 1 })).toBe(
      "denied",
    );
    f.advance(m);
    expect(record(f.file, b, sample())).toBe("recorded");
    f.advance(m);
    expect(
      record(f.file, b, { observedAtMs: f.now(), queue: null, history: null }),
    ).toBe("recorded");
    f.advance(m);
    const report = history(f.file, "observer", f.source, 1)!;
    expect(report).toMatchObject({
      expectedSlots: 1440,
      recordedSlots: 3,
      missingSlots: 1437,
      maintenanceSlots: 0,
      queue: {
        complete: 0,
        partial: 2,
        unavailable: 1,
        peakReportedTotal: 30,
        peakDownloadingInPage: 8,
      },
      history: { complete: 2, partial: 0, unavailable: 1 },
      latest: { state: "unavailable", queue: null, history: null },
      latestStale: false,
      basis: "sampled-page-counts-not-transfer-totals",
    });
    expect(report.recent).toHaveLength(3);
    expect(report.recent[1]?.history).toEqual(page);
    expect(history(f.file, "other", f.source, 1)).toBeNull();
    expect(
      JSON.stringify(
        f.db.prepare("SELECT * FROM arr_download_observations").all(),
      ),
    ).not.toContain("PRIVATE");
    f.advance(3 * m);
    expect(history(f.file, "observer", f.source, 1)?.latestStale).toBe(true);
    f.db
      .prepare("DELETE FROM arr_instance_grants WHERE user_id='observer'")
      .run();
    expect(history(f.file, "observer", f.source, 1)).toBeNull();
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), f.source);
    expect(record(f.file, b, sample())).toBe("denied");
    expect(history(f.file, "admin", f.source, 1)).toMatchObject({
      recent: [],
      recordedSlots: 0,
      latest: null,
      latestStale: true,
    });
    expect(record(f.file, bind(f.file, f.source)!, sample())).toBe("recorded");
    f.advance(8 * 86400000);
    expect(record(f.file, bind(f.file, f.source)!, sample())).toBe("recorded");
    expect(
      f.db.prepare("SELECT COUNT(*) AS n FROM arr_download_observations").get()
        ?.n,
    ).toBe(1);
  } finally {
    f.close();
  }
});
test("maintenance masks data, incomplete pages remain unknown instead of reconstructed", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    f.db
      .prepare(
        "INSERT INTO arr_scheduler_maintenance_windows(id,instance_id,creator_id,created_at_ms,starts_at_ms,duration_ms,repeat_ms,ends_at_ms) VALUES(?,?,?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        f.source,
        "admin",
        f.now() - 1,
        f.now() - 1,
        m,
        0,
        f.now() + m - 1,
      );
    expect(
      record(f.file, b, { observedAtMs: f.now(), queue, history: page }),
    ).toBe("recorded");
    f.advance(m);
    expect(
      record(f.file, b, { observedAtMs: f.now(), queue: null, history: page }),
    ).toBe("recorded");
    f.advance(m);
    expect(history(f.file, "admin", f.source, 7)).toMatchObject({
      recordedSlots: 2,
      maintenanceSlots: 1,
      queue: { unavailable: 1, peakReportedTotal: null },
      history: { complete: 1 },
      recent: [
        { state: "observed", queue: null, history: page },
        { state: "maintenance", queue: null, history: null },
      ],
    });
    // Invalid direct corruption fails closed instead of returning bogus counts.
    f.db
      .prepare(
        "UPDATE arr_download_observations SET history_json='{}' WHERE state='observed'",
      )
      .run();
    expect(history(f.file, "admin", f.source, 7)).toBeNull();
  } finally {
    f.close();
  }
});

test("restore quarantines the active source; preserved snapshot cannot be reused under its old activation", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    // Even an unexpected serializer cannot slip arbitrary fields into storage.
    const custom = Object.defineProperty({ ...queue }, "toJSON", {
      value: () => ({ raw: "PRIVATE" }),
    });
    expect(
      record(f.file, b, {
        observedAtMs: f.now(),
        queue: custom,
        history: page,
      }),
    ).toBe("recorded");
    expect(history(f.file, "admin", f.source, 1)?.latest?.queue).toEqual(queue);
    expect(
      JSON.stringify(
        f.db.prepare("SELECT queue_json FROM arr_download_observations").get(),
      ),
    ).not.toContain("PRIVATE");
    resetRestoredAccess(f.file, () => f.now());
    expect(bind(f.file, f.source)).toBeNull();
    expect(history(f.file, "admin", f.source, 1)).toBeNull();
    expect(
      record(f.file, b, { observedAtMs: f.now(), queue, history: page }),
    ).toBe("denied");
    expect(
      f.db.prepare("SELECT COUNT(*) AS n FROM arr_download_observations").get()
        ?.n,
    ).toBe(1);
  } finally {
    f.close();
  }
});

test("stagnation is a bounded possible risk after two hours of contiguous samples, never a native identity", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const q = { ...queue, total: 25 };
    const tracking = {
      thresholdMinutes: 120,
      candidates: [{ key: "a".repeat(64), size: 100, remaining: 50 }],
    };
    const sample = () => ({ observedAtMs: f.now(), queue: q, history: page });
    // Every minute still goes through the real durable writer. Inspect that
    // exact persisted slot for the full no-premature-risk invariant, instead
    // of rebuilding the entire public day's history on each of 121 writes.
    // Exercise the public projection at both pre-threshold boundaries and
    // immediately after the threshold, plus the reset/privacy cases below.
    const persisted = f.db.prepare(
      "SELECT queue_json FROM arr_download_observations WHERE instance_id=? AND activation_id=? AND observed_at_ms=?",
    );
    for (let i = 0; i <= 120; i++) {
      expect(record(f.file, b, sample(), tracking)).toBe("recorded");
      const row = persisted.get(f.source, f.activation, f.now());
      expect(JSON.parse(String(row?.queue_json)).stagnation).toEqual({
        thresholdMinutes: 120,
        eligible: 1,
        possible: i === 120 ? 1 : 0,
      });
      if (i === 0 || i === 119) {
        expect(
          history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation,
        ).toEqual({ thresholdMinutes: 120, eligible: 1, possible: 0 });
      }
      if (i < 120) f.advance(m);
    }
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation,
    ).toEqual({ thresholdMinutes: 120, eligible: 1, possible: 1 });
    expect(JSON.stringify(history(f.file, "admin", f.source, 1))).not.toContain(
      tracking.candidates[0]!.key,
    );
    expect(
      record(f.file, b, sample(), { thresholdMinutes: 120, candidates: [] }),
    ).toBe("duplicate");
    f.advance(m);
    expect(
      record(f.file, b, sample(), {
        ...tracking,
        candidates: [{ ...tracking.candidates[0]!, remaining: 40 }],
      }),
    ).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(0);
    f.advance(m);
    expect(
      record(f.file, b, sample(), {
        ...tracking,
        candidates: [{ ...tracking.candidates[0]!, downloadId: "PRIVATE" }],
      }),
    ).toBe("denied");
    expect(record(f.file, b, { ...sample(), queue }, tracking)).toBe("denied");
    expect(
      record(f.file, b, {
        ...sample(),
        queue: {
          ...q,
          stagnation: { thresholdMinutes: 1, eligible: 1, possible: 1 },
        },
      }),
    ).toBe("denied");
    expect(
      record(f.file, b, sample(), { ...tracking, thresholdMinutes: 1 }),
    ).toBe("recorded");
    f.advance(m);
    expect(
      record(f.file, b, sample(), { ...tracking, thresholdMinutes: 1 }),
    ).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(1);
    f.advance(2 * m); // even exactly 2 minutes is a missed observation slot
    expect(
      record(f.file, b, sample(), { ...tracking, thresholdMinutes: 1 }),
    ).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(0);
    f.advance(m);
    expect(record(f.file, b, { ...sample(), queue: null })).toBe("recorded");
    f.advance(m);
    expect(
      record(f.file, b, sample(), { ...tracking, thresholdMinutes: 1 }),
    ).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(0);
    f.advance(m);
    expect(
      record(f.file, b, sample(), {
        ...tracking,
        thresholdMinutes: 1,
        candidates: [{ ...tracking.candidates[0]!, key: "b".repeat(64) }],
      }),
    ).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(0);
    resetRestoredAccess(f.file, () => f.now());
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_download_stagnation").get()
        ?.n,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test("observed maintenance and unavailable candidates invalidate recent continuity", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const q = { ...queue, total: 25 };
    const tracking = {
      thresholdMinutes: 1,
      candidates: [{ key: "a".repeat(64), size: 100, remaining: 50 }],
    };
    const sample = () => ({ observedAtMs: f.now(), queue: q, history: page });
    expect(record(f.file, b, sample(), tracking)).toBe("recorded");
    f.advance(90000);
    expect(record(f.file, b, sample(), tracking)).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(1);
    f.advance(m);
    f.db
      .prepare(
        "INSERT INTO arr_scheduler_maintenance_windows(id,instance_id,creator_id,created_at_ms,starts_at_ms,duration_ms,repeat_ms,ends_at_ms) VALUES(?,?,?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        f.source,
        "admin",
        f.now() - 1,
        f.now() - 1,
        m,
        0,
        f.now() + m - 1,
      );
    expect(record(f.file, b, sample(), tracking)).toBe("recorded");
    expect(history(f.file, "admin", f.source, 1)?.latest).toMatchObject({
      state: "maintenance",
      queue: null,
    });
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_download_stagnation").get()
        ?.n,
    ).toBe(0);
    f.advance(m);
    expect(record(f.file, b, sample(), tracking)).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(0);
    f.advance(m);
    expect(
      record(f.file, b, sample(), { thresholdMinutes: 1, candidates: [] }),
    ).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation,
    ).toEqual({ thresholdMinutes: 1, eligible: 0, possible: 0 });
    f.advance(m);
    expect(record(f.file, b, sample(), tracking)).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(0);
    f.advance(91000);
    expect(record(f.file, b, sample(), tracking)).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation
        ?.possible,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test("source diagnostic evidence shares a snapshot and fails closed on revoked access", async () => {
  const { readSourceDiagnosticEvidenceUnderLease: diagnose } =
    await import("./arr-source-diagnostics.js");
  const f = fixture();
  try {
    expect(diagnose(f.file, "stranger", f.source)).toBeNull();
    expect(diagnose(f.file, "observer", "arr-" + randomUUID())).toBeNull();
    const initial = diagnose(f.file, "observer", f.source)!;
    expect(initial.health.latest).toBeNull();
    expect(initial.downloads.latest).toBeNull();
    expect(initial.health.observedAtMs).toBe(initial.downloads.observedAtMs);
    const binding = bind(f.file, f.source)!;
    expect(
      record(f.file, binding, { observedAtMs: f.now(), queue, history: page }),
    ).toBe("recorded");
    const result = diagnose(f.file, "observer", f.source)!;
    expect(result.downloads.latest?.queue).toEqual(queue);
    expect(result.health.observedAtMs).toBe(result.downloads.observedAtMs);
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      )
      .run("observer", f.source);
    expect(diagnose(f.file, "observer", f.source)).toBeNull();
    expect(
      diagnose(f.file, "admin", f.source)?.downloads.latest?.queue,
    ).toEqual(queue);
  } finally {
    f.close();
  }
});

test("complete queue conditions become durable source episodes, deduplicated and ack does not imply resolution", async () => {
  const {
    readSourceIncidentsUnderLease: incidents,
    acknowledgeSourceIncidentUnderLease: ack,
  } = await import("./arr-incident-centre.js");
  const { readSourceDiagnosticReportUnderLease: report } =
    await import("./arr-source-diagnostics.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!,
      token = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        token,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 30 * m,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const zero = {
      total: 0,
      rows: 0,
      waiting: 0,
      downloading: 0,
      paused: 0,
      importing: 0,
      blocked: 0,
      failed: 0,
      other: 0,
      sizeKnown: 0,
      sizeBytes: null,
      remainingKnown: 0,
      remainingBytes: null,
    };
    const complete = { ...zero, total: 2, rows: 2, blocked: 1, failed: 1 };
    const observe = (q: unknown) =>
      record(f.file, b, { observedAtMs: f.now(), queue: q, history: page });
    expect(observe(queue)).toBe("recorded");
    expect(incidents(f.file, "observer", f.source, 1)?.total).toBe(0);
    f.advance(m);
    expect(observe(complete)).toBe("recorded");
    const opened = incidents(f.file, "observer", f.source, 1)!;
    expect(opened.total).toBe(2);
    expect(opened.groups.map((x) => x.code)).toEqual([
      "download-queue-blocked",
      "download-queue-failed",
    ]);
    expect(
      opened.incidents.every(
        (x) =>
          x.lastObservedCount === 1 &&
          x.status === "open" &&
          x.severity === "warning",
      ),
    ).toBe(true);
    const id = opened.incidents.find(
      (i) => i.code === "download-queue-blocked",
    )!.id;
    expect(ack(f.file, "observer", f.source, id, token)).toBe(false);
    expect(ack(f.file, "admin", f.source, id, Buffer.alloc(32, 8))).toBe(false);
    expect(ack(f.file, "admin", f.source, id, token)).toBe(true);
    const ackAt = f.now();
    expect(observe(complete)).toBe("duplicate");
    f.advance(m);
    expect(observe({ ...complete, total: 3, rows: 3, blocked: 2 })).toBe(
      "recorded",
    );
    expect(ack(f.file, "admin", f.source, id, token)).toBe(true);
    expect(
      incidents(f.file, "observer", f.source, 1)?.incidents.find(
        (i) => i.id === id,
      ),
    ).toMatchObject({
      id,
      acknowledgedAtMs: ackAt,
      closedAtMs: null,
      status: "acknowledged",
      lastObservedCount: 2,
    });
    expect(incidents(f.file, "observer", f.source, 1)?.total).toBe(2);
    // Missing, partial, maintenance and unknown 'other' rows cannot clear the aggregate.
    f.advance(m);
    expect(observe(null)).toBe("recorded");
    f.advance(m);
    expect(observe(queue)).toBe("recorded");
    f.advance(m);
    f.db
      .prepare(
        "INSERT INTO arr_scheduler_maintenance_windows(id,instance_id,creator_id,created_at_ms,starts_at_ms,duration_ms,repeat_ms,ends_at_ms) VALUES(?,?,?,?,?,?,?,?)",
      )
      .run(
        randomUUID(),
        f.source,
        "admin",
        f.now() - 1,
        f.now() - 1,
        m,
        0,
        f.now() + m - 1,
      );
    expect(observe(zero)).toBe("recorded");
    f.advance(m);
    expect(observe({ ...zero, total: 1, rows: 1, other: 1 })).toBe("recorded");
    expect(
      incidents(f.file, "observer", f.source, 1)?.incidents.find(
        (i) => i.id === id,
      ),
    ).toMatchObject({ closedAtMs: null, stale: true });
    f.advance(m);
    expect(observe(zero)).toBe("recorded");
    const ended = incidents(f.file, "observer", f.source, 1)!;
    expect(
      ended.incidents.every(
        (i) =>
          i.status === "condition-ended" &&
          i.resolution === "condition-not-observed",
      ),
    ).toBe(true);
    expect(ack(f.file, "admin", f.source, id, token)).toBe(false);
    f.advance(m);
    expect(observe(complete)).toBe("recorded");
    const recur = incidents(f.file, "observer", f.source, 1)!;
    expect(recur.groups).toEqual([
      {
        code: "download-queue-blocked",
        episodes: 2,
        open: 1,
        acknowledgedOpen: 0,
      },
      {
        code: "download-queue-failed",
        episodes: 2,
        open: 1,
        acknowledgedOpen: 0,
      },
    ]);
    expect(recur.incidents[0]!.id).not.toBe(id);
    expect(report(f.file, "observer", f.source, 1)?.incidents.groups).toEqual(
      recur.groups,
    );
    expect(JSON.stringify(recur)).not.toMatch(
      /actor_id|actorId|admin@fixture|downloadId/,
    );
    f.db
      .prepare("DELETE FROM arr_instance_grants WHERE user_id='observer'")
      .run();
    expect(incidents(f.file, "observer", f.source, 1)).toBeNull();
    f.db
      .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='admin'")
      .run(f.now());
    expect(ack(f.file, "admin", f.source, recur.incidents[0]!.id, token)).toBe(
      false,
    );
    // Restore explicitly interrupts current episodes, not as observed success.
    resetRestoredAccess(f.file, f.now);
    expect(
      f.db
        .prepare("SELECT resolution FROM arr_download_incidents WHERE id=?")
        .get(recur.incidents[0]!.id),
    ).toMatchObject({ resolution: "restored" });
    expect(incidents(f.file, "admin", f.source, 1)).toBeNull();
    expect(f.db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
  } finally {
    f.close();
  }
});

test("stagnation reset, gap and lost candidates do not close a source episode; activation and retention explicit", async () => {
  const { readSourceIncidentsUnderLease: incidents } =
    await import("./arr-incident-centre.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const zero = {
      total: 0,
      rows: 0,
      waiting: 0,
      downloading: 0,
      paused: 0,
      importing: 0,
      blocked: 0,
      failed: 0,
      other: 0,
      sizeKnown: 0,
      sizeBytes: null,
      remainingKnown: 0,
      remainingBytes: null,
    };
    const active = { ...zero, total: 1, rows: 1, downloading: 1 };
    const track = {
      thresholdMinutes: 1,
      candidates: [{ key: "a".repeat(64), size: 100, remaining: 50 }],
    };
    const sample = (queue: unknown, tracking?: unknown) =>
      record(
        f.file,
        b,
        { observedAtMs: f.now(), queue, history: page },
        tracking,
      );
    expect(sample(active, track)).toBe("recorded");
    f.advance(m);
    expect(sample(active, track)).toBe("recorded");
    const risk = incidents(f.file, "observer", f.source, 1)!.incidents[0]!;
    expect(risk).toMatchObject({
      code: "download-possible-stagnation",
      status: "open",
      lastObservedCount: 1,
    });
    f.advance(2 * m);
    expect(sample(active, track)).toBe("recorded");
    f.advance(m);
    expect(sample(active, { ...track, candidates: [] })).toBe("recorded");
    expect(
      incidents(f.file, "observer", f.source, 1)?.incidents[0],
    ).toMatchObject({ id: risk.id, closedAtMs: null, stale: true });
    f.advance(m);
    expect(sample(zero)).toBe("recorded");
    expect(
      incidents(f.file, "observer", f.source, 1)?.incidents[0],
    ).toMatchObject({ id: risk.id, status: "condition-ended" });
    // New observed condition in a new activation cannot complete an old episode.
    f.advance(m);
    expect(sample(active, track)).toBe("recorded");
    f.advance(m);
    expect(sample(active, track)).toBe("recorded");
    const reopened = incidents(f.file, "observer", f.source, 1)!.incidents.find(
      (i) => i.status === "open",
    )!;
    expect(reopened.id).not.toBe(risk.id);
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), f.source);
    f.advance(m);
    expect(
      record(f.file, bind(f.file, f.source)!, {
        observedAtMs: f.now(),
        queue: zero,
        history: page,
      }),
    ).toBe("recorded");
    expect(
      f.db
        .prepare("SELECT resolution FROM arr_download_incidents WHERE id=?")
        .get(reopened.id),
    ).toMatchObject({ resolution: "activation-ended" });
    expect(incidents(f.file, "observer", f.source, 1)?.total).toBe(0);
    f.advance(366 * 86400000 + 1);
    const { maintainHealthRollupsUnderLease } =
      await import("./arr-health-rollup-store.js");
    expect(maintainHealthRollupsUnderLease(f.file)).not.toBeNull();
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_download_incidents").get()?.n,
    ).toBe(0);

    expect(
      record(f.file, bind(f.file, f.source)!, {
        observedAtMs: f.now(),
        queue: zero,
        history: page,
      }),
    ).toBe("recorded");
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_download_incidents").get()?.n,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test("download condition notifications are opt-in independently per channel, deduplicated and never backfilled", async () => {
  const {
    setDownloadNotificationPreferenceUnderLease: set,
    readSourceNotifications,
    markSourceNotificationUnderLease: mark,
  } = await import("./local-notifications.js");
  const {
    approveNotificationRouteUnderLease: approve,
    enqueueNotificationDeliveriesUnderLease: enqueue,
    claimNotificationDeliveryUnderLease: claim,
    admitNotificationDeliveryUnderLease: admit,
  } = await import("./local-notification-delivery.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!,
      token = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        token,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 30 * m,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const route = {
      id: randomUUID(),
      digest: "a".repeat(64),
      actorId: "admin",
      source: f.source,
      channel: "webhook" as const,
      mode: "individual" as const,
      recipientDigest: null,
      timeZone: "UTC",
      hour: 9,
    };
    expect(approve(f.file, "admin", token, route)).toBe(true);
    const zero = {
      total: 0,
      rows: 0,
      waiting: 0,
      downloading: 0,
      paused: 0,
      importing: 0,
      blocked: 0,
      failed: 0,
      other: 0,
      sizeKnown: 0,
      sizeBytes: null,
      remainingKnown: 0,
      remainingBytes: null,
    };
    const blocked = { ...zero, total: 1, rows: 1, blocked: 1 };
    const sample = (queue: unknown) =>
      record(f.file, b, { observedAtMs: f.now(), queue, history: page });
    const inbox = () =>
      readSourceNotifications(f.db, "admin", {
        source: f.source,
        days: 1,
        page: 1,
        unreadOnly: false,
        category: "download",
      });
    expect(sample(blocked)).toBe("recorded");
    expect(inbox()?.items).toEqual([]);
    expect(enqueue(f.file, [route])).toBe(0);
    expect(
      set(
        f.file,
        "admin",
        f.source,
        "internal",
        "individual",
        Buffer.alloc(32, 8),
      ),
    ).toBe(false);
    expect(
      set(f.file, "admin", f.source, "internal", "individual", token),
    ).toBe(true);
    expect(inbox()?.items).toEqual([]); // same-clock old event is not backfilled
    f.advance(m);
    expect(sample(blocked)).toBe("recorded");
    expect(inbox()?.items).toEqual([]);
    f.advance(m);
    expect(sample(zero)).toBe("recorded");
    expect(inbox()?.items).toEqual([
      expect.objectContaining({
        category: "download",
        code: "download-queue-blocked",
        transition: "condition-ended",
        severity: "info",
      }),
    ]);
    expect(enqueue(f.file, [route])).toBe(0);
    expect(set(f.file, "admin", f.source, "webhook", "individual", token)).toBe(
      true,
    );
    expect(enqueue(f.file, [route])).toBe(0);
    f.advance(m);
    expect(sample(blocked)).toBe("recorded");
    expect(enqueue(f.file, [route])).toBe(1);
    expect(enqueue(f.file, [route])).toBe(0);
    expect(inbox()?.items).toHaveLength(2);
    expect(mark(f.file, "admin", f.source, inbox()!.items[0]!.id, token)).toBe(
      true,
    );
    const token2 = Buffer.alloc(32, 1),
      c = claim(f.file, [route], token2)!;
    const payload = admit(f.file, route, c.id, token2)!;
    expect(payload).toMatchObject({
      items: [
        {
          category: "download",
          code: "download-queue-blocked",
          transition: "opened",
          severity: "warning",
        },
      ],
    });
    expect(JSON.stringify(payload)).not.toMatch(
      /lastObservedCount|admin@fixture|actorId|instance_id/,
    );
    expect(set(f.file, "admin", f.source, "webhook", "none", token)).toBe(true);
    expect(set(f.file, "admin", f.source, "internal", "none", token)).toBe(
      true,
    );
    expect(inbox()?.items).toEqual([]);
    f.advance(m);
    expect(sample(zero)).toBe("recorded");
    expect(enqueue(f.file, [route])).toBe(0);
    // Stored normalized events only: two openings and two observed condition endings.
    expect(
      f.db
        .prepare(
          "SELECT transition,count(*) AS n FROM arr_notification_events WHERE category='download' GROUP BY transition ORDER BY transition",
        )
        .all(),
    ).toEqual([
      { transition: "condition-ended", n: 2 },
      { transition: "opened", n: 2 },
    ]);
  } finally {
    f.close();
  }
});

test("download notification migration preserves calendar event, read and delivery links", () => {
  const f = fixture(true);
  try {
    const event = randomUUID(),
      route = randomUUID(),
      delivery = randomUUID(),
      t = f.now();
    f.db
      .prepare(
        "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        event,
        "fixture-calendar",
        f.source,
        f.activation,
        "calendar",
        "movie-file-available",
        "available",
        "info",
        t,
        null,
      );
    f.db
      .prepare(
        "INSERT INTO arr_calendar_notification_details VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        event,
        "movie",
        8,
        null,
        null,
        null,
        "Fictional movie",
        null,
        null,
        null,
      );
    f.db
      .prepare("INSERT INTO arr_notification_reads VALUES(?,?,?)")
      .run("admin", event, t);
    f.db
      .prepare(
        "INSERT INTO arr_notification_delivery_routes VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        route,
        "a".repeat(64),
        "admin",
        f.source,
        f.activation,
        "smtp",
        "individual",
        "admin",
        t,
        1,
      );
    f.db
      .prepare(
        "INSERT INTO arr_notification_deliveries VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        delivery,
        route,
        "a".repeat(64),
        "admin",
        f.activation,
        "event:" + event,
        1,
        0,
        "accepted",
        1,
        t,
        t,
        t,
        null,
        "transport-accepted",
      );
    f.db
      .prepare("INSERT INTO arr_notification_delivery_items VALUES(?,?)")
      .run(delivery, event);
    const names = [
      "arr_notification_events",
      "arr_notification_reads",
      "arr_calendar_notification_details",
      "arr_notification_delivery_items",
      "arr_notification_deliveries",
    ];
    const before = names.map((n) => f.db.prepare("SELECT * FROM " + n).all());
    f.db.exec(
      readFileSync(
        new URL(
          "../prisma/migrations/20261228100000_arr_download_notifications/migration.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(names.map((n) => f.db.prepare("SELECT * FROM " + n).all())).toEqual(
      before,
    );
    expect(f.db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_download_notification_preferences",
        )
        .get()?.n,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test("periodic diagnostics capture actual due UTC slots only, preserve partial coverage and enforce activation and grants", async () => {
  const { recordScheduledDiagnosticUnderLease: capture } =
    await import("./arr-scheduled-diagnostics.js");
  const { recordHealthObservationUnderLease: health } =
    await import("./arr-health-observation.js");
  const { readSourceDiagnosticReportUnderLease: report } =
    await import("./arr-source-diagnostics.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const read = () => report(f.file, "observer", f.source, 1)?.scheduled;
    expect(read()).toEqual({
      hour: [],
      day: [],
      basis: "captured-utc-slots-no-backfill",
    });
    expect(capture(f.file, b, f.now())).toBe(0);
    expect(
      health(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 20,
      }),
    ).toBe("recorded");
    expect(capture(f.file, b, f.now())).toBe(2);
    expect(capture(f.file, b, f.now())).toBe(0);
    expect(read()?.hour[0]).toMatchObject({
      healthState: "operational",
      downloadState: "unknown",
      coverage: null,
      capturedAtMs: f.now(),
    });
    expect(read()?.day[0]?.coverage).toMatchObject({
      downloadSlots: 0,
      queueCompleteSlots: 0,
      historyCompleteSlots: 0,
      healthRatio: 0,
    });
    f.advance(3 * 60 * m);
    expect(capture(f.file, b, f.now())).toBe(0);
    expect(
      health(f.file, b, {
        state: "degraded",
        observedAtMs: f.now(),
        latencyMs: 2200,
      }),
    ).toBe("recorded");
    expect(
      record(f.file, b, { observedAtMs: f.now(), queue, history: page }),
    ).toBe("recorded");
    expect(capture(f.file, b, f.now())).toBe(1);
    expect(read()?.hour.map((r) => r.downloadState)).toEqual([
      "partial",
      "unknown",
    ]);
    expect(read()?.hour).toHaveLength(2); // no slots invented for skipped hours
    expect(read()?.day).toHaveLength(1);
    expect(report(f.file, "other", f.source, 1)).toBeNull();
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='admin' AND instance_id=?",
      )
      .run(f.source);
    f.advance(24 * 60 * m);
    expect(capture(f.file, b, f.now())).toBeNull();
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), f.source);
    expect(read()).toEqual({
      hour: [],
      day: [],
      basis: "captured-utc-slots-no-backfill",
    });
    expect(capture(f.file, b, f.now())).toBeNull();
    expect(f.db.prepare("PRAGMA integrity_check").get()?.integrity_check).toBe(
      "ok",
    );
  } finally {
    f.close();
  }
});

test("scheduled summaries expire with local retention even without collector, archive data is never new evidence", async () => {
  const { recordScheduledDiagnosticUnderLease: capture } =
    await import("./arr-scheduled-diagnostics.js");
  const { recordHealthObservationUnderLease: health } =
    await import("./arr-health-observation.js");
  const { maintainNotificationRetentionUnderLease: retain } =
    await import("./local-notification-retention.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(
      health(f.file, b, {
        state: "unknown",
        observedAtMs: f.now(),
        latencyMs: null,
      }),
    ).toBe("recorded");
    expect(capture(f.file, b, f.now())).toBe(2);
    const count = () =>
      f.db
        .prepare(
          "SELECT period,count(*) AS n FROM arr_scheduled_diagnostics GROUP BY period ORDER BY period",
        )
        .all();
    expect(count()).toEqual([
      { period: "day", n: 1 },
      { period: "hour", n: 1 },
    ]);
    f.advance(91 * 86400000);
    expect(retain(f.file)).toBe(1);
    expect(count()).toEqual([{ period: "day", n: 1 }]);
    expect(capture(f.file, b, f.now())).toBe(0);
    f.advance(640 * 86400000);
    expect(retain(f.file)).toBe(1);
    expect(count()).toEqual([]);
  } finally {
    f.close();
  }
});

test("incident filters constrain SQL before bounded rows and groups, not just the visible recent slice", async () => {
  const { readSourceIncidentsUnderLease: incidents } =
    await import("./arr-incident-centre.js");
  const f = fixture();
  try {
    const insert = f.db.prepare(
      "INSERT INTO arr_download_incidents(id,instance_id,activation_id,code,opened_at_ms,last_seen_ms,last_observed_count,closed_at_ms,resolution) VALUES(?,?,?,?,?,?,1,?,'condition-not-observed')",
    );
    const rare = randomUUID();
    insert.run(
      rare,
      f.source,
      f.activation,
      "download-queue-failed",
      f.now() - 10000,
      f.now() - 9999,
      f.now() - 9998,
    );
    for (let i = 0; i < 105; i++)
      insert.run(
        randomUUID(),
        f.source,
        f.activation,
        "download-queue-blocked",
        f.now() - 1000 - i,
        f.now() - 999 - i,
        f.now() - 998 - i,
      );
    const all = incidents(f.file, "observer", f.source, 1)!;
    expect(all.total).toBe(106);
    expect(all.truncated).toBe(true);
    expect(all.incidents.some((r) => r.id === rare)).toBe(false);
    const filter = {
      code: "download-queue-failed",
      severity: "warning",
      status: "condition-ended",
    } as const;
    const exact = incidents(f.file, "observer", f.source, 1, filter)!;
    expect(exact).toMatchObject({
      filter,
      total: 1,
      truncated: false,
      incidents: [{ id: rare }],
      groups: [{ code: filter.code, episodes: 1, open: 0 }],
    });
    expect(
      incidents(f.file, "observer", f.source, 1, { severity: "critical" })
        ?.total,
    ).toBe(0);
    expect(
      incidents(f.file, "observer", f.source, 1, { status: "open" })?.total,
    ).toBe(0);
    expect(
      incidents(f.file, "observer", f.source, 1, { status: "acknowledged" })
        ?.total,
    ).toBe(0);
    expect(
      incidents(f.file, "observer", f.source, 1, { status: "condition-ended" })
        ?.total,
    ).toBe(106);
    expect(incidents(f.file, "stranger", f.source, 1, filter)).toBeNull();
    expect(
      incidents(f.file, "observer", f.source, 1, { code: "bad" } as never),
    ).toBeNull();
  } finally {
    f.close();
  }
});

test("exact masked transfer conditions deduplicate independently, distinguish absence and recurrence, never leak fingerprints", async () => {
  const {
    readSourceIncidentsUnderLease: incidents,
    acknowledgeSourceIncidentUnderLease: ack,
  } = await import("./arr-incident-centre.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!,
      token = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        token,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 30 * m,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const zero = {
      ...queue,
      total: 0,
      rows: 0,
      waiting: 0,
      downloading: 0,
      paused: 0,
      importing: 0,
      blocked: 0,
      failed: 0,
      other: 0,
      sizeKnown: 0,
      sizeBytes: null,
      remainingKnown: 0,
      remainingBytes: null,
    };
    const blocked = { ...zero, total: 2, rows: 2, blocked: 2 };
    const scope = "a".repeat(64),
      k1 = "b".repeat(64),
      k2 = "c".repeat(64);
    const rows = [
      { key: k1, state: "blocked" },
      { key: k2, state: "blocked" },
    ] as const;
    const observe = (q: typeof zero | null, input?: unknown) =>
      record(
        f.file,
        b,
        { observedAtMs: f.now(), queue: q, history: page },
        undefined,
        input,
      );
    const byTransfer = () =>
      incidents(f.file, "observer", f.source, 1, { scope: "transfer" })!;
    expect(observe(blocked, { scope, rows })).toBe("recorded");
    const first = byTransfer();
    expect(first.total).toBe(2);
    expect(
      first.incidents.every(
        (i) => i.scope === "transfer" && i.lastObservedCount === 1,
      ),
    ).toBe(true);
    expect(
      incidents(f.file, "observer", f.source, 1, { scope: "source" })?.total,
    ).toBe(1);
    expect(JSON.stringify(first)).not.toContain(k1);
    expect(JSON.stringify(first)).not.toContain(scope);
    expect(observe(blocked, { scope, rows })).toBe("duplicate");
    const id = first.incidents[0]!.id;
    expect(ack(f.file, "observer", f.source, id, token)).toBe(false);
    expect(ack(f.file, "admin", f.source, id, token)).toBe(true);
    f.advance(m);
    expect(observe(blocked, { scope, rows })).toBe("recorded");
    expect(byTransfer().total).toBe(2);
    expect(byTransfer().incidents.find((i) => i.id === id)?.status).toBe(
      "acknowledged",
    );
    f.advance(m);
    expect(observe(blocked, { scope, rows: [rows[0]] })).toBe("recorded"); // missing identity cannot resolve neighbor
    expect(byTransfer().incidents.every((i) => i.closedAtMs === null)).toBe(
      true,
    );
    f.advance(3 * m);
    expect(observe(null)).toBe("recorded");
    expect(
      byTransfer().incidents.every((i) => i.stale && i.closedAtMs === null),
    ).toBe(true);
    f.advance(m);
    expect(
      observe(
        { ...zero, total: 1, rows: 1, blocked: 1 },
        { scope, rows: [rows[0]] },
      ),
    ).toBe("recorded");
    expect(
      byTransfer().incidents.filter((i) => i.status === "condition-ended"),
    ).toHaveLength(1);
    f.advance(m);
    expect(observe(blocked, { scope, rows })).toBe("recorded");
    expect(byTransfer().total).toBe(3);
    expect(
      byTransfer().incidents.filter((i) => i.closedAtMs === null),
    ).toHaveLength(2);
    expect(
      byTransfer().incidents.filter((i) => i.status === "open").length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      incidents(f.file, "stranger", f.source, 1, { scope: "transfer" }),
    ).toBeNull();
    const { previewRestoreImpact } =
      await import("./local-recovery-impact.mjs");
    expect(
      previewRestoreImpact(
        f.file,
        "synthetic.arrpilot",
        "plain",
        "keys-verified",
      ).reset.downloadIncidentsQuarantined,
    ).toBe(3);
    resetRestoredAccess(f.file, f.now);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_transfer_condition_episodes WHERE closed_at_ms IS NULL",
        )
        .get()?.n,
    ).toBe(0);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_transfer_condition_episodes WHERE resolution='restored'",
        )
        .get()?.n,
    ).toBe(2);
  } finally {
    f.close();
  }
});

test("per-transfer stagnation requires continuous observations; restart/gap not recovery, observed progress ends condition", async () => {
  const { readSourceIncidentsUnderLease: incidents } =
    await import("./arr-incident-centre.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const q = {
      ...queue,
      total: 1,
      rows: 1,
      waiting: 0,
      downloading: 1,
      paused: 0,
      importing: 0,
      blocked: 0,
      failed: 0,
      other: 0,
      sizeKnown: 1,
      sizeBytes: 100,
      remainingKnown: 1,
      remainingBytes: 50,
    };
    const scope = "a".repeat(64),
      key = "b".repeat(64),
      e1 = "c".repeat(64),
      e2 = "d".repeat(64);
    const observe = (e: string, remaining: number) =>
      record(
        f.file,
        b,
        {
          observedAtMs: f.now(),
          queue: { ...q, remainingBytes: remaining },
          history: page,
        },
        { thresholdMinutes: 2, candidates: [{ key: e, size: 100, remaining }] },
        { scope, rows: [{ key, state: "downloading", stagnationKey: e }] },
      );
    const read = () =>
      incidents(f.file, "observer", f.source, 1, {
        scope: "transfer",
        code: "download-possible-stagnation",
      })!;
    expect(observe(e1, 50)).toBe("recorded");
    f.advance(m);
    expect(observe(e1, 50)).toBe("recorded");
    f.advance(m);
    expect(observe(e1, 50)).toBe("recorded");
    expect(read().total).toBe(1);
    const id = read().incidents[0]!.id;
    f.advance(3 * m);
    expect(observe(e2, 50)).toBe("recorded");
    expect(read().incidents[0]?.closedAtMs).toBeNull();
    f.advance(m);
    expect(observe(e2, 49)).toBe("recorded");
    expect(read().incidents[0]).toMatchObject({
      id,
      status: "condition-ended",
      resolution: "condition-not-observed",
    });
    f.advance(m);
    expect(observe(e2, 49)).toBe("recorded");
    f.advance(m);
    expect(observe(e2, 49)).toBe("recorded");
    expect(read().total).toBe(2);
    f.advance(m);
    expect(
      record(
        f.file,
        b,
        { observedAtMs: f.now(), queue: q, history: page },
        undefined,
        { scope: "f".repeat(64), rows: [{ key, state: "downloading" }] },
      ),
    ).toBe("recorded");
    expect(
      read().incidents.some((i) => i.resolution === "activation-ended"),
    ).toBe(true);
    expect(read().incidents.every((i) => i.closedAtMs !== null)).toBe(true);
    f.advance(367 * 86400000);
    const { maintainNotificationRetentionUnderLease: retain } =
      await import("./local-notification-retention.js");
    expect(retain(f.file)).not.toBeNull();
    expect(
      f.db
        .prepare("SELECT count(*) AS n FROM arr_transfer_condition_episodes")
        .get()?.n,
    ).toBe(0);
  } finally {
    f.close();
  }
});
