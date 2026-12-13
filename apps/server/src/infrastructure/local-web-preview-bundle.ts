import { Buffer } from "node:buffer";
import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const defaultBundle = fileURLToPath(
  new URL("../../../web/dist", import.meta.url),
);
const root = '<div id="root"></div>';
const assetName = /^[a-zA-Z0-9_-]+\.(?:js|css)$/u;
const assetLimit = 4 * 1024 * 1024;
const bundleLimit = 8 * 1024 * 1024;

function unavailable() {
  return new Error("The packaged Web preview is unavailable");
}

async function readFileBounded(path: string, limit: number) {
  const descriptor = await open(
    path,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW ?? 0) |
      (constants.O_NONBLOCK ?? 0),
  );
  try {
    const stat = await descriptor.stat();
    if (!stat.isFile() || stat.size < 1 || stat.size > limit)
      throw unavailable();
    const buffer = Buffer.alloc(stat.size + 1);
    let at = 0;
    while (at < buffer.length) {
      const { bytesRead } = await descriptor.read(
        buffer,
        at,
        buffer.length - at,
        at,
      );
      if (bytesRead === 0) break;
      at += bytesRead;
    }
    if (at !== stat.size) throw unavailable();
    return buffer.subarray(0, at);
  } finally {
    await descriptor.close();
  }
}

/** Load trusted build files once. HTTP requests never select filesystem paths. */
export async function loadLocalWebPreviewBundle(directory = defaultBundle) {
  if (!(await lstat(directory)).isDirectory()) throw unavailable();
  const assetsDirectory = join(directory, "assets");
  if (!(await lstat(assetsDirectory)).isDirectory()) throw unavailable();
  const html = (
    await readFileBounded(join(directory, "index.html"), 65_536)
  ).toString("utf8");
  if (html.split(root).length !== 2) throw unavailable();
  const names = await readdir(assetsDirectory, { withFileTypes: true });
  if (names.length === 0 || names.length > 32) throw unavailable();
  const assets = new Map<string, { contentType: string; body: Uint8Array }>();
  let total = 0;
  for (const entry of names) {
    if (!entry.isFile() || !assetName.test(entry.name)) throw unavailable();
    const body = await readFileBounded(
      join(assetsDirectory, entry.name),
      Math.min(assetLimit, bundleLimit - total),
    );
    total += body.length;
    assets.set("/assets/" + entry.name, {
      body,
      contentType: entry.name.endsWith(".css")
        ? "text/css; charset=utf-8"
        : "text/javascript; charset=utf-8",
    });
  }
  const references = [...html.matchAll(/\b(?:src|href)=(["'])(.*?)\1/gu)].map(
    (match) => match[2]!,
  );
  if (
    !references.some((path) => path.endsWith(".js")) ||
    !references.some((path) => path.endsWith(".css")) ||
    references.some((path) => !assets.has(path))
  )
    throw unavailable();
  return {
    html: html.replace(root, '<div id="root" data-packaged-preview></div>'),
    assets,
  };
}
