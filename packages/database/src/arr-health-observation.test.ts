import { insertCustomRoleDefinitionWithinWriter } from "./custom-role-store.mjs";
import { insertSessionAssuranceWithinWriter } from "./mfa-policy-store.mjs";
import {
  seedFictionalPasswordCredential,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import { maintainNotificationRetentionUnderLease } from "./local-notification-retention.js";
import {
  claimCalendarObservationWindowUnderLease,
  recordCalendarObservationUnderLease,
  readCalendarObservationStatusUnderLease,
} from "./local-calendar-notifications.js";
import {
  calendarWindowsAt,
  type CalendarNativeObservation,
} from "./local-calendar-notification-types.js";
import {
  approveNotificationRouteUnderLease,
  requestNotificationRouteTestUnderLease,
  reviewNotificationRoutesUnderLease,
  disableNotificationRouteUnderLease,
  enqueueNotificationDeliveriesUnderLease,
  claimNotificationDeliveryUnderLease,
  admitNotificationDeliveryUnderLease,
  checkNotificationDispatchUnderLease,
  finishNotificationDeliveryUnderLease,
  recoverNotificationDeliveriesUnderLease,
  normalizedNotificationRecipientDigest,
  completedNotificationWindow,
} from "./local-notification-delivery.js";
import type { DeliveryRouteBinding } from "./local-notification-delivery-types.js";
import {
  markSourceNotificationUnderLease,
  setSourceNotificationPreferenceUnderLease,
  setCalendarNotificationPreferenceUnderLease,
  recordBackupNotificationsUnderLease,
  recordSecurityNotificationUnderLease,
  readAccountSecurityNotificationsUnderLease,
} from "./local-notifications.js";
import {
  recordMcpToolObservationUnderLease,
  recordProductionMcpToolObservationUnderLease,
  readAuthorizedProductionMcpStatistics,
  readLocalMcpStatisticsUnderLease,
} from "./local-mcp-statistics.js";
import {
  readLocalReadinessUnderLease,
  readLocalMetricsAggregateUnderLease,
  readLocalSystemHealthUnderLease,
} from "./local-system-health.js";
import { disableArrConnectionUnderLease } from "./arr-active-connection.js";
import { maintainHealthRollupsUnderLease as rollup } from "./arr-health-rollup-store.js";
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
  readServiceUpdateDueUnderLease as updateDue,
  recordHealthObservationUnderLease as record,
  readHealthHistoryUnderLease as history,
} from "./arr-health-observation.js";
const at = 1800000000000,
  m = 60000;
function fixture(beforeCalendar = false) {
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
        !beforeCalendar || name < "20261223162000_arr_calendar_notifications",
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
    expect(result.incidentTotals).toMatchObject({
      count: 1,
      open: 0,
      observedRecoveries: 1,
      interrupted: 0,
      elapsedMs: 4 * m,
      observedUnavailableMs: 3 * m,
    });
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
      healthAlertsQuarantined: 1,
    });
    f.advance(m);
    resetRestoredAccess(f.file, f.now);
    expect(
      f.db
        .prepare("SELECT resolution,closed_at_ms FROM arr_health_incidents")
        .get(),
    ).toMatchObject({ resolution: "restored", closed_at_ms: at + m });
    expect(
      f.db.prepare("SELECT resolution FROM arr_health_alerts").get()
        ?.resolution,
    ).toBe("restored");
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_health_alert_events WHERE kind='interrupted'",
        )
        .get()?.n,
    ).toBe(1);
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

test("closed-hour contributions persist exactly once, old detailed data cannot be purged before rollup and daily data survives hourly retention", () => {
  const f = fixture(),
    hour = 3600000,
    day = 86400000;
  try {
    const b = bind(f.file, f.source)!;
    f.advance(hour - 30000);
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 190,
      }),
    ).toBe("recorded");
    f.advance(40000);
    expect(
      record(f.file, b, {
        state: "unavailable",
        observedAtMs: f.now(),
        latencyMs: 900,
      }),
    ).toBe("recorded");
    f.advance(8 * day);
    expect(rollup(f.file, 1)).toMatchObject({
      hoursFinalized: 1,
      rawDeleted: 0,
    });
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_health_observations").get()
        ?.n,
    ).toBe(2);
    expect(rollup(f.file, 1)).toMatchObject({
      hoursFinalized: 1,
      rawDeleted: 2,
    });
    const result = history(f.file, "admin", f.source, 30)!;
    expect(result).toMatchObject({
      days: 30,
      windowBasis: "utc-calendar-days",
      quantilePrecisionMs: 100,
      statistics: {
        duration: { operational: 40000, unavailable: 60000 },
        observedChecks: 2,
        errorRatio: 0.5,
        latency: { count: 2, minMs: 190, maxMs: 900, meanMs: 545 },
      },
      latest: null,
    });
    expect(result.statistics.coverageRatio).toBe(
      100000 / (result.statistics.toMs - result.statistics.fromMs),
    );
    expect(rollup(f.file)).toMatchObject({ hoursFinalized: 0, rawDeleted: 0 });
    expect(history(f.file, "admin", f.source, 30)?.statistics).toEqual(
      result.statistics,
    );
    f.advance(95 * day);
    expect(rollup(f.file)).toMatchObject({
      hoursFinalized: 0,
      hoursDeleted: 2,
    });
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_health_rollups WHERE period='day'",
        )
        .get()?.n,
    ).toBe(1);
    expect(history(f.file, "admin", f.source, 365)?.statistics).toMatchObject({
      duration: { operational: 40000, unavailable: 60000 },
      observedChecks: 2,
    });
    expect(history(f.file, "admin", f.source, 30)?.statistics).toMatchObject({
      coverageRatio: 0,
      availableRatio: null,
    });
    f.advance(730 * day);
    expect(rollup(f.file)).toMatchObject({ daysDeleted: 1 });
  } finally {
    f.close();
  }
});
test("maintenance after restart cannot materialize an incomplete or future hour; unknown gaps are not filled", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 200,
      }),
    ).toBe("recorded");
    expect(rollup(f.file)).toMatchObject({ hoursFinalized: 0 });
    f.advance(3600000);
    expect(rollup(f.file)).toMatchObject({ hoursFinalized: 0 });
    f.advance(60000);
    expect(rollup(f.file)).toMatchObject({ hoursFinalized: 1 });
    f.advance(10 * 86400000);
    expect(rollup(f.file)).toMatchObject({ hoursFinalized: 0, rawDeleted: 1 });
    const r = history(f.file, "observer", f.source, 30)!;
    expect(r.statistics.duration.operational).toBe(60000);
    expect(r.statistics.duration.unknown).toBe(
      r.statistics.toMs - r.statistics.fromMs - 60000,
    );
    f.db
      .prepare("DELETE FROM arr_instance_grants WHERE user_id='observer'")
      .run();
    expect(history(f.file, "observer", f.source, 30)).toBeNull();
  } finally {
    f.close();
  }
});

test("trend pages cover the chosen UTC interval exactly with unknown gaps and no hidden rows", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 190,
      }),
    ).toBe("recorded");
    f.advance(8 * 86400000);
    rollup(f.file);
    const long = history(f.file, "admin", f.source, 365, 1)!;
    expect(long.trend).toMatchObject({
      page: 1,
      total: 365,
      nextPage: 2,
      granularity: "day",
    });
    expect(long.trend?.buckets).toHaveLength(31);
    expect(long.trend?.buckets[0]?.toMs).toBe(f.now());
    const measured = long.trend?.buckets.find((b) => b.observedChecks > 0);
    expect(measured).toMatchObject({
      quantilePrecisionMs: 100,
      duration: { operational: 60000 },
      latency: { count: 1, minMs: 190, maxMs: 190 },
    });
    expect(
      long.trend?.buckets.some(
        (b) => b.coverageRatio === 0 && b.availableRatio === null,
      ),
    ).toBe(true);
    const last = history(f.file, "admin", f.source, 365, 12)!;
    expect(last.trend).toMatchObject({ page: 12, total: 365, nextPage: null });
    expect(last.trend?.buckets).toHaveLength(24);
    expect(history(f.file, "admin", f.source, 365, 13)).toBeNull();
    expect(
      history(f.file, "observer", f.source, 1, 1)?.trend?.granularity,
    ).toBe("hour");
    expect(history(f.file, "observer", f.source, 1, 2)).toBeNull();
  } finally {
    f.close();
  }
});

test("detailed observation cap applies backpressure instead of silently dropping unrolled evidence", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    f.db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<10800)
      INSERT INTO arr_health_observations(instance_id,activation_id,observed_at_ms,slot,state,latency_ms)
      SELECT ?,?,?-i*60000,(?-i*60000)/60000,'operational',100 FROM n`,
      )
      .run(f.source, f.activation, f.now(), f.now());
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 100,
      }),
    ).toBe("denied");
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_health_observations").get()
        ?.n,
    ).toBe(10800);
    expect(rollup(f.file)?.hoursFinalized).toBe(32);
    expect(
      Number(
        f.db.prepare("SELECT count(*) AS n FROM arr_health_observations").get()
          ?.n,
      ),
    ).toBeLessThan(10800);
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 100,
      }),
    ).toBe("recorded");
  } finally {
    f.close();
  }
});

test("active health alert events deduplicate, require known evidence for recovery, and preserve maintenance and unknown gaps", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const warning = {
      nativeHealth: "critical" as const,
      storage: "warning" as const,
      latency: "warning" as const,
    };
    const unknown = {
      nativeHealth: "unknown" as const,
      storage: "unknown" as const,
      latency: "unknown" as const,
    };
    const normal = {
      nativeHealth: "normal" as const,
      storage: "normal" as const,
      latency: "normal" as const,
    };
    const sample = (
      state: "degraded" | "operational" | "unknown",
      alertEvidence: typeof warning | typeof unknown | typeof normal,
    ) =>
      record(f.file, b, {
        state,
        alertEvidence,
        observedAtMs: f.now(),
        latencyMs: 2200,
      });
    expect(sample("degraded", warning)).toBe("recorded");
    const alerts = history(f.file, "observer", f.source, 1)?.alerts;
    expect(alerts?.map((a) => a.code).sort()).toEqual([
      "latency-warning",
      "native-health-error",
      "storage-warning",
    ]);
    f.advance(m);
    expect(sample("degraded", warning)).toBe("recorded");
    expect(
      history(f.file, "observer", f.source, 1)?.alerts?.map((a) => a.id),
    ).toEqual(alerts?.map((a) => a.id));
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_health_alert_events").get()
        ?.n,
    ).toBe(3);
    f.advance(3 * m);
    expect(sample("unknown", unknown)).toBe("recorded");
    expect(
      history(f.file, "observer", f.source, 1)?.alerts?.every((a) => a.stale),
    ).toBe(true);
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
    expect(sample("operational", normal)).toBe("recorded");
    expect(history(f.file, "observer", f.source, 1)?.alerts).toHaveLength(3);
    f.advance(m);
    expect(sample("operational", normal)).toBe("recorded");
    expect(history(f.file, "observer", f.source, 1)?.alerts).toEqual([]);
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_health_alert_events").get()
        ?.n,
    ).toBe(6);
    f.advance(m);
    expect(sample("degraded", warning)).toBe("recorded");
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_health_alert_events WHERE kind='opened'",
        )
        .get()?.n,
    ).toBe(6);
    f.db
      .prepare("DELETE FROM arr_instance_grants WHERE user_id='observer'")
      .run();
    expect(history(f.file, "observer", f.source, 1)).toBeNull();
  } finally {
    f.close();
  }
});

test("explicit source disable terminates incident and alert evidence without claiming recovery", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(
      record(f.file, b, {
        state: "auth-rejected",
        observedAtMs: f.now(),
        latencyMs: 20,
      }),
    ).toBe("recorded");
    f.advance(m);
    const token = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        token,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60000,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    expect(
      disableArrConnectionUnderLease(f.file, "admin", f.source, token),
    ).toBe(true);
    expect(
      f.db.prepare("SELECT resolution FROM arr_health_incidents").get()
        ?.resolution,
    ).toBe("activation-ended");
    expect(
      f.db.prepare("SELECT resolution FROM arr_health_alerts").get()
        ?.resolution,
    ).toBe("activation-ended");
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_health_alert_events WHERE kind='interrupted'",
        )
        .get()?.n,
    ).toBe(1);
    expect(history(f.file, "admin", f.source, 1)).toBeNull();
  } finally {
    f.close();
  }
});

test("global system health counters require an active administrator MFA browser session", () => {
  const f = fixture();
  try {
    f.db.exec(
      "CREATE TABLE _prisma_migrations(finished_at TEXT,rolled_back_at TEXT); INSERT INTO _prisma_migrations VALUES('now',NULL)",
    );
    const token = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        token,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60000,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const r = readLocalSystemHealthUnderLease(f.file, "admin", token)!;
    expect(r.database).toMatchObject({
      journalMode: "wal",
      schemaMigrations: 1,
    });
    expect(r.sources).toMatchObject({ enabled: 1, unknown: 1 });
    f.db
      .prepare(
        "INSERT OR REPLACE INTO installation_settings VALUES(1,'fr','Europe/Paris')",
      )
      .run();
    expect(readLocalReadinessUnderLease(f.file)).toBe(true);
    expect(
      readLocalSystemHealthUnderLease(f.file, "observer", token),
    ).toBeNull();
    expect(
      readLocalSystemHealthUnderLease(f.file, "admin", Buffer.alloc(32, 9)),
    ).toBeNull();
    const b = bind(f.file, f.source)!;
    expect(
      record(f.file, b, {
        state: "auth-rejected",
        observedAtMs: f.now(),
        latencyMs: 20,
      }),
    ).toBe("recorded");
    const fresh = readLocalSystemHealthUnderLease(f.file, "admin", token)!;
    expect(fresh).toMatchObject({
      sources: { unavailable: 1, unknown: 0 },
      activeAlerts: 1,
    });
    expect(readLocalReadinessUnderLease(f.file)).toBe(true);
    f.db.prepare("DELETE FROM installation_settings").run();
    expect(readLocalReadinessUnderLease(f.file)).toBe(false);
    f.advance(2 * m);
    expect(readLocalSystemHealthUnderLease(f.file, "admin", token)).toBeNull();
  } finally {
    f.close();
  }
});

test("MCP daily callback statistics aggregate exact counts/latency and require a current administrator session", () => {
  const f = fixture();
  try {
    const token = Buffer.alloc(32, 7);
    function login() {
      const fixtureSessionId = randomUUID();
      f.db
        .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
        .run(
          fixtureSessionId,
          "admin",
          token,
          f.now() - 1000,
          f.now() - 100,
          f.now() + 60000,
        );
      recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    }
    const tool = "get_instance_health";
    expect(
      recordMcpToolObservationUnderLease(f.file, {
        tool,
        actor: "admin",
        client: "sdk",
        outcome: "success",
        latencyMs: 10,
      }),
    ).toBe(true);
    expect(
      recordMcpToolObservationUnderLease(f.file, {
        tool,
        actor: "admin",
        client: "sdk",
        outcome: "error",
        latencyMs: 30,
      }),
    ).toBe(true);
    expect(
      recordMcpToolObservationUnderLease(f.file, {
        tool: "get_system_health",
        actor: "unknown",
        client: "unknown",
        outcome: "success",
        latencyMs: 60,
      }),
    ).toBe(true);
    expect(
      recordMcpToolObservationUnderLease(f.file, {
        tool: "private message!",
        actor: "admin",
        client: "sdk",
        outcome: "success",
        latencyMs: 10,
      }),
    ).toBe(false);
    login();
    const result = readLocalMcpStatisticsUnderLease(f.file, "admin", token, 1)!;
    expect(result.summary).toMatchObject({
      calls: 3,
      errors: 1,
      latencyTotalMs: 100,
      latencyMinMs: 10,
      latencyMaxMs: 60,
      latencyMeanMs: 100 / 3,
    });
    expect(result.tools[0]).toMatchObject({
      key: tool,
      calls: 2,
      errors: 1,
      latencyMeanMs: 20,
    });
    expect(result.clients).toMatchObject([
      { key: "sdk", calls: 2 },
      { key: "unknown", calls: 1 },
    ]);
    expect(
      readLocalMcpStatisticsUnderLease(f.file, "observer", token, 1),
    ).toBeNull();
    expect(
      readLocalMcpStatisticsUnderLease(f.file, "admin", Buffer.alloc(32), 1),
    ).toBeNull();
    f.advance(750 * 86400000);
    expect(
      recordMcpToolObservationUnderLease(f.file, {
        tool,
        actor: "admin",
        client: "sdk",
        outcome: "success",
        latencyMs: 2,
      }),
    ).toBe(true);
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_mcp_daily_statistics").get()
        ?.n,
    ).toBe(1);
  } finally {
    f.close();
  }
});

test("version status records observed version not activation baseline, hourly snapshots and daily update proof are scoped and expire honestly", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(history(f.file, "observer", f.source, 1)?.versions).toMatchObject({
      activationVersion: b.version,
      observed: null,
      activationCompatibility: "unknown",
      update: { state: "unknown", checkedAtMs: null },
    });
    expect(updateDue(f.file, b)).toBe(true);
    function sample(version: string, withUpdate = false) {
      return {
        state:
          version === b.version
            ? ("operational" as const)
            : ("incompatible" as const),
        observedAtMs: f.now(),
        latencyMs: 20,
        versionEvidence: {
          status: { version, branch: "master" as const, observedAtMs: f.now() },
          ...(withUpdate
            ? {
                update: {
                  checkedAtMs: f.now(),
                  state: "available" as const,
                  candidateVersion: "7.0.4.1",
                },
              }
            : {}),
        },
      };
    }
    expect(record(f.file, b, sample(b.version, true))).toBe("recorded");
    const v = history(f.file, "observer", f.source, 1)?.versions;
    expect(v).toMatchObject({
      observed: { version: b.version, branch: "master", stale: false },
      activationCompatibility: "matches-activation",
      update: {
        state: "available",
        checkedVersion: b.version,
        checkedBranch: "master",
        candidateVersion: "7.0.4.1",
        stale: false,
      },
    });
    expect(updateDue(f.file, b)).toBe(false);
    f.advance(m);
    expect(record(f.file, b, sample(b.version))).toBe("recorded");
    expect(
      f.db
        .prepare("SELECT count(*) AS n FROM arr_service_version_observations")
        .get()?.n,
    ).toBe(1);
    expect(
      history(f.file, "observer", f.source, 1)?.versions?.observed
        ?.observedAtMs,
    ).toBe(f.now());
    f.advance(m);
    expect(
      record(f.file, b, {
        state: "auth-rejected",
        observedAtMs: f.now(),
        latencyMs: 20,
      }),
    ).toBe("recorded");
    expect(history(f.file, "observer", f.source, 1)?.versions).toMatchObject({
      observed: { version: b.version, stale: true },
      activationCompatibility: "unknown",
      update: { state: "unknown", candidateVersion: null, stale: true },
    });
    f.advance(60 * m);
    expect(
      record(f.file, b, { ...sample("7.0.4.1"), state: "operational" }),
    ).toBe("denied");
    expect(record(f.file, b, sample("7.0.4.1"))).toBe("recorded");
    expect(history(f.file, "observer", f.source, 1)?.versions).toMatchObject({
      observed: { version: "7.0.4.1", stale: false },
      activationVersion: b.version,
      activationCompatibility: "changed-since-activation",
      update: { state: "unknown", candidateVersion: null, stale: true },
      history: [{ version: "7.0.4.1" }, { version: b.version }],
    });
    f.advance(86400000);
    expect(updateDue(f.file, b)).toBe(true);
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='observer' AND instance_id=?",
      )
      .run(f.source);
    expect(history(f.file, "observer", f.source, 1)).toBeNull();
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='admin' AND instance_id=?",
      )
      .run(f.source);
    expect(updateDue(f.file, b)).toBe(false);
    expect(record(f.file, b, sample(b.version))).toBe("denied");
  } finally {
    f.close();
  }
});

test("version proof retention is bounded and prior activation history is not visible", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 20,
        versionEvidence: {
          status: {
            version: b.version,
            branch: "master",
            observedAtMs: f.now(),
          },
          update: {
            checkedAtMs: f.now(),
            state: "current",
            candidateVersion: null,
          },
        },
      }),
    ).toBe("recorded");
    expect(history(f.file, "admin", f.source, 1)?.versions?.update.state).toBe(
      "current",
    );
    expect(() =>
      f.db
        .prepare(
          "INSERT INTO arr_service_version_observations VALUES(?,?,?,?,?,?,?)",
        )
        .run(
          f.source,
          b.activationId,
          Math.floor(f.now() / 3600000) * 3600000 + 3600000,
          f.now(),
          f.now(),
          "invalid",
          "master",
        ),
    ).toThrow();
    f.advance(367 * 86400000);
    rollup(f.file);
    expect(
      f.db
        .prepare("SELECT count(*) AS n FROM arr_service_version_observations")
        .get()?.n,
    ).toBe(0);
    expect(
      f.db
        .prepare("SELECT count(*) AS n FROM arr_service_update_observations")
        .get()?.n,
    ).toBe(0);
    expect(history(f.file, "admin", f.source, 1)?.versions).toMatchObject({
      observed: null,
      update: { state: "unknown", checkedAtMs: null },
    });
  } finally {
    f.close();
  }
});

test("internal notification events deduplicate persistent alert transitions, enforce current visibility, mark read and honor actor modes", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60000,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    f.db
      .prepare(
        "INSERT OR REPLACE INTO installation_settings VALUES(1,'fr','Europe/Paris')",
      )
      .run();
    const evidence = {
      nativeHealth: "warning" as const,
      storage: "normal" as const,
      latency: "normal" as const,
    };
    expect(
      record(f.file, b, {
        state: "degraded",
        observedAtMs: f.now(),
        latencyMs: 20,
        alertEvidence: evidence,
        versionEvidence: {
          status: {
            version: b.version,
            branch: "master",
            observedAtMs: f.now(),
          },
          update: {
            checkedAtMs: f.now(),
            state: "available",
            candidateVersion: "7.0.4.1",
          },
        },
      }),
    ).toBe("recorded");
    const first = history(f.file, "admin", f.source, 1)!;
    expect(first.notifications?.unread).toBe(2);
    expect(first.notifications?.items.map((i) => i.code).sort()).toEqual([
      "native-health-warning",
      "version-update",
    ]);
    expect(first.dailyDigest).toMatchObject({
      count: 2,
      unread: 2,
      timeZone: "Europe/Paris",
    });
    expect(first.weeklyDigest?.count).toBe(2);
    expect(
      history(f.file, "observer", f.source, 1)?.notifications?.items,
    ).toEqual([]);
    const event = first.notifications?.items.find(
      (i) => i.code === "native-health-warning",
    );
    expect(event).toBeDefined();
    expect(
      markSourceNotificationUnderLease(
        f.file,
        "admin",
        f.source,
        event!.id,
        digest,
      ),
    ).toBe(true);
    expect(
      markSourceNotificationUnderLease(
        f.file,
        "admin",
        f.source,
        event!.id,
        digest,
      ),
    ).toBe(true);
    expect(
      markSourceNotificationUnderLease(
        f.file,
        "observer",
        f.source,
        event!.id,
        digest,
      ),
    ).toBe(false);
    expect(history(f.file, "admin", f.source, 1)?.notifications?.unread).toBe(
      1,
    );
    expect(
      setSourceNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "version",
        "none",
        digest,
      ),
    ).toBe(true);
    expect(
      history(f.file, "admin", f.source, 1)?.notifications?.items.map(
        (i) => i.code,
      ),
    ).toEqual(["native-health-warning"]);
    f.advance(m);
    expect(
      record(f.file, b, {
        state: "degraded",
        observedAtMs: f.now(),
        latencyMs: 20,
        alertEvidence: evidence,
      }),
    ).toBe("recorded");
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_notification_events").get()
        ?.n,
    ).toBe(2);
    f.advance(m);
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 20,
        alertEvidence: { ...evidence, nativeHealth: "normal" },
      }),
    ).toBe("recorded");
    expect(
      history(f.file, "admin", f.source, 1)?.notifications?.items.map(
        (i) => i.transition,
      ),
    ).toEqual(["closed", "opened"]);
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='admin' AND instance_id=?",
      )
      .run(f.source);
    expect(history(f.file, "admin", f.source, 1)).toBeNull();
    expect(
      markSourceNotificationUnderLease(
        f.file,
        "admin",
        f.source,
        event!.id,
        digest,
      ),
    ).toBe(false);
    digest.fill(0);
  } finally {
    f.close();
  }
});

test("global backup alerts preserve evidence on unknown and deduplicate failure/recovery, admin only", () => {
  const f = fixture();
  try {
    f.db.exec(
      "CREATE TABLE _prisma_migrations (id TEXT PRIMARY KEY,finished_at TEXT,rolled_back_at TEXT); INSERT INTO _prisma_migrations VALUES('fixture','2026',NULL)",
    );
    const digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60000,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const failed = {
      enabled: true as const,
      state: "failed" as const,
      archiveEvidence: "unknown" as const,
      lastSuccessAtMs: null,
      lastAttemptAtMs: f.now(),
      attemptsToday: 1,
      overdue: true,
    };
    expect(recordBackupNotificationsUnderLease(f.file, failed)).toBe(true);
    expect(recordBackupNotificationsUnderLease(f.file, failed)).toBe(true);
    const global = readLocalSystemHealthUnderLease(
      f.file,
      "admin",
      digest,
    )?.notifications;
    expect(global).toMatchObject({ count: 2, unread: 2 });
    expect(global?.items.map((i) => i.code).sort()).toEqual([
      "backup-failed",
      "backup-overdue",
    ]);
    expect(history(f.file, "admin", f.source, 1)?.notifications?.items).toEqual(
      [],
    );
    expect(
      readLocalSystemHealthUnderLease(f.file, "observer", digest),
    ).toBeNull();
    expect(
      recordBackupNotificationsUnderLease(f.file, {
        ...failed,
        state: "unknown",
        overdue: false,
      }),
    ).toBe(true);
    expect(
      readLocalSystemHealthUnderLease(f.file, "admin", digest)?.notifications
        ?.count,
    ).toBe(2);
    f.advance(1000);
    expect(
      recordBackupNotificationsUnderLease(f.file, {
        ...failed,
        state: "verified",
        archiveEvidence: "verified",
        lastSuccessAtMs: f.now(),
        overdue: false,
      }),
    ).toBe(true);
    expect(
      readLocalSystemHealthUnderLease(f.file, "admin", digest)?.notifications
        ?.count,
    ).toBe(4);
    digest.fill(0);
  } finally {
    f.close();
  }
});

test("delivery outbox requires exact operator binding and MFA approval, retries only proven rejection and never ambiguous delivery", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60000,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const route: DeliveryRouteBinding = {
      id: randomUUID(),
      digest: "a".repeat(64),
      actorId: "admin",
      source: f.source,
      channel: "smtp",
      mode: "individual",
      recipientDigest: normalizedNotificationRecipientDigest(
        "admin@fixture.invalid",
      ),
      timeZone: "Europe/Paris",
      hour: 9,
    };
    expect(
      approveNotificationRouteUnderLease(
        f.file,
        "admin",
        Buffer.alloc(32, 8),
        route,
      ),
    ).toBe(false);
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, {
        ...route,
        recipientDigest: "b".repeat(64),
      }),
    ).toBe(false);
    expect(
      reviewNotificationRoutesUnderLease(f.file, "admin", digest, [route])?.[0]
        ?.approved,
    ).toBe(false);
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, route),
    ).toBe(true);
    expect(
      reviewNotificationRoutesUnderLease(f.file, "admin", digest, [route])?.[0]
        ?.approved,
    ).toBe(true);
    const warn = {
      nativeHealth: "warning" as const,
      storage: "normal" as const,
      latency: "normal" as const,
    };
    f.advance(m);
    expect(
      record(f.file, b, {
        state: "degraded",
        observedAtMs: f.now(),
        latencyMs: 20,
        alertEvidence: warn,
      }),
    ).toBe("recorded");
    expect(
      enqueueNotificationDeliveriesUnderLease(f.file, [
        { ...route, digest: "b".repeat(64) },
      ]),
    ).toBe(0);
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(1);
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(0);
    const claim = Buffer.alloc(32, 1);
    const first = claimNotificationDeliveryUnderLease(f.file, [route], claim)!;
    expect(first).toMatchObject({
      routeId: route.id,
      routeDigest: route.digest,
    });
    const p = admitNotificationDeliveryUnderLease(
      f.file,
      route,
      first.id,
      claim,
    )!;
    expect(p.items).toMatchObject([
      { code: "native-health-warning", transition: "opened" },
    ]);
    expect(JSON.stringify(p)).not.toMatch(
      /admin@|fixture.invalid|actorId|sourceId|activationId|https:/,
    );
    expect(
      admitNotificationDeliveryUnderLease(f.file, route, first.id, claim),
    ).toBeNull();
    expect(
      checkNotificationDispatchUnderLease(f.file, route, first.id, claim),
    ).toBe(true);
    expect(
      finishNotificationDeliveryUnderLease(f.file, first.id, claim, {
        outcome: "accepted",
      }),
    ).toBe(true);
    expect(
      claimNotificationDeliveryUnderLease(f.file, [route], Buffer.alloc(32, 2)),
    ).toBeNull();
    f.advance(m);
    expect(
      record(f.file, b, {
        state: "operational",
        observedAtMs: f.now(),
        latencyMs: 20,
        alertEvidence: { ...warn, nativeHealth: "normal" },
      }),
    ).toBe("recorded");
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(1);
    const secondClaim = Buffer.alloc(32, 2),
      second = claimNotificationDeliveryUnderLease(
        f.file,
        [route],
        secondClaim,
      )!;
    expect(
      admitNotificationDeliveryUnderLease(
        f.file,
        route,
        second.id,
        secondClaim,
      ),
    ).not.toBeNull();
    expect(
      finishNotificationDeliveryUnderLease(f.file, second.id, secondClaim, {
        outcome: "rejected",
        retryable: true,
      }),
    ).toBe(true);
    expect(
      claimNotificationDeliveryUnderLease(f.file, [route], Buffer.alloc(32, 3)),
    ).toBeNull();
    f.advance(m);
    const thirdClaim = Buffer.alloc(32, 3),
      retry = claimNotificationDeliveryUnderLease(f.file, [route], thirdClaim)!;
    expect(retry.id).toBe(second.id);
    expect(
      admitNotificationDeliveryUnderLease(f.file, route, retry.id, thirdClaim),
    ).not.toBeNull();
    expect(
      finishNotificationDeliveryUnderLease(f.file, retry.id, thirdClaim, {
        outcome: "unknown",
      }),
    ).toBe(true);
    recoverNotificationDeliveriesUnderLease(f.file);
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(0);
    expect(
      claimNotificationDeliveryUnderLease(f.file, [route], Buffer.alloc(32, 4)),
    ).toBeNull();
    expect(
      f.db
        .prepare(
          "SELECT state,attempts FROM arr_notification_deliveries WHERE id=?",
        )
        .get(second.id),
    ).toMatchObject({ state: "unknown", attempts: 2 });
    f.advance(m);
    expect(
      record(f.file, b, {
        state: "degraded",
        observedAtMs: f.now(),
        latencyMs: 20,
        alertEvidence: warn,
      }),
    ).toBe("recorded");
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(1);
    const fourthClaim = Buffer.alloc(32, 4),
      fourth = claimNotificationDeliveryUnderLease(
        f.file,
        [route],
        fourthClaim,
      )!;
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='admin' AND instance_id=?",
      )
      .run(f.source);
    expect(
      admitNotificationDeliveryUnderLease(
        f.file,
        route,
        fourth.id,
        fourthClaim,
      ),
    ).toBeNull();
    expect(
      f.db
        .prepare("SELECT state FROM arr_notification_deliveries WHERE id=?")
        .get(fourth.id),
    ).toMatchObject({ state: "cancelled" });
  } finally {
    f.close();
  }
});

test("delivery recovery quarantines admitted claims and restoration invalidates all approved destinations", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60000,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const route: DeliveryRouteBinding = {
      id: randomUUID(),
      digest: "c".repeat(64),
      actorId: "admin",
      source: f.source,
      channel: "webhook",
      mode: "individual",
      recipientDigest: null,
      timeZone: "UTC",
      hour: 9,
    };
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, route),
    ).toBe(true);
    expect(
      record(f.file, b, {
        state: "degraded",
        observedAtMs: f.now(),
        latencyMs: 20,
        alertEvidence: {
          nativeHealth: "warning",
          storage: "normal",
          latency: "normal",
        },
      }),
    ).toBe("recorded");
    enqueueNotificationDeliveriesUnderLease(f.file, [route]);
    const d = Buffer.alloc(32, 1),
      c = claimNotificationDeliveryUnderLease(f.file, [route], d)!;
    expect(
      admitNotificationDeliveryUnderLease(f.file, route, c.id, d),
    ).not.toBeNull();
    recoverNotificationDeliveriesUnderLease(f.file);
    expect(
      f.db
        .prepare("SELECT state FROM arr_notification_deliveries WHERE id=?")
        .get(c.id),
    ).toMatchObject({ state: "unknown" });
    expect(
      claimNotificationDeliveryUnderLease(f.file, [route], Buffer.alloc(32, 2)),
    ).toBeNull();
    expect(
      disableNotificationRouteUnderLease(f.file, "admin", digest, route.id),
    ).toBe(true);
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, route),
    ).toBe(true);
    resetRestoredAccess(f.file, () => f.now());
    expect(
      f.db
        .prepare(
          "SELECT enabled FROM arr_notification_delivery_routes WHERE id=?",
        )
        .get(route.id),
    ).toMatchObject({ enabled: 0 });
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(0);
  } finally {
    f.close();
  }
});

test("scheduled delivery windows use completed local calendar days/weeks including DST", () => {
  const r: DeliveryRouteBinding = {
    id: randomUUID(),
    digest: "a".repeat(64),
    actorId: "admin",
    source: null,
    channel: "webhook",
    mode: "daily",
    recipientDigest: null,
    timeZone: "Europe/Paris",
    hour: 9,
  };
  expect(
    completedNotificationWindow(r, Date.parse("2026-03-30T06:59:00Z")),
  ).toBeNull();
  const spring = completedNotificationWindow(
    r,
    Date.parse("2026-03-30T07:00:00Z"),
  )!;
  expect(spring.key).toBe("daily:2026-03-29");
  expect(spring.to - spring.from).toBe(23 * 3600000);
  const fall = completedNotificationWindow(
    r,
    Date.parse("2026-10-26T08:00:00Z"),
  )!;
  expect(fall.key).toBe("daily:2026-10-25");
  expect(fall.to - fall.from).toBe(25 * 3600000);
  const weekly = completedNotificationWindow(
    { ...r, mode: "weekly" },
    Date.parse("2026-03-30T07:00:00Z"),
  )!;
  expect(weekly.key).toBe("weekly:2026-03-23");
  expect(weekly.to - weekly.from).toBe(167 * 3600000);
});

test("explicit delivery test has durable synthetic receipt, no incident, cooldown and no automatic replay", () => {
  const f = fixture();
  try {
    const digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 30 * m,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const route: DeliveryRouteBinding = {
      id: randomUUID(),
      digest: "a".repeat(64),
      actorId: "admin",
      source: f.source,
      channel: "webhook",
      mode: "weekly",
      recipientDigest: null,
      timeZone: "Europe/Paris",
      hour: 9,
    };
    expect(
      requestNotificationRouteTestUnderLease(f.file, "admin", digest, route),
    ).toBeNull();
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, route),
    ).toBe(true);
    expect(
      requestNotificationRouteTestUnderLease(
        f.file,
        "admin",
        Buffer.alloc(32, 8),
        route,
      ),
    ).toBeNull();
    expect(
      requestNotificationRouteTestUnderLease(f.file, "admin", digest, {
        ...route,
        digest: "b".repeat(64),
      }),
    ).toBeNull();
    expect(
      reviewNotificationRoutesUnderLease(f.file, "admin", digest, [route])?.[0]
        ?.lastTest,
    ).toBeNull();
    const before = f.db
      .prepare("SELECT count(*) AS n FROM arr_notification_events")
      .get()?.n;
    const receipt = requestNotificationRouteTestUnderLease(
      f.file,
      "admin",
      digest,
      route,
    )!;
    expect(receipt.state).toBe("pending");
    expect(
      requestNotificationRouteTestUnderLease(f.file, "admin", digest, route),
    ).toBeNull();
    const claim = Buffer.alloc(32, 1);
    expect(
      claimNotificationDeliveryUnderLease(f.file, [route], claim)?.id,
    ).toBe(receipt.id);
    expect(
      admitNotificationDeliveryUnderLease(f.file, route, receipt.id, claim),
    ).toMatchObject({
      windowKey: "test",
      mode: "weekly",
      items: [
        { code: "delivery-test", severity: "info", transition: "available" },
      ],
    });
    expect(
      checkNotificationDispatchUnderLease(f.file, route, receipt.id, claim),
    ).toBe(true);
    expect(
      finishNotificationDeliveryUnderLease(f.file, receipt.id, claim, {
        outcome: "rejected",
        retryable: true,
      }),
    ).toBe(true);
    expect(
      reviewNotificationRoutesUnderLease(f.file, "admin", digest, [route])?.[0]
        ?.lastTest,
    ).toMatchObject({ id: receipt.id, state: "failed" });
    expect(
      claimNotificationDeliveryUnderLease(f.file, [route], Buffer.alloc(32, 2)),
    ).toBeNull();
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_notification_events").get()
        ?.n,
    ).toBe(before);
    f.advance(11 * m);
    const next = requestNotificationRouteTestUnderLease(
      f.file,
      "admin",
      digest,
      route,
    )!;
    expect(next.id).not.toBe(receipt.id);
    f.advance(11 * m);
    expect(
      claimNotificationDeliveryUnderLease(f.file, [route], Buffer.alloc(32, 3)),
    ).toBeNull();
    expect(
      reviewNotificationRoutesUnderLease(f.file, "admin", digest, [route])?.[0]
        ?.lastTest,
    ).toMatchObject({ id: next.id, state: "cancelled" });
  } finally {
    f.close();
  }
});

test("calendar observations establish a quiet baseline, detect explicit date and file transitions, and deliver only opt-in source-scoped codes", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 30 * m,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const route: DeliveryRouteBinding = {
      id: randomUUID(),
      digest: "d".repeat(64),
      actorId: "admin",
      source: f.source,
      channel: "webhook",
      mode: "individual",
      recipientDigest: null,
      timeZone: "Europe/Paris",
      hour: 9,
    };
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, route),
    ).toBe(true);
    const day = (offset: number) =>
      new Date(f.now() + offset * 86400000).toISOString().slice(0, 10);
    const initial: CalendarNativeObservation = {
      mediaKind: "movie",
      nativeId: 12,
      externalId: 321,
      seriesId: null,
      seasonNumber: null,
      episodeNumber: null,
      label: "Fixture movie",
      airAt: null,
      cinemaDate: day(1),
      digitalDate: null,
      physicalDate: null,
      fileState: false,
      finaleType: null,
    };
    const observe = (rows: readonly CalendarNativeObservation[] | null) => {
      const w = calendarWindowsAt(f.now())[0]!;
      expect(claimCalendarObservationWindowUnderLease(f.file, b, w)).toBe(true);
      expect(claimCalendarObservationWindowUnderLease(f.file, b, w)).toBe(
        false,
      );
      return recordCalendarObservationUnderLease(f.file, b, w, f.now(), rows);
    };
    expect(observe([initial])).toBe("observed");
    expect(history(f.file, "admin", f.source, 1)?.notifications?.items).toEqual(
      [],
    );
    f.advance(5 * m);
    expect(observe(null)).toBe("unavailable");
    f.advance(5 * m);
    expect(observe([])).toBe("observed");
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_calendar_observations").get()
        ?.n,
    ).toBe(1);
    f.advance(5 * m);
    expect(
      setCalendarNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "movie-file-available",
        "webhook",
        "individual",
        digest,
      ),
    ).toBe(true);
    f.advance(5 * m);
    const next = {
      ...initial,
      cinemaDate: day(2),
      digitalDate: day(3),
      fileState: true,
    };
    expect(observe([next])).toBe("observed");
    const result = history(f.file, "admin", f.source, 1)!;
    expect(result.notifications?.items.map((i) => i.code).sort()).toEqual([
      "calendar-date-changed",
      "digital-date-declared",
      "movie-file-available",
    ]);
    const moved = result.notifications?.items.find(
      (i) => i.code === "calendar-date-changed",
    );
    if (!moved) throw Error("Expected observed calendar date change");
    expect(moved.calendarDetail).toMatchObject({
      mediaKind: "movie",
      nativeId: 12,
      label: "Fixture movie",
      dateKind: "cinema",
      previousDate: initial.cinemaDate,
      currentDate: next.cinemaDate,
    });
    expect(
      history(f.file, "observer", f.source, 1)?.notifications?.items,
    ).toEqual([]);
    expect(result.dailyDigest?.count).toBe(3);
    expect(
      markSourceNotificationUnderLease(
        f.file,
        "admin",
        f.source,
        moved.id,
        digest,
      ),
    ).toBe(true);
    expect(
      setCalendarNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "calendar-date-changed",
        "internal",
        "none",
        digest,
      ),
    ).toBe(true);
    expect(
      history(f.file, "admin", f.source, 1)?.notifications?.items.map(
        (i) => i.code,
      ),
    ).not.toContain("calendar-date-changed");
    expect(
      markSourceNotificationUnderLease(
        f.file,
        "admin",
        f.source,
        moved.id,
        digest,
      ),
    ).toBe(false);
    expect(
      setCalendarNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "calendar-date-changed",
        "internal",
        "inherit",
        digest,
      ),
    ).toBe(true);
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(1);
    const c = Buffer.alloc(32, 1),
      delivery = claimNotificationDeliveryUnderLease(f.file, [route], c)!;
    const p = admitNotificationDeliveryUnderLease(
      f.file,
      route,
      delivery.id,
      c,
    )!;
    expect(p.items).toMatchObject([
      { category: "calendar", code: "movie-file-available" },
    ]);
    expect(JSON.stringify(p)).not.toMatch(
      /Fixture movie|nativeId|seriesId|calendarDetail|cinemaDate|digitalDate/,
    );
    expect(
      setCalendarNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "movie-file-available",
        "webhook",
        "none",
        digest,
      ),
    ).toBe(true);
    expect(
      checkNotificationDispatchUnderLease(f.file, route, delivery.id, c),
    ).toBe(false);
    expect(
      finishNotificationDeliveryUnderLease(f.file, delivery.id, c, {
        outcome: "cancelled",
      }),
    ).toBe(true);
    // Later opt-in does not reveal the older event to an external route.
    f.advance(5 * m);
    expect(
      setCalendarNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "digital-date-declared",
        "webhook",
        "individual",
        digest,
      ),
    ).toBe(true);
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(0);
    expect(observe([{ ...next, fileState: null }])).toBe("observed");
    expect(
      f.db.prepare("SELECT file_state FROM arr_calendar_observations").get()
        ?.file_state,
    ).toBe(1);
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_notification_events WHERE category='calendar'",
        )
        .get()?.n,
    ).toBe(3);
    expect(
      readCalendarObservationStatusUnderLease(f.file, b)?.[0],
    ).toMatchObject({ window_kind: "near", status: "observed", row_count: 1 });
    f.advance(5 * m);
    const window = calendarWindowsAt(f.now())[0]!;
    expect(claimCalendarObservationWindowUnderLease(f.file, b, window)).toBe(
      true,
    );
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='admin' AND instance_id=?",
      )
      .run(f.source);
    expect(
      recordCalendarObservationUnderLease(f.file, b, window, f.now(), [next]),
    ).toBe("denied");
    expect(readCalendarObservationStatusUnderLease(f.file, b)).toBeNull();
    expect(history(f.file, "admin", f.source, 1)).toBeNull();
  } finally {
    f.close();
  }
});
test("Sonarr file/date/finale are separate native observations; stale, malformed, wrong activation and reused native ID cannot manufacture events", () => {
  const f = fixture();
  try {
    f.db
      .prepare("UPDATE arr_instances SET kind='sonarr' WHERE id=?")
      .run(f.source);
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET version='4.0.20.3014' WHERE instance_id=?",
      )
      .run(f.source);
    const b = bind(f.file, f.source)!;
    const initial: CalendarNativeObservation = {
      mediaKind: "episode",
      nativeId: 9,
      externalId: 55,
      seriesId: 8,
      seasonNumber: 2,
      episodeNumber: 3,
      label: "Fixture series",
      airAt: new Date(f.now() + 86400000).toISOString(),
      cinemaDate: null,
      digitalDate: null,
      physicalDate: null,
      fileState: false,
      finaleType: "none",
    };
    const w = calendarWindowsAt(f.now())[0]!;
    expect(
      claimCalendarObservationWindowUnderLease(
        f.file,
        { ...b, activationId: randomUUID() },
        w,
      ),
    ).toBe(false);
    expect(claimCalendarObservationWindowUnderLease(f.file, b, w)).toBe(true);
    expect(
      recordCalendarObservationUnderLease(f.file, b, w, f.now() - 16000, [
        initial,
      ]),
    ).toBe("denied");
    expect(
      recordCalendarObservationUnderLease(f.file, b, w, f.now(), [
        initial,
        initial,
      ]),
    ).toBe("denied");
    expect(
      recordCalendarObservationUnderLease(f.file, b, w, f.now(), [initial]),
    ).toBe("observed");
    expect(
      recordCalendarObservationUnderLease(f.file, b, w, f.now(), [initial]),
    ).toBe("denied");
    f.advance(5 * m);
    const nextW = calendarWindowsAt(f.now())[0]!;
    expect(claimCalendarObservationWindowUnderLease(f.file, b, nextW)).toBe(
      true,
    );
    const changed = {
      ...initial,
      airAt: new Date(f.now() + 2 * 86400000).toISOString(),
      fileState: true,
      finaleType: "season" as const,
    };
    expect(
      recordCalendarObservationUnderLease(f.file, b, nextW, f.now(), [changed]),
    ).toBe("observed");
    const items =
      history(f.file, "admin", f.source, 1)?.notifications?.items ?? [];
    expect(items.map((i) => i.code).sort()).toEqual([
      "calendar-date-changed",
      "episode-file-available",
      "finale-declared",
    ]);
    expect(
      items.find((i) => i.code === "finale-declared")?.calendarDetail,
    ).toMatchObject({
      mediaKind: "episode",
      seriesId: 8,
      seasonNumber: 2,
      episodeNumber: 3,
      dateKind: "air",
    });
    f.advance(5 * m);
    const third = calendarWindowsAt(f.now())[0]!;
    expect(claimCalendarObservationWindowUnderLease(f.file, b, third)).toBe(
      true,
    );
    expect(
      recordCalendarObservationUnderLease(f.file, b, third, f.now(), [
        {
          ...changed,
          externalId: 56,
          fileState: false,
          airAt: new Date(f.now() + 3 * 86400000).toISOString(),
        },
      ]),
    ).toBe("observed");
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_notification_events WHERE category='calendar'",
        )
        .get()?.n,
    ).toBe(3);
  } finally {
    f.close();
  }
});
test("twelve rotated UTC far windows cover the 365-day horizon without a fabricated single complete scan", () => {
  const start = Date.parse("2026-03-29T04:00:00.000Z");
  const windows = Array.from({ length: 12 }, (_, i) =>
    calendarWindowsAt(start + i * 5 * m),
  );
  expect(
    windows.every(
      (w) =>
        w.length === 2 &&
        w[0]?.from === "2026-03-22" &&
        w[0].to === "2026-04-21",
    ),
  ).toBe(true);
  const far = windows
    .map((w) => w[1]!)
    .sort((a, b) => a.from.localeCompare(b.from));
  expect(far[0]?.from).toBe("2026-04-22");
  expect(far.at(-1)?.to).toBe("2027-03-29");
  for (let i = 1; i < far.length; i++)
    expect(Date.parse(far[i]!.from) - Date.parse(far[i - 1]!.to)).toBe(
      86400000,
    );
  expect(calendarWindowsAt(NaN)).toEqual([]);
});

test("calendar migration preserves prior notification event, read preference and outbox link under foreign keys", () => {
  const f = fixture(true);
  try {
    const eventId = randomUUID(),
      routeId = randomUUID(),
      deliveryId = randomUUID();
    f.db
      .prepare(
        "INSERT INTO arr_notification_events VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        eventId,
        "fixture-existing-event",
        f.source,
        f.activation,
        "health",
        "native-health-warning",
        "opened",
        "warning",
        f.now(),
        null,
      );
    f.db
      .prepare("INSERT INTO arr_notification_reads VALUES(?,?,?)")
      .run("admin", eventId, f.now());
    f.db
      .prepare("INSERT INTO arr_notification_preferences VALUES(?,?,?,?)")
      .run("admin", f.source, "health", "daily");
    f.db
      .prepare(
        "INSERT INTO arr_notification_delivery_routes VALUES(?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        routeId,
        "a".repeat(64),
        "admin",
        f.source,
        f.activation,
        "webhook",
        "daily",
        "admin",
        f.now(),
        1,
      );
    f.db
      .prepare(
        "INSERT INTO arr_notification_deliveries(id,route_id,route_digest,actor_id,activation_id,window_key,item_count,truncated,state,attempts,due_at_ms,created_at_ms,updated_at_ms) VALUES(?,?,?,?,?,?,1,0,'pending',0,?,?,?)",
      )
      .run(
        deliveryId,
        routeId,
        "a".repeat(64),
        "admin",
        f.activation,
        "fixture",
        f.now(),
        f.now(),
        f.now(),
      );
    f.db
      .prepare("INSERT INTO arr_notification_delivery_items VALUES(?,?)")
      .run(deliveryId, eventId);
    f.db.exec(
      "BEGIN IMMEDIATE;" +
        readFileSync(
          new URL(
            "../prisma/migrations/20261223162000_arr_calendar_notifications/migration.sql",
            import.meta.url,
          ),
          "utf8",
        ) +
        ";COMMIT;",
    );
    expect(f.db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(
      f.db
        .prepare("SELECT id,category,code FROM arr_notification_events")
        .get(),
    ).toMatchObject({
      id: eventId,
      category: "health",
      code: "native-health-warning",
    });
    expect(
      f.db.prepare("SELECT event_id FROM arr_notification_reads").get()
        ?.event_id,
    ).toBe(eventId);
    expect(
      f.db.prepare("SELECT mode FROM arr_notification_preferences").get()?.mode,
    ).toBe("daily");
    expect(
      f.db
        .prepare(
          "SELECT event_id,delivery_id FROM arr_notification_delivery_items",
        )
        .get(),
    ).toMatchObject({ event_id: eventId, delivery_id: deliveryId });
  } finally {
    f.close();
  }
});
test("restoration suspends external calendar preferences and stranded scan claims, retains internal mode for later fresh activation", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!,
      digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 30 * m,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    expect(
      setCalendarNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "movie-file-available",
        "webhook",
        "individual",
        digest,
      ),
    ).toBe(true);
    expect(
      setCalendarNotificationPreferenceUnderLease(
        f.file,
        "admin",
        f.source,
        "movie-file-available",
        "internal",
        "daily",
        digest,
      ),
    ).toBe(true);
    expect(
      claimCalendarObservationWindowUnderLease(
        f.file,
        b,
        calendarWindowsAt(f.now())[0]!,
      ),
    ).toBe(true);
    const impact = previewRestoreImpact(f.file, "fixture", "plain", "none");
    expect(impact.reset).toMatchObject({
      calendarExternalPreferencesDisabled: 1,
      calendarClaimsQuarantined: 1,
    });
    resetRestoredAccess(f.file, f.now);
    expect(
      f.db
        .prepare(
          "SELECT channel,mode FROM arr_calendar_notification_preferences ORDER BY channel",
        )
        .all(),
    ).toEqual([
      { channel: "internal", mode: "daily" },
      { channel: "webhook", mode: "none" },
    ]);
    expect(
      f.db.prepare("SELECT status FROM arr_calendar_scan_state").get()?.status,
    ).toBe("unavailable");
    expect(bind(f.file, f.source)).toBeNull();
  } finally {
    f.close();
  }
});

test("security throttle evidence is bounded per factor/window and admin-only; existing system delivery routes cannot pick it up", () => {
  const f = fixture();
  try {
    f.db.exec(
      "CREATE TABLE _prisma_migrations (id TEXT PRIMARY KEY,finished_at TEXT,rolled_back_at TEXT); INSERT INTO _prisma_migrations VALUES('fixture','2026',NULL)",
    );
    const digest = Buffer.alloc(32, 7);
    const fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        digest,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60 * m,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    const route: DeliveryRouteBinding = {
      id: randomUUID(),
      digest: "a".repeat(64),
      actorId: "admin",
      source: null,
      channel: "webhook",
      mode: "individual",
      recipientDigest: null,
      timeZone: "UTC",
      hour: 9,
    };
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, route),
    ).toBe(true);
    expect(
      recordSecurityNotificationUnderLease(f.file, "web-password-throttled"),
    ).toBe(true);
    expect(
      recordSecurityNotificationUnderLease(f.file, "web-password-throttled"),
    ).toBe(false);
    expect(
      recordSecurityNotificationUnderLease(f.file, "web-totp-throttled"),
    ).toBe(true);
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(0);
    const summary = readLocalSystemHealthUnderLease(
      f.file,
      "admin",
      digest,
    )?.notifications;
    expect(summary).toMatchObject({ count: 2, unread: 2 });
    expect(summary?.items.map((i) => i.code).sort()).toEqual([
      "web-password-throttled",
      "web-totp-throttled",
    ]);
    expect(
      summary?.items.every(
        (i) =>
          i.category === "system" &&
          i.source === null &&
          i.candidateVersion === null &&
          i.severity === "warning",
      ),
    ).toBe(true);
    expect(JSON.stringify(summary)).not.toMatch(
      /admin@|fixture.invalid|actorId|peerIp|passwordDigest|tokenDigest/,
    );
    expect(history(f.file, "admin", f.source, 1)?.notifications?.items).toEqual(
      [],
    );
    expect(
      readLocalSystemHealthUnderLease(f.file, "observer", digest),
    ).toBeNull();
    f.advance(15 * m);
    expect(
      recordSecurityNotificationUnderLease(f.file, "web-password-throttled"),
    ).toBe(true);
    expect(
      readLocalSystemHealthUnderLease(f.file, "admin", digest)?.notifications
        ?.count,
    ).toBe(3);
  } finally {
    f.close();
  }
});

test("calendar coverage cursors retire on activation replacement without replaying or erasing history", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const w = calendarWindowsAt(f.now())[0]!;
    const initial: CalendarNativeObservation = {
      mediaKind: "movie",
      nativeId: 12,
      externalId: 321,
      seriesId: null,
      seasonNumber: null,
      episodeNumber: null,
      label: "Fixture movie",
      airAt: null,
      cinemaDate: w.from,
      digitalDate: null,
      physicalDate: null,
      fileState: false,
      finaleType: null,
    };
    expect(claimCalendarObservationWindowUnderLease(f.file, b, w)).toBe(true);
    expect(
      recordCalendarObservationUnderLease(f.file, b, w, f.now(), [initial]),
    ).toBe("observed");
    const replacement = randomUUID();
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(replacement, f.source);
    const next = bind(f.file, f.source)!;
    expect(next.activationId).toBe(replacement);
    expect(claimCalendarObservationWindowUnderLease(f.file, b, w)).toBe(false);
    expect(claimCalendarObservationWindowUnderLease(f.file, next, w)).toBe(
      true,
    );
    expect(claimCalendarObservationWindowUnderLease(f.file, next, w)).toBe(
      false,
    );
    expect(
      f.db.prepare("SELECT activation_id FROM arr_calendar_scan_state").all(),
    ).toEqual([{ activation_id: replacement }]);
    expect(
      f.db.prepare("SELECT activation_id FROM arr_calendar_observations").all(),
    ).toEqual([{ activation_id: b.activationId }]);
    expect(
      recordCalendarObservationUnderLease(f.file, next, w, f.now(), [
        { ...initial, fileState: true },
      ]),
    ).toBe("observed");
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_notification_events").get()
        ?.n,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test("independent notification retention prunes expired evidence and inactive cursors without requiring observations or deliveries", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const w = calendarWindowsAt(f.now())[0]!;
    const initial: CalendarNativeObservation = {
      mediaKind: "movie",
      nativeId: 12,
      externalId: 321,
      seriesId: null,
      seasonNumber: null,
      episodeNumber: null,
      label: "Fixture movie",
      airAt: null,
      cinemaDate: w.from,
      digitalDate: null,
      physicalDate: null,
      fileState: false,
      finaleType: null,
    };
    expect(claimCalendarObservationWindowUnderLease(f.file, b, w)).toBe(true);
    expect(
      recordCalendarObservationUnderLease(f.file, b, w, f.now(), [initial]),
    ).toBe("observed");
    f.advance(5 * m);
    const w2 = calendarWindowsAt(f.now())[0]!;
    expect(claimCalendarObservationWindowUnderLease(f.file, b, w2)).toBe(true);
    expect(
      recordCalendarObservationUnderLease(f.file, b, w2, f.now(), [
        { ...initial, fileState: true },
      ]),
    ).toBe("observed");
    expect(
      recordSecurityNotificationUnderLease(f.file, "web-password-throttled"),
    ).toBe(true);
    f.advance(15 * m);
    expect(
      recordSecurityNotificationUnderLease(f.file, "web-totp-throttled"),
    ).toBe(true);
    expect(maintainNotificationRetentionUnderLease(f.file)).toBe(0);
    f.advance(366 * 86400000 - 15 * m);
    // Strict boundary: exactly 366 days old is still allowed.
    expect(maintainNotificationRetentionUnderLease(f.file)).toBe(0);
    f.advance(1);
    expect(maintainNotificationRetentionUnderLease(f.file)).toBe(3);
    expect(
      f.db
        .prepare("SELECT count(*) AS n FROM arr_calendar_notification_details")
        .get()?.n,
    ).toBe(0);
    expect(
      f.db.prepare("SELECT code FROM arr_security_notifications").all(),
    ).toEqual([{ code: "web-totp-throttled" }]);
    expect(
      f.db.prepare("SELECT activation_id FROM arr_calendar_scan_state").all(),
    ).toEqual([{ activation_id: b.activationId }]);
    f.db
      .prepare("DELETE FROM arr_instance_connections WHERE instance_id=?")
      .run(f.source);
    expect(maintainNotificationRetentionUnderLease(f.file)).toBe(1);
    expect(maintainNotificationRetentionUnderLease(f.file)).toBe(0);
    expect(f.db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    // No expired evidence: no WAL write is attempted on a clean offline DB.
    f.db.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode=DELETE");
    expect(f.db.prepare("PRAGMA journal_mode").get()?.journal_mode).toBe(
      "delete",
    );
    expect(maintainNotificationRetentionUnderLease(f.file)).toBe(0);
  } finally {
    f.close();
  }
});

test("account security events are retained and projected only to the exact current MFA owner, never external routes", () => {
  const f = fixture();
  try {
    const digest = Buffer.alloc(32, 7),
      other = Buffer.alloc(32, 8);
    f.db.exec(
      "CREATE TABLE _prisma_migrations (id TEXT PRIMARY KEY,finished_at TEXT,rolled_back_at TEXT); INSERT INTO _prisma_migrations VALUES('fixture','2026',NULL)",
    );
    const factorId = randomUUID();
    const vault = createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 32)]]),
    );
    f.db.prepare("INSERT INTO totp_factors VALUES (?,?,?,1,2,0)").run(
      factorId,
      "observer",
      vault.seal(Buffer.alloc(20, 12), {
        purpose: "totp",
        ownerId: "observer",
        recordId: factorId,
      }),
    );
    seedFictionalPasswordCredential(f.db, "observer", f.now() - 2000);
    for (const [actor, d] of [
      ["admin", digest],
      ["observer", other],
    ] as const) {
      const fixtureSessionId = randomUUID();
      f.db
        .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
        .run(
          fixtureSessionId,
          actor,
          d,
          f.now() - 1000,
          f.now() - 100,
          f.now() + 60 * m,
        );
      recordFictionalMfaSession(f.db, actor, fixtureSessionId);
    }
    recordAccountSecurityNotification(
      f.db,
      "admin",
      "arr-read-grant-activated",
      f.now(),
    );
    f.advance(1);
    recordAccountSecurityNotification(
      f.db,
      "observer",
      "arr-source-grant-revoked",
      f.now(),
    );
    expect(
      readAccountSecurityNotificationsUnderLease(
        f.file,
        "admin",
        digest,
      )?.items.map((x) => x.code),
    ).toEqual(["arr-read-grant-activated"]);
    expect(
      readAccountSecurityNotificationsUnderLease(
        f.file,
        "observer",
        other,
      )?.items.map((x) => x.code),
    ).toEqual(["arr-source-grant-revoked"]);
    expect(
      readAccountSecurityNotificationsUnderLease(f.file, "observer", digest),
    ).toBeNull();
    expect(
      readAccountSecurityNotificationsUnderLease(f.file, "admin", other),
    ).toBeNull();
    expect(
      readLocalSystemHealthUnderLease(f.file, "admin", digest)?.notifications
        ?.items,
    ).toEqual([]);
    const route: DeliveryRouteBinding = {
      id: randomUUID(),
      digest: "a".repeat(64),
      actorId: "admin",
      source: null,
      channel: "webhook",
      mode: "individual",
      recipientDigest: null,
      timeZone: "UTC",
      hour: 9,
    };
    expect(
      approveNotificationRouteUnderLease(f.file, "admin", digest, route),
    ).toBe(true);
    expect(enqueueNotificationDeliveriesUnderLease(f.file, [route])).toBe(0);
    f.db
      .prepare(
        "UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='observer'",
      )
      .run(f.now());
    expect(
      readAccountSecurityNotificationsUnderLease(f.file, "observer", other),
    ).toBeNull();
    const customRole = "custom:security-owner",
      customDigest = Buffer.alloc(32, 9);
    f.db.exec("BEGIN IMMEDIATE");
    insertCustomRoleDefinitionWithinWriter(
      f.db,
      customRole,
      ["library:read"],
      f.now(),
    );
    f.db
      .prepare("UPDATE user_accounts SET role_key=? WHERE id='observer'")
      .run(customRole);
    const customSession = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        customSession,
        "observer",
        customDigest,
        f.now(),
        f.now(),
        f.now() + 60 * m,
      );
    expect(
      insertSessionAssuranceWithinWriter(
        f.db,
        customSession,
        "observer",
        "mfa",
        1,
      ),
    ).toBe(true);
    f.db.exec("COMMIT");
    expect(
      readAccountSecurityNotificationsUnderLease(
        f.file,
        "observer",
        customDigest,
      )?.items.map((x) => x.code),
    ).toEqual(["arr-source-grant-revoked"]);
    expect(
      readAccountSecurityNotificationsUnderLease(f.file, "admin", customDigest),
    ).toBeNull();
    expect(
      readAccountSecurityNotificationsUnderLease(f.file, "observer", other),
    ).toBeNull();
    f.db
      .prepare(
        "UPDATE user_accounts SET role_key='observer' WHERE id='observer'",
      )
      .run();
    expect(
      readAccountSecurityNotificationsUnderLease(
        f.file,
        "observer",
        customDigest,
      ),
    ).toBeNull();
    f.advance(366 * 86400000 + 1);
    expect(maintainNotificationRetentionUnderLease(f.file)).toBe(2);
    expect(
      f.db
        .prepare("SELECT count(*) AS n FROM arr_account_security_notifications")
        .get()?.n,
    ).toBe(0);
  } finally {
    f.close();
  }
});

test("incident centre acknowledges only an exact open alert under current administrator MFA and grant; recurrence remains unacknowledged", async () => {
  const {
    readSourceIncidentsUnderLease: incidents,
    acknowledgeSourceIncidentUnderLease: ack,
  } = await import("./arr-incident-centre.js");
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    const token = Buffer.alloc(32, 7);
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
    const observe = (state: "operational" | "auth-rejected") =>
      record(f.file, b, { state, observedAtMs: f.now(), latencyMs: 20 });
    expect(observe("auth-rejected")).toBe("recorded");
    const opened = incidents(f.file, "observer", f.source, 1)!;
    expect(opened.incidents).toHaveLength(1);
    const id = opened.incidents[0]!.id;
    expect(opened.incidents[0]).toMatchObject({
      status: "open",
      acknowledgedAtMs: null,
      code: "source-incident",
    });
    expect(ack(f.file, "observer", f.source, id, token)).toBe(false);
    expect(ack(f.file, "admin", f.source, id, Buffer.alloc(32, 8))).toBe(false);
    expect(ack(f.file, "admin", "arr-" + randomUUID(), id, token)).toBe(false);
    expect(ack(f.file, "admin", f.source, randomUUID(), token)).toBe(false);
    f.advance(m);
    expect(ack(f.file, "admin", f.source, id, token)).toBe(true);
    const acknowledgedAtMs = f.now();
    expect(
      incidents(f.file, "observer", f.source, 1)?.incidents[0],
    ).toMatchObject({
      id,
      status: "acknowledged",
      acknowledgedAtMs,
      closedAtMs: null,
    });
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_health_alert_events").get()
        ?.n,
    ).toBe(1);
    expect(observe("auth-rejected")).toBe("recorded");
    f.advance(m);
    expect(ack(f.file, "admin", f.source, id, token)).toBe(true);
    expect(
      incidents(f.file, "observer", f.source, 1)?.incidents[0]
        ?.acknowledgedAtMs,
    ).toBe(acknowledgedAtMs);
    expect(observe("operational")).toBe("recorded");
    expect(
      incidents(f.file, "observer", f.source, 1)?.incidents[0],
    ).toMatchObject({
      id,
      status: "resolved",
      acknowledgedAtMs,
      resolution: "observed-recovery",
    });
    expect(ack(f.file, "admin", f.source, id, token)).toBe(false);
    f.advance(m);
    expect(observe("auth-rejected")).toBe("recorded");
    const recurrence = incidents(f.file, "observer", f.source, 1)!;
    expect(recurrence.groups).toEqual([
      { code: "source-incident", episodes: 2, open: 1, acknowledgedOpen: 0 },
    ]);
    expect(recurrence.incidents[0]).toMatchObject({
      status: "open",
      acknowledgedAtMs: null,
    });
    expect(recurrence.incidents[0]!.id).not.toBe(id);
    f.db
      .prepare("DELETE FROM arr_instance_grants WHERE user_id='observer'")
      .run();
    expect(incidents(f.file, "observer", f.source, 1)).toBeNull();
    f.db
      .prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='admin'")
      .run(f.now());
    expect(
      ack(f.file, "admin", f.source, recurrence.incidents[0]!.id, token),
    ).toBe(false);
    expect(JSON.stringify(recurrence)).not.toContain("actor_id");
  } finally {
    f.close();
  }
});

test("group diagnostics read up to eight independently visible sources in one SQLite snapshot", async () => {
  const { readSourceDiagnosticEvidenceGroupUnderLease: group } =
    await import("./arr-source-diagnostics.js");
  const f = fixture();
  try {
    const other = "arr-" + randomUUID();
    f.db
      .prepare("INSERT INTO arr_instances VALUES (?,'sonarr','Other',1)")
      .run(other);
    f.db
      .prepare("INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)")
      .run(
        other,
        "https://other.invalid/",
        "fixture2",
        "192.168.10.3",
        "4.0.17.2952",
        f.now(),
        randomUUID(),
      );
    const first = group(f.file, "observer", [f.source, other])!;
    expect(first.items.map((i) => i.source)).toEqual([f.source]);
    expect(group(f.file, "unknown", [f.source, other])).toBeNull();
    expect(group(f.file, "observer", [f.source, f.source])).toBeNull();
    f.db
      .prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')")
      .run("observer", other);
    const both = group(f.file, "observer", [f.source, other])!;
    expect(both.items.map((i) => i.source)).toEqual([f.source, other]);
    for (const i of both.items) {
      expect(i.evidence.health.observedAtMs).toBe(both.observedAtMs);
      expect(i.evidence.downloads.observedAtMs).toBe(both.observedAtMs);
    }
    const more = Array.from({ length: 6 }, () => "arr-" + randomUUID());
    for (const [j, id] of more.entries()) {
      f.db
        .prepare("INSERT INTO arr_instances VALUES (?,'sonarr','Additional',1)")
        .run(id);
      f.db
        .prepare("INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)")
        .run(
          id,
          "https://additional" + j + ".invalid/",
          "fixture" + j,
          "192.168.10." + (10 + j),
          "4.0.17.2952",
          f.now(),
          randomUUID(),
        );
      if (j % 2 === 0)
        f.db
          .prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')")
          .run("observer", id);
    }
    const selected = [f.source, other, ...more];
    const expanded = group(f.file, "observer", selected)!;
    expect(expanded.items.map((i) => i.source)).toEqual([
      f.source,
      other,
      ...more.filter((_, j) => j % 2 === 0),
    ]);
    for (const i of expanded.items) {
      expect(i.evidence.health.observedAtMs).toBe(expanded.observedAtMs);
      expect(i.evidence.downloads.observedAtMs).toBe(expanded.observedAtMs);
    }
    expect(
      group(f.file, "observer", [...selected, "arr-" + randomUUID()]),
    ).toBeNull();
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='observer' AND instance_id=?",
      )
      .run(f.source);
    expect(
      group(f.file, "observer", [f.source, other])?.items.map((i) => i.source),
    ).toEqual([other]);
  } finally {
    f.close();
  }
});

test("deep report obtains incident totals, current and historical coverage in one exact activation", async () => {
  const { readSourceDiagnosticReportUnderLease: report } =
    await import("./arr-source-diagnostics.js");
  const f = fixture();
  try {
    const snapshot = report(f.file, "observer", f.source, 7)!;
    expect(snapshot.current.health.days).toBe(1);
    expect(snapshot.period.health.days).toBe(7);
    expect(snapshot.period.downloads.days).toBe(7);
    expect(snapshot.incidents.days).toBe(7);
    const at = snapshot.current.health.observedAtMs;
    expect([
      snapshot.current.downloads.observedAtMs,
      snapshot.period.health.observedAtMs,
      snapshot.period.downloads.observedAtMs,
      snapshot.incidents.observedAtMs,
    ]).toEqual([at, at, at, at]);
    expect(snapshot.incidents.total).toBe(0);
    expect(report(f.file, "unknown", f.source, 1)).toBeNull();
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id='observer' AND instance_id=?",
      )
      .run(f.source);
    expect(report(f.file, "observer", f.source, 7)).toBeNull();
  } finally {
    f.close();
  }
});

test("production MCP callback statistics use separate pseudonymous rows, exact aggregates and UTC retention", () => {
  const f = fixture();
  try {
    f.db.exec(
      "CREATE TABLE _prisma_migrations(finished_at TEXT,rolled_back_at TEXT); INSERT INTO _prisma_migrations VALUES('now',NULL)",
    );
    const actor = "actor-" + "a".repeat(64),
      client = "client-" + "b".repeat(64);
    const item = {
      tool: "list_instances",
      actor,
      client,
      outcome: "success" as const,
      latencyMs: 10,
    };
    expect(
      recordMcpToolObservationUnderLease(f.file, {
        ...item,
        actor: "raw-actor",
        client: "raw-client",
      }),
    ).toBe(true);
    expect(
      recordProductionMcpToolObservationUnderLease(f.file, {
        ...item,
        actor: "raw-actor",
      }),
    ).toBe(false);
    expect(
      recordProductionMcpToolObservationUnderLease(f.file, {
        ...item,
        client: "raw-client",
      }),
    ).toBe(false);
    expect(recordProductionMcpToolObservationUnderLease(f.file, item)).toBe(
      true,
    );
    expect(
      recordProductionMcpToolObservationUnderLease(f.file, {
        ...item,
        outcome: "error",
        latencyMs: 30,
      }),
    ).toBe(true);
    expect(
      recordProductionMcpToolObservationUnderLease(f.file, {
        ...item,
        actor: "unknown",
        client: "unknown",
        tool: "get_system_health",
        latencyMs: 60,
      }),
    ).toBe(true);
    const result = readAuthorizedProductionMcpStatistics(f.db, f.now(), 1)!;
    expect(result.summary).toMatchObject({
      calls: 3,
      errors: 1,
      latencyTotalMs: 100,
      latencyMinMs: 10,
      latencyMaxMs: 60,
      latencyMeanMs: 100 / 3,
    });
    expect(result.actors).toMatchObject([
      { key: actor, calls: 2 },
      { key: "unknown", calls: 1 },
    ]);
    expect(result.clients).toMatchObject([
      { key: client, calls: 2 },
      { key: "unknown", calls: 1 },
    ]);
    expect(JSON.stringify(result)).not.toContain("raw-");
    const token = Buffer.alloc(32, 99),
      fixtureSessionId = randomUUID();
    f.db
      .prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)")
      .run(
        fixtureSessionId,
        "admin",
        token,
        f.now() - 1000,
        f.now() - 100,
        f.now() + 60000,
      );
    recordFictionalMfaSession(f.db, "admin", fixtureSessionId);
    expect(
      readLocalMcpStatisticsUnderLease(f.file, "admin", token, 1, "production")
        ?.summary.calls,
    ).toBe(3);
    expect(
      readLocalMcpStatisticsUnderLease(f.file, "admin", token, 1)?.summary
        .calls,
    ).toBe(1);
    expect(
      readLocalMcpStatisticsUnderLease(
        f.file,
        "observer",
        token,
        1,
        "production",
      ),
    ).toBeNull();

    expect(
      readLocalMetricsAggregateUnderLease(f.file, "production")
        ?.mcpCallbacksToday,
    ).toBe(3);
    expect(readLocalMetricsAggregateUnderLease(f.file)?.mcpCallbacksToday).toBe(
      1,
    );
    f.advance(750 * 86400000);
    expect(recordProductionMcpToolObservationUnderLease(f.file, item)).toBe(
      true,
    );
    expect(
      f.db
        .prepare(
          "SELECT count(*) AS n FROM arr_production_mcp_daily_statistics",
        )
        .get()?.n,
    ).toBe(1);
    expect(
      f.db.prepare("SELECT count(*) AS n FROM arr_mcp_daily_statistics").get()
        ?.n,
    ).toBe(1);
  } finally {
    f.close();
  }
});
