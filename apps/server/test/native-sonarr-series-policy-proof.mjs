import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:https";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";
import { createLocalVerifiedSeriesMonitoringPolicyChannel } from "../dist/network/local-verified-sonarr-series-monitoring-policy-channel.js";
import { createVerifiedSonarrSeriesMonitoringPolicyTransport } from "../dist/application/verified-sonarr-series-monitoring-policy.js";
import { metadataHost } from "./native-sonarr-metadata-fixture.mjs";
import { projectEpisodeMonitoringEvidence } from "../dist/application/sonarr-episode-monitoring-contract.js";
import {
  bindSonarrSeriesMonitoringPolicy,
  buildNativeSonarrSeriesMonitoringPolicy,
  expectedSonarrSeriesMonitoringPolicy,
  matchesSonarrSeriesMonitoringPolicyObservation,
  nativeSeriesMonitoringPolicyPayload,
} from "../dist/application/sonarr-series-monitoring-policy-contract.js";

// Called only by native-sonarr-addition-proof.mjs after loopback-only
// isolation is established. Never forward a user-supplied route or payload.
export async function assertNativeSonarrSeriesMonitoringPolicy(
  api,
  seriesId,
  tvdbId,
  { apiKey, key, cert, ca },
) {
  const binding = {
    source: "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1",
    activationId: randomUUID(),
    writeEpoch: randomUUID(),
    revision: "a".repeat(64),
  };
  const observe = async () => {
    const result = projectEpisodeMonitoringEvidence(
      binding,
      await api("series/" + seriesId),
      await api("episode?seriesId=" + seriesId),
    );
    assert.ok(result);
    assert.equal(result.series.id, seriesId);
    assert.equal(result.series.tvdbId, tvdbId);
    return result;
  };
  const baseline = await observe();
  assert.equal(baseline.series.monitored, true);
  assert.equal(baseline.series.monitorNewItems, "none");
  assert.ok(baseline.episodes.some((e) => e.monitored));
  assert.ok(baseline.episodes.some((e) => !e.monitored));
  const address = "192.168.249.17";
  const expected = [
    { seriesIds: [seriesId], monitored: false, moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "all", moveFiles: false },
    { seriesIds: [seriesId], monitorNewItems: "none", moveFiles: false },
    { seriesIds: [seriesId], monitored: true, moveFiles: false },
  ];
  const writes = [];
  const server = createServer({ key, cert }, (req, res) => {
    void (async () => {
      const authority = metadataHost + ":" + server.address().port;
      if (
        req.headers.host !== authority ||
        req.headers["x-api-key"] !== apiKey ||
        req.method !== "PUT" ||
        req.url !== "/compat/api/v3/series/editor"
      ) {
        res.writeHead(403).end();
        return;
      }
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 256) {
          res.writeHead(413).end();
          return;
        }
        chunks.push(chunk);
      }
      const p = nativeSeriesMonitoringPolicyPayload.safeParse(
        JSON.parse(Buffer.concat(chunks).toString("utf8")),
      );
      if (
        !p.success ||
        JSON.stringify(p.data) !== JSON.stringify(expected[writes.length])
      ) {
        res.writeHead(403).end();
        return;
      }
      writes.push(p.data);
      const reply = await api("series/editor", "PUT", p.data, 202);
      res
        .writeHead(202, { "Content-Type": "application/json" })
        .end(JSON.stringify(reply));
    })().catch(() => {
      if (!res.headersSent && !res.destroyed) res.writeHead(502).end();
      else res.destroy();
    });
  });
  const ready = once(server, "listening");
  server.listen(0, address);
  await ready;
  const storedBaseUrl =
    "https://" + metadataHost + ":" + server.address().port + "/compat";
  const transport = createVerifiedSonarrSeriesMonitoringPolicyTransport({
    admit: createArrPrivateTargetPolicy([
      {
        instanceId: binding.source,
        baseUrl: storedBaseUrl,
        addresses: [address],
      },
    ]),
    connect: createLocalVerifiedSeriesMonitoringPolicyChannel(ca),
    readKey: async (id, signal) =>
      id === binding.source && !signal.aborted ? Buffer.from(apiKey) : null,
  });
  const source = {
    kind: "Sonarr",
    instanceId: binding.source,
    storedBaseUrl,
    addresses: [address],
  };
  const permission = {
    signal: globalThis.AbortSignal.timeout(180000),
    canContinue: async () => true,
  };
  try {
    async function change(before, change) {
      const draft = {
        ...binding,
        seriesId,
        tvdbId,
        operationId: randomUUID(),
        channel: "web",
        change,
        evidenceDigest: "0".repeat(64),
      };
      const review = bindSonarrSeriesMonitoringPolicy(draft, before);
      assert.ok(review?.changed);
      const intent = { ...draft, evidenceDigest: review.evidenceDigest };
      const command = buildNativeSonarrSeriesMonitoringPolicy(intent, before);
      assert.equal(command.state, "ready");
      assert.deepEqual(
        command.payload,
        change.kind === "series"
          ? {
              seriesIds: [seriesId],
              monitored: change.monitored,
              moveFiles: false,
            }
          : {
              seriesIds: [seriesId],
              monitorNewItems: change.monitorNewItems,
              moveFiles: false,
            },
      );
      const send = transport(source, permission);
      assert.deepEqual(await send(intent, before), {
        state: "reported",
        seriesId,
      });
      assert.deepEqual(await send(intent, before), { state: "unknown" });
      const after = await observe();
      assert.equal(
        matchesSonarrSeriesMonitoringPolicyObservation(
          expectedSonarrSeriesMonitoringPolicy(intent, before),
          after,
        ),
        true,
      );
      assert.deepEqual(after, review.next);
      return { after, review };
    }
    const disabled = await change(baseline, {
      kind: "series",
      monitored: false,
    });
    assert.equal(
      disabled.review.before.effectiveEpisodes,
      baseline.episodes.filter((e) => e.monitored).length,
    );
    assert.equal(disabled.review.after.effectiveEpisodes, 0);
    const future = await change(disabled.after, {
      kind: "future-seasons",
      monitorNewItems: "all",
    });
    assert.equal(future.after.series.monitored, false);
    assert.equal(future.review.after.effectiveEpisodes, 0);
    const restoredFuture = await change(future.after, {
      kind: "future-seasons",
      monitorNewItems: "none",
    });
    assert.deepEqual(restoredFuture.after, disabled.after);
    const enabled = await change(restoredFuture.after, {
      kind: "series",
      monitored: true,
    });
    assert.deepEqual(enabled.after, baseline);
    assert.deepEqual(writes, expected);
    process.stdout.write(
      "Pinned Sonarr series/future policy proof: real TLS minimal exact series editor PUT, globally disabled effective flags, independent future policy, preserved season/episode/file/settings context, restored original state. No explicit search or file move.\n",
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
