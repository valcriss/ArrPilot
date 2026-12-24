import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:https";
import { createArrPrivateTargetPolicy } from "../dist/network/arr-private-target.js";
import { createLocalVerifiedSeasonMonitoringPolicyChannel } from "../dist/network/local-verified-sonarr-season-monitoring-policy-channel.js";
import { createVerifiedSonarrSeasonMonitoringPolicyTransport } from "../dist/application/verified-sonarr-season-monitoring-policy.js";
import { metadataHost } from "./native-sonarr-metadata-fixture.mjs";
import { projectEpisodeMonitoringEvidence } from "../dist/application/sonarr-episode-monitoring-contract.js";
import {
  bindSonarrSeasonMonitoringPolicy,
  buildNativeSonarrSeasonMonitoringPolicy,
  expectedSonarrSeasonMonitoringPolicy,
  matchesSonarrSeasonMonitoringPolicyObservation,
  nativeSeasonMonitoringPolicyPayload,
} from "../dist/application/sonarr-season-monitoring-policy-contract.js";

// Only the hermetic native fixture, already registered synthetic series.
export async function assertNativeSonarrSeasonMonitoringPolicy(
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
    const e = projectEpisodeMonitoringEvidence(
      binding,
      await api("series/" + seriesId),
      await api("episode?seriesId=" + seriesId),
    );
    assert.ok(e);
    assert.equal(e.series.id, seriesId);
    assert.equal(e.series.tvdbId, tvdbId);
    return e;
  };
  const baseline = await observe();
  assert.equal(baseline.series.monitored, true);
  assert.ok(baseline.episodes.some((e) => e.monitored));
  assert.ok(baseline.episodes.some((e) => !e.monitored));
  const regular = baseline.series.seasons.find((s) => s.seasonNumber === 1),
    special = baseline.series.seasons.find((s) => s.seasonNumber === 0);
  assert.ok(regular && special);
  const address = "192.168.249.17",
    payload = (seasonNumber, monitored) => ({
      series: [{ id: seriesId, seasons: [{ seasonNumber, monitored }] }],
    });
  const expected = [
      payload(1, !regular.monitored),
      payload(1, regular.monitored),
      payload(0, !special.monitored),
      payload(0, special.monitored),
    ],
    writes = [];
  const server = createServer({ key, cert }, (req, res) => {
    void (async () => {
      if (
        req.headers.host !== metadataHost + ":" + server.address().port ||
        req.headers["x-api-key"] !== apiKey ||
        req.method !== "POST" ||
        req.url !== "/compat/api/v3/seasonpass"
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
      const p = nativeSeasonMonitoringPolicyPayload.safeParse(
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
      const reply = await api("seasonpass", "POST", p.data, 202);
      assert.deepEqual(reply, {});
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
      "https://" + metadataHost + ":" + server.address().port + "/compat",
    transport = createVerifiedSonarrSeasonMonitoringPolicyTransport({
      admit: createArrPrivateTargetPolicy([
        {
          instanceId: binding.source,
          baseUrl: storedBaseUrl,
          addresses: [address],
        },
      ]),
      connect: createLocalVerifiedSeasonMonitoringPolicyChannel(ca),
      readKey: async (id, signal) =>
        id === binding.source && !signal.aborted ? Buffer.from(apiKey) : null,
    }),
    source = {
      kind: "Sonarr",
      instanceId: binding.source,
      storedBaseUrl,
      addresses: [address],
    },
    permission = {
      signal: globalThis.AbortSignal.timeout(180000),
      canContinue: async () => true,
    };
  try {
    async function change(before, n, monitored) {
      const draft = {
          ...binding,
          seriesId,
          tvdbId,
          operationId: randomUUID(),
          channel: "web",
          change: { seasonNumber: n, monitored, includeSpecials: n === 0 },
          evidenceDigest: "0".repeat(64),
        },
        review = bindSonarrSeasonMonitoringPolicy(draft, before);
      assert.ok(review?.changed);
      const intent = { ...draft, evidenceDigest: review.evidenceDigest };
      assert.deepEqual(
        buildNativeSonarrSeasonMonitoringPolicy(intent, before),
        { state: "ready", payload: payload(n, monitored) },
      );
      const send = transport(source, permission);
      assert.deepEqual(await send(intent, before), {
        state: "reported",
        seriesId,
      });
      assert.deepEqual(await send(intent, before), { state: "unknown" });
      const after = await observe();
      assert.equal(
        matchesSonarrSeasonMonitoringPolicyObservation(
          expectedSonarrSeasonMonitoringPolicy(intent, before),
          after,
        ),
        true,
      );
      assert.deepEqual(after, review.next);
      assert.deepEqual(after.episodes, before.episodes);
      return after;
    }
    const changed = await change(baseline, 1, !regular.monitored),
      restored = await change(changed, 1, regular.monitored);
    assert.deepEqual(restored, baseline);
    // Reuse the separately qualified global policy only in this isolated test
    // to prove a season flag cannot implicitly activate a disabled series.
    await api(
      "series/editor",
      "PUT",
      { seriesIds: [seriesId], monitored: false, moveFiles: false },
      202,
    );
    const disabled = await observe();
    assert.deepEqual(disabled, {
      ...baseline,
      series: { ...baseline.series, monitored: false },
    });
    const changedSpecial = await change(disabled, 0, !special.monitored),
      restoredSpecial = await change(changedSpecial, 0, special.monitored);
    assert.deepEqual(restoredSpecial, disabled);
    assert.equal(changedSpecial.series.monitored, false);
    await api(
      "series/editor",
      "PUT",
      { seriesIds: [seriesId], monitored: true, moveFiles: false },
      202,
    );
    assert.deepEqual(await observe(), baseline);
    assert.deepEqual(writes, expected);
    process.stdout.write(
      "Pinned Sonarr season flag proof: real TLS exact seasonpass POST, only requested season flag changed, existing episode flags unchanged, S00 explicit, global disable preserved, independent GET, baseline restored; no search or move.\n",
    );
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}
