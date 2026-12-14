import type { DisposableTitleLookup } from "./private-arr-draft-inspection.js";
import { projectFixtureTitleCandidates } from "./fixture-title-discovery.js";
import { fixtureTitleSearchInput } from "./fixture-title-discovery-preview.js";

const pathByKind = {
  sonarr: "/api/v3/series/lookup",
  radarr: "/api/v3/movie/lookup",
} as const;
const maxLookupBytes = 256 * 1024;

type ContractRequest = {
  source: string;
  method: "GET";
  path: (typeof pathByKind)[keyof typeof pathByKind];
  query: string;
};
type ContractResponse = {
  status: number;
  contentType: string | null;
  body: Uint8Array;
};
type DisposableWire = (
  request: ContractRequest,
  signal: AbortSignal,
) => Promise<ContractResponse>;

/** Only an explicitly injected disposable responder. This factory accepts
 * no URL, credentials, HTTP client, or production connection option. The
 * GET path and sole query key follow the Arr v3 lookup contracts. */
export function createDisposableArrLookupContract(
  wire: DisposableWire,
): DisposableTitleLookup {
  return async (input, signal) => {
    const checked = fixtureTitleSearchInput.safeParse(input);
    if (!checked.success || signal.aborted) return null;
    const { source, ...query } = checked.data;
    if (
      /\p{Cc}/u.test(query.title) ||
      projectFixtureTitleCandidates(query, []) === null
    )
      return null;
    try {
      const response = await wire(
        {
          source,
          method: "GET",
          path: pathByKind[query.kind],
          query: new URLSearchParams({ term: query.title }).toString(),
        },
        signal,
      );
      const contentType = response.contentType
        ?.split(";", 1)[0]
        ?.trim()
        .toLowerCase();
      if (
        signal.aborted ||
        response.status !== 200 ||
        contentType !== "application/json" ||
        !(response.body instanceof Uint8Array) ||
        response.body.byteLength > maxLookupBytes
      )
        return null;
      const decoded: unknown = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(response.body),
      );
      const projected = projectFixtureTitleCandidates(query, decoded);
      // Preserve same bounded lookup for later detail/collection projection,
      // never return it directly to the browser or MCP client.
      return projected?.state === "observed" ? decoded : null;
    } catch {
      return null;
    }
  };
}
