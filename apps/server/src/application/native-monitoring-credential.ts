import { createHash } from "node:crypto";
import {
  isProductionNativeMonitoringAuthority,
  productionNativeMonitoringGroupBinding,
  productionNativeMonitoringStamp,
  type ProductionNativeMonitoringAuthority,
} from "@arrpilot/database";

export type NativeMonitoringCredential =
  Uint8Array | ProductionNativeMonitoringAuthority;
export type ProductionNativeMonitoringCapability = Readonly<{
  actor: string;
  scope: string;
  channel: "mcp";
  productionAuthority: ProductionNativeMonitoringAuthority;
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
export function nativeMonitoringCredential(
  cap: Existing | ProductionNativeMonitoringCapability,
  groupChildId?: string,
): NativeMonitoringCredential | null {
  if ("productionAuthority" in cap) {
    if (
      cap.channel !== "mcp" ||
      cap.sessionDigest !== undefined ||
      !isProductionNativeMonitoringAuthority(cap.productionAuthority)
    )
      return null;
    const group = productionNativeMonitoringGroupBinding(
      cap.productionAuthority,
    );
    // Default callers are singleton paths. Only a trusted batch child path
    // may pass its exact deterministic child ID; singleton grants cannot
    // acquire batch authority by using the same scope or source.
    if (
      groupChildId === undefined
        ? group !== null
        : group?.childId !== groupChildId
    )
      return null;
    return cap.productionAuthority;
  }
  return cap.sessionDigest instanceof Uint8Array &&
    cap.sessionDigest.byteLength === 32
    ? cap.sessionDigest
    : null;
}
export function nativeMonitoringCredentialStamp(
  credential: NativeMonitoringCredential | null,
): string | null {
  if (credential instanceof Uint8Array)
    return credential.byteLength === 32
      ? "web-session:" + createHash("sha256").update(credential).digest("hex")
      : null;
  const stamp = productionNativeMonitoringStamp(credential);
  return stamp ? "production-oauth:" + stamp : null;
}
export function copyNativeMonitoringCredential(
  credential: NativeMonitoringCredential,
): NativeMonitoringCredential {
  return credential instanceof Uint8Array
    ? new Uint8Array(credential)
    : credential;
}
export function releaseNativeMonitoringCredential(
  credential: NativeMonitoringCredential,
): void {
  if (credential instanceof Uint8Array) credential.fill(0);
}
export function isMonitoringCredentialForChannel(
  credential: unknown,
  channel: "web" | "mcp",
): credential is NativeMonitoringCredential {
  return credential instanceof Uint8Array
    ? credential.byteLength === 32
    : channel === "mcp" && isProductionNativeMonitoringAuthority(credential);
}
