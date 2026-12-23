import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID, createHash } from "node:crypto";
import process from "node:process";
import { createVerifiedRadarrMovieMonitoringEvidenceReader } from "../dist/application/verified-arr-status.js";
import {
  bindMovieMonitoringEvidence,
  matchesMovieMonitoringObservation,
  movieMonitoringIntent,
  collectionFutureOnlyMonitoringCapability,
} from "../dist/application/radarr-movie-monitoring-contract.js";
import { createVerifiedRadarrMovieMonitoringTransport } from "../dist/application/verified-radarr-movie-monitoring.js";
import { parsePrivateArrApproval } from "../dist/infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../dist/network/local-verified-arr-channel.js";
import { createLocalVerifiedMovieMonitoringChannel } from "../dist/network/local-verified-radarr-movie-monitoring-channel.js";
import { startNativeBatchAdapter } from "./native-radarr-batch-proof.mjs";

const sourceId = "arr-11111111-2222-4333-8444-555555555555";
const address = "192.168.249.17";

/** Native binary proof only. The caller has already enforced a loopback-only
 * isolated namespace and selected an invented movie. No production admission,
 * no personal source, no durable grant is created by this harness. */
export async function qualifyNativeRadarrMovieMonitoring({
  api,
  apiKey,
  key,
  cert,
  ca,
  target,
  unrelatedTmdbId,
}) {
  const adapter = await startNativeBatchAdapter({
    api,
    apiKey,
    key,
    cert,
    existing: target.tmdbId,
    monitoringTarget: target,
  });
  try {
    const approval = parsePrivateArrApproval({
      version: 1,
      sources: [
        {
          draftId: sourceId,
          baseUrl: adapter.baseUrl,
          address,
          keySha256: createHash("sha256").update(apiKey).digest("hex"),
        },
      ],
    });
    const native = {
      kind: "Radarr",
      instanceId: sourceId,
      storedBaseUrl: adapter.baseUrl,
      addresses: [address],
    };
    const exact = { ...target, source: sourceId };
    const readKey = async (id) =>
      id === sourceId ? Buffer.from(apiKey, "ascii") : null;
    const permission = {
      signal: globalThis.AbortSignal.timeout(90000),
      canContinue: async () => true,
    };
    const reader = createVerifiedRadarrMovieMonitoringEvidenceReader({
      admit: approval.admit,
      connect: createLocalVerifiedArrChannel(ca),
      readKey,
    });
    const transport = createVerifiedRadarrMovieMonitoringTransport({
      admit: approval.admit,
      connect: createLocalVerifiedMovieMonitoringChannel(ca),
      readKey,
    });
    const original = await reader(native, permission, exact);
    assert.ok(original, "Native exact movie monitoring evidence must project");
    assert.equal(original.monitored, false);
    assert.equal(original.hasFile, false);
    assert.equal(
      await reader(native, permission, {
        ...exact,
        nativeMovieId: target.nativeMovieId + 999,
      }),
      null,
    );
    const unrelatedBefore = await api("movie?tmdbId=" + unrelatedTmdbId);
    for (const monitored of [true, false]) {
      const before = await reader(native, permission, exact);
      assert.ok(before);
      const base = {
        ...exact,
        operationId: randomUUID(),
        activationId: randomUUID(),
        writeEpoch: randomUUID(),
        revision: "a".repeat(64),
        channel: "web",
        monitored,
        evidenceDigest: "0".repeat(64),
      };
      const intent = movieMonitoringIntent.parse({
        ...base,
        evidenceDigest: bindMovieMonitoringEvidence(base, before).hash,
      });
      const send = transport(native, permission);
      const receipt = await send(intent, before);
      assert.deepEqual(receipt, { state: "accepted", ...target, monitored });
      assert.deepEqual(await send(intent, before), { state: "unknown" });
      const after = await reader(native, permission, exact);
      assert.ok(
        matchesMovieMonitoringObservation(intent, before, after),
        "Actual native observed flag and all bound settings",
      );
      assert.equal(after.configurationDigest, original.configurationDigest);
      assert.equal(after.hasFile, false);
    }
    const unrelatedAfter = await api("movie?tmdbId=" + unrelatedTmdbId);
    const fields = (rows) =>
      rows.map(
        ({
          id,
          tmdbId,
          monitored,
          path,
          rootFolderPath,
          qualityProfileId,
          minimumAvailability,
          tags,
          hasFile,
        }) => ({
          id,
          tmdbId,
          monitored,
          path,
          rootFolderPath,
          qualityProfileId,
          minimumAvailability,
          tags,
          hasFile,
        }),
      );
    assert.deepEqual(fields(unrelatedAfter), fields(unrelatedBefore));
    assert.deepEqual(adapter.monitorWrites(), [
      { id: target.nativeMovieId, monitored: true },
      { id: target.nativeMovieId, monitored: false },
    ]);
    assert.deepEqual(adapter.posts(), []);
    assert.equal(
      (await api("command")).filter((c) => c.name === "MoviesSearch").length,
      1,
    );
    assert.equal((await api("queue?page=1&pageSize=10")).totalRecords, 0);
    assert.equal((await api("history?page=1&pageSize=10")).totalRecords, 0);
    assert.equal(
      collectionFutureOnlyMonitoringCapability("7.0.3.10918").state,
      "unsupported",
    );
    process.stdout.write(
      "Pinned Radarr exact movie monitoring proof: TLS editor PUT enable/disable, exact observed identity, no profile/folder/tag/other movie change or additional search/transfer.\n",
    );
  } finally {
    await adapter.close();
  }
}
