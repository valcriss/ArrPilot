import { expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSecretEnvelope } from "@arrpilot/security";
import { readHealthCollectorBindingUnderLease as bind } from "./arr-health-observation.js";
import {
  libraryDailyObservationDueUnderLease as due,
  recordLibraryDailyObservationUnderLease as record,
  readLibraryDailyGrowthUnderLease as history,
  validLibraryDailySample,
} from "./arr-library-daily-observation.js";
import {
  libraryMonthsBefore,
  pruneLibraryDailyObservations,
  libraryDayMs,
} from "./arr-library-daily-retention.js";
const at = Date.parse("2026-12-28T12:00:00Z");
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

const sample = (now: number) => ({
  capturedAtMs: now,
  kind: "radarr" as const,
  titles: 5,
  monitored: 3,
  reported: 4,
  noFile: 1,
  unknownFile: 0,
  metricKnown: 3,
  metricUnknown: 1,
  declaredTotal: "27021597764222973",
});
test("records actual current days independently; gaps and pre-installation are unobserved, never fabricated", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(due(f.file, b)).toBe(true);
    expect(history(f.file, "observer", f.source, 1, 1)).toMatchObject({
      recordedDays: 0,
      rows: [],
    });
    expect(record(f.file, b, { ...sample(f.now()), path: "PRIVATE" })).toBe(
      "denied",
    );
    expect(record(f.file, b, { ...sample(f.now()), declaredTotal: "01" })).toBe(
      "denied",
    );
    expect(record(f.file, b, { ...sample(f.now()), metricUnknown: 0 })).toBe(
      "denied",
    );
    expect(record(f.file, b, sample(f.now() + 1))).toBe("denied");
    expect(record(f.file, b, sample(f.now() - 10001))).toBe("denied");
    expect(record(f.file, b, sample(f.now()))).toBe("recorded");
    expect(due(f.file, b)).toBe(false);
    expect(record(f.file, b, sample(f.now()))).toBe("duplicate");
    f.advance(2 * libraryDayMs);
    expect(due(f.file, b)).toBe(true);
    expect(
      record(f.file, b, {
        ...sample(f.now()),
        titles: 6,
        monitored: 4,
        noFile: 2,
      }),
    ).toBe("recorded");
    const result = history(f.file, "observer", f.source, 1, 1);
    expect(result).toMatchObject({
      scope: "current-activation-source-copies",
      recordedDays: 2,
      total: 2,
      nextPage: null,
      rows: [
        {
          titles: 6,
          metric: "declared-file-bytes",
          declaredTotal: "27021597764222973",
        },
        { titles: 5 },
      ],
    });
    expect(result!.missingDays).toBe(result!.expectedDays - 2);
    expect(result!.rows[0]!.dayStartMs - result!.rows[1]!.dayStartMs).toBe(
      2 * libraryDayMs,
    );
    f.advance(-libraryDayMs);
    expect(due(f.file, b)).toBe(false);
    expect(record(f.file, b, sample(f.now()))).toBe("denied");
    expect(history(f.file, "observer", f.source, 1, 1)?.recordedDays).toBe(1);
    f.db
      .prepare(
        "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      )
      .run("observer", f.source);
    expect(history(f.file, "observer", f.source, 1, 1)).toBeNull();
    f.db
      .prepare(
        "UPDATE arr_instance_connections SET activation_id=? WHERE instance_id=?",
      )
      .run(randomUUID(), f.source);
    expect(due(f.file, b)).toBe(false);
    expect(record(f.file, b, sample(f.now()))).toBe("denied");
    expect(history(f.file, "admin", f.source, 1, 1)).toMatchObject({
      recordedDays: 0,
      rows: [],
    });
  } finally {
    f.close();
  }
});
test("retains calendar 24 months and distinguishes zero from unknown metric evidence", () => {
  const f = fixture();
  try {
    const b = bind(f.file, f.source)!;
    expect(record(f.file, b, sample(f.now()))).toBe("recorded");
    expect(libraryMonthsBefore(Date.parse("2028-02-29T12:00:00Z"), 24)).toBe(
      Date.parse("2026-02-28T00:00:00Z"),
    );
    expect(
      pruneLibraryDailyObservations(f.db, Date.parse("2028-12-28T12:00:00Z")),
    ).toBe(0);
    expect(
      pruneLibraryDailyObservations(f.db, Date.parse("2028-12-29T12:00:00Z")),
    ).toBe(1);
    const unknown = {
      ...sample(f.now()),
      kind: "sonarr",
      titles: 1,
      monitored: 1,
      reported: 0,
      noFile: 0,
      unknownFile: 1,
      metricKnown: 0,
      metricUnknown: 1,
      declaredTotal: null,
    };
    expect(validLibraryDailySample(unknown)).toBe(true);
    expect(validLibraryDailySample({ ...unknown, declaredTotal: "0" })).toBe(
      false,
    );
    expect(
      validLibraryDailySample({
        ...unknown,
        noFile: 1,
        unknownFile: 0,
        metricKnown: 1,
        metricUnknown: 0,
        declaredTotal: "0",
      }),
    ).toBe(true);
  } finally {
    f.close();
  }
});
