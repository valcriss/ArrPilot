import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";

const root = new URL("../../docs/.vitepress/dist/", import.meta.url);
const guides = [
  "installation",
  "administration",
  "user-guide",
  "mcp",
  "troubleshooting",
  "acceptance",
];
const paths = [
  "index.html",
  "fr/index.html",
  ...guides.flatMap((name) => [name + ".html", "fr/" + name + ".html"]),
];
test("bilingual built site has parallel routes, locale headings and valid base links", () => {
  for (const path of paths) {
    const html = readFileSync(new URL(path, root), "utf8");
    assert.match(
      html,
      path.startsWith("fr/") ? /<html lang="fr-FR"/u : /<html lang="en-US"/u,
      path,
    );
    for (const match of html.matchAll(
      /href="(\/ArrPilot\/[^"#?]*)(?:[?#][^"]*)?"/gu,
    )) {
      let destination = decodeURIComponent(match[1].slice("/ArrPilot/".length));
      if (!destination || destination.endsWith("/"))
        destination += "index.html";
      assert.ok(
        existsSync(new URL(destination, root)),
        path + " -> " + destination,
      );
    }
    assert.doesNotMatch(html, /href="\/ArrPilot\/fr\/en\//u);
  }
  assert.equal(
    readdirSync(new URL("fr/", root)).filter((f) => f.endsWith(".html")).length,
    7,
  );
});
