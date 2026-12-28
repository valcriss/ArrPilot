import { expect, vi, test } from "vitest";
import { defaultDashboardWidgets } from "@arrpilot/database";
import {
  createPrivateDashboardLayout,
  dashboardLayoutInput,
  dashboardLayoutOutput,
} from "./private-dashboard-layout.js";
const token = "ws1_" + Buffer.alloc(32, 5).toString("base64url");
const widgets = defaultDashboardWidgets();
const original = { widgets, version: 0, updatedAtMs: null };
const permission = {
  signal: new AbortController().signal,
  stillSignedIn: async () => true,
};
test("strict presentation keys and account session; no source or target actor permitted", () => {
  expect(
    dashboardLayoutInput.safeParse({ action: "dashboard-layout-read" }).success,
  ).toBe(true);
  expect(
    dashboardLayoutInput.safeParse({
      action: "dashboard-layout-read",
      actor: "other",
    }).success,
  ).toBe(false);
  expect(
    dashboardLayoutInput.safeParse({
      action: "dashboard-layout-save",
      expectedVersion: 0,
      widgets,
      source: "some-source",
    }).success,
  ).toBe(false);
  expect(
    dashboardLayoutInput.safeParse({
      action: "dashboard-layout-reset",
      expectedVersion: 0,
      widgets,
    }).success,
  ).toBe(false);
  const changed = widgets.map((w, i) => ({ ...w, visible: i !== 0 }));
  expect(
    dashboardLayoutOutput.safeParse({
      state: "visible",
      layout: { widgets: changed, version: 0, updatedAtMs: null },
    }).success,
  ).toBe(false);
  expect(
    dashboardLayoutOutput.safeParse({ state: "visible", layout: original })
      .success,
  ).toBe(true);
});
test("service validates fresh sign-in, exact version/order and reset; returns conflict without altering preview", async () => {
  const run = vi.fn(
    async () => ({ state: "visible", layout: original }) as unknown,
  );
  const service = createPrivateDashboardLayout({
    runDashboardLayout: run,
  } as Parameters<typeof createPrivateDashboardLayout>[0]);
  expect(
    await service(
      "member",
      token,
      { action: "dashboard-layout-read" },
      permission,
    ),
  ).toEqual({ state: "visible", layout: original });
  expect(run).toHaveBeenLastCalledWith(
    "member",
    "read",
    {},
    expect.any(Uint8Array),
  );
  const callCount = run.mock.calls.length;
  expect(
    await service(
      "member",
      "invalid",
      { action: "dashboard-layout-read" },
      permission,
    ),
  ).toEqual({ state: "unavailable" });
  expect(
    await service(
      "member",
      token,
      { action: "dashboard-layout-read" },
      { ...permission, stillSignedIn: async () => false },
    ),
  ).toEqual({ state: "unavailable" });
  expect(run.mock.calls.length).toBe(callCount);
  const changed = widgets.map((w, i) => ({ ...w, visible: i !== 0 })),
    request = {
      action: "dashboard-layout-save",
      expectedVersion: 0,
      widgets: changed,
    };
  const saved = {
    state: "saved",
    layout: { widgets: changed, version: 1, updatedAtMs: 1000 },
  };
  run.mockResolvedValueOnce(saved);
  expect(await service("member", token, request, permission)).toEqual(saved);
  expect(run).toHaveBeenLastCalledWith(
    "member",
    "save",
    { expectedVersion: 0, widgets: changed },
    expect.any(Uint8Array),
  );
  run.mockResolvedValueOnce({ state: "conflict" });
  expect(await service("member", token, request, permission)).toEqual({
    state: "conflict",
  });
  run.mockResolvedValueOnce({
    ...saved,
    layout: { ...saved.layout, version: 2 },
  });
  expect(await service("member", token, request, permission)).toEqual({
    state: "unavailable",
  });
  run.mockResolvedValueOnce({ ...saved, layout: { ...saved.layout, widgets } });
  expect(await service("member", token, request, permission)).toEqual({
    state: "unavailable",
  });
  run.mockResolvedValueOnce({
    state: "saved",
    layout: { widgets, version: 2, updatedAtMs: 1001 },
  });
  expect(
    await service(
      "member",
      token,
      { action: "dashboard-layout-reset", expectedVersion: 1 },
      permission,
    ),
  ).toMatchObject({ state: "saved", layout: { version: 2, widgets } });
  let count = 0;
  run.mockResolvedValueOnce({ state: "visible", layout: original });
  expect(
    await service(
      "member",
      token,
      { action: "dashboard-layout-read" },
      { ...permission, stillSignedIn: async () => ++count === 1 },
    ),
  ).toEqual({ state: "unavailable" });
});
