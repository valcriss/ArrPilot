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
function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-health-vt-"));
  const file = join(dir, "test.db"),
    db = new DatabaseSync(file, { allowExtension: false });
  db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
  const root = new URL("../prisma/migrations/", import.meta.url);
  for (const name of readdirSync(root, { withFileTypes: true })
    .filter((x) => x.isDirectory())
    .map((x) => x.name)
    .sort())
    db.exec(readFileSync(new URL(name + "/migration.sql", root), "utf8"));
  let now = at;
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  const source = "arr-" + randomUUID(),
    activation = randomUUID();
  db.prepare(
    "INSERT INTO user_accounts VALUES (?,?,1,'administrator',CURRENT_TIMESTAMP)",
  ).run("admin", "admin@fixture.invalid");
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
    for (let i = 0; i <= 120; i++) {
      expect(record(f.file, b, sample(), tracking)).toBe("recorded");
      if (i < 120)
        expect(
          history(f.file, "admin", f.source, 1)?.latest?.queue?.stagnation,
        ).toEqual({ thresholdMinutes: 120, eligible: 1, possible: 0 });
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
