import { timingSafeEqual } from "node:crypto";
import { Buffer } from "node:buffer";
import { hasNativeTargetedBatchAttribution } from "./native-targeted-batch-ledger-credential.mjs";
import {
  checkProductionNativeCommandAuthority,
  isProductionNativeCommandAuthority,
  nativeCommandLedgerAttribution,
  productionNativeCommandBinding,
} from "./production-oauth-read-grant.mjs";

const reference = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/u.test(value);
const exact = (row, revision) => ({
  actor: row.creator_id,
  source: row.instance_id,
  operation: row.operation,
  revision,
  activationId: row.source_activation_id,
  writeEpoch:
    row.operation === "targeted-search"
      ? row.targeted_write_epoch
      : row.release_grab_write_epoch,
});
const singleton = (row) =>
  row?.channel === "mcp" &&
  row.batch_ref === null &&
  row.scheduler_run_id === null;

/** Called inside the same writer transaction as the reserved command row. */
export function attachNativeCommandLedgerCredential(db, credential, row, now) {
  const binding = productionNativeCommandBinding(credential);
  if (
    !binding ||
    !row ||
    !singleton(row) ||
    row.state !== "reserved" ||
    !db.isTransaction
  )
    return false;
  const stored = db
    .prepare("SELECT * FROM arr_command_intents WHERE id=?")
    .get(row.id);
  if (
    !singleton(stored) ||
    stored.state !== "reserved" ||
    stored.claim_digest !== null ||
    stored.dispatch_admitted_at_ms !== null
  )
    return false;
  const identity = exact(stored, binding.revision);
  if (!checkProductionNativeCommandAuthority(credential, db, identity, now))
    return false;
  const attribution = nativeCommandLedgerAttribution(
    credential,
    identity,
    row.id,
  );
  if (!attribution) return false;
  return (
    db
      .prepare("INSERT INTO oauth_prod_native_command_intents VALUES(?,?,?,?)")
      .run(row.id, binding.revision, attribution.stamp, attribution.mac)
      .changes === 1
  );
}

/** Never allow an older Web/fixture/scheduler caller to mutate a grant-bound
 * intent. Original attribution remains checkable after revocation, but it does
 * not confer live permission, and can only preserve uncertainty on settlement. */
export function matchesNativeCommandLedgerCredential(db, credential, row) {
  if (!row) return false;
  if (
    db
      .prepare(
        "SELECT 1 FROM oauth_prod_native_release_group_intents WHERE intent_id=?",
      )
      .get(row.id)
  )
    return false;
  const saved = db
    .prepare(
      "SELECT binding_revision AS revision,grant_stamp AS stamp,intent_mac AS mac FROM oauth_prod_native_command_intents WHERE intent_id=?",
    )
    .get(row.id);
  if (credential === undefined)
    return !saved && !hasNativeTargetedBatchAttribution(db, row);
  if (
    !isProductionNativeCommandAuthority(credential) ||
    !singleton(row) ||
    !reference(saved?.revision) ||
    !reference(saved?.stamp) ||
    !reference(saved?.mac)
  )
    return false;
  const attribution = nativeCommandLedgerAttribution(
    credential,
    exact(row, saved.revision),
    row.id,
  );
  return (
    !!attribution &&
    timingSafeEqual(
      Buffer.from(attribution.stamp, "hex"),
      Buffer.from(saved.stamp, "hex"),
    ) &&
    timingSafeEqual(
      Buffer.from(attribution.mac, "hex"),
      Buffer.from(saved.mac, "hex"),
    )
  );
}
