import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  checkProductionNativeMonitoringAuthority,
  isProductionNativeMonitoringAuthority,
  nativeMonitoringLedgerAttribution,
} from "./production-oauth-read-grant.mjs";

// The table names are constants, not any caller-provided identifier.
const tables = Object.freeze({
  "movie-monitoring": "oauth_prod_native_monitoring_movie_intents",
  "episode-monitoring": "oauth_prod_native_monitoring_episode_intents",
});
const reference = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
const exact = (row, operation) => ({
  actor: row.creator_id,
  source: row.instance_id,
  operation,
  revision: row.revision,
  activationId: row.activation_id,
  writeEpoch: row.write_epoch,
});
const tableFor = (operation) =>
  Object.hasOwn(tables, operation) ? tables[operation] : null;
const currentRow = (db, operation, id) =>
  db
    .prepare(
      operation === "movie-monitoring"
        ? "SELECT * FROM arr_movie_monitoring_intents WHERE id=?"
        : "SELECT * FROM arr_episode_monitoring_intents WHERE id=?",
    )
    .get(id);

/** Reserve the grant attribution in the same writer transaction as the
 * original immutable command row. Any false/exception must roll the entire
 * reservation back; a row without this proof cannot be a production grant
 * command. The source approval is NOT inferred from Web session material. */
export function attachNativeMonitoringLedgerCredential(
  db,
  credential,
  row,
  operation,
  now,
) {
  const table = tableFor(operation);
  if (
    !table ||
    !db.isTransaction ||
    !row ||
    row.channel !== "mcp" ||
    row.state !== "reserved" ||
    !isProductionNativeMonitoringAuthority(credential)
  )
    return false;
  const storedRow = currentRow(db, operation, row.id);
  if (
    !storedRow ||
    storedRow.channel !== "mcp" ||
    storedRow.state !== "reserved"
  )
    return false;
  const binding = exact(storedRow, operation);
  if (!checkProductionNativeMonitoringAuthority(credential, db, binding, now))
    return false;
  const attribution = nativeMonitoringLedgerAttribution(
    credential,
    binding,
    row.id,
  );
  if (!attribution) return false;
  return (
    db
      .prepare(
        `INSERT INTO ${table}(intent_id,grant_stamp,intent_mac) VALUES(?,?,?)`,
      )
      .run(row.id, attribution.stamp, attribution.mac).changes === 1
  );
}

/** The original claim must still belong to the same credential. This check
 * intentionally does not grant live write permission: eligibility/current
 * authorization remain separately mandatory for claim/admit/reported. It
 * also permits only a conservative refused/unknown settlement after revoke. */
export function matchesNativeMonitoringLedgerCredential(
  db,
  credential,
  row,
  operation,
) {
  const table = tableFor(operation);
  if (!table || !row) return false;
  const storedRow = currentRow(db, operation, row.id);
  if (!storedRow) return false;
  const stored = db
    .prepare(
      `SELECT grant_stamp AS stamp,intent_mac AS mac FROM ${table} WHERE intent_id=?`,
    )
    .get(row.id);
  if (!isProductionNativeMonitoringAuthority(credential)) {
    // Existing fixture/Web credentials must never be treated as the new
    // production grant even if they belong to the same user and context.
    return (
      credential instanceof Uint8Array &&
      credential.byteLength === 32 &&
      !stored
    );
  }
  if (
    storedRow.channel !== "mcp" ||
    !reference(stored?.stamp) ||
    !reference(stored?.mac)
  )
    return false;
  const attribution = nativeMonitoringLedgerAttribution(
    credential,
    exact(storedRow, operation),
    row.id,
  );
  return (
    !!attribution &&
    timingSafeEqual(
      Buffer.from(attribution.stamp, "hex"),
      Buffer.from(stored.stamp, "hex"),
    ) &&
    timingSafeEqual(
      Buffer.from(attribution.mac, "hex"),
      Buffer.from(stored.mac, "hex"),
    )
  );
}
