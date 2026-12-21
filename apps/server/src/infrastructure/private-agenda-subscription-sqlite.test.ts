import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { createPrivateAgendaSubscriptionService } from "../application/private-agenda-subscription-service.js";
import { createSqlitePrivateAgendaSubscriptionStore } from "./private-agenda-subscription-sqlite.js";

const requested = {
  sonarr: "arr-00000000-0000-0000-0000-000000000001",
  radarr: "arr-00000000-0000-0000-0000-000000000002",
  horizon: 30,
  lifetimeDays: 2,
};

test("a reopened rehearsal database remembers rotation and expiry, not raw credentials", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-ical-test-"));
  const file = join(directory, "fixture.sqlite");
  let time = Date.UTC(2026, 11, 21);
  const connect = (database: DatabaseSync) =>
    createPrivateAgendaSubscriptionService({
      clock: () => time,
      store: createSqlitePrivateAgendaSubscriptionStore(database),
      ownerAllowed: async () => true,
      readCalendar: async () => "fictional calendar",
    });
  const a = new DatabaseSync(file);
  let b: DatabaseSync | undefined;
  let c: DatabaseSync | undefined;
  try {
    const first = connect(a);
    const issued = (await first.issue("owner", requested))!;
    b = new DatabaseSync(file);
    const second = connect(b);
    expect(await second.render(issued.secret)).toBe("fictional calendar");
    const replacement = (await second.rotate("owner", issued.id))!;
    expect(await first.render(issued.secret)).toBeNull();
    expect(await first.render(replacement.secret)).toBe("fictional calendar");
    for (const secret of [issued.secret, replacement.secret])
      expect(readFileSync(file).includes(secret)).toBe(false);
    time = replacement.expiresAt;
    expect(await second.render(replacement.secret)).toBeNull();
    time -= 1000;
    c = new DatabaseSync(file);
    expect(await connect(c).render(replacement.secret)).toBeNull();
  } finally {
    c?.close();
    b?.close();
    a.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test("revocation through a second connection suppresses an in-flight calendar", async () => {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-ical-test-"));
  const file = join(directory, "fixture.sqlite");
  const a = new DatabaseSync(file);
  const b = new DatabaseSync(file);
  let start!: () => void;
  let finish!: (value: string) => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const result = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const connect = (database: DatabaseSync) =>
    createPrivateAgendaSubscriptionService({
      store: createSqlitePrivateAgendaSubscriptionStore(database),
      ownerAllowed: async () => true,
      readCalendar: () => {
        start();
        return result;
      },
    });
  try {
    const first = connect(a);
    const second = connect(b);
    const issued = (await first.issue("owner", requested))!;
    const pending = first.render(issued.secret);
    await started;
    expect(second.revoke("owner", issued.id)).toBe(true);
    finish("late result");
    expect(await pending).toBeNull();
    expect(await first.render(issued.secret)).toBeNull();
  } finally {
    b.close();
    a.close();
    rmSync(directory, { recursive: true, force: true });
  }
});
