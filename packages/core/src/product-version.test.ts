import { describe, expect, it } from "vitest";
import manifest from "../package.json" with { type: "json" };
import { productVersion, readProductVersion } from "./product-version.js";

describe("product version from immutable package metadata", () => {
  it("uses the packaged manifest rather than runtime environment", () => {
    expect(productVersion).toBe(manifest.version);
    expect(readProductVersion("1.10.2")).toBe("1.10.2");
    expect(readProductVersion("0.9.0")).toBe("0.9.0");
  });

  it.each([
    "v1.2.3",
    "1.2.3-beta",
    "01.2.3",
    "1.02.3",
    "1.2.03",
    "1.2.3\n",
    "1.2.3 ",
    "1.2.٣",
    "1.2",
    "",
    1,
    null,
    "1".repeat(65) + ".0.0",
  ])("rejects malformed official metadata %s", (value) => {
    expect(() => readProductVersion(value)).toThrow("Unusable product version");
  });
});
