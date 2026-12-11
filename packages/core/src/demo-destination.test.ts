import { describe, expect, it } from "vitest";
import { previewDemoDestination } from "./demo-destination.js";

const sources = [
  { id: "sonarr-main", kind: "sonarr", state: "available" },
  { id: "sonarr-east", kind: "sonarr", state: "available" },
  { id: "sonarr-offline", kind: "sonarr", state: "unavailable" },
  { id: "sonarr-unknown", kind: "sonarr", state: "unknown" },
  { id: "radarr-main", kind: "radarr", state: "available" },
] as const;
const defaults = {
  kind: "sonarr",
  preference: "sonarr-east",
  installationDefault: "sonarr-main",
} as const;

describe("read-only destination preview", () => {
  it("chooses the explicit compatible instance before any defaults", () => {
    expect(
      previewDemoDestination(sources, { ...defaults, explicit: "sonarr-main" }),
    ).toStrictEqual({
      state: "selected",
      id: "sonarr-main",
      reason: "explicit",
    });
  });

  it.each([
    "sonarr-offline",
    "sonarr-unknown",
    "radarr-main",
    "sonarr-hidden",
    "not-known",
  ])(
    "refuses the explicit instance %s without naming it or choosing a fallback",
    (explicit) => {
      expect(
        previewDemoDestination(sources, { ...defaults, explicit }),
      ).toStrictEqual({
        state: "explicit-unavailable",
      });
    },
  );

  it("prefers the user's choice and skips unavailable implicit references", () => {
    expect(previewDemoDestination(sources, defaults)).toStrictEqual({
      state: "selected",
      id: "sonarr-east",
      reason: "preference",
    });
    expect(
      previewDemoDestination(sources, {
        ...defaults,
        preference: "sonarr-offline",
      }),
    ).toStrictEqual({
      state: "selected",
      id: "sonarr-main",
      reason: "installation-default",
    });
  });

  it("takes the only compatible instance or asks without guessing", () => {
    expect(
      previewDemoDestination(sources, {
        kind: "radarr",
        preference: "sonarr-east",
      }),
    ).toStrictEqual({
      state: "selected",
      id: "radarr-main",
      reason: "only",
    });
    expect(previewDemoDestination(sources, { kind: "sonarr" })).toStrictEqual({
      state: "choose",
    });
    expect(
      previewDemoDestination([sources[2], sources[3]], { kind: "sonarr" }),
    ).toStrictEqual({ state: "none" });
  });

  it("does not substitute another choice after the explicit instance loses access", () => {
    const fewerSources = sources.filter(({ id }) => id !== "sonarr-east");
    expect(
      previewDemoDestination(fewerSources, {
        ...defaults,
        explicit: "sonarr-east",
      }),
    ).toStrictEqual({ state: "explicit-unavailable" });
  });
});
