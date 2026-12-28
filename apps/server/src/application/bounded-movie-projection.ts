import { maxStreamedRadarrCatalogueRows } from "./private-arr-catalogue-limits.js";

const maxBytes = 32 * 1024 * 1024;
const maxRowBytes = 64 * 1024;
const maxDepth = 32;

const invalid = () => new Error("Invalid bounded catalogue stream");
const exceeded = () => new Error("Bounded catalogue stream limit exceeded");

/** Pure projection: no raw rows or partial result cross this boundary.
 * The owning transport must cancel the underlying stream when aborted.
 */
export async function projectBoundedMovieStream<T extends { id: number }>(
  chunks: AsyncIterable<Uint8Array>,
  project: (row: unknown) => T | null,
  signal: AbortSignal,
): Promise<T[]> {
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const row = new Uint8Array(maxRowBytes);
  const stack: number[] = [];
  const rows: T[] = [];
  const ids = new Set<number>();
  let total = 0;
  let length = 0;
  let quoted = false;
  let escaped = false;
  let state: "array" | "first" | "item" | "object" | "delimiter" | "end" =
    "array";
  signal.throwIfAborted();
  for await (const chunk of chunks) {
    signal.throwIfAborted();
    total += chunk.byteLength;
    if (total > maxBytes) throw exceeded();
    // The verified stream can contain tens of MiB. Indexed byte access
    // avoids a typed-array iterator allocation path in this hot loop while
    // retaining every byte, depth, identity and cancellation check.
    for (let offset = 0; offset < chunk.byteLength; offset++) {
      const byte = chunk[offset]!;
      if (state === "object") {
        if (length === maxRowBytes) throw exceeded();
        row[length++] = byte;
        if (quoted) {
          if (escaped) escaped = false;
          else if (byte === 0x5c) escaped = true;
          else if (byte === 0x22) quoted = false;
        } else if (byte === 0x22) quoted = true;
        else if (byte === 0x7b || byte === 0x5b) {
          if (stack.length === maxDepth) throw exceeded();
          stack.push(byte === 0x7b ? 0x7d : 0x5d);
        } else if (byte === 0x7d || byte === 0x5d) {
          if (stack.pop() !== byte) throw invalid();
          if (stack.length === 0) {
            let item: T | null;
            try {
              item = project(
                JSON.parse(decoder.decode(row.subarray(0, length))),
              );
            } catch {
              throw invalid();
            }
            if (
              item === null ||
              !Number.isSafeInteger(item.id) ||
              item.id < 1 ||
              ids.has(item.id)
            )
              throw invalid();
            ids.add(item.id);
            rows.push(item);
            length = 0;
            state = "delimiter";
          }
        }
        continue;
      }
      if (byte === 0x20 || byte === 0x09 || byte === 0x0d || byte === 0x0a)
        continue;
      if (state === "array" && byte === 0x5b) state = "first";
      else if ((state === "first" || state === "item") && byte === 0x7b) {
        if (rows.length === maxStreamedRadarrCatalogueRows) throw exceeded();
        row[length++] = byte;
        stack.push(0x7d);
        state = "object";
      } else if (state === "delimiter" && byte === 0x2c) state = "item";
      else if ((state === "first" || state === "delimiter") && byte === 0x5d)
        state = "end";
      else throw invalid();
    }
  }
  signal.throwIfAborted();
  if (state !== "end") throw invalid();
  return rows;
}
