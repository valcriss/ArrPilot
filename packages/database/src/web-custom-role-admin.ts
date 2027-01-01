import type { Buffer } from "node:buffer";
import type { DatabaseSync } from "node:sqlite";
import { performance } from "node:perf_hooks";
import { createHash, randomUUID } from "node:crypto";
import {
  isSupportedPassword,
  matchTotpStep,
  totpSecretBytes,
  verifyWebLoginPassword,
  validateCustomBusinessRole,
  type SecretEnvelopeContext,
} from "@arrpilot/security";
import {
  withArrConnectionRead,
  withArrConnectionWrite,
  revokeAccountRoleAuthoritiesWithinWriter,
  revokeAccountSourceAuthoritiesWithinWriter,
} from "./arr-active-connection.js";
import { authenticatingWebSessionId } from "./local-web-session-management.js";
import {
  readOfflineAdminSnapshot,
  matchesOfflineAdminSnapshot,
} from "./offline-admin-totp-rotation.js";
import {
  consumeAccountAdminActorWithinWriter,
  validAccountInvitationEmail,
} from "./offline-account-admin.js";
import { readMfaPolicy, readAccountMfaState } from "./mfa-policy-store.mjs";
import {
  readCustomRoleDefinition,
  insertCustomRoleDefinitionWithinWriter,
  updateCustomRoleDefinitionWithinWriter,
} from "./custom-role-store.mjs";
import {
  customNativeOperations,
  readCustomNativeApprovalTarget,
  changeCustomNativeApprovalWithinWriter,
  type CustomNativeApproval,
  type CustomNativeOperation,
} from "./custom-native-authority.mjs";
import type {
  CustomRoleAdminCommand,
  CustomRoleAdminDefinition,
  CustomRoleAdminResult,
  CustomRoleAdminSource,
  CustomRoleAdminSourceGrant,
  CustomRoleAdminNativeApproval,
  InstanceGrantLevel,
} from "./web-custom-role-admin-contract.mjs";
type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
const time = (v: unknown): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v > 0;
const revision = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 2147483647;
const key = (v: unknown): v is string =>
  typeof v === "string" && /^custom:[a-z0-9][a-z0-9-]{0,47}$/u.test(v);
const delegatedRole = (k: unknown, r: unknown) =>
  key(k) ? revision(r) : (k === "user" || k === "observer") && r === null;
const id = (v: unknown): v is string =>
  typeof v === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(v);
const sourceId = (v: unknown): v is string =>
  typeof v === "string" && /^[a-z][a-z0-9-]{0,63}$/u.test(v);
const sourceRevision = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{64}$/u.test(v);
const grantRevision = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{32}$/u.test(v);
const level = (v: unknown): v is InstanceGrantLevel =>
  v === "none" || v === "read" || v === "write";
function commandOf(raw: unknown): CustomRoleAdminCommand | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>,
    n = Object.keys(r).length;
  if (r.action === "create" && n === 3 && key(r.roleKey)) {
    const definition = validateCustomBusinessRole(r.roleKey, r.permissions);
    return definition
      ? {
          action: r.action,
          roleKey: definition.key,
          permissions: definition.permissions,
        }
      : null;
  }
  if (
    r.action === "update" &&
    n === 4 &&
    key(r.roleKey) &&
    revision(r.expectedRevision)
  ) {
    const definition = validateCustomBusinessRole(r.roleKey, r.permissions);
    return definition
      ? {
          action: r.action,
          roleKey: definition.key,
          expectedRevision: r.expectedRevision,
          permissions: definition.permissions,
        }
      : null;
  }
  if (
    r.action === "delete" &&
    n === 3 &&
    key(r.roleKey) &&
    revision(r.expectedRevision)
  )
    return {
      action: r.action,
      roleKey: r.roleKey,
      expectedRevision: r.expectedRevision,
    };
  if (
    r.action === "assign" &&
    n === 7 &&
    validAccountInvitationEmail(r.email) &&
    typeof r.expectedRoleKey === "string" &&
    delegatedRole(r.expectedRoleKey, r.expectedRoleRevision) &&
    revision(r.expectedAssignmentRevision) &&
    typeof r.roleKey === "string" &&
    delegatedRole(r.roleKey, r.roleRevision) &&
    (key(r.expectedRoleKey) || key(r.roleKey)) &&
    r.expectedRoleKey !== r.roleKey
  )
    return {
      action: r.action,
      email: r.email,
      expectedRoleKey: r.expectedRoleKey,
      expectedRoleRevision: r.expectedRoleRevision as number | null,
      expectedAssignmentRevision: r.expectedAssignmentRevision,
      roleKey: r.roleKey,
      roleRevision: r.roleRevision as number | null,
    };
  if (
    r.action === "native-approval" &&
    n === 12 &&
    validAccountInvitationEmail(r.email) &&
    key(r.expectedRoleKey) &&
    revision(r.expectedRoleRevision) &&
    revision(r.expectedAssignmentRevision) &&
    sourceId(r.sourceId) &&
    sourceRevision(r.sourceRevision) &&
    grantRevision(r.expectedGrantRevision) &&
    typeof r.operation === "string" &&
    customNativeOperations.includes(r.operation as CustomNativeOperation) &&
    typeof r.enable === "boolean" &&
    (r.enable
      ? r.expectedEpoch === null
      : typeof r.expectedEpoch === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u.test(
          r.expectedEpoch,
        )) &&
    (r.expectedApprovalRevision === null ||
      grantRevision(r.expectedApprovalRevision))
  )
    return {
      action: r.action,
      email: r.email,
      expectedRoleKey: r.expectedRoleKey,
      expectedRoleRevision: r.expectedRoleRevision,
      expectedAssignmentRevision: r.expectedAssignmentRevision,
      sourceId: r.sourceId,
      sourceRevision: r.sourceRevision,
      expectedGrantRevision: r.expectedGrantRevision,
      operation: r.operation as CustomNativeOperation,
      expectedEpoch: r.expectedEpoch as string | null,
      expectedApprovalRevision: r.expectedApprovalRevision as string | null,
      enable: r.enable,
    };
  if (
    r.action === "source-grant" &&
    n === 10 &&
    validAccountInvitationEmail(r.email) &&
    key(r.expectedRoleKey) &&
    revision(r.expectedRoleRevision) &&
    revision(r.expectedAssignmentRevision) &&
    sourceId(r.sourceId) &&
    sourceRevision(r.sourceRevision) &&
    level(r.expectedLevel) &&
    level(r.level) &&
    r.expectedLevel !== r.level &&
    (grantRevision(r.expectedGrantRevision) ||
      (r.expectedLevel === "none" && r.expectedGrantRevision === null))
  )
    return {
      action: r.action,
      email: r.email,
      expectedRoleKey: r.expectedRoleKey,
      expectedRoleRevision: r.expectedRoleRevision as number | null,
      expectedAssignmentRevision: r.expectedAssignmentRevision,
      sourceId: r.sourceId,
      sourceRevision: r.sourceRevision,
      expectedLevel: r.expectedLevel,
      expectedGrantRevision: r.expectedGrantRevision as string | null,
      level: r.level,
    };
  if (
    r.action === "disable" &&
    n === 5 &&
    validAccountInvitationEmail(r.email) &&
    key(r.expectedRoleKey) &&
    revision(r.expectedRoleRevision) &&
    revision(r.expectedAssignmentRevision)
  )
    return {
      action: r.action,
      email: r.email,
      expectedRoleKey: r.expectedRoleKey,
      expectedRoleRevision: r.expectedRoleRevision,
      expectedAssignmentRevision: r.expectedAssignmentRevision,
    };
  return null;
}
function admin(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const session = authenticatingWebSessionId(db, actor, digest, now);
  if (!session) return null;
  const row = db
    .prepare(
      "SELECT email_normalized AS email FROM user_accounts WHERE id=? AND is_active=1 AND role_key='administrator'",
    )
    .get(actor);
  if (typeof row?.email !== "string") return null;
  const owner = readOfflineAdminSnapshot(db, row.email),
    policy = readMfaPolicy(db);
  return owner?.userId === actor && policy ? { session, owner, policy } : null;
}
function definitions(db: DatabaseSync): CustomRoleAdminDefinition[] | null {
  const rows = db
    .prepare(
      "SELECT role_key AS key FROM custom_role_definitions ORDER BY role_key LIMIT 101",
    )
    .all();
  if (rows.length > 100) return null;
  const result: CustomRoleAdminDefinition[] = [];
  for (const row of rows) {
    const role = readCustomRoleDefinition(db, row.key);
    if (!role) return null;
    const count = db
      .prepare("SELECT count(*) AS n FROM user_accounts WHERE role_key=?")
      .get(role.key)?.n;
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0)
      return null;
    result.push({
      roleKey: role.key,
      revision: role.revision,
      permissions: role.permissions,
      inUse: count,
    });
  }
  return result;
}
export function readWebCustomRolesUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
) {
  if (
    !id(actor) ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    !time(now)
  )
    return null;
  try {
    return withArrConnectionRead(file, (db) =>
      admin(db, actor, digest, now) ? definitions(db) : null,
    );
  } catch {
    return null;
  }
}
type BoundSource = CustomRoleAdminSource & { activationId: string };
function sources(db: DatabaseSync, actor: string): BoundSource[] | null {
  const rows = db
    .prepare(
      `SELECT i.id,i.kind,i.name,c.activation_id AS activationId,c.base_url AS url,c.address,c.version,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,g.level,gr.revision AS grantRevision
    FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? JOIN custom_source_grant_revisions gr ON gr.user_id=g.user_id AND gr.instance_id=g.instance_id WHERE i.is_enabled=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) ORDER BY i.name COLLATE BINARY,i.id LIMIT 101`,
    )
    .all(actor);
  if (rows.length > 100) return null;
  const result: BoundSource[] = [];
  for (const row of rows) {
    if (
      !sourceId(row.id) ||
      (row.kind !== "sonarr" && row.kind !== "radarr") ||
      typeof row.name !== "string" ||
      row.name.length < 1 ||
      row.name.length > 120 ||
      typeof row.activationId !== "string" ||
      !/^[0-9a-f-]{36}$/u.test(row.activationId) ||
      typeof row.url !== "string" ||
      !grantRevision(row.grantRevision)
    )
      return null;
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          row.id,
          row.kind,
          row.name,
          row.activationId,
          row.url,
          row.address,
          row.version,
          row.envelope,
          row.activated,
          row.level,
          row.grantRevision,
        ]),
      )
      .digest("hex");
    result.push({
      id: row.id,
      kind: row.kind,
      name: row.name,
      revision,
      activationId: row.activationId,
      writeSupported: row.url.startsWith("https://"),
    });
  }
  return result;
}
function sourceGrant(
  db: DatabaseSync,
  actor: string,
  id: string,
): CustomRoleAdminSourceGrant | null {
  const row = db
    .prepare(
      `SELECT g.level,gr.revision FROM custom_source_grant_revisions gr LEFT JOIN arr_instance_grants g ON g.user_id=gr.user_id AND g.instance_id=gr.instance_id WHERE gr.user_id=? AND gr.instance_id=?`,
    )
    .get(actor, id);
  if (!row)
    return db
      .prepare(
        "SELECT 1 FROM arr_instance_grants WHERE user_id=? AND instance_id=?",
      )
      .get(actor, id)
      ? null
      : { sourceId: id, level: "none", revision: null };
  if (
    !grantRevision(row.revision) ||
    (row.level !== null && row.level !== "read" && row.level !== "write")
  )
    return null;
  return { sourceId: id, level: row.level ?? "none", revision: row.revision };
}
function target(db: DatabaseSync, c: CustomRoleAdminCommand, actor: string) {
  if (c.action === "create") {
    const count = db
      .prepare("SELECT count(*) AS n FROM custom_role_definitions")
      .get()?.n;
    return typeof count === "number" &&
      count < 100 &&
      !db.prepare("SELECT 1 FROM roles WHERE key=?").get(c.roleKey)
      ? { stamp: "absent", id: null }
      : null;
  }
  if (c.action === "update" || c.action === "delete") {
    const role = readCustomRoleDefinition(db, c.roleKey);
    if (!role || role.revision !== c.expectedRevision) return null;
    const users = db
      .prepare(
        "SELECT id FROM user_accounts WHERE role_key=? ORDER BY id LIMIT 1001",
      )
      .all(role.key);
    if (users.length > 1000 || (c.action === "delete" && users.length !== 0))
      return null;
    return { stamp: JSON.stringify([role, users]), id: null };
  }
  const row = db
    .prepare(
      "SELECT id FROM user_accounts WHERE email_normalized=? AND is_active=1",
    )
    .get(c.email);
  if (!id(row?.id) || row.id === actor) return null;
  const a = readAccountMfaState(db, row.id);
  if (
    !a ||
    a.role === "administrator" ||
    a.role !== c.expectedRoleKey ||
    a.roleRevision !== c.expectedRoleRevision ||
    a.assignmentRevision !== c.expectedAssignmentRevision
  )
    return null;
  let source: BoundSource | null = null;
  let grant: CustomRoleAdminSourceGrant | null = null;
  let native: CustomNativeApproval | null = null;
  if (c.action === "native-approval") {
    source = sources(db, actor)?.find((item) => item.id === c.sourceId) ?? null;
    grant = sourceGrant(db, row.id, c.sourceId);
    if (
      !source ||
      !source.writeSupported ||
      source.revision !== c.sourceRevision ||
      !grant ||
      grant.level !== "write" ||
      grant.revision !== c.expectedGrantRevision
    )
      return null;
    native = readCustomNativeApprovalTarget(db, {
      actorId: row.id,
      sourceId: c.sourceId,
      operation: c.operation,
      expectedRoleKey: c.expectedRoleKey,
      expectedRoleRevision: c.expectedRoleRevision,
      expectedAssignmentRevision: c.expectedAssignmentRevision,
    });
    if (
      !native ||
      native.writeEpoch !== c.expectedEpoch ||
      native.approvalRevision !== c.expectedApprovalRevision ||
      (c.enable && native.writeHeld)
    )
      return null;
  }
  if (c.action === "source-grant") {
    if (!key(a.role)) return null;
    source = sources(db, actor)?.find((item) => item.id === c.sourceId) ?? null;
    grant = sourceGrant(db, row.id, c.sourceId);
    if (
      !source ||
      !grant ||
      source.revision !== c.sourceRevision ||
      grant.level !== c.expectedLevel ||
      grant.revision !== c.expectedGrantRevision ||
      (c.level === "write" && (!source.writeSupported || !key(a.role)))
    )
      return null;
    if (key(a.role) && c.level !== "none") {
      const definition = readCustomRoleDefinition(db, a.role);
      if (
        !definition ||
        !definition.permissions.includes("library:read") ||
        (c.level === "write" &&
          !definition.permissions.some((p) =>
            [
              "media:add",
              "series:add",
              "series:monitor",
              "movie:monitor",
              "series:policy",
              "season:policy",
              "release:grab",
              "downloads:write",
              "automation:write",
            ].includes(p),
          ))
      )
        return null;
    }
  }
  let next = null;
  if (c.action === "assign") {
    next = key(c.roleKey) ? readCustomRoleDefinition(db, c.roleKey) : null;
    if (
      key(c.roleKey)
        ? !next || next.revision !== c.roleRevision
        : !db
            .prepare("SELECT 1 FROM roles WHERE key=? AND is_builtin=1")
            .get(c.roleKey)
    )
      return null;
  }
  return {
    id: row.id,
    source,
    grant,
    native,
    stamp: JSON.stringify([
      row.id,
      a.role,
      a.roleRevision,
      a.assignmentRevision,
      next,
      source,
      grant,
      native,
    ]),
  };
}
function audit(
  db: DatabaseSync,
  actor: string,
  action: string,
  roleKey: string,
  roleRevision: number | null,
  now: number,
  targetId: string | null = null,
  previousRoleKey: string | null = null,
) {
  db.prepare("DELETE FROM custom_role_admin_events WHERE observed_at_ms<?").run(
    now - 366 * 86400000,
  );
  db.exec(
    "DELETE FROM custom_role_admin_events WHERE id IN (SELECT id FROM custom_role_admin_events ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
  );
  db.prepare(
    "INSERT INTO custom_role_admin_events VALUES(?,?,?,?,?,?,?,?)",
  ).run(
    randomUUID(),
    actor,
    targetId,
    action,
    roleKey,
    previousRoleKey,
    roleRevision,
    now,
  );
}
export async function administerWebCustomRoleUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  rawCommand: unknown,
  password: unknown,
  code: unknown,
  confirmed: unknown,
  open: Open,
  signal: AbortSignal,
  clock = Date.now,
  monotonic = () => performance.now(),
): Promise<CustomRoleAdminResult | null> {
  const c = commandOf(rawCommand);
  if (
    !c ||
    !id(actor) ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    !isSupportedPassword(password) ||
    typeof code !== "string" ||
    !/^\d{6}$/u.test(code) ||
    confirmed !== true
  )
    return null;
  const started = monotonic();
  const fresh = () =>
    !signal.aborted &&
    Number.isFinite(started) &&
    started >= 0 &&
    monotonic() - started >= 0 &&
    monotonic() - started < 120000;
  if (!fresh()) return null;
  try {
    const initial = clock();
    if (!time(initial)) return null;
    const before = withArrConnectionRead(file, (db) => {
      const a = admin(db, actor, digest, initial),
        t = target(db, c, actor);
      return a && t ? { ...a, target: t } : null;
    });
    if (
      !(await verifyWebLoginPassword(password, before?.owner.hash)) ||
      !before ||
      !fresh()
    )
      return null;
    const seed = open(before.owner.envelope, {
      purpose: "totp",
      ownerId: actor,
      recordId: before.owner.factorId,
    });
    if (!seed) return null;
    let observed: number, step: bigint | null;
    try {
      observed = clock();
      if (
        !time(observed) ||
        observed < initial ||
        observed < before.owner.credentialUpdatedAt ||
        observed < before.owner.confirmedAt ||
        seed.length !== totpSecretBytes ||
        !fresh()
      )
        return null;
      step = matchTotpStep(seed, code, observed, BigInt(before.owner.lastStep));
      if (step === null) return null;
    } finally {
      seed.fill(0);
    }
    return withArrConnectionWrite(file, (db) => {
      const now = clock();
      if (!time(now) || now < observed || !fresh()) return null;
      const a = admin(db, actor, digest, now),
        t = target(db, c, actor);
      if (
        !a ||
        !t ||
        t.stamp !== before.target.stamp ||
        t.id !== before.target.id ||
        a.session !== before.session ||
        a.policy.revision !== before.policy.revision ||
        a.policy.mode !== before.policy.mode ||
        !matchesOfflineAdminSnapshot(before.owner, a.owner)
      )
        return null;
      if (
        !consumeAccountAdminActorWithinWriter(db, { owner: before.owner, step })
      )
        throw Error("ROLE_ADMIN_ROLLBACK");
      let result: CustomRoleAdminResult;
      if (c.action === "create") {
        const created = insertCustomRoleDefinitionWithinWriter(
          db,
          c.roleKey,
          c.permissions,
          now,
        );
        if (!created) throw Error("ROLE_ADMIN_ROLLBACK");
        audit(db, actor, "role-created", created.key, created.revision, now);
        result = { kind: "created" };
      } else if (c.action === "update") {
        const updated = updateCustomRoleDefinitionWithinWriter(
          db,
          c.roleKey,
          c.expectedRevision,
          c.permissions,
          now,
        );
        if (!updated) throw Error("ROLE_ADMIN_ROLLBACK");
        for (const row of db
          .prepare("SELECT id FROM user_accounts WHERE role_key=?")
          .all(c.roleKey)) {
          if (!id(row.id)) throw Error("ROLE_ADMIN_ROLLBACK");
          revokeAccountRoleAuthoritiesWithinWriter(db, row.id, now);
        }
        audit(db, actor, "role-updated", updated.key, updated.revision, now);
        result = { kind: "updated" };
      } else if (c.action === "delete") {
        if (
          db
            .prepare(
              "DELETE FROM custom_role_definitions WHERE role_key=? AND revision=?",
            )
            .run(c.roleKey, c.expectedRevision).changes !== 1 ||
          db
            .prepare("DELETE FROM roles WHERE key=? AND is_builtin=0")
            .run(c.roleKey).changes !== 1
        )
          throw Error("ROLE_ADMIN_ROLLBACK");
        audit(db, actor, "role-deleted", c.roleKey, c.expectedRevision, now);
        result = { kind: "deleted" };
      } else if (c.action === "native-approval") {
        if (!t.id || !("native" in t) || !t.native || !t.source)
          throw Error("ROLE_ADMIN_ROLLBACK");
        const changed = changeCustomNativeApprovalWithinWriter(
          db,
          t.native,
          c.enable,
          now,
        );
        if (!changed) throw Error("ROLE_ADMIN_ROLLBACK");
        db.prepare(
          "DELETE FROM custom_native_approval_events WHERE observed_at_ms<?",
        ).run(now - 366 * 86400000);
        db.exec(
          "DELETE FROM custom_native_approval_events WHERE id IN (SELECT id FROM custom_native_approval_events ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
        );
        db.prepare(
          "INSERT INTO custom_native_approval_events VALUES(?,?,?,?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          actor,
          t.id,
          c.expectedRoleKey,
          c.sourceId,
          t.source.activationId,
          c.operation,
          c.enable ? 1 : 0,
          now,
        );
        result = { kind: "native-approval-changed" };
      } else if (c.action === "source-grant") {
        if (!t.id || !("source" in t) || !t.source || !t.grant)
          throw Error("ROLE_ADMIN_ROLLBACK");
        revokeAccountSourceAuthoritiesWithinWriter(db, t.id, c.sourceId, now);
        const changed =
          c.expectedLevel === "none"
            ? db
                .prepare("INSERT INTO arr_instance_grants VALUES(?,?,?)")
                .run(t.id, c.sourceId, c.level)
            : c.level === "none"
              ? db
                  .prepare(
                    "DELETE FROM arr_instance_grants WHERE user_id=? AND instance_id=? AND level=?",
                  )
                  .run(t.id, c.sourceId, c.expectedLevel)
              : db
                  .prepare(
                    "UPDATE arr_instance_grants SET level=? WHERE user_id=? AND instance_id=? AND level=?",
                  )
                  .run(c.level, t.id, c.sourceId, c.expectedLevel);
        const nextGrant = sourceGrant(db, t.id, c.sourceId);
        if (
          changed.changes !== 1 ||
          !nextGrant ||
          nextGrant.level !== c.level ||
          nextGrant.revision === c.expectedGrantRevision
        )
          throw Error("ROLE_ADMIN_ROLLBACK");
        db.prepare(
          "DELETE FROM custom_source_grant_events WHERE observed_at_ms<?",
        ).run(now - 366 * 86400000);
        db.exec(
          "DELETE FROM custom_source_grant_events WHERE id IN (SELECT id FROM custom_source_grant_events ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
        );
        db.prepare(
          "INSERT INTO custom_source_grant_events VALUES(?,?,?,?,?,?,?,?,?)",
        ).run(
          randomUUID(),
          actor,
          t.id,
          c.expectedRoleKey,
          c.sourceId,
          t.source.activationId,
          c.expectedLevel,
          c.level,
          now,
        );
        result = { kind: "source-grant-changed" };
      } else {
        if (!t.id) throw Error("ROLE_ADMIN_ROLLBACK");
        // Never grant or remove administrator using this business-role route.
        // The existing dedicated administrator lifecycle remains authoritative.
        const changed =
          c.action === "assign"
            ? db
                .prepare(
                  "UPDATE user_accounts SET role_key=? WHERE id=? AND role_key=? AND is_active=1 AND role_key<>'administrator'",
                )
                .run(c.roleKey, t.id, c.expectedRoleKey)
            : db
                .prepare(
                  "UPDATE user_accounts SET is_active=0 WHERE id=? AND role_key=? AND is_active=1 AND role_key<>'administrator'",
                )
                .run(t.id, c.expectedRoleKey);
        if (changed.changes !== 1) throw Error("ROLE_ADMIN_ROLLBACK");
        revokeAccountRoleAuthoritiesWithinWriter(db, t.id, now);
        if (c.action === "disable") {
          db.prepare(
            "UPDATE account_passkey_credentials SET revoked_at_ms=MAX(?,created_at_ms,COALESCE(last_used_at_ms,created_at_ms)) WHERE user_id=? AND revoked_at_ms IS NULL",
          ).run(now, t.id);
          db.prepare("DELETE FROM account_recovery_codes WHERE user_id=?").run(
            t.id,
          );
          audit(
            db,
            actor,
            "custom-account-disabled",
            c.expectedRoleKey,
            c.expectedRoleRevision,
            now,
            t.id,
          );
          result = { kind: "disabled" };
        } else {
          audit(
            db,
            actor,
            "role-assigned",
            c.roleKey,
            c.roleRevision,
            now,
            t.id,
            c.expectedRoleKey,
          );
          result = { kind: "assigned" };
        }
      }
      if (!fresh()) throw Error("ROLE_ADMIN_ROLLBACK");
      return result;
    });
  } catch {
    return null;
  }
}

/** One bounded admin-only view of definitions and assignable active accounts.
 * Built-in administrators never appear as business-role targets. */
export function readWebRoleAdministrationSnapshotUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  page: number,
  now = Date.now(),
) {
  if (
    !id(actor) ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    !time(now) ||
    !Number.isInteger(page) ||
    page < 1 ||
    page > 9999
  )
    return null;
  try {
    return withArrConnectionRead(file, (db) => {
      if (!admin(db, actor, digest, now)) return null;
      const items = definitions(db),
        catalog = sources(db, actor);
      if (!items || !catalog) return null;
      const total = db
        .prepare(
          "SELECT count(*) AS n FROM user_accounts WHERE is_active=1 AND role_key<>'administrator'",
        )
        .get()?.n;
      if (
        typeof total !== "number" ||
        !Number.isSafeInteger(total) ||
        total < 0
      )
        return null;
      const rows = db
        .prepare(
          "SELECT id,email_normalized AS email FROM user_accounts WHERE is_active=1 AND role_key<>'administrator' ORDER BY email_normalized COLLATE BINARY LIMIT 50 OFFSET ?",
        )
        .all((page - 1) * 50);
      const targets: import("./web-custom-role-admin-contract.mjs").CustomRoleAdminTarget[] =
        [];
      for (const row of rows) {
        if (!id(row.id) || !validAccountInvitationEmail(row.email)) return null;
        const state = readAccountMfaState(db, row.id);
        if (!state || !delegatedRole(state.role, state.roleRevision))
          return null;
        const grants: CustomRoleAdminSourceGrant[] = [],
          nativeApprovals: CustomRoleAdminNativeApproval[] = [];
        for (const source of catalog) {
          const grant = sourceGrant(db, row.id, source.id);
          if (!grant) return null;
          grants.push(grant);
          if (
            grant.level === "write" &&
            key(state.role) &&
            state.roleRevision !== null
          )
            for (const operation of customNativeOperations) {
              const native = readCustomNativeApprovalTarget(db, {
                actorId: row.id,
                sourceId: source.id,
                operation,
                expectedRoleKey: state.role,
                expectedRoleRevision: state.roleRevision,
                expectedAssignmentRevision: state.assignmentRevision,
              });
              if (native)
                nativeApprovals.push({
                  sourceId: source.id,
                  operation,
                  epoch: native.writeEpoch,
                  revision: native.approvalRevision,
                  writeHeld: native.writeHeld,
                  valid: native.approvalValid,
                });
            }
        }
        targets.push({
          grants,
          nativeApprovals,
          email: row.email,
          roleKey: state.role,
          roleRevision: state.roleRevision,
          assignmentRevision: state.assignmentRevision,
        });
      }
      return {
        items,
        targets,
        sources: catalog.map(
          ({ id, kind, name, revision, writeSupported }) => ({
            id,
            kind,
            name,
            revision,
            writeSupported,
          }),
        ),
        page,
        total,
      };
    });
  } catch {
    return null;
  }
}
