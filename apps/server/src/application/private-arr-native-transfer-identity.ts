import { createHmac } from "node:crypto";
import { z } from "zod";

const id = z.int().positive().max(2_147_483_647);
const identity = z.object({
  id,
  downloadId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u),
  movieId: id.optional(),
  seriesId: id.optional(),
  episodeId: id.optional(),
});
const page = z.object({ records: z.array(z.unknown()).max(25) });
export const nativeTransferEventKinds = [
  "grab-recorded",
  "import-recorded",
  "failure-recorded",
  "ignored-recorded",
] as const;
const transferable: ReadonlySet<string> = new Set(nativeTransferEventKinds);
export function isNativeTransferEvent(event: string) {
  return transferable.has(event);
}

/** Internal key for one approved source/read, never a public or persistent ID.
 * Include the exact film or episode. A series without episode is not enough. */
export function collectNativeTransferKeys(
  kind: "Sonarr" | "Radarr",
  raw: unknown,
  allowed: ReadonlySet<number>,
  secret: Buffer,
  nativeId?: number,
) {
  const result = new Map<number, string>();
  const parsed = page.safeParse(raw);
  if (!parsed.success) return result;
  for (const rawRow of parsed.data.records) {
    const row = identity.safeParse(rawRow);
    if (!row.success || !allowed.has(row.data.id)) continue;
    const { movieId, seriesId, episodeId, downloadId, id: rowId } = row.data;
    const mediaId = kind === "Radarr" ? movieId : seriesId;
    if (
      mediaId === undefined ||
      (nativeId !== undefined && mediaId !== nativeId) ||
      (kind === "Sonarr" && episodeId === undefined)
    )
      continue;
    result.set(
      rowId,
      createHmac("sha256", secret)
        .update(
          JSON.stringify([
            kind,
            mediaId,
            kind === "Sonarr" ? episodeId : null,
            downloadId,
          ]),
        )
        .digest("hex"),
    );
  }
  return result;
}
