import assert from "node:assert/strict";
import process from "node:process";
import { readFile } from "node:fs/promises";
import {
  seedSyntheticMovie,
  seedSyntheticSeries,
} from "../../apps/server/test/pinned-arr-catalogue-seeds.mjs";

const [kind, path, ...extra] = process.argv.slice(2);
assert.equal(extra.length, 0);
assert.ok(kind === "sonarr" || kind === "radarr");
assert.ok(path && /\/arrpilot-native-(sonarr|radarr)-[^/]+$/u.test(path));
assert.ok(process.getuid() > 0);
const net = await readFile("/proc/net/dev", "utf8");
assert.deepEqual(
  net
    .split("\n")
    .slice(2)
    .map((line) => line.split(":")[0].trim())
    .filter(Boolean),
  ["lo"],
);
assert.doesNotMatch(
  await readFile("/proc/net/route", "utf8"),
  /^\S+\s+00000000\s/mu,
);
await (kind === "sonarr" ? seedSyntheticSeries : seedSyntheticMovie)(path);
