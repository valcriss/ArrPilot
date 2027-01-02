import { createHash } from "node:crypto";
import {
  isProductionNativePolicyAuthority,
  productionNativePolicyStamp,
  type ProductionNativePolicyAuthority,
} from "@arrpilot/database";

export type NativePolicyCredential =
  Uint8Array | ProductionNativePolicyAuthority;
export type ProductionNativePolicyCapability = Readonly<{
  actor: string;
  scope: string;
  channel: "mcp";
  productionAuthority: ProductionNativePolicyAuthority;
  permission: Readonly<{
    signal: AbortSignal;
    stillSignedIn: () => Promise<boolean>;
    customRead?: never;
  }>;
  sessionDigest?: never;
}>;
type Existing = Readonly<{
  channel: "web" | "mcp";
  sessionDigest: Uint8Array;
  productionAuthority?: never;
}>;
export function nativePolicyCredential(
  cap: Existing | ProductionNativePolicyCapability,
): NativePolicyCredential | null {
  if ("productionAuthority" in cap) {
    return cap.channel === "mcp" &&
      cap.sessionDigest === undefined &&
      isProductionNativePolicyAuthority(cap.productionAuthority)
      ? cap.productionAuthority
      : null;
  }
  return cap.sessionDigest instanceof Uint8Array &&
    cap.sessionDigest.byteLength === 32
    ? cap.sessionDigest
    : null;
}
export function nativePolicyCredentialStamp(
  credential: NativePolicyCredential | null,
): string | null {
  if (credential instanceof Uint8Array)
    return credential.byteLength === 32
      ? "web-session:" + createHash("sha256").update(credential).digest("hex")
      : null;
  const stamp = productionNativePolicyStamp(credential);
  return stamp ? "production-policy:" + stamp : null;
}
export function copyNativePolicyCredential(
  credential: NativePolicyCredential,
): NativePolicyCredential {
  return credential instanceof Uint8Array
    ? new Uint8Array(credential)
    : credential;
}
export function releaseNativePolicyCredential(
  credential: NativePolicyCredential,
): void {
  if (credential instanceof Uint8Array) credential.fill(0);
}
export function isPolicyCredentialForChannel(
  credential: unknown,
  channel: "web" | "mcp",
): credential is NativePolicyCredential {
  return credential instanceof Uint8Array
    ? credential.byteLength === 32
    : channel === "mcp" && isProductionNativePolicyAuthority(credential);
}
