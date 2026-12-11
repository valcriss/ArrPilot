import assert from "node:assert/strict";
import { projectDemoRadarrFile } from "../dist/application/demo-radarr-movie-file.js";
import { createLocalRadarrMovieFileFixture } from "../dist/infrastructure/local-arr-read-fixture.js";

export async function checkRadarrEmptyFileCatalogue(movieId, options) {
  function project(raw) {
    return Array.isArray(raw)
      ? { count: raw.length, observedFile: projectDemoRadarrFile(movieId, raw) }
      : null;
  }

  const allowed = createLocalRadarrMovieFileFixture(movieId, project, options);
  assert.deepEqual(await allowed(), { count: 0, observedFile: null });

  let projected = false;
  const rejected = createLocalRadarrMovieFileFixture(
    movieId,
    (raw) => {
      projected = true;
      return project(raw);
    },
    { ...options, key: "invalid-test-key-not-from-user" },
  );
  await assert.rejects(rejected, {
    message: "Local Radarr movie files unavailable",
  });
  assert.equal(
    projected,
    false,
    "A rejected read must not produce an empty result",
  );
}
