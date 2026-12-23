import { expect, test, vi } from "vitest";
import { createWebSessionToken } from "@arrpilot/security";
import {
  createCommandMigrationReview,
  readCommandGateInput,
  prepareCommandGateInput,
  confirmCommandGateInput,
} from "./command-migration-review.js";
import type { CommandMigrationReview } from "@arrpilot/database";
function fixture() {
  let status: CommandMigrationReview = {
    state: "migration-review",
    canConfirmEmptyMigration: true,
    reviewedAt: null,
  };
  const read = vi.fn(async () => status as CommandMigrationReview | null);
  const confirm = vi.fn(async () => {
    status = {
      state: "migration-reviewed",
      canConfirmEmptyMigration: false,
      reviewedAt: new Date().toISOString(),
    };
    return true;
  });
  let now = 0;
  const run = createCommandMigrationReview(
    {
      readCommandMigrationReview: read,
      confirmEmptyCommandMigrationReview: confirm,
    },
    () => now,
  );
  const signedIn = vi.fn(async () => true);
  const permission = {
    signal: new AbortController().signal,
    stillSignedIn: signedIn,
  };
  const token = createWebSessionToken().token,
    other = createWebSessionToken().token;
  return {
    run,
    read,
    confirm,
    permission,
    token,
    other,
    signedIn,
    setState: (s: CommandMigrationReview) => {
      status = s;
    },
    advance: (ms: number) => {
      now += ms;
    },
  };
}
test("a local administrator must explicitly prepare and confirm a one-use, session-bound empty migration review", async () => {
  const f = fixture(),
    call = (
      input: Parameters<typeof f.run>[3],
      scope = "local-a",
      token = f.token,
    ) => f.run("admin", token, scope, input, f.permission);
  expect(
    await call(readCommandGateInput.parse({ action: "command-gate" })),
  ).toMatchObject({
    state: "command-gate",
    review: { canConfirmEmptyMigration: true },
  });
  expect(f.confirm).not.toHaveBeenCalled();
  const p = await call(
    prepareCommandGateInput.parse({ action: "command-gate-prepare" }),
  );
  expect(p.state).toBe("command-gate-preview");
  if (p.state !== "command-gate-preview") throw Error("fixture");
  const input = confirmCommandGateInput.parse({
    action: "command-gate-confirm",
    proof: p.proof,
  });
  expect(await call(input, "local-b")).toEqual({ state: "stale" });
  expect(await call(input, "local-a", f.other)).toEqual({ state: "stale" });
  expect(f.confirm).not.toHaveBeenCalled();
  expect(await call(input)).toMatchObject({
    state: "command-gate-reviewed",
    review: { state: "migration-reviewed" },
  });
  expect(f.confirm).toHaveBeenCalledOnce();
  expect(await call(input)).toEqual({ state: "stale" });
  expect(f.confirm).toHaveBeenCalledOnce();
});
test("restored, historical, expired and revoked reviews are never confirmed", async () => {
  const f = fixture(),
    call = (input: Parameters<typeof f.run>[3]) =>
      f.run("admin", f.token, "local", input, f.permission);
  for (const state of ["fresh", "restored", "migration-review"] as const) {
    f.setState({ state, canConfirmEmptyMigration: false, reviewedAt: null });
    expect(await call({ action: "command-gate-prepare" })).toEqual({
      state: "stale",
    });
  }
  f.setState({
    state: "migration-review",
    canConfirmEmptyMigration: true,
    reviewedAt: null,
  });
  const p = await call({ action: "command-gate-prepare" });
  if (p.state !== "command-gate-preview") throw Error("fixture");
  f.advance(p.expiresInMs);
  expect(
    await call({ action: "command-gate-confirm", proof: p.proof }),
  ).toEqual({ state: "stale" });
  const another = await call({ action: "command-gate-prepare" });
  if (another.state !== "command-gate-preview") throw Error("fixture");
  f.signedIn.mockResolvedValue(false);
  expect(
    await call({ action: "command-gate-confirm", proof: another.proof }),
  ).toEqual({ state: "denied" });
  expect(f.confirm).not.toHaveBeenCalled();
});
