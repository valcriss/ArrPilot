export type LocalArrOptions = Readonly<{
  port: number;
  key: string;
  basePath?: string;
  timeoutMs?: number;
}>;
const maxBytes = 256 * 1024;
const basePathPattern = /^(?:\/[A-Za-z0-9_-]+)*$/;

async function readJson(response: Response): Promise<unknown> {
  const size = response.headers.get("content-length");
  if (size !== null && (!/^\d+$/.test(size) || Number(size) > maxBytes))
    throw new Error();
  const stream = response.body;
  if (stream === null) throw new Error();
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const result = await reader.read();
      if (result.done) break;
      total += result.value.byteLength;
      if (total > maxBytes) throw new Error();
      chunks.push(result.value);
    }
    const joined = Buffer.concat(chunks, total);
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(joined));
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Only configuration constructed by the isolated fixture runner, not user input. */
export function requireLocalArrFixtureOptions(
  kind: "Sonarr" | "Radarr",
  { port, key, basePath = "", timeoutMs = 2500 }: LocalArrOptions,
): Required<LocalArrOptions> {
  if (
    !Number.isSafeInteger(port) ||
    port < 1 ||
    port > 65_535 ||
    key.trim() !== key ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(key) ||
    basePath.length > 128 ||
    basePath.trim() !== basePath ||
    !basePathPattern.test(basePath) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 30_000
  ) {
    throw new Error("Invalid local " + kind + " fixture configuration");
  }
  return { port, key, basePath, timeoutMs };
}

/** Internal validation adapter: exact loopback peer, one hard-coded GET,
 * no default mount and never configurable by a browser or MCP client. */
export function createLocalArrReadFixture<T>(
  kind: "Sonarr" | "Radarr",
  project: (value: unknown) => T | null,
  options: LocalArrOptions,
): (signal?: AbortSignal) => Promise<T> {
  const { port, key, basePath, timeoutMs } = requireLocalArrFixtureOptions(
    kind,
    options,
  );
  const endpoint =
    "http://127.0.0.1:" +
    port +
    basePath +
    (kind === "Sonarr" ? "/api/v3/series" : "/api/v3/movie");
  return async (signal) => {
    let response: Response | undefined;
    try {
      const timeout = AbortSignal.timeout(timeoutMs);
      response = await fetch(endpoint, {
        method: "GET",
        headers: { Accept: "application/json", "X-Api-Key": key },
        redirect: "error",
        signal:
          signal === undefined ? timeout : AbortSignal.any([signal, timeout]),
      });
      if (
        response.status !== 200 ||
        !/^application\/json(?:\s*;|$)/i.test(
          response.headers.get("content-type") ?? "",
        )
      )
        throw new Error();
      const result = project(await readJson(response));
      if (result === null) throw new Error();
      return result;
    } catch {
      void response?.body?.cancel().catch(() => undefined);
      // Do not surface the URL, headers, upstream response, or request errors.
      throw new Error(
        kind === "Sonarr"
          ? "Local Sonarr series unavailable"
          : "Local Radarr movies unavailable",
      );
    }
  };
}
