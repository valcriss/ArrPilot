import type { AuthInfo } from "@modelcontextprotocol/server";
import { expect, test, vi } from "vitest";
import { readDemoSeries } from "./demo-series.js";
import { createLocalDualArrLibrary } from "./local-dual-arr-library.js";
import {
  createLocalMcpOAuthAccountLibrary,
  createLocalMcpOAuthAccountView,
  type LocalFixtureReadConsent,
} from "./local-mcp-oauth-account-library.js";

const token: AuthInfo = {
  token: "fixture-token",
  clientId: "fixture-client",
  scopes: ["library:read"],
  resource: new URL("http://127.0.0.1:30801/mcp"),
  extra: { accountId: "fixture-account", consentId: "fixture-grant" },
};
const sonarr = "sonarr-fixture";
const radarr = "radarr-fixture";

function fixture() {
  let consent: LocalFixtureReadConsent | null = {
    id: "fixture-grant",
    accountId: "fixture-account",
    clientId: "fixture-client",
    sources: [sonarr],
  };
  let auth: AuthInfo | null = token;
  const readSonarr = vi.fn(async () => ({
    catalogue: readDemoSeries(),
    episodes: new Map(),
  }));
  const readRadarr = vi.fn(async () => ({
    catalogue: { movies: [] },
    films: new Map(),
  }));
  const getScope = vi.fn(async () => new Set([sonarr, radarr]));
  const settings = {
    readLibrary: createLocalDualArrLibrary({
      sonarr: { id: sonarr, read: readSonarr },
      radarr: { id: radarr, read: readRadarr },
      getScope,
      asOf: "2026-12-10",
    }),
    readConsent: async () => consent,
    revalidate: async () => auth,
  };
  return {
    readSonarr,
    readRadarr,
    getScope,
    setConsent(value: LocalFixtureReadConsent | null) {
      consent = value;
    },
    setAuth(value: AuthInfo | null) {
      auth = value;
    },
    read: createLocalMcpOAuthAccountLibrary(settings),
    view: createLocalMcpOAuthAccountView(settings),
  };
}

test("a bound consent cannot disclose a Web source outside its scope", async () => {
  const f = fixture();
  expect(await f.read(token)).toMatchObject({
    sources: [{ id: sonarr, status: "available" }],
  });
  expect(f.readSonarr).toHaveBeenCalledOnce();
  expect(f.readRadarr).not.toHaveBeenCalled();
  expect(f.getScope).toHaveBeenCalledWith("fixture-account");
});

test("swapped token, client, audience, malformed consent or missing subject fails closed", async () => {
  const f = fixture();
  for (const auth of [
    null,
    { ...token, token: "other-token" },
    { ...token, clientId: "other-client" },
    { ...token, resource: new URL("http://127.0.0.1:30802/mcp") },
    { ...token, extra: { ...token.extra, consentId: "other-grant" } },
    { ...token, extra: { ...token.extra, accountId: "other-account" } },
    { ...token, scopes: [] },
  ]) {
    f.setAuth(auth);
    expect(await f.read(token)).toBeNull();
  }
  f.setAuth(token);
  f.setConsent({
    id: "fixture-grant",
    accountId: "fixture-account",
    clientId: "fixture-client",
    sources: ["not a source id"],
  });
  expect(await f.read(token)).toBeNull();
  f.setConsent(null);
  expect(await f.read(token)).toBeNull();
  expect(await f.read({ ...token, extra: {} })).toBeNull();
  expect(f.readSonarr).not.toHaveBeenCalled();
  expect(f.readRadarr).not.toHaveBeenCalled();
});

test("consent revoked after the source read hides the entire result", async () => {
  const f = fixture();
  f.readSonarr.mockImplementationOnce(async () => {
    f.setConsent(null);
    return { catalogue: readDemoSeries(), episodes: new Map() };
  });
  expect(await f.read(token)).toBeNull();
  expect(f.readSonarr).toHaveBeenCalledOnce();
  expect(f.readRadarr).not.toHaveBeenCalled();
});

test("missing-media projections inherit the same source consent as the catalogue", async () => {
  const f = fixture();
  const result = await f.view(token);
  expect(result?.library).toMatchObject({ sources: [{ id: sonarr }] });
  expect(result?.missingEpisodes).toBeDefined();
  expect(result?.missingFilms?.sources).toEqual([]);
  expect(f.readRadarr).not.toHaveBeenCalled();
  f.setConsent(null);
  expect(await f.view(token)).toBeNull();
});

test("an exact diagnostics source narrows the reads and cannot expand consent", async () => {
  const f = fixture();
  expect((await f.view(token, radarr))?.diagnostics.sources).toEqual([]);
  expect(f.readSonarr).not.toHaveBeenCalled();
  expect(f.readRadarr).not.toHaveBeenCalled();
  expect((await f.view(token, sonarr))?.diagnostics.sources).toMatchObject([
    {
      id: sonarr,
      state: "catalogue-observed",
      observedVersion: null,
      queue: "unknown",
    },
  ]);
  expect(f.readSonarr).toHaveBeenCalledOnce();
  expect(f.readRadarr).not.toHaveBeenCalled();
});

test("a refreshed OAuth identity cannot change the approved preference scope", async () => {
  const f = fixture();
  const extended = { ...token, scopes: ["library:read", "preferences:read"] };
  f.setAuth(extended);
  expect(await f.read(token)).toBeNull();
  expect(await f.read(extended)).toBeNull();
  f.setConsent({
    id: "fixture-grant",
    accountId: "fixture-account",
    clientId: "fixture-client",
    sources: [sonarr],
    preferencesRead: true,
  });
  expect(await f.read(extended)).not.toBeNull();
  f.setAuth(token);
  expect(await f.read(extended)).toBeNull();
  expect(await f.read(token)).toBeNull();
});

test("series addition is a distinct consent binding; switched, combined or incomplete scopes are denied", async () => {
  const f = fixture(),
    seriesToken = {
      ...token,
      scopes: ["library:read", "media:search", "series:add"],
    };
  const consent = {
    id: "fixture-grant",
    accountId: "fixture-account",
    clientId: "fixture-client",
    sources: [sonarr],
    mediaSearch: true as const,
    seriesAdd: true as const,
  };
  f.setAuth(seriesToken);
  f.setConsent(consent);
  expect(await f.read(seriesToken)).toMatchObject({
    sources: [{ id: sonarr, status: "available" }],
  });
  expect(f.readRadarr).not.toHaveBeenCalled();
  f.setAuth({
    ...seriesToken,
    scopes: ["library:read", "media:search", "media:add"],
  });
  expect(await f.read(seriesToken)).toBeNull();
  f.setAuth(seriesToken);
  f.setConsent({ ...consent, seriesAdd: undefined } as never);
  expect(await f.read(seriesToken)).toBeNull();
  f.setConsent({ ...consent, mediaAdd: true });
  expect(await f.read(seriesToken)).toBeNull();
  f.setConsent(consent);
  for (const scopes of [
    ["library:read", "series:add"],
    ["library:read", "media:search", "series:add", "media:add"],
    ["library:read", "media:search", "series:add", "preferences:read"],
  ]) {
    const invalid = { ...token, scopes };
    f.setAuth(invalid);
    expect(await f.read(invalid)).toBeNull();
  }
});
test("library plus episode monitoring scope cannot inherit other write or search consents", async () => {
  const f = fixture(),
    monitor = { ...token, scopes: ["library:read", "series:monitor"] };
  const consent = {
    id: "fixture-grant",
    accountId: "fixture-account",
    clientId: "fixture-client",
    sources: [sonarr],
    seriesMonitor: true as const,
  };
  f.setAuth(monitor);
  f.setConsent(consent);
  expect(await f.read(monitor)).not.toBeNull();
  f.setAuth({ ...monitor, scopes: ["library:read", "media:search"] });
  expect(await f.read(monitor)).toBeNull();
  f.setAuth(monitor);
  f.setConsent({ ...consent, seriesMonitor: undefined } as never);
  expect(await f.read(monitor)).toBeNull();
  f.setConsent({ ...consent, seriesAdd: true });
  expect(await f.read(monitor)).toBeNull();
  f.setConsent(consent);
  for (const scopes of [
    ["library:read", "series:monitor", "media:search"],
    ["library:read", "series:monitor", "series:add"],
    ["library:read", "series:monitor", "preferences:read"],
  ]) {
    const invalid = { ...token, scopes };
    f.setAuth(invalid);
    expect(await f.read(invalid)).toBeNull();
  }
});

test("library plus movie monitoring scope cannot inherit other write or search consents", async () => {
  const f = fixture(),
    monitor = { ...token, scopes: ["library:read", "movie:monitor"] };
  const consent = {
    id: "fixture-grant",
    accountId: "fixture-account",
    clientId: "fixture-client",
    sources: [radarr],
    movieMonitor: true as const,
  };
  f.setAuth(monitor);
  f.setConsent(consent);
  expect(await f.read(monitor)).not.toBeNull();
  f.setAuth({ ...monitor, scopes: ["library:read", "media:search"] });
  expect(await f.read(monitor)).toBeNull();
  f.setAuth(monitor);
  f.setConsent({ ...consent, movieMonitor: undefined } as never);
  expect(await f.read(monitor)).toBeNull();
  f.setConsent({ ...consent, seriesAdd: true });
  expect(await f.read(monitor)).toBeNull();
  f.setConsent(consent);
  for (const scopes of [
    ["library:read", "movie:monitor", "media:search"],
    ["library:read", "movie:monitor", "series:add"],
    ["library:read", "movie:monitor", "series:monitor"],
    ["library:read", "movie:monitor", "preferences:read"],
  ]) {
    const invalid = { ...token, scopes };
    f.setAuth(invalid);
    expect(await f.read(invalid)).toBeNull();
  }
});

test("release grab scope requires the same independent consent throughout account read; cannot be mixed or inherited", async () => {
  const f = fixture();
  const grab = { ...token, scopes: ["library:read", "release:grab"] };
  const consent = {
    id: "fixture-grant",
    accountId: "fixture-account",
    clientId: "fixture-client",
    sources: [sonarr],
    releaseGrab: true as const,
  };
  f.setAuth(grab);
  expect(await f.read(grab)).toBeNull();
  f.setConsent(consent);
  expect(await f.read(grab)).not.toBeNull();
  f.setAuth({ ...grab, scopes: ["library:read"] });
  expect(await f.read(grab)).toBeNull();
  f.setAuth(grab);
  f.setConsent({ ...consent, movieMonitor: true });
  expect(await f.read(grab)).toBeNull();
  f.setConsent(consent);
  for (const scope of [
    "downloads:write",
    "movie:monitor",
    "series:policy",
    "preferences:read",
    "release:grab",
  ]) {
    const invalid = { ...grab, scopes: [...grab.scopes, scope] };
    f.setAuth(invalid);
    expect(await f.read(invalid)).toBeNull();
  }
});
