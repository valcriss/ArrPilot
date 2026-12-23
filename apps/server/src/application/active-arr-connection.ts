import { createPrivateCommandObservation } from "./private-command-observation.js";
import { privateCommandStatusInput } from "./private-command-status.js";
import {
  commandJournalCursor,
  createPrivateCommandJournal,
} from "./private-command-journal.js";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { acquireStartupDatabase } from "@arrpilot/database";
import { readWebSessionDigest } from "@arrpilot/security";
import {
  createPrivateRead,
  createPrivateArrDraftInspection,
} from "./private-arr-draft-inspection.js";
import {
  createVerifiedArrStatus,
  createVerifiedArrFixtureReferences,
} from "./verified-arr-status.js";

type Store = Extract<
  Awaited<ReturnType<typeof acquireStartupDatabase>>,
  { status: "verified" }
>;
type Options = Parameters<typeof createPrivateRead>[0];
type Permission = Parameters<ReturnType<typeof createPrivateRead>>[2];
const draftId = z
  .string()
  .regex(/^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u);
export const activeArrInput = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("test"), draftId }),
  z.strictObject({
    action: z.literal("activate"),
    draftId,
    proof: z.string().regex(/^\d{13}\.[0-9a-f]{64}$/u),
  }),
  z.strictObject({ action: z.literal("read"), draftId }),
  z.strictObject({
    action: z.literal("command-status"),
    draftId,
    operationId: privateCommandStatusInput.shape.operationId,
  }),
  z.strictObject({
    action: z.literal("journal"),
    draftId,
    after: commandJournalCursor.optional(),
  }),
  z.strictObject({ action: z.literal("disable"), draftId }),
  z.strictObject({ action: z.literal("list") }),
]);
export function activeArrBindingStore({
  store,
  approval,
}: {
  store: Store;
  approval: Options["approval"];
}): Store {
  return {
    ...store,
    readPrivateArrDraftBinding: (actor, id, url, digest, open) => {
      const pin = typeof id === "string" ? approval.find(id) : null;
      return pin
        ? store.readActiveArrBinding(actor, id, url, pin.address, digest, open)
        : Promise.resolve(null);
    },
    readApprovedArrDraftKey: (actor, id, url, digest, open, revision) => {
      const pin = typeof id === "string" ? approval.find(id) : null;
      return pin
        ? store.readActiveArrKey(
            actor,
            id,
            url,
            pin.address,
            digest,
            open,
            revision,
          )
        : Promise.resolve(null);
    },
  };
}
/** Separate from the disabled-draft kit. Active reads always require current
 * permission and matching mounted approval, with the verified TLS channel. */
export function createActiveArrConnections(
  options: Omit<Options, "store"> & { store: Store },
) {
  const { store, approval } = options;
  const withDraft = createPrivateRead(options);
  const journal = createPrivateCommandJournal(store);
  const commandStatus = createPrivateCommandObservation(
    { ...options, store: activeArrBindingStore(options) },
    store,
  );
  const proofKey = randomBytes(32),
    ttl = 5 * 60_000;
  const proofs = new Map<
    string,
    { actor: string; scope: string; id: string }
  >();
  const clearSourceProofs = (id: string) => {
    for (const [token, value] of proofs)
      if (value.id === id) proofs.delete(token);
  };
  const activeReader = createPrivateArrDraftInspection(
    { ...options, store: activeArrBindingStore(options) },
    "private-web",
    { streamRadarr: true },
  );
  return async (
    actor: string,
    sessionToken: string,
    scope: string,
    input: z.infer<typeof activeArrInput>,
    permission: Permission,
  ) => {
    if (
      !scope ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return { state: "denied" } as const;
    if (input.action === "list") {
      const items = await store.listActiveArrSources(actor);
      if (!(await permission.stillSignedIn()) || permission.signal.aborted)
        return { state: "denied" } as const;
      return items === null
        ? ({ state: "unavailable" } as const)
        : ({
            state: "listed",
            items: items.slice(0, 100),
            truncated: items.length > 100,
          } as const);
    }
    const id = input.draftId;
    if (input.action === "read") return activeReader(actor, id, permission);
    if (input.action === "command-status")
      return (
        (await commandStatus(
          actor,
          { source: id, operationId: input.operationId },
          permission,
        )) ?? { state: "denied" as const }
      );
    if (input.action === "journal") {
      const pin = approval.find(id);
      if (!pin) return { state: "denied" } as const;
      const digest = Buffer.from(pin.keySha256, "hex");
      try {
        const binding = await store.readActiveArrBinding(
          actor,
          id,
          pin.baseUrl,
          pin.address,
          digest,
          options.openEnvelope,
        );
        if (!binding) return { state: "denied" } as const;
        const result = await journal(
          actor,
          { source: id, ...(input.after ? { after: input.after } : {}) },
          permission,
        );
        // Refuse the result if the mounted source binding changed during read.
        const current = await store.readActiveArrBinding(
          actor,
          id,
          pin.baseUrl,
          pin.address,
          digest,
          options.openEnvelope,
        );
        return result &&
          current?.revision === binding.revision &&
          !permission.signal.aborted &&
          (await permission.stillSignedIn())
          ? { ...result, state: "journal" as const }
          : ({ state: "denied" } as const);
      } finally {
        digest.fill(0);
      }
    }
    if (input.action === "disable") {
      const digest = readWebSessionDigest(sessionToken);
      if (!digest) return { state: "denied" } as const;
      try {
        if (!(await store.disableArrConnection(actor, id, digest)))
          return { state: "denied" } as const;
        clearSourceProofs(id);
        return { state: "disabled" } as const;
      } finally {
        digest.fill(0);
      }
    }
    const pin = approval.find(id);
    if (!pin) return { state: "not-approved" } as const;
    const issued =
      input.action === "test" ? Date.now() : Number(input.proof.slice(0, 13));
    const validAge = () => Date.now() >= issued && Date.now() - issued < ttl;
    if (!validAge()) return { state: "stale" } as const;
    if (input.action === "activate") {
      const recorded = proofs.get(input.proof);
      if (
        !recorded ||
        recorded.actor !== actor ||
        recorded.scope !== scope ||
        recorded.id !== id
      )
        return { state: "stale" } as const;
      proofs.delete(input.proof);
    }
    const observed = await withDraft(
      actor,
      id,
      permission,
      async (read, target, permit, revision) => {
        const status = await createVerifiedArrStatus(read)(target, permit);
        if (status.state !== "reachable") return null;
        const refs = await createVerifiedArrFixtureReferences(read)(
          target,
          permit,
        );
        if (
          !refs ||
          refs.profiles.state !== "available" ||
          refs.folders.state !== "available"
        )
          return null;
        return {
          revision,
          version: status.version,
          kind: target.kind,
          profiles: refs.profiles.rows,
          folders: refs.folders.rows,
        };
      },
    );
    if (observed.state !== "available") return observed;
    const { revision, version, kind, profiles, folders } = observed.value;
    const proof = createHmac("sha256", proofKey)
      .update(
        JSON.stringify([
          "activate-read-only-v1",
          actor,
          scope,
          id,
          revision,
          pin.address,
          version,
          profiles,
          folders,
          issued,
        ]),
      )
      .digest("hex");
    if (
      !validAge() ||
      permission.signal.aborted ||
      !(await permission.stillSignedIn())
    )
      return { state: "stale" } as const;
    if (input.action === "test") {
      const token = issued + "." + proof;
      for (const [key, value] of proofs)
        if (
          (value.actor === actor && value.scope === scope && value.id === id) ||
          Date.now() - Number(key.slice(0, 13)) >= ttl
        )
          proofs.delete(key);
      if (proofs.size >= 64) {
        const oldest = proofs.keys().next().value;
        if (oldest) proofs.delete(oldest);
      }
      proofs.set(token, { actor, scope, id });
      return {
        state: "tested",
        kind,
        version,
        profiles: profiles.length,
        folders: folders.length,
        proof: token,
      } as const;
    }
    if (
      !timingSafeEqual(Buffer.from(proof), Buffer.from(input.proof.slice(14)))
    )
      return { state: "stale" } as const;
    const digest = readWebSessionDigest(sessionToken);
    if (!digest) return { state: "denied" } as const;
    try {
      if (
        !(await store.activateArrConnection(
          actor,
          { id, revision, address: pin.address, version, testedAt: issued },
          digest,
        ))
      )
        return { state: "stale" } as const;
      clearSourceProofs(id);
      return { state: "activated", mode: "read-only" } as const;
    } finally {
      digest.fill(0);
    }
  };
}
