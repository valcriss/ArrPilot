import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";

const root = new URL("../../docs/specifications/", import.meta.url);

const allowedStatuses = new Set([
  "Planifiée",
  "En revue (partiel)",
  "Prototype partiel",
  "Démo partielle",
  "Partielle",
  "Terminée",
  "Roadmap future",
]);

test("each canonical requirement has exactly one traceability row with resolvable local evidence", () => {
  const chapters = readdirSync(root).filter((name) =>
    /^\d{2}-.+\.md$/u.test(name),
  );
  assert.equal(
    chapters.length,
    22,
    "the current approved specification chapters",
  );
  const requirements = new Map();
  for (const chapter of chapters) {
    const source = readFileSync(new URL(chapter, root), "utf8");
    const anchors = [...source.matchAll(/<a id="([a-z]+-\d{3})"><\/a>/gu)];
    assert.ok(anchors.length > 0, chapter);
    assert.ok(source.includes("## Validation de chapitre"), chapter);
    for (const [, anchor] of anchors) {
      assert.ok(!requirements.has(anchor), `duplicated requirement ${anchor}`);
      assert.ok(
        source.includes(`**${anchor.toUpperCase()} —`),
        `missing canonical requirement heading ${anchor}`,
      );
      requirements.set(anchor, chapter);
    }
  }

  const matrix = readFileSync(new URL("traceability.md", root), "utf8");
  const rows = new Set();
  for (const line of matrix.split(/\r?\n/u)) {
    if (!/^\| \[[A-Z]+-\d+\]/u.test(line)) continue;
    const columns = line.split("|").map((cell) => cell.trim());
    assert.equal(columns.length, 10, line);
    const [
      ,
      requirement,
      ,
      phases,
      acceptance,
      issue,
      pullRequest,
      evidence,
      status,
    ] = columns;
    const match = /^\[([A-Z]+-\d{3})\]\(([^)]+)\)$/u.exec(requirement);
    assert.ok(match, requirement);
    const anchor = match[1].toLowerCase();
    const chapter = requirements.get(anchor);
    assert.ok(chapter, `unknown requirement ${anchor}`);
    assert.ok(!rows.has(anchor), `duplicate traceability row ${anchor}`);
    assert.equal(match[2], `${chapter}#${anchor}`);
    assert.ok(phases, `missing phases for ${anchor}`);
    assert.ok(
      acceptance.endsWith(`(${chapter}#validation-de-chapitre)`),
      `invalid chapter acceptance reference for ${anchor}`,
    );
    assert.match(
      issue,
      /^\[#\d+\]\(https:\/\/github\.com\/valcriss\/ArrPilot\/issues\/[1-9]\d*\)$/u,
      `missing issue reference for ${anchor}`,
    );
    const issueNumber = /\[#(\d+)\]/u.exec(issue)?.[1];
    assert.ok(
      issue.endsWith(`/issues/${issueNumber})`),
      `issue label and destination differ for ${anchor}`,
    );
    assert.ok(allowedStatuses.has(status), `unknown status ${status}`);
    if (status !== "Planifiée" && status !== "Roadmap future") {
      assert.ok(
        pullRequest && pullRequest !== "—" && evidence && evidence !== "—",
        `missing evidence for ${anchor}: ${status}`,
      );
    }
    // A structural test cannot establish completed product acceptance.
    // Human review and executed test references remain the source of truth.
    if (status === "Terminée") {
      assert.match(
        pullRequest,
        /https:\/\/github\.com\/valcriss\/ArrPilot\/pull\/[1-9]\d*/u,
      );
      assert.match(evidence, /\]\([^)]+\)/u);
    }
    for (const [, link] of line.matchAll(/\]\(([^)]+)\)/gu)) {
      if (/^https:\/\//u.test(link)) continue;
      assert.ok(
        existsSync(new URL(link.split("#")[0], root)),
        `unresolvable local link ${anchor}: ${link}`,
      );
    }
    rows.add(anchor);
  }
  assert.deepEqual([...rows].sort(), [...requirements.keys()].sort());
});
