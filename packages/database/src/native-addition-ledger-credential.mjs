import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import {
  checkProductionNativeAdditionAuthority,
  isProductionNativeAdditionAuthority,
  nativeAdditionLedgerAttribution,
} from "./production-oauth-read-grant.mjs";

// The table names are constants, not any caller-provided identifier.
const tables = Object.freeze({
  "movie-addition": "oauth_prod_native_addition_movie_intents",
  "series-addition": "oauth_prod_native_addition_series_intents",
});
const reference = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
const exact = (row, operation, revision) => ({
  actor: row.creator_id,
  source: row.instance_id,
  operation,
  revision,
  activationId: row.activation_id,
  writeEpoch: row.write_epoch,
});
const tableFor = (operation) =>
  Object.hasOwn(tables, operation) ? tables[operation] : null;
const currentRow = (db, operation, id) =>
  db
    .prepare(
      operation === "movie-addition"
        ? "SELECT * FROM arr_movie_addition_intents WHERE id=?"
        : "SELECT * FROM arr_series_addition_intents WHERE id=?",
    )
    .get(id);

/** Reserve the grant attribution in the same writer transaction as the
 * original immutable command row. Any false/exception must roll the entire
 * reservation back; a row without this proof cannot be a production grant
 * command. The source approval is NOT inferred from Web session material. */
export function attachNativeAdditionLedgerCredential(
  db,
  credential,
  row,
  operation,
  now,
  revision,
) {
  const table = tableFor(operation);
  if (
    !table ||
    !db.isTransaction ||
    !row ||
    row.channel !== "mcp" ||
    row.state !== "reserved" ||
    !isProductionNativeAdditionAuthority(credential)
  )
    return false;
  const storedRow = currentRow(db, operation, row.id);
  if (
    !storedRow ||
    storedRow.channel !== "mcp" ||
    storedRow.state !== "reserved"
  )
    return false;
  const binding = exact(storedRow, operation, revision);
  if (!checkProductionNativeAdditionAuthority(credential, db, binding, now))
    return false;
  const attribution = nativeAdditionLedgerAttribution(
    credential,
    binding,
    row.id,
  );
  if (!attribution) return false;
  return (
    db
      .prepare(
        `INSERT INTO ${table}(intent_id,binding_revision,grant_stamp,intent_mac) VALUES(?,?,?,?)`,
      )
      .run(row.id, revision, attribution.stamp, attribution.mac).changes === 1
  );
}

/** The original claim must still belong to the same credential. This check
 * intentionally does not grant live write permission: eligibility/current
 * authorization remain separately mandatory for claim/admit/accepted. It
 * also permits only a conservative refused/unknown settlement after revoke. */
export function matchesNativeAdditionLedgerCredential(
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
      `SELECT binding_revision AS revision,grant_stamp AS stamp,intent_mac AS mac FROM ${table} WHERE intent_id=?`,
    )
    .get(row.id);
  if (!isProductionNativeAdditionAuthority(credential)) {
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
    !reference(stored?.revision) ||
    !reference(stored?.stamp) ||
    !reference(stored?.mac)
  )
    return false;
  const attribution = nativeAdditionLedgerAttribution(
    credential,
    exact(storedRow, operation, stored.revision),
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
