import { createHash } from "node:crypto";
import {
  isProductionNativeAdditionAuthority,
  productionNativeAdditionStamp,
  type ProductionNativeAdditionAuthority,
} from "@arrpilot/database";

export type NativeAdditionCredential =
  Uint8Array | ProductionNativeAdditionAuthority;
export type ProductionNativeAdditionCapability = Readonly<{
  actor: string;
  scope: string;
  channel: "mcp";
  productionAuthority: ProductionNativeAdditionAuthority;
  permission: Readonly<{
    signal: AbortSignal;
    /** Revalidation of the live OAuth token and durable source grant, not a Web session. */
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
export function nativeAdditionCredential(
  cap: Existing | ProductionNativeAdditionCapability,
): NativeAdditionCredential | null {
  if ("productionAuthority" in cap) {
    return cap.channel === "mcp" &&
      cap.sessionDigest === undefined &&
      isProductionNativeAdditionAuthority(cap.productionAuthority)
      ? cap.productionAuthority
      : null;
  }
  return cap.sessionDigest instanceof Uint8Array &&
    cap.sessionDigest.byteLength === 32
    ? cap.sessionDigest
    : null;
}
export function nativeAdditionCredentialStamp(
  credential: NativeAdditionCredential | null,
): string | null {
  if (credential instanceof Uint8Array)
    return credential.byteLength === 32
      ? "web-session:" + createHash("sha256").update(credential).digest("hex")
      : null;
  const stamp = productionNativeAdditionStamp(credential);
  return stamp ? "production-oauth:" + stamp : null;
}
export function copyNativeAdditionCredential(
  credential: NativeAdditionCredential,
): NativeAdditionCredential {
  return credential instanceof Uint8Array
    ? new Uint8Array(credential)
    : credential;
}
export function releaseNativeAdditionCredential(
  credential: NativeAdditionCredential,
): void {
  if (credential instanceof Uint8Array) credential.fill(0);
}
export function isAdditionCredentialForChannel(
  credential: unknown,
  channel: "web" | "mcp",
): credential is NativeAdditionCredential {
  return credential instanceof Uint8Array
    ? credential.byteLength === 32
    : channel === "mcp" && isProductionNativeAdditionAuthority(credential);
}
