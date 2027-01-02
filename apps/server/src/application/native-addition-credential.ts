import { createHash } from "node:crypto";
import {
  isProductionNativeAdditionAuthority,
  productionNativeAdditionGroupBinding,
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
  groupChildId?: string,
): NativeAdditionCredential | null {
  if ("productionAuthority" in cap) {
    if (
      cap.channel !== "mcp" ||
      cap.sessionDigest !== undefined ||
      !isProductionNativeAdditionAuthority(cap.productionAuthority)
    )
      return null;
    const group = productionNativeAdditionGroupBinding(cap.productionAuthority);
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
