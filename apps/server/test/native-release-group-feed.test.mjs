import assert from "node:assert/strict";
import { test } from "node:test";
import {
  startNativeReleaseFeedFixture,
  syntheticGrabNzb,
  syntheticGroupGrabNzbs,
} from "./native-release-feed-fixture.mjs";

for (const kind of ["radarr", "sonarr"]) {
  test(
    "fictional native " +
      kind +
      " group feed exposes exactly two separate descriptor identities, once each",
    async () => {
      await using feed = await startNativeReleaseFeedFixture(kind, {
        detailed: true,
        batch: true,
        syntheticGroupGrab: true,
      });
      const lookup = (i) =>
        kind === "radarr"
          ? "?t=movie&tmdbid=" + (i ? 2000000005 : 2000000003)
          : "?t=tvsearch&tvdbid=2000000001&season=1&ep=" + (i + 1);
      const identities = [];
      for (const i of [0, 1]) {
        const response = await globalThis.fetch(
          feed.origin + "/api" + lookup(i),
          {
            redirect: "error",
          },
        );
        assert.equal(response.status, 200);
        const xml = await response.text();
        const guid = /<guid isPermaLink="false">([^<]+)<\/guid>/u.exec(
          xml,
        )?.[1];
        assert.ok(guid);
        identities.push(guid);
        assert.match(xml, new RegExp("target=" + i + "&amp;candidate=0"));
        const target = await globalThis.fetch(
          feed.origin + "/no-download?target=" + i + "&candidate=0",
          { redirect: "error" },
        );
        assert.equal(target.status, 200);
        assert.equal(await target.text(), syntheticGroupGrabNzbs[i]);
        const replay = await globalThis.fetch(
          feed.origin + "/no-download?target=" + i + "&candidate=0",
          { redirect: "error" },
        );
        assert.equal(replay.status, 410);
        const unapproved = await globalThis.fetch(
          feed.origin + "/no-download?target=" + i + "&candidate=1",
          { redirect: "error" },
        );
        assert.equal(unapproved.status, 410);
      }
      assert.notEqual(identities[0], identities[1]);
      assert.notEqual(syntheticGroupGrabNzbs[0], syntheticGroupGrabNzbs[1]);
      assert.equal(feed.stats().downloads, 6);
      assert.equal(feed.stats().searches, 2);
    },
  );
}
test("group option does not broaden single or read-only fixture retrieval", async () => {
  await using single = await startNativeReleaseFeedFixture("radarr", {
    detailed: true,
    syntheticGrab: true,
  });
  const first = await globalThis.fetch(
    single.origin + "/no-download?candidate=0",
    {
      redirect: "error",
    },
  );
  assert.equal(first.status, 200);
  assert.equal(await first.text(), syntheticGrabNzb);
  assert.equal(
    (
      await globalThis.fetch(single.origin + "/no-download?candidate=0", {
        redirect: "error",
      })
    ).status,
    410,
  );
  assert.equal(
    (
      await globalThis.fetch(
        single.origin + "/no-download?target=1&candidate=0",
        {
          redirect: "error",
        },
      )
    ).status,
    410,
  );
  await using readOnly = await startNativeReleaseFeedFixture("sonarr", {
    detailed: true,
    batch: true,
  });
  assert.equal(
    (
      await globalThis.fetch(readOnly.origin + "/no-download?candidate=0", {
        redirect: "error",
      })
    ).status,
    410,
  );
  assert.equal(
    (
      await globalThis.fetch(
        readOnly.origin + "/no-download?target=1&candidate=0",
        {
          redirect: "error",
        },
      )
    ).status,
    410,
  );
  await assert.rejects(
    startNativeReleaseFeedFixture("radarr", {
      detailed: true,
      syntheticGroupGrab: true,
    }),
    { name: "AssertionError" },
  );
});
