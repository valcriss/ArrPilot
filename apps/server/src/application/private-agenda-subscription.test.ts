import { expect, test } from "vitest";
import {
  collectPrivateAgendaSubscription,
  privateAgendaSubscriptionWindows,
} from "./private-agenda-subscription.js";

const dayMs = 86_400_000;
for (const day of ["2024-02-29", "2026-12-21", "2027-03-27", "2027-10-30"]) {
  for (const horizon of [30, 90, 180, 365] as const) {
    test(`covers exactly ${horizon} UTC days from ${day}`, () => {
      const windows = privateAgendaSubscriptionWindows(day, horizon) ?? [];
      expect(windows).toHaveLength(Math.ceil(horizon / 31));
      expect(windows[0]?.from).toBe(day);
      expect(Date.parse(windows.at(-1)?.to ?? "") - Date.parse(day)).toBe(
        (horizon - 1) * dayMs,
      );
      for (const [index, window] of windows.entries()) {
        expect(Date.parse(window.to) - Date.parse(window.from)).toBeLessThan(
          31 * dayMs,
        );
        if (index)
          expect(
            Date.parse(window.from) - Date.parse(windows[index - 1]?.to ?? ""),
          ).toBe(dayMs);
      }
    });
  }
}

test.each(["2027-02-29", "2027-04-31", "2027-02-01T00:00Z", "9999-12-15"])(
  "rejects invalid starts or overflows: %s",
  (day) => expect(privateAgendaSubscriptionWindows(day, 30)).toBeNull(),
);

test.each([
  ["success", 3],
  ["no-movies", 0],
  ["no-second", 2],
  ["revoked", 1],
  ["revision-change", 2],
  ["duplicate", 2],
  ["aborted", 1],
  ["oversized", 1],
] as const)(
  "collects without partial output: %s",
  async (mode, expectedReads) => {
    let reads = 0;
    let movies = 0;
    const abort = new AbortController();
    const result = await collectPrivateAgendaSubscription("2027-01-02", 90, {
      signal: abort.signal,
      readMovies: async () => {
        movies += 1;
        return mode === "no-movies"
          ? null
          : { rows: ["film"], revision: "movies-v1" };
      },
      readWindow: async (window, catalogue) => {
        expect(catalogue).toEqual(["film"]);
        reads += 1;
        if (mode === "no-second" && reads === 2) return null;
        const entry = {
          identity: mode === "duplicate" ? "same" : window.from,
          event: { kind: "episode" as const },
        };
        return {
          rows:
            mode === "oversized"
              ? Array<typeof entry>(12001).fill(entry)
              : [entry],
          revision: mode === "revision-change" ? String(reads) : "series-v1",
        };
      },
      isCurrent: async (_sonarr, radarr) => {
        expect(radarr).toBe("movies-v1");
        if (mode === "aborted") abort.abort();
        return mode !== "revoked";
      },
    });
    expect(movies).toBe(1);
    expect(reads).toBe(expectedReads);
    if (mode === "success") expect(result).toHaveLength(3);
    else expect(result).toBeNull();
  },
);
