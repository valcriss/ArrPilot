import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readLocalMcpStatistics"
>;
const n = z.int().nonnegative(),
  ms = z.number().nonnegative().max(600000);
const day = 86400000;
export const privateMcpStatisticsInput = z.strictObject({
  days: z
    .union([z.literal(1), z.literal(7), z.literal(30), z.literal(365)])
    .default(7),
});
const values = {
  calls: n,
  errors: n,
  latencyTotalMs: n,
  latencyMinMs: ms.nullable(),
  latencyMaxMs: ms.nullable(),
  latencyMeanMs: ms.nullable(),
};
const valid = (s: z.infer<z.ZodObject<typeof values>>) =>
  s.errors <= s.calls &&
  (s.calls === 0
    ? s.errors === 0 &&
      s.latencyTotalMs === 0 &&
      s.latencyMinMs === null &&
      s.latencyMaxMs === null &&
      s.latencyMeanMs === null
    : s.latencyMinMs !== null &&
      s.latencyMaxMs !== null &&
      s.latencyMeanMs !== null &&
      s.latencyMinMs <= s.latencyMeanMs &&
      s.latencyMeanMs <= s.latencyMaxMs &&
      s.latencyMeanMs === s.latencyTotalMs / s.calls);
const summary = z.strictObject(values).refine(valid);
const toolGroup = z
  .strictObject({ ...values, key: z.string().regex(/^[a-z][a-z0-9_]{0,63}$/u) })
  .refine(valid);
const identityGroup = z
  .strictObject({ ...values, key: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/u) })
  .refine(valid);
export const privateMcpStatisticsOutput = z.strictObject({
  basis: z.literal("executed-tool-callbacks-only"),
  fromMs: z.int().positive(),
  toMs: z.int().positive(),
  days: privateMcpStatisticsInput.shape.days,
  summary,
  tools: z.array(toolGroup).max(100),
  actors: z.array(identityGroup).max(100),
  clients: z.array(identityGroup).max(100),
  truncated: z.strictObject({
    tools: z.boolean(),
    actors: z.boolean(),
    clients: z.boolean(),
  }),
});
export function matchesMcpStatistics(
  result: z.infer<typeof privateMcpStatisticsOutput>,
  days: 1 | 7 | 30 | 365,
) {
  if (
    result.days !== days ||
    result.fromMs !== Math.floor(result.toMs / day) * day - (days - 1) * day
  )
    return false;
  return (["tools", "actors", "clients"] as const).every((k) => {
    const rows = result[k],
      total = rows.reduce((a, b) => a + b.calls, 0),
      errors = rows.reduce((a, b) => a + b.errors, 0),
      latency = rows.reduce((a, b) => a + b.latencyTotalMs, 0);
    return (
      new Set(rows.map((r) => r.key)).size === rows.length &&
      (result.truncated[k]
        ? rows.length === 100 &&
          total <= result.summary.calls &&
          errors <= result.summary.errors &&
          latency <= result.summary.latencyTotalMs
        : total === result.summary.calls &&
          errors === result.summary.errors &&
          latency === result.summary.latencyTotalMs)
    );
  });
}
export function createPrivateMcpStatistics(store: Store) {
  return async (
    actor: string,
    digest: Uint8Array,
    input: unknown,
    p: { signal: AbortSignal; stillSignedIn: () => Promise<boolean> },
  ) => {
    const query = privateMcpStatisticsInput.safeParse(input);
    if (!(digest instanceof Uint8Array) || digest.length !== 32) return null;
    try {
      if (
        !query.success ||
        p.signal.aborted ||
        !(await p.stillSignedIn()) ||
        p.signal.aborted
      )
        return null;
      const out = privateMcpStatisticsOutput.safeParse(
        await store.readLocalMcpStatistics(actor, digest, query.data.days),
      );
      return out.success &&
        matchesMcpStatistics(out.data, query.data.days) &&
        !p.signal.aborted &&
        (await p.stillSignedIn()) &&
        !p.signal.aborted
        ? out.data
        : null;
    } catch {
      return null;
    } finally {
      digest.fill(0);
    }
  };
}
