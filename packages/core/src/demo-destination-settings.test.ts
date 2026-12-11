import { describe, expect, it } from "vitest";
import {
  previewDemoDestinationSettings,
  readDemoDestinationCatalog,
  type DemoDestinationCatalog,
} from "./demo-destination-settings.js";

const source = "sonarr-east";
const other = "sonarr-main";
const catalog: DemoDestinationCatalog = {
  source,
  profiles: [
    { id: 11, label: "HD est" },
    { id: 12, label: "UHD est" },
    { id: 13, label: "SD est" },
  ],
  folders: [
    { id: 31, label: "/demo/east" },
    { id: 32, label: "/demo/east-archive" },
  ],
};
const ref = (id: number, refSource = source) => ({ source: refSource, id });

describe("scoped demo destination settings", () => {
  it("chooses each field independently: explicit, then preference, then instance default", () => {
    expect(
      previewDemoDestinationSettings(source, catalog, {
        profile: {
          explicit: ref(13),
          preference: ref(12),
          instanceDefault: ref(11),
        },
        folder: { preference: ref(32), instanceDefault: ref(31) },
      }),
    ).toStrictEqual({
      state: "preview",
      profile: {
        state: "selected",
        option: catalog.profiles[2],
        reason: "explicit",
      },
      folder: {
        state: "selected",
        option: catalog.folders[1],
        reason: "preference",
      },
    });
  });
  it("never reuses overlapping explicit IDs from another source", () => {
    expect(
      previewDemoDestinationSettings(source, catalog, {
        profile: { explicit: ref(11, other), instanceDefault: ref(11) },
        folder: { explicit: ref(31, other), instanceDefault: ref(31) },
      }),
    ).toStrictEqual({
      state: "preview",
      profile: { state: "explicit-unavailable" },
      folder: { state: "explicit-unavailable" },
    });
  });
  it("skips a stale or cross-instance preference without borrowing its label", () => {
    expect(
      previewDemoDestinationSettings(source, catalog, {
        profile: { preference: ref(12, other), instanceDefault: ref(11) },
        folder: { preference: ref(99), instanceDefault: ref(31) },
      }),
    ).toStrictEqual({
      state: "preview",
      profile: {
        state: "selected",
        option: catalog.profiles[0],
        reason: "instance-default",
      },
      folder: {
        state: "selected",
        option: catalog.folders[0],
        reason: "instance-default",
      },
    });
  });
  it("does not invent settings or project a catalogue for a different source", () => {
    expect(
      previewDemoDestinationSettings(source, catalog, {
        profile: { instanceDefault: ref(11, other) },
        folder: { instanceDefault: ref(99) },
      }),
    ).toStrictEqual({
      state: "preview",
      profile: { state: "not-configured" },
      folder: { state: "not-configured" },
    });
    expect(
      previewDemoDestinationSettings(other, catalog, {
        profile: {},
        folder: {},
      }),
    ).toStrictEqual({ state: "catalog-unavailable" });
  });
});

it("projects bounded native references without exposing extra fields", () => {
  expect(
    readDemoDestinationCatalog({
      ...catalog,
      profiles: [{ id: 11, label: "HD est", ignored: true }],
    }),
  ).toStrictEqual({
    source,
    profiles: [{ id: 11, label: "HD est" }],
    folders: catalog.folders,
  });
  expect(
    readDemoDestinationCatalog({
      ...catalog,
      profiles: [catalog.profiles[0], catalog.profiles[0]],
    }),
  ).toBeNull();
  expect(
    readDemoDestinationCatalog({ ...catalog, source: "../sonarr-east" }),
  ).toBeNull();
  expect(
    readDemoDestinationCatalog({
      ...catalog,
      folders: [{ id: 1, label: " " }],
    }),
  ).toBeNull();
});
