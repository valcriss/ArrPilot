import type { AuthInfo } from "@modelcontextprotocol/server";
import { z } from "zod";
import { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";

const source = z.strictObject({
  id: z.string().regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
  kind: z.enum(["sonarr", "radarr"]),
  name: z.string().min(1).max(160),
  version: z.string().regex(/^(?:\d{1,5}\.){3}\d{1,5}$/u),
  permission: z.literal("read"),
});
export const productionMcpInstanceListOutput = z.strictObject({
  items: z.array(source).max(16),
});
type SourceRow = Readonly<Omit<z.infer<typeof source>, "permission">>;

/** Discovery is a local read of the exact OAuth grant's visible source subset.
 * No URL, IP, key, revision, account or write permission is returned. A source
 * change, revoked token or changed consent during discovery fails closed. */
export function createProductionMcpInstanceList({
  oauth,
  list,
  revision,
}: Readonly<{
  oauth: Parameters<typeof createLocalMcpOAuthReadBinding>[0];
  list: (actor: string) => Promise<readonly SourceRow[] | null>;
  revision: (
    actor: string,
    id: string,
    auth?: AuthInfo,
  ) => Promise<string | null>;
}>) {
  const bind = createLocalMcpOAuthReadBinding(oauth);
  return async (auth: AuthInfo, signal: AbortSignal) => {
    try {
      if (
        signal.aborted ||
        auth.scopes.length !== 1 ||
        auth.scopes[0] !== "library:read"
      )
        return null;
      const grant = bind(auth);
      if (!grant) return null;
      const first = await grant.readRestriction();
      if (!first || signal.aborted || first.size > 16) return null;
      const matching = (rows: readonly SourceRow[]) =>
        rows.filter((row) => first.has(row.id));
      const rows = await list(grant.accountId);
      if (!rows || signal.aborted) return null;
      const result = [];
      for (const row of matching(rows)) {
        if (signal.aborted) return null;
        const stamp = await revision(
          grant.accountId,
          row.id,
          ...(auth.extra?.["customRead"] ? ([auth] as const) : []),
        );
        if (!stamp) continue;
        const checked = source.safeParse({
          id: row.id,
          kind: row.kind,
          name: row.name,
          version: row.version,
          permission: "read",
        });
        if (!checked.success) return null;
        result.push({ row: checked.data, stamp });
      }
      if (new Set(result.map((entry) => entry.row.id)).size !== result.length)
        return null;
      // Re-read the consent, visible metadata and exact live binding before returning.
      const current = await grant.readRestriction();
      if (
        signal.aborted ||
        !current ||
        current.size !== first.size ||
        [...current].some((id) => !first.has(id))
      )
        return null;
      const fresh = await list(grant.accountId);
      if (!fresh) return null;
      for (const { row, stamp } of result) {
        const next = fresh.find((candidate) => candidate.id === row.id);
        if (
          signal.aborted ||
          !next ||
          next.kind !== row.kind ||
          next.name !== row.name ||
          next.version !== row.version ||
          (await revision(
            grant.accountId,
            row.id,
            ...(auth.extra?.["customRead"] ? ([auth] as const) : []),
          )) !== stamp
        )
          return null;
      }
      const last = await grant.readRestriction();
      if (
        signal.aborted ||
        !last ||
        last.size !== first.size ||
        [...last].some((id) => !first.has(id))
      )
        return null;
      const checked = productionMcpInstanceListOutput.safeParse({
        items: result
          .map((entry) => entry.row)
          .sort((a, b) => a.id.localeCompare(b.id)),
      });
      return checked.success ? checked.data : null;
    } catch {
      return null;
    }
  };
}
