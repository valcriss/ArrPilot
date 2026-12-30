import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import console from "node:console";
import process from "node:process";
import { createHash } from "node:crypto";
import { readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { URL } from "node:url";

// A reproducible single-file asset. Only the exact local Vite outputs are
// inlined. The browser has no network or other resource origins. Fail closed
// if the build emits additional chunks/assets rather than shipping a partial UI.
const mode = process.argv[2];
assert.ok(
  process.argv.length === 2 ||
    (process.argv.length === 3 &&
      (mode === "calendar" ||
        mode === "diagnostics" ||
        mode === "queue" ||
        mode === "health" ||
        mode === "wanted" ||
        mode === "quality" ||
        mode === "lists" ||
        mode === "movie-lookup" ||
        mode === "series-lookup" ||
        mode === "releases" ||
        mode === "movie-preparation" ||
        mode === "series-preparation")),
);
const output = new URL("../dist/", import.meta.url);
const dir = mode ? new URL(`${mode}-build/`, output) : output;
const filename =
  mode === "calendar"
    ? "grouped-calendar.html"
    : mode === "diagnostics"
      ? "source-diagnostics.html"
      : mode === "queue"
        ? "download-queue.html"
        : mode === "health"
          ? "instance-health.html"
          : mode === "wanted"
            ? "wanted-media.html"
            : mode === "quality"
              ? "quality-profiles.html"
              : mode === "lists"
                ? "personal-lists.html"
                : mode === "movie-lookup"
                  ? "movie-lookup.html"
                  : mode === "series-lookup"
                    ? "series-lookup.html"
                    : mode === "releases"
                      ? "release-observation.html"
                      : mode === "movie-preparation"
                        ? "movie-preparation.html"
                        : mode === "series-preparation"
                          ? "series-preparation.html"
                          : "library-overview.html";
const htmlFile = new URL(mode ? `${mode}.html` : "index.html", dir);
const html = await readFile(htmlFile, "utf8");
const scripts = [
  ...html.matchAll(
    /<script\s+type="module"(?:\s+crossorigin)?\s+src="\/assets\/([\w.-]+\.js)"><\/script>/gu,
  ),
];
const styles = [
  ...html.matchAll(
    /<link\s+rel="stylesheet"(?:\s+crossorigin)?\s+href="\/assets\/([\w.-]+\.css)">/gu,
  ),
];
assert.equal(scripts.length, 1, "Expected one script bundle");
assert.equal(styles.length, 1, "Expected one CSS bundle");
const assetDir = new URL("assets/", dir);
assert.deepEqual(
  (await readdir(assetDir)).sort(),
  [scripts[0][1], styles[0][1]].sort(),
);
const js = (
  await readFile(new URL(scripts[0][1], assetDir), "utf8")
).replaceAll(/<\/script/giu, "<\\/script");
const css = await readFile(new URL(styles[0][1], assetDir), "utf8");
assert.ok(!/<\/style/iu.test(css));
const hash = (value) =>
  "'sha256-" + createHash("sha256").update(value).digest("base64") + "'";
const policy = `default-src 'none'; script-src ${hash(js)}; style-src ${hash(css)}; connect-src 'none'; img-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'`;
const bundled = html
  .replace(scripts[0][0], () => `<script type="module">${js}</script>`)
  .replace(styles[0][0], () => `<style>${css}</style>`)
  .replace(
    "<head>",
    `<head>\n<meta http-equiv="Content-Security-Policy" content="${policy}">`,
  );
assert.ok(
  !/<script[^>]+src=|<link[^>]+href=|<iframe/iu.test(bundled.replace(js, "")),
);
assert.ok(
  Buffer.byteLength(JSON.stringify(bundled), "utf8") < 512 * 1024 - 1024,
  "App exceeds bounded resource size",
);
await writeFile(new URL(filename, output), bundled, "utf8");
await rm(htmlFile);
await rm(assetDir, { recursive: true });
if (mode) await rm(dir, { recursive: true });
console.log(
  `Built ${join(output.pathname, filename)} (${Buffer.byteLength(bundled, "utf8")} bytes)`,
);
