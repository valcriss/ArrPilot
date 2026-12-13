import {
  queryDemoLibrary,
  type DemoLibraryQuery,
  type DemoLibraryResult,
} from "@arrpilot/core";
import type { AuthInfo } from "@modelcontextprotocol/server";
import { createLocalMcpLibraryCursors } from "./local-mcp-library-cursors.js";

type ReadAuthorizedLibrary = (
  auth: AuthInfo,
) => Promise<DemoLibraryResult | null>;

/** Applies the shared Web search to freshly authorized data, never to an
 * earlier paginated snapshot. Only verified transport claims bind a cursor. */
export function createLocalMcpLibraryBrowse(
  readAuthorizedLibrary: ReadAuthorizedLibrary,
  cursors = createLocalMcpLibraryCursors(),
) {
  return async (auth: AuthInfo, query: DemoLibraryQuery) => {
    const account = auth.extra?.["accountId"];
    const consent = auth.extra?.["consentId"];
    if (
      typeof account !== "string" ||
      !account ||
      typeof consent !== "string" ||
      !consent ||
      !auth.clientId ||
      !auth.scopes.includes("library:read")
    )
      return { kind: "unavailable" } as const;

    const { after, ...filters } = query;
    const binding = {
      account,
      consent,
      client: auth.clientId,
      filters: JSON.stringify([
        filters.kind,
        filters.source ?? null,
        filters.title ?? "",
        filters.year ?? null,
        filters.limit ?? 20,
      ]),
    };
    const position =
      after === undefined ? undefined : cursors.read(binding, after);
    if (position === null) return { kind: "invalid" } as const;

    const dataset = await readAuthorizedLibrary(auth);
    if (dataset === null) return { kind: "unavailable" } as const;
    const page = queryDemoLibrary(dataset, {
      ...filters,
      ...(position === undefined ? {} : { after: position }),
    });
    if (page === null) return { kind: "invalid" } as const;
    if (page.nextCursor === null) return { kind: "page", page } as const;
    const next = cursors.issue(binding, page.nextCursor);
    if (next === null) return { kind: "unavailable" } as const;
    return { kind: "page", page: { ...page, nextCursor: next } } as const;
  };
}
