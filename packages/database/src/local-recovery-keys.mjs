import { DatabaseSync } from "node:sqlite";
import { totpSecretBytes } from "@arrpilot/security";

const maxSecrets = 4096;
const errorCodes = new Set([
  "RECOVERY_KEY_UNAVAILABLE",
  "RECOVERY_KEY_INCOMPATIBLE",
  "RECOVERY_KEY_LIMIT",
]);

function fail(code) {
  return Object.assign(new Error(code), { code });
}

const retainedSecrets = [
  {
    // Only confirmed factors survive restore. Bind to the original owner/ID.
    sql: `SELECT
       CASE WHEN length(CAST(user_id AS BLOB)) <= 128 THEN user_id END AS owner,
       CASE WHEN length(CAST(id AS BLOB)) <= 128 THEN id END AS record,
       CASE WHEN length(CAST(secret_envelope AS BLOB)) <= 256 THEN secret_envelope END AS envelope
       FROM totp_factors WHERE confirmed_at_ms IS NOT NULL LIMIT ?`,
    purpose: "totp",
    valid: (bytes) => bytes.length === totpSecretBytes,
  },
  {
    sql: `SELECT
       'arrpilot-instance' AS owner,
       CASE WHEN length(CAST(instance_id AS BLOB)) <= 128 THEN instance_id END AS record,
       CASE WHEN length(CAST(api_key_envelope AS BLOB)) <= 1024 THEN api_key_envelope END AS envelope
       FROM arr_instance_drafts WHERE api_key_envelope IS NOT NULL LIMIT ?`,
    purpose: "arr-api-key",
    valid: (bytes) =>
      bytes.length >= 1 &&
      bytes.length <= 256 &&
      bytes.every((byte) => byte >= 33 && byte <= 126),
  },
];

/** Only for the private verified payload. No key is requested for secrets
 * that will be discarded, and no secret or record identifier is returned. */
export async function checkLocalRecoveryKeys(payload, loadVault) {
  let db;
  try {
    db = new DatabaseSync(payload, { readOnly: true, allowExtension: false });
    db.exec("PRAGMA trusted_schema = OFF; BEGIN");
    let count = 0;
    let vault;
    const sources = [...retainedSecrets];
    if (
      db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE name='arr_instance_connections' AND type='table'",
        )
        .get()
    ) {
      sources.push({
        ...retainedSecrets[1],
        sql: retainedSecrets[1].sql.replace(
          "arr_instance_drafts",
          "arr_instance_connections",
        ),
      });
    }
    for (const { sql, purpose, valid } of sources) {
      for (const row of db.prepare(sql).iterate(maxSecrets - count + 1)) {
        if (++count > maxSecrets) throw fail("RECOVERY_KEY_LIMIT");
        if (!row.envelope || !row.owner || !row.record)
          throw fail("RECOVERY_KEY_INCOMPATIBLE");
        if (!vault) {
          try {
            vault = await loadVault?.();
            if (typeof vault?.open !== "function")
              throw fail("RECOVERY_KEY_UNAVAILABLE");
          } catch {
            throw fail("RECOVERY_KEY_UNAVAILABLE");
          }
        }
        const secret = vault.open(row.envelope, {
          purpose,
          ownerId: row.owner,
          recordId: row.record,
        });
        if (!secret) throw fail("RECOVERY_KEY_INCOMPATIBLE");
        try {
          if (!valid(secret)) throw fail("RECOVERY_KEY_INCOMPATIBLE");
        } finally {
          secret.fill(0);
        }
      }
    }
    return count ? "keys-verified" : "keys-not-required";
  } catch (error) {
    throw fail(
      errorCodes.has(error?.code) ? error.code : "RECOVERY_KEY_CHECK_FAILED",
    );
  } finally {
    db?.close();
  }
}
