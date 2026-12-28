import { expect, test } from "vitest";
import {
  createReleaseEvidenceFingerprints,
  releaseEvidenceFingerprint,
} from "./private-release-evidence-fingerprint.js";
const c = {
  actor: "actor-one",
  source: "arr-11111111-2222-4333-8444-555555555555",
  activationId: "22222222-3333-4444-8555-666666666666",
  operationId: "33333333-4444-4555-8666-777777777777",
  target: { kind: "film" as const, movieId: 8, tmdbId: 401 },
};
const m = {
  protocol: "torrent" as const,
  guid: "https://fiction.invalid/?token=private",
  indexer: "Fiction",
  infoHash: "aB".repeat(20),
};
const key = Buffer.alloc(32, 5);
test("durable fingerprint is receipt-scoped, domain-separated and stable across a restart with the same installation key", () => {
  const a = createReleaseEvidenceFingerprints(key),
    b = createReleaseEvidenceFingerprints(Buffer.from(key));
  const proof = a.fingerprint(c, m)!;
  expect(releaseEvidenceFingerprint.safeParse(proof).success).toBe(true);
  expect(proof).toEqual(
    b.fingerprint(c, { ...m, infoHash: m.infoHash.toLowerCase() }),
  );
  expect(JSON.stringify(proof)).not.toMatch(/fiction|private|actor-one/iu);
  expect(JSON.stringify(proof)).not.toContain(m.infoHash);
  expect(proof.reference).not.toEqual(proof.torrent);
  for (const scope of [
    { ...c, actor: "actor-two" },
    { ...c, activationId: "44444444-5555-4666-8777-888888888888" },
    { ...c, operationId: "44444444-5555-4666-8777-888888888888" },
    { ...c, source: "arr-44444444-5555-4666-8777-888888888888" },
    { ...c, target: { ...c.target, movieId: 9 } },
  ])
    expect(b.compare(proof, scope, m)).toEqual({ state: "unavailable" });
  expect(b.compare(proof, c, m)).toEqual({
    state: "match",
    basis: "torrent-hash",
  });
  expect(
    createReleaseEvidenceFingerprints(Buffer.alloc(32, 6)).compare(proof, c, m),
  ).toEqual({ state: "unavailable" });
  expect(key.equals(Buffer.alloc(32, 5))).toBe(true);
});
test("evidence is incomplete or conflicting rather than falsely clearing or linking history", () => {
  const a = createReleaseEvidenceFingerprints(key),
    proof = a.fingerprint(c, m)!;
  expect(a.compare(proof, c, { ...m, infoHash: "cd".repeat(20) })).toEqual({
    state: "conflicting",
  });
  expect(
    a.compare(proof, c, { ...m, indexer: "Other", guid: "other" }),
  ).toEqual({ state: "match", basis: "torrent-hash" });
  expect(
    a.compare(proof, c, {
      ...m,
      indexer: "Other",
      guid: "other",
      infoHash: "cd".repeat(20),
    }),
  ).toEqual({ state: "no-match" });
  expect(
    a.compare(proof, c, { protocol: "torrent", infoHash: "cd".repeat(20) }),
  ).toEqual({ state: "unavailable" });
  expect(
    a.compare(proof, c, {
      protocol: "torrent",
      guid: m.guid,
      indexer: m.indexer,
    }),
  ).toEqual({ state: "match", basis: "reported-reference" });
  const usenet = {
    protocol: "usenet",
    guid: "fiction-unknown",
    indexer: "Other",
  };
  const u = a.fingerprint(c, usenet)!;
  expect(u.torrent).toBeUndefined();
  expect(a.compare(u, c, usenet)).toEqual({
    state: "match",
    basis: "reported-reference",
  });
  expect(a.compare(u, c, { ...usenet, guid: "unrelated" })).toEqual({
    state: "no-match",
  });
  for (const bad of [
    null,
    { ...proof, version: 2 },
    { ...proof, generation: "bad" },
    { version: 1, generation: proof.generation },
  ])
    expect(a.compare(bad, c, m)).toEqual({ state: "unavailable" });
  for (const bad of [
    { ...m, guid: " " },
    { ...m, indexer: undefined },
    { ...m, infoHash: "wrong" },
    { ...m, protocol: "usenet" },
    { protocol: "torrent" },
  ])
    expect(a.fingerprint(c, bad)).toBeNull();
  expect(a.fingerprint({ ...c, source: "other" }, m)).toBeNull();
  expect(() => createReleaseEvidenceFingerprints(Buffer.alloc(31))).toThrow();
});
