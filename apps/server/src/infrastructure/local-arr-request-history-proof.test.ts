import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { createLocalArrRequestHistoryProof } from "./local-arr-read-fixture.js";

test("reads only the exact loopback history and leaks no row, file path or attempt ID", async () => {
  const calls: unknown[] = [];
  const server = createServer((req, res) => {
    calls.push([req.method, req.url]);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        page: 1,
        pageSize: 25,
        totalRecords: 2,
        records: [
          {
            id: 1,
            movieId: 7,
            eventType: "grabbed",
            downloadId: "attempt-exact",
          },
          {
            id: 2,
            movieId: 7,
            eventType: "downloadFolderImported",
            downloadId: "attempt-other",
            sourceTitle: "do-not-project",
          },
        ],
      }),
    );
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const options = {
      port: (server.address() as AddressInfo).port,
      key: "public-fixture-key",
    };
    const exact = {
      source: "bound-radarr",
      target: { kind: "film" as const, movieId: 7 },
      downloadId: "attempt-exact",
    };
    expect(
      await createLocalArrRequestHistoryProof(exact, "other-source", options)(),
    ).toMatchObject({ status: "unverified" });
    expect(calls).toEqual([]);
    const projected = await createLocalArrRequestHistoryProof(
      exact,
      "bound-radarr",
      options,
    )();
    expect(calls).toEqual([
      ["GET", "/api/v3/history?page=1&pageSize=25&movieIds=7"],
    ]);
    expect(projected).toEqual({
      status: "correlated",
      grabRecorded: true,
      importRecorded: false,
      failureRecorded: false,
      fileEvidence: "not-checked",
    });
    expect(JSON.stringify(projected)).not.toMatch(
      /attempt|do-not-project|public-fixture-key/,
    );
  } finally {
    server.close();
    await once(server, "close");
  }
});
