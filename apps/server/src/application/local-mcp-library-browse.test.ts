import type { DemoLibraryResult } from "@arrpilot/core";
import { expect, test, vi } from "vitest";
import { createLocalMcpLibraryBrowse } from "./local-mcp-library-browse.js";
import { createLocalMcpLibraryCursors } from "./local-mcp-library-cursors.js";

test("the MCP browser paginates only the approved projection and rereads that projection", async () => {
  const full: DemoLibraryResult = {
    sources: [
      {
        id: "radarr-demo",
        status: "available",
        kind: "radarr",
        library: {
          movies: [
            {
              id: 1,
              title: "L'atelier",
              year: 2026,
              hasFile: true,
              monitored: true,
            },
            {
              id: 2,
              title: "L'atelier du soir",
              year: 2026,
              hasFile: false,
              monitored: true,
            },
          ],
        },
      },
    ],
  };
  let allowed = true;
  let time = 0;
  const read = vi.fn(async () => (allowed ? full : { sources: [] }));
  const cursors = createLocalMcpLibraryCursors(() => time);
  const browse = createLocalMcpLibraryBrowse(read, cursors);
  const auth = {
    token: "fixture",
    clientId: "test-client",
    scopes: ["library:read"],
    extra: { accountId: "account", consentId: "grant" },
  };
  const filter = {
    kind: "radarr",
    title: "atelier",
    year: 2026,
    limit: 1,
  } as const;
  const first = await browse(auth, filter);
  expect(first.kind).toBe("page");
  if (first.kind !== "page") throw new Error("Missing first page");
  const after = first.page.nextCursor!;
  expect(after).toMatch(/^[a-f0-9]{32}$/u);
  expect(first.page.rows[0]?.media.id).toBe(1);
  const request = { ...filter, after };
  const second = await browse(auth, request);
  expect(second).toMatchObject({
    kind: "page",
    page: { nextCursor: null, rows: [{ media: { id: 2 } }] },
  });
  expect(await browse(auth, { ...request, year: 2027 })).toEqual({
    kind: "invalid",
  });
  expect(
    await browse(
      { ...auth, extra: { ...auth.extra, consentId: "another" } },
      request,
    ),
  ).toEqual({ kind: "invalid" });
  allowed = false;
  expect(await browse(auth, request)).toEqual({ kind: "invalid" });
  expect(await browse({ ...auth, scopes: [] }, filter)).toEqual({
    kind: "unavailable",
  });
  expect(read).toHaveBeenCalledTimes(3);
  allowed = true;
  time = 120_000;
  expect(await browse(auth, request)).toEqual({ kind: "invalid" });
  expect(read).toHaveBeenCalledTimes(3);
  // A full cursor store must not present the first page as a complete list.
  for (let i = 0; i < 16; i++)
    expect(
      cursors.issue(
        {
          account: "account",
          consent: "grant",
          client: "test-client",
          filters: "other-" + i,
        },
        "radarr-demo:1",
      ),
    ).not.toBeNull();
  expect(await browse(auth, filter)).toEqual({ kind: "unavailable" });
  expect(
    await createLocalMcpLibraryBrowse(async () => null)(auth, filter),
  ).toEqual({
    kind: "unavailable",
  });
  expect(await browse({ ...auth, extra: {} }, filter)).toEqual({
    kind: "unavailable",
  });
});
