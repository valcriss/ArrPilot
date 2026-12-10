import { deepStrictEqual } from "node:assert";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fileURLToPath, URL } from "node:url";

const worker = fileURLToPath(
  new URL("./demo-digest-process-fixture.mjs", import.meta.url),
);

test("an isolated digest receipt survives process exit without persisting observations or settings", () => {
  const directory = mkdtempSync(join(tmpdir(), "arrpilot-digest-process-"));
  const file = join(directory, "fixture.sqlite");
  const at = "2026-12-14T06:45:00.000Z";
  const fresh = {
    preferenceBefore: null,
    beforeSave: { status: "unavailable" },
  };
  const simulated = { status: "simulated", at, total: 1 };
  const run = (phase) =>
    JSON.parse(
      execFileSync(process.execPath, [worker, file, phase], {
        encoding: "utf8",
        timeout: 5000,
      }),
    );
  try {
    deepStrictEqual(run("initial"), { ...fresh, adminResult: simulated });
    deepStrictEqual(run("resume"), {
      ...fresh,
      adminResult: { status: "already-simulated", at },
      revoked: { status: "unavailable" },
      observerResult: simulated,
    });

    const db = new DatabaseSync(file, { readOnly: true });
    try {
      deepStrictEqual(
        db
          .prepare("SELECT name FROM sqlite_schema WHERE type = 'table'")
          .all()
          .map((row) => row.name),
        ["demo_digest_occurrences"],
      );
      deepStrictEqual(
        db
          .prepare("PRAGMA table_info(demo_digest_occurrences)")
          .all()
          .map((row) => row.name),
        ["owner", "at"],
      );
      deepStrictEqual(
        db
          .prepare("SELECT * FROM demo_digest_occurrences ORDER BY owner")
          .all()
          .map((row) => ({ ...row })),
        [
          { owner: "fixture-admin", at },
          { owner: "fixture-observer", at },
        ],
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
