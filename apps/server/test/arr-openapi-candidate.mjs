import { Buffer } from "node:buffer";
import {
  constants,
  closeSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
} from "node:fs";
import process from "node:process";
import { URL } from "node:url";
import { compareCandidate } from "./arr-openapi-read-contract.mjs";

const maxBytes = 2 * 1024 * 1024;

function readLocalDocument(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size === 0 || stat.size > maxBytes)
      throw new Error();
    const bytes = Buffer.alloc(maxBytes + 1);
    let used = 0;
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used, null);
      if (count === 0) break;
      used += count;
    }
    if (used > maxBytes) throw new Error();
    const document = JSON.parse(bytes.toString("utf8", 0, used));
    if (
      typeof document?.openapi !== "string" ||
      !/^3\.[0-9]{1,2}\.[0-9]{1,2}$/u.test(document.openapi) ||
      !document.paths ||
      typeof document.paths !== "object" ||
      Array.isArray(document.paths)
    )
      throw new Error();
    return document;
  } finally {
    closeSync(fd);
  }
}

function report(result, code) {
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.exitCode = code;
}

function main([kind, path, ...extra]) {
  if ((kind !== "sonarr" && kind !== "radarr") || !path || extra.length > 0) {
    return report(
      {
        status: "not-analyzed",
        reason:
          "Usage: node arr-openapi-candidate.mjs <sonarr|radarr> <local OpenAPI JSON>",
      },
      2,
    );
  }
  let document;
  try {
    document = readLocalDocument(path);
  } catch {
    return report(
      {
        status: "not-analyzed",
        reason: "Expected a readable OpenAPI 3 JSON file of at most 2 MiB.",
      },
      2,
    );
  }
  const lock = JSON.parse(
    readFileSync(
      new URL("./arr-openapi-read-lock.json", import.meta.url),
      "utf8",
    ),
  );
  const baseline = lock.sources[kind];
  const observations = compareCandidate(document, baseline);
  return report(
    {
      status:
        observations.length === 0 ? "no-difference-found" : "review-needed",
      kind,
      baselineApplicationVersion: baseline.applicationVersion,
      candidateOpenApiVersion: document.openapi,
      scope: "Document only: selected reads; no binary compatibility test.",
      observations,
    },
    observations.length === 0 ? 0 : 1,
  );
}

main(process.argv.slice(2));
