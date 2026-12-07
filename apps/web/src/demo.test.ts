import { describe, expect, it } from "vitest";
import { instanceLabel, readDemo } from "./demo";

describe("fictional observations", () => {
  it("limits the queue and catalogues to the chosen instance", () => {
    const view = readDemo("normal", "series");
    expect(view.queue.map(({ id }) => id)).toEqual(["latitude"]);
    expect(view.catalogue("movies", "")).toEqual([]);
    expect(view.catalogue("series", "   zero ")).toHaveLength(1);
    expect(instanceLabel("series")).toContain("Sonarr");
    expect(instanceLabel("absent")).toBe("Instance inconnue");
  });

  it("distinguishes an unreachable instance from a genuinely empty dashboard", () => {
    const partial = readDemo("partial");
    expect(partial.partial).toBe(true);
    expect(partial.queue).toHaveLength(2);
    expect(
      partial.instances.find((instance) => instance.id === "uhd")?.status,
    ).toBe("Inaccessible");
    expect(readDemo("partial", "uhd").unavailable).toBe(true);
    expect(readDemo("partial", "hd").partial).toBe(false);
    expect(readDemo("empty").instances).toEqual([]);
    expect(readDemo("empty").queue).toEqual([]);
  });
});
