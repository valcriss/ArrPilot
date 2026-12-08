import { afterEach, expect, test, vi } from "vitest";
import { fetchDemoSeries } from "./demo-series-client";

afterEach(() => vi.unstubAllGlobals());

test("request the demo through same-origin authenticated GET only", async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({ series: [] }));
  vi.stubGlobal("fetch", mock);
  const signal = new AbortController().signal;
  await expect(fetchDemoSeries(signal)).resolves.toEqual([]);
  expect(mock).toHaveBeenCalledExactlyOnceWith("/api/v1/demo/series", {
    method: "GET",
    credentials: "same-origin",
    redirect: "error",
    cache: "no-store",
    headers: { Accept: "application/json" },
    signal,
  });
});

test("do not display arbitrary data for missing session or malformed response", async () => {
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({ secret: "hidden" }, { status: 401 }),
      )
      .mockResolvedValueOnce(Response.json({ series: "invalid" })),
  );
  const signal = new AbortController().signal;
  await expect(fetchDemoSeries(signal)).rejects.toThrow(
    /^Unable to load demo catalogue$/,
  );
  await expect(fetchDemoSeries(signal)).rejects.toThrow(
    /^Invalid demo series response$/,
  );
});
