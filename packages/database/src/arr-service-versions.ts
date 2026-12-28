import { recordVersionUpdateNotification } from "./local-notifications.js";
import type { DatabaseSync } from "node:sqlite";
import type { HealthCollectorBinding } from "./arr-health-types.js";
import type {
  ServiceBranch,
  ServiceVersionEvidence,
  ServiceVersionSummary,
  VersionObservation,
} from "./arr-service-version-types.js";

const hour = 3600000,
  day = 86400000,
  retention = 366 * day,
  maxVersionRows = 200000,
  maxUpdateRows = 100000;
const branchNames = [
  "main",
  "master",
  "stable",
  "develop",
  "beta",
  "nightly",
  "dev",
  "unknown",
] as const;
function branch(v: unknown): v is ServiceBranch {
  return typeof v === "string" && branchNames.includes(v as ServiceBranch);
}
function version(v: unknown): v is string {
  return typeof v === "string" && /^(?:\d{1,5}\.){3}\d{1,5}$/u.test(v);
}
function time(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}
function compare(a: string, b: string) {
  const aa = a.split(".").map(Number),
    bb = b.split(".").map(Number);
  for (let i = 0; i < 4; i++) {
    const diff = aa[i]! - bb[i]!;
    if (diff !== 0) return Math.sign(diff);
  }
  return 0;
}
export function validServiceVersionEvidence(
  sampleAt: number,
  value: ServiceVersionEvidence,
): boolean {
  const s = value?.status,
    u = value?.update;
  if (
    !s ||
    !time(s.observedAtMs) ||
    s.observedAtMs > sampleAt ||
    sampleAt - s.observedAtMs > 12000 ||
    !version(s.version) ||
    !branch(s.branch) ||
    Object.keys(s).length !== 3 ||
    Object.keys(value).length !== (u === undefined ? 1 : 2)
  )
    return false;
  return (
    u === undefined ||
    (typeof u === "object" &&
      u !== null &&
      Object.keys(u).length === 3 &&
      s.branch !== "unknown" &&
      time(u.checkedAtMs) &&
      u.checkedAtMs >= s.observedAtMs &&
      u.checkedAtMs <= sampleAt &&
      ((u.state === "available" &&
        version(u.candidateVersion) &&
        compare(u.candidateVersion, s.version) > 0) ||
        ((u.state === "current" || u.state === "unknown") &&
          u.candidateVersion === null)))
  );
}
/** Explicitly preserves a full hour's latest actual status observation
 * instead of storing an unbounded copy of each health callback. */
export function pruneServiceVersions(db: DatabaseSync, now: number) {
  db.prepare(
    "DELETE FROM arr_service_version_observations WHERE hour_start_ms<?",
  ).run(Math.floor((now - retention) / hour) * hour);
  db.prepare(
    "DELETE FROM arr_service_update_observations WHERE day_start_ms<?",
  ).run(Math.floor((now - retention) / day) * day);
}
export function serviceUpdateDue(
  db: DatabaseSync,
  b: HealthCollectorBinding,
  now: number,
) {
  const last = db
    .prepare(
      "SELECT checked_at_ms FROM arr_service_update_observations WHERE instance_id=? AND activation_id=? ORDER BY day_start_ms DESC LIMIT 1",
    )
    .get(b.sourceId, b.activationId);
  return (
    (!last || (time(last.checked_at_ms) && now - last.checked_at_ms >= day)) &&
    Number(
      db
        .prepare("SELECT count(*) AS n FROM arr_service_update_observations")
        .get()?.n,
    ) < maxUpdateRows
  );
}
export function recordServiceVersionEvidence(
  db: DatabaseSync,
  b: HealthCollectorBinding,
  at: number,
  e: ServiceVersionEvidence,
) {
  const { status: s, update: u } = e,
    h = Math.floor(s.observedAtMs / hour) * hour;
  const previous = db
    .prepare(
      "SELECT 1 FROM arr_service_version_observations WHERE instance_id=? AND activation_id=? AND hour_start_ms=?",
    )
    .get(b.sourceId, b.activationId, h);
  if (
    previous ||
    Number(
      db
        .prepare("SELECT count(*) AS n FROM arr_service_version_observations")
        .get()?.n,
    ) < maxVersionRows
  )
    db.prepare(
      `INSERT INTO arr_service_version_observations(instance_id,activation_id,hour_start_ms,observed_at_ms,sample_at_ms,version,branch)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(instance_id,activation_id,hour_start_ms) DO UPDATE SET observed_at_ms=excluded.observed_at_ms,sample_at_ms=excluded.sample_at_ms,version=excluded.version,branch=excluded.branch
      WHERE excluded.observed_at_ms>=arr_service_version_observations.observed_at_ms AND excluded.sample_at_ms>arr_service_version_observations.sample_at_ms`,
    ).run(
      b.sourceId,
      b.activationId,
      h,
      s.observedAtMs,
      at,
      s.version,
      s.branch,
    );
  if (u && serviceUpdateDue(db, b, u.checkedAtMs)) {
    const inserted =
      db
        .prepare(
          `INSERT OR IGNORE INTO arr_service_update_observations(instance_id,activation_id,day_start_ms,checked_at_ms,installed_version,branch,state,candidate_version)
      VALUES(?,?,?,?,?,?,?,?)`,
        )
        .run(
          b.sourceId,
          b.activationId,
          Math.floor(u.checkedAtMs / day) * day,
          u.checkedAtMs,
          s.version,
          s.branch,
          u.state,
          u.candidateVersion,
        ).changes === 1;
    if (inserted && u.state === "available" && u.candidateVersion !== null)
      recordVersionUpdateNotification(
        db,
        b.sourceId,
        b.activationId,
        u.candidateVersion,
        u.checkedAtMs,
      );
  }
}
function versionRow(
  r: Record<string, unknown> | undefined,
): VersionObservation | null {
  return r && version(r.version) && branch(r.branch) && time(r.observed_at_ms)
    ? {
        version: r.version,
        branch: r.branch,
        observedAtMs: r.observed_at_ms,
      }
    : null;
}
/** Called only after readVisibleActivation has enforced current user grant.
 * Previous activation rows are not visible even if retained for audit. */
export function readServiceVersionSummary(
  db: DatabaseSync,
  source: string,
  activation: string,
  now: number,
  latestHealthSampleAt: number | null,
): ServiceVersionSummary | null {
  const binding = db
    .prepare(
      "SELECT i.kind,c.version FROM arr_instances i JOIN arr_instance_connections c ON c.instance_id=i.id WHERE i.id=? AND c.activation_id=? AND i.is_enabled=1",
    )
    .get(source, activation);
  if (
    !binding ||
    !version(binding.version) ||
    (binding.kind !== "sonarr" && binding.kind !== "radarr")
  )
    return null;
  const last = db
    .prepare(
      "SELECT version,branch,observed_at_ms,sample_at_ms FROM arr_service_version_observations WHERE instance_id=? AND activation_id=? AND observed_at_ms BETWEEN ? AND ? ORDER BY hour_start_ms DESC LIMIT 1",
    )
    .get(source, activation, now - retention, now);
  const proof = versionRow(last);
  const observed = proof
    ? {
        ...proof,
        stale:
          !time(last?.sample_at_ms) ||
          last?.sample_at_ms !== latestHealthSampleAt ||
          now - proof.observedAtMs > 120000,
      }
    : null;
  const updateRow = db
    .prepare(
      "SELECT checked_at_ms,installed_version,branch,state,candidate_version FROM arr_service_update_observations WHERE instance_id=? AND activation_id=? AND checked_at_ms BETWEEN ? AND ? ORDER BY day_start_ms DESC LIMIT 1",
    )
    .get(source, activation, now - retention, now);
  const checkedAtMs = time(updateRow?.checked_at_ms)
      ? updateRow.checked_at_ms
      : null,
    checkedVersion = version(updateRow?.installed_version)
      ? updateRow.installed_version
      : null,
    checkedBranch = branch(updateRow?.branch) ? updateRow.branch : null;
  const stale =
    checkedAtMs !== null &&
    (!observed ||
      observed.stale ||
      observed.version !== checkedVersion ||
      observed.branch !== checkedBranch ||
      now - checkedAtMs >= day);
  const updateState =
    !stale &&
    checkedAtMs !== null &&
    observed &&
    !observed.stale &&
    (updateRow?.state === "current" && updateRow.candidate_version === null
      ? "current"
      : updateRow?.state === "available" &&
          version(updateRow.candidate_version) &&
          compare(updateRow.candidate_version, observed.version) > 0
        ? "available"
        : "unknown");
  const historyRows = db
    .prepare(
      `WITH observations AS (
    SELECT version,branch,observed_at_ms,
    lag(version) OVER(ORDER BY hour_start_ms) AS previous_version,
    lag(branch) OVER(ORDER BY hour_start_ms) AS previous_branch
    FROM arr_service_version_observations WHERE instance_id=? AND activation_id=? AND observed_at_ms BETWEEN ? AND ?)
    SELECT version,branch,observed_at_ms FROM observations WHERE previous_version IS NULL OR version<>previous_version OR branch<>previous_branch ORDER BY observed_at_ms DESC LIMIT 31`,
    )
    .all(source, activation, now - retention, now);
  const history = historyRows.slice(0, 30).flatMap((row) => {
    const parsed = versionRow(row);
    return parsed ? [parsed] : [];
  });
  return {
    kind: binding.kind,
    activationVersion: binding.version,
    observed,
    activationCompatibility:
      !observed || observed.stale
        ? "unknown"
        : observed.version === binding.version
          ? "matches-activation"
          : "changed-since-activation",
    update: {
      state:
        updateState === "available" || updateState === "current"
          ? updateState
          : "unknown",
      checkedAtMs,
      checkedVersion,
      checkedBranch,
      candidateVersion:
        updateState === "available" && version(updateRow?.candidate_version)
          ? updateRow.candidate_version
          : null,
      stale,
    },
    history,
    historyTruncated: historyRows.length > 30,
  };
}
