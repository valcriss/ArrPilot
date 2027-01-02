import { Buffer } from "node:buffer";
import { readCustomRoleDefinition } from "./custom-role-store.mjs";
import { readCurrentCustomObservationAuthority } from "./custom-role-authority.mjs";
import {
  parseProductionOAuthGrantScopes,
  parseProductionOAuthGlobalSupervisionScopes,
  parseProductionOAuthMcpStatisticsScopes,
  requiredBusinessPermissions,
} from "@arrpilot/security";
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { isIP } from "node:net";
import { URL } from "node:url";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import {
  readLiveSessionAssurance,
  readAccountMfaState,
  insertGrantAssuranceWithinWriter,
  readLiveGrantAssurance,
} from "./mfa-policy-store.mjs";

const day = 86400000;
export const productionOAuthGrantLifetimeMs = 90 * day;
const maxClock = 253370764800000;
const maxRecords = 4096;
const maxSources = 2;
const unavailable = () => new Error("Production OAuth grant unavailable");
const identifier = (value) =>
  typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/u.test(value);
const sourceId = (value) =>
  typeof value === "string" &&
  /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(value);
const reference = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
const nativeEpoch = (value) =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(
    value,
  );
/** Internal exact child descriptor. The trusted group engine supplies this
 * after checking its full ordered plan. It is not a user-provided grant. */
function captureNativeGroupChild(value) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== 3 ||
    !["batchRef", "planDigest", "childId"].every((key) =>
      Object.hasOwn(value, key),
    ) ||
    !nativeEpoch(value.batchRef) ||
    !reference(value.planDigest) ||
    !nativeEpoch(value.childId) ||
    value.batchRef === value.childId
  )
    return null;
  return Object.freeze({
    batchRef: value.batchRef,
    planDigest: value.planDigest,
    childId: value.childId,
  });
}
const monitoringOperation = (value) =>
  value === "movie-monitoring" || value === "episode-monitoring";
const nativeMonitoringCredentials = new WeakMap();
function nativeMonitoringCredential(value) {
  return value && typeof value === "object"
    ? (nativeMonitoringCredentials.get(value) ?? null)
    : null;
}
export function isProductionNativeMonitoringAuthority(value) {
  return nativeMonitoringCredential(value) !== null;
}
export function productionNativeMonitoringGroupBinding(value) {
  return nativeMonitoringCredential(value)?.group ?? null;
}
export function isProductionNativeMonitoringGroupAuthority(value) {
  return productionNativeMonitoringGroupBinding(value) !== null;
}
export function productionNativeMonitoringStamp(value) {
  return nativeMonitoringCredential(value)?.stamp ?? null;
}
export function checkProductionNativeMonitoringAuthority(
  value,
  db,
  exact,
  now,
) {
  return nativeMonitoringCredential(value)?.check(db, exact, now) === true;
}
export function nativeMonitoringLedgerAttribution(value, exact, intentId) {
  return (
    nativeMonitoringCredential(value)?.attribution(exact, intentId) ?? null
  );
}

// A mode is not a singleton or generic group. Capture an exact read-only
// review principal, or one deterministic child/receipt of a reviewed plan.
// The child plan hash is checked against the ledger's canonical immutable
// decision before reservation, claim or native dispatch.
const modeNumber = (v) => Number.isSafeInteger(v) && v > 0 && v <= 2147483647;
function modeChildId(reviewId, planDigest, step) {
  const bytes = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-sonarr-mode-child-v1",
        reviewId,
        planDigest,
        step - 1,
      ]),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const h = bytes.toString("hex");
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20)
  );
}
function captureNativeEpisodeModeContext(v) {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    !modeNumber(v.seriesId) ||
    !modeNumber(v.tvdbId)
  )
    return null;
  const common = ["stage", "seriesId", "tvdbId"];
  if (v.stage === "review") {
    return Object.keys(v).length === common.length &&
      common.every((k) => Object.hasOwn(v, k))
      ? Object.freeze({
          stage: "review",
          seriesId: v.seriesId,
          tvdbId: v.tvdbId,
        })
      : null;
  }
  if (v.stage !== "child" && v.stage !== "receipt") return null;
  const keys = [
    ...common,
    "reviewId",
    "planDigest",
    "step",
    "childId",
    ...(v.stage === "child" ? ["planHash"] : []),
  ];
  if (
    Object.keys(v).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(v, k)) ||
    !nativeEpoch(v.reviewId) ||
    !reference(v.planDigest) ||
    ![1, 2].includes(v.step) ||
    !nativeEpoch(v.childId) ||
    v.childId !== modeChildId(v.reviewId, v.planDigest, v.step) ||
    (v.stage === "child" && !reference(v.planHash))
  )
    return null;
  return Object.freeze({
    stage: v.stage,
    seriesId: v.seriesId,
    tvdbId: v.tvdbId,
    reviewId: v.reviewId,
    planDigest: v.planDigest,
    step: v.step,
    childId: v.childId,
    ...(v.stage === "child" ? { planHash: v.planHash } : {}),
  });
}
const nativeEpisodeModeCredentials = new WeakMap();
function nativeEpisodeModeCredential(value) {
  return value && typeof value === "object"
    ? (nativeEpisodeModeCredentials.get(value) ?? null)
    : null;
}
export function isProductionNativeEpisodeModeAuthority(value) {
  return nativeEpisodeModeCredential(value) !== null;
}
export function productionNativeEpisodeModeContext(value) {
  return nativeEpisodeModeCredential(value)?.context ?? null;
}
export function productionNativeEpisodeModePlanStamp(value) {
  return nativeEpisodeModeCredential(value)?.planStamp ?? null;
}
export function productionNativeEpisodeModeStamp(value) {
  return nativeEpisodeModeCredential(value)?.stamp ?? null;
}
export function checkProductionNativeEpisodeModeAuthority(
  value,
  db,
  exact,
  now,
) {
  return nativeEpisodeModeCredential(value)?.check(db, exact, now) === true;
}
export function nativeEpisodeModeLedgerAttribution(value, exact, entry) {
  return nativeEpisodeModeCredential(value)?.attribution(exact, entry) ?? null;
}
const additionOperation = (value) =>
  value === "movie-addition" || value === "series-addition";
const additionScope = (operation) =>
  operation === "movie-addition"
    ? "media:add"
    : operation === "series-addition"
      ? "series:add"
      : null;
const additionBulkScope = (operation) =>
  operation === "movie-addition"
    ? "media:bulk"
    : operation === "series-addition"
      ? "series:bulk"
      : null;
const includesAddition = (scopes) =>
  scopes.includes("media:add") || scopes.includes("series:add");
const nativeAdditionCredentials = new WeakMap();
function nativeAdditionCredential(value) {
  return value && typeof value === "object"
    ? (nativeAdditionCredentials.get(value) ?? null)
    : null;
}
export function isProductionNativeAdditionAuthority(value) {
  return nativeAdditionCredential(value) !== null;
}
export function productionNativeAdditionGroupBinding(value) {
  return nativeAdditionCredential(value)?.group ?? null;
}
export function isProductionNativeAdditionGroupAuthority(value) {
  return productionNativeAdditionGroupBinding(value) !== null;
}
export function productionNativeAdditionStamp(value) {
  return nativeAdditionCredential(value)?.stamp ?? null;
}
export function checkProductionNativeAdditionAuthority(value, db, exact, now) {
  return nativeAdditionCredential(value)?.check(db, exact, now) === true;
}
export function nativeAdditionLedgerAttribution(value, exact, intentId) {
  return nativeAdditionCredential(value)?.attribution(exact, intentId) ?? null;
}
const policyOperation = (value) =>
  value === "series-policy" || value === "season-policy";
const policyScope = (operation) =>
  operation === "series-policy"
    ? "series:policy"
    : operation === "season-policy"
      ? "season:policy"
      : null;
const policyOperations = (scopes) =>
  ["series-policy", "season-policy"].filter((op) =>
    scopes.includes(policyScope(op)),
  );
const includesPolicy = (scopes) => policyOperations(scopes).length > 0;
const nativePolicyCredentials = new WeakMap();
function nativePolicyCredential(value) {
  return value && typeof value === "object"
    ? (nativePolicyCredentials.get(value) ?? null)
    : null;
}
export function isProductionNativePolicyAuthority(value) {
  return nativePolicyCredential(value) !== null;
}
export function productionNativePolicyStamp(value) {
  return nativePolicyCredential(value)?.stamp ?? null;
}
export function checkProductionNativePolicyAuthority(value, db, exact, now) {
  return nativePolicyCredential(value)?.check(db, exact, now) === true;
}
export function nativePolicyLedgerAttribution(value, exact, intentId) {
  return nativePolicyCredential(value)?.attribution(exact, intentId) ?? null;
}
const commandOperation = (value) =>
  value === "targeted-search" || value === "release-grab";
const commandScope = (operation) =>
  operation === "targeted-search"
    ? "downloads:write"
    : operation === "release-grab"
      ? "release:grab"
      : null;
const commandOperations = (scopes) =>
  ["targeted-search", "release-grab"].filter((op) =>
    scopes.includes(commandScope(op)),
  );
const includesCommand = (scopes) => commandOperations(scopes).length > 0;
const nativeCommandCredentials = new WeakMap();
function nativeCommandCredential(value) {
  return value && typeof value === "object"
    ? (nativeCommandCredentials.get(value) ?? null)
    : null;
}
export function isProductionNativeCommandAuthority(value) {
  return nativeCommandCredential(value) !== null;
}
export function productionNativeCommandStamp(value) {
  return nativeCommandCredential(value)?.stamp ?? null;
}
export function checkProductionNativeCommandAuthority(value, db, exact, now) {
  return nativeCommandCredential(value)?.check(db, exact, now) === true;
}
export function productionNativeCommandBinding(value) {
  return nativeCommandCredential(value)?.binding ?? null;
}
export function nativeCommandLedgerAttribution(value, exact, intentId) {
  return nativeCommandCredential(value)?.attribution(exact, intentId) ?? null;
}
// Targeted batches have a separate, opaque authority. A review can never
// reserve a child; child and receipt identities bind the exact group order,
// target and source, not a caller's arbitrary reference.
function targetedBatchTarget(value) {
  const number = (v, min = 1, max = 2147483647) =>
    Number.isSafeInteger(v) && v >= min && v <= max;
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return null;
  if (
    value.kind === "film" &&
    Object.keys(value).length === 3 &&
    ["kind", "movieId", "tmdbId"].every((k) => Object.hasOwn(value, k)) &&
    number(value.movieId) &&
    number(value.tmdbId)
  )
    return Object.freeze({
      kind: "film",
      movieId: value.movieId,
      tmdbId: value.tmdbId,
    });
  if (
    value.kind === "episode" &&
    Object.keys(value).length === 5 &&
    ["kind", "seriesId", "episodeId", "seasonNumber", "episodeNumber"].every(
      (k) => Object.hasOwn(value, k),
    ) &&
    number(value.seriesId) &&
    number(value.episodeId) &&
    number(value.seasonNumber, 0, 9999) &&
    number(value.episodeNumber, 1, 9999)
  )
    return Object.freeze({
      kind: "episode",
      seriesId: value.seriesId,
      episodeId: value.episodeId,
      seasonNumber: value.seasonNumber,
      episodeNumber: value.episodeNumber,
    });
  return null;
}
const targetedBatchTargetKey = (target) =>
  target.kind === "film"
    ? JSON.stringify(["film", target.movieId, target.tmdbId])
    : JSON.stringify([
        "episode",
        target.seriesId,
        target.episodeId,
        target.seasonNumber,
        target.episodeNumber,
      ]);
function targetedBatchChild(source, ref, position, target) {
  const b = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-targeted-search-batch-v1",
        ref,
        source,
        position - 1,
        targetedBatchTargetKey(target),
      ]),
    )
    .digest()
    .subarray(0, 16);
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function captureTargetedBatchContext(source, value) {
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return null;
  if (
    value.stage === "review" &&
    Object.keys(value).length === 1 &&
    Object.hasOwn(value, "stage")
  )
    return Object.freeze({ stage: "review" });
  if (
    !["child", "receipt"].includes(value.stage) ||
    Object.keys(value).length !== 7 ||
    ![
      "stage",
      "batchRef",
      "planDigest",
      "childId",
      "position",
      "size",
      "target",
    ].every((k) => Object.hasOwn(value, k)) ||
    !nativeEpoch(value.batchRef) ||
    !reference(value.planDigest) ||
    !nativeEpoch(value.childId) ||
    !Number.isInteger(value.position) ||
    !Number.isInteger(value.size) ||
    value.size < 2 ||
    value.size > 25 ||
    value.position < 1 ||
    value.position > value.size
  )
    return null;
  const target = targetedBatchTarget(value.target);
  if (
    !target ||
    targetedBatchChild(source, value.batchRef, value.position, target) !==
      value.childId
  )
    return null;
  return Object.freeze({
    stage: value.stage,
    batchRef: value.batchRef,
    planDigest: value.planDigest,
    childId: value.childId,
    position: value.position,
    size: value.size,
    target,
  });
}
const nativeTargetedBatchCredentials = new WeakMap();
const nativeTargetedBatchCredential = (value) =>
  value && typeof value === "object"
    ? (nativeTargetedBatchCredentials.get(value) ?? null)
    : null;
export const isProductionNativeTargetedBatchAuthority = (value) =>
  nativeTargetedBatchCredential(value) !== null;
export const productionNativeTargetedBatchContext = (value) =>
  nativeTargetedBatchCredential(value)?.context ?? null;
export const productionNativeTargetedBatchStamp = (value) =>
  nativeTargetedBatchCredential(value)?.stamp ?? null;
export const productionNativeTargetedBatchBinding = (value) =>
  nativeTargetedBatchCredential(value)?.binding ?? null;
export const checkProductionNativeTargetedBatchAuthority = (
  value,
  db,
  exact,
  now,
) => nativeTargetedBatchCredential(value)?.check(db, exact, now) === true;
export const nativeTargetedBatchLedgerAttribution = (value, exact, entry) =>
  nativeTargetedBatchCredential(value)?.attribution(exact, entry) ?? null;
// Release-group credentials are not targeted-batch or singleton credentials.
// Their exact child ID binds the opaque reviewed session and preparation,
// not a raw native release identifier.
function captureReleaseGroupSelection(value) {
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
    Object.keys(value).length !== 4 ||
    !["target", "sessionId", "preparationRef", "rank"].every((k) =>
      Object.hasOwn(value, k),
    ) ||
    !nativeEpoch(value.sessionId) ||
    !nativeEpoch(value.preparationRef) ||
    !Number.isInteger(value.rank) ||
    value.rank < 1 ||
    value.rank > 120
  )
    return null;
  const target = targetedBatchTarget(value.target);
  return target
    ? Object.freeze({
        target,
        sessionId: value.sessionId,
        preparationRef: value.preparationRef,
        rank: value.rank,
      })
    : null;
}
const releaseSelectionKey = (value) =>
  JSON.stringify([
    JSON.parse(targetedBatchTargetKey(value.target)),
    value.sessionId,
    value.preparationRef,
    value.rank,
  ]);
function releaseGroupChild(source, ref, position, selection) {
  const b = createHash("sha256")
    .update(
      JSON.stringify([
        "arrpilot-native-release-group-child-v1",
        ref,
        source,
        position,
        releaseSelectionKey(selection),
      ]),
    )
    .digest()
    .subarray(0, 16);
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
function captureReleaseGroupContext(source, value) {
  if (
    !value ||
    typeof value !== "object" ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    return null;
  if (
    value.stage === "review" &&
    Object.keys(value).length === 1 &&
    Object.hasOwn(value, "stage")
  )
    return Object.freeze({ stage: "review" });
  if (
    !["child", "receipt"].includes(value.stage) ||
    Object.keys(value).length !== 7 ||
    ![
      "stage",
      "groupRef",
      "planDigest",
      "childId",
      "position",
      "size",
      "selection",
    ].every((k) => Object.hasOwn(value, k)) ||
    !nativeEpoch(value.groupRef) ||
    !reference(value.planDigest) ||
    !nativeEpoch(value.childId) ||
    !Number.isInteger(value.position) ||
    !Number.isInteger(value.size) ||
    value.size < 2 ||
    value.size > 10 ||
    value.position < 1 ||
    value.position > value.size
  )
    return null;
  const selection = captureReleaseGroupSelection(value.selection);
  if (
    !selection ||
    releaseGroupChild(source, value.groupRef, value.position, selection) !==
      value.childId
  )
    return null;
  return Object.freeze({
    stage: value.stage,
    groupRef: value.groupRef,
    planDigest: value.planDigest,
    childId: value.childId,
    position: value.position,
    size: value.size,
    selection,
  });
}
function captureReleaseFingerprint(value) {
  if (
    !value ||
    typeof value !== "object" ||
    value.version !== 1 ||
    !reference(value.generation) ||
    !reference(value.scope) ||
    (value.reference !== undefined && !reference(value.reference)) ||
    (value.torrent !== undefined && !reference(value.torrent)) ||
    (value.reference === undefined && value.torrent === undefined)
  )
    return null;
  return JSON.stringify([
    value.version,
    value.generation,
    value.scope,
    value.reference ?? null,
    value.torrent ?? null,
  ]);
}
const nativeReleaseGroupCredentials = new WeakMap();
const nativeReleaseGroupCredential = (value) =>
  value && typeof value === "object"
    ? (nativeReleaseGroupCredentials.get(value) ?? null)
    : null;
export const isProductionNativeReleaseGroupAuthority = (value) =>
  nativeReleaseGroupCredential(value) !== null;
export const productionNativeReleaseGroupContext = (value) =>
  nativeReleaseGroupCredential(value)?.context ?? null;
export const productionNativeReleaseGroupStamp = (value) =>
  nativeReleaseGroupCredential(value)?.stamp ?? null;
export const productionNativeReleaseGroupReviewStamp = (value) =>
  nativeReleaseGroupCredential(value)?.reviewStamp ?? null;
export const productionNativeReleaseGroupBinding = (value) =>
  nativeReleaseGroupCredential(value)?.binding ?? null;
export const checkProductionNativeReleaseGroupAuthority = (
  value,
  db,
  exact,
  now,
) => nativeReleaseGroupCredential(value)?.check(db, exact, now) === true;
export const nativeReleaseGroupLedgerAttribution = (value, exact, entry) =>
  nativeReleaseGroupCredential(value)?.attribution(exact, entry) ?? null;
function clientKind(clientId) {
  if (clientId === "https://chatgpt.com/oauth/client.json")
    return "chatgpt-metadata";
  if (typeof clientId !== "string") return null;
  if (/^aprod-[A-Za-z0-9_-]{16,96}$/u.test(clientId))
    return "registered-client";
  if (/^arrpilot-manual-[A-Za-z0-9_-]{8,96}$/u.test(clientId))
    return "manual-client";
  return null;
}
const activeAccount =
  "account.is_active=1 AND ( (role.is_builtin=1 AND role.key IN ('administrator','user','observer')) OR role.is_builtin=0 ) AND EXISTS(SELECT 1 FROM account_password_credentials WHERE user_id=account.id)";
const currentSession = `session.revoked_at_ms IS NULL AND session.created_at_ms>0 AND session.last_activity_at_ms>=session.created_at_ms AND session.last_activity_at_ms<=? AND session.absolute_expires_at_ms-session.created_at_ms<=${30 * day} AND session.absolute_expires_at_ms>? AND ?-session.last_activity_at_ms<${day} AND ${activeAccount}`;
const currentSource =
  "grant_row.level IN ('read','write') AND source.is_enabled=1 AND source.kind IN ('sonarr','radarr') AND EXISTS(SELECT 1 FROM arr_instance_connections WHERE instance_id=source.id) AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts WHERE instance_id=source.id)";

function liveRoleScope(db, actor, scopes) {
  const row = db
    .prepare(
      "SELECT u.role_key AS roleKey,r.is_builtin AS builtin FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1",
    )
    .get(actor);
  if (!row) return null;
  if (scopes.includes("quality:rules:write"))
    return row.builtin === 1 && row.roleKey === "administrator"
      ? { kind: "builtin" }
      : null;
  if (scopes.includes("quality:goals:write"))
    return row.builtin === 1 && ["administrator", "user"].includes(row.roleKey)
      ? { kind: "builtin" }
      : null;
  if (
    scopes.includes("supervision:global") ||
    scopes.includes("supervision:statistics")
  )
    return row.builtin === 1 && row.roleKey === "administrator"
      ? { kind: "builtin" }
      : null;
  if (
    row.builtin === 1 &&
    ["administrator", "user", "observer"].includes(row.roleKey)
  )
    return (scopes.includes("preferences:write") &&
      row.roleKey === "observer") ||
      ((scopes.includes("monitoring:write") ||
        includesAddition(scopes) ||
        includesCommand(scopes) ||
        includesPolicy(scopes)) &&
        row.roleKey !== "administrator")
      ? null
      : { kind: "builtin" };
  if (
    row.builtin !== 0 ||
    scopes.includes("preferences:write") ||
    scopes.includes("monitoring:write") ||
    includesAddition(scopes) ||
    includesCommand(scopes) ||
    includesPolicy(scopes)
  )
    return null;
  const account = readAccountMfaState(db, actor);
  const role = readCustomRoleDefinition(db, row.roleKey);
  if (
    !role ||
    !account ||
    account.role !== role.key ||
    account.roleRevision !== role.revision ||
    !scopes.every((scope) =>
      requiredBusinessPermissions(scope)?.every((permission) =>
        role.permissions.includes(permission),
      ),
    )
  )
    return null;
  return {
    kind: "custom",
    roleKey: role.key,
    roleRevision: role.revision,
    assignmentRevision: account.assignmentRevision,
  };
}
/** Internal durable production library-read consent. Only a verified startup
 * lease may expose it. The provider must already have admitted exact client
 * identity and the selected private source pins before activation. Account and
 * current source permissions are revalidated transactionally for every read.
 * The approving session is checked at issuance and explicit logout revokes its
 * grants. A rolling deadline is extended only by the verified refresh path;
 * neither an ordinary token read nor a UI list extends its lifetime. */
export function createProductionOAuthReadGrantStore(
  databasePath,
  {
    issuer,
    grantKey,
    clock = Date.now,
    enablePreferenceWrite = false,
    enableMonitoringWrite = false,
    enableAdditionWrite = false,
    enableTargetedSearchWrite = false,
    enableReleaseGrabWrite = false,
    enableMonitoringBulk = false,
    enableAdditionBulk = false,
    enablePolicyWrite = false,
    enableModeWrite = false,
    enableTargetedSearchBulk = false,
    enableReleaseGrabBulk = false,
    enableGlobalSupervision = false,
    enableMcpStatistics = false,
    enableGoalWrite = false,
    enableUpgradeDraft = false,
  },
) {
  let url;
  try {
    url = new URL(issuer);
  } catch {
    throw unavailable();
  }
  if (
    url.protocol !== "https:" ||
    url.origin !== issuer ||
    !url.hostname.includes(".") ||
    issuer.length > 512 ||
    url.port === "0" ||
    isIP(url.hostname) ||
    !url.hostname
      .split(".")
      .every((label) =>
        /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label),
      ) ||
    /\.(?:test|invalid|localhost)$/u.test(url.hostname) ||
    grantKey?.type !== "secret" ||
    grantKey.symmetricKeySize !== 32 ||
    typeof clock !== "function"
  )
    throw unavailable();
  const digest = (...parts) =>
    createHmac("sha256", grantKey)
      .update(
        JSON.stringify(["arrpilot-production-oauth-read-v1", issuer, ...parts]),
      )
      .digest("hex");
  const issuerDigest = digest("issuer");
  const clientDigest = (id) => digest("client", id);
  const grantDigest = (client, id) => digest("grant", client, id);
  let closed = false;
  function operate(work) {
    if (closed) throw unavailable();
    let db;
    try {
      if (
        !lstatSync(databasePath).isFile() ||
        realpathSync(databasePath) !== databasePath
      )
        throw unavailable();
      db = new DatabaseSync(databasePath, {
        allowExtension: false,
        allowBareNamedParameters: false,
        timeout: 500,
      });
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
      if (
        !isSupportedWalEngine(
          db.prepare("SELECT sqlite_version() AS version").get()?.version,
        ) ||
        db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
      )
        throw unavailable();
      db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
      const time = clock(),
        stored = db
          .prepare(
            "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
          )
          .get()?.t;
      if (
        !Number.isSafeInteger(time) ||
        time <= 0 ||
        time > maxClock - productionOAuthGrantLifetimeMs ||
        !Number.isSafeInteger(stored) ||
        stored < 0 ||
        stored > maxClock - productionOAuthGrantLifetimeMs
      )
        throw unavailable();
      const now = Math.max(time, stored);
      db.prepare(
        "UPDATE oauth_production_read_clock SET high_water_ms=? WHERE singleton=1",
      ).run(now);
      db.prepare(
        "UPDATE oauth_production_read_grants SET revoked=1 WHERE revoked=0 AND expires_at_ms<=?",
      ).run(now);
      db.exec(
        "DELETE FROM oauth_production_read_sources WHERE grant_digest IN (SELECT grant_digest FROM oauth_production_read_grants WHERE revoked=1)",
      );
      db.prepare(
        "DELETE FROM oauth_production_read_grants WHERE revoked=1 AND expires_at_ms<?",
      ).run(now - productionOAuthGrantLifetimeMs);
      const result = work(db, now);
      db.exec("COMMIT");
      return result;
    } catch {
      throw unavailable();
    } finally {
      if (db?.isTransaction) db.exec("ROLLBACK");
      db?.close();
    }
  }
  function revoke(db, id) {
    db.prepare(
      "UPDATE oauth_production_read_grants SET revoked=1 WHERE grant_digest=?",
    ).run(id);
    db.prepare(
      "DELETE FROM oauth_production_read_sources WHERE grant_digest=?",
    ).run(id);
  }
  const scopeMac = (row, scope) =>
    digest(
      "scope-set",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      scope,
    );
  function parseGrantScope(value) {
    return parseProductionOAuthGrantScopes(
      value,
      enablePreferenceWrite,
      enableMonitoringWrite,
      enableAdditionWrite,
      enableTargetedSearchWrite,
      enableReleaseGrabWrite,
      enableMonitoringBulk,
      enableAdditionBulk,
      enablePolicyWrite,
      enableModeWrite,
      enableTargetedSearchBulk,
      enableReleaseGrabBulk,
      enableGlobalSupervision,
      enableMcpStatistics,
      enableGoalWrite,
      enableUpgradeDraft,
    );
  }
  function readScopeSet(db, row) {
    const stored = db
      .prepare(
        "SELECT scope_set AS scope,scope_mac AS mac FROM oauth_prod_scope_sets WHERE grant_digest=?",
      )
      .get(row.grant_digest);
    if (!stored) return Object.freeze([]);
    const scopes = parseGrantScope(stored.scope);
    if (
      !scopes ||
      scopes.length < 2 ||
      scopes.join(" ") !== stored.scope ||
      !reference(stored.mac)
    )
      return null;
    const expected = scopeMac(row, stored.scope);
    if (
      !timingSafeEqual(
        Buffer.from(expected, "hex"),
        Buffer.from(stored.mac, "hex"),
      )
    )
      return null;
    return Object.freeze(scopes.slice(1));
  }
  const preferenceWriteMac = (row, source, revision) =>
    digest(
      "preference-write-binding",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      source,
      revision,
    );
  function checkedPreferenceWriteBinding(db, row, source, revision) {
    const saved = db
      .prepare(
        "SELECT binding_revision AS revision,binding_mac AS mac FROM oauth_prod_preference_write_bindings WHERE grant_digest=? AND source_id=?",
      )
      .get(row.grant_digest, source);
    return (
      !!saved &&
      saved.revision === revision &&
      reference(saved.revision) &&
      reference(saved.mac) &&
      timingSafeEqual(
        Buffer.from(preferenceWriteMac(row, source, saved.revision), "hex"),
        Buffer.from(saved.mac, "hex"),
      )
    );
  }
  const goalWriteMac = (row, source, revision, epoch) =>
    digest(
      "quality-goal-write-binding",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      source,
      revision,
      epoch,
    );
  const grantEpoch = (db, actor, source) => {
    const value = db
      .prepare(
        "SELECT revision FROM custom_source_grant_revisions WHERE user_id=? AND instance_id=?",
      )
      .get(actor, source)?.revision;
    return typeof value === "string" && /^[0-9a-f]{32}$/u.test(value)
      ? value
      : null;
  };
  const goalConsentStamp = (actor, session, source, revision, epoch) =>
    digest(
      "quality-goal-write-consent",
      actor,
      session,
      source,
      revision,
      epoch,
    );
  function readGoalWriteBinding(db, actor, source) {
    const row = db
      .prepare(
        `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId FROM arr_instance_grants grant_row JOIN arr_instances source ON source.id=grant_row.instance_id JOIN arr_instance_connections c ON c.instance_id=source.id WHERE grant_row.user_id=? AND grant_row.instance_id=? AND ${currentSource}`,
      )
      .get(actor, source);
    const epoch = grantEpoch(db, actor, source);
    if (
      !row ||
      row.kind !== "radarr" ||
      typeof row.baseUrl !== "string" ||
      !row.baseUrl.startsWith("https://") ||
      !epoch
    )
      return null;
    const revision = createHash("sha256")
      .update(
        JSON.stringify([
          source,
          row.kind,
          row.baseUrl,
          row.envelope,
          row.address,
          String(row.activated),
          row.version,
          row.activationId,
        ]),
      )
      .digest("hex");
    return { revision, epoch };
  }
  function checkedGoalWriteBinding(db, row, source, revision, epoch) {
    const saved = db
      .prepare(
        "SELECT binding_revision AS revision,source_grant_revision AS epoch,binding_mac AS mac FROM oauth_prod_goal_write_bindings WHERE grant_digest=? AND source_id=?",
      )
      .get(row.grant_digest, source);
    return saved &&
      saved.revision === revision &&
      saved.epoch === epoch &&
      reference(saved.revision) &&
      reference(saved.mac) &&
      timingSafeEqual(
        Buffer.from(
          goalWriteMac(row, source, saved.revision, saved.epoch),
          "hex",
        ),
        Buffer.from(saved.mac, "hex"),
      )
      ? saved.mac
      : null;
  }
  // The exact approved epoch, compatible native version and source revision are
  // captured inside the same transaction as the consent and each native write.
  function readMonitoringBinding(db, actor, source) {
    if (
      !db
        .prepare(
          "SELECT 1 FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.key='administrator' AND r.is_builtin=1",
        )
        .get(actor) ||
      db
        .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
        .get()?.write_hold !== 0
    )
      return null;
    const row = db
      .prepare(
        `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,
      CASE WHEN source.kind='radarr' THEN movie.write_epoch ELSE episode.write_epoch END AS writeEpoch
      FROM arr_instance_grants grant_row JOIN arr_instances source ON source.id=grant_row.instance_id JOIN arr_instance_connections c ON c.instance_id=source.id
      LEFT JOIN arr_movie_monitoring_grants movie ON movie.user_id=grant_row.user_id AND movie.instance_id=source.id AND movie.activation_id=c.activation_id
      LEFT JOIN arr_episode_monitoring_grants episode ON episode.user_id=grant_row.user_id AND episode.instance_id=source.id AND episode.activation_id=c.activation_id
      WHERE grant_row.user_id=? AND grant_row.instance_id=? AND ${currentSource}`,
      )
      .get(actor, source);
    if (
      !row ||
      typeof row.baseUrl !== "string" ||
      !row.baseUrl.startsWith("https://") ||
      !nativeEpoch(row.activationId) ||
      !nativeEpoch(row.writeEpoch) ||
      !(
        (row.kind === "radarr" && row.version === "7.0.3.10918") ||
        (row.kind === "sonarr" && row.version === "4.0.20.3014")
      )
    )
      return null;
    return {
      operation:
        row.kind === "radarr" ? "movie-monitoring" : "episode-monitoring",
      revision: createHash("sha256")
        .update(
          JSON.stringify([
            source,
            row.kind,
            row.baseUrl,
            row.envelope,
            row.address,
            String(row.activated),
            row.version,
            row.activationId,
          ]),
        )
        .digest("hex"),
      activationId: row.activationId,
      writeEpoch: row.writeEpoch,
    };
  }
  const monitoringConsentRevision = (actor, sessionId, source, binding) =>
    digest(
      "native-monitoring-consent-review",
      actor,
      sessionId,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  const monitoringBindingMac = (row, source, binding) =>
    digest(
      "native-monitoring-binding",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  function checkedMonitoringBinding(db, row, source, binding) {
    const saved = db
      .prepare(
        "SELECT operation,binding_revision AS revision,activation_id AS activationId,write_epoch AS writeEpoch,binding_mac AS mac FROM oauth_prod_native_monitoring_bindings WHERE grant_digest=? AND source_id=?",
      )
      .get(row.grant_digest, source);
    return (
      !!saved &&
      saved.operation === binding.operation &&
      saved.revision === binding.revision &&
      saved.activationId === binding.activationId &&
      saved.writeEpoch === binding.writeEpoch &&
      reference(saved.mac) &&
      timingSafeEqual(
        Buffer.from(monitoringBindingMac(row, source, binding), "hex"),
        Buffer.from(saved.mac, "hex"),
      )
    );
  }
  function readAdditionBinding(db, actor, source) {
    if (
      !db
        .prepare(
          "SELECT 1 FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.key='administrator' AND r.is_builtin=1",
        )
        .get(actor) ||
      db
        .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
        .get()?.write_hold !== 0
    )
      return null;
    const row = db
      .prepare(
        `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,
      CASE WHEN source.kind='radarr' THEN movie.write_epoch ELSE episode.write_epoch END AS writeEpoch
      FROM arr_instance_grants grant_row JOIN arr_instances source ON source.id=grant_row.instance_id JOIN arr_instance_connections c ON c.instance_id=source.id
      LEFT JOIN arr_movie_addition_grants movie ON movie.user_id=grant_row.user_id AND movie.instance_id=source.id AND movie.activation_id=c.activation_id
      LEFT JOIN arr_series_addition_grants episode ON episode.user_id=grant_row.user_id AND episode.instance_id=source.id AND episode.activation_id=c.activation_id
      WHERE grant_row.user_id=? AND grant_row.instance_id=? AND ${currentSource}`,
      )
      .get(actor, source);
    if (
      !row ||
      typeof row.baseUrl !== "string" ||
      !row.baseUrl.startsWith("https://") ||
      !nativeEpoch(row.activationId) ||
      !nativeEpoch(row.writeEpoch) ||
      !(
        (row.kind === "radarr" && row.version === "7.0.3.10918") ||
        (row.kind === "sonarr" && row.version === "4.0.20.3014")
      )
    )
      return null;
    return {
      operation: row.kind === "radarr" ? "movie-addition" : "series-addition",
      revision: createHash("sha256")
        .update(
          JSON.stringify([
            source,
            row.kind,
            row.baseUrl,
            row.envelope,
            row.address,
            String(row.activated),
            row.version,
            row.activationId,
          ]),
        )
        .digest("hex"),
      activationId: row.activationId,
      writeEpoch: row.writeEpoch,
    };
  }
  const additionConsentRevision = (actor, sessionId, source, binding) =>
    digest(
      "native-addition-consent-review",
      actor,
      sessionId,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  const additionBindingMac = (row, source, binding) =>
    digest(
      "native-addition-binding",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  function checkedAdditionBinding(db, row, source, binding) {
    const saved = db
      .prepare(
        "SELECT operation,binding_revision AS revision,activation_id AS activationId,write_epoch AS writeEpoch,binding_mac AS mac FROM oauth_prod_native_addition_bindings WHERE grant_digest=? AND source_id=?",
      )
      .get(row.grant_digest, source);
    return (
      !!saved &&
      saved.operation === binding.operation &&
      saved.revision === binding.revision &&
      saved.activationId === binding.activationId &&
      saved.writeEpoch === binding.writeEpoch &&
      reference(saved.mac) &&
      timingSafeEqual(
        Buffer.from(additionBindingMac(row, source, binding), "hex"),
        Buffer.from(saved.mac, "hex"),
      )
    );
  }
  function readCommandBinding(db, actor, source, operation) {
    if (
      !commandOperation(operation) ||
      !db
        .prepare(
          "SELECT 1 FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.key='administrator' AND r.is_builtin=1",
        )
        .get(actor) ||
      db
        .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
        .get()?.write_hold !== 0
    )
      return null;
    const row = db
      .prepare(
        `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,
      grant_row.level, targeted.write_epoch AS targetedEpoch, release.write_epoch AS releaseEpoch
      FROM arr_instance_grants grant_row JOIN arr_instances source ON source.id=grant_row.instance_id JOIN arr_instance_connections c ON c.instance_id=source.id
      LEFT JOIN arr_targeted_search_grants targeted ON targeted.user_id=grant_row.user_id AND targeted.instance_id=source.id AND targeted.activation_id=c.activation_id
      LEFT JOIN arr_release_grab_grants release ON release.user_id=grant_row.user_id AND release.instance_id=source.id AND release.activation_id=c.activation_id
      WHERE grant_row.user_id=? AND grant_row.instance_id=? AND ${currentSource}`,
      )
      .get(actor, source);
    if (
      !row ||
      typeof row.baseUrl !== "string" ||
      !row.baseUrl.startsWith("https://") ||
      !nativeEpoch(row.activationId) ||
      (operation === "targeted-search"
        ? row.level !== "write" || !nativeEpoch(row.targetedEpoch)
        : !nativeEpoch(row.releaseEpoch)) ||
      !(
        (row.kind === "radarr" && row.version === "7.0.3.10918") ||
        (row.kind === "sonarr" && row.version === "4.0.20.3014")
      )
    )
      return null;
    return {
      operation,
      revision: createHash("sha256")
        .update(
          JSON.stringify([
            source,
            row.kind,
            row.baseUrl,
            row.envelope,
            row.address,
            String(row.activated),
            row.version,
            row.activationId,
          ]),
        )
        .digest("hex"),
      activationId: row.activationId,
      writeEpoch:
        operation === "targeted-search" ? row.targetedEpoch : row.releaseEpoch,
    };
  }
  // Deliberately separate MAC domain and proof from native-command authority.
  // The write epoch is an eligibility fence, not a credential for execution.
  function readUpgradeDraftBinding(db, actor, source) {
    const row = db
      .prepare("SELECT kind FROM arr_instances WHERE id=?")
      .get(source);
    if (row?.kind !== "radarr") return null;
    const native = readCommandBinding(db, actor, source, "targeted-search");
    const epoch = grantEpoch(db, actor, source);
    return native && epoch
      ? {
          revision: native.revision,
          activationId: native.activationId,
          writeEpoch: native.writeEpoch,
          epoch,
        }
      : null;
  }
  const upgradeDraftConsentStamp = (actor, session, source, binding) =>
    digest(
      "quality-upgrade-draft-consent",
      actor,
      session,
      source,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
      binding.epoch,
    );
  const upgradeDraftMac = (row, source, b) =>
    digest(
      "quality-upgrade-draft-binding",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      source,
      b.revision,
      b.activationId,
      b.writeEpoch,
      b.epoch,
    );
  function checkedUpgradeDraftBinding(db, row, source, binding) {
    const saved = db
      .prepare(
        "SELECT binding_revision AS revision,activation_id AS activationId,write_epoch AS writeEpoch,source_grant_revision AS epoch,binding_mac AS mac FROM oauth_prod_upgrade_draft_bindings WHERE grant_digest=? AND source_id=?",
      )
      .get(row.grant_digest, source);
    return saved &&
      saved.revision === binding.revision &&
      saved.activationId === binding.activationId &&
      saved.writeEpoch === binding.writeEpoch &&
      saved.epoch === binding.epoch &&
      reference(saved.mac) &&
      timingSafeEqual(
        Buffer.from(upgradeDraftMac(row, source, binding), "hex"),
        Buffer.from(saved.mac, "hex"),
      )
      ? saved.mac
      : null;
  }
  const commandConsentRevision = (actor, sessionId, source, binding) =>
    digest(
      "native-command-consent-review",
      actor,
      sessionId,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  const commandBindingMac = (row, source, binding) =>
    digest(
      "native-command-binding",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  function checkedCommandBinding(db, row, source, binding) {
    const saved = db
      .prepare(
        "SELECT operation,binding_revision AS revision,activation_id AS activationId,write_epoch AS writeEpoch,binding_mac AS mac FROM oauth_prod_native_command_bindings WHERE grant_digest=? AND source_id=? AND operation=?",
      )
      .get(row.grant_digest, source, binding.operation);
    return (
      !!saved &&
      saved.operation === binding.operation &&
      saved.revision === binding.revision &&
      saved.activationId === binding.activationId &&
      saved.writeEpoch === binding.writeEpoch &&
      reference(saved.mac) &&
      timingSafeEqual(
        Buffer.from(commandBindingMac(row, source, binding), "hex"),
        Buffer.from(saved.mac, "hex"),
      )
    );
  }
  function readPolicyBinding(db, actor, source, operation) {
    if (
      !policyOperation(operation) ||
      !db
        .prepare(
          "SELECT 1 FROM user_accounts u JOIN roles r ON r.key=u.role_key WHERE u.id=? AND u.is_active=1 AND r.key='administrator' AND r.is_builtin=1",
        )
        .get(actor) ||
      db
        .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
        .get()?.write_hold !== 0
    )
      return null;
    // Both table names are closed constants, never supplied by a caller.
    const table =
      operation === "series-policy"
        ? "arr_series_policy_grants"
        : "arr_season_policy_grants";
    const row = db
      .prepare(
        `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,p.write_epoch AS writeEpoch
      FROM arr_instance_grants grant_row JOIN arr_instances source ON source.id=grant_row.instance_id JOIN arr_instance_connections c ON c.instance_id=source.id
      JOIN ${table} p ON p.user_id=grant_row.user_id AND p.instance_id=source.id AND p.activation_id=c.activation_id
      WHERE grant_row.user_id=? AND grant_row.instance_id=? AND ${currentSource}`,
      )
      .get(actor, source);
    if (
      !row ||
      row.kind !== "sonarr" ||
      row.version !== "4.0.20.3014" ||
      typeof row.baseUrl !== "string" ||
      !row.baseUrl.startsWith("https://") ||
      !nativeEpoch(row.activationId) ||
      !nativeEpoch(row.writeEpoch)
    )
      return null;
    return {
      operation,
      revision: createHash("sha256")
        .update(
          JSON.stringify([
            source,
            row.kind,
            row.baseUrl,
            row.envelope,
            row.address,
            String(row.activated),
            row.version,
            row.activationId,
          ]),
        )
        .digest("hex"),
      activationId: row.activationId,
      writeEpoch: row.writeEpoch,
    };
  }
  const policyConsentRevision = (actor, sessionId, source, binding) =>
    digest(
      "native-policy-consent-review",
      actor,
      sessionId,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  const policyBindingMac = (row, source, binding) =>
    digest(
      "native-policy-binding",
      row.grant_digest,
      row.user_id,
      row.client_digest,
      row.approval_session_id,
      source,
      binding.operation,
      binding.revision,
      binding.activationId,
      binding.writeEpoch,
    );
  function checkedPolicyBinding(db, row, source, binding) {
    const saved = db
      .prepare(
        "SELECT operation,binding_revision AS revision,activation_id AS activationId,write_epoch AS writeEpoch,binding_mac AS mac FROM oauth_prod_native_policy_bindings WHERE grant_digest=? AND source_id=? AND operation=?",
      )
      .get(row.grant_digest, source, binding.operation);
    return (
      !!saved &&
      saved.operation === binding.operation &&
      saved.revision === binding.revision &&
      saved.activationId === binding.activationId &&
      saved.writeEpoch === binding.writeEpoch &&
      reference(saved.mac) &&
      timingSafeEqual(
        Buffer.from(policyBindingMac(row, source, binding), "hex"),
        Buffer.from(saved.mac, "hex"),
      )
    );
  }
  function selected(db, row, now) {
    if (!row || row.revoked !== 0 || row.expires_at_ms <= now) return null;
    const additionalScopes = readScopeSet(db, row);
    if (!additionalScopes) {
      revoke(db, row.grant_digest);
      return null;
    }
    const present = db
      .prepare(
        `SELECT 1 FROM user_accounts account JOIN roles role ON role.key=account.role_key WHERE account.id=? AND ${activeAccount}`,
      )
      .get(row.user_id);
    const assurance = readLiveGrantAssurance(
      db,
      row.grant_digest,
      row.user_id,
      now,
    );
    if (
      !present ||
      !assurance ||
      ((additionalScopes.includes("quality:rules:write") ||
        additionalScopes.includes("quality:goals:write") ||
        additionalScopes.includes("supervision:global") ||
        additionalScopes.includes("supervision:statistics")) &&
        assurance !== "mfa") ||
      !liveRoleScope(db, row.user_id, ["library:read", ...additionalScopes])
    ) {
      revoke(db, row.grant_digest);
      return null;
    }
    const sources = db
      .prepare(
        `SELECT selected.source_id AS id FROM oauth_production_read_sources selected JOIN arr_instance_grants grant_row ON grant_row.user_id=selected.user_id AND grant_row.instance_id=selected.source_id JOIN arr_instances source ON source.id=selected.source_id WHERE selected.grant_digest=? AND selected.user_id=? AND ${currentSource} ORDER BY selected.source_id`,
      )
      .all(row.grant_digest, row.user_id)
      .map((source) => source.id);
    const role = liveRoleScope(db, row.user_id, [
      "library:read",
      ...additionalScopes,
    ]);
    if (!role) {
      revoke(db, row.grant_digest);
      return null;
    }
    if (
      role.kind === "custom" &&
      sources.some(
        (source) =>
          !readCurrentCustomObservationAuthority(db, row.user_id, source, [
            "library:read",
            ...additionalScopes,
          ]),
      )
    ) {
      revoke(db, row.grant_digest);
      return null;
    }
    // The dedicated goal writer must never revive an old approval when an
    // instance is disconnected, reactivated or its source grant is restored.
    // Revalidate all selected epochs before issuing any fresh token admission.
    if (additionalScopes.includes("quality:goals:write")) {
      const bound = db
        .prepare(
          "SELECT source_id AS id FROM oauth_prod_goal_write_bindings WHERE grant_digest=? ORDER BY source_id",
        )
        .all(row.grant_digest)
        .map((r) => r.id);
      if (
        bound.length !== sources.length ||
        sources.some((source, i) => {
          if (bound[i] !== source) return true;
          const live = readGoalWriteBinding(db, row.user_id, source);
          return (
            !live ||
            !checkedGoalWriteBinding(db, row, source, live.revision, live.epoch)
          );
        })
      ) {
        revoke(db, row.grant_digest);
        return null;
      }
    }
    if (additionalScopes.includes("quality:rules:write")) {
      const bound = db
        .prepare(
          "SELECT source_id AS id FROM oauth_prod_upgrade_draft_bindings WHERE grant_digest=? ORDER BY source_id",
        )
        .all(row.grant_digest)
        .map((r) => r.id);
      if (
        bound.length !== sources.length ||
        sources.some((source, i) => {
          if (bound[i] !== source) return true;
          const live = readUpgradeDraftBinding(db, row.user_id, source);
          return !live || !checkedUpgradeDraftBinding(db, row, source, live);
        })
      ) {
        revoke(db, row.grant_digest);
        return null;
      }
    }
    const keep = new Set(sources);
    for (const { id } of db
      .prepare(
        "SELECT source_id AS id FROM oauth_production_read_sources WHERE grant_digest=?",
      )
      .all(row.grant_digest))
      if (!keep.has(id))
        db.prepare(
          "DELETE FROM oauth_production_read_sources WHERE grant_digest=? AND source_id=?",
        ).run(row.grant_digest, id);
    if (sources.length < 1 || sources.length > maxSources) {
      revoke(db, row.grant_digest);
      return null;
    }
    return { sources, additionalScopes, role };
  }
  const exact = (db, clientId, id) =>
    db
      .prepare(
        "SELECT * FROM oauth_production_read_grants WHERE grant_digest=? AND issuer_digest=? AND client_digest=?",
      )
      .get(grantDigest(clientId, id), issuerDigest, clientDigest(clientId));
  function view(row, clientId, grantId, { sources, additionalScopes, role }) {
    return Object.freeze({
      id: grantId,
      accountId: row.user_id,
      clientId,
      scope: "library:read",
      ...(additionalScopes.length ? { additionalScopes } : {}),
      sources: Object.freeze(sources),
      expiresAtMs: row.expires_at_ms,
      ...(role?.kind === "custom"
        ? {
            customRole: Object.freeze({
              roleKey: role.roleKey,
              roleRevision: role.roleRevision,
              assignmentRevision: role.assignmentRevision,
              grantDigest: row.grant_digest,
            }),
          }
        : {}),
    });
  }
  return Object.freeze({
    issuer,
    async monitoringConsentRevision(actor, source, sessionDigest) {
      if (
        !enableMonitoringWrite ||
        !identifier(actor) ||
        !sourceId(source) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32
      )
        return null;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(actor, secret, now, now, now);
          if (
            !session ||
            readLiveSessionAssurance(db, session.id, actor, now) !== "mfa"
          )
            return null;
          const binding = readMonitoringBinding(db, actor, source);
          return binding
            ? monitoringConsentRevision(actor, session.id, source, binding)
            : null;
        });
      } finally {
        secret.fill(0);
      }
    },
    async additionConsentRevision(actor, source, operation, sessionDigest) {
      if (
        !enableAdditionWrite ||
        !additionOperation(operation) ||
        !identifier(actor) ||
        !sourceId(source) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32
      )
        return null;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(actor, secret, now, now, now);
          if (
            !session ||
            readLiveSessionAssurance(db, session.id, actor, now) !== "mfa"
          )
            return null;
          const binding = readAdditionBinding(db, actor, source);
          return binding && binding.operation === operation
            ? additionConsentRevision(actor, session.id, source, binding)
            : null;
        });
      } finally {
        secret.fill(0);
      }
    },
    async commandConsentRevision(actor, source, operation, sessionDigest) {
      if (
        (operation === "targeted-search"
          ? !enableTargetedSearchWrite
          : !enableReleaseGrabWrite) ||
        !commandOperation(operation) ||
        !identifier(actor) ||
        !sourceId(source) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32
      )
        return null;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(actor, secret, now, now, now);
          if (
            !session ||
            readLiveSessionAssurance(db, session.id, actor, now) !== "mfa"
          )
            return null;
          const binding = readCommandBinding(db, actor, source, operation);
          return binding && binding.operation === operation
            ? commandConsentRevision(actor, session.id, source, binding)
            : null;
        });
      } finally {
        secret.fill(0);
      }
    },
    async policyConsentRevision(actor, source, operation, sessionDigest) {
      if (
        !enablePolicyWrite ||
        !policyOperation(operation) ||
        !identifier(actor) ||
        !sourceId(source) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32
      )
        return null;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(actor, secret, now, now, now);
          if (
            !session ||
            readLiveSessionAssurance(db, session.id, actor, now) !== "mfa"
          )
            return null;
          const binding = readPolicyBinding(db, actor, source, operation);
          return binding && binding.operation === operation
            ? policyConsentRevision(actor, session.id, source, binding)
            : null;
        });
      } finally {
        secret.fill(0);
      }
    },
    async qualityGoalConsentRevision(actor, source, sessionDigest) {
      if (
        !enableGoalWrite ||
        !identifier(actor) ||
        !sourceId(source) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32
      )
        return null;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(actor, secret, now, now, now);
          if (
            !session ||
            readLiveSessionAssurance(db, session.id, actor, now) !== "mfa" ||
            !liveRoleScope(db, actor, ["library:read", "quality:goals:write"])
          )
            return null;
          const binding = readGoalWriteBinding(db, actor, source);
          return binding
            ? goalConsentStamp(
                actor,
                session.id,
                source,
                binding.revision,
                binding.epoch,
              )
            : null;
        });
      } finally {
        secret.fill(0);
      }
    },
    async qualityUpgradeDraftConsentRevision(actor, source, sessionDigest) {
      if (
        !enableUpgradeDraft ||
        !identifier(actor) ||
        !sourceId(source) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32
      )
        return null;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(actor, secret, now, now, now);
          if (
            !session ||
            readLiveSessionAssurance(db, session.id, actor, now) !== "mfa" ||
            !liveRoleScope(db, actor, ["library:read", "quality:rules:write"])
          )
            return null;
          const b = readUpgradeDraftBinding(db, actor, source);
          return b
            ? upgradeDraftConsentStamp(actor, session.id, source, b)
            : null;
        });
      } finally {
        secret.fill(0);
      }
    },
    async activate({
      clientId,
      grantId,
      accountId,
      sessionDigest,
      sources,
      revisions,
      monitoringRevisions,
      additionRevisions,
      commandRevisions,
      policyRevisions,
      scope = "library:read",
    } = {}) {
      const kind = clientKind(clientId),
        scopes = parseGrantScope(scope);
      if (
        !kind ||
        !scopes ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32 ||
        !Array.isArray(sources) ||
        sources.length < 1 ||
        sources.length > maxSources ||
        (scopes.includes("quality:rules:write") && sources.length !== 1) ||
        new Set(sources).size !== sources.length ||
        !sources.every(sourceId) ||
        !revisions ||
        typeof revisions !== "object" ||
        Array.isArray(revisions) ||
        Object.keys(revisions).length !== sources.length ||
        sources.some((id) => !reference(revisions[id])) ||
        (scopes.includes("monitoring:write")
          ? !monitoringRevisions ||
            typeof monitoringRevisions !== "object" ||
            Array.isArray(monitoringRevisions) ||
            Object.keys(monitoringRevisions).length !== sources.length ||
            sources.some((id) => !reference(monitoringRevisions[id]))
          : monitoringRevisions !== undefined) ||
        (includesAddition(scopes)
          ? !additionRevisions ||
            typeof additionRevisions !== "object" ||
            Array.isArray(additionRevisions) ||
            Object.keys(additionRevisions).length !== sources.length ||
            sources.some((id) => !reference(additionRevisions[id]))
          : additionRevisions !== undefined) ||
        (includesCommand(scopes)
          ? !commandRevisions ||
            typeof commandRevisions !== "object" ||
            Array.isArray(commandRevisions) ||
            Object.keys(commandRevisions).length !== sources.length ||
            sources.some((source) => {
              const revisions = commandRevisions[source];
              const operations = commandOperations(scopes);
              return (
                !revisions ||
                typeof revisions !== "object" ||
                Array.isArray(revisions) ||
                Object.keys(revisions).length !== operations.length ||
                operations.some(
                  (op) =>
                    !Object.hasOwn(revisions, op) || !reference(revisions[op]),
                )
              );
            })
          : commandRevisions !== undefined) ||
        (includesPolicy(scopes)
          ? !policyRevisions ||
            typeof policyRevisions !== "object" ||
            Array.isArray(policyRevisions) ||
            Object.keys(policyRevisions).length !== sources.length ||
            sources.some((source) => {
              const revisions = policyRevisions[source],
                operations = policyOperations(scopes);
              return (
                !revisions ||
                typeof revisions !== "object" ||
                Array.isArray(revisions) ||
                Object.keys(revisions).length !== operations.length ||
                operations.some(
                  (op) =>
                    !Object.hasOwn(revisions, op) || !reference(revisions[op]),
                )
              );
            })
          : policyRevisions !== undefined)
      )
        return false;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const id = grantDigest(clientId, grantId);
          if (
            db
              .prepare(
                "SELECT 1 FROM oauth_production_read_grants WHERE grant_digest=?",
              )
              .get(id) ||
            db
              .prepare("SELECT count(*) AS n FROM oauth_production_read_grants")
              .get().n >= maxRecords
          )
            return false;
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(accountId, secret, now, now, now);
          if (
            !session ||
            !readLiveSessionAssurance(db, session.id, accountId, now)
          )
            return false;
          const role = liveRoleScope(db, accountId, scopes);
          if (!role) return false;
          const goalBindings = new Map();
          const upgradeDraftBindings = new Map();
          const nativeBindings = new Map();
          const additionBindings = new Map();
          const commandBindings = [];
          const policyBindings = [];
          if (
            (scopes.includes("quality:rules:write") ||
              scopes.includes("quality:goals:write") ||
              scopes.includes("monitoring:write") ||
              scopes.includes("supervision:global") ||
              scopes.includes("supervision:statistics") ||
              includesAddition(scopes) ||
              includesCommand(scopes) ||
              includesPolicy(scopes)) &&
            readLiveSessionAssurance(db, session.id, accountId, now) !== "mfa"
          )
            return false;
          const permitted = db.prepare(
            `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId FROM arr_instance_grants grant_row JOIN arr_instances source ON source.id=grant_row.instance_id JOIN arr_instance_connections c ON c.instance_id=source.id WHERE grant_row.user_id=? AND grant_row.instance_id=? AND ${currentSource}`,
          );
          for (const source of sources) {
            const row = permitted.get(accountId, source);
            const authority =
              role.kind === "custom"
                ? readCurrentCustomObservationAuthority(
                    db,
                    accountId,
                    source,
                    scopes,
                  )
                : null;
            if (
              !row ||
              (scopes.includes("monitoring:mode") &&
                (row.kind !== "sonarr" || row.version !== "4.0.20.3014")) ||
              (role.kind === "custom" && !authority) ||
              ((scopes.includes("preferences:write") ||
                scopes.includes("quality:goals:write") ||
                scopes.includes("quality:rules:write")) &&
                (typeof row.baseUrl !== "string" ||
                  !row.baseUrl.startsWith("https://")))
            )
              return false;
            const revision = createHash("sha256")
              .update(
                JSON.stringify([
                  source,
                  row.kind,
                  row.baseUrl,
                  row.envelope,
                  row.address,
                  String(row.activated),
                  row.version,
                  row.activationId,
                  ...(role.kind === "custom"
                    ? [
                        role.roleKey,
                        role.roleRevision,
                        role.assignmentRevision,
                        authority.grantRevision,
                      ]
                    : []),
                ]),
              )
              .digest("hex");
            if (scopes.includes("quality:rules:write")) {
              const b = readUpgradeDraftBinding(db, accountId, source);
              if (
                !b ||
                b.revision !== revision ||
                role.kind !== "builtin" ||
                upgradeDraftConsentStamp(accountId, session.id, source, b) !==
                  revisions[source]
              )
                return false;
              upgradeDraftBindings.set(source, b);
            } else if (scopes.includes("quality:goals:write")) {
              const binding = readGoalWriteBinding(db, accountId, source);
              if (
                !binding ||
                binding.revision !== revision ||
                role.kind !== "builtin" ||
                goalConsentStamp(
                  accountId,
                  session.id,
                  source,
                  binding.revision,
                  binding.epoch,
                ) !== revisions[source]
              )
                return false;
              goalBindings.set(source, binding);
            } else if (revision !== revisions[source]) return false;
            if (scopes.includes("monitoring:write")) {
              const binding = readMonitoringBinding(db, accountId, source);
              if (
                !binding ||
                binding.revision !== revision ||
                monitoringConsentRevision(
                  accountId,
                  session.id,
                  source,
                  binding,
                ) !== monitoringRevisions[source]
              )
                return false;
              nativeBindings.set(source, binding);
            }
          }
          if (includesCommand(scopes)) {
            for (const source of sources)
              for (const operation of commandOperations(scopes)) {
                const binding = readCommandBinding(
                  db,
                  accountId,
                  source,
                  operation,
                );
                if (
                  !binding ||
                  binding.revision !== revisions[source] ||
                  commandConsentRevision(
                    accountId,
                    session.id,
                    source,
                    binding,
                  ) !== commandRevisions[source][operation]
                )
                  return false;
                commandBindings.push([source, binding]);
              }
          }
          if (includesPolicy(scopes)) {
            for (const source of sources)
              for (const operation of policyOperations(scopes)) {
                const binding = readPolicyBinding(
                  db,
                  accountId,
                  source,
                  operation,
                );
                if (
                  !binding ||
                  binding.revision !== revisions[source] ||
                  policyConsentRevision(
                    accountId,
                    session.id,
                    source,
                    binding,
                  ) !== policyRevisions[source][operation]
                )
                  return false;
                policyBindings.push([source, binding]);
              }
          }
          if (includesAddition(scopes)) {
            for (const source of sources) {
              const binding = readAdditionBinding(db, accountId, source);
              if (
                !binding ||
                !scopes.includes(additionScope(binding.operation)) ||
                binding.revision !== revisions[source] ||
                additionConsentRevision(
                  accountId,
                  session.id,
                  source,
                  binding,
                ) !== additionRevisions[source]
              )
                return false;
              additionBindings.set(source, binding);
            }
            // Every requested addition operation must have at least one exact
            // eligible approved selected source, never a misleading consent.
            for (const scope of ["media:add", "series:add"])
              if (
                scopes.includes(scope) &&
                ![...additionBindings.values()].some(
                  (binding) => additionScope(binding.operation) === scope,
                )
              )
                return false;
          }
          db.prepare(
            "INSERT INTO oauth_production_read_grants (grant_digest,issuer_digest,client_digest,client_kind,approval_session_id,user_id,scope,created_at_ms,refreshed_at_ms,expires_at_ms) VALUES (?,?,?,?,?,?,'library:read',?,?,?)",
          ).run(
            id,
            issuerDigest,
            clientDigest(clientId),
            kind,
            session.id,
            accountId,
            now,
            now,
            now + productionOAuthGrantLifetimeMs,
          );
          if (
            !insertGrantAssuranceWithinWriter(
              db,
              id,
              session.id,
              accountId,
              now,
            )
          )
            throw new Error("OAuth assurance unavailable");
          if (scopes.length > 1) {
            const canonical = scopes.join(" ");
            db.prepare("INSERT INTO oauth_prod_scope_sets VALUES(?,?,?)").run(
              id,
              canonical,
              scopeMac(
                {
                  grant_digest: id,
                  user_id: accountId,
                  client_digest: clientDigest(clientId),
                  approval_session_id: session.id,
                },
                canonical,
              ),
            );
          }
          const insert = db.prepare(
            "INSERT INTO oauth_production_read_sources VALUES(?,?,?)",
          );
          for (const source of sources) insert.run(id, accountId, source);
          if (scopes.includes("quality:rules:write")) {
            if (
              role.kind !== "builtin" ||
              upgradeDraftBindings.size !== sources.length
            )
              return false;
            const row = {
              grant_digest: id,
              user_id: accountId,
              client_digest: clientDigest(clientId),
              approval_session_id: session.id,
            };
            const insert = db.prepare(
              "INSERT INTO oauth_prod_upgrade_draft_bindings VALUES(?,?,?,?,?,?,?)",
            );
            for (const source of sources) {
              const b = upgradeDraftBindings.get(source);
              insert.run(
                id,
                source,
                b.revision,
                b.epoch,
                b.activationId,
                b.writeEpoch,
                upgradeDraftMac(row, source, b),
              );
            }
          }
          if (scopes.includes("quality:goals:write")) {
            if (role.kind !== "builtin" || goalBindings.size !== sources.length)
              throw unavailable();
            const row = {
              grant_digest: id,
              user_id: accountId,
              client_digest: clientDigest(clientId),
              approval_session_id: session.id,
            };
            const bind = db.prepare(
              "INSERT INTO oauth_prod_goal_write_bindings VALUES(?,?,?,?,?)",
            );
            for (const source of sources) {
              const binding = goalBindings.get(source);
              bind.run(
                id,
                source,
                binding.revision,
                binding.epoch,
                goalWriteMac(row, source, binding.revision, binding.epoch),
              );
            }
          }
          if (scopes.includes("preferences:write")) {
            if (role.kind !== "builtin") throw unavailable();
            const row = {
              grant_digest: id,
              user_id: accountId,
              client_digest: clientDigest(clientId),
              approval_session_id: session.id,
            };
            const write = db.prepare(
              "INSERT INTO oauth_prod_preference_write_bindings VALUES(?,?,?,?)",
            );
            for (const source of sources)
              write.run(
                id,
                source,
                revisions[source],
                preferenceWriteMac(row, source, revisions[source]),
              );
          }
          if (scopes.includes("monitoring:write")) {
            const row = {
              grant_digest: id,
              user_id: accountId,
              client_digest: clientDigest(clientId),
              approval_session_id: session.id,
            };
            const insertMonitoring = db.prepare(
              "INSERT INTO oauth_prod_native_monitoring_bindings VALUES(?,?,?,?,?,?,?)",
            );
            for (const [source, binding] of nativeBindings) {
              insertMonitoring.run(
                id,
                source,
                binding.operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
                monitoringBindingMac(row, source, binding),
              );
            }
          }
          if (includesAddition(scopes)) {
            const row = {
              grant_digest: id,
              user_id: accountId,
              client_digest: clientDigest(clientId),
              approval_session_id: session.id,
            };
            const insertAddition = db.prepare(
              "INSERT INTO oauth_prod_native_addition_bindings VALUES(?,?,?,?,?,?,?)",
            );
            for (const [source, binding] of additionBindings) {
              insertAddition.run(
                id,
                source,
                binding.operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
                additionBindingMac(row, source, binding),
              );
            }
          }
          if (policyBindings.length) {
            const row = {
              grant_digest: id,
              user_id: accountId,
              client_digest: clientDigest(clientId),
              approval_session_id: session.id,
            };
            const insertPolicy = db.prepare(
              "INSERT INTO oauth_prod_native_policy_bindings VALUES(?,?,?,?,?,?,?)",
            );
            for (const [source, binding] of policyBindings)
              insertPolicy.run(
                id,
                source,
                binding.operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
                policyBindingMac(row, source, binding),
              );
          }
          if (commandBindings.length) {
            const row = {
              grant_digest: id,
              user_id: accountId,
              client_digest: clientDigest(clientId),
              approval_session_id: session.id,
            };
            const insertCommand = db.prepare(
              "INSERT INTO oauth_prod_native_command_bindings VALUES(?,?,?,?,?,?,?)",
            );
            for (const [source, binding] of commandBindings)
              insertCommand.run(
                id,
                source,
                binding.operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
                commandBindingMac(row, source, binding),
              );
          }
          return true;
        });
      } finally {
        secret.fill(0);
      }
    },
    qualityUpgradeDraftAuthority(
      clientId,
      grantId,
      accountId,
      source,
      expiresAtSeconds,
      signal,
    ) {
      if (
        !enableUpgradeDraft ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      // This closure is never a native-command credential. It may be used
      // solely inside a local draft transaction and its read-only preflight.
      return (db, actor, selectedSource, now) => {
        if (
          closed ||
          signal.aborted ||
          actor !== accountId ||
          selectedSource !== source ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return null;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return null;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== actor ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            readLiveGrantAssurance(db, id, actor, time) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("quality:rules:write") ||
            liveRoleScope(db, actor, ["library:read", ...scopes])?.kind !==
              "builtin"
          )
            return null;
          const binding = readUpgradeDraftBinding(db, actor, source);
          const stamp =
            binding && checkedUpgradeDraftBinding(db, row, source, binding);
          return stamp && binding && !signal.aborted
            ? Object.freeze({
                sourceId: source,
                kind: "radarr",
                activationId: binding.activationId,
                writeEpoch: binding.writeEpoch,
                revision: binding.revision,
                epoch: binding.epoch,
                stamp,
              })
            : null;
        } catch {
          return null;
        }
      };
    },
    qualityGoalWriteAuthority(
      clientId,
      grantId,
      accountId,
      source,
      expiresAtSeconds,
      signal,
    ) {
      if (
        !enableGoalWrite ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      return (db, actor, selectedSource, revision, now) => {
        if (
          closed ||
          signal.aborted ||
          actor !== accountId ||
          selectedSource !== source ||
          !reference(revision) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return null;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return null;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== actor ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            readLiveGrantAssurance(db, id, actor, time) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("quality:goals:write") ||
            !scopes.includes("quality:read") ||
            !scopes.includes("preferences:read") ||
            liveRoleScope(db, actor, ["library:read", ...scopes])?.kind !==
              "builtin"
          )
            return null;
          const epoch = grantEpoch(db, actor, source);
          const stamp =
            epoch && checkedGoalWriteBinding(db, row, source, revision, epoch);
          if (!stamp) return null;
          const current = db
            .prepare(
              `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId FROM oauth_production_read_sources selected JOIN arr_instance_grants grant_row ON grant_row.user_id=selected.user_id AND grant_row.instance_id=selected.source_id JOIN arr_instances source ON source.id=selected.source_id JOIN arr_instance_connections c ON c.instance_id=source.id WHERE selected.grant_digest=? AND selected.user_id=? AND selected.source_id=? AND ${currentSource}`,
            )
            .get(id, actor, source);
          return !!current &&
            current.kind === "radarr" &&
            typeof current.baseUrl === "string" &&
            current.baseUrl.startsWith("https://") &&
            createHash("sha256")
              .update(
                JSON.stringify([
                  source,
                  current.kind,
                  current.baseUrl,
                  current.envelope,
                  current.address,
                  String(current.activated),
                  current.version,
                  current.activationId,
                ]),
              )
              .digest("hex") === revision &&
            !signal.aborted
            ? Buffer.from(stamp, "hex")
            : null;
        } catch {
          return null;
        }
      };
    },
    preferenceWriteAuthority(
      clientId,
      grantId,
      accountId,
      source,
      expiresAtSeconds,
      signal,
    ) {
      if (
        !enablePreferenceWrite ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      return (db, actor, selectedSource, revision, now) => {
        if (
          closed ||
          signal.aborted ||
          actor !== accountId ||
          selectedSource !== source ||
          !reference(revision) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== actor ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            !readLiveGrantAssurance(db, id, actor, time)
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("preferences:write") ||
            !scopes.includes("preferences:read") ||
            liveRoleScope(db, actor, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !checkedPreferenceWriteBinding(db, row, source, revision)
          )
            return false;
          const current = db
            .prepare(
              `SELECT source.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.address,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId FROM oauth_production_read_sources selected JOIN arr_instance_grants grant_row ON grant_row.user_id=selected.user_id AND grant_row.instance_id=selected.source_id JOIN arr_instances source ON source.id=selected.source_id JOIN arr_instance_connections c ON c.instance_id=source.id WHERE selected.grant_digest=? AND selected.user_id=? AND selected.source_id=? AND ${currentSource}`,
            )
            .get(id, actor, source);
          return (
            !!current &&
            typeof current.baseUrl === "string" &&
            current.baseUrl.startsWith("https://") &&
            createHash("sha256")
              .update(
                JSON.stringify([
                  source,
                  current.kind,
                  current.baseUrl,
                  current.envelope,
                  current.address,
                  String(current.activated),
                  current.version,
                  current.activationId,
                ]),
              )
              .digest("hex") === revision &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
    },
    async preferenceWriteAllowed(
      clientId,
      grantId,
      actor,
      source,
      revision,
      expiresAtSeconds,
      signal,
    ) {
      const authority = this.preferenceWriteAuthority(
        clientId,
        grantId,
        actor,
        source,
        expiresAtSeconds,
        signal,
      );
      return (
        !!authority &&
        operate((db, now) => authority(db, actor, source, revision, now))
      );
    },
    nativeMonitoringAuthority(
      clientId,
      grantId,
      accountId,
      source,
      operation,
      expiresAtSeconds,
      signal,
      groupChild,
    ) {
      const group =
        groupChild === undefined ? null : captureNativeGroupChild(groupChild);
      if (
        (groupChild !== undefined && (!group || !enableMonitoringBulk)) ||
        !enableMonitoringWrite ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !monitoringOperation(operation) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      let admitted;
      try {
        admitted = operate((db, now) => {
          const row = exact(db, clientId, grantId);
          if (
            !row ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= now ||
            Math.floor(now / 1000) >= expiresAtSeconds ||
            readLiveGrantAssurance(db, id, accountId, now) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("monitoring:write") ||
            (group && !scopes?.includes("monitoring:bulk")) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return null;
          const binding = readMonitoringBinding(db, accountId, source);
          return binding &&
            binding.operation === operation &&
            checkedMonitoringBinding(db, row, source, binding)
            ? {
                binding,
                created: row.created_at_ms,
                session: row.approval_session_id,
                mac: monitoringBindingMac(row, source, binding),
              }
            : null;
        });
      } catch {
        return null;
      }
      if (!admitted || signal.aborted) return null;
      const stamp = digest(
        group
          ? "native-monitoring-group-credential"
          : "native-monitoring-credential",
        id,
        accountId,
        source,
        operation,
        admitted.created,
        admitted.session,
        admitted.mac,
        ...(group ? [group.batchRef, group.planDigest, group.childId] : []),
      );
      const exactIdentity = (binding) =>
        !!binding &&
        binding.actor === accountId &&
        binding.source === source &&
        binding.operation === operation &&
        reference(binding.revision) &&
        binding.revision === admitted.binding.revision &&
        binding.activationId === admitted.binding.activationId &&
        binding.writeEpoch === admitted.binding.writeEpoch;
      const check = (db, binding, now) => {
        if (
          closed ||
          signal.aborted ||
          !exactIdentity(binding) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            row.created_at_ms !== admitted.created ||
            row.approval_session_id !== admitted.session ||
            readLiveGrantAssurance(db, id, accountId, time) !== "mfa"
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("monitoring:write") ||
            (group && !scopes?.includes("monitoring:bulk")) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return false;
          const live = readMonitoringBinding(db, accountId, source);
          return (
            !!live &&
            live.operation === operation &&
            live.revision === binding.revision &&
            live.activationId === binding.activationId &&
            live.writeEpoch === binding.writeEpoch &&
            checkedMonitoringBinding(db, row, source, live) &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
      // Private identity permits a conservative unknown/refused settlement after
      // revocation, never a new write. The ledger must match this stored MAC
      // and the already reserved intent/claim; only check() authorizes dispatch.
      const attribution = (binding, intentId) =>
        exactIdentity(binding) &&
        nativeEpoch(intentId) &&
        (!group || group.childId === intentId)
          ? Object.freeze({
              stamp,
              mac: digest(
                "native-monitoring-intent",
                stamp,
                intentId,
                accountId,
                source,
                operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
              ),
            })
          : null;
      const authority = Object.freeze({ kind: "production-native-monitoring" });
      nativeMonitoringCredentials.set(authority, {
        stamp,
        check,
        attribution,
        group,
      });
      return authority;
    },
    nativeEpisodeModeAuthority(
      clientId,
      grantId,
      accountId,
      source,
      expiresAtSeconds,
      signal,
      rawContext,
    ) {
      const operation = "episode-monitoring";
      const context = captureNativeEpisodeModeContext(rawContext);
      if (
        !context ||
        !enableModeWrite ||
        !enableMonitoringWrite ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      let admitted;
      try {
        admitted = operate((db, now) => {
          const row = exact(db, clientId, grantId);
          if (
            !row ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= now ||
            Math.floor(now / 1000) >= expiresAtSeconds ||
            readLiveGrantAssurance(db, id, accountId, now) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("monitoring:write") ||
            !scopes?.includes("monitoring:mode") ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return null;
          const binding = readMonitoringBinding(db, accountId, source);
          return binding &&
            binding.operation === operation &&
            checkedMonitoringBinding(db, row, source, binding)
            ? {
                binding,
                created: row.created_at_ms,
                session: row.approval_session_id,
                mac: monitoringBindingMac(row, source, binding),
              }
            : null;
        });
      } catch {
        return null;
      }
      if (!admitted || signal.aborted) return null;
      const principal = digest(
        "native-episode-mode-principal",
        id,
        accountId,
        source,
        operation,
        admitted.created,
        admitted.session,
        admitted.mac,
        context.seriesId,
        context.tvdbId,
      );
      // Child/receipt stamps agree across a legitimate token renewal, while
      // review credentials cannot access any intent attribution.
      const planStamp =
        context.stage === "review"
          ? null
          : digest(
              "native-episode-mode-plan",
              principal,
              context.reviewId,
              context.planDigest,
            );
      const stamp =
        context.stage === "review"
          ? digest("native-episode-mode-review", principal)
          : digest(
              "native-episode-mode-child",
              principal,
              context.reviewId,
              context.planDigest,
              context.step,
              context.childId,
            );
      const exactIdentity = (binding) =>
        !!binding &&
        binding.actor === accountId &&
        binding.source === source &&
        binding.operation === operation &&
        reference(binding.revision) &&
        binding.revision === admitted.binding.revision &&
        binding.activationId === admitted.binding.activationId &&
        binding.writeEpoch === admitted.binding.writeEpoch;
      const check = (db, binding, now) => {
        if (
          closed ||
          signal.aborted ||
          !exactIdentity(binding) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            row.created_at_ms !== admitted.created ||
            row.approval_session_id !== admitted.session ||
            readLiveGrantAssurance(db, id, accountId, time) !== "mfa"
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("monitoring:write") ||
            !scopes?.includes("monitoring:mode") ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return false;
          const live = readMonitoringBinding(db, accountId, source);
          return (
            !!live &&
            live.operation === operation &&
            live.revision === binding.revision &&
            live.activationId === binding.activationId &&
            live.writeEpoch === binding.writeEpoch &&
            checkedMonitoringBinding(db, row, source, live) &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
      // Private identity permits a conservative unknown/refused settlement after
      // revocation, never a new write. The ledger must match this stored MAC
      // and the already reserved intent/claim; only check() authorizes dispatch.
      const attribution = (binding, entry) =>
        exactIdentity(binding) &&
        context.stage !== "review" &&
        !!entry &&
        entry.seriesId === context.seriesId &&
        entry.tvdbId === context.tvdbId &&
        entry.intentId === context.childId &&
        entry.reviewId === context.reviewId &&
        entry.planDigest === context.planDigest &&
        entry.step === context.step &&
        reference(entry.planHash) &&
        (context.stage !== "child" || context.planHash === entry.planHash)
          ? Object.freeze({
              stamp,
              planStamp,
              mac: digest(
                "native-episode-mode-intent",
                stamp,
                entry.planHash,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
              ),
            })
          : null;
      const authority = Object.freeze({
        kind: "production-native-episode-mode",
      });
      nativeEpisodeModeCredentials.set(authority, {
        stamp,
        planStamp,
        check,
        attribution,
        context,
      });
      return authority;
    },
    nativeAdditionAuthority(
      clientId,
      grantId,
      accountId,
      source,
      operation,
      expiresAtSeconds,
      signal,
      groupChild,
    ) {
      const group =
        groupChild === undefined ? null : captureNativeGroupChild(groupChild);
      if (
        (groupChild !== undefined && (!group || !enableAdditionBulk)) ||
        !enableAdditionWrite ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !additionOperation(operation) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      let admitted;
      try {
        admitted = operate((db, now) => {
          const row = exact(db, clientId, grantId);
          if (
            !row ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= now ||
            Math.floor(now / 1000) >= expiresAtSeconds ||
            readLiveGrantAssurance(db, id, accountId, now) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes(additionScope(operation)) ||
            (group && !scopes?.includes(additionBulkScope(operation))) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return null;
          const binding = readAdditionBinding(db, accountId, source);
          return binding &&
            binding.operation === operation &&
            checkedAdditionBinding(db, row, source, binding)
            ? {
                binding,
                created: row.created_at_ms,
                session: row.approval_session_id,
                mac: additionBindingMac(row, source, binding),
              }
            : null;
        });
      } catch {
        return null;
      }
      if (!admitted || signal.aborted) return null;
      const stamp = digest(
        group
          ? "native-addition-group-credential"
          : "native-addition-credential",
        id,
        accountId,
        source,
        operation,
        admitted.created,
        admitted.session,
        admitted.mac,
        ...(group ? [group.batchRef, group.planDigest, group.childId] : []),
      );
      const exactIdentity = (binding) =>
        !!binding &&
        binding.actor === accountId &&
        binding.source === source &&
        binding.operation === operation &&
        reference(binding.revision) &&
        binding.revision === admitted.binding.revision &&
        binding.activationId === admitted.binding.activationId &&
        binding.writeEpoch === admitted.binding.writeEpoch;
      const check = (db, binding, now) => {
        if (
          closed ||
          signal.aborted ||
          !exactIdentity(binding) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            row.created_at_ms !== admitted.created ||
            row.approval_session_id !== admitted.session ||
            readLiveGrantAssurance(db, id, accountId, time) !== "mfa"
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes(additionScope(operation)) ||
            (group && !scopes?.includes(additionBulkScope(operation))) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return false;
          const live = readAdditionBinding(db, accountId, source);
          return (
            !!live &&
            live.operation === operation &&
            live.revision === binding.revision &&
            live.activationId === binding.activationId &&
            live.writeEpoch === binding.writeEpoch &&
            checkedAdditionBinding(db, row, source, live) &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
      // Private identity permits a conservative unknown/refused settlement after
      // revocation, never a new write. The ledger must match this stored MAC
      // and the already reserved intent/claim; only check() authorizes dispatch.
      const attribution = (binding, intentId) =>
        exactIdentity(binding) &&
        nativeEpoch(intentId) &&
        (!group || group.childId === intentId)
          ? Object.freeze({
              stamp,
              mac: digest(
                "native-addition-intent",
                stamp,
                intentId,
                accountId,
                source,
                operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
              ),
            })
          : null;
      const authority = Object.freeze({ kind: "production-native-addition" });
      nativeAdditionCredentials.set(authority, {
        stamp,
        check,
        attribution,
        group,
      });
      return authority;
    },
    nativeCommandAuthority(
      clientId,
      grantId,
      accountId,
      source,
      operation,
      expiresAtSeconds,
      signal,
    ) {
      if (
        (operation === "targeted-search"
          ? !enableTargetedSearchWrite
          : !enableReleaseGrabWrite) ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !commandOperation(operation) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      let admitted;
      try {
        admitted = operate((db, now) => {
          const row = exact(db, clientId, grantId);
          if (
            !row ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= now ||
            Math.floor(now / 1000) >= expiresAtSeconds ||
            readLiveGrantAssurance(db, id, accountId, now) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes(commandScope(operation)) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return null;
          const binding = readCommandBinding(db, accountId, source, operation);
          return binding &&
            binding.operation === operation &&
            checkedCommandBinding(db, row, source, binding)
            ? {
                binding,
                created: row.created_at_ms,
                session: row.approval_session_id,
                mac: commandBindingMac(row, source, binding),
              }
            : null;
        });
      } catch {
        return null;
      }
      if (!admitted || signal.aborted) return null;
      const stamp = digest(
        "native-command-credential",
        id,
        accountId,
        source,
        operation,
        admitted.created,
        admitted.session,
        admitted.mac,
      );
      const exactIdentity = (binding) =>
        !!binding &&
        binding.actor === accountId &&
        binding.source === source &&
        binding.operation === operation &&
        reference(binding.revision) &&
        binding.revision === admitted.binding.revision &&
        binding.activationId === admitted.binding.activationId &&
        binding.writeEpoch === admitted.binding.writeEpoch;
      const check = (db, binding, now) => {
        if (
          closed ||
          signal.aborted ||
          !exactIdentity(binding) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            row.created_at_ms !== admitted.created ||
            row.approval_session_id !== admitted.session ||
            readLiveGrantAssurance(db, id, accountId, time) !== "mfa"
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes(commandScope(operation)) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return false;
          const live = readCommandBinding(db, accountId, source, operation);
          return (
            !!live &&
            live.operation === operation &&
            live.revision === binding.revision &&
            live.activationId === binding.activationId &&
            live.writeEpoch === binding.writeEpoch &&
            checkedCommandBinding(db, row, source, live) &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
      // Private identity permits a conservative unknown/refused settlement after
      // revocation, never a new write. The ledger must match this stored MAC
      // and the already reserved intent/claim; only check() authorizes dispatch.
      const attribution = (binding, intentId) =>
        exactIdentity(binding) && nativeEpoch(intentId)
          ? Object.freeze({
              stamp,
              mac: digest(
                "native-command-intent",
                stamp,
                intentId,
                accountId,
                source,
                operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
              ),
            })
          : null;
      const authority = Object.freeze({ kind: "production-native-command" });
      nativeCommandCredentials.set(authority, {
        stamp,
        check,
        attribution,
        binding: Object.freeze({
          actor: accountId,
          source,
          ...admitted.binding,
        }),
      });
      return authority;
    },
    nativeTargetedBatchAuthority(
      clientId,
      grantId,
      accountId,
      source,
      expiresAtSeconds,
      signal,
      rawContext,
    ) {
      const operation = "targeted-search",
        context = captureTargetedBatchContext(source, rawContext);
      if (
        !context ||
        !enableTargetedSearchWrite ||
        !enableTargetedSearchBulk ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !commandOperation(operation) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      let admitted;
      try {
        admitted = operate((db, now) => {
          const row = exact(db, clientId, grantId);
          if (
            !row ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= now ||
            Math.floor(now / 1000) >= expiresAtSeconds ||
            readLiveGrantAssurance(db, id, accountId, now) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("downloads:write") ||
            !scopes?.includes("downloads:bulk") ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return null;
          const binding = readCommandBinding(db, accountId, source, operation);
          return binding &&
            binding.operation === operation &&
            checkedCommandBinding(db, row, source, binding)
            ? {
                binding,
                created: row.created_at_ms,
                session: row.approval_session_id,
                mac: commandBindingMac(row, source, binding),
              }
            : null;
        });
      } catch {
        return null;
      }
      if (!admitted || signal.aborted) return null;
      const principal = digest(
        "native-targeted-batch-principal",
        id,
        accountId,
        source,
        operation,
        admitted.created,
        admitted.session,
        admitted.mac,
      );
      const groupStamp =
        context.stage === "review"
          ? null
          : digest(
              "native-targeted-batch-plan",
              principal,
              context.batchRef,
              context.planDigest,
              context.size,
            );
      const stamp =
        context.stage === "review"
          ? digest("native-targeted-batch-review", principal)
          : digest(
              "native-targeted-batch-child",
              groupStamp,
              context.position,
              context.childId,
              targetedBatchTargetKey(context.target),
            );
      const exactIdentity = (binding) =>
        !!binding &&
        binding.actor === accountId &&
        binding.source === source &&
        binding.operation === operation &&
        reference(binding.revision) &&
        binding.revision === admitted.binding.revision &&
        binding.activationId === admitted.binding.activationId &&
        binding.writeEpoch === admitted.binding.writeEpoch;
      const check = (db, binding, now) => {
        if (
          closed ||
          signal.aborted ||
          !exactIdentity(binding) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            row.created_at_ms !== admitted.created ||
            row.approval_session_id !== admitted.session ||
            readLiveGrantAssurance(db, id, accountId, time) !== "mfa"
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("downloads:write") ||
            !scopes?.includes("downloads:bulk") ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return false;
          const live = readCommandBinding(db, accountId, source, operation);
          return (
            !!live &&
            live.operation === operation &&
            live.revision === binding.revision &&
            live.activationId === binding.activationId &&
            live.writeEpoch === binding.writeEpoch &&
            checkedCommandBinding(db, row, source, live) &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
      // Private identity permits a conservative unknown/refused settlement after
      // revocation, never a new write. The ledger must match this stored MAC
      // and the already reserved intent/claim; only check() authorizes dispatch.
      const attribution = (binding, entry) => {
        const target = targetedBatchTarget(entry?.target);
        if (
          !exactIdentity(binding) ||
          context.stage === "review" ||
          !entry ||
          !target ||
          entry.intentId !== context.childId ||
          entry.batchRef !== context.batchRef ||
          entry.planDigest !== context.planDigest ||
          entry.position !== context.position ||
          entry.size !== context.size ||
          targetedBatchTargetKey(target) !==
            targetedBatchTargetKey(context.target)
        )
          return null;
        return Object.freeze({
          stamp,
          groupStamp,
          mac: digest(
            "native-targeted-batch-intent",
            stamp,
            entry.intentId,
            binding.revision,
            binding.activationId,
            binding.writeEpoch,
          ),
        });
      };
      const authority = Object.freeze({
        kind: "production-native-targeted-batch",
      });
      nativeTargetedBatchCredentials.set(authority, {
        stamp,
        groupStamp,
        check,
        attribution,
        context,
        binding: Object.freeze({
          actor: accountId,
          source,
          ...admitted.binding,
        }),
      });
      return authority;
    },
    nativeReleaseGroupAuthority(
      clientId,
      grantId,
      accountId,
      source,
      expiresAtSeconds,
      signal,
      rawContext,
    ) {
      const operation = "release-grab",
        context = captureReleaseGroupContext(source, rawContext);
      if (
        !context ||
        !enableReleaseGrabWrite ||
        !enableReleaseGrabBulk ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !commandOperation(operation) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      let admitted;
      try {
        admitted = operate((db, now) => {
          const row = exact(db, clientId, grantId);
          if (
            !row ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= now ||
            Math.floor(now / 1000) >= expiresAtSeconds ||
            readLiveGrantAssurance(db, id, accountId, now) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("release:grab") ||
            !scopes?.includes("releases:search") ||
            !scopes?.includes("release:bulk") ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return null;
          const binding = readCommandBinding(db, accountId, source, operation);
          return binding &&
            binding.operation === operation &&
            checkedCommandBinding(db, row, source, binding)
            ? {
                binding,
                created: row.created_at_ms,
                session: row.approval_session_id,
                mac: commandBindingMac(row, source, binding),
              }
            : null;
        });
      } catch {
        return null;
      }
      if (!admitted || signal.aborted) return null;
      const principal = digest(
        "native-release-group-principal",
        id,
        accountId,
        source,
        operation,
        admitted.created,
        admitted.session,
        admitted.mac,
      );
      const groupStamp =
        context.stage === "review"
          ? null
          : digest(
              "native-release-group-plan",
              principal,
              context.groupRef,
              context.planDigest,
              context.size,
            );
      const reviewStamp = digest("native-release-group-review", principal);
      const stamp =
        context.stage === "review"
          ? reviewStamp
          : digest(
              "native-release-group-child",
              groupStamp,
              context.position,
              context.childId,
              releaseSelectionKey(context.selection),
            );
      const exactIdentity = (binding) =>
        !!binding &&
        binding.actor === accountId &&
        binding.source === source &&
        binding.operation === operation &&
        reference(binding.revision) &&
        binding.revision === admitted.binding.revision &&
        binding.activationId === admitted.binding.activationId &&
        binding.writeEpoch === admitted.binding.writeEpoch;
      const check = (db, binding, now) => {
        if (
          closed ||
          signal.aborted ||
          !exactIdentity(binding) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            row.created_at_ms !== admitted.created ||
            row.approval_session_id !== admitted.session ||
            readLiveGrantAssurance(db, id, accountId, time) !== "mfa"
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes("release:grab") ||
            !scopes?.includes("releases:search") ||
            !scopes?.includes("release:bulk") ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return false;
          const live = readCommandBinding(db, accountId, source, operation);
          return (
            !!live &&
            live.operation === operation &&
            live.revision === binding.revision &&
            live.activationId === binding.activationId &&
            live.writeEpoch === binding.writeEpoch &&
            checkedCommandBinding(db, row, source, live) &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
      // Private identity permits a conservative unknown/refused settlement after
      // revocation, never a new write. The ledger must match this stored MAC
      // and the already reserved intent/claim; only check() authorizes dispatch.
      const attribution = (binding, entry) => {
        const target = targetedBatchTarget(entry?.target);
        const fingerprint = captureReleaseFingerprint(entry?.fingerprint);
        if (
          !exactIdentity(binding) ||
          context.stage === "review" ||
          !entry ||
          !target ||
          !fingerprint ||
          entry.intentId !== context.childId ||
          entry.groupRef !== context.groupRef ||
          entry.planDigest !== context.planDigest ||
          entry.position !== context.position ||
          entry.size !== context.size ||
          targetedBatchTargetKey(target) !==
            targetedBatchTargetKey(context.selection.target)
        )
          return null;
        return Object.freeze({
          stamp: principal,
          groupStamp,
          mac: digest(
            "native-release-group-intent",
            stamp,
            entry.intentId,
            binding.revision,
            binding.activationId,
            binding.writeEpoch,
            fingerprint,
          ),
        });
      };
      const authority = Object.freeze({
        kind: "production-native-release-group",
      });
      nativeReleaseGroupCredentials.set(authority, {
        stamp,
        reviewStamp,
        groupStamp,
        check,
        attribution,
        context,
        binding: Object.freeze({
          actor: accountId,
          source,
          ...admitted.binding,
        }),
      });
      return authority;
    },
    nativePolicyAuthority(
      clientId,
      grantId,
      accountId,
      source,
      operation,
      expiresAtSeconds,
      signal,
    ) {
      if (
        !enablePolicyWrite ||
        closed ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source) ||
        !policyOperation(operation) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const id = grantDigest(clientId, grantId);
      let admitted;
      try {
        admitted = operate((db, now) => {
          const row = exact(db, clientId, grantId);
          if (
            !row ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= now ||
            Math.floor(now / 1000) >= expiresAtSeconds ||
            readLiveGrantAssurance(db, id, accountId, now) !== "mfa"
          )
            return null;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes(policyScope(operation)) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return null;
          const binding = readPolicyBinding(db, accountId, source, operation);
          return binding &&
            binding.operation === operation &&
            checkedPolicyBinding(db, row, source, binding)
            ? {
                binding,
                created: row.created_at_ms,
                session: row.approval_session_id,
                mac: policyBindingMac(row, source, binding),
              }
            : null;
        });
      } catch {
        return null;
      }
      if (!admitted || signal.aborted) return null;
      const stamp = digest(
        "native-policy-credential",
        id,
        accountId,
        source,
        operation,
        admitted.created,
        admitted.session,
        admitted.mac,
      );
      const exactIdentity = (binding) =>
        !!binding &&
        binding.actor === accountId &&
        binding.source === source &&
        binding.operation === operation &&
        reference(binding.revision) &&
        binding.revision === admitted.binding.revision &&
        binding.activationId === admitted.binding.activationId &&
        binding.writeEpoch === admitted.binding.writeEpoch;
      const check = (db, binding, now) => {
        if (
          closed ||
          signal.aborted ||
          !exactIdentity(binding) ||
          !Number.isSafeInteger(now) ||
          now <= 0 ||
          Math.floor(now / 1000) >= expiresAtSeconds
        )
          return false;
        try {
          const high = db
            .prepare(
              "SELECT high_water_ms AS t FROM oauth_production_read_clock WHERE singleton=1",
            )
            .get()?.t;
          if (
            !Number.isSafeInteger(high) ||
            high < 0 ||
            Math.floor(Math.max(now, high) / 1000) >= expiresAtSeconds
          )
            return false;
          const time = Math.max(now, high),
            row = exact(db, clientId, grantId);
          if (
            !row ||
            row.grant_digest !== id ||
            row.user_id !== accountId ||
            row.revoked !== 0 ||
            row.expires_at_ms <= time ||
            row.created_at_ms > time ||
            row.created_at_ms !== admitted.created ||
            row.approval_session_id !== admitted.session ||
            readLiveGrantAssurance(db, id, accountId, time) !== "mfa"
          )
            return false;
          const scopes = readScopeSet(db, row);
          if (
            !scopes?.includes(policyScope(operation)) ||
            liveRoleScope(db, accountId, ["library:read", ...scopes])?.kind !==
              "builtin" ||
            !db
              .prepare(
                "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
              )
              .get(id, accountId, source)
          )
            return false;
          const live = readPolicyBinding(db, accountId, source, operation);
          return (
            !!live &&
            live.operation === operation &&
            live.revision === binding.revision &&
            live.activationId === binding.activationId &&
            live.writeEpoch === binding.writeEpoch &&
            checkedPolicyBinding(db, row, source, live) &&
            !signal.aborted
          );
        } catch {
          return false;
        }
      };
      // Private identity permits a conservative unknown/refused settlement after
      // revocation, never a new write. The ledger must match this stored MAC
      // and the already reserved intent/claim; only check() authorizes dispatch.
      const attribution = (binding, intentId) =>
        exactIdentity(binding) && nativeEpoch(intentId)
          ? Object.freeze({
              stamp,
              mac: digest(
                "native-policy-intent",
                stamp,
                intentId,
                accountId,
                source,
                operation,
                binding.revision,
                binding.activationId,
                binding.writeEpoch,
              ),
            })
          : null;
      const authority = Object.freeze({ kind: "production-native-policy" });
      nativePolicyCredentials.set(authority, {
        stamp,
        check,
        attribution,
        binding: Object.freeze({
          actor: accountId,
          source,
          ...admitted.binding,
        }),
      });
      return authority;
    },
    /** Installation-wide read is bound to the exact separately approved grant
     * and the current MFA assurance. The caller must pass the scope and expiry
     * of the verified production access token, never a fabricated Web session. */
    async readGlobalSystemHealth(
      clientId,
      grantId,
      accountId,
      tokenScope,
      expiresAtSeconds,
      signal,
    ) {
      if (
        enableGlobalSupervision !== true ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !parseProductionOAuthGlobalSupervisionScopes(tokenScope) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        expiresAtSeconds > Math.floor(maxClock / 1000) ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const { readAuthorizedLocalSystemHealth } =
        await import("./local-system-health.js");
      return operate((db, now) => {
        if (signal.aborted || now >= expiresAtSeconds * 1000) return null;
        const row = exact(db, clientId, grantId);
        if (!row || row.user_id !== accountId) return null;
        const selection = selected(db, row, now);
        if (
          !selection ||
          selection.role.kind !== "builtin" ||
          !parseProductionOAuthGlobalSupervisionScopes(
            ["library:read", ...selection.additionalScopes].join(" "),
          ) ||
          readLiveGrantAssurance(db, row.grant_digest, accountId, now) !== "mfa"
        )
          return null;
        const result = readAuthorizedLocalSystemHealth(db, accountId, now);
        return signal.aborted ? null : result;
      });
    },
    async readProductionMcpStatistics(
      clientId,
      grantId,
      accountId,
      tokenScope,
      expiresAtSeconds,
      signal,
      days,
    ) {
      if (
        enableMcpStatistics !== true ||
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !parseProductionOAuthMcpStatisticsScopes(tokenScope) ||
        ![1, 7, 30, 365].includes(days) ||
        !Number.isSafeInteger(expiresAtSeconds) ||
        expiresAtSeconds <= 0 ||
        expiresAtSeconds > Math.floor(maxClock / 1000) ||
        !(signal instanceof globalThis.AbortSignal) ||
        signal.aborted
      )
        return null;
      const { readAuthorizedProductionMcpStatistics } =
        await import("./local-mcp-statistics.js");
      return operate((db, now) => {
        if (signal.aborted || now >= expiresAtSeconds * 1000) return null;
        const row = exact(db, clientId, grantId);
        if (!row || row.user_id !== accountId) return null;
        const selection = selected(db, row, now);
        if (
          !selection ||
          selection.role.kind !== "builtin" ||
          !parseProductionOAuthMcpStatisticsScopes(
            ["library:read", ...selection.additionalScopes].join(" "),
          ) ||
          readLiveGrantAssurance(db, row.grant_digest, accountId, now) !== "mfa"
        )
          return null;
        const result = readAuthorizedProductionMcpStatistics(db, now, days);
        return signal.aborted ? null : result;
      });
    },
    async read(clientId, grantId) {
      if (!clientKind(clientId) || !identifier(grantId)) return null;
      return operate((db, now) => {
        const row = exact(db, clientId, grantId),
          selection = selected(db, row, now);
        return selection ? view(row, clientId, grantId, selection) : null;
      });
    },
    async renewVerifiedRefresh(clientId, grantId, accountId) {
      if (
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId)
      )
        return false;
      return operate((db, now) => {
        const row = exact(db, clientId, grantId);
        if (row?.user_id !== accountId || !selected(db, row, now)) return false;
        return (
          db
            .prepare(
              "UPDATE oauth_production_read_grants SET refreshed_at_ms=?,expires_at_ms=? WHERE grant_digest=? AND revoked=0",
            )
            .run(now, now + productionOAuthGrantLifetimeMs, row.grant_digest)
            .changes === 1
        );
      });
    },
    async revokeSource(clientId, grantId, accountId, source) {
      if (
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId) ||
        !sourceId(source)
      )
        return false;
      return operate((db) => {
        const row = exact(db, clientId, grantId);
        if (!row || row.revoked !== 0 || row.user_id !== accountId)
          return false;
        const changed =
          db
            .prepare(
              "DELETE FROM oauth_production_read_sources WHERE grant_digest=? AND user_id=? AND source_id=?",
            )
            .run(row.grant_digest, accountId, source).changes === 1;
        if (
          !db
            .prepare(
              "SELECT 1 FROM oauth_production_read_sources WHERE grant_digest=? LIMIT 1",
            )
            .get(row.grant_digest)
        )
          revoke(db, row.grant_digest);
        return changed;
      });
    },
    async revokeReplay(clientId, grantId, accountId) {
      if (
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId)
      )
        return false;
      return operate((db, now) => {
        const row = exact(db, clientId, grantId);
        if (!row || row.revoked !== 0 || row.user_id !== accountId)
          return false;
        revoke(db, row.grant_digest);
        db.prepare(
          "DELETE FROM arr_account_security_notifications WHERE observed_at_ms<?",
        ).run(now - 366 * day);
        db.prepare(
          "DELETE FROM arr_account_security_notifications WHERE id IN (SELECT id FROM arr_account_security_notifications WHERE user_id=? ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 255)",
        ).run(accountId);
        db.exec(
          "DELETE FROM arr_account_security_notifications WHERE id IN (SELECT id FROM arr_account_security_notifications ORDER BY observed_at_ms DESC,id DESC LIMIT -1 OFFSET 19999)",
        );
        db.prepare(
          "INSERT INTO arr_account_security_notifications(id,user_id,code,observed_at_ms) VALUES(?,?,'oauth-refresh-replay',?)",
        ).run(randomUUID(), accountId, now);
        return true;
      });
    },
    async revokeGrant(clientId, grantId, accountId) {
      if (
        !clientKind(clientId) ||
        !identifier(grantId) ||
        !identifier(accountId)
      )
        return false;
      return operate((db) => {
        const row = exact(db, clientId, grantId);
        if (!row || row.revoked !== 0 || row.user_id !== accountId)
          return false;
        revoke(db, row.grant_digest);
        return true;
      });
    },
    async list(accountId) {
      if (!identifier(accountId)) return null;
      return operate((db, now) => {
        const account = db
          .prepare(
            `SELECT 1 FROM user_accounts account JOIN roles role ON role.key=account.role_key WHERE account.id=? AND ${activeAccount}`,
          )
          .get(accountId);
        if (!account || !liveRoleScope(db, accountId, ["library:read"]))
          return null;
        const items = [];
        const rows = db
          .prepare(
            "SELECT * FROM oauth_production_read_grants WHERE issuer_digest=? AND user_id=? AND revoked=0 ORDER BY refreshed_at_ms DESC,grant_digest LIMIT 101",
          )
          .all(issuerDigest, accountId);
        for (const row of rows.slice(0, 100)) {
          const selection = selected(db, row, now);
          if (selection)
            items.push(
              Object.freeze({
                id: row.grant_digest,
                clientKind: row.client_kind,
                scope: row.scope,
                ...(selection.additionalScopes.length
                  ? { additionalScopes: selection.additionalScopes }
                  : {}),
                createdAtMs: row.created_at_ms,
                refreshedAtMs: row.refreshed_at_ms,
                expiresAtMs: row.expires_at_ms,
                sources: Object.freeze(selection.sources),
              }),
            );
        }
        return Object.freeze({
          items: Object.freeze(items),
          truncated: rows.length > 100,
        });
      });
    },
    async revokeReference(accountId, id, sessionDigest) {
      if (
        !identifier(accountId) ||
        !reference(id) ||
        !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32
      )
        return false;
      const secret = Buffer.from(sessionDigest);
      try {
        return operate((db, now) => {
          const session = db
            .prepare(
              `SELECT session.id AS id FROM web_sessions session JOIN user_accounts account ON account.id=session.user_id JOIN roles role ON role.key=account.role_key WHERE session.user_id=? AND session.token_digest=? AND ${currentSession}`,
            )
            .get(accountId, secret, now, now, now);
          if (
            !session ||
            !readLiveSessionAssurance(db, session.id, accountId, now)
          )
            return false;
          const row = db
            .prepare(
              "SELECT 1 FROM oauth_production_read_grants WHERE issuer_digest=? AND grant_digest=? AND user_id=? AND revoked=0",
            )
            .get(issuerDigest, id, accountId);
          if (!row) return false;
          revoke(db, id);
          return true;
        });
      } finally {
        secret.fill(0);
      }
    },
    close() {
      closed = true;
    },
  });
}
