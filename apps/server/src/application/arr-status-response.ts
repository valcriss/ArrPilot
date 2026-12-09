export type ArrKind = "Sonarr" | "Radarr";

export type ArrStatus =
  | Readonly<{ state: "reachable"; version: string }>
  | Readonly<{
      state: "auth-rejected" | "unexpected-service" | "timeout" | "unavailable";
    }>;

export const maxArrStatusBytes = 32 * 1024;

export function arrStatusWithoutBody(code: number | undefined): ArrStatus {
  return {
    state:
      code === 401 || code === 403
        ? "auth-rejected"
        : code !== undefined && code >= 500
          ? "unavailable"
          : "unexpected-service",
  };
}

export function acceptsArrStatusContentType(value: string): boolean {
  return /^application\/json(?:\s*;|$)/iu.test(value);
}

/** Return only the expected product and a bounded numeric version string. */
export function projectArrStatus(kind: ArrKind, bytes: Uint8Array): ArrStatus {
  if (bytes.length > maxArrStatusBytes) return { state: "unexpected-service" };
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { state: "unexpected-service" };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return { state: "unexpected-service" };
  const { appName, version } = value as Record<string, unknown>;
  return appName === kind &&
    typeof version === "string" &&
    /^(?:\d{1,5}\.){3}\d{1,5}$/u.test(version)
    ? { state: "reachable", version }
    : { state: "unexpected-service" };
}
