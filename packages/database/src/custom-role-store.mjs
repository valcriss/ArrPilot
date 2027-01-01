import { validateCustomBusinessRole } from "@arrpilot/security";
const validRevision = (value) =>
  Number.isInteger(value) && value >= 1 && value <= 2147483647;
const validTime = (value) => Number.isSafeInteger(value) && value > 0;

// Internal snapshot helper, not a role assignment or authentication decision.
// A malformed or noncanonical persisted definition is denied, not normalized.
export function readCustomRoleDefinition(db, key) {
  if (typeof key !== "string" || key.length > 55) return null;
  const row = db
    .prepare(
      "SELECT d.role_key AS key,d.revision,d.permissions_json AS permissions,d.updated_at_ms AS updatedAtMs FROM custom_role_definitions d JOIN roles r ON r.key=d.role_key AND r.is_builtin=0 WHERE d.role_key=?",
    )
    .get(key);
  if (
    !row ||
    row.key !== key ||
    !validRevision(row.revision) ||
    !validTime(row.updatedAtMs) ||
    typeof row.permissions !== "string" ||
    row.permissions.length > 2048
  )
    return null;
  let parsed;
  try {
    parsed = JSON.parse(row.permissions);
  } catch {
    return null;
  }
  const validated = validateCustomBusinessRole(row.key, parsed);
  if (!validated || JSON.stringify(validated.permissions) !== row.permissions)
    return null;
  return Object.freeze({
    ...validated,
    isBuiltin: false,
    revision: row.revision,
    updatedAtMs: row.updatedAtMs,
  });
}

// These functions require an existing writer owned by the caller. The caller
// must establish live administrator proof, audit and transaction boundaries.
// No consumption or role assignment is possible through these helpers.
export function insertCustomRoleDefinitionWithinWriter(
  db,
  key,
  permissions,
  now,
) {
  const definition = validateCustomBusinessRole(key, permissions);
  if (
    !definition ||
    !validTime(now) ||
    db.prepare("SELECT 1 FROM roles WHERE key=?").get(key)
  )
    return null;
  db.prepare("INSERT INTO roles(key,is_builtin) VALUES(?,0)").run(key);
  db.prepare("INSERT INTO custom_role_definitions VALUES(?,1,?,?)").run(
    key,
    JSON.stringify(definition.permissions),
    now,
  );
  return readCustomRoleDefinition(db, key);
}

export function updateCustomRoleDefinitionWithinWriter(
  db,
  key,
  expectedRevision,
  permissions,
  now,
) {
  const definition = validateCustomBusinessRole(key, permissions);
  const old = readCustomRoleDefinition(db, key);
  if (
    !definition ||
    !old ||
    !validRevision(expectedRevision) ||
    old.revision !== expectedRevision ||
    expectedRevision === 2147483647 ||
    !validTime(now) ||
    now < old.updatedAtMs
  )
    return null;
  const serialized = JSON.stringify(definition.permissions);
  if (serialized === JSON.stringify(old.permissions)) return null;
  const result = db
    .prepare(
      "UPDATE custom_role_definitions SET revision=revision+1,permissions_json=?,updated_at_ms=? WHERE role_key=? AND revision=?",
    )
    .run(serialized, now, key, expectedRevision);
  return result.changes === 1 ? readCustomRoleDefinition(db, key) : null;
}

// Resolve the exact role identity from trusted database fields. Built-in roles
// never acquire a custom revision; malformed custom definitions never become
// a built-in fallback. Usable for both SQLite and Prisma snapshots.
export function storedRoleIdentity(
  key,
  builtin,
  revision,
  permissionsJson,
  updatedAtMs,
) {
  if (
    (builtin === true || builtin === 1) &&
    ["administrator", "user", "observer"].includes(key) &&
    revision === null &&
    permissionsJson === null &&
    updatedAtMs === null
  )
    return Object.freeze({ roleKey: key, roleRevision: null });
  const time =
    typeof updatedAtMs === "bigint" &&
    updatedAtMs <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(updatedAtMs)
      : updatedAtMs;
  if (
    (builtin !== false && builtin !== 0) ||
    !validRevision(revision) ||
    !validTime(time) ||
    typeof permissionsJson !== "string" ||
    permissionsJson.length > 2048
  )
    return null;
  let parsed;
  try {
    parsed = JSON.parse(permissionsJson);
  } catch {
    return null;
  }
  const definition = validateCustomBusinessRole(key, parsed);
  return definition &&
    JSON.stringify(definition.permissions) === permissionsJson
    ? Object.freeze({ roleKey: key, roleRevision: revision })
    : null;
}
