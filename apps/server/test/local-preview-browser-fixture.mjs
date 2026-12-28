import process from "node:process";
import { createLocalPrivateWebConsentRequests } from "../dist/application/local-mcp-oauth-consent-requests.js";
import { runLocalPreviewServe } from "../dist/cli/local-preview-serve.js";
import {
  localPreviewFixture,
  localPreviewFixtureCode,
} from "./local-preview-fixture.mjs";

const supervisionFixture = process.argv[2] === "private-supervision-consent";
const seriesAdditionFixture =
  process.argv[2] === "private-series-addition-consent";
const episodeMonitoringFixture =
  process.argv[2] === "private-episode-monitoring-consent";
const seasonPolicyFixture = process.argv[2] === "private-season-policy-consent";
const movieMonitoringFixture =
  process.argv[2] === "private-movie-monitoring-consent";
const releaseGrabFixture = process.argv[2] === "private-release-grab-consent";
const writeFixture = process.argv[2] === "private-preference-write-consent";
const preferenceFixture =
  process.argv[2] === "private-preference-consent" || writeFixture;
const consentFixture =
  process.argv[2] === "private-consent" ||
  preferenceFixture ||
  supervisionFixture ||
  seriesAdditionFixture ||
  episodeMonitoringFixture ||
  seasonPolicyFixture ||
  movieMonitoringFixture ||
  releaseGrabFixture;
const mode =
  consentFixture || process.argv[2] === "source-setup"
    ? "source-setup"
    : "preview";
const cleanup = [];
const stopping = new globalThis.AbortController();
const stop = () => stopping.abort();
process.on("SIGTERM", stop);
try {
  const fixture = await localPreviewFixture({
    after: (callback) => cleanup.push(callback),
  });
  const sources = [
    "arr-34bc3a32-b283-40a1-88c4-48b2811c9da1",
    "arr-34bc3a32-b283-40a1-88c4-48b2811c9da2",
  ];
  const pending = consentFixture
    ? createLocalPrivateWebConsentRequests({
        enablePreferences: preferenceFixture,
        enableSupervision: supervisionFixture,
        enablePreferenceWrite: writeFixture,
        enableMediaSearch: seriesAdditionFixture,
        enableSeriesAdd: seriesAdditionFixture,
        enableSeriesMonitor: episodeMonitoringFixture,
        enableSeasonPolicy: seasonPolicyFixture,
        ...(seasonPolicyFixture
          ? {
              readSeasonMonitoringPolicyScope: async (accountId) =>
                accountId === fixture.adminId ? new Set([sources[1]]) : null,
            }
          : {}),
        enableReleaseGrab: releaseGrabFixture,
        ...(releaseGrabFixture
          ? {
              readReleaseGrabScope: async (accountId) =>
                accountId === fixture.adminId ? new Set([sources[0]]) : null,
            }
          : {}),
        enableMovieMonitor: movieMonitoringFixture,
        ...(movieMonitoringFixture
          ? {
              readMovieMonitoringScope: async (accountId) =>
                accountId === fixture.adminId ? new Set([sources[0]]) : null,
            }
          : {}),
        ...(episodeMonitoringFixture
          ? {
              readEpisodeMonitoringScope: async (accountId) =>
                accountId === fixture.adminId ? new Set([sources[1]]) : null,
            }
          : {}),
        ...(seriesAdditionFixture
          ? {
              readMediaSearchScope: async (accountId) =>
                accountId === fixture.adminId ? new Set(sources) : null,
              readSeriesAdditionScope: async (accountId) =>
                accountId === fixture.adminId ? new Set([sources[1]]) : null,
            }
          : {}),
        readScope: async (accountId) =>
          accountId === fixture.adminId ? new Set(sources) : null,
      })
    : undefined;
  const handle = pending?.open({
    providerRequest: "browser-private-consent-fixture",
    accountId: fixture.adminId,
    client: "browser-private-client",
    sources,
    ...(preferenceFixture ? { preferencesRead: true } : {}),
    ...(writeFixture ? { preferencesWrite: true } : {}),
    ...(supervisionFixture ? { supervisionRead: true } : {}),
    ...(seriesAdditionFixture ? { mediaSearch: true, seriesAdd: true } : {}),
    ...(episodeMonitoringFixture ? { seriesMonitor: true } : {}),
    ...(seasonPolicyFixture ? { seasonPolicy: true } : {}),
    ...(movieMonitoringFixture ? { movieMonitor: true } : {}),
    ...(releaseGrabFixture ? { releaseGrab: true } : {}),
  });
  process.exitCode = await runLocalPreviewServe(
    fixture.file,
    fixture.env,
    {
      stdout: (line) =>
        process.stdout.write(
          JSON.stringify({
            url: line.trim(),
            email: fixture.email,
            password: fixture.password,
            code: localPreviewFixtureCode(),
            adminId: fixture.adminId,
            ...(handle ? { handle, sources } : {}),
          }) + "\n",
        ),
      stderr: (line) => process.stderr.write(line),
    },
    stopping.signal,
    mode,
    pending,
  );
} finally {
  process.off("SIGTERM", stop);
  for (const callback of cleanup.reverse()) await callback();
}
