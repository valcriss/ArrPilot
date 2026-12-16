import { expect, test } from "vitest";
import {
  createLocalPrivateOAuthState,
  generateLocalPrivateOAuthKeys,
} from "./local-private-oauth-state.js";

test("local issuer state keeps consumed codes and revokes derived access without touching other grants", async () => {
  let now = 4_000;
  const state = createLocalPrivateOAuthState(() => now);
  const codes = state.adapter("AuthorizationCode");
  const access = state.adapter("AccessToken");
  const sessions = state.adapter("Session");
  const isolated = createLocalPrivateOAuthState(() => now).adapter(
    "AccessToken",
  );
  const record = { grantId: "grant-a" };
  await codes.upsert("a", record, 60);
  await access.upsert("a", record, 90);
  await access.upsert("b", { grantId: "grant-b" }, 90);
  await sessions.upsert("session", { uid: "session-uid", ...record }, 120);
  expect(await sessions.findByUid("missing")).toBeUndefined();
  expect(await sessions.findByUid("session-uid")).toEqual({
    uid: "session-uid",
    ...record,
  });
  expect(await isolated.find("a")).toBeUndefined();
  record.grantId = "changed";
  expect(await codes.find("a")).toEqual({ grantId: "grant-a" });
  await codes.consume("a");
  await expect(codes.consume("a")).rejects.toThrow("cannot be consumed");
  await codes.upsert("a", { grantId: "grant-a" }, 60);
  expect((await codes.find("a"))?.consumed).toBe(4);
  await codes.revokeByGrantId("grant-a");
  expect(await codes.find("a")).toBeUndefined();
  expect(await access.find("a")).toBeUndefined();
  expect(await access.find("b")).toEqual({ grantId: "grant-b" });
  await sessions.destroy("session");
  expect(await sessions.findByUid("session-uid")).toBeUndefined();
  now += 90_000;
  expect(await access.find("b")).toBeUndefined();
  now = 4_000;
  expect(await access.find("b")).toBeUndefined();
  state.close();
  await expect(access.upsert("closed", {}, 5)).rejects.toThrow("Cannot save");
});

test("capacity pressure refuses new entries rather than evicting live replay markers", async () => {
  let now = 4_000;
  const state = createLocalPrivateOAuthState(() => now);
  const codes = state.adapter("AuthorizationCode");
  await expect(codes.upsert("old", {}, 0)).rejects.toThrow("Cannot save");
  await expect(codes.upsert("old", {}, 601)).rejects.toThrow("Cannot save");
  await expect(codes.consume("unknown")).rejects.toThrow("cannot be consumed");
  for (let i = 0; i < 256; i++) await codes.upsert(String(i), {}, 1);
  await codes.consume("0");
  await expect(codes.upsert("overflow", {}, 1)).rejects.toThrow("Cannot save");
  expect((await codes.find("0"))?.consumed).toBe(4);
  now += 1000;
  await codes.upsert("next", {}, 1);
  expect(await codes.find("0")).toBeUndefined();
  now = Number.NaN;
  await expect(codes.find("next")).rejects.toThrow(
    "Invalid local authority clock",
  );
});

test("each local issuer creates new private signing and cookie keys", () => {
  const first = generateLocalPrivateOAuthKeys();
  const next = generateLocalPrivateOAuthKeys();
  expect(first.cookies.keys[0]).not.toBe(next.cookies.keys[0]);
  expect(first.jwks.keys[0]?.d).toBeTruthy();
  expect(first.jwks.keys[0]?.n).not.toBe(next.jwks.keys[0]?.n);
});
