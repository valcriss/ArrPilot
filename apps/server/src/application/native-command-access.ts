import {
  isProductionNativeCommandAuthority,
  isProductionNativeTargetedBatchAuthority,
  isProductionNativeReleaseGroupAuthority,
  productionNativeReleaseGroupBinding,
  productionNativeReleaseGroupContext,
  type ProductionNativeReleaseGroupAuthority,
  productionNativeCommandBinding,
  productionNativeTargetedBatchBinding,
  productionNativeTargetedBatchContext,
  type ProductionNativeCommandAuthority,
  type ProductionNativeTargetedBatchAuthority,
  type acquireStartupDatabase,
  type NativeCommandOperation,
} from "@arrpilot/database";
type Lease = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
export type NativeCommandAuthority =
  | ProductionNativeCommandAuthority
  | ProductionNativeTargetedBatchAuthority
  | ProductionNativeReleaseGroupAuthority;
export type NativeCommandStore = Partial<
  Pick<
    Lease,
    | "readProductionNativeCommandBinding"
    | "readProductionNativeCommandKey"
    | "runProductionNativeCommandLedger"
    | "readProductionNativeTargetedBatchBinding"
    | "readProductionNativeTargetedBatchKey"
    | "runProductionNativeTargetedBatchLedger"
    | "readProductionNativeReleaseGroupBinding"
    | "readProductionNativeReleaseGroupKey"
    | "runProductionNativeReleaseGroupLedger"
  >
>;
type Open = Parameters<Lease["readProductionNativeCommandBinding"]>[7];
export function nativeCommandBinding(authority: unknown) {
  return isProductionNativeTargetedBatchAuthority(authority)
    ? productionNativeTargetedBatchBinding(authority)
    : isProductionNativeReleaseGroupAuthority(authority)
      ? productionNativeReleaseGroupBinding(authority)
      : productionNativeCommandBinding(authority);
}
export function nativeCommandAccess(
  store: NativeCommandStore,
  authority: unknown,
) {
  const identity = nativeCommandBinding(authority);
  if (!identity) return null;
  if (isProductionNativeTargetedBatchAuthority(authority)) {
    const context = productionNativeTargetedBatchContext(authority);
    if (!context || identity.operation !== "targeted-search") return null;
    return {
      identity,
      context,
      releaseGroupContext: null,
      hasBinding: !!store.readProductionNativeTargetedBatchBinding,
      hasKey: !!store.readProductionNativeTargetedBatchKey,
      hasLedger: !!store.runProductionNativeTargetedBatchLedger,
      binding: (
        actor: string,
        id: string,
        url: string,
        address: string,
        key: Uint8Array,
        op: NativeCommandOperation,
        open: Open,
      ) =>
        op === "targeted-search"
          ? (store.readProductionNativeTargetedBatchBinding?.(
              actor,
              id,
              url,
              address,
              key,
              authority,
              open,
            ) ?? Promise.resolve(null))
          : Promise.resolve(null),
      key: (
        actor: string,
        id: string,
        url: string,
        address: string,
        key: Uint8Array,
        op: NativeCommandOperation,
        open: Open,
        revision: string,
        activationId: string,
        epoch: string,
      ) =>
        op === "targeted-search"
          ? (store.readProductionNativeTargetedBatchKey?.(
              actor,
              id,
              url,
              address,
              key,
              authority,
              open,
              revision,
              activationId,
              epoch,
            ) ?? Promise.resolve(null))
          : Promise.resolve(null),
      ledger: (
        actor: string,
        action: Parameters<Lease["runArrCommandLedger"]>[1],
        candidate: unknown,
      ) =>
        store.runProductionNativeTargetedBatchLedger?.(
          actor,
          action,
          candidate,
          authority,
        ) ?? Promise.resolve({ state: "unavailable" } as const),
    };
  }
  if (isProductionNativeReleaseGroupAuthority(authority)) {
    const context = productionNativeReleaseGroupContext(authority);
    if (!context || identity.operation !== "release-grab") return null;
    return {
      identity,
      context: null,
      releaseGroupContext: context,
      hasBinding: !!store.readProductionNativeReleaseGroupBinding,
      hasKey: !!store.readProductionNativeReleaseGroupKey,
      hasLedger: !!store.runProductionNativeReleaseGroupLedger,
      binding: (
        actor: string,
        id: string,
        url: string,
        address: string,
        key: Uint8Array,
        op: NativeCommandOperation,
        open: Open,
      ) =>
        op === "release-grab"
          ? (store.readProductionNativeReleaseGroupBinding?.(
              actor,
              id,
              url,
              address,
              key,
              authority,
              open,
            ) ?? Promise.resolve(null))
          : Promise.resolve(null),
      key: (
        actor: string,
        id: string,
        url: string,
        address: string,
        key: Uint8Array,
        op: NativeCommandOperation,
        open: Open,
        revision: string,
        activationId: string,
        epoch: string,
      ) =>
        op === "release-grab"
          ? (store.readProductionNativeReleaseGroupKey?.(
              actor,
              id,
              url,
              address,
              key,
              authority,
              open,
              revision,
              activationId,
              epoch,
            ) ?? Promise.resolve(null))
          : Promise.resolve(null),
      ledger: (
        actor: string,
        action: Parameters<Lease["runArrCommandLedger"]>[1],
        candidate: unknown,
      ) =>
        store.runProductionNativeReleaseGroupLedger?.(
          actor,
          action,
          candidate,
          authority,
        ) ?? Promise.resolve({ state: "unavailable" } as const),
    };
  }
  if (!isProductionNativeCommandAuthority(authority)) return null;
  return {
    identity,
    context: null,
    releaseGroupContext: null,
    hasBinding: !!store.readProductionNativeCommandBinding,
    hasKey: !!store.readProductionNativeCommandKey,
    hasLedger: !!store.runProductionNativeCommandLedger,
    binding: (
      actor: string,
      id: string,
      url: string,
      address: string,
      key: Uint8Array,
      op: NativeCommandOperation,
      open: Open,
    ) =>
      store.readProductionNativeCommandBinding?.(
        actor,
        id,
        url,
        address,
        key,
        authority,
        op,
        open,
      ) ?? Promise.resolve(null),
    key: (
      actor: string,
      id: string,
      url: string,
      address: string,
      key: Uint8Array,
      op: NativeCommandOperation,
      open: Open,
      revision: string,
      activationId: string,
      epoch: string,
    ) =>
      store.readProductionNativeCommandKey?.(
        actor,
        id,
        url,
        address,
        key,
        authority,
        op,
        open,
        revision,
        activationId,
        epoch,
      ) ?? Promise.resolve(null),
    ledger: (
      actor: string,
      action: Parameters<Lease["runArrCommandLedger"]>[1],
      candidate: unknown,
    ) =>
      store.runProductionNativeCommandLedger?.(
        actor,
        action,
        candidate,
        authority,
      ) ?? Promise.resolve({ state: "unavailable" } as const),
  };
}
export function matchesNativeBatchIntent(
  context: ReturnType<typeof productionNativeTargetedBatchContext>,
  value: {
    operationId: string;
    target: import("@arrpilot/database").CommandTarget;
    batch?: import("@arrpilot/database").CommandBatchLink | undefined;
  },
) {
  if (context === null) return value.batch === undefined;
  if (
    context.stage !== "child" ||
    value.operationId !== context.childId ||
    value.batch?.reference !== context.batchRef ||
    value.batch.position !== context.position ||
    value.batch.size !== context.size
  )
    return false;
  const a = context.target,
    b = value.target;
  return a.kind === "film"
    ? b.kind === "film" && a.movieId === b.movieId && a.tmdbId === b.tmdbId
    : b.kind === "episode" &&
        a.seriesId === b.seriesId &&
        a.episodeId === b.episodeId &&
        a.seasonNumber === b.seasonNumber &&
        a.episodeNumber === b.episodeNumber;
}

export function matchesNativeReleaseGroupIntent(
  context: ReturnType<typeof productionNativeReleaseGroupContext>,
  value: {
    operationId: string;
    target: import("@arrpilot/database").CommandTarget;
    batch?: import("@arrpilot/database").CommandBatchLink | undefined;
  },
) {
  if (!context) return true;
  if (
    context.stage !== "child" ||
    value.operationId !== context.childId ||
    value.batch !== undefined
  )
    return false;
  const a = context.selection.target,
    b = value.target;
  return a.kind === "film"
    ? b.kind === "film" && a.movieId === b.movieId && a.tmdbId === b.tmdbId
    : b.kind === "episode" &&
        a.seriesId === b.seriesId &&
        a.episodeId === b.episodeId &&
        a.seasonNumber === b.seasonNumber &&
        a.episodeNumber === b.episodeNumber;
}
