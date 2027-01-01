import {
  seedFictionalConfirmedMfa,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { expect, test } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runDashboardLayoutUnderLease as run } from "./dashboard-layout.js";
import {
  dashboardGlobalWidgets,
  defaultDashboardWidgets,
  normalizeDashboardWidgets,
} from "./dashboard-layout-types.js";
const migrations = readdirSync(
  new URL("../prisma/migrations/", import.meta.url),
  { withFileTypes: true },
)
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
test("account-bound durable widget order, visibility, reset, exact CAS and session authorization for built-in presentation roles", () => {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-dashboard-")),
    file = join(dir, "test.db"),
    db = new DatabaseSync(file, { allowExtension: false });
  try {
    db.exec("PRAGMA foreign_keys=ON;PRAGMA journal_mode=WAL");
    for (const name of migrations)
      db.exec(
        readFileSync(
          new URL(
            "../prisma/migrations/" + name + "/migration.sql",
            import.meta.url,
          ),
          "utf8",
        ),
      );
    const now = Date.now(),
      tokens = new Map<string, Uint8Array>();
    for (const [actor, role] of [
      ["admin", "administrator"],
      ["member", "user"],
      ["observer", "observer"],
      ["other", "user"],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts VALUES(?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, actor + "@fixture.invalid", role);
      const digest = randomBytes(32);
      tokens.set(actor, digest);
      seedFictionalConfirmedMfa(db, actor, now - 2000);
      const fixtureSessionId = randomUUID();
      db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
        fixtureSessionId,
        actor,
        digest,
        now - 1000,
        now - 500,
        now + 3600000,
      );
      recordFictionalMfaSession(db, actor, fixtureSessionId);
    }
    const read = (actor: string) =>
        run(file, actor, "read", {}, tokens.get(actor)),
      write = (actor: string, verb: "save" | "reset", q: object) =>
        run(file, actor, verb, q, tokens.get(actor));
    const original = defaultDashboardWidgets(),
      widgets = defaultDashboardWidgets();
    [widgets[0], widgets[1]] = [widgets[1]!, widgets[0]!];
    widgets[1]!.visible = false;
    expect(read("member")).toEqual({
      state: "visible",
      layout: { widgets: original, version: 0, updatedAtMs: null },
    });
    expect(normalizeDashboardWidgets(widgets)).toEqual(widgets);
    const duplicate = widgets.map((w) => ({ ...w }));
    duplicate[1]!.key = duplicate[0]!.key;
    expect(normalizeDashboardWidgets(duplicate)).toBeNull();
    const cross = widgets.map((w) => ({ ...w }));
    [cross[0], cross[dashboardGlobalWidgets.length]] = [
      cross[dashboardGlobalWidgets.length]!,
      cross[0]!,
    ];
    expect(normalizeDashboardWidgets(cross)).toBeNull();
    for (const malformed of [
      [],
      [...widgets, { key: "rogue", visible: true }],
      widgets.map((v, i) => (i === 0 ? { ...v, sourceId: "foreign" } : v)),
      widgets.map((v, i) => (i === 0 ? { ...v, visible: "yes" } : v)),
    ])
      expect(normalizeDashboardWidgets(malformed)).toBeNull();
    expect(run(file, "member", "read", {}, tokens.get("other"))).toEqual({
      state: "not-visible",
    });
    expect(run(file, "member", "read", {}, undefined)).toEqual({
      state: "invalid",
    });
    expect(
      run(file, "member", "read", { userId: "other" }, tokens.get("member")),
    ).toEqual({ state: "invalid" });
    expect(write("member", "save", { widgets, expectedVersion: -1 })).toEqual({
      state: "invalid",
    });
    expect(
      write("member", "save", { widgets: duplicate, expectedVersion: 0 }),
    ).toEqual({ state: "invalid" });
    const result = write("member", "save", { widgets, expectedVersion: 0 });
    expect(result).toMatchObject({
      state: "saved",
      layout: { widgets, version: 1 },
    });
    expect(read("member")).toMatchObject({
      state: "visible",
      layout: { widgets, version: 1 },
    });
    expect(read("other")).toMatchObject({
      state: "visible",
      layout: { widgets: original, version: 0 },
    });
    expect(
      write("member", "save", { widgets: original, expectedVersion: 0 }),
    ).toEqual({ state: "conflict" });
    expect(
      write("observer", "save", { widgets, expectedVersion: 0 }),
    ).toMatchObject({ state: "saved", layout: { widgets, version: 1 } });
    expect(write("observer", "reset", { expectedVersion: 1 })).toMatchObject({
      state: "saved",
      layout: { widgets: original, version: 2 },
    });
    expect(read("member")).toMatchObject({ layout: { widgets, version: 1 } });
    expect(write("member", "reset", { expectedVersion: 1 })).toMatchObject({
      state: "saved",
      layout: { widgets: original, version: 2 },
    });
    db.prepare("UPDATE web_sessions SET revoked_at_ms=? WHERE user_id=?").run(
      Date.now(),
      "observer",
    );
    expect(read("observer")).toEqual({ state: "not-visible" });
    expect(write("observer", "reset", { expectedVersion: 2 })).toEqual({
      state: "not-visible",
    });
    db.prepare("UPDATE user_accounts SET is_active=0 WHERE id=?").run("other");
    expect(read("other")).toEqual({ state: "not-visible" });
    db.prepare(
      "UPDATE dashboard_layout_preferences SET widgets=? WHERE user_id=?",
    ).run("not-json", "member");
    expect(read("member")).toEqual({ state: "unavailable" });
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
