import { expect, test, vi } from "vitest";
const single = vi.hoisted(() =>
  Object.freeze({ kind: "production-native-monitoring" }),
);
const grouped = vi.hoisted(() =>
  Object.freeze({ kind: "production-native-monitoring", testGroup: true }),
);
const child = vi.hoisted(() => "11111111-1111-4111-8111-111111111111");
vi.mock("@arrpilot/database", () => ({
  isProductionNativeMonitoringAuthority: (v: unknown) =>
    v === single || v === grouped,
  productionNativeMonitoringGroupBinding: (v: unknown) =>
    v === grouped ? { childId: child } : null,
  productionNativeMonitoringStamp: (v: unknown) =>
    v === single ? "single-stamp" : v === grouped ? "group-stamp" : null,
}));
import {
  nativeMonitoringCredential,
  nativeMonitoringCredentialStamp,
  type ProductionNativeMonitoringCapability,
} from "./native-monitoring-credential.js";
test("group monitoring authority is isolated from singleton and other child paths", () => {
  const cap = {
    channel: "mcp",
    productionAuthority: grouped,
  } as unknown as ProductionNativeMonitoringCapability;
  const local = new Uint8Array(32);
  const simple = {
    ...cap,
    productionAuthority: single,
  } as unknown as ProductionNativeMonitoringCapability;
  expect(nativeMonitoringCredential(cap)).toBeNull();
  expect(nativeMonitoringCredential(cap, "wrong")).toBeNull();
  expect(nativeMonitoringCredential(cap, child)).toBe(grouped);
  expect(nativeMonitoringCredential(simple, child)).toBeNull();
  expect(nativeMonitoringCredential(simple)).toBe(single);
  expect(nativeMonitoringCredentialStamp(cap.productionAuthority)).not.toBe(
    nativeMonitoringCredentialStamp(simple.productionAuthority),
  );
  expect(
    nativeMonitoringCredential({ channel: "web", sessionDigest: local }, child),
  ).toBe(local);
});
