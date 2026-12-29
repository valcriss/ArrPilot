import { isIP } from "node:net";

/** A canonical DNS HTTPS origin used by production preparation and explicit
 * edge registration. No network lookup and no inference of TLS reachability. */
export function readProductionOrigin(value: string | undefined): URL | null {
  if (!value || value.length > 512 || value !== value.trim()) return null;
  try {
    const origin = new URL(value);
    if (
      origin.protocol !== "https:" ||
      origin.origin !== value ||
      origin.port === "0" ||
      origin.hostname.endsWith(".") ||
      origin.hostname.endsWith(".localhost") ||
      isIP(origin.hostname.replace(/^\[|\]$/gu, "")) ||
      !origin.hostname.includes(".") ||
      !origin.hostname
        .split(".")
        .every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
    )
      return null;
    return origin;
  } catch {
    return null;
  }
}
