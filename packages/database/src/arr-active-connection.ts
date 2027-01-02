import {
  readCustomNativeWriteAuthority,
  readCustomCommandAuthority,
  type CustomCommandWebProof,
  customNativeRevisionSuffix,
  type CustomNativeOperation,
  type CustomNativeWebProof,
} from "./custom-native-authority.mjs";
import { readCustomSourceProofUnderSnapshot } from "./web-business-role.js";
import { readCustomLibrarySourceIds } from "./custom-role-authority.mjs";
import type { CustomSourceReadAuthorization } from "./web-business-role-contract.mjs";
import {
  productionNativeCommandBinding,
  checkProductionNativeCommandAuthority,
  productionNativeTargetedBatchBinding,
  checkProductionNativeTargetedBatchAuthority,
  isProductionNativeTargetedBatchAuthority,
  type ProductionNativeTargetedBatchAuthority,
  productionNativeReleaseGroupBinding,
  checkProductionNativeReleaseGroupAuthority,
  isProductionNativeReleaseGroupAuthority,
  type ProductionNativeReleaseGroupAuthority,
  type ProductionNativeCommandAuthority,
  type ProductionUpgradeDraftAuthority,
  type NativeCommandOperation,
  isProductionNativeAdditionAuthority,
  checkProductionNativeAdditionAuthority,
  type ProductionNativeAdditionAuthority,
  isProductionNativeMonitoringAuthority,
  checkProductionNativeMonitoringAuthority,
  type ProductionNativeMonitoringAuthority,
  isProductionNativeEpisodeModeAuthority,
  checkProductionNativeEpisodeModeAuthority,
  type ProductionNativeEpisodeModeAuthority,
  isProductionNativePolicyAuthority,
  checkProductionNativePolicyAuthority,
  type ProductionNativePolicyAuthority,
} from "./production-oauth-read-grant.mjs";
import { readLiveSessionAssurance } from "./mfa-policy-store.mjs";
import { recordAccountSecurityNotification } from "./local-account-security-events.js";
import { endHealthSourceObservation } from "./arr-health-alerts.js";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { type SecretEnvelopeContext } from "@arrpilot/security";
import {
  parseScheduledSearchDraft,
  type ScheduledSearchDraft,
  type ScheduledSearchDraftList,
  type ScheduledSearchDraftBinding,
} from "./scheduled-search-draft.js";
import { isSupportedWalEngine } from "./wal-maintenance.mjs";
import type {
  PrivateArrDraftBinding,
  ActiveArrSource,
  ActiveArrWriteBinding,
  TargetedSearchAccess,
  CommandMigrationReview,
} from "./startup-check.mjs";

type Open = (encoded: string, context: SecretEnvelopeContext) => Buffer | null;
const idPattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const epochPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const revisionPattern = /^[0-9a-f]{64}$/u;
const versionPattern = /^(?:\d{1,5}\.){3}\d{1,5}$/u;
const maxAge = 5 * 60_000;
const day = 86_400_000;
const hash = (fields: unknown[]) =>
  createHash("sha256").update(JSON.stringify(fields)).digest("hex");

function write<T>(canonical: string, work: (db: DatabaseSync) => T): T {
  const uri = pathToFileURL(canonical);
  uri.searchParams.set("mode", "rw");
  const db = new DatabaseSync(uri.href, {
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
    if (
      !isSupportedWalEngine(
        db.prepare("SELECT sqlite_version() AS version").get()?.version,
      ) ||
      db.prepare("PRAGMA journal_mode").get()?.journal_mode !== "wal"
    )
      throw Error("ARR_CONNECTION_WAL");
    db.exec("PRAGMA synchronous=FULL; BEGIN IMMEDIATE");
    const result = work(db);
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  } finally {
    db.close();
  }
}
function read<T>(canonical: string, work: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(canonical, {
    readOnly: true,
    allowExtension: false,
    timeout: 500,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF; BEGIN");
    return work(db);
  } finally {
    db.close();
  }
}
function signedInAdministrator(
  db: DatabaseSync,
  actor: string,
  digest: Uint8Array,
  now: number,
) {
  const row = db
    .prepare(
      `SELECT s.id AS session_id,s.created_at_ms AS created,s.last_activity_at_ms AS last,s.absolute_expires_at_ms AS expiry
    FROM web_sessions s JOIN user_accounts u ON u.id=s.user_id JOIN roles r ON r.key=u.role_key
    JOIN totp_factors f ON f.user_id=u.id AND f.confirmed_at_ms IS NOT NULL
    WHERE s.token_digest=? AND s.user_id=? AND s.revoked_at_ms IS NULL AND u.is_active=1
    AND r.key='administrator' AND r.is_builtin=1 LIMIT 1`,
    )
    .get(digest, actor);
  if (
    !row ||
    typeof row.session_id !== "string" ||
    readLiveSessionAssurance(db, row.session_id, actor, now) !== "mfa"
  )
    return false;
  const { created, last, expiry } = row;
  return (
    typeof created === "number" &&
    typeof last === "number" &&
    typeof expiry === "number" &&
    created > 0 &&
    last >= created &&
    last <= now &&
    expiry > now &&
    expiry - created <= 30 * day &&
    now - last < day
  );
}

/** Non-secret exact binding for a prospective rule review. The browser never
 * supplies an activation, epoch or profile digest. No native key is opened. */
export function readScheduledSearchDraftBindingUnderLease(
  canonical: string,
  actor: string,
  id: string,
  digest: Uint8Array,
): ScheduledSearchDraftBinding | null {
  if (
    typeof actor !== "string" ||
    typeof id !== "string" ||
    !idPattern.test(id) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  return read(canonical, (db) => {
    if (!signedInAdministrator(db, actor, digest, Date.now())) return null;
    const r = db
      .prepare(
        `SELECT i.kind,c.base_url AS url,c.api_key_envelope AS envelope,c.address,
      c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,t.write_epoch AS writeEpoch
      FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id
      JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=?
      JOIN arr_targeted_search_grants t ON t.user_id=g.user_id AND t.instance_id=g.instance_id AND t.activation_id=c.activation_id
      WHERE i.id=? AND i.is_enabled=1 AND g.level='write'
      AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
      )
      .get(actor, id);
    if (
      !r ||
      (r.kind !== "sonarr" && r.kind !== "radarr") ||
      typeof r.activationId !== "string" ||
      !epochPattern.test(r.activationId) ||
      typeof r.writeEpoch !== "string" ||
      !epochPattern.test(r.writeEpoch) ||
      typeof r.url !== "string" ||
      typeof r.envelope !== "string" ||
      typeof r.address !== "string" ||
      typeof r.version !== "string" ||
      typeof r.activated !== "number"
    )
      return null;
    return {
      sourceId: id,
      kind: r.kind,
      activationId: r.activationId,
      writeEpoch: r.writeEpoch,
      revision: hash([
        id,
        r.kind,
        r.url,
        r.envelope,
        r.address,
        String(r.activated),
        r.version,
        r.activationId,
      ]),
    };
  });
}

export function readProductionQualityUpgradeDraftBindingUnderLease(
  canonical: string,
  actor: string,
  source: string,
  authority: ProductionUpgradeDraftAuthority,
): ScheduledSearchDraftBinding | null {
  if (
    typeof actor !== "string" ||
    !idPattern.test(source) ||
    typeof authority !== "function"
  )
    return null;
  return read(canonical, (db) => {
    const first = authority(db, actor, source, Date.now()),
      last = authority(db, actor, source, Date.now());
    if (!first || !last || JSON.stringify(first) !== JSON.stringify(last))
      return null;
    return {
      sourceId: source,
      kind: "radarr",
      activationId: first.activationId,
      writeEpoch: first.writeEpoch,
      revision: first.revision,
    };
  });
}
/** Saving a disabled draft creates no scheduled-search authorization. Recheck
 * the current account, MFA session, activation and interactive write grant
 * before persisting. The draft is deliberately not exposed through a route. */
export function createScheduledSearchDraftUnderLease(
  canonical: string,
  actor: string,
  raw: unknown,
  digest: Uint8Array,
): ScheduledSearchDraft | null {
  return persistScheduledSearchDraft(canonical, actor, raw, digest);
}
/** Internal dedicated OAuth entry point: only one disabled film upgrade draft. */
export function createProductionQualityUpgradeDraftUnderLease(
  canonical: string,
  actor: string,
  raw: unknown,
  authority: ProductionUpgradeDraftAuthority,
): ScheduledSearchDraft | null {
  if (typeof authority !== "function") return null;
  return persistScheduledSearchDraft(canonical, actor, raw, authority);
}
function persistScheduledSearchDraft(
  canonical: string,
  actor: string,
  raw: unknown,
  auth: Uint8Array | ProductionUpgradeDraftAuthority,
): ScheduledSearchDraft | null {
  const config = parseScheduledSearchDraft(raw);
  const production = typeof auth === "function";
  if (
    !config ||
    typeof actor !== "string" ||
    (!production && (!(auth instanceof Uint8Array) || auth.length !== 32)) ||
    (production &&
      (config.mode !== "upgrade" ||
        config.targets.length !== 1 ||
        config.targets[0]?.target.kind !== "film" ||
        config.perRun !== 1 ||
        config.perDay !== 1))
  )
    return null;
  return write(canonical, (db) => {
    const now = Date.now();
    const first = production ? auth(db, actor, config.sourceId, now) : null;
    if (
      config.nextRunMs <= now ||
      (production
        ? !first ||
          first.activationId !== config.activationId ||
          first.writeEpoch !== config.writeEpoch
        : !signedInAdministrator(db, actor, auth, now))
    )
      return null;
    const binding = db
      .prepare(
        `
      SELECT i.kind FROM arr_instances i
      JOIN arr_instance_connections c ON c.instance_id=i.id
      JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=?
      JOIN arr_targeted_search_grants t ON t.user_id=g.user_id AND t.instance_id=g.instance_id
        AND t.activation_id=c.activation_id
      WHERE i.id=? AND i.is_enabled=1 AND g.level='write'
        AND c.activation_id=? AND t.write_epoch=?
        AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
    `,
      )
      .get(actor, config.sourceId, config.activationId, config.writeEpoch);
    if (
      !binding ||
      !["sonarr", "radarr"].includes(String(binding.kind)) ||
      config.targets.some(
        ({ target }) =>
          (binding.kind === "radarr") !== (target.kind === "film"),
      )
    )
      return null;
    const count = db
      .prepare(
        "SELECT count(*) AS n FROM arr_scheduled_search_drafts WHERE creator_id=? AND instance_id=? AND status='draft'",
      )
      .get(actor, config.sourceId)?.n;
    if (typeof count !== "number" || count >= 20) return null;
    const id = randomUUID();
    db.prepare(
      `INSERT INTO arr_scheduled_search_drafts
      (id,creator_id,instance_id,activation_id,write_epoch,mode,created_at_ms,next_run_ms,interval_ms,per_run,per_day,cooldown_ms)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      actor,
      config.sourceId,
      config.activationId,
      config.writeEpoch,
      config.mode,
      now,
      config.nextRunMs,
      config.intervalMs,
      config.perRun,
      config.perDay,
      config.cooldownMs,
    );
    const insert = db.prepare(`INSERT INTO arr_scheduled_search_draft_targets
      (draft_id,ordinal,target_key,target_kind,media_id,item_id,tmdb_id,season_number,episode_number,profile_revision,priority)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    for (const [
      ordinal,
      { key, target, profileRevision, priority },
    ] of config.targets.entries()) {
      if (target.kind === "film")
        insert.run(
          id,
          ordinal,
          key,
          target.kind,
          target.movieId,
          target.movieId,
          target.tmdbId,
          null,
          null,
          profileRevision,
          priority,
        );
      else
        insert.run(
          id,
          ordinal,
          key,
          target.kind,
          target.seriesId,
          target.episodeId,
          null,
          target.seasonNumber,
          target.episodeNumber,
          profileRevision,
          priority,
        );
    }
    if (production) {
      const last = auth(db, actor, config.sourceId, Date.now());
      if (!first || !last || JSON.stringify(first) !== JSON.stringify(last))
        throw Error("ARR_UPGRADE_DRAFT_AUTHORITY_CHANGED");
    }
    return {
      ...config,
      id,
      creatorId: actor,
      status: "draft",
      version: 1,
      createdAtMs: now,
      execution: "not-attempted",
    };
  });
}

/** Draft read does not expose a source to a caller whose activation or grant
 * has changed. Reconstruct the exact target identity and fail on corruption. */
export function readScheduledSearchDraftUnderLease(
  canonical: string,
  actor: string,
  id: string,
  digest: Uint8Array,
): ScheduledSearchDraft | null {
  if (
    typeof actor !== "string" ||
    typeof id !== "string" ||
    !epochPattern.test(id) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  return read(canonical, (db) => {
    if (!signedInAdministrator(db, actor, digest, Date.now())) return null;
    return readScheduledSearchDraftSnapshot(db, actor, id);
  });
}

/** Internal exact draft snapshot. The caller owns a verified database
 * transaction and is responsible for a separate session or scheduler consent
 * boundary. Never route this directly to a client. */
export function readScheduledSearchDraftSnapshot(
  db: DatabaseSync,
  actor: string,
  id: string,
): ScheduledSearchDraft | null {
  const d = db
    .prepare(
      `SELECT d.*,i.kind FROM arr_scheduled_search_drafts d
      JOIN arr_instances i ON i.id=d.instance_id AND i.is_enabled=1
      JOIN arr_instance_connections c ON c.instance_id=i.id AND c.activation_id=d.activation_id
      JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=d.creator_id AND g.level='write'
      JOIN arr_targeted_search_grants t ON t.instance_id=g.instance_id AND t.user_id=g.user_id
        AND t.activation_id=c.activation_id AND t.write_epoch=d.write_epoch
      WHERE d.id=? AND d.creator_id=? AND d.status='draft' AND NOT EXISTS(
        SELECT 1 FROM arr_instance_drafts p WHERE p.instance_id=i.id)`,
    )
    .get(id, actor);
  if (!d || d.version !== 1 || typeof d.created_at_ms !== "number") return null;
  const rows = db
    .prepare(
      `SELECT * FROM arr_scheduled_search_draft_targets WHERE draft_id=? ORDER BY ordinal LIMIT 26`,
    )
    .all(id);
  const config = parseScheduledSearchDraft({
    sourceId: d.instance_id,
    activationId: d.activation_id,
    writeEpoch: d.write_epoch,
    mode: d.mode,
    nextRunMs: d.next_run_ms,
    intervalMs: d.interval_ms,
    perRun: d.per_run,
    perDay: d.per_day,
    cooldownMs: d.cooldown_ms,
    targets: rows.map((r) => ({
      profileRevision: r.profile_revision,
      priority: r.priority,
      target:
        r.target_kind === "film"
          ? { kind: "film", movieId: r.media_id, tmdbId: r.tmdb_id }
          : {
              kind: "episode",
              seriesId: r.media_id,
              episodeId: r.item_id,
              seasonNumber: r.season_number,
              episodeNumber: r.episode_number,
            },
    })),
  });
  if (
    !config ||
    rows.some(
      (r, index) =>
        r.ordinal !== index ||
        r.target_key !== config.targets[index]?.key ||
        (d.kind === "radarr") !== (r.target_kind === "film"),
    ) ||
    !["sonarr", "radarr"].includes(String(d.kind))
  )
    return null;
  return {
    ...config,
    id,
    creatorId: actor,
    status: "draft",
    version: 1,
    createdAtMs: d.created_at_ms,
    execution: "not-attempted",
  };
}

/** Dedicated OAuth draft views expose only current owner-local singleton
 * upgrades, never active rules, other users or unbound sources. */
export function readProductionQualityUpgradeDraftUnderLease(
  canonical: string,
  actor: string,
  source: string,
  id: string,
  authority: ProductionUpgradeDraftAuthority,
): ScheduledSearchDraft | null {
  if (
    typeof actor !== "string" ||
    !idPattern.test(source) ||
    !epochPattern.test(id) ||
    typeof authority !== "function"
  )
    return null;
  return read(canonical, (db) => {
    const first = authority(db, actor, source, Date.now());
    if (!first) return null;
    const draft = readScheduledSearchDraftSnapshot(db, actor, id);
    if (
      !draft ||
      draft.sourceId !== source ||
      draft.mode !== "upgrade" ||
      draft.targets.length !== 1 ||
      draft.targets[0]?.target.kind !== "film" ||
      draft.perRun !== 1 ||
      draft.perDay !== 1 ||
      draft.activationId !== first.activationId ||
      draft.writeEpoch !== first.writeEpoch
    )
      return null;
    const last = authority(db, actor, source, Date.now());
    return last && JSON.stringify(first) === JSON.stringify(last)
      ? draft
      : null;
  });
}
export function listProductionQualityUpgradeDraftsUnderLease(
  canonical: string,
  actor: string,
  source: string,
  authority: ProductionUpgradeDraftAuthority,
): ScheduledSearchDraftList | null {
  if (
    typeof actor !== "string" ||
    !idPattern.test(source) ||
    typeof authority !== "function"
  )
    return null;
  return read(canonical, (db) => {
    const first = authority(db, actor, source, Date.now());
    if (!first) return null;
    const rows = db
      .prepare(
        `SELECT d.id,d.created_at_ms AS createdAtMs
      FROM arr_scheduled_search_drafts d WHERE creator_id=? AND instance_id=? AND status='draft'
      AND mode='upgrade' AND activation_id=? AND write_epoch=? AND per_run=1 AND per_day=1
      AND (SELECT count(*) FROM arr_scheduled_search_draft_targets WHERE draft_id=d.id)=1
      AND EXISTS(SELECT 1 FROM arr_scheduled_search_draft_targets WHERE draft_id=d.id AND target_kind='film')
      ORDER BY created_at_ms,id LIMIT 21`,
      )
      .all(actor, source, first.activationId, first.writeEpoch);
    if (rows.length > 20) return null;
    const result = [];
    for (const row of rows) {
      if (
        typeof row.id !== "string" ||
        !epochPattern.test(row.id) ||
        typeof row.createdAtMs !== "number"
      )
        return null;
      result.push({
        id: row.id,
        createdAtMs: row.createdAtMs,
        visibility: "current" as const,
      });
    }
    const last = authority(db, actor, source, Date.now());
    return last && JSON.stringify(first) === JSON.stringify(last)
      ? result
      : null;
  });
}
/** An owner can find and cancel their own stale drafts after a grant change.
 * The stale listing contains only an opaque ID and creation time, never
 * target/profile details, permissions or source credentials. */
export function listScheduledSearchDraftsUnderLease(
  canonical: string,
  actor: string,
  sourceId: string,
  digest: Uint8Array,
): ScheduledSearchDraftList | null {
  if (
    typeof actor !== "string" ||
    typeof sourceId !== "string" ||
    !idPattern.test(sourceId) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  return read(canonical, (db) => {
    if (!signedInAdministrator(db, actor, digest, Date.now())) return null;
    const rows = db
      .prepare(
        `SELECT d.id,d.created_at_ms,
       EXISTS(SELECT 1 FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id
         JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=d.creator_id AND g.level='write'
         JOIN arr_targeted_search_grants t ON t.instance_id=g.instance_id AND t.user_id=g.user_id
         WHERE i.id=d.instance_id AND i.is_enabled=1 AND c.activation_id=d.activation_id
         AND t.activation_id=c.activation_id AND t.write_epoch=d.write_epoch
         AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts p WHERE p.instance_id=i.id)) AS is_current
      FROM arr_scheduled_search_drafts d WHERE d.creator_id=? AND d.instance_id=? AND d.status='draft'
      ORDER BY d.created_at_ms,d.id LIMIT 21`,
      )
      .all(actor, sourceId);
    if (rows.length > 20) return null;
    const result: Array<ScheduledSearchDraftList[number]> = [];
    for (const r of rows) {
      if (
        typeof r.id !== "string" ||
        !epochPattern.test(r.id) ||
        typeof r.created_at_ms !== "number" ||
        !Number.isSafeInteger(r.created_at_ms) ||
        r.created_at_ms < 1 ||
        ![0, 1].includes(Number(r.is_current))
      )
        return null;
      result.push({
        id: r.id,
        createdAtMs: r.created_at_ms,
        visibility: r.is_current === 1 ? "current" : "stale",
      });
    }
    return result;
  });
}

/** Cancellation never requires continued source write access, but always
 * requires ownership and a current authenticated administrator session. */
export function cancelScheduledSearchDraftUnderLease(
  canonical: string,
  actor: string,
  id: string,
  digest: Uint8Array,
): boolean {
  if (
    typeof actor !== "string" ||
    typeof id !== "string" ||
    !epochPattern.test(id) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  return write(canonical, (db) => {
    if (!signedInAdministrator(db, actor, digest, Date.now())) return false;
    return (
      db
        .prepare(
          "UPDATE arr_scheduled_search_drafts SET status='cancelled',version=version+1 WHERE id=? AND creator_id=? AND status='draft' AND version=1 AND NOT EXISTS(SELECT 1 FROM arr_scheduled_search_rules r WHERE r.draft_id=arr_scheduled_search_drafts.id)",
        )
        .run(id, actor).changes === 1
    );
  });
}

/** A migration witness releases only an empty migration-created ledger.
 * Restored backups and even one historical receipt require independent
 * review, not a bypass. No source authorization, command or native read. */
function migrationReview(db: DatabaseSync): CommandMigrationReview | null {
  const gate = db
    .prepare(
      "SELECT write_hold,hold_reason FROM arr_command_ledger_state WHERE id=1",
    )
    .get();
  const witness = db
    .prepare(
      "SELECT reviewed_at_ms,evidence FROM arr_command_migration_review WHERE id=1",
    )
    .get();
  if (
    !gate ||
    (witness &&
      (witness.evidence !== "empty-migration-journal" ||
        typeof witness.reviewed_at_ms !== "number" ||
        !Number.isSafeInteger(witness.reviewed_at_ms) ||
        witness.reviewed_at_ms < 1))
  )
    return null;
  const reviewedAt = witness
    ? new Date(witness.reviewed_at_ms as number).toISOString()
    : null;
  if (gate.write_hold === 0 && gate.hold_reason === "fresh")
    return {
      state: witness ? "migration-reviewed" : "fresh",
      canConfirmEmptyMigration: false,
      reviewedAt,
    };
  if (gate.write_hold !== 1) return null;
  if (gate.hold_reason === "restored")
    return { state: "restored", canConfirmEmptyMigration: false, reviewedAt };
  if (gate.hold_reason !== "migration-review" || witness) return null;
  const history =
    db.prepare("SELECT 1 FROM arr_command_intents LIMIT 1").get() ||
    db.prepare("SELECT 1 FROM arr_movie_addition_intents LIMIT 1").get() ||
    db.prepare("SELECT 1 FROM arr_series_addition_intents LIMIT 1").get() ||
    db.prepare("SELECT 1 FROM arr_episode_monitoring_intents LIMIT 1").get() ||
    db.prepare("SELECT 1 FROM arr_movie_monitoring_intents LIMIT 1").get() ||
    db.prepare("SELECT 1 FROM arr_series_policy_intents LIMIT 1").get() ||
    db.prepare("SELECT 1 FROM arr_season_policy_intents LIMIT 1").get();
  return {
    state: "migration-review",
    canConfirmEmptyMigration: !history,
    reviewedAt: null,
  };
}
export function readCommandMigrationReviewUnderLease(
  canonical: string,
  actor: string,
  digest: Uint8Array,
) {
  if (
    typeof actor !== "string" ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  return read(canonical, (db) =>
    signedInAdministrator(db, actor, digest, Date.now())
      ? migrationReview(db)
      : null,
  );
}
export function confirmEmptyCommandMigrationReviewUnderLease(
  canonical: string,
  actor: string,
  digest: Uint8Array,
) {
  if (
    typeof actor !== "string" ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  return write(canonical, (db) => {
    const now = Date.now();
    if (
      !Number.isSafeInteger(now) ||
      now < 1 ||
      !signedInAdministrator(db, actor, digest, now)
    )
      return false;
    const review = migrationReview(db);
    if (
      review?.state !== "migration-review" ||
      !review.canConfirmEmptyMigration
    )
      return false;
    // The global gate + empty journal were observed in this same immediate
    // transaction; no send/reservation is admitted by this operation.
    db.prepare(
      "INSERT INTO arr_command_migration_review(id,reviewer_id,reviewed_at_ms,evidence) VALUES(1,?,?,'empty-migration-journal')",
    ).run(actor, now);
    const changed = db
      .prepare(
        "UPDATE arr_command_ledger_state SET write_hold=0,hold_reason='fresh' WHERE id=1 AND write_hold=1 AND hold_reason='migration-review' AND NOT EXISTS(SELECT 1 FROM arr_command_intents) AND NOT EXISTS(SELECT 1 FROM arr_movie_addition_intents) AND NOT EXISTS(SELECT 1 FROM arr_series_addition_intents) AND NOT EXISTS(SELECT 1 FROM arr_episode_monitoring_intents) AND NOT EXISTS(SELECT 1 FROM arr_movie_monitoring_intents) AND NOT EXISTS(SELECT 1 FROM arr_series_policy_intents) AND NOT EXISTS(SELECT 1 FROM arr_season_policy_intents)",
      )
      .run();
    if (changed.changes !== 1) throw Error("ARR_COMMAND_MIGRATION_REVIEW_CAS");
    return true;
  });
}

/** The production operator pin must also be a canonical private numeric
 * address at the persistence boundary. No TLS downgrade or public metadata IP. */
function isExplicitPrivateHttpAddress(address: string) {
  const family = isIP(address);
  if (family === 6) {
    const canonical = new URL("http://[" + address + "]/").hostname.slice(
      1,
      -1,
    );
    return (
      canonical === address &&
      /^fd[0-9a-f]{2}:/u.test(address) &&
      !address.startsWith("fd00:ec2:")
    );
  }
  if (family !== 4) return false;
  const [a, b] = address.split(".").map(Number);
  return (
    a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)
  );
}

/** Atomic local activation: signed-in administrator, exact tested draft,
 * mounted approval proof verified by application. No network inside transaction. */
export function activateArrConnectionUnderLease(
  canonical: string,
  actor: string,
  input: unknown,
  sessionDigest: Uint8Array,
): boolean {
  if (
    typeof input !== "object" ||
    input === null ||
    !(sessionDigest instanceof Uint8Array) ||
    sessionDigest.length !== 32
  )
    return false;
  const { id, revision, address, version, testedAt, productionPlainHttpRead } =
    input as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    typeof revision !== "string" ||
    !revisionPattern.test(revision) ||
    typeof address !== "string" ||
    !isIP(address) ||
    typeof version !== "string" ||
    !versionPattern.test(version) ||
    typeof testedAt !== "number" ||
    !Number.isSafeInteger(testedAt) ||
    (productionPlainHttpRead !== undefined && productionPlainHttpRead !== true)
  )
    return false;
  return write(canonical, (db) => {
    const now = Date.now();
    if (
      now < testedAt ||
      now - testedAt >= maxAge ||
      !signedInAdministrator(db, actor, sessionDigest, now)
    )
      return false;
    const draft = db
      .prepare(
        `SELECT i.kind,d.base_url AS url,d.api_key_envelope AS envelope
      FROM arr_instance_drafts d JOIN arr_instances i ON i.id=d.instance_id
      WHERE i.id=? AND i.is_enabled=0 AND NOT EXISTS(SELECT 1 FROM arr_instance_connections c WHERE c.instance_id=i.id)`,
      )
      .get(id);
    if (
      !draft ||
      (draft.kind !== "sonarr" && draft.kind !== "radarr") ||
      typeof draft.url !== "string" ||
      !(productionPlainHttpRead === true
        ? draft.url.startsWith("http://") &&
          isExplicitPrivateHttpAddress(address)
        : draft.url.startsWith("https://")) ||
      typeof draft.envelope !== "string" ||
      hash([id, draft.kind, draft.url, draft.envelope]) !== revision
    )
      return false;
    db.prepare("DELETE FROM arr_instance_grants WHERE instance_id=?").run(id);
    db.prepare("DELETE FROM arr_instance_drafts WHERE instance_id=?").run(id);
    db.prepare(
      "INSERT INTO arr_instance_connections VALUES (?,?,?,?,?,?,?)",
    ).run(id, draft.url, draft.envelope, address, version, now, randomUUID());
    db.prepare("UPDATE arr_instances SET is_enabled=1 WHERE id=?").run(id);
    db.prepare("INSERT INTO arr_instance_grants VALUES (?,?,'read')").run(
      actor,
      id,
    );
    recordAccountSecurityNotification(
      db,
      actor,
      "arr-read-grant-activated",
      now,
    );
    return true;
  });
}
/** Explicit source/epoch revocation invalidates scheduler consent and any
 * durable claimed run inside the same transaction. An admitted native result
 * can no longer be trusted as known after authorization changes. */
function suspendSchedulerForSource(
  db: DatabaseSync,
  sourceId: string,
  now: number,
  actor: string | null = null,
  epoch: string | null = null,
) {
  const filter =
    "instance_id=? AND (? IS NULL OR creator_id=?) AND (? IS NULL OR write_epoch=?)";
  const args = [sourceId, actor, actor, epoch, epoch] as const;
  const pending = `channel='scheduler' AND scheduler_run_id IN (SELECT run.id FROM arr_scheduled_search_runs run
    JOIN arr_scheduled_search_rules rule ON rule.id=run.rule_id WHERE rule.instance_id=? AND (? IS NULL OR rule.creator_id=?) AND (? IS NULL OR rule.write_epoch=?) AND run.state='claimed')`;
  db.prepare(
    `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
    SELECT id,?,CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
      CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,
      CASE state WHEN 'reserved' THEN 'actor' ELSE 'system' END FROM arr_command_intents WHERE ${pending} AND state IN ('reserved','dispatching')`,
  ).run(now, ...args);
  db.prepare(
    `UPDATE arr_command_intents SET state=CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
    reason=CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,updated_at_ms=? WHERE ${pending} AND state IN ('reserved','dispatching')`,
  ).run(now, ...args);
  db.prepare(
    `UPDATE arr_scheduled_search_runs SET state='uncertain',reason='authorization-changed',finished_at_ms=? WHERE state='claimed'
    AND rule_id IN (SELECT id FROM arr_scheduled_search_rules WHERE ${filter})`,
  ).run(now, ...args);
  db.prepare(
    `INSERT INTO arr_scheduled_search_rule_events(rule_id,observed_at_ms,status,reason,origin)
    SELECT id,?,'suspended','authorization-changed','system' FROM arr_scheduled_search_rules WHERE ${filter}
    AND (status='enabled' OR (status='suspended' AND next_run_ms IS NOT NULL))`,
  ).run(now, ...args);
  db.prepare(
    `UPDATE arr_scheduled_search_rules SET status='suspended',reason='authorization-changed',next_run_ms=NULL,updated_at_ms=?
    WHERE ${filter} AND (status='enabled' OR (status='suspended' AND next_run_ms IS NOT NULL))`,
  ).run(now, ...args);
}

/** Revoke only the target's execution capabilities on this source. Every
 * read token loses that source through the grant-change triggers; read stamps
 * contain the distinct source revision. Do not disturb unrelated sources. */
export function revokeAccountSourceAuthoritiesWithinWriter(
  db: DatabaseSync,
  actor: string,
  sourceId: string,
  now: number,
) {
  if (
    !db.isTransaction ||
    !actor ||
    !idPattern.test(sourceId) ||
    !Number.isSafeInteger(now) ||
    now < 1
  )
    throw Error("SOURCE_AUTHORITY_WRITER");
  suspendSchedulerForSource(db, sourceId, now, actor);
  db.prepare(
    `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
    SELECT id,MAX(updated_at_ms,?),CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
      CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,
      CASE state WHEN 'reserved' THEN 'actor' ELSE 'system' END FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND state IN ('reserved','dispatching')`,
  ).run(now, actor, sourceId);
  db.prepare(
    `UPDATE arr_command_intents SET state=CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
    reason=CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,updated_at_ms=MAX(updated_at_ms,?) WHERE creator_id=? AND instance_id=? AND state IN ('reserved','dispatching')`,
  ).run(now, actor, sourceId);
  db.prepare(
    `UPDATE arr_monitoring_automation_runs SET state=CASE WHEN child_id IS NULL THEN 'suspended' ELSE 'unknown' END,reason='authorization-changed',finished_at_ms=MAX(claimed_at_ms,?)
    WHERE state='claimed' AND rule_id IN (SELECT id FROM arr_monitoring_automation_rules WHERE creator_id=? AND instance_id=?)`,
  ).run(now, actor, sourceId);
  db.prepare(
    `INSERT INTO arr_monitoring_automation_events(rule_id,observed_at_ms,status,reason,origin)
    SELECT id,MAX(updated_at_ms,?),'suspended','operator-pause','system' FROM arr_monitoring_automation_rules WHERE creator_id=? AND instance_id=? AND status='scheduled'`,
  ).run(now, actor, sourceId);
  db.prepare(
    "UPDATE arr_monitoring_automation_rules SET status='suspended',reason='operator-pause',next_check_ms=NULL,updated_at_ms=MAX(updated_at_ms,?) WHERE creator_id=? AND instance_id=? AND status='scheduled'",
  ).run(now, actor, sourceId);
  for (const table of [
    "arr_targeted_search_grants",
    "arr_release_grab_grants",
    "arr_movie_addition_grants",
    "arr_series_addition_grants",
    "arr_episode_monitoring_grants",
    "arr_movie_monitoring_grants",
    "arr_series_policy_grants",
    "arr_season_policy_grants",
  ])
    db.prepare(
      "DELETE FROM " + table + " WHERE user_id=? AND instance_id=?",
    ).run(actor, sourceId);
  db.prepare(
    "UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL WHERE status='enabled' AND goal_id IN (SELECT g.id FROM library_quality_goals g JOIN library_quality_goal_targets t ON t.goal_id=g.id WHERE g.creator_id=? AND t.source_id=?)",
  ).run(actor, sourceId);
  db.prepare(
    "DELETE FROM arr_calendar_subscriptions WHERE owner_id=? AND (sonarr_source_id=? OR radarr_source_id=?)",
  ).run(actor, sourceId, sourceId);
}

/** Role transitions invalidate existing execution capabilities; do not turn
 * a role edit into automatic native approval. Preserve ordinary source grants
 * independently; cancel undispatched work and mark admitted outcomes unknown. */
export function revokeAccountRoleAuthoritiesWithinWriter(
  db: DatabaseSync,
  actor: string,
  now: number,
) {
  if (!db.isTransaction || !actor || !Number.isSafeInteger(now) || now < 1)
    throw Error("ROLE_AUTHORITY_WRITER");
  const sources = db
    .prepare(
      "SELECT instance_id AS id FROM arr_instance_grants WHERE user_id=? UNION SELECT instance_id AS id FROM arr_scheduled_search_rules WHERE creator_id=? AND instance_id IS NOT NULL",
    )
    .all(actor, actor);
  for (const row of sources)
    if (typeof row.id === "string")
      suspendSchedulerForSource(db, row.id, now, actor);
  db.prepare(
    `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
    SELECT id,MAX(updated_at_ms,?),CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
      CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,
      CASE state WHEN 'reserved' THEN 'actor' ELSE 'system' END FROM arr_command_intents WHERE creator_id=? AND state IN ('reserved','dispatching')`,
  ).run(now, actor);
  db.prepare(
    `UPDATE arr_command_intents SET state=CASE state WHEN 'reserved' THEN 'cancelled-before-dispatch' ELSE 'outcome-unknown' END,
    reason=CASE state WHEN 'reserved' THEN 'actor-cancelled' ELSE 'authorization-changed' END,updated_at_ms=MAX(updated_at_ms,?) WHERE creator_id=? AND state IN ('reserved','dispatching')`,
  ).run(now, actor);
  db.prepare(
    `UPDATE arr_monitoring_automation_runs SET state=CASE WHEN child_id IS NULL THEN 'suspended' ELSE 'unknown' END,reason='authorization-changed',finished_at_ms=MAX(claimed_at_ms,?)
    WHERE state='claimed' AND rule_id IN (SELECT id FROM arr_monitoring_automation_rules WHERE creator_id=?)`,
  ).run(now, actor);
  db.prepare(
    "UPDATE arr_monitoring_automation_rules SET status='suspended',reason='operator-pause',next_check_ms=NULL,updated_at_ms=MAX(updated_at_ms,?) WHERE creator_id=? AND status='scheduled'",
  ).run(now, actor);
  for (const table of [
    "arr_targeted_search_grants",
    "arr_release_grab_grants",
    "arr_movie_addition_grants",
    "arr_series_addition_grants",
    "arr_episode_monitoring_grants",
    "arr_movie_monitoring_grants",
    "arr_series_policy_grants",
    "arr_season_policy_grants",
  ])
    db.prepare("DELETE FROM " + table + " WHERE user_id=?").run(actor);
  db.prepare(
    "UPDATE library_quality_goal_schedules SET status='suspended',reason='authority-changed',version=min(2147483647,version+1),next_due_at_ms=NULL,claim_id=NULL,claimed_at_ms=NULL WHERE status='enabled' AND goal_id IN (SELECT id FROM library_quality_goals WHERE creator_id=?)",
  ).run(actor);
  db.prepare("DELETE FROM arr_calendar_subscriptions WHERE owner_id=?").run(
    actor,
  );
  db.prepare(
    "UPDATE web_sessions SET revoked_at_ms=MAX(last_activity_at_ms,?) WHERE user_id=? AND revoked_at_ms IS NULL",
  ).run(now, actor);
  db.prepare("UPDATE oauth_read_consents SET revoked=1 WHERE user_id=?").run(
    actor,
  );
  db.prepare("DELETE FROM oauth_read_consent_sources WHERE user_id=?").run(
    actor,
  );
  db.prepare(
    "UPDATE oauth_production_read_grants SET revoked=1 WHERE user_id=?",
  ).run(actor);
  db.prepare("DELETE FROM oauth_production_read_sources WHERE user_id=?").run(
    actor,
  );
  db.prepare(
    "DELETE FROM password_reset_links WHERE target_id=? OR issuer_id=?",
  ).run(actor, actor);
}
export function disableArrConnectionUnderLease(
  canonical: string,
  actor: string,
  id: string,
  digest: Uint8Array,
): boolean {
  if (
    !idPattern.test(id) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  return write(canonical, (db) => {
    if (!signedInAdministrator(db, actor, digest, Date.now())) return false;
    const row = db
      .prepare(
        "SELECT base_url AS url,api_key_envelope AS envelope FROM arr_instance_connections WHERE instance_id=?",
      )
      .get(id);
    if (!row || typeof row.url !== "string" || typeof row.envelope !== "string")
      return false;
    const now = Date.now();
    suspendSchedulerForSource(db, id, now);
    endHealthSourceObservation(db, id, now);
    for (const grant of db
      .prepare(
        "SELECT user_id FROM arr_instance_grants WHERE instance_id=? AND level IN ('read','write')",
      )
      .all(id)) {
      if (typeof grant.user_id === "string")
        recordAccountSecurityNotification(
          db,
          grant.user_id,
          "arr-source-grant-revoked",
          now,
        );
    }
    db.prepare("DELETE FROM arr_instance_grants WHERE instance_id=?").run(id);
    db.prepare("UPDATE arr_instances SET is_enabled=0 WHERE id=?").run(id);
    db.prepare("DELETE FROM arr_instance_connections WHERE instance_id=?").run(
      id,
    );
    db.prepare(
      "INSERT INTO arr_instance_drafts (instance_id,base_url,api_key_envelope) VALUES (?,?,?)",
    ).run(id, row.url, row.envelope);
    return true;
  });
}
export function readActiveArrMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  digest: Uint8Array,
  open: Open,
  revision?: string,
  requireWrite = false,
  expectedWriteEpoch?: string,
  customRead?: CustomSourceReadAuthorization,
  customCommand?: CustomCommandWebProof,
): PrivateArrDraftBinding | ActiveArrWriteBinding | Buffer | null {
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32 ||
    typeof open !== "function" ||
    (requireWrite &&
      revision !== undefined &&
      (typeof expectedWriteEpoch !== "string" ||
        !epochPattern.test(expectedWriteEpoch)))
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const row = db
        .prepare(
          `
      SELECT i.id, i.kind, c.base_url AS baseUrl, c.api_key_envelope AS envelope,
        c.activated_at_ms AS activated, c.version,c.activation_id AS activationId, g.level AS level, r.key AS role, r.is_builtin AS builtin, t.write_epoch AS writeEpoch
      FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
      JOIN arr_instance_grants g ON g.instance_id=i.id
      JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
      LEFT JOIN arr_targeted_search_grants t ON t.instance_id=i.id AND t.user_id=u.id AND t.activation_id=c.activation_id
      WHERE i.id=? AND i.is_enabled=1 AND c.base_url=? AND c.address=?
        AND u.id=? AND u.is_active=1 AND g.level IN ('read','write')
        AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
      LIMIT 1`,
        )
        .get(id, url, address, actor);
      if (
        !row ||
        (row.kind !== "sonarr" && row.kind !== "radarr") ||
        (requireWrite &&
          (row.level !== "write" ||
            row.role === "observer" ||
            typeof row.writeEpoch !== "string" ||
            !epochPattern.test(row.writeEpoch) ||
            (expectedWriteEpoch !== undefined &&
              row.writeEpoch !== expectedWriteEpoch))) ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string"
      )
        return null;
      let roleStamp: readonly unknown[] = [];
      if (row.builtin === 1) {
        if (
          !["administrator", "user", "observer"].includes(String(row.role)) ||
          customRead ||
          customCommand
        )
          return null;
      } else if (requireWrite) {
        if (
          row.builtin !== 0 ||
          customRead ||
          customCommand?.operation !== "targeted-search"
        )
          return null;
        const authority = readCustomCommandAuthority(
          db,
          actor,
          id,
          customCommand,
          true,
          expectedWriteEpoch,
        );
        if (
          !authority ||
          authority.activationId !== row.activationId ||
          authority.writeEpoch !== row.writeEpoch
        )
          return null;
        roleStamp = customNativeRevisionSuffix(authority);
      } else {
        if (row.builtin !== 0 || customCommand || !customRead) return null;
        const authorized = readCustomSourceProofUnderSnapshot(
          db,
          actor,
          id,
          customRead,
        );
        if (
          !authorized ||
          authorized.authority.activationId !== row.activationId
        )
          return null;
        roleStamp = authorized.stampSuffix;
      }
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
        ...roleStamp,
      ]);
      if (revision !== undefined && stamp !== revision) return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (key === null) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), digest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: row.kind,
          baseUrl: row.baseUrl,
          revision: stamp,
          ...(requireWrite ? { writeEpoch: row.writeEpoch as string } : {}),
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (error) {
    (handed as Buffer | null)?.fill(0);
    throw error;
  }
}
/** Local explicit source-capability lifecycle. The caller first matches the
 * server pin and shows the separate command-side-effect confirmation.
 * The SQLite transaction binds a fresh MFA session, activation revision,
 * actor and expected approval epoch. No request contacts a native endpoint. */
export function readTargetedSearchAccessUnderLease(
  canonical: string,
  actor: string,
  id: string,
): TargetedSearchAccess | null {
  if (typeof actor !== "string" || !idPattern.test(id)) return null;
  return read(canonical, (db) => {
    const row = db
      .prepare(
        `SELECT c.base_url AS url,c.api_key_envelope AS envelope,c.address,c.version,
      c.activated_at_ms AS activated,c.activation_id AS activationId,i.kind,g.level,t.write_epoch AS epoch
      FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
      JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id
      JOIN roles r ON r.key=u.role_key
      LEFT JOIN arr_targeted_search_grants t ON t.user_id=u.id AND t.instance_id=i.id AND t.activation_id=c.activation_id
      WHERE i.id=? AND u.id=? AND i.is_enabled=1 AND u.is_active=1
      AND r.key='administrator' AND r.is_builtin=1 AND g.level IN ('read','write')
      AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
      )
      .get(id, actor);
    if (
      !row ||
      !["sonarr", "radarr"].includes(String(row.kind)) ||
      typeof row.url !== "string" ||
      typeof row.envelope !== "string" ||
      (row.epoch !== null &&
        (typeof row.epoch !== "string" || !epochPattern.test(row.epoch))) ||
      (row.epoch !== null) !== (row.level === "write")
    )
      return null;
    return Object.freeze({
      revision: hash([
        id,
        row.kind,
        row.url,
        row.envelope,
        row.address,
        String(row.activated),
        row.version,
        row.activationId,
      ]),
      writeEpoch: row.epoch as string | null,
      enabled: row.epoch !== null,
    });
  });
}
export function changeTargetedSearchAccessUnderLease(
  canonical: string,
  actor: string,
  input: unknown,
  digest: Uint8Array,
): boolean {
  if (
    typeof input !== "object" ||
    input === null ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  const value = input as Record<string, unknown>,
    { id, revision, expectedEpoch, enable } = value;
  if (
    Object.keys(value).length !== 4 ||
    typeof id !== "string" ||
    !idPattern.test(id) ||
    typeof revision !== "string" ||
    !revisionPattern.test(revision) ||
    typeof enable !== "boolean" ||
    (expectedEpoch !== null &&
      (typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch))) ||
    (expectedEpoch === null) !== enable
  )
    return false;
  return write(canonical, (db) => {
    const now = Date.now();
    if (!signedInAdministrator(db, actor, digest, now)) return false;
    const row = db
      .prepare(
        `SELECT c.base_url AS url,c.api_key_envelope AS envelope,c.address,c.version,
      c.activated_at_ms AS activated,c.activation_id AS activationId,i.kind,g.level,t.write_epoch AS epoch
      FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
      JOIN arr_instance_grants g ON g.instance_id=i.id
      LEFT JOIN arr_targeted_search_grants t ON t.user_id=g.user_id AND t.instance_id=i.id AND t.activation_id=c.activation_id
      WHERE i.id=? AND g.user_id=? AND i.is_enabled=1 AND g.level IN ('read','write')
      AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
      )
      .get(id, actor);
    if (
      !row ||
      !["sonarr", "radarr"].includes(String(row.kind)) ||
      typeof row.url !== "string" ||
      !row.url.startsWith("https://") ||
      typeof row.envelope !== "string" ||
      typeof row.activationId !== "string" ||
      !epochPattern.test(row.activationId) ||
      row.epoch !== expectedEpoch ||
      (enable ? row.level !== "read" : row.level !== "write") ||
      hash([
        id,
        row.kind,
        row.url,
        row.envelope,
        row.address,
        String(row.activated),
        row.version,
        row.activationId,
      ]) !== revision
    )
      return false;
    if (enable) {
      db.prepare(
        "INSERT INTO arr_targeted_search_grants(user_id,instance_id,activation_id,write_epoch,approved_at_ms) VALUES(?,?,?,?,?)",
      ).run(actor, id, row.activationId, randomUUID(), now);
      db.prepare(
        "UPDATE arr_instance_grants SET level='write' WHERE user_id=? AND instance_id=? AND level='read'",
      ).run(actor, id);
      recordAccountSecurityNotification(
        db,
        actor,
        "arr-write-grant-activated",
        now,
      );
    } else {
      // In-flight intents of this approval can never be resumed after a
      // revoke/re-enable. Reserved work was not sent; claimed dispatch is
      // uncertain until independently reconciled.
      db.prepare(
        `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
        SELECT id,?,'cancelled-before-dispatch','actor-cancelled','actor'
        FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND targeted_write_epoch=? AND state='reserved'`,
      ).run(now, actor, id, expectedEpoch);
      db.prepare(
        `UPDATE arr_command_intents SET state='cancelled-before-dispatch',reason='actor-cancelled',updated_at_ms=?
        WHERE creator_id=? AND instance_id=? AND targeted_write_epoch=? AND state='reserved'`,
      ).run(now, actor, id, expectedEpoch);
      db.prepare(
        `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
        SELECT id,?,'outcome-unknown','authorization-changed','system'
        FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND targeted_write_epoch=? AND state='dispatching'`,
      ).run(now, actor, id, expectedEpoch);
      db.prepare(
        `UPDATE arr_command_intents SET state='outcome-unknown',reason='authorization-changed',updated_at_ms=?
        WHERE creator_id=? AND instance_id=? AND targeted_write_epoch=? AND state='dispatching'`,
      ).run(now, actor, id, expectedEpoch);
      suspendSchedulerForSource(db, id, now, actor, expectedEpoch as string);
      db.prepare(
        "DELETE FROM arr_targeted_search_grants WHERE user_id=? AND instance_id=? AND write_epoch=?",
      ).run(actor, id, expectedEpoch);
      db.prepare(
        "UPDATE arr_instance_grants SET level='read' WHERE user_id=? AND instance_id=? AND level='write'",
      ).run(actor, id);
      recordAccountSecurityNotification(
        db,
        actor,
        "arr-write-grant-revoked",
        now,
      );
    }
    return true;
  });
}
type ReleaseGrabAccess = Readonly<{
  id: string;
  revision: string;
  activationId: string;
  writeEpoch: string | null;
  enabled: boolean;
  writeHeld: boolean;
}>;
/** Dedicated, administrator/MFA scoped approval. No generic write level
 * elevation, no targeted-search epoch reuse and no route exposing it yet. */
function releaseGrabAccessInSnapshot(
  db: DatabaseSync,
  actor: string,
  id: string,
  digest: Uint8Array,
  now: number,
  customCommand?: CustomCommandWebProof,
): ReleaseGrabAccess | null {
  const custom =
    customCommand === undefined
      ? null
      : customCommand.operation === "release-grab" &&
          customCommand.sessionDigest.every((v, i) => v === digest[i])
        ? readCustomCommandAuthority(db, actor, id, customCommand, true)
        : null;
  if (
    customCommand !== undefined
      ? !custom
      : !signedInAdministrator(db, actor, digest, now)
  )
    return null;
  const row = db
    .prepare(
      `SELECT c.base_url AS url,c.api_key_envelope AS envelope,c.address,c.version,
    c.activated_at_ms AS activated,c.activation_id AS activationId,i.kind,rg.write_epoch AS epoch
    FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
    JOIN arr_instance_grants g ON g.instance_id=i.id
    LEFT JOIN arr_release_grab_grants rg ON rg.user_id=g.user_id AND rg.instance_id=i.id AND rg.activation_id=c.activation_id
    WHERE i.id=? AND g.user_id=? AND i.is_enabled=1 AND g.level IN ('read','write')
    AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)`,
    )
    .get(id, actor);
  if (
    !row ||
    !(
      (row.kind === "sonarr" && row.version === "4.0.20.3014") ||
      (row.kind === "radarr" && row.version === "7.0.3.10918")
    ) ||
    typeof row.url !== "string" ||
    !row.url.startsWith("https://") ||
    typeof row.envelope !== "string" ||
    typeof row.activationId !== "string" ||
    !epochPattern.test(row.activationId) ||
    !(
      row.epoch === null ||
      (typeof row.epoch === "string" && epochPattern.test(row.epoch))
    )
  )
    return null;
  if (
    custom &&
    (custom.activationId !== row.activationId ||
      custom.writeEpoch !== row.epoch)
  )
    return null;
  return {
    id,
    revision: hash([
      id,
      row.kind,
      row.url,
      row.envelope,
      row.address,
      String(row.activated),
      row.version,
      row.activationId,
      ...(custom ? customNativeRevisionSuffix(custom) : []),
    ]),
    activationId: row.activationId,
    writeEpoch: row.epoch,
    enabled: row.epoch !== null,
    writeHeld:
      db
        .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
        .get()?.write_hold !== 0,
  };
}
export function readReleaseGrabAccessUnderLease(
  canonical: string,
  actor: string,
  id: string,
  digest: Uint8Array,
  customCommand?: CustomCommandWebProof,
): ReleaseGrabAccess | null {
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return null;
  return read(canonical, (db) =>
    releaseGrabAccessInSnapshot(
      db,
      actor,
      id,
      digest,
      Date.now(),
      customCommand,
    ),
  );
}
/** Key material belongs to the exact approved actor/activation/epoch and
 * server pin. The raw key is never opened for a revoked or unverified grant. */
export function readActiveReleaseGrabKeyUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  open: Open,
  revision: string,
  activationId: string,
  writeEpoch: string,
  sessionDigest: Uint8Array,
  customCommand?: CustomCommandWebProof,
): Buffer | null {
  if (
    typeof id !== "string" ||
    !idPattern.test(id) ||
    typeof url !== "string" ||
    typeof address !== "string" ||
    typeof open !== "function" ||
    !revisionPattern.test(revision) ||
    !epochPattern.test(activationId) ||
    !epochPattern.test(writeEpoch) ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    !(sessionDigest instanceof Uint8Array) ||
    sessionDigest.length !== 32
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const access = releaseGrabAccessInSnapshot(
        db,
        actor,
        id,
        sessionDigest,
        Date.now(),
        customCommand,
      );
      if (
        !access?.enabled ||
        access.writeHeld ||
        access.revision !== revision ||
        access.activationId !== activationId ||
        access.writeEpoch !== writeEpoch
      )
        return null;
      const row = db
        .prepare(
          "SELECT api_key_envelope AS envelope FROM arr_instance_connections WHERE instance_id=? AND base_url=? AND address=? AND activation_id=?",
        )
        .get(id, url, address, activationId);
      if (!row || typeof row.envelope !== "string") return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        handed = key;
        return key;
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (error) {
    (handed as Buffer | null)?.fill(0);
    throw error;
  }
}
export function changeReleaseGrabAccessUnderLease(
  canonical: string,
  actor: string,
  input: unknown,
  digest: Uint8Array,
): boolean {
  if (
    typeof input !== "object" ||
    input === null ||
    !(digest instanceof Uint8Array) ||
    digest.length !== 32
  )
    return false;
  const value = input as Record<string, unknown>,
    { id, revision, expectedEpoch, enable } = value;
  if (
    Object.keys(value).length !== 4 ||
    typeof id !== "string" ||
    !idPattern.test(id) ||
    typeof revision !== "string" ||
    !revisionPattern.test(revision) ||
    typeof enable !== "boolean" ||
    (expectedEpoch !== null &&
      (typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch))) ||
    (expectedEpoch === null) !== enable
  )
    return false;
  return write(canonical, (db) => {
    const now = Date.now(),
      access = releaseGrabAccessInSnapshot(db, actor, id, digest, now);
    if (
      !access ||
      access.revision !== revision ||
      access.writeEpoch !== expectedEpoch ||
      (enable && access.writeHeld)
    )
      return false;
    if (enable) {
      db.prepare(
        "INSERT INTO arr_release_grab_grants(user_id,instance_id,activation_id,write_epoch,approved_at_ms) VALUES(?,?,?,?,?)",
      ).run(actor, id, access.activationId, randomUUID(), now);
      recordAccountSecurityNotification(
        db,
        actor,
        "arr-write-grant-activated",
        now,
      );
    } else {
      db.prepare(
        `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
       SELECT id,?,'cancelled-before-dispatch','actor-cancelled','actor' FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND operation='release-grab' AND release_grab_write_epoch=? AND state='reserved'`,
      ).run(now, actor, id, expectedEpoch as string);
      db.prepare(
        `UPDATE arr_command_intents SET state='cancelled-before-dispatch',reason='actor-cancelled',updated_at_ms=? WHERE creator_id=? AND instance_id=? AND operation='release-grab' AND release_grab_write_epoch=? AND state='reserved'`,
      ).run(now, actor, id, expectedEpoch as string);
      db.prepare(
        `INSERT INTO arr_command_events(command_id,observed_at_ms,state,reason,origin)
       SELECT id,?,'outcome-unknown','authorization-changed','system' FROM arr_command_intents WHERE creator_id=? AND instance_id=? AND operation='release-grab' AND release_grab_write_epoch=? AND state='dispatching'`,
      ).run(now, actor, id, expectedEpoch as string);
      db.prepare(
        `UPDATE arr_command_intents SET state='outcome-unknown',reason='authorization-changed',updated_at_ms=? WHERE creator_id=? AND instance_id=? AND operation='release-grab' AND release_grab_write_epoch=? AND state='dispatching'`,
      ).run(now, actor, id, expectedEpoch as string);
      db.prepare(
        "DELETE FROM arr_release_grab_grants WHERE user_id=? AND instance_id=? AND write_epoch=?",
      ).run(actor, id, expectedEpoch as string);
      recordAccountSecurityNotification(
        db,
        actor,
        "arr-write-grant-revoked",
        now,
      );
    }
    return true;
  });
}
export function listActiveArrSourcesUnderLease(
  canonical: string,
  actor: string,
): readonly ActiveArrSource[] {
  return read(canonical, (db) => {
    const customIds = readCustomLibrarySourceIds(db, actor);
    if (customIds !== null) {
      const ids = new Set(customIds);
      // Do not advertise write/native capabilities before the corresponding
      // operation-specific permission and write epoch gates are wired.
      const rows = db
        .prepare(
          `SELECT i.id,i.kind,i.name,c.version FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id WHERE g.user_id=? AND i.is_enabled=1 AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) ORDER BY i.name COLLATE NOCASE,i.id LIMIT 101`,
        )
        .all(actor);
      return rows.flatMap((r) =>
        ids.has(String(r.id)) &&
        (r.kind === "sonarr" || r.kind === "radarr") &&
        typeof r.id === "string" &&
        typeof r.name === "string" &&
        typeof r.version === "string"
          ? [
              {
                id: r.id,
                kind: r.kind,
                name: r.name,
                version: r.version,
                state: "active-read-only" as const,
              },
            ]
          : [],
      );
    }
    return db
      .prepare(
        `
      SELECT i.id,i.kind,i.name,c.version,g.level,r.key AS role,t.write_epoch AS writeEpoch,a.write_epoch AS movieAdditionEpoch,sa.write_epoch AS seriesAdditionEpoch,em.write_epoch AS episodeMonitoringEpoch,mm.write_epoch AS movieMonitoringEpoch,sp.write_epoch AS seriesMonitoringPolicyEpoch,sep.write_epoch AS seasonMonitoringPolicyEpoch,rg.write_epoch AS releaseGrabEpoch FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id
      JOIN arr_instance_grants g ON g.instance_id=i.id JOIN user_accounts u ON u.id=g.user_id JOIN roles r ON r.key=u.role_key
      LEFT JOIN arr_targeted_search_grants t ON t.instance_id=i.id AND t.user_id=u.id AND t.activation_id=c.activation_id
      LEFT JOIN arr_movie_addition_grants a ON a.instance_id=i.id AND a.user_id=u.id AND a.activation_id=c.activation_id
      LEFT JOIN arr_series_addition_grants sa ON sa.instance_id=i.id AND sa.user_id=u.id AND sa.activation_id=c.activation_id
      LEFT JOIN arr_episode_monitoring_grants em ON em.instance_id=i.id AND em.user_id=u.id AND em.activation_id=c.activation_id
      LEFT JOIN arr_movie_monitoring_grants mm ON mm.instance_id=i.id AND mm.user_id=u.id AND mm.activation_id=c.activation_id
      LEFT JOIN arr_series_policy_grants sp ON sp.instance_id=i.id AND sp.user_id=u.id AND sp.activation_id=c.activation_id
      LEFT JOIN arr_season_policy_grants sep ON sep.instance_id=i.id AND sep.user_id=u.id AND sep.activation_id=c.activation_id
      LEFT JOIN arr_release_grab_grants rg ON rg.instance_id=i.id AND rg.user_id=u.id AND rg.activation_id=c.activation_id
      AND EXISTS(SELECT 1 FROM arr_command_ledger_state gate WHERE gate.id=1 AND gate.write_hold=0)
      WHERE i.is_enabled=1 AND u.id=? AND u.is_active=1 AND r.is_builtin=1
      AND r.key IN ('administrator','user','observer') AND g.level IN ('read','write')
      AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id)
      ORDER BY i.name COLLATE NOCASE,i.id LIMIT 101`,
      )
      .all(actor)
      .flatMap((r) =>
        (r.kind === "sonarr" || r.kind === "radarr") &&
        typeof r.id === "string" &&
        typeof r.name === "string" &&
        typeof r.version === "string"
          ? [
              {
                id: r.id,
                kind: r.kind,
                name: r.name,
                version: r.version,
                ...(r.kind === "radarr" &&
                r.role === "administrator" &&
                typeof r.movieAdditionEpoch === "string" &&
                epochPattern.test(r.movieAdditionEpoch)
                  ? { movieAdditionEnabled: true as const }
                  : {}),
                ...(r.kind === "sonarr" &&
                r.role === "administrator" &&
                typeof r.seriesAdditionEpoch === "string" &&
                epochPattern.test(r.seriesAdditionEpoch)
                  ? { seriesAdditionEnabled: true as const }
                  : {}),
                ...(r.kind === "sonarr" &&
                r.role === "administrator" &&
                typeof r.episodeMonitoringEpoch === "string" &&
                epochPattern.test(r.episodeMonitoringEpoch)
                  ? { episodeMonitoringEnabled: true as const }
                  : {}),
                ...(r.kind === "radarr" &&
                r.role === "administrator" &&
                typeof r.movieMonitoringEpoch === "string" &&
                epochPattern.test(r.movieMonitoringEpoch)
                  ? { movieMonitoringEnabled: true as const }
                  : {}),
                ...(r.kind === "sonarr" &&
                r.role === "administrator" &&
                typeof r.seriesMonitoringPolicyEpoch === "string" &&
                epochPattern.test(r.seriesMonitoringPolicyEpoch)
                  ? { seriesMonitoringPolicyEnabled: true as const }
                  : {}),
                ...(r.kind === "sonarr" &&
                r.role === "administrator" &&
                typeof r.seasonMonitoringPolicyEpoch === "string" &&
                epochPattern.test(r.seasonMonitoringPolicyEpoch)
                  ? { seasonMonitoringPolicyEnabled: true as const }
                  : {}),
                ...(r.role === "administrator" &&
                ((r.kind === "sonarr" && r.version === "4.0.20.3014") ||
                  (r.kind === "radarr" && r.version === "7.0.3.10918")) &&
                typeof r.releaseGrabEpoch === "string" &&
                epochPattern.test(r.releaseGrabEpoch)
                  ? { releaseGrabEnabled: true as const }
                  : {}),
                state:
                  r.level === "write" &&
                  r.role !== "observer" &&
                  typeof r.writeEpoch === "string" &&
                  epochPattern.test(r.writeEpoch)
                    ? ("active-targeted-search" as const)
                    : ("active-read-only" as const),
              },
            ]
          : [],
      );
  });
}

export {
  write as withArrConnectionWrite,
  read as withArrConnectionRead,
  signedInAdministrator,
};

export type ActiveMovieAdditionBinding = Readonly<{
  id: string;
  kind: "radarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
function nativeMaterialRoleStamp(
  db: DatabaseSync,
  actor: string,
  sourceId: string,
  sessionDigest: Uint8Array,
  operation: CustomNativeOperation,
  proof: CustomNativeWebProof | undefined,
  expectedEpoch: string | undefined,
): readonly unknown[] | null {
  const now = Date.now();
  if (proof === undefined)
    return signedInAdministrator(db, actor, sessionDigest, now) ? [] : null;
  if (!proof || proof.channel !== "web") return null;
  const authority = readCustomNativeWriteAuthority(db, {
    actorId: actor,
    sessionDigest,
    sourceId,
    operation,
    channel: proof.channel,
    expectedEpoch,
    now,
  });
  if (
    !authority ||
    authority.roleKey !== proof.roleKey ||
    authority.roleRevision !== proof.roleRevision ||
    authority.assignmentRevision !== proof.assignmentRevision
  )
    return null;
  return customNativeRevisionSuffix(authority);
}
/** Internal capability distinct from targeted search. Only an exact current
 * admin session, separate movie addition grant and pinned live connection can
 * obtain the material. The raw key is returned only to an admitted adapter. */
export function readActiveMovieAdditionMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  sessionDigest: Uint8Array | ProductionNativeAdditionAuthority,
  open: Open,
  revision?: string,
  expectedActivation?: string,
  expectedEpoch?: string,
  customWrite?: CustomNativeWebProof,
): ActiveMovieAdditionBinding | Buffer | null {
  const nativeOAuth = isProductionNativeAdditionAuthority(sessionDigest);
  if (
    typeof actor !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    (nativeOAuth
      ? customWrite !== undefined
      : !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32) ||
    typeof open !== "function" ||
    (revision !== undefined &&
      (!revisionPattern.test(revision) ||
        typeof expectedActivation !== "string" ||
        !epochPattern.test(expectedActivation) ||
        typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch)))
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const roleStamp = nativeOAuth
        ? []
        : nativeMaterialRoleStamp(
            db,
            actor,
            id,
            sessionDigest,
            "movie-addition",
            customWrite,
            expectedEpoch,
          );
      if (
        roleStamp === null ||
        db
          .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
          .get()?.write_hold !== 0
      )
        return null;
      const row = db
        .prepare(
          `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,a.write_epoch AS writeEpoch FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? JOIN arr_movie_addition_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id WHERE i.id=? AND i.kind='radarr' AND c.version='7.0.3.10918' AND i.is_enabled=1 AND c.base_url=? AND c.address=? AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
        )
        .get(actor, id, url, address);
      if (
        !row ||
        row.kind !== "radarr" ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string" ||
        typeof row.activationId !== "string" ||
        !epochPattern.test(row.activationId) ||
        typeof row.writeEpoch !== "string" ||
        !epochPattern.test(row.writeEpoch)
      )
        return null;
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
        ...roleStamp,
      ]);
      if (
        nativeOAuth &&
        !checkProductionNativeAdditionAuthority(
          sessionDigest,
          db,
          {
            actor,
            source: id,
            operation: "movie-addition",
            revision: stamp,
            activationId: row.activationId,
            writeEpoch: row.writeEpoch,
          },
          Date.now(),
        )
      )
        return null;
      if (
        revision !== undefined &&
        (stamp !== revision ||
          row.activationId !== expectedActivation ||
          row.writeEpoch !== expectedEpoch)
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: "radarr",
          baseUrl: row.baseUrl,
          revision: stamp,
          activationId: row.activationId,
          writeEpoch: row.writeEpoch,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (e) {
    (handed as Buffer | null)?.fill(0);
    throw e;
  }
}

export type ActiveSeriesAdditionBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
/** Internal capability distinct from targeted search. Only an exact current
 * admin session, separate series addition grant and pinned live connection can
 * obtain the material. The raw key is returned only to an admitted adapter. */
export function readActiveSeriesAdditionMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  sessionDigest: Uint8Array | ProductionNativeAdditionAuthority,
  open: Open,
  revision?: string,
  expectedActivation?: string,
  expectedEpoch?: string,
  customWrite?: CustomNativeWebProof,
): ActiveSeriesAdditionBinding | Buffer | null {
  const nativeOAuth = isProductionNativeAdditionAuthority(sessionDigest);
  if (
    typeof actor !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    (nativeOAuth
      ? customWrite !== undefined
      : !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32) ||
    typeof open !== "function" ||
    (revision !== undefined &&
      (!revisionPattern.test(revision) ||
        typeof expectedActivation !== "string" ||
        !epochPattern.test(expectedActivation) ||
        typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch)))
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const roleStamp = nativeOAuth
        ? []
        : nativeMaterialRoleStamp(
            db,
            actor,
            id,
            sessionDigest,
            "series-addition",
            customWrite,
            expectedEpoch,
          );
      if (
        roleStamp === null ||
        db
          .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
          .get()?.write_hold !== 0
      )
        return null;
      const row = db
        .prepare(
          `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,a.write_epoch AS writeEpoch FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? JOIN arr_series_addition_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id WHERE i.id=? AND i.kind='sonarr' AND c.version='4.0.20.3014' AND i.is_enabled=1 AND c.base_url=? AND c.address=? AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
        )
        .get(actor, id, url, address);
      if (
        !row ||
        row.kind !== "sonarr" ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string" ||
        typeof row.activationId !== "string" ||
        !epochPattern.test(row.activationId) ||
        typeof row.writeEpoch !== "string" ||
        !epochPattern.test(row.writeEpoch)
      )
        return null;
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
        ...roleStamp,
      ]);
      if (
        nativeOAuth &&
        !checkProductionNativeAdditionAuthority(
          sessionDigest,
          db,
          {
            actor,
            source: id,
            operation: "series-addition",
            revision: stamp,
            activationId: row.activationId,
            writeEpoch: row.writeEpoch,
          },
          Date.now(),
        )
      )
        return null;
      if (
        revision !== undefined &&
        (stamp !== revision ||
          row.activationId !== expectedActivation ||
          row.writeEpoch !== expectedEpoch)
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: "sonarr",
          baseUrl: row.baseUrl,
          revision: stamp,
          activationId: row.activationId,
          writeEpoch: row.writeEpoch,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (e) {
    (handed as Buffer | null)?.fill(0);
    throw e;
  }
}

export type ActiveEpisodeMonitoringBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
/** Internal capability distinct from targeted search. Only an exact current
 * admin session, separate episode monitoring grant and pinned live connection can
 * obtain the material. The raw key is returned only to an admitted adapter. */
export function readActiveEpisodeMonitoringMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  sessionDigest:
    | Uint8Array
    | ProductionNativeMonitoringAuthority
    | ProductionNativeEpisodeModeAuthority,
  open: Open,
  revision?: string,
  expectedActivation?: string,
  expectedEpoch?: string,
  customWrite?: CustomNativeWebProof,
): ActiveEpisodeMonitoringBinding | Buffer | null {
  const nativeMode = isProductionNativeEpisodeModeAuthority(sessionDigest);
  const nativeOAuth =
    nativeMode || isProductionNativeMonitoringAuthority(sessionDigest);
  if (
    typeof actor !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    (nativeOAuth
      ? customWrite !== undefined
      : !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32) ||
    typeof open !== "function" ||
    (revision !== undefined &&
      (!revisionPattern.test(revision) ||
        typeof expectedActivation !== "string" ||
        !epochPattern.test(expectedActivation) ||
        typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch)))
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const roleStamp = nativeOAuth
        ? []
        : nativeMaterialRoleStamp(
            db,
            actor,
            id,
            sessionDigest,
            "episode-monitoring",
            customWrite,
            expectedEpoch,
          );
      if (
        roleStamp === null ||
        db
          .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
          .get()?.write_hold !== 0
      )
        return null;
      const row = db
        .prepare(
          `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,a.write_epoch AS writeEpoch FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? JOIN arr_episode_monitoring_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id WHERE i.id=? AND i.kind='sonarr' AND c.version='4.0.20.3014' AND i.is_enabled=1 AND c.base_url=? AND c.address=? AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
        )
        .get(actor, id, url, address);
      if (
        !row ||
        row.kind !== "sonarr" ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string" ||
        typeof row.activationId !== "string" ||
        !epochPattern.test(row.activationId) ||
        typeof row.writeEpoch !== "string" ||
        !epochPattern.test(row.writeEpoch)
      )
        return null;
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
        ...roleStamp,
      ]);
      if (
        nativeOAuth &&
        !(
          nativeMode
            ? checkProductionNativeEpisodeModeAuthority
            : checkProductionNativeMonitoringAuthority
        )(
          sessionDigest,
          db,
          {
            actor,
            source: id,
            operation: "episode-monitoring",
            revision: stamp,
            activationId: row.activationId,
            writeEpoch: row.writeEpoch,
          },
          Date.now(),
        )
      )
        return null;
      if (
        revision !== undefined &&
        (stamp !== revision ||
          row.activationId !== expectedActivation ||
          row.writeEpoch !== expectedEpoch)
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: "sonarr",
          baseUrl: row.baseUrl,
          revision: stamp,
          activationId: row.activationId,
          writeEpoch: row.writeEpoch,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (e) {
    (handed as Buffer | null)?.fill(0);
    throw e;
  }
}

export type ActiveMovieMonitoringBinding = Readonly<{
  id: string;
  kind: "radarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
/** Internal capability distinct from targeted search. Only an exact current
 * admin session, separate movie monitoring grant and pinned live connection can
 * obtain the material. The raw key is returned only to an admitted adapter. */
export function readActiveMovieMonitoringMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  sessionDigest: Uint8Array | ProductionNativeMonitoringAuthority,
  open: Open,
  revision?: string,
  expectedActivation?: string,
  expectedEpoch?: string,
  customWrite?: CustomNativeWebProof,
): ActiveMovieMonitoringBinding | Buffer | null {
  const nativeOAuth = isProductionNativeMonitoringAuthority(sessionDigest);
  if (
    typeof actor !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    (nativeOAuth
      ? customWrite !== undefined
      : !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32) ||
    typeof open !== "function" ||
    (revision !== undefined &&
      (!revisionPattern.test(revision) ||
        typeof expectedActivation !== "string" ||
        !epochPattern.test(expectedActivation) ||
        typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch)))
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const roleStamp = nativeOAuth
        ? []
        : nativeMaterialRoleStamp(
            db,
            actor,
            id,
            sessionDigest,
            "movie-monitoring",
            customWrite,
            expectedEpoch,
          );
      if (
        roleStamp === null ||
        db
          .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
          .get()?.write_hold !== 0
      )
        return null;
      const row = db
        .prepare(
          `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,a.write_epoch AS writeEpoch FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? JOIN arr_movie_monitoring_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id WHERE i.id=? AND i.kind='radarr' AND c.version='7.0.3.10918' AND i.is_enabled=1 AND c.base_url=? AND c.address=? AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
        )
        .get(actor, id, url, address);
      if (
        !row ||
        row.kind !== "radarr" ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string" ||
        typeof row.activationId !== "string" ||
        !epochPattern.test(row.activationId) ||
        typeof row.writeEpoch !== "string" ||
        !epochPattern.test(row.writeEpoch)
      )
        return null;
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
        ...roleStamp,
      ]);
      if (
        nativeOAuth &&
        !checkProductionNativeMonitoringAuthority(
          sessionDigest,
          db,
          {
            actor,
            source: id,
            operation: "movie-monitoring",
            revision: stamp,
            activationId: row.activationId,
            writeEpoch: row.writeEpoch,
          },
          Date.now(),
        )
      )
        return null;
      if (
        revision !== undefined &&
        (stamp !== revision ||
          row.activationId !== expectedActivation ||
          row.writeEpoch !== expectedEpoch)
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: "radarr",
          baseUrl: row.baseUrl,
          revision: stamp,
          activationId: row.activationId,
          writeEpoch: row.writeEpoch,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (e) {
    (handed as Buffer | null)?.fill(0);
    throw e;
  }
}

export type ActiveSeriesMonitoringPolicyBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
/** Internal capability distinct from targeted search. Only an exact current
 * admin session, separate series policy grant and pinned live connection can
 * obtain the material. The raw key is returned only to an admitted adapter. */
export function readActiveSeriesMonitoringPolicyMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  sessionDigest: Uint8Array | ProductionNativePolicyAuthority,
  open: Open,
  revision?: string,
  expectedActivation?: string,
  expectedEpoch?: string,
  customWrite?: CustomNativeWebProof,
): ActiveSeriesMonitoringPolicyBinding | Buffer | null {
  const nativeOAuth = isProductionNativePolicyAuthority(sessionDigest);
  if (
    typeof actor !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    (nativeOAuth
      ? customWrite !== undefined
      : !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32) ||
    typeof open !== "function" ||
    (revision !== undefined &&
      (!revisionPattern.test(revision) ||
        typeof expectedActivation !== "string" ||
        !epochPattern.test(expectedActivation) ||
        typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch)))
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const roleStamp = nativeOAuth
        ? []
        : nativeMaterialRoleStamp(
            db,
            actor,
            id,
            sessionDigest,
            "series-policy",
            customWrite,
            expectedEpoch,
          );
      if (
        roleStamp === null ||
        db
          .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
          .get()?.write_hold !== 0
      )
        return null;
      const row = db
        .prepare(
          `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,a.write_epoch AS writeEpoch FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? JOIN arr_series_policy_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id WHERE i.id=? AND i.kind='sonarr' AND c.version='4.0.20.3014' AND i.is_enabled=1 AND c.base_url=? AND c.address=? AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
        )
        .get(actor, id, url, address);
      if (
        !row ||
        row.kind !== "sonarr" ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string" ||
        typeof row.activationId !== "string" ||
        !epochPattern.test(row.activationId) ||
        typeof row.writeEpoch !== "string" ||
        !epochPattern.test(row.writeEpoch)
      )
        return null;
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
        ...roleStamp,
      ]);
      if (
        nativeOAuth &&
        !checkProductionNativePolicyAuthority(
          sessionDigest,
          db,
          {
            actor,
            source: id,
            operation: "series-policy",
            revision: stamp,
            activationId: row.activationId,
            writeEpoch: row.writeEpoch,
          },
          Date.now(),
        )
      )
        return null;
      if (
        revision !== undefined &&
        (stamp !== revision ||
          row.activationId !== expectedActivation ||
          row.writeEpoch !== expectedEpoch)
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: "sonarr",
          baseUrl: row.baseUrl,
          revision: stamp,
          activationId: row.activationId,
          writeEpoch: row.writeEpoch,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (e) {
    (handed as Buffer | null)?.fill(0);
    throw e;
  }
}

export type ActiveSeasonMonitoringPolicyBinding = Readonly<{
  id: string;
  kind: "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
}>;
/** Internal capability distinct from targeted search. Only an exact current
 * admin session, separate series policy grant and pinned live connection can
 * obtain the material. The raw key is returned only to an admitted adapter. */
export function readActiveSeasonMonitoringPolicyMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  sessionDigest: Uint8Array | ProductionNativePolicyAuthority,
  open: Open,
  revision?: string,
  expectedActivation?: string,
  expectedEpoch?: string,
  customWrite?: CustomNativeWebProof,
): ActiveSeasonMonitoringPolicyBinding | Buffer | null {
  const nativeOAuth = isProductionNativePolicyAuthority(sessionDigest);
  if (
    typeof actor !== "string" ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    (nativeOAuth
      ? customWrite !== undefined
      : !(sessionDigest instanceof Uint8Array) ||
        sessionDigest.length !== 32) ||
    typeof open !== "function" ||
    (revision !== undefined &&
      (!revisionPattern.test(revision) ||
        typeof expectedActivation !== "string" ||
        !epochPattern.test(expectedActivation) ||
        typeof expectedEpoch !== "string" ||
        !epochPattern.test(expectedEpoch)))
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      const roleStamp = nativeOAuth
        ? []
        : nativeMaterialRoleStamp(
            db,
            actor,
            id,
            sessionDigest,
            "season-policy",
            customWrite,
            expectedEpoch,
          );
      if (
        roleStamp === null ||
        db
          .prepare("SELECT write_hold FROM arr_command_ledger_state WHERE id=1")
          .get()?.write_hold !== 0
      )
        return null;
      const row = db
        .prepare(
          `SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId,a.write_epoch AS writeEpoch FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id JOIN arr_instance_grants g ON g.instance_id=i.id AND g.user_id=? JOIN arr_season_policy_grants a ON a.user_id=g.user_id AND a.instance_id=g.instance_id AND a.activation_id=c.activation_id WHERE i.id=? AND i.kind='sonarr' AND c.version='4.0.20.3014' AND i.is_enabled=1 AND c.base_url=? AND c.address=? AND g.level IN ('read','write') AND NOT EXISTS(SELECT 1 FROM arr_instance_drafts d WHERE d.instance_id=i.id) LIMIT 1`,
        )
        .get(actor, id, url, address);
      if (
        !row ||
        row.kind !== "sonarr" ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string" ||
        typeof row.activationId !== "string" ||
        !epochPattern.test(row.activationId) ||
        typeof row.writeEpoch !== "string" ||
        !epochPattern.test(row.writeEpoch)
      )
        return null;
      const stamp = hash([
        id,
        row.kind,
        row.baseUrl,
        row.envelope,
        address,
        String(row.activated),
        row.version,
        row.activationId,
        ...roleStamp,
      ]);
      if (
        nativeOAuth &&
        !checkProductionNativePolicyAuthority(
          sessionDigest,
          db,
          {
            actor,
            source: id,
            operation: "season-policy",
            revision: stamp,
            activationId: row.activationId,
            writeEpoch: row.writeEpoch,
          },
          Date.now(),
        )
      )
        return null;
      if (
        revision !== undefined &&
        (stamp !== revision ||
          row.activationId !== expectedActivation ||
          row.writeEpoch !== expectedEpoch)
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: "sonarr",
          baseUrl: row.baseUrl,
          revision: stamp,
          activationId: row.activationId,
          writeEpoch: row.writeEpoch,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (e) {
    (handed as Buffer | null)?.fill(0);
    throw e;
  }
}

export type ProductionNativeCommandMaterial = Readonly<{
  id: string;
  kind: "radarr" | "sonarr";
  baseUrl: string;
  revision: string;
  activationId: string;
  writeEpoch: string;
  operation: NativeCommandOperation;
}>;

/** Exact grant-scoped material. No Web session substitutes for OAuth and no
 * raw key is opened until the pinned source and the two independent native
 * command grant identities agree inside the same read snapshot. */
export function readProductionNativeCommandMaterialUnderLease(
  canonical: string,
  actor: string,
  id: string,
  url: string,
  address: string,
  keyDigest: Uint8Array,
  credential:
    | ProductionNativeCommandAuthority
    | ProductionNativeTargetedBatchAuthority
    | ProductionNativeReleaseGroupAuthority,
  operation: NativeCommandOperation,
  open: Open,
  revision?: string,
  activationId?: string,
  writeEpoch?: string,
): ProductionNativeCommandMaterial | Buffer | null {
  const isBatch = isProductionNativeTargetedBatchAuthority(credential),
    isReleaseGroup = isProductionNativeReleaseGroupAuthority(credential);
  const identity = isBatch
    ? productionNativeTargetedBatchBinding(credential)
    : isReleaseGroup
      ? productionNativeReleaseGroupBinding(credential)
      : productionNativeCommandBinding(credential);
  const check = isBatch
    ? checkProductionNativeTargetedBatchAuthority
    : isReleaseGroup
      ? checkProductionNativeReleaseGroupAuthority
      : checkProductionNativeCommandAuthority;
  if (
    !identity ||
    identity.actor !== actor ||
    identity.source !== id ||
    identity.operation !== operation ||
    !idPattern.test(id) ||
    !isIP(address) ||
    !url.startsWith("https://") ||
    !(keyDigest instanceof Uint8Array) ||
    keyDigest.length !== 32 ||
    typeof open !== "function" ||
    (revision === undefined
      ? activationId !== undefined || writeEpoch !== undefined
      : revision !== identity.revision ||
        activationId !== identity.activationId ||
        writeEpoch !== identity.writeEpoch)
  )
    return null;
  let handed: Buffer | null = null;
  try {
    return read(canonical, (db) => {
      if (!check(credential, db, identity, Date.now())) return null;
      const row = db
        .prepare(
          "SELECT i.kind,c.base_url AS baseUrl,c.api_key_envelope AS envelope,c.activated_at_ms AS activated,c.version,c.activation_id AS activationId FROM arr_instance_connections c JOIN arr_instances i ON i.id=c.instance_id WHERE i.id=? AND c.base_url=? AND c.address=? AND c.activation_id=?",
        )
        .get(id, url, address, identity.activationId);
      if (
        !row ||
        (row.kind !== "radarr" && row.kind !== "sonarr") ||
        typeof row.baseUrl !== "string" ||
        typeof row.envelope !== "string" ||
        hash([
          id,
          row.kind,
          row.baseUrl,
          row.envelope,
          address,
          String(row.activated),
          row.version,
          row.activationId,
        ]) !== identity.revision
      )
        return null;
      const key = open(row.envelope, {
        purpose: "arr-api-key",
        ownerId: "arrpilot-instance",
        recordId: id,
      });
      if (!key) return null;
      try {
        if (
          key.length < 1 ||
          key.length > 256 ||
          !key.every((b) => b >= 33 && b <= 126) ||
          !timingSafeEqual(createHash("sha256").update(key).digest(), keyDigest)
        )
          return null;
        if (!check(credential, db, identity, Date.now())) return null;
        if (revision !== undefined) {
          handed = key;
          return key;
        }
        return Object.freeze({
          id,
          kind: row.kind,
          baseUrl: row.baseUrl,
          revision: identity.revision,
          activationId: identity.activationId,
          writeEpoch: identity.writeEpoch,
          operation,
        });
      } finally {
        if (!handed) key.fill(0);
      }
    });
  } catch (e) {
    (handed as Buffer | null)?.fill(0);
    throw e;
  }
}
