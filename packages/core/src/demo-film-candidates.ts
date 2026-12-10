import {
  demoFilmResolutions,
  type DemoFilmQuality,
} from "./demo-film-quality.js";
import { maxDemoSources } from "./demo-library.js";
import { demoFileSizeDelta, readDemoFileSize } from "./demo-file-size.js";

import {
  demoTrackLanguagePattern,
  maxDemoAudioStreams,
  type DemoFilmMediaInfo,
} from "./demo-film-media-info.js";

export const demoCandidateId = /^candidate-[1-9][0-9]?$/u;
export const demoCandidateDecisions = [
  "approved",
  "rejected",
  "temporarily-rejected",
  "unknown",
] as const;
export const demoCandidateReasons = [
  "minimum-score",
  "quality-profile",
] as const;
export const maxDemoCandidatesPerFilm = 5;
export const maxDemoFilmCandidateGroups = maxDemoSources * 20;

type Candidate = {
  id: string;
  resolution: (typeof demoFilmResolutions)[number] | null;
  customFormatScore: number | null;
  decision: (typeof demoCandidateDecisions)[number];
  reasons: (typeof demoCandidateReasons)[number][] | null;
  advertisedSizeBytes?: number | null;
  sizeDeltaBytes?: number | null;
  audioLanguages?: {
    presentReported: string[] | null;
    candidateAdvertised: string[] | null;
    sharedReported: string[] | null;
  };
};
export type DemoFilmCandidates = {
  source: string;
  filmId: number;
  provenance: "synthetic-release";
  presentSizeBytes?: number | null;
  candidates: Candidate[];
};

type AudioStreams = DemoFilmMediaInfo["audioStreams"];

function reportedLanguages(streams: AudioStreams): string[] | null {
  return streams !== null
    ? [
        ...new Set(
          streams.flatMap(({ language }) =>
            language === null ? [] : [language.toLowerCase()],
          ),
        ),
      ]
    : null;
}

function readAdvertisedLanguages(value: unknown): string[] | null {
  if (
    !Array.isArray(value) ||
    value.length > maxDemoAudioStreams ||
    !value.every(
      (code: unknown) =>
        typeof code === "string" &&
        code.trim() === code &&
        demoTrackLanguagePattern.test(code),
    )
  )
    return null;
  return [...new Set((value as string[]).map((code) => code.toLowerCase()))];
}

function sameCodes(raw: unknown, codes: string[] | null): boolean {
  return codes === null
    ? raw === null
    : Array.isArray(raw) &&
        raw.length === codes.length &&
        raw.every((code, index) => code === codes[index]);
}

function compareAudioLanguages(
  candidateAdvertised: string[] | null,
  streams: AudioStreams,
): NonNullable<Candidate["audioLanguages"]> {
  const presentReported = reportedLanguages(streams);
  // Match labels only. No candidate stream inspection or inference of absence.
  const sharedReported =
    presentReported?.length && candidateAdvertised?.length
      ? presentReported.filter((code) => candidateAdvertised.includes(code))
      : null;
  return { presentReported, candidateAdvertised, sharedReported };
}

function readCandidate(
  value: unknown,
  presentSizeBytes: number | null | undefined,
  streams: AudioStreams,
  wire: boolean,
): Candidate | null {
  if (
    typeof value !== "object" ||
    value === null ||
    !("id" in value) ||
    typeof value.id !== "string" ||
    !demoCandidateId.test(value.id) ||
    !("resolution" in value) ||
    !("customFormatScore" in value) ||
    !("decision" in value) ||
    !("reasons" in value)
  )
    return null;
  const { id, resolution, customFormatScore, decision, reasons } = value;
  const foundResolution = demoFilmResolutions.find(
    (item) => item === resolution,
  );
  const foundDecision = demoCandidateDecisions.find(
    (item) => item === decision,
  );
  if (
    (resolution !== null && foundResolution === undefined) ||
    (customFormatScore !== null &&
      (typeof customFormatScore !== "number" ||
        !Number.isSafeInteger(customFormatScore) ||
        customFormatScore < -2147483648 ||
        customFormatScore > 2147483647)) ||
    foundDecision === undefined
  )
    return null;
  let projectedReasons: Candidate["reasons"] = null;
  if (reasons !== null) {
    if (!Array.isArray(reasons) || reasons.length > demoCandidateReasons.length)
      return null;
    projectedReasons = [];
    for (const reason of reasons) {
      const match = demoCandidateReasons.find((item) => item === reason);
      if (match === undefined || projectedReasons.includes(match)) return null;
      projectedReasons.push(match);
    }
    if (
      projectedReasons.length > 0 &&
      foundDecision !== "rejected" &&
      foundDecision !== "temporarily-rejected"
    )
      return null;
  }
  const rawSize = wire
    ? "advertisedSizeBytes" in value
      ? value.advertisedSizeBytes
      : undefined
    : "size" in value
      ? value.size
      : undefined;
  const advertisedSizeBytes = readDemoFileSize(rawSize);
  const sizeDeltaBytes = demoFileSizeDelta(
    advertisedSizeBytes,
    presentSizeBytes ?? null,
  );
  const withSize = rawSize !== undefined || presentSizeBytes !== undefined;
  if (
    wire &&
    ((withSize &&
      (!("advertisedSizeBytes" in value) ||
        (rawSize !== null && advertisedSizeBytes === null) ||
        !("sizeDeltaBytes" in value) ||
        value.sizeDeltaBytes !== sizeDeltaBytes)) ||
      (!withSize && "sizeDeltaBytes" in value))
  )
    return null;
  let audioLanguages: Candidate["audioLanguages"];
  if (wire && "audioLanguages" in value) {
    const raw = value.audioLanguages;
    if (
      typeof raw !== "object" ||
      raw === null ||
      Array.isArray(raw) ||
      !("candidateAdvertised" in raw) ||
      !("presentReported" in raw) ||
      !("sharedReported" in raw)
    )
      return null;
    const candidateAdvertised = readAdvertisedLanguages(
      raw.candidateAdvertised,
    );
    audioLanguages = compareAudioLanguages(candidateAdvertised, streams);
    if (
      !sameCodes(raw.candidateAdvertised, candidateAdvertised) ||
      !sameCodes(raw.presentReported, audioLanguages.presentReported) ||
      !sameCodes(raw.sharedReported, audioLanguages.sharedReported)
    )
      return null;
  } else if (!wire && "advertisedAudioLanguages" in value) {
    audioLanguages = compareAudioLanguages(
      readAdvertisedLanguages(value.advertisedAudioLanguages),
      streams,
    );
  }
  return {
    id,
    ...(audioLanguages === undefined ? {} : { audioLanguages }),
    ...(withSize ? { advertisedSizeBytes, sizeDeltaBytes } : {}),
    resolution: foundResolution ?? null,
    customFormatScore,
    decision: foundDecision,
    reasons: projectedReasons,
  };
}

function readCandidates(
  value: unknown,
  presentSizeBytes: number | null | undefined,
  streams: AudioStreams,
  wire: boolean,
): Candidate[] | null {
  if (
    !Array.isArray(value) ||
    value.length < 1 ||
    value.length > maxDemoCandidatesPerFilm
  )
    return null;
  const candidates: Candidate[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const candidate = readCandidate(item, presentSizeBytes, streams, wire);
    if (candidate === null || seen.has(candidate.id)) return null;
    seen.add(candidate.id);
    candidates.push(candidate);
  }
  return candidates;
}

/** Only fixture data for exact, already-visible quality rows; never fetches candidates. */
export function projectDemoFilmCandidates(
  quality: readonly DemoFilmQuality[],
  fixtureFor: (source: string, filmId: number) => unknown,
): DemoFilmCandidates[] {
  return quality.flatMap(({ source, film, fileSizeBytes, mediaInfo }) => {
    const candidates = readCandidates(
      fixtureFor(source, film.id),
      fileSizeBytes,
      mediaInfo?.audioStreams ?? null,
      false,
    );
    return candidates === null
      ? []
      : [
          {
            source,
            filmId: film.id,
            provenance: "synthetic-release",
            ...(fileSizeBytes === undefined
              ? {}
              : { presentSizeBytes: fileSizeBytes }),
            candidates,
          },
        ];
  });
}

export function readDemoFilmCandidates(
  value: unknown,
  quality: readonly DemoFilmQuality[],
): DemoFilmCandidates[] | null {
  if (!Array.isArray(value) || value.length > maxDemoFilmCandidateGroups)
    return null;
  const allowed = new Map(
    quality.map((row) => [row.source + ":" + row.film.id, row]),
  );
  const result: DemoFilmCandidates[] = [];
  for (const group of value) {
    if (typeof group !== "object" || group === null) return null;
    const {
      source,
      filmId,
      provenance,
      presentSizeBytes,
      candidates: raw,
    } = group as Record<string, unknown>;
    if (
      typeof source !== "string" ||
      typeof filmId !== "number" ||
      provenance !== "synthetic-release"
    )
      return null;
    const key = source + ":" + filmId;
    const row = allowed.get(key);
    if (!row) return null;
    const size = row.fileSizeBytes;
    allowed.delete(key);
    if (presentSizeBytes !== size) return null;
    const candidates = readCandidates(
      raw,
      size,
      row.mediaInfo?.audioStreams ?? null,
      true,
    );
    if (candidates === null) return null;
    result.push({
      source,
      filmId,
      provenance,
      ...(size === undefined ? {} : { presentSizeBytes: size }),
      candidates,
    });
  }
  return result;
}
