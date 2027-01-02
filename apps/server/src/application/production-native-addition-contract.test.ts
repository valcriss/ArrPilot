import { expect, test } from "vitest";
import {
  productionAdditionTools,
  productionAdditionInput,
  productionAdditionOutputMatches,
  productionAdditionMutates,
  productionAdditionScopes,
} from "./production-native-addition-contract.js";
const source = "arr-11111111-1111-4111-8111-111111111111",
  foreign = "arr-22222222-2222-4222-8222-222222222222",
  proof = "aaaaaaaa-bbbb-4ccc-8ddd-000000000001",
  wrong = "aaaaaaaa-bbbb-4ccc-8ddd-000000000002";
const profile = { id: 1, label: "Profile" },
  folder = { id: 2, label: "Folder" };
const movieSelection = {
  profileId: 1,
  folderId: 2,
  tagIds: [],
  minimumAvailability: "released",
  mode: "unmonitored",
};
const seriesSelection = {
  profileId: 1,
  folderId: 2,
  tagIds: [],
  seriesType: "standard",
  seasonFolder: true,
  mode: "unmonitored",
  seasonSelection: { kind: "none" },
  includeSpecials: false,
  futureSeasons: false,
};
test("production addition schemas assert exact source, identity, reviewed destination, proof and receipt, not just status", () => {
  for (const operation of ["movie-addition", "series-addition"] as const) {
    const film = operation === "movie-addition";
    const get = (action: string) =>
      productionAdditionTools.find(
        (d) => d.operation === operation && d.action === action,
      )!;
    const target = film ? { tmdbId: 12 } : { tvdbId: 12 };
    const query = {
      source,
      ...target,
      selection: film ? movieSelection : seriesSelection,
    };
    const review = {
      state: film ? "movie-addition-review" : "series-addition-review",
      source,
      ...target,
      proof,
      expiresInMs: 120000,
      ...(film
        ? { movie: { title: "Title", year: 2026 } }
        : { series: { title: "Title", year: 2026 } }),
      settings: film
        ? {
            profile,
            folder,
            tags: [],
            minimumAvailability: "released",
            mode: "unmonitored",
            monitored: false,
            searchRequested: false,
          }
        : {
            profile,
            folder,
            tags: [],
            seriesType: "standard",
            seasonFolder: true,
            mode: "unmonitored",
            monitored: false,
            seasons: [{ seasonNumber: 0, monitored: false }],
            futureSeasons: false,
            searchRequested: false,
          },
      authorization: "confirmation-required",
    };
    expect(productionAdditionScopes(operation)).toEqual([
      "library:read",
      "media:search",
      film ? "media:add" : "series:add",
    ]);
    expect(productionAdditionInput(operation, "prepare", query)).toEqual(query);
    expect(
      productionAdditionInput(operation, "prepare", { ...query, extra: true }),
    ).toBeNull();
    expect(productionAdditionOutputMatches(get("prepare"), query, review)).toBe(
      true,
    );
    expect(
      productionAdditionOutputMatches(get("prepare"), query, {
        ...review,
        source: foreign,
      }),
    ).toBe(false);
    expect(
      productionAdditionOutputMatches(get("prepare"), query, {
        ...review,
        ...(film ? { tmdbId: 13 } : { tvdbId: 13 }),
      }),
    ).toBe(false);
    expect(
      productionAdditionOutputMatches(
        get("prepare"),
        { ...query, source: "bad" },
        review,
      ),
    ).toBe(false);
    expect(
      productionAdditionOutputMatches(get("prepare"), query, {
        state: "not-submitted",
      }),
    ).toBe(true);
    const confirm = { source, proof, confirmedByUser: true };
    const receipt = {
      operationId: proof,
      source,
      ...target,
      state: "accepted",
      reason: "native-accepted",
      ...(film
        ? { nativeMovieId: 4 }
        : {
            nativeSeriesId: 4,
            monitoring: "series-reported-unmonitored",
            episodes: "not-verified",
          }),
      createdAtMs: 12,
      updatedAtMs: 13,
      searchRequested: false,
      download: "not-verified",
    };
    const result = {
      state: "journal-result",
      result: { state: "recorded", receipt },
    };
    expect(
      productionAdditionOutputMatches(get("execute"), confirm, result),
    ).toBe(true);
    expect(
      productionAdditionOutputMatches(get("execute"), confirm, {
        state: "needs-reconciliation",
      }),
    ).toBe(true);
    expect(
      productionAdditionOutputMatches(get("execute"), confirm, {
        state: "journal-result",
        result: { state: "conflict" },
      }),
    ).toBe(true);
    expect(
      productionAdditionOutputMatches(get("execute"), confirm, {
        ...result,
        result: { ...result.result, receipt: { ...receipt, source: foreign } },
      }),
    ).toBe(false);
    expect(
      productionAdditionOutputMatches(get("execute"), confirm, {
        ...result,
        result: {
          ...result.result,
          receipt: { ...receipt, operationId: wrong },
        },
      }),
    ).toBe(false);
    expect(
      productionAdditionInput(operation, "execute", {
        source,
        proof,
        confirmedByUser: false,
      }),
    ).toBeNull();
    const read = { source, operationId: proof },
      response = {
        state: film ? "movie-addition-receipt" : "series-addition-receipt",
        receipt,
      };
    for (const action of ["receipt", "reconcile"] as const) {
      expect(productionAdditionOutputMatches(get(action), read, response)).toBe(
        true,
      );
      expect(
        productionAdditionOutputMatches(get(action), read, {
          ...response,
          receipt: { ...receipt, operationId: wrong },
        }),
      ).toBe(false);
      expect(
        productionAdditionOutputMatches(get(action), read, {
          ...response,
          receipt: { ...receipt, source: foreign },
        }),
      ).toBe(false);
      expect(productionAdditionInput(operation, action, read)).toEqual(read);
    }
    expect(productionAdditionMutates("prepare")).toBe(false);
    expect(productionAdditionMutates("receipt")).toBe(false);
    expect(productionAdditionMutates("execute")).toBe(true);
    expect(productionAdditionMutates("reconcile")).toBe(true);
  }
});
