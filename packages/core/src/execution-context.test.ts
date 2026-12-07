import { describe, expect, it, expectTypeOf } from "vitest";
import {
  createAnonymousExecutionContext,
  type ExecutionContext,
  type InteractiveSource,
} from "./index.js";

describe("portable execution context", () => {
  it.each<InteractiveSource>(["web", "mcp", "cli"])(
    "supports anonymous %s entry points without an actor identity",
    (source) => {
      const context = createAnonymousExecutionContext(
        source,
        "fixture-request",
      );
      expectTypeOf(context).toExtend<ExecutionContext>();
      expect(context).toEqual({
        actor: { kind: "anonymous" },
        source,
        requestId: "fixture-request",
        correlationId: "fixture-request",
      });
      expect(Object.isFrozen(context)).toBe(true);
      expect(Object.isFrozen(context.actor)).toBe(true);
    },
  );
});
