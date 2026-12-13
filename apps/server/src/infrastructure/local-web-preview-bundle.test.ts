import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { loadLocalWebPreviewBundle } from "./local-web-preview-bundle.js";

const clean: string[] = [];
const document =
  '<script src="/assets/app.js"></script><link href="/assets/app.css"><div id="root"></div>';
afterEach(async () => {
  for (const root of clean.splice(0))
    await rm(root, { recursive: true, force: true });
});

async function fixture(html = document) {
  const root = await mkdtemp(join(tmpdir(), "arrpilot-preview-assets-"));
  clean.push(root);
  await mkdir(join(root, "assets"));
  await writeFile(join(root, "index.html"), html);
  await writeFile(join(root, "assets/app.js"), "export {};");
  await writeFile(join(root, "assets/app.css"), "body{}");
  return root;
}

test("marks the bundled document and exposes only known compiled paths", async () => {
  const page = await loadLocalWebPreviewBundle(await fixture());
  expect(page.html).toContain('<div id="root" data-packaged-preview>');
  expect(page.assets.get("/assets/app.js")?.contentType).toContain(
    "javascript",
  );
  expect(page.assets.get("/assets/app.css")?.contentType).toContain("text/css");
  expect(page.assets.has("/assets/missing.js")).toBe(false);
});

test.each([
  document.replace("/assets/app.js", "https://fixture.invalid/app.js"),
  document.replace("/assets/app.css", "/assets/missing.css"),
  document.replace('<div id="root"></div>', ""),
])(
  "rejects a document without the expected roots and local references",
  async (html) => {
    await expect(
      loadLocalWebPreviewBundle(await fixture(html)),
    ).rejects.toThrow();
  },
);

test("rejects symlinks, missing files and unusable file sizes instead of serving anything else", async () => {
  const root = await fixture();
  const script = join(root, "assets/app.js");
  await writeFile(script, "");
  await expect(loadLocalWebPreviewBundle(root)).rejects.toThrow();
  await rm(script);
  await expect(loadLocalWebPreviewBundle(root)).rejects.toThrow();
  await symlink(join(root, "index.html"), script);
  await expect(loadLocalWebPreviewBundle(root)).rejects.toThrow();
});
