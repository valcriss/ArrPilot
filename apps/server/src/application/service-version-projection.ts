import type { ServiceBranch, ServiceUpdateEvidence } from "@arrpilot/database";
import {
  maxArrStatusBytes,
  projectArrStatus,
  type ArrKind,
  type ArrStatus,
} from "./arr-status-response.js";

export const testedReadReference = {
  sonarr: "4.0.20.3014",
  radarr: "7.0.3.10918",
} as const;
const branches = [
  "main",
  "master",
  "stable",
  "develop",
  "beta",
  "nightly",
  "dev",
] as const;
type KnownBranch = Exclude<ServiceBranch, "unknown">;
const versionPattern = /^(?:\d{1,5}\.){3}\d{1,5}$/u;
export function isKnownServiceBranch(v: unknown): v is KnownBranch {
  return typeof v === "string" && branches.includes(v as KnownBranch);
}
function projectedBranch(v: unknown): ServiceBranch {
  if (typeof v !== "string" || v.length > 16) return "unknown";
  const value = v.toLowerCase();
  return isKnownServiceBranch(value) ? value : "unknown";
}
export function branchFamily(
  branch: ServiceBranch,
): "stable" | "beta" | "development" | "unknown" {
  return branch === "main" || branch === "master" || branch === "stable"
    ? "stable"
    : branch === "develop" || branch === "beta"
      ? "beta"
      : branch === "nightly" || branch === "dev"
        ? "development"
        : "unknown";
}
export function projectArrVersionStatus(
  kind: ArrKind,
  bytes: Uint8Array,
):
  | ArrStatus
  | Readonly<{ state: "reachable"; version: string; branch: ServiceBranch }> {
  const basic = projectArrStatus(kind, bytes);
  if (basic.state !== "reachable" || bytes.length > maxArrStatusBytes)
    return basic;
  try {
    const raw = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    ) as Record<string, unknown>;
    return { ...basic, branch: projectedBranch(raw["branch"]) };
  } catch {
    return { state: "unexpected-service" };
  }
}
export const maxArrUpdateBytes = 256 * 1024;
type UpdateRead = Pick<ServiceUpdateEvidence, "state" | "candidateVersion">;
const unknownUpdate: UpdateRead = { state: "unknown", candidateVersion: null };
function compare(a: string, b: string) {
  const aa = a.split(".").map(Number),
    bb = b.split(".").map(Number);
  for (let i = 0; i < 4; i++) {
    const diff = aa[i]! - bb[i]!;
    if (diff) return Math.sign(diff);
  }
  return 0;
}
/** Native /api/v3/update is an upstream-facing recent update inventory.
 * Treat a single latest row on the exact configured branch as evidence.
 * Empty, refused, mixed branch, incomplete, duplicate, or contradictory
 * observations are unknown. Never consume a supplied URL, filename, hash
 * or release-note text, and never invoke an install operation. */
export function projectArrUpdate(
  installedVersion: string,
  configured: ServiceBranch,
  bytes: Uint8Array,
): UpdateRead {
  if (
    !versionPattern.test(installedVersion) ||
    !isKnownServiceBranch(configured) ||
    bytes.length > maxArrUpdateBytes
  )
    return unknownUpdate;
  try {
    const raw: unknown = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    );
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > 256)
      return unknownUpdate;
    const entries: Record<string, unknown>[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry))
        return unknownUpdate;
      const r = entry as Record<string, unknown>;
      if (
        typeof r["latest"] !== "boolean" ||
        typeof r["installed"] !== "boolean" ||
        typeof r["installable"] !== "boolean" ||
        typeof r["version"] !== "string" ||
        !versionPattern.test(r["version"])
      )
        return unknownUpdate;
      entries.push(r);
    }
    const latest = entries.filter((r) => r["latest"] === true);
    if (latest.length !== 1) return unknownUpdate;
    const r = latest[0]!,
      candidate = r["version"] as string;
    if (
      projectedBranch(r["branch"]) !== configured ||
      entries.some((x) => compare(x["version"] as string, candidate) > 0) ||
      entries.filter((x) => x["version"] === candidate).length !== 1 ||
      entries.some(
        (x) =>
          (x["installed"] === true &&
            compare(x["version"] as string, installedVersion) !== 0) ||
          (x["installable"] === true && x["latest"] !== true),
      )
    )
      return unknownUpdate;
    const difference = compare(candidate, installedVersion);
    if (difference > 0 && r["installable"] === true && r["installed"] === false)
      return { state: "available", candidateVersion: candidate };
    if (
      difference === 0 &&
      r["installed"] === true &&
      r["installable"] === false
    )
      return { state: "current", candidateVersion: null };
    return unknownUpdate;
  } catch {
    return unknownUpdate;
  }
}
