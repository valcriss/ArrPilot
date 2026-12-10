import {
  demoFilmResolutions,
  type DemoFilmQuality,
} from "./demo-film-quality.js";
import { maxDemoSources } from "./demo-library.js";
import { demoFileSizeDelta, readDemoFileSize } from "./demo-file-size.js";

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
};
export type DemoFilmCandidates = {
  source: string;
  filmId: number;
  provenance: "synthetic-release";
  presentSizeBytes?: number | null;
  candidates: Candidate[];
};

function readCandidate(
  value: unknown,
  presentSizeBytes: number | null | undefined,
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
  return {
    id,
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
    const candidate = readCandidate(item, presentSizeBytes, wire);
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
  return quality.flatMap(({ source, film, fileSizeBytes }) => {
    const candidates = readCandidates(
      fixtureFor(source, film.id),
      fileSizeBytes,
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
    quality.map(({ source, film, fileSizeBytes }) => [
      source + ":" + film.id,
      fileSizeBytes,
    ]),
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
      !allowed.has(source + ":" + filmId) ||
      provenance !== "synthetic-release"
    )
      return null;
    const key = source + ":" + filmId;
    const size = allowed.get(key);
    allowed.delete(key);
    if (presentSizeBytes !== size) return null;
    const candidates = readCandidates(raw, size, true);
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
