import {
  seedFictionalConfirmedMfa,
  recordFictionalMfaSession,
} from "../test/fictional-mfa-session.mjs";
import { expect, test, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runPersonalMediaPreferenceUnderLease } from "./arr-personal-media-preference.js";

const filmSource = "arr-00000000-0000-0000-0000-000000000001";
const episodeSource = "arr-00000000-0000-0000-0000-000000000002";
const film = { kind: "film" as const, movieId: 8, tmdbId: 401 };
const episode = {
  kind: "episode" as const,
  seriesId: 8,
  episodeId: 91,
  seasonNumber: 0,
  episodeNumber: 1,
};
const now = Date.now();
const choice = {
  priority: "high",
  exclusion: "deferred",
  untilMs: now + 1000,
  reason: "Personal test",
};
const migrations = readdirSync(
  new URL("../prisma/migrations/", import.meta.url),
  { withFileTypes: true },
)
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
test("real SQLite preference storage: validated identity, current actor and role, page summaries, expiration and compare-and-set", () => {
  const dir = mkdtempSync(join(tmpdir(), "arrpilot-pref-vt-")),
    file = join(dir, "test.db");
  const db = new DatabaseSync(file, { allowExtension: false });
  const time = vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL");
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
    const session = randomBytes(32);
    for (const [actor, role] of [
      ["user", "user"],
      ["observer", "observer"],
      ["other", "user"],
    ]) {
      db.prepare(
        "INSERT INTO user_accounts VALUES (?,?,1,?,CURRENT_TIMESTAMP)",
      ).run(actor, actor + "@fixture.invalid", role);
    }
    seedFictionalConfirmedMfa(db, "user", now - 2000);
    const fixtureSessionId = randomUUID();
    db.prepare("INSERT INTO web_sessions VALUES(?,?,?,?,?,?,NULL)").run(
      fixtureSessionId,
      "user",
      session,
      now - 1000,
      now - 500,
      now + 3600000,
    );
    recordFictionalMfaSession(db, "user", fixtureSessionId);
    const revisions = new Map<string, string>();
    for (const [id, kind] of [
      [filmSource, "radarr"],
      [episodeSource, "sonarr"],
    ]) {
      const activation = randomUUID(),
        url = "https://fixture.invalid/",
        envelope = "fixture",
        address = "192.168.10.2",
        version = "7.0.3.10918";
      db.prepare("INSERT INTO arr_instances VALUES (?,?,?,1)").run(
        id,
        kind,
        "Fixture",
      );
      db.prepare(
        "INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)",
      ).run(id, url, envelope, address, version, now, activation);
      for (const actor of ["user", "observer"])
        db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')").run(
          actor,
          id,
        );
      revisions.set(
        id,
        createHash("sha256")
          .update(
            JSON.stringify([
              id,
              kind,
              url,
              envelope,
              address,
              String(now),
              version,
              activation,
            ]),
          )
          .digest("hex"),
      );
    }
    const filmQuery = {
      source: filmSource,
      revision: revisions.get(filmSource)!,
      target: film,
    };
    const epQuery = {
      source: episodeSource,
      revision: revisions.get(episodeSource)!,
      target: episode,
    };
    const run = (
      actor: unknown,
      action: unknown,
      request: unknown,
      digest?: Uint8Array,
      authorizeOAuthWrite?: (
        actor: string,
        source: string,
        revision: string,
      ) => Uint8Array | null,
    ) =>
      runPersonalMediaPreferenceUnderLease(
        file,
        actor,
        action,
        request,
        digest,
        authorizeOAuthWrite,
      );
    expect(run("user", "read", filmQuery)).toMatchObject({
      state: "visible",
      canEdit: true,
      preference: { version: 0 },
    });
    expect(run("observer", "read", filmQuery)).toMatchObject({
      state: "visible",
      canEdit: false,
      preference: { version: 0 },
    });
    expect(run("other", "read", filmQuery)).toEqual({ state: "not-visible" });
    expect(run("user", "read", { ...filmQuery, target: episode })).toEqual({
      state: "not-visible",
    });
    expect(
      run("user", "read", { ...filmQuery, revision: "f".repeat(64) }),
    ).toEqual({ state: "not-visible" });
    expect(
      run("user", "read", { ...filmQuery, target: { ...film, tmdbId: 0 } }),
    ).toEqual({ state: "invalid" });
    expect(
      run("user", "read", {
        ...filmQuery,
        target: { ...film, path: "/secret" },
      }),
    ).toEqual({ state: "invalid" });
    expect(
      run("user", "read", {
        ...epQuery,
        target: { ...episode, episodeNumber: 0 },
      }),
    ).toEqual({ state: "invalid" });
    expect(
      run("user", "read", { ...epQuery, target: { ...episode, episodeId: 0 } }),
    ).toEqual({ state: "invalid" });
    const save = { ...filmQuery, expectedVersion: 0, preference: choice };
    expect(run("user", "save", save)).toEqual({ state: "invalid" });
    expect(run("user", "save", save, randomBytes(32))).toEqual({
      state: "not-visible",
    });
    expect(run("observer", "save", save, session)).toEqual({
      state: "not-visible",
    });
    for (const invalid of [
      { ...choice, priority: "urgent" },
      { ...choice, exclusion: "other" },
      { ...choice, untilMs: null },
      { ...choice, reason: "bad\nreason" },
      { ...choice, reason: "" },
      { ...choice, exclusion: "none" },
      { ...choice, untilMs: now - 1 },
    ]) {
      expect(
        run("user", "save", { ...save, preference: invalid }, session),
      ).toEqual({ state: "invalid" });
    }
    const guard = vi.fn((actor: string, source: string, revision: string) =>
      actor === "user" &&
      source === filmQuery.source &&
      revision === filmQuery.revision
        ? Uint8Array.from(session)
        : null,
    );
    expect(run("user", "read", filmQuery, undefined, guard)).toEqual({
      state: "invalid",
    });
    expect(run("user", "save", save, session, guard)).toEqual({
      state: "invalid",
    });
    expect(guard).not.toHaveBeenCalled();
    const revokedDuringWrite = vi
      .fn()
      .mockReturnValueOnce(Uint8Array.from(session))
      .mockReturnValueOnce(null);
    expect(run("user", "save", save, undefined, revokedDuringWrite)).toEqual({
      state: "not-visible",
    });
    expect(revokedDuringWrite).toHaveBeenCalledTimes(2);
    expect(run("user", "read", filmQuery)).toMatchObject({
      preference: { version: 0 },
    });
    const mismatchedDigest = vi
      .fn()
      .mockReturnValueOnce(Uint8Array.from(session))
      .mockReturnValueOnce(randomBytes(32));
    expect(run("user", "save", save, undefined, mismatchedDigest)).toEqual({
      state: "not-visible",
    });
    expect(run("observer", "save", save, undefined, guard)).toEqual({
      state: "not-visible",
    });
    expect(run("user", "save", save, undefined, guard)).toMatchObject({
      state: "saved",
      canEdit: true,
      preference: {
        version: 1,
        effectiveExclusion: "deferred",
        expired: false,
      },
    });
    expect(guard).toHaveBeenCalledTimes(2);
    expect(guard).toHaveBeenCalledWith(
      "user",
      filmQuery.source,
      filmQuery.revision,
    );
    expect(run("user", "save", save, undefined, guard)).toEqual({
      state: "conflict",
    });
    expect(run("user", "save", save, session)).toEqual({ state: "conflict" });
    expect(
      run(
        "user",
        "save",
        {
          ...epQuery,
          expectedVersion: 0,
          preference: {
            priority: "low",
            exclusion: "ignored",
            untilMs: null,
            reason: null,
          },
        },
        session,
      ),
    ).toMatchObject({
      state: "saved",
      preference: { version: 1, exclusion: "ignored" },
    });
    expect(
      run("user", "page", {
        source: filmSource,
        revision: filmQuery.revision,
        targets: [film, film],
      }),
    ).toEqual({ state: "invalid" });
    expect(
      run("user", "page", {
        source: filmSource,
        revision: filmQuery.revision,
        targets: Array.from({ length: 26 }, (_, i) => ({
          ...film,
          movieId: i + 1,
        })),
      }),
    ).toEqual({ state: "invalid" });
    expect(
      run("user", "page", {
        source: filmSource,
        revision: filmQuery.revision,
        targets: [film, { ...film, tmdbId: 402 }],
      }),
    ).toEqual({
      state: "page",
      entries: [
        {
          target: film,
          priority: "high",
          exclusion: "deferred",
          effectiveExclusion: "deferred",
          expired: false,
        },
        {
          target: { ...film, tmdbId: 402 },
          priority: "normal",
          exclusion: "none",
          effectiveExclusion: "none",
          expired: false,
        },
      ],
    });
    time.mockReturnValue(now + 1001);
    expect(run("user", "read", filmQuery)).toMatchObject({
      state: "visible",
      preference: {
        exclusion: "deferred",
        effectiveExclusion: "none",
        expired: true,
        version: 1,
      },
    });
    expect(
      run(
        "user",
        "save",
        {
          ...save,
          expectedVersion: 1,
          preference: {
            priority: "normal",
            exclusion: "none",
            untilMs: null,
            reason: null,
          },
        },
        session,
      ),
    ).toMatchObject({
      state: "saved",
      preference: { version: 2, expired: false },
    });
    db.prepare(
      "UPDATE web_sessions SET revoked_at_ms=? WHERE user_id='user'",
    ).run(now + 1001);
    expect(
      run("user", "save", { ...save, expectedVersion: 2 }, session),
    ).toEqual({ state: "not-visible" });
    expect(
      run("user", "save", { ...save, expectedVersion: 2 }, undefined, guard),
    ).toEqual({ state: "not-visible" });
    db.prepare(
      "DELETE FROM arr_instance_grants WHERE user_id='user' AND instance_id=?",
    ).run(episodeSource);
    expect(run("user", "read", epQuery)).toEqual({ state: "not-visible" });
    expect(
      db
        .prepare("SELECT count(*) AS n FROM arr_personal_media_preferences")
        .get()?.n,
    ).toBe(2);
  } finally {
    time.mockRestore();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
