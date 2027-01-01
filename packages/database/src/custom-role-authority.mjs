import { customBusinessOperationAllowed } from "@arrpilot/security";
import { readCustomRoleDefinition } from "./custom-role-store.mjs";

// Call within a verified SQLite snapshot/writer. The caller has already
// authenticated actorId and obtained exact role key/revision evidence from
// the live session, scheduled authority, or verified MCP token and grant.
// Source visibility and operation authority never come from request claims.
// Returning evidence does not authorize dispatch outside the current snapshot:
// re-evaluate after any await, and bind the returned revision and activation.
export function readCustomSourceAuthority(db, input) {
  const {
    actorId,
    sourceId,
    permission,
    channel,
    scopes,
    grantSourceIds,
    expectedRoleKey,
    expectedRoleRevision,
    expectedAssignmentRevision,
  } = input ?? {};
  if (
    typeof actorId !== "string" ||
    actorId.length < 1 ||
    actorId.length > 128 ||
    typeof sourceId !== "string" ||
    !/^[a-z][a-z0-9-]{0,63}$/u.test(sourceId)
  )
    return null;
  if (
    channel === "mcp" &&
    (!Array.isArray(grantSourceIds) || !grantSourceIds.includes(sourceId))
  )
    return null;
  const row = db
    .prepare(
      `SELECT u.role_key AS roleKey,ar.revision AS assignmentRevision,g.level,gr.revision AS grantRevision,i.kind,c.activation_id AS activationId
     FROM user_accounts u
     JOIN roles r ON r.key=u.role_key AND r.is_builtin=0
     JOIN account_role_assignment_revisions ar ON ar.user_id=u.id
     JOIN arr_instance_grants g ON g.user_id=u.id
     JOIN custom_source_grant_revisions gr ON gr.user_id=g.user_id AND gr.instance_id=g.instance_id
     JOIN arr_instances i ON i.id=g.instance_id AND i.is_enabled=1
     LEFT JOIN arr_instance_connections c ON c.instance_id=i.id
     WHERE u.id=? AND u.is_active=1 AND i.id=?
       AND i.kind IN ('radarr','sonarr') AND g.level IN ('read','write')
       AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
    )
    .get(actorId, sourceId);
  if (
    !row ||
    (row.kind !== "radarr" && row.kind !== "sonarr") ||
    typeof row.grantRevision !== "string" ||
    !/^[0-9a-f]{32}$/u.test(row.grantRevision)
  )
    return null;
  const role = readCustomRoleDefinition(db, row.roleKey);
  if (
    !role ||
    role.key !== expectedRoleKey ||
    role.revision !== expectedRoleRevision ||
    !Number.isInteger(expectedAssignmentRevision) ||
    row.assignmentRevision !== expectedAssignmentRevision ||
    !customBusinessOperationAllowed({
      role,
      permission,
      active: true,
      instanceLevel: row.level,
      channel,
      scopes,
    })
  )
    return null;
  // A connected source operation must separately require this exact
  // activation and the operation-specific epoch/native support.
  return Object.freeze({
    actorId,
    sourceId,
    roleKey: role.key,
    roleRevision: role.revision,
    assignmentRevision: row.assignmentRevision,
    instanceLevel: row.level,
    grantRevision: row.grantRevision,
    kind: row.kind,
    activationId: row.activationId,
  });
}

/** Return only library source IDs for a validated live custom role. This is
 * an identity/scope snapshot used by authenticated higher-level callers,
 * never an authorization to connect or return another operation's data. */
export function readCustomLibrarySourceIds(db, actorId) {
  const identity = db
    .prepare(
      "SELECT u.role_key AS roleKey,ar.revision AS assignmentRevision FROM user_accounts u JOIN roles r ON r.key=u.role_key AND r.is_builtin=0 JOIN account_role_assignment_revisions ar ON ar.user_id=u.id WHERE u.id=? AND u.is_active=1",
    )
    .get(actorId);
  if (!identity) return null;
  const role = readCustomRoleDefinition(db, identity.roleKey);
  if (!role || !role.permissions.includes("library:read")) return null;
  const ids = db
    .prepare(
      `SELECT i.id FROM arr_instance_grants g JOIN arr_instances i ON i.id=g.instance_id
     WHERE g.user_id=? AND i.is_enabled=1 AND g.level IN ('read','write')
       AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
     ORDER BY i.id`,
    )
    .all(actorId);
  return Object.freeze(
    ids.flatMap(({ id }) =>
      readCustomSourceAuthority(db, {
        actorId,
        sourceId: id,
        permission: "library:read",
        channel: "web",
        expectedRoleKey: role.key,
        expectedRoleRevision: role.revision,
        expectedAssignmentRevision: identity.assignmentRevision,
      })
        ? [id]
        : [],
    ),
  );
}

/** Internal read-only projection guard for stored observations. The caller
 * already resolved the user session/grant; re-evaluate every permission in
 * the same SQLite snapshot as the stored data. Never use for native dispatch,
 * writes, scheduling or an unverified caller. */
export function readCurrentCustomObservationAuthority(
  db,
  actorId,
  sourceId,
  permissions,
) {
  const identity = db
    .prepare(
      "SELECT u.role_key AS roleKey,ar.revision AS assignmentRevision FROM user_accounts u JOIN roles r ON r.key=u.role_key AND r.is_builtin=0 JOIN account_role_assignment_revisions ar ON ar.user_id=u.id WHERE u.id=? AND u.is_active=1",
    )
    .get(actorId);
  if (
    !identity ||
    !Array.isArray(permissions) ||
    permissions.length < 1 ||
    permissions.length > 32
  )
    return null;
  const role = readCustomRoleDefinition(db, identity.roleKey);
  if (!role) return null;
  let result = null;
  for (const permission of permissions) {
    const checked = readCustomSourceAuthority(db, {
      actorId,
      sourceId,
      permission,
      channel: "web",
      expectedRoleKey: role.key,
      expectedRoleRevision: role.revision,
      expectedAssignmentRevision: identity.assignmentRevision,
    });
    if (!checked || (result && result.activationId !== checked.activationId))
      return null;
    result = checked;
  }
  return result;
}
