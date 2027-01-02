import { expect, test, vi } from "vitest";
const fake = vi.hoisted(() =>
  Object.freeze({ kind: "production-native-addition" }),
);
const grouped = vi.hoisted(() =>
  Object.freeze({ kind: "production-native-addition", testGroup: true }),
);
const groupChild = vi.hoisted(() => "11111111-1111-4111-8111-111111111111");
vi.mock("@arrpilot/database", () => ({
  isProductionNativeAdditionAuthority: (v: unknown) =>
    v === fake || v === grouped,
  productionNativeAdditionGroupBinding: (v: unknown) =>
    v === grouped ? { childId: groupChild } : null,
  productionNativeAdditionStamp: (v: unknown) =>
    v === fake ? "private-stamp" : v === grouped ? "group-stamp" : null,
}));
import {
  nativeAdditionCredential,
  nativeAdditionCredentialStamp,
  copyNativeAdditionCredential,
  releaseNativeAdditionCredential,
  isAdditionCredentialForChannel,
  type ProductionNativeAdditionCapability,
} from "./native-addition-credential.js";
test("opaque capability accepts only the distinct brand and MCP channel; Web digest copies are wiped independently", () => {
  const token = new Uint8Array(32).fill(7);
  expect(
    nativeAdditionCredential({ channel: "web", sessionDigest: token }),
  ).toBe(token);
  expect(
    nativeAdditionCredential({
      channel: "mcp",
      sessionDigest: new Uint8Array(31),
    }),
  ).toBeNull();
  expect(nativeAdditionCredentialStamp(token)).toMatch(
    /^web-session:[0-9a-f]{64}$/,
  );
  expect(nativeAdditionCredentialStamp(new Uint8Array(31))).toBeNull();
  expect(nativeAdditionCredentialStamp(null)).toBeNull();
  const copy = copyNativeAdditionCredential(token);
  expect(copy).not.toBe(token);
  releaseNativeAdditionCredential(copy);
  expect(token[0]).toBe(7);
  expect((copy as Uint8Array).every((v) => v === 0)).toBe(true);
  const cap = {
    channel: "mcp",
    productionAuthority: fake,
  } as unknown as ProductionNativeAdditionCapability;
  expect(nativeAdditionCredential(cap)).toBe(fake);
  expect(
    nativeAdditionCredential({
      ...cap,
      channel: "web",
    } as unknown as ProductionNativeAdditionCapability),
  ).toBeNull();
  expect(
    nativeAdditionCredential({
      ...cap,
      sessionDigest: token,
    } as unknown as ProductionNativeAdditionCapability),
  ).toBeNull();
  expect(
    nativeAdditionCredential({
      ...cap,
      productionAuthority: { ...fake },
    } as unknown as ProductionNativeAdditionCapability),
  ).toBeNull();
  const authority = cap.productionAuthority;
  expect(nativeAdditionCredentialStamp(authority)).toBe(
    "production-oauth:private-stamp",
  );
  expect(copyNativeAdditionCredential(authority)).toBe(authority);
  releaseNativeAdditionCredential(authority);
  expect(isAdditionCredentialForChannel(authority, "web")).toBe(false);
  expect(isAdditionCredentialForChannel(authority, "mcp")).toBe(true);
  expect(isAdditionCredentialForChannel(token, "web")).toBe(true);
  expect(isAdditionCredentialForChannel(new Uint8Array(31), "mcp")).toBe(false);
  expect(isAdditionCredentialForChannel({ ...fake }, "mcp")).toBe(false);
});

test("group addition authority cannot enter a singleton or a different child path", () => {
  const cap = {
    channel: "mcp",
    productionAuthority: grouped,
  } as unknown as ProductionNativeAdditionCapability;
  const single = {
    ...cap,
    productionAuthority: fake,
  } as unknown as ProductionNativeAdditionCapability;
  expect(nativeAdditionCredential(cap)).toBeNull();
  expect(nativeAdditionCredential(cap, "wrong-child")).toBeNull();
  expect(nativeAdditionCredential(cap, groupChild)).toBe(grouped);
  expect(nativeAdditionCredential(single, groupChild)).toBeNull();
  expect(nativeAdditionCredential(single)).toBe(fake);
  const local = new Uint8Array(32);
  expect(
    nativeAdditionCredential(
      { channel: "web", sessionDigest: local },
      groupChild,
    ),
  ).toBe(local);
});
