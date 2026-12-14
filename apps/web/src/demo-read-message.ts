export type DemoReadStatus = "limited" | "timed-out" | "cancelled";

export function readInterruption(value: unknown): DemoReadStatus | null {
  if (typeof value !== "object" || value === null || !("status" in value))
    return null;
  switch (value.status) {
    case "limited":
      return "reason" in value &&
        (value.reason === "account-limit" ||
          value.reason === "source-limit" ||
          value.reason === "service-limit")
        ? "limited"
        : null;
    case "timed-out":
    case "cancelled":
      return value.status;
    default:
      return null;
  }
}
