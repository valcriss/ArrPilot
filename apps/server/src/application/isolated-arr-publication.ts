import { fixtureRegistrationRows } from "./fixture-addition-registration.js";
import type { z } from "zod";
import {
  fixtureReferencesSchema,
  type FixtureReferences,
  type FixtureSourceReferences,
} from "./arr-default-references.js";
import { randomUUID } from "node:crypto";
import {
  demoSourceIdPattern,
  readDemoLibraryResult,
  type DemoLibraryResult,
} from "@arrpilot/core";

export type IsolatedArrPublicationRecord = Readonly<{
  generation: string;
  entry: Readonly<{ binding: string; viewerAllowed: boolean }> | null;
}>;

export type IsolatedArrPublicationStore = Readonly<{
  read: () =>
    IsolatedArrPublicationRecord | Promise<IsolatedArrPublicationRecord>;
  replace: (
    expectedGeneration: string,
    next: IsolatedArrPublicationRecord,
  ) => boolean | Promise<boolean>;
}>;

type Permit = Readonly<{
  signal: AbortSignal;
  canContinue: () => Promise<boolean>;
}>;

const unavailable = { state: "unavailable" } as const;
const forbidden = { state: "forbidden" } as const;
const stale = { state: "stale" } as const;
const hidden = (): DemoLibraryResult => ({ sources: [] });
const bindingPattern = /^[a-f0-9]{64}$/u;

/**
 * An isolated presentation grant, not activation of an Arr instance. The
 * runner fixes one test source and two disposable principals; this changes
 * only the opt-in fixture store, never Arr or ArrPilot's normal grants.
 */
export function createIsolatedArrPublication({
  owner,
  viewer,
  sourceId,
  kind,
  store,
  canAdminister,
  canObserve,
  readBinding,
  readValidatedBinding,
  readFixture,
  readFixtureReferences,
  readFixtureRegistration,
}: {
  owner: string;
  viewer: string;
  sourceId: string;
  kind: "sonarr" | "radarr";
  store: IsolatedArrPublicationStore;
  canAdminister: (actor: string) => Promise<boolean>;
  canObserve: (actor: string) => Promise<boolean>;
  readBinding: () => Promise<string | null>;
  readValidatedBinding: () => Promise<string | null>;
  readFixture: (permit: Permit) => Promise<DemoLibraryResult | null>;
  readFixtureReferences?: (permit: Permit) => Promise<FixtureReferences | null>;
  readFixtureRegistration?: (
    permit: Permit,
  ) => Promise<z.infer<typeof fixtureRegistrationRows> | null>;
}) {
  if (
    !owner ||
    !viewer ||
    owner === viewer ||
    !demoSourceIdPattern.test(sourceId) ||
    (kind !== "sonarr" && kind !== "radarr")
  )
    throw new Error("Invalid isolated publication configuration");

  const mayManage = (actor: string) =>
    actor === owner ? canAdminister(actor) : Promise.resolve(false);

  function status(record: IsolatedArrPublicationRecord) {
    return {
      state: "available",
      generation: record.generation,
      published: record.entry !== null,
      viewerAllowed: record.entry?.viewerAllowed ?? false,
    } as const;
  }

  async function preparePublishedRead(subject: string, signal: AbortSignal) {
    if (subject !== owner && subject !== viewer) return null;
    const original = await store.read();
    if (original.entry === null) return null;
    const { binding, viewerAllowed } = original.entry;
    if (subject === viewer && !viewerAllowed) return null;
    const stillAllowed = async () => {
      const allowed =
        subject === owner
          ? await mayManage(subject)
          : await canObserve(subject);
      if (!allowed || (await readBinding()) !== binding) return false;
      const current = await store.read();
      return current.generation === original.generation;
    };
    const canContinue = async () =>
      !signal.aborted && (await stillAllowed()) && !signal.aborted;
    return (await stillAllowed())
      ? { signal, canContinue, stillAllowed }
      : null;
  }

  return {
    async inspect(actor: string) {
      try {
        if (!(await mayManage(actor))) return forbidden;
        const record = await store.read();
        if (!(await mayManage(actor))) return forbidden;
        return status(record);
      } catch {
        return unavailable;
      }
    },
    async change(
      actor: string,
      action: "publish" | "grant" | "revoke" | "withdraw",
      expectedGeneration: string,
    ) {
      try {
        if (!(await mayManage(actor))) return forbidden;
        const current = await store.read();
        if (current.generation !== expectedGeneration) return stale;
        let entry: IsolatedArrPublicationRecord["entry"];
        switch (action) {
          case "publish": {
            if (current.entry !== null) return stale;
            const binding = await readValidatedBinding();
            if (
              binding === null ||
              !bindingPattern.test(binding) ||
              (await readBinding()) !== binding
            )
              return { state: "validation-required" } as const;
            entry = { binding, viewerAllowed: false };
            break;
          }
          case "grant":
          case "revoke": {
            const grant = action === "grant";
            if (current.entry === null || current.entry.viewerAllowed === grant)
              return stale;
            if (grant && (await readBinding()) !== current.entry.binding)
              return { state: "validation-required" } as const;
            if (grant && !(await canObserve(viewer))) return forbidden;
            entry = { ...current.entry, viewerAllowed: grant };
            break;
          }
          case "withdraw":
            if (current.entry === null) return stale;
            entry = null;
            break;
          default:
            return stale;
        }
        if (!(await mayManage(actor))) return forbidden;
        const next = { generation: randomUUID(), entry };
        return (await store.replace(expectedGeneration, next))
          ? status(next)
          : stale;
      } catch {
        return unavailable;
      }
    },
    async read(subject: string): Promise<DemoLibraryResult | null> {
      const signal = AbortSignal.timeout(3000);
      try {
        const permit = await preparePublishedRead(subject, signal);
        if (!permit) return hidden();
        const observed = signal.aborted
          ? null
          : await readFixture(permit).catch(() => null);
        if (!(await permit.stillAllowed())) return hidden();
        const library = signal.aborted ? null : readDemoLibraryResult(observed);
        const exact = library?.sources.find(
          (source) => source.id === sourceId && source.kind === kind,
        );
        return {
          sources: [exact ?? { id: sourceId, kind, status: "unavailable" }],
        };
      } catch {
        return null;
      }
    },
    async canReadAdditionEvidence(subject: string) {
      if (!readFixtureRegistration || !readFixtureReferences) return false;
      const signal = AbortSignal.timeout(3000);
      try {
        return (await preparePublishedRead(subject, signal)) !== null;
      } catch {
        return false;
      }
    },
    async readAdditionEvidence(subject: string) {
      if (!readFixtureRegistration || !readFixtureReferences) return null;
      const signal = AbortSignal.timeout(3000);
      try {
        const permit = await preparePublishedRead(subject, signal);
        if (!permit || signal.aborted) return null;
        const nativeRows = await readFixtureRegistration(permit);
        if (!(await permit.canContinue())) return null;
        const nativeRefs = await readFixtureReferences(permit);
        if (!(await permit.canContinue())) return null;
        const rows = fixtureRegistrationRows.safeParse(nativeRows);
        const references = fixtureReferencesSchema.safeParse(nativeRefs);
        if (!references.success) return null;
        return {
          references: { source: sourceId, kind, ...references.data },
          registration: rows.success
            ? { source: sourceId, kind, rows: rows.data }
            : null,
        };
      } catch {
        return null;
      }
    },
    async readReferences(
      subject: string,
    ): Promise<FixtureSourceReferences | null> {
      if (!readFixtureReferences) return null;
      const signal = AbortSignal.timeout(3000);
      try {
        const permit = await preparePublishedRead(subject, signal);
        if (!permit || signal.aborted) return null;
        const observed = await readFixtureReferences(permit);
        if (!(await permit.canContinue())) return null;
        const report = fixtureReferencesSchema.safeParse(observed);
        if (!report.success) return null;
        return { source: sourceId, kind, ...report.data };
      } catch {
        return null;
      }
    },
  };
}
