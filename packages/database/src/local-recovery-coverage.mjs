import { dailyBackupWindow } from "./local-daily-backup-rehearsal.mjs";
import { parseRecoveryInstant } from "./local-recovery-collection.mjs";
import { previewLocalRecoveryRetention } from "./local-recovery-retention.mjs";
import { parseSealedRecoveryArchiveName } from "./local-recovery-sealed.mjs";

const dayMs = 86_400_000;
const windows = 7;

function shiftCalendarLabel(day, offset) {
  return new Date(Date.parse(day + "T00:00:00Z") + offset * dayMs)
    .toISOString()
    .slice(0, 10);
}

function slot(at, timeZone) {
  const { day, due } = dailyBackupWindow(at, timeZone);
  return due ? day : shiftCalendarLabel(day, -1);
}

/** Classify the existing bounded, authenticated inventory. 03:00 is a
 * local calendar boundary, not a 24-hour duration. An archive can cover
 * a window without proving that a scheduling process ran. */
export function summarizeLocalRecoveryCoverage(inventory) {
  const { asOf, timeZone, entries, protectedWithoutDate } = inventory;
  const reference = parseRecoveryInstant(asOf);
  if (reference === null) throw new RangeError("Invalid reference time");
  const latest = slot(reference, timeZone);
  const rows = new Map(
    Array.from({ length: windows }, (_, i) => [
      shiftCalendarLabel(latest, -i),
      { candidate: false, verified: null },
    ]),
  );
  for (const entry of entries) {
    const at = parseSealedRecoveryArchiveName(entry.name);
    if (at === null || at > reference) continue;
    // The bounded inventory includes old files; only nearby timestamps
    // can fall in the seven displayed local windows.
    if (reference - at > (windows + 1) * dayMs) continue;
    const row = rows.get(slot(at, timeZone));
    if (!row) continue;
    row.candidate = true;
    if (
      (entry.status === "keep" || entry.status === "outside-policy") &&
      entry.restorePreview?.archiveId === entry.name &&
      (!row.verified || at > row.verified.at)
    )
      row.verified = { archiveId: entry.name, at };
  }
  const days = [...rows].map(([day, row]) =>
    row.verified
      ? {
          day,
          status: "verified-archive-observed",
          archiveId: row.verified.archiveId,
        }
      : {
          day,
          status:
            row.candidate || protectedWithoutDate > 0
              ? "unverified"
              : "no-archive-observed",
        },
  );
  return {
    status: days.every(({ status }) => status === "verified-archive-observed")
      ? "covered"
      : "attention",
    asOf,
    timeZone,
    boundaryHour: 3,
    dateSource: "declared-archive-id",
    scheduler: "not-checked",
    installationKey: "not-checked",
    days,
  };
}

export async function inspectLocalRecoveryCoverage(directory, options) {
  try {
    const inventory = await previewLocalRecoveryRetention(directory, {
      ...options,
      encryptedOnly: true,
    });
    return summarizeLocalRecoveryCoverage(inventory);
  } catch (error) {
    return {
      status: "blocked",
      reason:
        error?.code === "RECOVERY_RETENTION_TIME" || error instanceof RangeError
          ? "invalid-time"
          : error?.code === "RECOVERY_INVENTORY_LIMIT"
            ? "inventory-limit"
            : "inventory-unavailable",
    };
  }
}
