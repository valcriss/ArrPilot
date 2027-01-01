import { createHash, randomUUID, randomBytes } from "node:crypto";
import {
  readAccountMfaState,
  readLiveSessionAssurance,
} from "./mfa-policy-store.mjs";
import { readCustomSourceAuthority } from "./custom-role-authority.mjs";

// Closed catalogue: generic source write level never implies one of these
// independent native approvals; each has its own existing epoch table.
const definitions = Object.freeze({
  "targeted-search": {
    permission: "downloads:write",
    table: "arr_targeted_search_grants",
    kinds: ["radarr", "sonarr"],
  },
  "release-grab": {
    permission: "release:grab",
    table: "arr_release_grab_grants",
    kinds: ["radarr", "sonarr"],
  },
  "movie-addition": {
    permission: "media:add",
    table: "arr_movie_addition_grants",
    kinds: ["radarr"],
  },
  "series-addition": {
    permission: "series:add",
    table: "arr_series_addition_grants",
    kinds: ["sonarr"],
  },
  "episode-monitoring": {
    permission: "series:monitor",
    table: "arr_episode_monitoring_grants",
    kinds: ["sonarr"],
  },
  "movie-monitoring": {
    permission: "movie:monitor",
    table: "arr_movie_monitoring_grants",
    kinds: ["radarr"],
  },
  "series-policy": {
    permission: "series:policy",
    table: "arr_series_policy_grants",
    kinds: ["sonarr"],
  },
  "season-policy": {
    permission: "season:policy",
    table: "arr_season_policy_grants",
    kinds: ["sonarr"],
  },
});
export const customNativeOperations = Object.freeze(Object.keys(definitions));
function definition(operation) {
  return typeof operation === "string" && Object.hasOwn(definitions, operation)
    ? definitions[operation]
    : null;
}
const epoch = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(value);
const version = Object.freeze({ radarr: "7.0.3.10918", sonarr: "4.0.20.3014" });

/** Internal snapshot of a candidate target. Used for reviewing a separate
 * administrator approval; does not mint a grant or authenticate the target.
 * No material is opened and no network request takes place. */
export function readCustomNativeApprovalTarget(
  db,
  {
    actorId,
    sourceId,
    operation,
    expectedRoleKey,
    expectedRoleRevision,
    expectedAssignmentRevision,
  } = {},
) {
  const entry = definition(operation);
  if (!entry) return null;
  const authority = readCustomSourceAuthority(db, {
    actorId,
    sourceId,
    permission: entry.permission,
    channel: "web",
    expectedRoleKey,
    expectedRoleRevision,
    expectedAssignmentRevision,
  });
  if (
    !authority ||
    authority.instanceLevel !== "write" ||
    !epoch(authority.activationId) ||
    !entry.kinds.includes(authority.kind)
  )
    return null;
  const source = db
    .prepare(
      "SELECT base_url AS url,version,address,api_key_envelope AS envelope,activated_at_ms AS activated FROM arr_instance_connections WHERE instance_id=? AND activation_id=?",
    )
    .get(sourceId, authority.activationId);
  if (
    !source ||
    typeof source.url !== "string" ||
    !source.url.startsWith("https://") ||
    source.version !== version[authority.kind] ||
    typeof source.address !== "string" ||
    typeof source.envelope !== "string" ||
    !Number.isSafeInteger(source.activated)
  )
    return null;
  const connectionRevision = createHash("sha256")
    .update(
      JSON.stringify([
        sourceId,
        authority.kind,
        source.url,
        source.envelope,
        source.address,
        String(source.activated),
        source.version,
        authority.activationId,
      ]),
    )
    .digest("hex");
  // Table interpolation can only originate from the immutable catalogue above.
  const grant = db
    .prepare(
      `SELECT activation_id AS activationId,write_epoch AS epoch FROM ${entry.table} WHERE user_id=? AND instance_id=?`,
    )
    .get(actorId, sourceId);
  if (
    grant &&
    (grant.activationId !== authority.activationId || !epoch(grant.epoch))
  )
    return null;
  const evidence = db
    .prepare(
      "SELECT revision,write_epoch AS epoch,role_key AS roleKey,role_revision AS roleRevision,assignment_revision AS assignmentRevision,grant_revision AS grantRevision,activation_id AS activationId,pin_revision AS pinRevision FROM custom_native_approval_revisions WHERE user_id=? AND instance_id=? AND operation=?",
    )
    .get(actorId, sourceId, operation);
  const revision = evidence?.revision ?? null;
  if (
    revision !== null &&
    (typeof revision !== "string" || !/^[0-9a-f]{32}$/u.test(revision))
  )
    return null;
  const approvalValid =
    !!grant &&
    !!evidence &&
    evidence.epoch === grant.epoch &&
    evidence.roleKey === authority.roleKey &&
    evidence.roleRevision === authority.roleRevision &&
    evidence.assignmentRevision === authority.assignmentRevision &&
    evidence.grantRevision === authority.grantRevision &&
    evidence.activationId === authority.activationId &&
    evidence.pinRevision === connectionRevision;
  const held = db
    .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
    .get()?.write_hold;
  if (held !== 0 && held !== 1) return null;
  return Object.freeze({
    ...authority,
    operation,
    permission: entry.permission,
    writeEpoch: grant?.epoch ?? null,
    approvalRevision: revision,
    approvalValid,
    connectionRevision,
    writeHeld: held === 1,
  });
}

/** A receipt reveals only the caller’s own operation on a currently visible
 * qualified source. It is not a native grant: review after revoking an
 * independent approval is allowed while the role and source remain valid. */
export function readCustomNativeReceiptAuthority(
  db,
  {
    actorId,
    sessionDigest,
    sourceId,
    operation,
    channel,
    expectedActivation,
    now,
  } = {},
) {
  if (
    channel !== "web" ||
    typeof actorId !== "string" ||
    actorId.length < 1 ||
    actorId.length > 128 ||
    !(sessionDigest instanceof Uint8Array) ||
    sessionDigest.length !== 32 ||
    !Number.isSafeInteger(now) ||
    now < 1 ||
    (expectedActivation !== undefined && !epoch(expectedActivation))
  )
    return null;
  const session = db
    .prepare(
      `SELECT s.id FROM web_sessions s JOIN totp_factors f ON f.user_id=s.user_id AND f.confirmed_at_ms IS NOT NULL WHERE s.user_id=? AND s.token_digest=? AND s.revoked_at_ms IS NULL`,
    )
    .get(actorId, sessionDigest);
  if (
    typeof session?.id !== "string" ||
    readLiveSessionAssurance(db, session.id, actorId, now) !== "mfa"
  )
    return null;
  const account = readAccountMfaState(db, actorId);
  if (!account || account.roleRevision === null) return null;
  const authority = readCustomNativeApprovalTarget(db, {
    actorId,
    sourceId,
    operation,
    expectedRoleKey: account.role,
    expectedRoleRevision: account.roleRevision,
    expectedAssignmentRevision: account.assignmentRevision,
  });
  return authority &&
    (expectedActivation === undefined ||
      authority.activationId === expectedActivation)
    ? authority
    : null;
}
export function readCustomNativeWriteAuthority(db, input = {}) {
  const { expectedEpoch } = input;
  if (expectedEpoch !== undefined && !epoch(expectedEpoch)) return null;
  const authority = readCustomNativeReceiptAuthority(db, input);
  if (
    !authority ||
    authority.writeHeld ||
    !authority.writeEpoch ||
    !authority.approvalRevision ||
    !authority.approvalValid ||
    (expectedEpoch !== undefined && authority.writeEpoch !== expectedEpoch)
  )
    return null;
  return authority;
}

/** Admin command helper. The calling writer must first authenticate the human
 * administrator with current password and MFA, validate exact target and
 * source review, and consume that proof transactionally. This only changes
 * one native operation grant; generic source rights are untouched. */
export function changeCustomNativeApprovalWithinWriter(
  db,
  expected,
  enable,
  now,
) {
  if (
    !db.isTransaction ||
    typeof enable !== "boolean" ||
    !Number.isSafeInteger(now) ||
    now < 1 ||
    !expected
  )
    return null;
  const current = readCustomNativeApprovalTarget(db, {
    actorId: expected.actorId,
    sourceId: expected.sourceId,
    operation: expected.operation,
    expectedRoleKey: expected.roleKey,
    expectedRoleRevision: expected.roleRevision,
    expectedAssignmentRevision: expected.assignmentRevision,
  });
  if (
    !current ||
    JSON.stringify(current) !== JSON.stringify(expected) ||
    (enable
      ? current.writeHeld || current.writeEpoch !== null
      : current.writeEpoch === null)
  )
    return null;
  const entry = definition(current.operation);
  if (!entry) return null;
  if (
    !enable &&
    (current.operation === "targeted-search" ||
      current.operation === "release-grab")
  ) {
    const epochColumn =
      current.operation === "targeted-search"
        ? "targeted_write_epoch"
        : "release_grab_write_epoch";
    const filter = `creator_id=? AND instance_id=? AND ${epochColumn}=? AND state IN ('reserved','dispatching')`;
    db.prepare(
      `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin) SELECT id,MAX(?,updated_at_ms),CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,CASE state WHEN 'reserved' THEN 'actor' ELSE 'system' END FROM arr_command_intents WHERE ${filter}`,
    ).run(now, current.actorId, current.sourceId, current.writeEpoch);
    db.prepare(
      `UPDATE arr_command_intents SET state=CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,reason=CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,updated_at_ms=MAX(updated_at_ms,?) WHERE ${filter}`,
    ).run(now, current.actorId, current.sourceId, current.writeEpoch);
    if (current.operation === "targeted-search") {
      const args = [current.actorId, current.sourceId, current.writeEpoch];
      db.prepare(
        `UPDATE arr_scheduled_search_runs SET state='uncertain',reason='authorization-changed',finished_at_ms=? WHERE state='claimed' AND rule_id IN (SELECT id FROM arr_scheduled_search_rules WHERE creator_id=? AND instance_id=? AND write_epoch=?)`,
      ).run(now, ...args);
      db.prepare(
        `INSERT INTO arr_scheduled_search_rule_events(rule_id,observed_at_ms,status,reason,origin) SELECT id,MAX(updated_at_ms,?),'suspended','authorization-changed','system' FROM arr_scheduled_search_rules WHERE creator_id=? AND instance_id=? AND write_epoch=? AND (status='enabled' OR (status='suspended' AND next_run_ms IS NOT NULL))`,
      ).run(now, ...args);
      db.prepare(
        `UPDATE arr_scheduled_search_rules SET status='suspended',reason='authorization-changed',next_run_ms=NULL,updated_at_ms=MAX(updated_at_ms,?) WHERE creator_id=? AND instance_id=? AND write_epoch=? AND (status='enabled' OR (status='suspended' AND next_run_ms IS NOT NULL))`,
      ).run(now, ...args);
    }
  }
  const next = enable ? randomUUID() : null;
  const changed = enable
    ? db
        .prepare(
          `INSERT INTO ${entry.table}(user_id,instance_id,activation_id,write_epoch,approved_at_ms) VALUES(?,?,?,?,?)`,
        )
        .run(current.actorId, current.sourceId, current.activationId, next, now)
    : db
        .prepare(
          `DELETE FROM ${entry.table} WHERE user_id=? AND instance_id=? AND activation_id=? AND write_epoch=?`,
        )
        .run(
          current.actorId,
          current.sourceId,
          current.activationId,
          current.writeEpoch,
        );
  if (changed.changes !== 1) throw Error("NATIVE_APPROVAL_ROLLBACK");
  db.prepare(
    "INSERT INTO custom_native_approval_revisions(user_id,instance_id,operation,revision,write_epoch,role_key,role_revision,assignment_revision,grant_revision,activation_id,pin_revision) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,instance_id,operation) DO UPDATE SET revision=excluded.revision,write_epoch=excluded.write_epoch,role_key=excluded.role_key,role_revision=excluded.role_revision,assignment_revision=excluded.assignment_revision,grant_revision=excluded.grant_revision,activation_id=excluded.activation_id,pin_revision=excluded.pin_revision",
  ).run(
    current.actorId,
    current.sourceId,
    current.operation,
    randomBytes(16).toString("hex"),
    next,
    current.roleKey,
    current.roleRevision,
    current.assignmentRevision,
    current.grantRevision,
    current.activationId,
    current.connectionRevision,
  );
  const after = readCustomNativeApprovalTarget(db, {
    actorId: current.actorId,
    sourceId: current.sourceId,
    operation: current.operation,
    expectedRoleKey: current.roleKey,
    expectedRoleRevision: current.roleRevision,
    expectedAssignmentRevision: current.assignmentRevision,
  });
  if (
    !after ||
    after.writeEpoch !== next ||
    after.approvalRevision === current.approvalRevision ||
    after.approvalValid !== enable
  )
    throw Error("NATIVE_APPROVAL_ROLLBACK");
  return after;
}

/** Revision suffix shared by native material binding and the intent ledger.
 * Do not include an operation-specific permission set in read source stamps. */
export function customNativeRevisionSuffix(authority) {
  return [
    authority.roleKey,
    authority.roleRevision,
    authority.assignmentRevision,
    authority.grantRevision,
    authority.operation,
    authority.approvalRevision,
    authority.writeEpoch,
  ];
}

/** Internal, Web-only command proof. Capture separately from the normalized
 * command request and erase the copied session digest after lease work. */
export function captureCustomCommandWebProof(raw) {
  if (raw === undefined) return undefined;
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).some(
      (k) =>
        ![
          "channel",
          "operation",
          "roleKey",
          "roleRevision",
          "assignmentRevision",
          "sessionDigest",
          "sourceId",
          "expectedEpoch",
        ].includes(k),
    ) ||
    (raw.sourceId !== undefined &&
      (typeof raw.sourceId !== "string" ||
        !/^arr-[0-9a-f-]{36}$/u.test(raw.sourceId))) ||
    (raw.expectedEpoch !== undefined && !epoch(raw.expectedEpoch)) ||
    raw.channel !== "web" ||
    !["targeted-search", "release-grab"].includes(raw.operation) ||
    typeof raw.roleKey !== "string" ||
    !/^custom:[a-z0-9][a-z0-9-]{0,47}$/u.test(raw.roleKey) ||
    !Number.isInteger(raw.roleRevision) ||
    raw.roleRevision < 1 ||
    raw.roleRevision > 2147483647 ||
    !Number.isInteger(raw.assignmentRevision) ||
    raw.assignmentRevision < 1 ||
    raw.assignmentRevision > 2147483647 ||
    !(raw.sessionDigest instanceof Uint8Array) ||
    raw.sessionDigest.length !== 32
  )
    return null;
  return Object.freeze({
    channel: "web",
    operation: raw.operation,
    roleKey: raw.roleKey,
    roleRevision: raw.roleRevision,
    assignmentRevision: raw.assignmentRevision,
    sessionDigest: new Uint8Array(raw.sessionDigest),
    ...(raw.sourceId !== undefined ? { sourceId: raw.sourceId } : {}),
    ...(raw.expectedEpoch !== undefined
      ? { expectedEpoch: raw.expectedEpoch }
      : {}),
  });
}
export function readCustomCommandAuthority(
  db,
  actor,
  sourceId,
  proof,
  write,
  expectedEpoch,
) {
  if (
    !proof ||
    proof.channel !== "web" ||
    !["targeted-search", "release-grab"].includes(proof.operation) ||
    (proof.sourceId !== undefined && proof.sourceId !== sourceId) ||
    (proof.expectedEpoch !== undefined &&
      (!epoch(proof.expectedEpoch) ||
        (expectedEpoch !== undefined && proof.expectedEpoch !== expectedEpoch)))
  )
    return null;
  const input = {
    actorId: actor,
    sourceId,
    operation: proof.operation,
    channel: proof.channel,
    sessionDigest: proof.sessionDigest,
    now: Date.now(),
    expectedEpoch: expectedEpoch ?? proof.expectedEpoch,
  };
  const authority = write
    ? readCustomNativeWriteAuthority(db, input)
    : readCustomNativeReceiptAuthority(db, input);
  if (
    !authority ||
    authority.roleKey !== proof.roleKey ||
    authority.roleRevision !== proof.roleRevision ||
    authority.assignmentRevision !== proof.assignmentRevision
  )
    return null;
  return authority;
}
