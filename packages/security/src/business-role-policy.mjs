// Canonical business permissions for AUTH-002/003. Installation authority is
// deliberately absent. Callers must supply the live persisted role definition,
// not a role or permissions from the request, and enforce existing operation
// prerequisites (fresh proofs, activation epoch, native capability, etc.).
import { productionOAuthReadScopes } from "./production-oauth-read-scopes.mjs";

export const businessPermissions = Object.freeze([
  ...productionOAuthReadScopes,
  "preferences:write",
  "media:add",
  "series:add",
  "series:monitor",
  "movie:monitor",
  "series:policy",
  "season:policy",
  "release:grab",
  "downloads:write",
  "automation:write",
]);

const catalog = new Set(businessPermissions);
const builtins = new Set(["administrator", "user", "observer"]);
const customKey = /^custom:[a-z0-9][a-z0-9-]{0,47}$/u;
const writeOnSource = new Set([
  "media:add",
  "series:add",
  "series:monitor",
  "movie:monitor",
  "series:policy",
  "season:policy",
  "release:grab",
  "downloads:write",
  "automation:write",
]);

// Extra dependencies do not grant rights on their own. The current OAuth
// resource always requires library:read, and the same dependency is required
// for source-related Web operations and personal media references.
export function requiredBusinessPermissions(permission) {
  if (!catalog.has(permission)) return null;
  switch (permission) {
    case "library:read":
      return Object.freeze(["library:read"]);
    case "media:add":
    case "series:add":
      return Object.freeze(["library:read", "media:search", permission]);
    case "release:grab":
      return Object.freeze(["library:read", "releases:search", permission]);
    case "downloads:write":
      return Object.freeze([
        "library:read",
        "preferences:read",
        "releases:search",
        permission,
      ]);
    case "preferences:write":
      return Object.freeze(["library:read", "preferences:read", permission]);
    default:
      return Object.freeze(["library:read", permission]);
  }
}

// A custom definition must be an explicit, canonical set; malformed,
// duplicate, unknown or incomplete definitions are never silently repaired.
export function validateCustomBusinessRole(key, permissions) {
  if (
    typeof key !== "string" ||
    !customKey.test(key) ||
    !Array.isArray(permissions) ||
    permissions.length > businessPermissions.length ||
    permissions.some((permission) => !catalog.has(permission)) ||
    new Set(permissions).size !== permissions.length
  )
    return null;
  const set = new Set(permissions);
  if (
    !permissions.every((permission) =>
      requiredBusinessPermissions(permission).every((required) =>
        set.has(required),
      ),
    )
  )
    return null;
  return Object.freeze({
    key,
    permissions: Object.freeze(
      businessPermissions.filter((permission) => set.has(permission)),
    ),
  });
}

// Authentication is distinct from installation administration. A custom type
// cannot be a built-in even if a corrupt row uses a reserved key.
export function isBuiltinInstallationAdministrator(role) {
  return role?.isBuiltin === true && role.key === "administrator";
}

export function isKnownBuiltinBusinessRole(role) {
  return role?.isBuiltin === true && builtins.has(role.key);
}

// Deliberately limited to custom roles until each incumbent built-in path is
// mapped and proven unchanged. Unknown, unvalidated, inactive accounts fail
// closed. A role permission never replaces an instance grant or OAuth scope.
export function customBusinessOperationAllowed({
  role,
  permission,
  active,
  instanceLevel,
  channel,
  scopes,
}) {
  if (
    role?.isBuiltin !== false ||
    active !== true ||
    (channel !== "web" && channel !== "mcp" && channel !== "scheduled")
  )
    return false;
  const definition = validateCustomBusinessRole(role.key, role.permissions);
  const required = requiredBusinessPermissions(permission);
  if (
    !definition ||
    !required ||
    !required.every((item) => definition.permissions.includes(item))
  )
    return false;
  if (
    channel === "scheduled" &&
    (!definition.permissions.includes("automation:write") ||
      instanceLevel !== "write")
  )
    return false;
  if (instanceLevel !== "read" && instanceLevel !== "write") return false;
  if (writeOnSource.has(permission) && instanceLevel !== "write") return false;
  if (channel === "mcp") {
    // The local narrowly consented grab grant does not contain releases:search.
    // The role still needs that business permission; OAuth must contain the
    // specific scopes declared for the operation. Exact grant-type validation
    // remains the responsibility of the existing OAuth admission path.
    if (permission === "automation:write") return false;
    const oauthRequired =
      permission === "release:grab"
        ? ["library:read", "release:grab"]
        : required;
    if (
      !Array.isArray(scopes) ||
      !oauthRequired.every((item) => scopes.includes(item))
    )
      return false;
  }
  return true;
}
