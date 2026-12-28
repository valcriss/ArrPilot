import { chmod, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import {
  createLocalMetricsAuthorization,
  readLocalMetricsTokenFile,
} from "./local-metrics-token.js";
const token = "mtr1_" + Buffer.alloc(32, 7).toString("base64url");
const other = "mtr1_" + Buffer.alloc(32, 8).toString("base64url");
test("metrics admission uses one canonical, independent bearer", () => {
  const authorize = createLocalMetricsAuthorization(token);
  expect(authorize(["Authorization", "Bearer " + token])).toBe(true);
  for (const raw of [
    [],
    ["authorization", "Bearer " + other],
    ["authorization", "Bearer " + token, "Authorization", "Bearer " + token],
    ["authorization", "Bearer " + token + " "],
    ["authorization", "Basic " + token],
    ["authorization"],
    ["cookie", token],
  ])
    expect(authorize(raw)).toBe(false);
  expect(() =>
    createLocalMetricsAuthorization("mtr1_" + "Z".repeat(43)),
  ).toThrow();
});
test("private metrics token file is bounded, regular, private and not a symlink", async () => {
  const dir = await mkdtemp(join(tmpdir(), "arrpilot-metrics-"));
  try {
    const path = join(dir, "token"),
      link = join(dir, "link");
    await writeFile(path, token + "\r\n", { mode: 0o600 });
    const authorize = await readLocalMetricsTokenFile(path);
    expect(authorize(["Authorization", "Bearer " + token])).toBe(true);
    await symlink(path, link);
    await expect(readLocalMetricsTokenFile(link)).rejects.toThrow();
    await chmod(path, 0o644);
    await expect(readLocalMetricsTokenFile(path)).rejects.toThrow();
    await chmod(path, 0o600);
    await writeFile(path, token + "x".repeat(256));
    await expect(readLocalMetricsTokenFile(path)).rejects.toThrow();
    await expect(readLocalMetricsTokenFile("relative-token")).rejects.toThrow();
    await expect(readLocalMetricsTokenFile(dir)).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
