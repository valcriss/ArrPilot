import { statfs } from "node:fs/promises";

function indeterminate() {
  return Object.assign(new Error("RECOVERY_UPGRADE_SPACE_UNAVAILABLE"), {
    code: "RECOVERY_UPGRADE_SPACE_UNAVAILABLE",
  });
}

// SQLite page count/size describe the logical database, including committed
// pages visible in the read transaction via WAL. No payload data is read.
// https://www.sqlite.org/limits.html#max_page_count
const maxSqlitePages = 4_294_967_294n;
const marginBytes = 16n * 1024n * 1024n;

export function logicalSqliteBytes({ page_count, page_size } = {}) {
  if (
    typeof page_count !== "bigint" ||
    page_count < 1n ||
    page_count > maxSqlitePages ||
    typeof page_size !== "bigint" ||
    page_size < 512n ||
    page_size > 65_536n ||
    (page_size & (page_size - 1n)) !== 0n
  ) {
    throw indeterminate();
  }
  return page_count * page_size;
}

export function estimateUpgradeSpace(databaseBytes, stats) {
  // On Linux f_bavail is measured in fundamental FS blocks, not necessarily
  // the recommended transfer size bsize. Use availability for the non-root user.
  if (
    typeof databaseBytes !== "bigint" ||
    databaseBytes < 512n ||
    databaseBytes > maxSqlitePages * 65_536n ||
    typeof stats?.frsize !== "bigint" ||
    stats.frsize <= 0n ||
    typeof stats.bavail !== "bigint" ||
    stats.bavail < 0n ||
    typeof stats.blocks !== "bigint" ||
    stats.blocks < stats.bavail
  ) {
    throw indeterminate();
  }
  // Two copies, a data-sized working journal allowance, and fixed headroom.
  // This is a conservative screening threshold, not a reservation or quota.
  const minimum = 3n * databaseBytes + marginBytes;
  const available = stats.frsize * stats.bavail;
  return {
    status: available >= minimum ? "enough-space" : "insufficient-space",
    databaseBytes: databaseBytes.toString(),
    minimumBytes: minimum.toString(),
    availableBytes: available.toString(),
  };
}

export async function measureUpgradeSpace(
  archive,
  databaseBytes,
  statDestination = statfs,
) {
  let stats;
  try {
    stats = await statDestination(archive, { bigint: true });
  } catch {
    throw indeterminate();
  }
  return estimateUpgradeSpace(databaseBytes, stats);
}
