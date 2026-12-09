import { expect, test } from "vitest";
import { projectDemoRadarrFile } from "./demo-radarr-movie-file.js";
import { createLocalRadarrMovieFileFixture } from "../infrastructure/local-arr-read-fixture.js";

const raw = {
  id: 401,
  movieId: 31,
  path: "/fixture/private-movie-path.example",
  quality: { quality: { name: "Do not use the name", resolution: 1080 } },
};

test("only keeps the declared supported resolution from a unique matching file", () => {
  expect(projectDemoRadarrFile(31, [raw])).toEqual({ resolution: 1080 });
  expect(
    projectDemoRadarrFile(31, [
      { ...raw, quality: { quality: { resolution: 720 } } },
    ]),
  ).toEqual({ resolution: 720 });
  expect(
    projectDemoRadarrFile(31, [
      { ...raw, quality: { quality: { resolution: 2160 } } },
    ]),
  ).toEqual({ resolution: 2160 });
});

test("rejects foreign, missing, ambiguous or malformed observations without inferring from labels", () => {
  for (const payload of [
    null,
    [],
    [null],
    [{}],
    [raw, { ...raw, id: 402 }],
    [{ ...raw, movieId: 32 }],
    [{ ...raw, id: 0 }],
    [{ ...raw, id: "401" }],
    [{ ...raw, quality: null }],
    [{ ...raw, quality: { quality: "2160p" } }],
    [{ ...raw, quality: { quality: { name: "2160p" } } }],
    [{ ...raw, quality: { quality: { resolution: 480 } } }],
    [{ ...raw, quality: { quality: { resolution: "1080" } } }],
  ])
    expect(projectDemoRadarrFile(31, payload)).toBeNull();
  for (const id of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1])
    expect(() =>
      createLocalRadarrMovieFileFixture(id, () => [], {
        port: 8080,
        key: "fictional-test-key",
      }),
    ).toThrow("Invalid local Radarr movie id");
});
