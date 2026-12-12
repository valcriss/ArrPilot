export const demoInstallationDiagnosticsPath =
  "/api/v1/demo/installation-diagnostics";

const databases = ["verified", "wal-required"] as const;
const administrators = [
  "unchecked",
  "missing",
  "inactive",
  "password-required",
  "configured",
] as const;
const secondFactors = ["unchecked", "missing", "pending", "confirmed"] as const;

export type DemoInstallationDiagnostics = Readonly<{
  database: (typeof databases)[number];
  administrator: (typeof administrators)[number];
  secondFactor: (typeof secondFactors)[number];
  readiness: "not-assessed";
}>;

function contains<T extends string>(
  choices: readonly T[],
  value: unknown,
): value is T {
  return typeof value === "string" && choices.some((entry) => entry === value);
}

/** Closed transport shape: reject rather than accidentally propagate detail. */
export function readDemoInstallationDiagnostics(
  value: unknown,
): DemoInstallationDiagnostics | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const item = value as Record<string, unknown>;
  const { database, administrator, secondFactor, readiness } = item;
  if (
    Object.keys(item).length !== 4 ||
    !contains(databases, database) ||
    !contains(administrators, administrator) ||
    !contains(secondFactors, secondFactor) ||
    readiness !== "not-assessed" ||
    (database === "wal-required") !== (administrator === "unchecked") ||
    (administrator !== "configured" && secondFactor !== "unchecked") ||
    (administrator === "configured" && secondFactor === "unchecked")
  )
    return null;
  return { database, administrator, secondFactor, readiness };
}
