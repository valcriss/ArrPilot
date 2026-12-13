import type { AuthInfo } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import type { z } from "zod";
import type { fixtureAdditionChoiceSchema } from "./fixture-addition-preview.js";
import { createLocalMcpOAuthReadBinding } from "./local-mcp-oauth-account-library.js";
import {
  createLocalMcpOAuthAdditionOptions,
  createLocalMcpOAuthAdditionPreview,
} from "./local-mcp-oauth-addition-preview.js";

const token: AuthInfo = {
  token: "fixture-token",
  clientId: "fixture-client",
  scopes: ["library:read"],
  resource: new URL("http://127.0.0.1:30801/mcp"),
  extra: { accountId: "fixture-account", consentId: "fixture-grant" },
};
const movie = {
  source: "radarr-test",
  kind: "radarr" as const,
  profile: { id: 11, name: "HD" },
  folder: { id: 31, path: "/demo/radarr" },
  candidate: { service: "tmdb" as const, id: 402 },
};
const series = {
  ...movie,
  source: "sonarr-test",
  kind: "sonarr" as const,
  folder: { id: 32, path: "/demo/sonarr" },
  candidate: { service: "tvdb" as const, id: 402 },
};

function fixture() {
  let live = true;
  const consented = new Set([movie.source, series.source]);
  const rights = new Set([movie.source, series.source]);
  const bind = createLocalMcpOAuthReadBinding({
    revalidate: async () => (live ? token : null),
    readConsent: async () => ({
      id: "fixture-grant",
      accountId: "fixture-account",
      clientId: "fixture-client",
      sources: [...consented],
    }),
  });
  const getScope = vi.fn(async () => rights as ReadonlySet<string> | null);
  const prepare = vi.fn(
    async (
      _account: string,
      choice: z.infer<typeof fixtureAdditionChoiceSchema>,
      permit: () => Promise<boolean>,
    ) => {
      if (!(await permit())) return null;
      return () => ({
        candidate: { ...choice.candidate, title: "Test", year: 2026 },
        destination: {
          source: choice.source,
          kind: choice.kind,
          state: "confirmed" as const,
          profile: { state: "confirmed" as const, value: choice.profile },
          folder: { state: "confirmed" as const, value: choice.folder },
        },
        registration: { state: "not-observed" as const },
        mode: "preview-only" as const,
      });
    },
  );
  return {
    preview: createLocalMcpOAuthAdditionPreview({ bind, getScope, prepare }),
    rights,
    consented,
    bind,
    getScope,
    prepare,
    revoke: () => {
      live = false;
    },
  };
}

test("prepares only the consented source with a current read grant", async () => {
  const f = fixture();
  f.consented.delete(series.source);
  expect(
    await f.preview(token, { items: [movie, series, series] }),
  ).toMatchObject({
    mode: "preview-only",
    items: [
      {
        ordinal: 1,
        state: "preview",
        report: { destination: { source: movie.source } },
      },
      { ordinal: 2, state: "unavailable" },
      { ordinal: 3, state: "unavailable" },
    ],
  });
  expect(f.prepare).toHaveBeenCalledExactlyOnceWith(
    "fixture-account",
    movie,
    expect.any(Function),
  );
});

test("checks earlier rows again after a later source read without dropping other results", async () => {
  const f = fixture();
  const prepare = f.prepare.getMockImplementation()!;
  f.prepare.mockImplementation(async (account, choice, permit) => {
    if (choice.source === series.source) f.rights.delete(movie.source);
    return prepare(account, choice, permit);
  });
  expect(await f.preview(token, { items: [movie, series] })).toMatchObject({
    items: [
      { ordinal: 1, state: "unavailable" },
      {
        ordinal: 2,
        state: "preview",
        report: { destination: { source: series.source } },
      },
    ],
  });
});

test("rejects malformed or revoked calls without returning any observations", async () => {
  const f = fixture();
  expect(await f.preview(token, { items: [] })).toBeNull();
  expect(
    await f.preview({ ...token, extra: {} }, { items: [movie] }),
  ).toBeNull();
  expect(f.prepare).not.toHaveBeenCalled();
  expect(f.getScope).not.toHaveBeenCalled();
  const prepare = f.prepare.getMockImplementation()!;
  f.prepare.mockImplementationOnce(async (account, choice, permit) => {
    const result = await prepare(account, choice, permit);
    f.revoke();
    return result;
  });
  expect(await f.preview(token, { items: [movie, series] })).toBeNull();
  expect(f.prepare).toHaveBeenCalledOnce();
});

const movieQuery = { source: movie.source, kind: movie.kind };
const filmRefs = {
  ...movieQuery,
  profiles: { state: "available", rows: [movie.profile] },
  folders: { state: "unavailable" },
};

test("addition options keep missing folders distinct and expose only exact candidate identities", async () => {
  const f = fixture();
  const readReferences = vi.fn(async () => filmRefs);
  const options = createLocalMcpOAuthAdditionOptions({ ...f, readReferences });
  expect(await options(token, movieQuery)).toMatchObject({
    ...filmRefs,
    state: "observed",
    candidates: [
      { service: "tmdb", id: 401, year: 2025 },
      { service: "tmdb", id: 402, year: 2026 },
    ],
  });
  const denied = { source: series.source, kind: series.kind };
  f.consented.delete(series.source);
  expect(await options(token, denied)).toBeNull();
  expect(await options(token, { ...movieQuery, account: "other" })).toBeNull();
  expect(await options({ ...token, extra: {} }, movieQuery)).toBeNull();
  expect(readReferences).toHaveBeenCalledExactlyOnceWith(
    "fixture-account",
    movieQuery,
    expect.any(Function),
  );
});

test("addition options mask stale identity and revoked results rather than substituting a source", async () => {
  const f = fixture();
  const readReferences = vi.fn(async () => filmRefs);
  const options = createLocalMcpOAuthAdditionOptions({ ...f, readReferences });
  readReferences.mockResolvedValueOnce({ ...filmRefs, source: series.source });
  expect(await options(token, movieQuery)).toBeNull();
  readReferences.mockRejectedValueOnce(new Error("Fixture unavailable"));
  expect(await options(token, movieQuery)).toEqual({
    ...movieQuery,
    state: "unavailable",
  });
  readReferences.mockImplementationOnce(async () => {
    f.rights.delete(movie.source);
    return filmRefs;
  });
  expect(await options(token, movieQuery)).toBeNull();
});

test("rights granted midway are not read and an unavailable permission lookup stops the preview", async () => {
  const f = fixture();
  f.rights.delete(series.source);
  const prepare = f.prepare.getMockImplementation()!;
  f.prepare.mockImplementationOnce(async (account, choice, permit) => {
    f.rights.add(series.source);
    return prepare(account, choice, permit);
  });
  expect(await f.preview(token, { items: [movie, series] })).toMatchObject({
    items: [
      { ordinal: 1, state: "preview" },
      { ordinal: 2, state: "unavailable" },
    ],
  });
  expect(f.prepare).toHaveBeenCalledOnce();
  f.getScope.mockRejectedValueOnce(new Error("Unavailable scope"));
  expect(await f.preview(token, { items: [movie] })).toBeNull();
  expect(f.prepare).toHaveBeenCalledOnce();
});
