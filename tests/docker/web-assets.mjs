import assert from "node:assert/strict";
import console from "node:console";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import process from "node:process";

const root = resolve(process.argv[2] ?? "apps/web/dist");
const folder = join(root, "assets");
assert.ok((await lstat(root)).isDirectory());
assert.ok((await lstat(folder)).isDirectory());

const indexPath = join(root, "index.html");
const indexStat = await lstat(indexPath);
assert.ok(indexStat.isFile() && indexStat.size > 0 && indexStat.size < 65_536);
const index = await readFile(indexPath, "utf8");
assert.match(index, /<div id="root"><\/div>/u);
assert.match(index, /<title>ArrPilot<\/title>/u);
const files = await readdir(folder, { withFileTypes: true });
assert.ok(files.length > 0 && files.length <= 256);
for (const file of files) {
  assert.ok(file.isFile() && /^[a-zA-Z0-9_-]+\.(?:js|css)$/u.test(file.name));
  const size = (await lstat(join(folder, file.name))).size;
  assert.ok(size > 0 && size <= 4 * 1024 * 1024);
}
const referenced = [...index.matchAll(/\b(src|href)=(["'])(.*?)\2/gu)].map(
  (match) => match[3],
);
assert.ok(referenced.length >= 2);
for (const path of referenced) {
  assert.match(path, /^\/assets\/[a-zA-Z0-9_-]+\.(?:js|css)$/u);
  assert.ok(files.some(({ name }) => "/assets/" + name === path));
}
const entry = referenced.find((path) => path.endsWith(".js"));
assert.ok(entry && referenced.some((path) => path.endsWith(".css")));
console.log(entry);
