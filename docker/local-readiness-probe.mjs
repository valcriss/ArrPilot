import { Buffer } from "node:buffer";
import { resolve } from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

/** Observe only the readiness contract currently shipped by the closed kit.
 * No general HTTP client and no interpretation of unrecognized responses. */
export async function observeLocalReadiness(
  host,
  port,
  fetch = globalThis.fetch,
) {
  if (
    host !== "127.0.0.1" ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  )
    return "unverified";

  try {
    const response = await fetch(`http://127.0.0.1:${port}/health/ready`, {
      method: "GET",
      redirect: "error",
      signal: globalThis.AbortSignal.timeout(2000),
      headers: { Accept: "application/json" },
    });
    if (
      response.status !== 503 ||
      response.redirected ||
      !/^application\/json(?:\s*;|$)/iu.test(
        response.headers.get("content-type") ?? "",
      ) ||
      !response.body
    ) {
      await response.body?.cancel();
      return "unverified";
    }
    const reader = response.body.getReader();
    const chunks = [];
    let length = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        length += value.byteLength;
        if (length > 128) {
          await reader.cancel();
          return "unverified";
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    return value !== null &&
      typeof value === "object" &&
      Object.keys(value).length === 1 &&
      value.status === "not_ready"
      ? "not-ready"
      : "unverified";
  } catch {
    return "unverified";
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv.length !== 2) throw new Error("No arguments accepted");
    const { readServerConfig } = await import("../apps/server/dist/config.js");
    const { host, port } = readServerConfig(process.env);
    process.stdout.write((await observeLocalReadiness(host, port)) + "\n");
  } catch {
    process.stdout.write("unverified\n");
    process.exitCode = 1;
  }
}
