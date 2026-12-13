import process from "node:process";
import { runLocalPreviewServe } from "../dist/cli/local-preview-serve.js";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const cleanup = [];
const stopping = new globalThis.AbortController();
const stop = () => stopping.abort();
process.on("SIGTERM", stop);
try {
  const fixture = await localPreviewFixture({
    after: (callback) => cleanup.push(callback),
  });
  process.exitCode = await runLocalPreviewServe(
    fixture.file,
    fixture.env,
    {
      stdout: (line) =>
        process.stdout.write(
          JSON.stringify({
            url: line.trim(),
            email: fixture.email,
            password: fixture.password,
            code: localPreviewFixtureCode(),
          }) + "\n",
        ),
      stderr: (line) => process.stderr.write(line),
    },
    stopping.signal,
  );
} finally {
  process.off("SIGTERM", stop);
  for (const callback of cleanup.reverse()) await callback();
}
