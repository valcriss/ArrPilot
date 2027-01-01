import { customPreferenceReadArgs } from "./custom-web-action-policy.js";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import { createPrivateRead } from "./private-arr-draft-inspection.js";

import {
  createVerifiedArrStatus,
  createVerifiedPrivateWebCatalogue,
  createVerifiedRadarrStreamProbe,
} from "./verified-arr-status.js";

const source = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
const id = z.uuidv4();
const text = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .refine((v) => v === v.trim() && !/[\p{Cc}\p{Cf}]/u.test(v));
const kind = z.literal(["favorites", "watch-later", "custom"]);
const version = z.int().min(1).max(2147483647);
const page = z.int().min(1).max(1000);
const reference = z.strictObject({
  kind: z.literal(["film", "series"]),
  canonicalId: z.int().min(1).max(2147483647),
});
const edit = { listId: id, expectedVersion: version.max(2147483646) };
export const libraryListReadInput = z.strictObject({
  source,
  operation: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("list"), page }),
    z.strictObject({ action: z.literal("read"), listId: id, page }),
  ]),
});
export const libraryListWriteInput = z.strictObject({
  source,
  confirmedByUser: z.literal(true),
  operation: z.discriminatedUnion("action", [
    z.strictObject({ action: z.literal("create"), name: text(100), kind }),
    z.strictObject({ action: z.literal("rename"), ...edit, name: text(100) }),
    z.strictObject({ action: z.literal("delete"), ...edit }),
    z.strictObject({
      action: z.literal("add-item"),
      ...edit,
      reference,
      title: text(160).nullable(),
    }),
    z.strictObject({ action: z.literal("remove-item"), ...edit, reference }),
    z.strictObject({
      action: z.literal("move-item"),
      ...edit,
      reference,
      position: z.int().min(1).max(1000),
    }),
    z.strictObject({
      action: z.literal("share"),
      ...edit,
      recipientId: text(128),
    }),
    z.strictObject({
      action: z.literal("unshare"),
      ...edit,
      recipientId: text(128),
    }),
  ]),
});
export const libraryListPresenceInput = z.strictObject({
  source,
  listId: id,
  page,
});
export const libraryListPresenceOutput = z
  .strictObject({
    source,
    listId: id,
    page,
    version,
    observedAt: z.iso.datetime(),
    kind: z.literal(["radarr", "sonarr"]),
    basis: z.literal("single-approved-source-catalogue-not-file-proof"),
    rows: z
      .array(
        reference.extend({
          position: z.int().min(1).max(1000),
          state: z.literal([
            "registered",
            "not-registered-in-observed-source",
            "unknown",
            "other-kind",
          ]),
        }),
      )
      .max(20),
  })
  .refine((v) =>
    v.rows.every(
      (r, i) =>
        r.position === (v.page - 1) * 20 + i + 1 &&
        ((r.kind === "film") !== (v.kind === "radarr")
          ? r.state === "other-kind"
          : r.state !== "other-kind"),
    ),
  );
export function matchesListPresence(
  v: z.infer<typeof libraryListPresenceOutput>,
  q: z.infer<typeof libraryListPresenceInput>,
) {
  return v.source === q.source && v.listId === q.listId && v.page === q.page;
}
export function projectListPresence(
  items: { kind: "film" | "series"; canonicalId: number; position: number }[],
  kind: "radarr" | "sonarr",
  catalogue: unknown[],
) {
  const ids = catalogue.map((v) =>
    v && typeof v === "object" && "canonicalId" in v
      ? v.canonicalId
      : undefined,
  );
  const known = new Set(
    ids.filter(
      (v): v is number =>
        typeof v === "number" &&
        Number.isSafeInteger(v) &&
        v > 0 &&
        v <= 2147483647,
    ),
  );
  const unknown = ids.some((v) => typeof v !== "number" || !known.has(v));
  return items.map(({ kind: referenceKind, canonicalId, position }) => ({
    kind: referenceKind,
    canonicalId,
    position,
    state:
      (referenceKind === "film") !== (kind === "radarr")
        ? ("other-kind" as const)
        : known.has(canonicalId)
          ? ("registered" as const)
          : unknown
            ? ("unknown" as const)
            : ("not-registered-in-observed-source" as const),
  }));
}
const summary = z
  .strictObject({
    id,
    name: text(100),
    kind,
    version,
    createdAtMs: z.int().positive(),
    updatedAtMs: z.int().positive(),
    owned: z.boolean(),
    canEdit: z.boolean(),
    itemCount: z.int().min(0).max(1000),
    shared: z.boolean(),
  })
  .refine((v) => v.updatedAtMs >= v.createdAtMs && (!v.canEdit || v.owned));
const item = reference.extend({
  title: text(160).nullable(),
  position: z.int().min(1).max(1000),
  addedAtMs: z.int().positive(),
});
const pagination = {
  page,
  total: z.int().min(0).max(20000),
  nextPage: page.nullable(),
};
export const libraryListOutput = z.union([
  z.strictObject({
    state: z.literal("listed"),
    ...pagination,
    lists: z.array(summary).max(20),
    canCreate: z.boolean(),
  }),
  z.strictObject({
    state: z.literal("visible"),
    ...pagination,
    list: summary,
    items: z.array(item).max(20),
    recipients: z.array(text(128)).max(20),
  }),
  z.strictObject({ state: z.literal("saved"), list: summary }),
  z.strictObject({ state: z.literal("deleted"), listId: id }),
  z.strictObject({
    state: z.literal(["not-visible", "invalid", "unavailable", "conflict"]),
  }),
]);
type Output = z.infer<typeof libraryListOutput>;
type Query =
  z.infer<typeof libraryListReadInput> | z.infer<typeof libraryListWriteInput>;
function correctPage(
  value: { page: number; total: number; nextPage: number | null },
  length: number,
  requested: number,
) {
  return (
    value.page === requested &&
    length === Math.max(0, Math.min(20, value.total - (value.page - 1) * 20)) &&
    value.nextPage === (value.page * 20 < value.total ? value.page + 1 : null)
  );
}
export function matchesLibraryList(value: Output, input: Query) {
  const q = input.operation;
  if (value.state === "listed")
    return (
      q.action === "list" &&
      correctPage(value, value.lists.length, q.page) &&
      new Set(value.lists.map((l) => l.id)).size === value.lists.length
    );
  if (value.state === "visible")
    return (
      q.action === "read" &&
      value.list.id === q.listId &&
      value.list.itemCount === value.total &&
      correctPage(value, value.items.length, q.page) &&
      value.items.every(
        (v, i) => v.position === (value.page - 1) * 20 + i + 1,
      ) &&
      (value.list.owned || value.recipients.length === 0) &&
      new Set(value.recipients).size === value.recipients.length
    );
  if (value.state === "saved")
    return (
      value.list.owned &&
      value.list.canEdit &&
      (q.action === "create"
        ? value.list.version === 1 &&
          value.list.name === q.name &&
          value.list.kind === q.kind
        : "expectedVersion" in q &&
          q.action !== "delete" &&
          value.list.id === q.listId &&
          value.list.version === q.expectedVersion + 1 &&
          (q.action !== "rename" || q.name === value.list.name))
    );
  if (value.state === "deleted")
    return q.action === "delete" && value.listId === q.listId;
  return true;
}
type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "runLibraryPersonalList"
>;
type ReadOptions = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
type WriteGuard = (
  actor: string,
  source: string,
  revision: string,
) => Uint8Array | null;
const unavailable = { state: "unavailable" } as const;
let listPresenceActive = false;
export function createPrivateLibraryLists(
  options: ReadOptions & { store: ReadOptions["store"] & Store },
) {
  const withActive = createPrivateRead(options);
  return {
    async read(
      actor: string,
      input: unknown,
      permission: Permission,
    ): Promise<Output> {
      const q = libraryListReadInput.safeParse(input);
      if (!q.success) return unavailable;
      const { action, ...params } = q.data.operation;
      const observed = await withActive(
        actor,
        q.data.source,
        permission,
        async (_read, _target, permit, revision) =>
          (await permit.canContinue())
            ? options.store.runLibraryPersonalList(
                actor,
                action,
                {
                  ...params,
                  source: q.data.source,
                  revision,
                },
                ...customPreferenceReadArgs(permission.customRead),
              )
            : null,
      );
      if (
        observed.state !== "available" ||
        permission.signal.aborted ||
        !(await permission.stillSignedIn())
      )
        return unavailable;
      const result = libraryListOutput.safeParse(observed.value);
      return result.success && matchesLibraryList(result.data, q.data)
        ? result.data
        : unavailable;
    },
    async presence(actor: string, input: unknown, permission: Permission) {
      const q = libraryListPresenceInput.safeParse(input);
      if (!q.success || permission.signal.aborted || listPresenceActive)
        return null;
      listPresenceActive = true;
      try {
        const result = await withActive(
          actor,
          q.data.source,
          permission,
          async (read, target, permit, revision) => {
            const args = {
              source: q.data.source,
              revision,
              listId: q.data.listId,
              page: q.data.page,
            };
            const before = await options.store.runLibraryPersonalList(
              actor,
              "read",
              args,
              ...customPreferenceReadArgs(permission.customRead),
            );
            const query = {
              source: q.data.source,
              operation: {
                action: "read" as const,
                listId: q.data.listId,
                page: q.data.page,
              },
            };
            const checked = libraryListOutput.safeParse(before);
            if (
              !checked.success ||
              checked.data.state !== "visible" ||
              !matchesLibraryList(checked.data, query) ||
              !(await permit.canContinue())
            )
              return null;
            const status = await createVerifiedArrStatus(read)(target, permit);
            if (status.state !== "reachable" || !(await permit.canContinue()))
              return null;
            const stream =
              target.kind === "Radarr"
                ? await createVerifiedRadarrStreamProbe(read, true)(
                    target,
                    permit,
                  )
                : null;
            const catalogue =
              target.kind === "Radarr"
                ? stream?.state === "movies-streamed"
                  ? {
                      kind: "radarr" as const,
                      library: { movies: stream.movies },
                    }
                  : null
                : await createVerifiedPrivateWebCatalogue(read, true)(
                    target,
                    permit,
                  );
            if (
              !catalogue ||
              !("kind" in catalogue) ||
              !(await permit.canContinue())
            )
              return null;
            const after = libraryListOutput.safeParse(
              await options.store.runLibraryPersonalList(
                actor,
                "read",
                args,
                ...customPreferenceReadArgs(permission.customRead),
              ),
            );
            if (
              !after.success ||
              after.data.state !== "visible" ||
              !matchesLibraryList(after.data, query) ||
              after.data.list.version !== checked.data.list.version ||
              JSON.stringify(after.data.items) !==
                JSON.stringify(checked.data.items) ||
              !(await permit.canContinue())
            )
              return null;
            const out = libraryListPresenceOutput.safeParse({
              ...q.data,
              version: checked.data.list.version,
              observedAt: new Date().toISOString(),
              kind: catalogue.kind,
              basis: "single-approved-source-catalogue-not-file-proof",
              rows: projectListPresence(
                checked.data.items,
                catalogue.kind,
                catalogue.kind === "radarr"
                  ? catalogue.library.movies
                  : catalogue.library.series,
              ),
            });
            return out.success ? out.data : null;
          },
        );
        return result.state === "available" &&
          result.value !== null &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn()) &&
          matchesListPresence(result.value, q.data)
          ? result.value
          : null;
      } finally {
        listPresenceActive = false;
      }
    },
    async save(
      actor: string,
      input: unknown,
      permission: Permission,
      sessionToken?: string,
      guard?: WriteGuard,
    ): Promise<Output> {
      const q = libraryListWriteInput.safeParse(input);
      if (!q.success) return unavailable;
      const digest = sessionToken ? readWebSessionDigest(sessionToken) : null;
      if (!digest && !guard) return unavailable;
      try {
        const observed = await withActive(
          actor,
          q.data.source,
          permission,
          async (_read, _target, permit, revision) =>
            (await permit.canContinue()) ? { revision } : null,
        );
        if (
          observed.state !== "available" ||
          permission.signal.aborted ||
          !(await permission.stillSignedIn())
        )
          return unavailable;
        const { action, ...params } = q.data.operation;
        const result = libraryListOutput.safeParse(
          await options.store.runLibraryPersonalList(
            actor,
            action,
            {
              ...params,
              source: q.data.source,
              revision: observed.value.revision,
            },
            digest ?? undefined,
            guard,
            ...(permission.customRead
              ? ([permission.customRead] as const)
              : []),
          ),
        );
        return result.success && matchesLibraryList(result.data, q.data)
          ? result.data
          : unavailable;
      } finally {
        digest?.fill(0);
      }
    },
  };
}
