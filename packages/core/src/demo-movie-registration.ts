export const demoMovieRegistrationPath = "/api/v1/demo/movie-registration";
export const demoMovieIdPattern = /^demo-[a-z0-9-]{1,59}$/u;

export type DemoMovieRegistration =
  | { state: "registered"; hasFile: boolean }
  | { state: "not-registered" }
  | { state: "unverified" };

export function readDemoMovieRegistration(
  value: unknown,
): DemoMovieRegistration | null {
  if (typeof value !== "object" || value === null || !("state" in value))
    return null;
  switch (value.state) {
    case "registered":
      return "hasFile" in value && typeof value.hasFile === "boolean"
        ? { state: value.state, hasFile: value.hasFile }
        : null;
    case "not-registered":
    case "unverified":
      return { state: value.state };
    default:
      return null;
  }
}
