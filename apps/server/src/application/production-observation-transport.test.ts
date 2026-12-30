import { expect, test, vi } from "vitest";
import { productionObservationTransport } from "./production-observation-transport.js";
const mock = vi.hoisted(() => ({ secure: vi.fn(), plain: vi.fn() }));
vi.mock("../network/local-verified-arr-channel.js", () => ({
  createLocalVerifiedArrChannel: () => mock.secure,
}));
vi.mock("../network/production-private-http-arr-read-channel.js", () => ({
  createProductionPrivateHttpArrReadChannel: () => mock.plain,
}));
test("HTTP observations require explicit production and source approval, never injected transport", () => {
  const injected = vi.fn();
  expect(productionObservationTransport({})).toEqual({ connect: mock.secure });
  expect(productionObservationTransport({ allowPlainHttp: true })).toEqual({
    connect: mock.secure,
  });
  expect(productionObservationTransport({}, true, injected)).toEqual({
    connect: injected,
  });
  expect(
    productionObservationTransport({ allowPlainHttp: true }, true, injected),
  ).toEqual({ connect: mock.plain, productionPlainHttpRead: true });
});
