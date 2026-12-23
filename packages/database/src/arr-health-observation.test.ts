import {
  previewRestoreImpact,
  resetRestoredAccess,
} from "./local-recovery-impact.mjs";
import { createSecretEnvelope } from "@arrpilot/security";
import { expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  readHealthCollectorBindingUnderLease as bind,
  recordHealthObservationUnderLease as record,
  readHealthHistoryUnderLease as history,
} from "./arr-health-observation.js";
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
test("persistent health collector uses exact authorized activation and bounded one sample/minute; maintenance never resolves a failure", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(b).toMatchObject({
      sourceId: f.source,
      activationId: f.activation,
      actorId: "admin",
      kind: "radarr",
    });
    expect(bind(f.file, "arr-" + randomUUID())).toBeNull();
    const sample = (state: "operational" | "unavailable" | "auth-rejected") =>
      record(f.file, b, { state, observedAtMs: f.now(), latencyMs: 150 });
    expect(sample("unavailable")).toBe("recorded");
    expect(sample("unavailable")).toBe("duplicate");
    f.advance(m);
    expect(sample("unavailable")).toBe("recorded");
    f.advance(m);
    expect(sample("unavailable")).toBe("recorded");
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
        f.now(),
        m,
        0,
        f.now() + m,
      );
    expect(sample("operational")).toBe("recorded");
    f.advance(m);
    expect(
      history(f.file, "observer", f.source, 1)?.incidents[0],
    ).toMatchObject({
      suspectedAtMs: at,
      openedAtMs: at + 2 * m,
      closedAtMs: null,
      reason: "unavailable",
    });
    expect(sample("operational")).toBe("recorded");
    f.advance(m);
    const result = history(f.file, "observer", f.source, 1)!;
    expect(result.incidents[0]).toMatchObject({
      resolution: "observed-recovery",
      closedAtMs: at + 4 * m,
    });
    expect(result.statistics.duration).toMatchObject({
      unavailable: 3 * m,
      maintenance: m,
      operational: m,
    });
    expect(result.statistics.coverageRatio).toBe((5 * m) / 86400000);
    expect(JSON.stringify(result)).not.toMatch(
      /activationId|actorId|fixture.invalid|envelope/u,
    );
    f.db
      .prepare("DELETE FROM arr_instance_grants WHERE user_id='observer'")
      .run();
    expect(history(f.file, "observer", f.source, 1)).toBeNull();
    f.db
      .prepare("UPDATE arr_instances SET is_enabled=0 WHERE id=?")
      .run(f.source);
    expect(sample("auth-rejected")).toBe("denied");
    expect(bind(f.file, f.source)).toBeNull();
  } finally {
    f.close();
  }
});
test("no incident is manufactured across unknown gaps, old activations cannot record to new source", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(
      record(f.file, b, {
        state: "auth-rejected",
        observedAtMs: at,
        latencyMs: 20,
      }),
    ).toBe("recorded");
    f.advance(10 * m);
    expect(
      history(f.file, "admin", f.source, 1)?.statistics.duration[
        "auth-rejected"
      ],
    ).toBe(m);
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), f.source);
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 20,
      }),
    ).toBe("denied");
    const replacement = bind(f.file, f.source)!;
    expect(
      record(f.file, replacement, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 20,
      }),
    ).toBe("recorded");
    expect(
      f.db.prepare("SELECT resolution FROM arr_health_incidents").get()
        ?.resolution,
    ).toBe("activation-ended");
    expect(history(f.file, "admin", f.source, 1)?.incidents).toEqual([]);
  } finally {
    f.close();
  }
});

test("restore preserves observations but quarantines the incident and clears tracker, never claims recovery", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(
      record(f.file, b, {
        state: "auth-rejected",
        observedAtMs: at,
        latencyMs: 20,
      }),
    ).toBe("recorded");
    expect(
      previewRestoreImpact(f.file, "archive", "fixture", "fixture").reset,
    ).toMatchObject({
      healthIncidentsQuarantined: 1,
      healthTrackersCleared: 1,
    });
    f.advance(m);
    resetRestoredAccess(f.file, f.now);
    expect(
      f.db
        .prepare("SELECT resolution,closed_at_ms FROM arr_health_incidents")
        .get(),
    ).toMatchObject({ resolution: "restored", closed_at_ms: at + m });
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_health_trackers").get()?.n,
    ).toBe(0);
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_health_observations").get()
        ?.n,
    ).toBe(1);
    expect(history(f.file, "admin", f.source, 1)).toBeNull();
  } finally {
    f.close();
  }
});
