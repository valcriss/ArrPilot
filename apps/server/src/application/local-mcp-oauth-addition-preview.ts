import type { AuthInfo } from "@modelcontextprotocol/server";
import { z } from "zod";
import { fixtureSourceReferencesSchema } from "./arr-default-references.js";
import {
  createFixtureAdditionBatchPreview,
  fixtureAdditionBatchChoice,
  type fixtureAdditionBatchResult,
} from "./fixture-addition-batch.js";
import {
  fixtureAdditionCandidates,
  type fixtureAdditionChoiceSchema,
  type fixtureAdditionPreviewSchema,
} from "./fixture-addition-preview.js";
import type { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";

type Choice = z.infer<typeof fixtureAdditionChoiceSchema>;
type Preview = z.infer<typeof fixtureAdditionPreviewSchema>;
type Batch = z.infer<typeof fixtureAdditionBatchResult>;

type FixtureScopeOptions = {
  bind: ReturnType<typeof createLocalMcpOAuthReadBinding>;
  getScope: (account: string) => Promise<ReadonlySet<string> | null>;
};

type FixturePreviewOptions = FixtureScopeOptions & {
  // This reader is fixture-only. It must check the permit before fetching
  // source evidence and use the finalizer to reject stale observations.
  prepare: (
    account: string,
    choice: Choice,
    canContinue: () => Promise<boolean>,
  ) => Promise<(() => Preview | null) | null>;
};

function bindFixtureScope({ bind, getScope }: FixtureScopeOptions) {
  return (auth: AuthInfo) => {
    const grant = bind(auth);
    if (!grant) return null;
    const { accountId, readRestriction } = grant;
    return {
      accountId,
      readScope: async () => {
        try {
          const consent = await readRestriction();
          if (consent === null) return null;
          const rights = await getScope(accountId);
          return rights === null
            ? null
            : new Set([...rights].filter((source) => consent.has(source)));
        } catch {
          return null;
        }
      },
    };
  };
}

export function createLocalMcpOAuthAdditionPreview({
  prepare,
  ...scope
}: FixturePreviewOptions) {
  const authorize = bindFixtureScope(scope);
  return async (auth: AuthInfo, input: unknown): Promise<Batch | null> => {
    const parsed = fixtureAdditionBatchChoice.safeParse(input);
    if (!parsed.success) return null;
    const access = authorize(auth);
    if (!access) return null;
    const { accountId, readScope } = access;
    const before = await readScope();
    if (before === null) return null;
    const project = createFixtureAdditionBatchPreview(async (_, choice) => {
      const permit = async () =>
        before.has(choice.source) &&
        (await readScope())?.has(choice.source) === true;
      if (!(await permit())) return null;
      return prepare(accountId, choice, permit);
    });
    const batch = await project(accountId, parsed.data);
    if (!batch) return null;
    const after = await readScope();
    if (after === null) return null;
    return {
      mode: batch.mode,
      items: batch.items.map((row, i) => {
        const source = parsed.data.items[i]?.source;
        return source !== undefined && before.has(source) && after.has(source)
          ? row
          : { ordinal: row.ordinal, state: "unavailable" };
      }),
    };
  };
}

export const localFixtureAdditionOptionsQuery =
  fixtureSourceReferencesSchema.pick({
    source: true,
    kind: true,
  });
const candidate = {
  id: z.number().int().positive(),
  title: z.string().min(1).max(100),
  year: z.number().int(),
};
export const localFixtureAdditionOptionsResult = z.discriminatedUnion("state", [
  localFixtureAdditionOptionsQuery.extend({ state: z.literal("unavailable") }),
  fixtureSourceReferencesSchema.extend({
    state: z.literal("observed"),
    candidates: z
      .array(
        z.discriminatedUnion("service", [
          z.strictObject({
            ...candidate,
            service: z.literal("tvdb"),
            testSeasons: z.array(z.number().int().min(0).max(9999)).max(128),
          }),
          z.strictObject({ ...candidate, service: z.literal("tmdb") }),
        ]),
      )
      .max(8),
  }),
]);

type OptionsQuery = z.infer<typeof localFixtureAdditionOptionsQuery>;
type OptionsResult = z.infer<typeof localFixtureAdditionOptionsResult>;

export function createLocalMcpOAuthAdditionOptions({
  readReferences,
  ...scope
}: FixtureScopeOptions & {
  readReferences: (
    account: string,
    query: OptionsQuery,
    permit: () => Promise<boolean>,
  ) => Promise<unknown>;
}) {
  const authorize = bindFixtureScope(scope);
  return async (
    auth: AuthInfo,
    input: unknown,
  ): Promise<OptionsResult | null> => {
    const request = localFixtureAdditionOptionsQuery.safeParse(input);
    if (!request.success) return null;
    const access = authorize(auth);
    if (!access) return null;
    const query = request.data;
    const permit = async () =>
      (await access.readScope())?.has(query.source) === true;
    if (!(await permit())) return null;
    let raw: unknown;
    try {
      raw = await readReferences(access.accountId, query, permit);
    } catch {
      raw = null;
    }
    if (!(await permit())) return null;
    const observed = fixtureSourceReferencesSchema.safeParse(raw);
    if (!observed.success) return { ...query, state: "unavailable" };
    if (
      observed.data.kind !== query.kind ||
      observed.data.source !== query.source
    )
      return null;
    return localFixtureAdditionOptionsResult.parse({
      state: "observed",
      ...observed.data,
      candidates: fixtureAdditionCandidates[query.kind],
    });
  };
}
