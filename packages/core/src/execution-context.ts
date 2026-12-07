export type InteractiveSource = "web" | "mcp" | "cli";

type ContextMetadata = Readonly<{
  requestId: string;
  correlationId: string;
}>;

export type AnonymousExecutionContext = ContextMetadata &
  Readonly<{
    source: InteractiveSource;
    actor: Readonly<{ kind: "anonymous" }>;
  }>;

type ResolvedActor =
  | Readonly<{ kind: "user"; userId: string }>
  | Readonly<{ kind: "system"; onBehalfOfUserId?: string }>;

export type ExecutionContext =
  | AnonymousExecutionContext
  | (ContextMetadata &
      Readonly<{
        source: InteractiveSource | "scheduler";
        actor: ResolvedActor;
        clientId?: string;
        locale?: string;
        timezone?: string;
      }>);

/** Creates an entry-point context without inferring identity or authorization. */
export function createAnonymousExecutionContext(
  source: InteractiveSource,
  requestId: string,
): AnonymousExecutionContext {
  return Object.freeze({
    requestId,
    correlationId: requestId,
    source,
    actor: Object.freeze({ kind: "anonymous" }),
  });
}
