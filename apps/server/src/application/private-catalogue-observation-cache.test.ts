import { expect, test, vi } from "vitest";
import {
  beginPrivateCatalogueMutation,
  invalidatePrivateCatalogueObservations,
  privateCatalogueObservationAvailable,
  readPrivateCatalogueObservation,
} from "./private-catalogue-observation-cache.js";

const page = {
  state: "observed" as const,
  kind: "radarr" as const,
  page: 1,
  totalMatches: 0,
  nextPage: null,
  rows: [],
};
test("overlapping native mutations prevent reuse until the final dispatch settles", async () => {
  invalidatePrivateCatalogueObservations();
  const scope = ["synthetic unique overlap"];
  const loader = vi.fn(async () => page);
  expect(await readPrivateCatalogueObservation(scope, loader)).toMatchObject({
    reuse: "fresh",
  });
  expect(await readPrivateCatalogueObservation(scope, loader)).toMatchObject({
    reuse: "cached",
  });
  const first = beginPrivateCatalogueMutation();
  const second = beginPrivateCatalogueMutation();
  try {
    first();
    first();
    expect(privateCatalogueObservationAvailable()).toBe(false);
    expect(await readPrivateCatalogueObservation(scope, loader)).toBeNull();
    expect(loader).toHaveBeenCalledTimes(1);
  } finally {
    first();
    second();
  }
  expect(privateCatalogueObservationAvailable()).toBe(true);
  expect(await readPrivateCatalogueObservation(scope, loader)).toMatchObject({
    reuse: "fresh",
  });
  expect(loader).toHaveBeenCalledTimes(2);
  invalidatePrivateCatalogueObservations();
});
