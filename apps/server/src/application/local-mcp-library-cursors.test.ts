import { expect, test } from "vitest";
import { createLocalMcpLibraryCursors } from "./local-mcp-library-cursors.js";

const owner = {
  account: "owner",
  client: "client",
  consent: "consent",
  filters: '["sonarr",null]',
};
test("an opaque cursor is reusable only for the same grant, account, client and filters", () => {
  let time = 10;
  const store = createLocalMcpLibraryCursors(() => time);
  const position = "sonarr-demo:2";
  const cursor = store.issue(owner, position)!;
  expect(cursor).not.toContain(position);
  expect(store.read(owner, cursor)).toBe(position);
  for (const key of ["account", "client", "consent", "filters"] as const)
    expect(store.read({ ...owner, [key]: "different" }, cursor)).toBeNull();
  expect(store.read(owner, position)).toBeNull();
  time += 120_000;
  expect(store.read(owner, cursor)).toBeNull();
});
test("the fixture rejects malformed positions and bounds storage without evicting valid handles", () => {
  let time = 10;
  const store = createLocalMcpLibraryCursors(() => time);
  expect(store.issue(owner, "unknown")).toBeNull();
  const ids = Array.from({ length: 16 }, (_, index) =>
    store.issue(owner, `sonarr-demo:${index + 1}`),
  );
  expect(ids.every(Boolean)).toBe(true);
  expect(store.issue(owner, "sonarr-demo:1")).toBe(ids[0]);
  expect(store.issue(owner, "sonarr-demo:17")).toBeNull();
  for (let account = 1; account <= 7; account++) {
    const sibling = { ...owner, account: "sibling-" + account };
    for (let page = 1; page <= 16; page++)
      expect(store.issue(sibling, `sonarr-demo:${page}`)).not.toBeNull();
  }
  expect(
    store.issue({ ...owner, account: "ninth" }, "sonarr-demo:1"),
  ).toBeNull();
  expect(store.read(owner, ids[0]!)).toBe("sonarr-demo:1");
  time -= 1;
  expect(store.read(owner, ids[0]!)).toBeNull();
  time += 120_001;
  expect(store.issue(owner, "sonarr-demo:1")).toMatch(/^[a-f0-9]{32}$/u);
});
