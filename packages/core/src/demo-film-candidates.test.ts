import { describe, expect, it, vi } from "vitest";
import {
  projectDemoFilmCandidates,
  readDemoFilmCandidates,
} from "./demo-film-candidates.js";
import type { DemoFilmQuality } from "./demo-film-quality.js";

const quality: DemoFilmQuality[] = [
  {
    source: "radarr-main",
    film: {
      id: 38,
      title: "Les Balises du soir",
      year: 2026,
      hasFile: true,
      monitored: true,
    },
    target: 1080,
    observed: 1080,
    state: "meets-target",
  },
];
const rejected = {
  id: "candidate-1",
  resolution: 2160,
  customFormatScore: -40,
  decision: "rejected",
  reasons: ["minimum-score"],
};
const group = {
  source: "radarr-main",
  filmId: 38,
  provenance: "synthetic-release",
  candidates: [rejected],
};

describe("synthetic Radarr candidates", () => {
  it("only requests exact visible file references and strips fixture-only metadata", () => {
    const readFixture = vi.fn(() => [
      { ...rejected, downloadUrl: "private-demo-link" },
    ]);
    expect(projectDemoFilmCandidates(quality, readFixture)).toEqual([group]);
    expect(readFixture).toHaveBeenCalledExactlyOnceWith("radarr-main", 38);
    readFixture.mockClear();
    expect(projectDemoFilmCandidates([], readFixture)).toEqual([]);
    expect(readFixture).not.toHaveBeenCalled();
  });

  it("requires a visible same-source file, unique groups and synthetic provenance", () => {
    expect(readDemoFilmCandidates([group], quality)).toEqual([group]);
    expect(readDemoFilmCandidates([group], [])).toBeNull();
    expect(
      readDemoFilmCandidates([{ ...group, source: "radarr-west" }], quality),
    ).toBeNull();
    expect(
      readDemoFilmCandidates([{ ...group, filmId: 78 }], quality),
    ).toBeNull();
    expect(
      readDemoFilmCandidates([{ ...group, provenance: "live" }], quality),
    ).toBeNull();
    expect(readDemoFilmCandidates([group, group], quality)).toBeNull();
    expect(readDemoFilmCandidates({}, quality)).toBeNull();
    expect(readDemoFilmCandidates([null], quality)).toBeNull();
  });

  it("preserves temporary rejections and unavailable values", () => {
    const values = [
      { ...rejected, decision: "temporarily-rejected", reasons: null },
      {
        id: "candidate-2",
        resolution: null,
        customFormatScore: null,
        decision: "unknown",
        reasons: null,
      },
    ];
    expect(projectDemoFilmCandidates(quality, () => values)).toEqual([
      { ...group, candidates: values },
    ]);
  });

  it("rejects ambiguous records without changing the declared decision", () => {
    for (const invalid of [
      null,
      [],
      [null],
      Array(6).fill(rejected),
      [rejected, rejected],
      [{ ...rejected, decision: "approved" }],
      [{ ...rejected, decision: "not-observed" }],
      [{ ...rejected, resolution: 4320 }],
      [{ ...rejected, id: "other" }],
      [{ ...rejected, customFormatScore: "0" }],
      [{ ...rejected, customFormatScore: 2147483648 }],
      [{ ...rejected, reasons: ["minimum-score", "minimum-score"] }],
      [{ ...rejected, reasons: ["private unrestricted text"] }],
      [{ ...rejected, reasons: "minimum-score" }],
    ]) {
      expect(projectDemoFilmCandidates(quality, () => invalid)).toEqual([]);
      expect(
        readDemoFilmCandidates([{ ...group, candidates: invalid }], quality),
      ).toBeNull();
    }
  });
});

it("compares exact byte counts without changing a rejected decision or borrowing a file", () => {
  const size = 4 * 1024 ** 3;
  const present = quality.map((row) => ({ ...row, fileSizeBytes: size }));
  const projected = projectDemoFilmCandidates(present, () => [
    { ...rejected, size: size + 8, sizeDeltaBytes: 255 },
    { ...rejected, id: "candidate-2", size: size - 4 },
    { ...rejected, id: "candidate-3", size: size },
    { ...rejected, id: "candidate-4", size: 0 },
  ]);
  expect(projected[0]).toMatchObject({
    presentSizeBytes: size,
    candidates: [
      {
        decision: "rejected",
        advertisedSizeBytes: size + 8,
        sizeDeltaBytes: 8,
      },
      {
        decision: "rejected",
        advertisedSizeBytes: size - 4,
        sizeDeltaBytes: -4,
      },
      { decision: "rejected", advertisedSizeBytes: size, sizeDeltaBytes: 0 },
      { decision: "rejected", advertisedSizeBytes: null, sizeDeltaBytes: null },
    ],
  });
  expect(readDemoFilmCandidates(projected, present)).toEqual(projected);
  expect(readDemoFilmCandidates(projected, quality)).toBeNull();
  const tampered = projected.map((row) => ({
    ...row,
    candidates: row.candidates.map((candidate) => ({
      ...candidate,
      sizeDeltaBytes: 12,
    })),
  }));
  expect(readDemoFilmCandidates(tampered, present)).toBeNull();
  const invalid = projected.map((row) => ({
    ...row,
    candidates: row.candidates.map((candidate) => ({
      ...candidate,
      advertisedSizeBytes: 1.5,
      sizeDeltaBytes: null,
    })),
  }));
  expect(readDemoFilmCandidates(invalid, present)).toBeNull();
  const unknown = projectDemoFilmCandidates(
    quality.map((row) => ({ ...row, fileSizeBytes: null })),
    () => [{ ...rejected, size }],
  );
  expect(unknown[0]).toMatchObject({
    presentSizeBytes: null,
    candidates: [{ advertisedSizeBytes: size, sizeDeltaBytes: null }],
  });
});

it("compares only explicit same-source language codes, never a candidate's tracks", () => {
  const withAudio = quality.map((row) => ({
    ...row,
    mediaInfo: {
      videoCodec: null,
      videoDynamicRangeType: null,
      audioStreams: [
        { codec: null, channels: null, language: "FRA" },
        { codec: null, channels: null, language: "fra" },
        { codec: null, channels: null, language: null },
      ],
      subtitleStreams: [],
    },
  }));
  const project = (codes: unknown, rows = withAudio) =>
    projectDemoFilmCandidates(rows, () => [
      { ...rejected, advertisedAudioLanguages: codes },
    ]);
  const data = project(["fra", "ENG", "eng"]);
  expect(data[0]?.candidates[0]).toMatchObject({
    decision: "rejected",
    audioLanguages: {
      presentReported: ["fra"],
      candidateAdvertised: ["fra", "eng"],
      sharedReported: ["fra"],
    },
  });
  expect(readDemoFilmCandidates(data, withAudio)).toEqual(data);
  expect(readDemoFilmCandidates(data, quality)).toBeNull();
  const tampered = structuredClone(data);
  tampered[0]!.candidates[0]!.audioLanguages!.sharedReported = ["eng"];
  expect(readDemoFilmCandidates(tampered, withAudio)).toBeNull();
  for (const [codes, advertised, shared] of [
    [["eng"], ["eng"], []],
    [[], [], null],
    [null, null, null],
    [["und"], null, null],
    [Array(17).fill("fra"), null, null],
    [["fra "], null, null],
    [[22], null, null],
  ] as const) {
    expect(project(codes)[0]?.candidates[0]?.audioLanguages).toEqual({
      presentReported: ["fra"],
      candidateAdvertised: advertised,
      sharedReported: shared,
    });
  }
  expect(
    projectDemoFilmCandidates(quality, () => [
      { ...rejected, advertisedAudioLanguages: ["fra"] },
    ])[0]?.candidates[0]?.audioLanguages,
  ).toEqual({
    presentReported: null,
    candidateAdvertised: ["fra"],
    sharedReported: null,
  });
});
