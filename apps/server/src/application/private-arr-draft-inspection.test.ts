import { expect, test, vi } from "vitest";
import { createPrivateArrDraftInspection } from "./private-arr-draft-inspection.js";
import { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";

const draftId = "arr-3e539cb1-6fd8-4ec1-b0f4-a5bd7c3792d1";
const address = "192.168.10.11";
const identity = "sonarr.fixture.invalid";
const baseUrl = "https://" + identity + "/private/";
const key = "fictitious-key";
const approval = parsePrivateArrApproval({
  version: 1,
  sources: [{ draftId, baseUrl, address, keySha256: "ab".repeat(32) }],
});

function fixture(kind: "sonarr" | "radarr" = "sonarr") {
  let revision = "a".repeat(64);
  let externalTitle = "Titre privé de recette";
  const issued: Buffer[] = [];
  const close = vi.fn();
  const binding = vi.fn(async () => ({ kind, id: draftId, baseUrl, revision }));
  const readKey = vi.fn(async () => {
    const material = Buffer.from(key);
    issued.push(material);
    return material;
  });
  const paths: string[] = [];
  const onRead = { callback: () => undefined as void };
  const connect = vi.fn(async () => ({
    peer: () => ({
      address,
      port: 443,
      tls: { approved: true, authorized: true, identity, protocol: "TLSv1.3" },
    }),
    close,
    async exchange(input: {
      path: string;
      authority: string;
      headers: { "X-Api-Key": string };
    }) {
      expect(input.authority).toBe(identity);
      expect(input.headers["X-Api-Key"]).toBe(key);
      paths.push(input.path);
      onRead.callback();
      const body = input.path.endsWith("/status")
        ? {
            appName: kind === "sonarr" ? "Sonarr" : "Radarr",
            version: "7.0.3.10918",
          }
        : kind === "sonarr"
          ? [{ id: 8, title: externalTitle, year: 2026, monitored: true }]
          : [];
      return {
        status: 200,
        contentType: "application/json",
        body: Buffer.from(JSON.stringify(body)),
      };
    },
  }));
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: vi.fn(async () => true),
  };
  const inspect = createPrivateArrDraftInspection({
    approval,
    openEnvelope: () => null,
    connect,
    store: {
      readPrivateArrDraftBinding: binding,
      readApprovedArrDraftKey: readKey,
    },
  });
  return {
    inspect,
    permission,
    binding,
    readKey,
    connect,
    paths,
    issued,
    close,
    mutate: () => {
      revision = "b".repeat(64);
      externalTitle = "À ne pas servir";
    },
    onRead,
  };
}

test("reads only the approved disabled draft on the verified peer", async () => {
  const f = fixture();
  expect(await f.inspect("admin", draftId, f.permission)).toMatchObject({
    state: "available",
    kind: "sonarr",
    version: "7.0.3.10918",
    library: { series: [{ id: 8, title: "Titre privé de recette" }] },
  });
  expect(f.paths).toEqual([
    "/private/api/v3/system/status",
    "/private/api/v3/series",
  ]);
  expect(f.connect.mock.calls).toHaveLength(2);
  expect(f.issued).toHaveLength(2);
  expect(f.issued.every((copy) => copy.every((byte) => byte === 0))).toBe(true);
  expect(f.close).toHaveBeenCalledTimes(2);
  const radarr = fixture("radarr");
  expect(
    await radarr.inspect("admin", draftId, radarr.permission),
  ).toMatchObject({
    state: "available",
    kind: "radarr",
    library: { movies: [] },
  });
  expect(radarr.paths.at(-1)).toBe("/private/api/v3/movie");
});

test("wrong approval, revoked session or changed draft never exposes a catalogue", async () => {
  const f = fixture();
  expect(await f.inspect("admin", "not-configured", f.permission)).toEqual({
    state: "not-approved",
  });
  expect(f.binding).not.toHaveBeenCalled();
  f.permission.stillSignedIn.mockResolvedValueOnce(false);
  expect(await f.inspect("admin", draftId, f.permission)).toEqual({
    state: "draft-changed",
  });
  expect(f.connect).not.toHaveBeenCalled();
  f.onRead.callback = f.mutate;
  expect(await f.inspect("admin", draftId, f.permission)).toEqual({
    state: "draft-changed",
  });
  expect(f.paths).toEqual(["/private/api/v3/system/status"]);
  expect(f.issued[0]?.every((byte) => byte === 0)).toBe(true);
});
