import { expect, test, vi } from "vitest";
const opaque = vi.hoisted(() =>
  Object.freeze({ kind: "production-native-policy" }),
);
vi.mock("@arrpilot/database", () => ({
  isProductionNativePolicyAuthority: (v: unknown) => v === opaque,
  productionNativePolicyStamp: (v: unknown) =>
    v === opaque ? "opaque-stamp" : null,
}));
import {
  nativePolicyCredential,
  nativePolicyCredentialStamp,
  copyNativePolicyCredential,
  releaseNativePolicyCredential,
  isPolicyCredentialForChannel,
  type ProductionNativePolicyCapability,
} from "./native-policy-credential.js";

test("opaque policy authority is MCP-only and never converted into Web session bytes", () => {
  const cap = {
    channel: "mcp",
    productionAuthority: opaque,
  } as unknown as ProductionNativePolicyCapability;
  expect(nativePolicyCredential(cap)).toBe(opaque);
  expect(
    nativePolicyCredential({ ...cap, channel: "web" } as never),
  ).toBeNull();
  expect(
    nativePolicyCredential({
      ...cap,
      sessionDigest: new Uint8Array(32),
    } as never),
  ).toBeNull();
  expect(
    nativePolicyCredential({
      ...cap,
      productionAuthority: { kind: "production-native-policy" },
    } as never),
  ).toBeNull();
  expect(
    nativePolicyCredential({
      channel: "web",
      sessionDigest: new Uint8Array(31),
    }),
  ).toBeNull();
  const local = new Uint8Array(32).fill(7);
  expect(nativePolicyCredential({ channel: "web", sessionDigest: local })).toBe(
    local,
  );
  expect(nativePolicyCredentialStamp(local)).toMatch(
    /^web-session:[a-f0-9]{64}$/u,
  );
  expect(nativePolicyCredentialStamp(new Uint8Array(31))).toBeNull();
  expect(nativePolicyCredentialStamp(cap.productionAuthority)).toBe(
    "production-policy:opaque-stamp",
  );
  expect(nativePolicyCredentialStamp(null)).toBeNull();
  const copied = copyNativePolicyCredential(local);
  expect(copied).not.toBe(local);
  expect(copied).toEqual(local);
  releaseNativePolicyCredential(copied);
  expect(copied).toEqual(new Uint8Array(32));
  expect(local[0]).toBe(7);
  expect(copyNativePolicyCredential(cap.productionAuthority)).toBe(opaque);
  releaseNativePolicyCredential(cap.productionAuthority);
  expect(isPolicyCredentialForChannel(opaque, "web")).toBe(false);
  expect(isPolicyCredentialForChannel(opaque, "mcp")).toBe(true);
  expect(isPolicyCredentialForChannel(local, "web")).toBe(true);
  expect(isPolicyCredentialForChannel(new Uint8Array(31), "mcp")).toBe(false);
  expect(
    isPolicyCredentialForChannel({ kind: "production-native-policy" }, "mcp"),
  ).toBe(false);
});
