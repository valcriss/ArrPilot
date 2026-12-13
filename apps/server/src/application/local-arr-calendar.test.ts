import type { DemoLibraryResult } from "@arrpilot/core";
import { expect, test, vi } from "vitest";
import { projectLocalArrCalendar } from "./local-arr-calendar.js";

const media = { id: 2, title: "L’autre horizon", year: 2026, monitored: true };
const episodes = [
  {
    nativeId: 7,
    season: 1,
    episode: 1,
    hasFile: false,
    monitored: true,
    inProgress: false,
    announcedOn: "2026-12-13",
    airedOn: "2026-12-12",
    broadcastAt: "2026-12-12T23:30:00.000Z",
  },
];
const snapshot: DemoLibraryResult = {
  sources: [
    {
      id: "sonarr-demo",
      status: "available",
      kind: "sonarr",
      library: { series: [media] },
    },
    {
      id: "radarr-demo",
      status: "available",
      kind: "radarr",
      library: { movies: [{ ...media, hasFile: false }] },
    },
    { id: "isolated-outage", status: "unavailable", kind: "sonarr" },
  ],
};
test("agenda keeps announced and observed dates separately on authorized source copies", () => {
  const readEpisodes = vi.fn(() => episodes);
  const readFilm = vi.fn(() => ({ digitalOn: "2026-12-14" }));
  const calendar = projectLocalArrCalendar(
    snapshot,
    "2026-12-12",
    readEpisodes,
    readFilm,
  );
  expect(readEpisodes).toHaveBeenCalledExactlyOnceWith("sonarr-demo", 2);
  expect(readFilm).toHaveBeenCalledExactlyOnceWith("radarr-demo", 2);
  expect(calendar.events).toMatchObject([
    {
      kind: "broadcast",
      date: "2026-12-13",
      copies: [
        {
          source: "sonarr-demo",
          nativeEpisodeId: 7,
          broadcastAt: "2026-12-12T23:30:00.000Z",
        },
      ],
    },
    {
      kind: "digital",
      date: "2026-12-14",
      copies: [{ source: "radarr-demo" }],
    },
  ]);
  expect(calendar.sources).toContainEqual({
    id: "isolated-outage",
    kind: "sonarr",
    status: "unavailable",
  });
});

test("incomplete episode evidence remains partial, an unknown film date remains unknown", () => {
  const report = projectLocalArrCalendar(
    snapshot,
    "2026-12-12",
    () => [
      {
        season: 1,
        episode: 1,
        hasFile: false,
        monitored: true,
        inProgress: false,
      },
    ],
    () => undefined,
  );
  expect(report.sources).toContainEqual({
    id: "sonarr-demo",
    kind: "sonarr",
    status: "partial",
  });
  expect(report.events).toMatchObject([
    {
      kind: "release-unknown",
      date: null,
      copies: [{ source: "radarr-demo" }],
    },
  ]);
});
