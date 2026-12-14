import { expect, test, vi } from "vitest";
import { createDisposableArrLookupContract } from "./disposable-arr-lookup-contract.js";
import { projectFixtureTitleCandidates } from "./fixture-title-discovery.js";

const source = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const signal = new AbortController().signal;
const sonarr = {
  source,
  kind: "sonarr" as const,
  title: "L'été & la mer",
  year: 2026,
};
const radarr = { source, kind: "radarr" as const, title: "tmdb:17" };
const series = [
  {
    title: "L'été & la mer",
    year: 2026,
    tvdbId: 42,
    seasons: [{ seasonNumber: 3 }],
    images: [{ url: "https://example.invalid/ignore" }],
  },
];
const films = [{ tmdbId: 17, title: "Film fictif", year: 0 }];
const encode = (data: unknown) =>
  new TextEncoder().encode(JSON.stringify(data));
const response = (data: unknown) => ({
  status: 200,
  contentType: "application/json; charset=utf-8",
  body: encode(data),
});

test("uses only the fixed GET and term parameter, preserving source and bounds", async () => {
  const wire = vi
    .fn()
    .mockResolvedValueOnce(response(series))
    .mockResolvedValueOnce(response(films));
  const lookup = createDisposableArrLookupContract(wire);
  const a = await lookup(sonarr, signal);
  const b = await lookup(radarr, signal);
  expect(a).toEqual(series);
  expect(b).toEqual(films);
  expect(wire).toHaveBeenNthCalledWith(
    1,
    {
      source,
      method: "GET",
      path: "/api/v3/series/lookup",
      query: "term=L%27%C3%A9t%C3%A9+%26+la+mer",
    },
    signal,
  );
  expect(wire).toHaveBeenNthCalledWith(
    2,
    {
      source,
      method: "GET",
      path: "/api/v3/movie/lookup",
      query: "term=tmdb%3A17",
    },
    signal,
  );
  const projected = projectFixtureTitleCandidates(
    { kind: sonarr.kind, title: sonarr.title, year: sonarr.year },
    a,
  );
  expect(JSON.stringify(projected)).not.toContain("example.invalid");
  expect(projected).toMatchObject({
    state: "observed",
    candidates: [{ id: 42, seasons: [3] }],
  });
});

test("distinguishes an empty response from an invalid or unavailable response", async () => {
  const ok = response([]);
  const wire = vi
    .fn()
    .mockResolvedValueOnce(ok)
    .mockResolvedValueOnce({ ...ok, status: 302 })
    .mockResolvedValueOnce({ ...ok, status: 503 })
    .mockResolvedValueOnce({ ...ok, contentType: "text/html" })
    .mockResolvedValueOnce({ ...ok, contentType: null })
    .mockResolvedValueOnce({ ...ok, body: new Uint8Array([0xff]) })
    .mockResolvedValueOnce({ ...ok, body: new Uint8Array(256 * 1024 + 1) })
    .mockResolvedValueOnce({ ...ok, body: new TextEncoder().encode("{") })
    .mockResolvedValueOnce(response({ rows: [] }))
    .mockResolvedValueOnce(
      response([{ tmdbId: 17, title: "Incorrect source" }]),
    )
    .mockResolvedValueOnce(response(new Array(129).fill(series[0])))
    .mockRejectedValueOnce(new Error("not available"));
  const lookup = createDisposableArrLookupContract(wire);
  expect(await lookup(sonarr, signal)).toEqual([]);
  for (let i = 0; i < 11; i++) expect(await lookup(sonarr, signal)).toBeNull();
  expect(wire).toHaveBeenCalledTimes(12);
});

test("rejects malformed or cancelled requests without using the responder", async () => {
  const stop = new AbortController();
  const wire = vi.fn(async () => {
    stop.abort();
    return response(series);
  });
  const lookup = createDisposableArrLookupContract(wire);
  expect(await lookup({ ...sonarr, title: "tvdb:broken" }, signal)).toBeNull();
  expect(await lookup({ ...sonarr, title: "tmdb:42" }, signal)).toBeNull();
  expect(await lookup({ ...sonarr, title: "foo\tbar" }, signal)).toBeNull();
  expect(
    await lookup({ ...sonarr, source: "https://example.invalid" }, signal),
  ).toBeNull();
  expect(await lookup(sonarr, AbortSignal.abort())).toBeNull();
  expect(wire).not.toHaveBeenCalled();
  expect(await lookup(sonarr, stop.signal)).toBeNull();
  expect(wire).toHaveBeenCalledOnce();
});
