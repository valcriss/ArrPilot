import { describe, expect, it, vi } from "vitest";
import { createDemoSharedConsultation } from "./demo-shared-consultation.js";

const yes = async () => true;
const no = async () => false;
const done = { status: "available", marker: "same-account" } as const;
const unavailable = { status: "unavailable" };
const cancelled = { status: "cancelled" };
const live = () => new AbortController().signal;
function latch() {
  let open: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { wait, open };
}

describe("shared in-flight fixture consultations", () => {
  it("shares one call and detaches only the cancelled listener; never caches", async () => {
    const joined = latch();
    const release = latch();
    const consult = createDemoSharedConsultation<typeof done>(joined.open);
    const first = new AbortController();
    const start = vi.fn(async (signal: AbortSignal) => {
      await release.wait;
      expect(signal.aborted).toBe(false);
      return done;
    });
    const lead = consult("alice", "page", first.signal, yes, start);
    const other = consult("alice", "page", live(), yes, start);
    await joined.wait;
    expect(start).toHaveBeenCalledTimes(1);
    first.abort();
    expect(await lead).toEqual(cancelled);
    release.open();
    expect(await other).toEqual(done);
    expect(await consult("alice", "page", live(), yes, start)).toEqual(done);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("keeps other accounts and requests separate and checks each guard twice", async () => {
    const joined = latch();
    const release = latch();
    const consult = createDemoSharedConsultation<typeof done>(joined.open);
    const start = vi.fn(async () => {
      await release.wait;
      return done;
    });
    const a = consult("alice", "page", live(), yes, start);
    const b = consult("bob", "page", live(), yes, start);
    const c = consult("alice", "another-page", live(), yes, start);
    let allowed = true;
    const d = consult("alice", "page", live(), async () => allowed, start);
    expect(await consult("alice", "page", live(), no, start)).toEqual(
      unavailable,
    );
    await joined.wait;
    allowed = false;
    release.open();
    expect(await Promise.all([a, b, c, d])).toEqual([
      done,
      done,
      done,
      unavailable,
    ]);
    expect(start).toHaveBeenCalledTimes(3);
  });

  it("aborts the last listener and does not let a draining flight reclaim its key", async () => {
    const consult = createDemoSharedConsultation<typeof done>();
    const controller = new AbortController();
    const first = latch(),
      stopped = latch(),
      release = latch();
    const a = consult(
      "alice",
      "page",
      controller.signal,
      yes,
      async (signal) => {
        signal.addEventListener("abort", stopped.open, { once: true });
        first.open();
        await release.wait;
        return done;
      },
    );
    await first.wait;
    controller.abort();
    await stopped.wait;
    expect(await a).toEqual(cancelled);
    expect(
      await consult("alice", "page", live(), yes, async () => done),
    ).toEqual(done);
    release.open();
    const old = new AbortController();
    old.abort();
    expect(
      await consult("alice", "page", old.signal, yes, async () => done),
    ).toEqual(cancelled);
    expect(
      await consult("alice", "page", live(), yes, async () => {
        throw Error("offline");
      }),
    ).toEqual(unavailable);
  });
  it("bounds both distinct requests and listeners while existing work can finish", async () => {
    const consult = createDemoSharedConsultation<typeof done>();
    const release = latch();
    const start = vi.fn(async () => {
      await release.wait;
      return done;
    });
    const requests = [
      ...Array.from({ length: 16 }, (_, index) =>
        consult("alice", String(index), live(), yes, start),
      ),
      ...Array.from({ length: 7 }, () =>
        consult("alice", "0", live(), yes, start),
      ),
    ];
    const limited = { status: "limited", reason: "service-limit" };
    try {
      expect(await consult("alice", "0", live(), yes, start)).toEqual(limited);
      expect(await consult("alice", "new", live(), yes, start)).toEqual(
        limited,
      );
      expect(start).toHaveBeenCalledTimes(16);
    } finally {
      release.open();
      expect(await Promise.all(requests)).toEqual(Array(23).fill(done));
    }
  });
});
