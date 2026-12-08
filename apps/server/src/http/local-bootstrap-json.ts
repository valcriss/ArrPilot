import { z } from "zod";

// Room for the bounded email (1024 UTF-16 units), password (128 code
// points) and token, even with JSON Unicode escapes.
const maxBytes = 8 * 1024;
const mediaType = /^application\/json(?:;[ \t]*charset=utf-8)?$/i;
const fields = z.strictObject({
  email: z.string(),
  password: z.string(),
  token: z.string(),
});

type ReadResult<T> =
  | { kind: "ok"; value: T }
  | { kind: "invalid" | "too_large" | "unsupported_media" };

function readMetadata(rawHeaders: readonly string[], maximumBytes: number) {
  let size: string | undefined;
  let contentType: string | undefined;
  if (rawHeaders.length % 2 !== 0) return { kind: "invalid" } as const;

  for (let i = 0; i < rawHeaders.length; i += 2) {
    const field = rawHeaders[i]!.toLowerCase();
    const value = rawHeaders[i + 1]!;
    if (field === "content-length") {
      if (size !== undefined) return { kind: "invalid" } as const;
      size = value;
    } else if (field === "content-type") {
      if (contentType !== undefined) return { kind: "invalid" } as const;
      contentType = value;
    } else if (field === "transfer-encoding") {
      return { kind: "invalid" } as const;
    } else if (field === "content-encoding") {
      return { kind: "unsupported_media" } as const;
    }
  }

  if (size === undefined || !/^[1-9][0-9]*$/.test(size)) {
    return { kind: "invalid" } as const;
  }
  const bytes = Number(size);
  if (bytes > maximumBytes) return { kind: "too_large" } as const;
  if (!contentType || !mediaType.test(contentType)) {
    return { kind: "unsupported_media" } as const;
  }

  return { kind: "ok", bytes } as const;
}

/**
 * Run only after local socket admission. Never log inputs, decoder errors
 * or parsed fields. Account and token validation remain in the application.
 */
export async function readBoundedLocalJson<T>(
  rawHeaders: readonly string[],
  body: AsyncIterable<unknown>,
  maximumBytes: number,
  schema: z.ZodType<T>,
): Promise<ReadResult<T>> {
  const metadata = readMetadata(rawHeaders, maximumBytes);
  if (metadata.kind !== "ok") return { kind: metadata.kind };

  const bytes = Buffer.alloc(metadata.bytes);
  let offset = 0;
  try {
    for await (const chunk of body) {
      if (!Buffer.isBuffer(chunk)) return { kind: "invalid" };
      const end = offset + chunk.length;
      if (end > maximumBytes) return { kind: "too_large" };
      if (end > metadata.bytes) return { kind: "invalid" };
      chunk.copy(bytes, offset);
      offset = end;
    }
    if (offset !== metadata.bytes) return { kind: "invalid" };
    const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
    const parsed: unknown = JSON.parse(decoder.decode(bytes));
    const validated = schema.safeParse(parsed);
    return validated.success
      ? { kind: "ok", value: validated.data }
      : { kind: "invalid" };
  } catch {
    return { kind: "invalid" };
  } finally {
    bytes.fill(0);
  }
}

export function readLocalBootstrapJson(
  rawHeaders: readonly string[],
  body: AsyncIterable<unknown>,
) {
  return readBoundedLocalJson(rawHeaders, body, maxBytes, fields);
}
