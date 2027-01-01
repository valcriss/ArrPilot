import { createHash, timingSafeEqual } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  readAccountMfaState,
  readLiveSessionAssurance,
  readLiveGrantAssurance,
} from "./mfa-policy-store.mjs";
import { readCustomRoleDefinition } from "./custom-role-store.mjs";
import { withArrConnectionRead } from "./arr-active-connection.js";

import {
  readCustomSourceAuthority,
  type CustomSourceAuthority,
} from "./custom-role-authority.mjs";
import {
  productionOAuthReadScopeSubset,
  type BusinessPermission,
} from "@arrpilot/security";
import type {
  WebBusinessRoleProof,
  CustomSourceReadAuthorization,
} from "./web-business-role-contract.mjs";
export type {
  WebBusinessRoleProof,
  CustomWebSourceReadAuthorization,
} from "./web-business-role-contract.mjs";
/** Exact authenticated Web-role snapshot. Not a source grant. This helper
 * never admits a role definition on the basis of request-supplied identity. */
export function readWebBusinessRoleProof(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
): WebBusinessRoleProof | null {
  if (
    typeof actor !== "string" ||
    actor.length < 1 ||
    actor.length > 128 ||
    !(digest instanceof Uint8Array) ||
    digest.byteLength !== 32 ||
    !Number.isSafeInteger(now) ||
    now < 1
  )
    return null;
  const session = db
    .prepare(
      "SELECT id FROM web_sessions WHERE user_id=? AND token_digest=? AND revoked_at_ms IS NULL",
    )
    .get(actor, digest);
  if (
    typeof session?.id !== "string" ||
    !readLiveSessionAssurance(db, session.id, actor, now)
  )
    return null;
  const account = readAccountMfaState(db, actor);
  if (!account) return null;
  if (account.roleRevision === null) {
    const roleKey = account.role;
    return roleKey === "administrator" ||
      roleKey === "user" ||
      roleKey === "observer"
      ? { kind: "builtin", roleKey }
      : null;
  }
  const definition = readCustomRoleDefinition(db, account.role);
  if (!definition || definition.revision !== account.roleRevision) return null;
  return Object.freeze({
    kind: "custom",
    roleKey: definition.key,
    roleRevision: definition.revision,
    assignmentRevision: account.assignmentRevision,
    permissions: definition.permissions,
  });
}
export function readWebBusinessRoleProofUnderLease(
  file: string,
  actor: string,
  digest: Uint8Array,
  now = Date.now(),
) {
  try {
    return withArrConnectionRead(file, (db) =>
      readWebBusinessRoleProof(db, actor, digest, now),
    );
  } catch {
    return null;
  }
}

/** Shared DB-snapshot verifier for native reads and local owner data. Both
 * the classified operation proof and the persisted role/source grant must
 * contain the permission; OAuth additionally needs exact live source/scope. */
export function readCustomSourceProofUnderSnapshot(
  db: DatabaseSync,
  actor: string,
  sourceId: string,
  customRead: CustomSourceReadAuthorization,
  required: readonly BusinessPermission[] = [],
  now = Date.now(),
) {
  if (
    !customRead ||
    !Array.isArray(customRead.permissions) ||
    customRead.permissions.length < 1 ||
    customRead.permissions.length > 8 ||
    new Set(customRead.permissions).size !== customRead.permissions.length ||
    !required.every((p) => customRead.permissions.includes(p))
  )
    return null;
  let proof: WebBusinessRoleProof | null;
  let grantSources: readonly string[] | undefined,
    scopes: readonly unknown[] | undefined;
  const isMcp = "channel" in customRead && customRead.channel === "mcp";
  if (isMcp) {
    if (
      !/^[a-f0-9]{64}$/u.test(customRead.grantDigest) ||
      !Array.isArray(customRead.scopes) ||
      !readLiveGrantAssurance(db, customRead.grantDigest, actor, now)
    )
      return null;
    const state = readAccountMfaState(db, actor),
      definition = state && readCustomRoleDefinition(db, state.role);
    if (!state || !definition || state.roleRevision !== definition.revision)
      return null;
    proof = {
      kind: "custom",
      roleKey: definition.key,
      roleRevision: definition.revision,
      assignmentRevision: state.assignmentRevision,
      permissions: definition.permissions,
    };
    grantSources = db
      .prepare(
        "SELECT source_id AS id FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? ORDER BY source_id",
      )
      .all(customRead.grantDigest, actor)
      .flatMap((s) => (typeof s.id === "string" ? [s.id] : []));
    const scopeRow = db
      .prepare(
        "SELECT g.scope,s.scope_set AS scopeSet FROM oauth_production_read_grants g LEFT JOIN oauth_prod_scope_sets s ON s.grant_digest=g.grant_digest WHERE g.grant_digest=? AND g.user_id=? AND g.revoked=0",
      )
      .get(customRead.grantDigest, actor);
    if (
      !scopeRow ||
      typeof scopeRow.scope !== "string" ||
      !productionOAuthReadScopeSubset(
        customRead.scopes.join(" "),
        scopeRow.scopeSet ?? scopeRow.scope,
      )
    )
      return null;
    scopes = customRead.scopes;
  } else if ("sessionDigest" in customRead) {
    proof = readWebBusinessRoleProof(db, actor, customRead.sessionDigest, now);
  } else return null;
  if (
    proof?.kind !== "custom" ||
    proof.roleKey !== customRead.roleKey ||
    proof.roleRevision !== customRead.roleRevision ||
    proof.assignmentRevision !== customRead.assignmentRevision
  )
    return null;
  let result: CustomSourceAuthority | null = null;
  for (const permission of customRead.permissions) {
    const auth = readCustomSourceAuthority(db, {
      actorId: actor,
      sourceId,
      permission,
      channel: isMcp ? "mcp" : "web",
      expectedRoleKey: proof.roleKey,
      expectedRoleRevision: proof.roleRevision,
      expectedAssignmentRevision: proof.assignmentRevision,
      scopes,
      grantSourceIds: grantSources,
    });
    if (
      !auth ||
      (result &&
        (auth.grantRevision !== result.grantRevision ||
          auth.activationId !== result.activationId))
    )
      return null;
    result = auth;
  }
  if (!result) return null;
  return Object.freeze({
    authority: result,
    channel: isMcp ? ("mcp" as const) : ("web" as const),
    permissions: proof.permissions,
    stampSuffix: Object.freeze([
      proof.roleKey,
      proof.roleRevision,
      proof.assignmentRevision,
      result.grantRevision,
    ]),
  });
}

/** Personal data is never a native mutation. A custom role still needs an
 * exact live source and preferences permission; Web writes require the
 * authenticated same session proof. Production OAuth is read-only. Keep the
 * pin-only revision separate from the authorization stamp so unchanged
 * personal choices survive a role revision but never a changed activation. */
export function readPreferenceSourceBinding(
  db: DatabaseSync,
  actor: string,
  source: string,
  revision: string,
  saving: boolean,
  customRead: CustomSourceReadAuthorization | undefined,
  sessionDigest: Uint8Array | undefined,
  oauthWrite: boolean,
  now: number,
) {
  const row = db
    .prepare(
      `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,r.key AS role,r.is_builtin AS builtin FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key WHERE i.id=? AND i.is_enabled=1 AND u.id=? AND u.is_active=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
    )
    .get(source, actor);
  if (!row || (row.kind !== "radarr" && row.kind !== "sonarr")) return null;
  let suffix: readonly unknown[] = [],
    canEdit: boolean;
  if (row.builtin === 1) {
    if (
      customRead ||
      !["administrator", "user", "observer"].includes(String(row.role))
    )
      return null;
    canEdit = row.role !== "observer";
  } else if (row.builtin === 0 && customRead) {
    const proof = readCustomSourceProofUnderSnapshot(
      db,
      actor,
      source,
      customRead,
      [saving ? "preferences:write" : "preferences:read"],
      now,
    );
    if (!proof || proof.authority.activationId !== row.activationId)
      return null;
    if (
      saving &&
      (oauthWrite ||
        proof.channel !== "web" ||
        !(sessionDigest instanceof Uint8Array) ||
        !("sessionDigest" in customRead) ||
        sessionDigest.length !== 32 ||
        !timingSafeEqual(sessionDigest, customRead.sessionDigest))
    )
      return null;
    canEdit =
      proof.channel === "web" &&
      proof.permissions.includes("preferences:write");
    suffix = proof.stampSuffix;
  } else return null;
  const data = [
    source,
    row.kind,
    row.baseUrl,
    row.envelope,
    row.address,
    String(row.activated),
    row.version,
    row.activationId,
  ];
  const baseRevision = createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex"),
    stamp = createHash("sha256")
      .update(JSON.stringify([...data, ...suffix]))
      .digest("hex");
  return stamp === revision
    ? { kind: row.kind, canEdit, baseRevision, custom: row.builtin === 0 }
    : null;
}
