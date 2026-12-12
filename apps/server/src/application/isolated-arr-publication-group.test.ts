import { expect, test, vi } from "vitest";
import { createIsolatedArrPublicationGroup } from "./isolated-arr-publication-group.js";

function fixture(kind: "sonarr" | "radarr", id: number) {
  const draftId = "arr-12345678-1000-1000-1000-123456789ab" + id;
  const sourceId = kind + "-test";
  let revision = "initial";
  const publication = {
    inspect: vi.fn(),
    change: vi.fn(),
    read: vi.fn(async () => ({
      sources: [{ id: sourceId, kind, status: "unavailable" as const }],
    })),
  };
  return {
    draftId,
    sourceId,
    kind,
    publication,
    generation: vi.fn(() => revision),
    advance() {
      revision += "changed";
    },
  };
}

test("isolated sources use exact draft identities and stay independent", async () => {
  const s = fixture("sonarr", 1);
  const r = fixture("radarr", 2);
  const group = createIsolatedArrPublicationGroup([s, r]);
  expect(group.select(s.draftId)).toBe(s.publication);
  expect(group.select(r.draftId)).toBe(r.publication);
  expect(group.select("unknown")).toBeNull();
  const result = await group.read("observer");
  expect(result().sources.map(({ id }) => id)).toEqual([
    s.sourceId,
    r.sourceId,
  ]);
  expect(r.publication.read).toHaveBeenCalledExactlyOnceWith("observer");
  s.advance();
  expect(result().sources.map(({ id }) => id)).toEqual([r.sourceId]);
});

test("refuses duplicate IDs and a mismatched source in the result", async () => {
  const s = fixture("sonarr", 1);
  const r = fixture("radarr", 2);
  expect(() => createIsolatedArrPublicationGroup([])).toThrow();
  expect(() => createIsolatedArrPublicationGroup([s, s])).toThrow();
  expect(() =>
    createIsolatedArrPublicationGroup([s, { ...r, draftId: s.draftId }]),
  ).toThrow();
  expect(() =>
    createIsolatedArrPublicationGroup([s, { ...r, sourceId: s.sourceId }]),
  ).toThrow();
  s.publication.read.mockResolvedValueOnce({
    sources: [{ id: r.sourceId, kind: r.kind, status: "unavailable" }],
  });
  const result = await createIsolatedArrPublicationGroup([s, r]).read(
    "administrator",
  );
  expect(result().sources.map(({ id }) => id)).toEqual([r.sourceId]);
});

test("discard an in-flight result after revocation while the other fixture is read", async () => {
  const s = fixture("sonarr", 1);
  const r = fixture("radarr", 2);
  r.publication.read.mockImplementationOnce(async () => {
    s.advance();
    return {
      sources: [{ id: r.sourceId, kind: r.kind, status: "unavailable" }],
    };
  });
  const group = createIsolatedArrPublicationGroup([s, r]);
  expect((await group.read("observer"))().sources.map(({ id }) => id)).toEqual([
    r.sourceId,
  ]);
  s.generation.mockImplementationOnce(() => {
    throw new Error("test-store");
  });
  expect((await group.read("observer"))().sources.map(({ id }) => id)).toEqual([
    r.sourceId,
  ]);
  s.publication.read.mockRejectedValueOnce(new Error("test-store"));
  expect((await group.read("observer"))().sources.map(({ id }) => id)).toEqual([
    r.sourceId,
  ]);
});
