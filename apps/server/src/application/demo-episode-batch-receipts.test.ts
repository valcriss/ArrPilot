import { describe, expect, it } from "vitest";
import {
  createDemoEpisodeBatchReceipts,
  demoEpisodeBatchReceiptResult,
} from "./demo-episode-batch-receipts.js";

const one = {
  source: "sonarr-main",
  seriesId: 23,
  season: 1,
  episode: 2,
  candidateId: "candidate-1",
  sessionId: "a".repeat(32),
  reviewRef: "b".repeat(32),
};
const east = {
  ...one,
  source: "sonarr-east",
  seriesId: 21,
  episode: 6,
  candidateId: "candidate-2",
};
const input = { choices: [one, east] };
const requestId = "10203040-5060-4080-90a0-010203040506";
const otherId = "10203040-5060-4080-90a0-010203040507";
const unavailable = { status: "unavailable" };
const proof = async () => "exact-observation";
const allows = async () => true;
const denies = async () => false;
const engine = (now = () => 0) => createDemoEpisodeBatchReceipts(now);
type Engine = ReturnType<typeof engine>;
async function command(store: Engine, selection = input) {
  const grant = await store.prepare("owner", selection, proof);
  if (grant.status !== "prepared") throw new Error("Missing test preparation");
  return {
    ...selection,
    requestId,
    confirmationRef: grant.confirmationRef,
    confirmed: true,
  };
}

describe("private grouped fixture confirmation and bounded receipts", () => {
  it.each([
    null,
    { choices: [] },
    { choices: [one] },
    { choices: [...input.choices, ...Array(7).fill(one)] },
    { choices: [{ ...one, url: "https://example.invalid" }, east] },
  ])(
    "rejects malformed or out-of-bound groups without evaluating them (%#)",
    async (request) => {
      const store = engine();
      let hits = 0;
      expect(
        await store.prepare("owner", request, async () => {
          hits++;
          return "proof";
        }),
      ).toEqual(unavailable);
      expect(hits).toBe(0);
    },
  );

  it("uses the ordered exact group and account, and requires explicit confirmation", async () => {
    const store = engine();
    const prepared = await command(store);
    expect(await store.prepare("", input, proof)).toEqual(unavailable);
    for (const [owner, altered] of [
      ["other", prepared],
      ["", prepared],
      ["owner", { ...prepared, confirmed: false }],
      ["owner", { ...prepared, choices: [east, one] }],
      [
        "owner",
        { ...prepared, choices: [one, { ...east, reviewRef: "z".repeat(32) }] },
      ],
      ["owner", { ...prepared, confirmationRef: "x".repeat(32) }],
    ] as const) {
      expect(await store.confirm(owner, altered, proof, allows)).toEqual(
        unavailable,
      );
    }
    expect(await store.read("owner", { requestId }, allows)).toEqual(
      unavailable,
    );
    expect(await store.confirm("owner", prepared, proof, allows)).toMatchObject(
      {
        status: "simulated",
        mode: "fixture-only",
        effect: "none",
        count: 2,
        requestId,
      },
    );
  });

  it("invalidates the preparation and inserts no receipt when evidence changed or rights were revoked", async () => {
    const store = engine();
    const denied = await command(store);
    expect(await store.confirm("owner", denied, proof, denies)).toEqual(
      unavailable,
    );
    expect(await store.confirm("owner", denied, proof, allows)).toEqual(
      unavailable,
    );
    const badProofs = [
      async () => "changed",
      async () => null,
      async () => {
        throw new Error("unavailable");
      },
    ];
    for (const invalid of badProofs) {
      const prepared = await command(store);
      expect(await store.confirm("owner", prepared, invalid, allows)).toEqual({
        status: "blocked",
      });
      expect(await store.confirm("owner", prepared, proof, allows)).toEqual(
        unavailable,
      );
      expect(await store.read("owner", { requestId }, allows)).toEqual(
        unavailable,
      );
    }
    expect(await store.prepare("owner", input, async () => null)).toEqual({
      status: "blocked",
    });
  });

  it("replays one receipt on simultaneous retries and only with current rights to all sources", async () => {
    const store = engine();
    const prepared = await command(store);
    const results = await Promise.all([
      store.confirm("owner", prepared, proof, allows),
      store.confirm("owner", prepared, proof, allows),
    ]);
    const result = results[0];
    expect(results[1]).toEqual(result);
    expect(result).toMatchObject({ status: "simulated" });
    expect(demoEpisodeBatchReceiptResult.safeParse(result).success).toBe(true);
    // A lookup is historical, not another check of fleeting fixture evidence.
    expect(
      await store.confirm("owner", prepared, async () => null, allows),
    ).toEqual(result);
    expect(
      await store.read("owner", { requestId }, async (sources) => {
        expect(sources).toEqual(["sonarr-main", "sonarr-east"]);
        return true;
      }),
    ).toEqual(result);
    expect(await store.read("owner", { requestId }, denies)).toEqual(
      unavailable,
    );
    expect(
      await store.read("owner", { requestId }, async () => {
        throw new Error("revoked");
      }),
    ).toEqual(unavailable);
    expect(
      await store.read("owner", { requestId, source: east.source }, allows),
    ).toEqual(unavailable);
    expect(await store.read("", { requestId }, allows)).toEqual(unavailable);
    expect(await store.read("other", { requestId }, allows)).toEqual(
      unavailable,
    );
    expect(await store.confirm("owner", prepared, proof, denies)).toEqual(
      unavailable,
    );
    expect(
      await store.confirm(
        "owner",
        { ...prepared, choices: [east, one] },
        proof,
        allows,
      ),
    ).toEqual({ status: "conflict" });
    expect(
      await store.confirm(
        "owner",
        { ...prepared, requestId: otherId },
        proof,
        allows,
      ),
    ).toEqual(unavailable);
  });

  it("does not mint another receipt if a second preparation of the same selection races", async () => {
    const store = engine();
    const first = await command(store);
    const second = await command(store);
    const results = await Promise.all([
      store.confirm("owner", first, proof, allows),
      store.confirm("owner", { ...second, requestId: otherId }, proof, allows),
    ]);
    expect(results.map(({ status }) => status).sort()).toEqual([
      "already-confirmed",
      "simulated",
    ]);
  });

  it("does not use a confirmation or receipt that expired during its asynchronous check", async () => {
    let now = 0;
    const store = engine(() => now);
    const prepared = await command(store);
    expect(
      await store.confirm(
        "owner",
        prepared,
        async () => {
          now = 120_000;
          return proof();
        },
        allows,
      ),
    ).toEqual({ status: "expired" });
    expect(await store.read("owner", { requestId }, allows)).toEqual(
      unavailable,
    );
    const later = await command(store);
    expect(await store.confirm("owner", later, proof, allows)).toMatchObject({
      status: "simulated",
    });
    expect(
      await store.read("owner", { requestId }, async () => {
        now += 600_000;
        return true;
      }),
    ).toEqual(unavailable);
    expect(await store.read("owner", { requestId }, allows)).toEqual(
      unavailable,
    );
  });

  it("bounds completed group receipts separately from preparations", async () => {
    const store = engine();
    for (let i = 1; i <= 9; i++) {
      const prepared = await command(store, {
        choices: [{ ...one, episode: i }, east],
      });
      const id = "10203040-5060-4080-90a0-" + i.toString().padStart(12, "0");
      const result = await store.confirm(
        "owner",
        { ...prepared, requestId: id },
        proof,
        allows,
      );
      if (i <= 8) expect(result).toHaveProperty("status", "simulated");
      else {
        expect(result).toEqual({ status: "capacity" });
        expect(await store.read("owner", { requestId: id }, allows)).toEqual(
          unavailable,
        );
      }
    }
  });

  it("refuses a backward or non-finite clock and bounds preparations per account", async () => {
    let now = 0;
    const store = engine(() => now);
    expect(
      await store.prepare("owner", input, async () => {
        now = -1;
        return proof();
      }),
    ).toEqual(unavailable);
    now = Number.NaN;
    expect(await store.prepare("owner", input, proof)).toEqual(unavailable);
    expect(await store.read("owner", { requestId }, allows)).toEqual(
      unavailable,
    );
    now = 0;
    const prepared = await command(store);
    expect(
      await store.confirm(
        "owner",
        prepared,
        async () => {
          now = -1;
          return proof();
        },
        allows,
      ),
    ).toEqual(unavailable);
    now = 0;
    for (let i = 0; i < 7; i++)
      expect(await store.prepare("owner", input, proof)).toHaveProperty(
        "status",
        "prepared",
      );
    expect(await store.prepare("owner", input, proof)).toEqual({
      status: "capacity",
    });
    expect(await store.prepare("other", input, proof)).toHaveProperty(
      "status",
      "prepared",
    );
  });
});

describe("exact evidence for grouped follow-up", () => {
  const members = [one, east].map((choice, index) => {
    const { source, seriesId, season, episode, candidateId } = choice;
    return {
      source,
      seriesId,
      season,
      episode,
      candidateId,
      tvdbId: 900_001 + index,
      nativeEpisodeId: 200 + index,
    };
  });
  const exact = async () => ({ fingerprint: "a".repeat(64), members });
  async function reviewed(store: Engine, nowProof = exact) {
    const ready = await store.prepare("owner", input, nowProof);
    if (ready.status !== "prepared")
      throw new Error("Cannot prepare test receipt");
    return {
      ...input,
      requestId,
      confirmationRef: ready.confirmationRef,
      confirmed: true,
    };
  }

  it("binds observations to exact receipt members and preserves their order", async () => {
    const store = engine();
    const ready = await reviewed(store);
    const receipt = await store.confirm("owner", ready, exact, allows);
    if (receipt.status !== "simulated") throw new Error("Missing test receipt");
    const seen: unknown[] = [];
    const result = await store.followup(
      "owner",
      { requestId },
      allows,
      async (member) => {
        seen.push(member);
        if (member.source === one.source)
          return {
            timeline: "observed",
            milestones: ["queued"],
            file: "unknown",
            queue: "observed",
            from: "2026-12-13T00:00:00.000Z",
            before: "2026-12-14T00:00:00.000Z",
          };
        throw new Error("One synthetic source was unavailable");
      },
    );
    expect(seen).toEqual(
      members.map((member) => ({ ...member, receiptId: receipt.receiptId })),
    );
    expect(result).toMatchObject({
      status: "followup",
      rows: [
        {
          index: 0,
          observation: {
            timeline: "observed",
            milestones: ["queued"],
            file: "unknown",
            queue: "observed",
          },
        },
        {
          index: 1,
          observation: {
            timeline: "unknown",
            milestones: [],
            file: "unknown",
            queue: "unknown",
          },
        },
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(
      /nativeEpisodeId|candidateId|sonarr-main/u,
    );
  });

  it("does not start observations for a different account and suppresses rows after revocation", async () => {
    const store = engine();
    const ready = await reviewed(store);
    await store.confirm("owner", ready, exact, allows);
    let authorized = true;
    let reads = 0;
    async function observe() {
      reads++;
      authorized = false;
      return null;
    }
    expect(
      await store.followup("another", { requestId }, allows, observe),
    ).toEqual(unavailable);
    expect(reads).toBe(0);
    expect(
      await store.followup(
        "owner",
        { requestId },
        async () => authorized,
        observe,
      ),
    ).toEqual(unavailable);
    expect(reads).toBe(1);
  });

  it("refuses changed native identities between preparation and confirmation", async () => {
    const store = engine();
    const ready = await reviewed(store);
    const changed = async () => ({
      fingerprint: "a".repeat(64),
      members: members.map((member) => ({
        ...member,
        nativeEpisodeId: member.nativeEpisodeId + 1,
      })),
    });
    expect(await store.confirm("owner", ready, changed, allows)).toEqual({
      status: "blocked",
    });
  });

  it("does not adopt unrelated coordinates while preparing the receipt", async () => {
    const store = engine();
    expect(
      await store.prepare("owner", input, async () => ({
        fingerprint: "a".repeat(64),
        members: [members[1]!, members[0]!],
      })),
    ).toEqual({ status: "blocked" });
  });
});
