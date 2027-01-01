// Test support only: these are synthetic identities under a temporary SQLite
// fixture. No application or migration invokes this helper. Each call names
// the particular actor and session being modelled, never backfills arbitrary
// existing rows. Tests for missing/invalid evidence must leave those rows alone.
import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";
import { createSecretEnvelope } from "@arrpilot/security";
import { insertSessionAssuranceWithinWriter } from "../src/mfa-policy-store.mjs";
// Public test-only Argon2id vector already used by the security tests.
const fixtureHash =
  "$argon2id$v=19$m=65536,t=3,p=1$qHm7yN+uN+qc3kf1Nm4KPg$v7lC79NHhD8EVbXXcza4c78peoBWfC0/Hot51B0DbH0";
export function seedFictionalPasswordCredential(db, actor, at) {
  db.prepare("INSERT INTO account_password_credentials VALUES(?,?,?)").run(
    actor,
    fixtureHash,
    at,
  );
}
export function seedFictionalConfirmedMfa(db, actor, at) {
  seedFictionalPasswordCredential(db, actor, at);
  const id = randomUUID(),
    vault = createSecretEnvelope(
      "fixture",
      new Map([["fixture", Buffer.alloc(32, 32)]]),
    );
  const secret = vault.seal(Buffer.alloc(20, 12), {
    purpose: "totp",
    ownerId: actor,
    recordId: id,
  });
  if (!secret) throw Error("fixture factor");
  db.prepare("INSERT INTO totp_factors VALUES(?,?,?,?,?,?)").run(
    id,
    actor,
    secret,
    at,
    at,
    0,
  );
}
export function recordFictionalMfaSession(db, actor, id) {
  if (!insertSessionAssuranceWithinWriter(db, id, actor, "mfa"))
    throw Error("fixture session evidence");
}
