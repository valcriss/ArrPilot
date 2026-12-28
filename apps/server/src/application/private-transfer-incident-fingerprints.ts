import { createHmac, createSecretKey, hkdfSync } from "node:crypto";
import { collectNativeTransferKeys } from "./private-arr-native-transfer-identity.js";
import { privateQueueOutput } from "./private-arr-queue.js";
import type { DownloadTransferTracking } from "@arrpilot/database";

/** Separate, installation-scoped key for durable incident identity only.
 * Never use release receipt keys or expose the fingerprint to Web/MCP. */
export function createTransferIncidentFingerprints(installationKey: Buffer) {
  if (!Buffer.isBuffer(installationKey) || installationKey.length !== 32)
    throw Error("TRANSFER_INCIDENT_KEY");
  const derived = Buffer.from(
    hkdfSync(
      "sha256",
      installationKey,
      Buffer.from("arrpilot-transfer-incident-key-v1"),
      Buffer.from("durable-condition-identity"),
      32,
    ),
  );
  const key = createSecretKey(derived);
  derived.fill(0);
  return (
    kind: "radarr" | "sonarr",
    raw: unknown,
    projected: unknown,
    scope: readonly string[],
    stagnationKeys: ReadonlyMap<number, string>,
  ): DownloadTransferTracking | undefined => {
    const p = privateQueueOutput.safeParse(projected);
    if (
      !p.success ||
      p.data.state !== "observed" ||
      p.data.kind !== kind ||
      p.data.page !== 1 ||
      p.data.appliedFilters ||
      p.data.comparison ||
      p.data.totalRecords !== p.data.rows.length ||
      new Set(p.data.rows.map((r) => r.queueId)).size !== p.data.rows.length ||
      scope.length !== 5 ||
      scope.some((v) => !v || v.length > 256)
    )
      return undefined;
    const scoped = createHmac("sha256", key)
      .update(JSON.stringify(["transfer-incident-scope-v1", ...scope]))
      .digest();
    try {
      const native = collectNativeTransferKeys(
        kind === "radarr" ? "Radarr" : "Sonarr",
        raw,
        new Set(p.data.rows.map((r) => r.queueId)),
        scoped,
      );
      const counts = new Map<string, number>();
      for (const identity of native.values())
        counts.set(identity, (counts.get(identity) ?? 0) + 1);
      const rows: DownloadTransferTracking["rows"][number][] = [];
      for (const r of p.data.rows) {
        const identity = native.get(r.queueId),
          t = r.telemetry;
        if (
          !identity ||
          counts.get(identity) !== 1 ||
          !t?.addedAt ||
          !t.protocol ||
          Date.parse(t.addedAt) > Date.parse(p.data.observedAt)
        )
          continue;
        const state =
          r.state === "import-blocked"
            ? "blocked"
            : r.state === "failure"
              ? "failed"
              : r.state === "downloading"
                ? "downloading"
                : [
                      "queued",
                      "delayed",
                      "paused",
                      "import-pending",
                      "importing",
                      "import-reported",
                      "transfer-reported-complete",
                      "ignored",
                    ].includes(r.state) &&
                    (t.nativeStatus !== null || t.nativeTrackedState !== null)
                  ? "clear"
                  : "unknown";
        const fp = createHmac("sha256", scoped)
          .update(JSON.stringify([identity, t.addedAt, t.protocol]))
          .digest("hex");
        const stagnationKey =
          state === "downloading" ? stagnationKeys.get(r.queueId) : undefined;
        rows.push({
          key: fp,
          state,
          ...(stagnationKey ? { stagnationKey } : {}),
        });
      }
      return {
        scope: createHmac("sha256", scoped)
          .update("scope-marker-v1")
          .digest("hex"),
        rows,
      };
    } finally {
      scoped.fill(0);
    }
  };
}
export type TransferIncidentFingerprints = ReturnType<
  typeof createTransferIncidentFingerprints
>;
