import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { once } from "node:events";
import { createServer } from "node:http";
import { URL } from "node:url";

const namespace = "http://www.newznab.com/DTD/2010/feeds/attributes/";
// Deliberately fake descriptor: no Usenet server, articles or actual media.
// Only the disposable blackhole fixture may receive these bytes.
export const syntheticGrabNzb =
  '<?xml version="1.0" encoding="UTF-8"?><nzb xmlns="http://www.newzbin.com/DTD/2003/nzb"><file poster="fixture@example.invalid" date="1700000000" subject="synthetic fixture only"><groups><group>alt.fixture.invalid</group></groups><segments><segment bytes="1" number="1">synthetic-fixture-only@example.invalid</segment></segments></file></nzb>';
// A second fictional descriptor has a distinct metadata-only message id.
export const syntheticGroupGrabNzbs = Object.freeze([
  syntheticGrabNzb,
  syntheticGrabNzb.replace(
    "synthetic-fixture-only@example.invalid",
    "synthetic-fixture-secondary@example.invalid",
  ),
]);
// Public synthetic catalogue identities already seeded by the binary harness.
const cases = {
  sonarr: {
    query: "tvsearch",
    identity: "tvdbid",
    id: "2000000001",
    category: 5040,
    title: "Le.Phare.en.carton.S01E01.1080p.WEB-DL.H264-FIXTURE",
  },
  radarr: {
    query: "movie",
    identity: "tmdbid",
    id: "2000000003",
    category: 2040,
    title: "L.Ile.en.papier.2024.1080p.WEB-DL.H264-FIXTURE",
  },
};

function caps(kind, category) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<caps><server title="ArrPilot disposable fixture" />
<limits max="100" default="100" />
<searching>
<search available="no" />
<tv-search available="${kind === "sonarr" ? "yes" : "no"}" supportedParams="tvdbid,season,ep" />
<movie-search available="${kind === "radarr" ? "yes" : "no"}" supportedParams="tmdbid" />
</searching><categories><category id="${category}" name="Fixture" /></categories></caps>`;
}

function feed(item, origin, show, detailed, date, groupTarget = null) {
  const url = origin + "/no-download";
  const link = (index) =>
    url +
    (groupTarget === null
      ? "?candidate="
      : "?target=" + groupTarget + "&amp;candidate=") +
    index;
  const guid = (index) =>
    "arrpilot-disposable-release-" +
    (groupTarget === null ? "" : groupTarget + "-") +
    index;

  // The detailed mixed preparation scenario must genuinely satisfy the
  // pinned Sonarr default 1080p minimum of 4 MiB/min for a 42-minute episode.
  // Keep the older single-result observation fixture unchanged.
  const items = show
    ? [{ title: item.title, size: detailed ? 525000000 : 125000000 }]
    : [];
  if (show && detailed) {
    items.push({ title: item.title.replace("1080p", "720p"), size: 265000000 });
    if (item.query === "tvsearch")
      items.push({
        title: item.title.replace(/S01E\d{2}/u, "S01"),
        size: 250000000,
      });
  }
  const content = items
    .map(
      ({ title, size }, index) =>
        `<item><title>${title}</title><guid isPermaLink="false">${guid(index)}</guid>
<link>${link(index)}</link><pubDate>${date}</pubDate><description>Fictional test metadata only</description>
<category>${item.category}</category>
<enclosure url="${link(index)}" length="${size}" type="application/x-nzb" />
<newznab:attr name="size" value="${size}" />
<newznab:attr name="category" value="${item.category}" />
<newznab:attr name="${item.identity}" value="${item.id}" /></item>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:newznab="${namespace}"><channel><title>ArrPilot fixture</title>
<link>${origin}</link><description>Fictional test metadata only</description>
<newznab:response offset="0" total="${items.length}" />${content}</channel></rss>`;
}

/** Fixture only. No links have content and no user configuration is accepted. */
export async function startNativeReleaseFeedFixture(
  kind,
  {
    detailed = false,
    batch = false,
    syntheticGrab = false,
    syntheticGroupGrab = false,
    cacheCollision = false,
  } = {},
) {
  assert.ok(kind === "sonarr" || kind === "radarr");
  assert.ok(!syntheticGrab || (detailed && !batch && !syntheticGroupGrab));
  assert.ok(
    !syntheticGroupGrab ||
      (detailed && batch && !syntheticGrab && !cacheCollision),
  );
  assert.ok(!cacheCollision || (batch && detailed && !syntheticGrab));
  const item = cases[kind];
  const date = new Date(Date.now() - 3_600_000).toUTCString();
  let origin;
  let mode = "observed";
  const stats = { caps: 0, searches: 0, refused: 0, outages: 0, downloads: 0 };
  const retrievedGroupTargets = new Set();
  const server = createServer((request, response) => {
    const url = new URL(request.url, origin);
    if (url.pathname === "/no-download") {
      stats.downloads++;
      // The old read-only fixtures still reject every retrieval. The new
      // fixture has no external content and serves exactly one candidate
      // descriptor, once, to a loopback-only blackhole client.
      if (
        syntheticGrab &&
        stats.downloads === 1 &&
        request.method === "GET" &&
        url.origin === origin &&
        url.search === "?candidate=0"
      ) {
        response
          .writeHead(200, {
            "Content-Type": "application/x-nzb",
            "Content-Length": Buffer.byteLength(syntheticGrabNzb),
            Connection: "close",
          })
          .end(syntheticGrabNzb);
      } else if (
        syntheticGroupGrab &&
        request.method === "GET" &&
        url.origin === origin &&
        (url.search === "?target=0&candidate=0" ||
          url.search === "?target=1&candidate=0")
      ) {
        const target = Number(url.searchParams.get("target"));
        if (retrievedGroupTargets.has(target)) response.writeHead(410).end();
        else {
          retrievedGroupTargets.add(target);
          const descriptor = syntheticGroupGrabNzbs[target];
          response
            .writeHead(200, {
              "Content-Type": "application/x-nzb",
              "Content-Length": Buffer.byteLength(descriptor),
              Connection: "close",
            })
            .end(descriptor);
        }
      } else response.writeHead(410).end();
      return;
    }
    const query = url.searchParams;
    if (
      request.method !== "GET" ||
      url.origin !== origin ||
      url.pathname !== "/api" ||
      query.getAll("t").length !== 1
    ) {
      stats.refused++;
      response.writeHead(404).end();
      return;
    }
    let xml;
    const type = query.get("t");
    if (type === "caps") {
      stats.caps++;
      xml = caps(kind, item.category);
    } else if (
      type === item.query &&
      query.getAll(item.identity).length === 1 &&
      (query.get(item.identity) === item.id ||
        (batch &&
          (mode === "empty" || cacheCollision || syntheticGroupGrab) &&
          kind === "radarr" &&
          query.get(item.identity) === "2000000005")) &&
      (kind !== "sonarr" ||
        (/^0?1$/u.test(query.get("season") ?? "") &&
          (/^0?1$/u.test(query.get("ep") ?? "") ||
            (batch &&
              (mode === "empty" || cacheCollision || syntheticGroupGrab) &&
              /^0?2$/u.test(query.get("ep") ?? "")))))
    ) {
      stats.searches++;
      if (mode === "outage") {
        stats.outages++;
        response
          .writeHead(503, { Connection: "close", "Cache-Control": "no-store" })
          .end();
        return;
      }
      // Deliberately contradictory metadata: two distinct native targets can
      // receive the same opaque GUID from one fictional indexer. Keep all
      // descriptor retrievals refused in this read-only test.
      const secondary =
        (cacheCollision || syntheticGroupGrab) &&
        (kind === "radarr"
          ? query.get(item.identity) === "2000000005"
          : /^0?2$/u.test(query.get("ep") ?? ""));
      const selected = secondary
        ? {
            ...item,
            id: kind === "radarr" ? "2000000005" : item.id,
            title:
              kind === "radarr"
                ? "La.Montagne.en.carton.2024.1080p.WEB-DL.H264-FIXTURE"
                : item.title.replace("S01E01", "S01E02"),
          }
        : item;
      xml = feed(
        selected,
        origin,
        mode !== "empty",
        detailed,
        date,
        syntheticGroupGrab ? (secondary ? 1 : 0) : null,
      );
    } else {
      stats.refused++;
      response.writeHead(404).end();
      return;
    }
    response
      .writeHead(200, {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "close",
      })
      .end(xml);
  });
  const ready = once(server, "listening");
  server.listen(0, "127.0.0.1");
  await ready;
  origin = "http://127.0.0.1:" + server.address().port;
  return {
    origin,
    category: item.category,
    syntheticGrab,
    syntheticGroupGrab,
    stats: () => ({ ...stats }),
    change(next) {
      assert.ok(next === "empty" || next === "observed" || next === "outage");
      mode = next;
    },
    async [Symbol.asyncDispose]() {
      await new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    },
  };
}
