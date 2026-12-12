import { demoSourceIdPattern, type DemoLibraryResult } from "@arrpilot/core";

const draftIdPattern = /^arr-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
type Kind = "sonarr" | "radarr";
type Draft = Readonly<{
  id: string;
  kind: Kind;
  baseUrl: string;
  // Private, opaque fingerprint of the stored connection configuration.
  // Never send it to the browser or to the MCP client.
  revision: string;
}>;
type Admission = Readonly<{
  signal: AbortSignal;
  canContinue: () => Promise<boolean>;
}>;
type ApprovedFixture = Readonly<{
  draftId: string;
  kind: Kind;
  sourceId: string;
  expectedBaseUrl: string;
  probe: (admission: Admission) => Promise<boolean>;
  read: (admission: Admission) => Promise<DemoLibraryResult | null>;
}>;
type Proof = Readonly<{ revision: string; expiresAt: number }>;

const invalid = { state: "not-validated" } as const;
const unavailable = { state: "unavailable" } as const;
const validityMs = 5 * 60_000;

/**
 * Binds a disabled draft to an explicitly approved disposable test source.
 * The application accepts a subject and an exact draft ID, never a network
 * destination. Stored addresses are compared but are not used to dial.
 * Validation is ephemeral: it confers no Arr grant or activation.
 */
export function createIsolatedArrDraftLibrary({
  fixture,
  readAdminDraft,
  now = Date.now,
}: {
  fixture: ApprovedFixture;
  readAdminDraft: (actor: string, draftId: string) => Promise<Draft | null>;
  now?: () => number;
}) {
  const { draftId, kind, sourceId, expectedBaseUrl, probe, read } = fixture;
  if (
    !draftIdPattern.test(draftId) ||
    !demoSourceIdPattern.test(sourceId) ||
    (kind !== "sonarr" && kind !== "radarr") ||
    !expectedBaseUrl
  )
    throw new Error("Invalid isolated Arr draft binding");
  // This harness holds one proof, for one actor and one approved draft.
  // No growth with the number of submitted identifiers or actors.
  let proof: (Proof & { actor: string }) | undefined;
  let testing = false;

  async function revisionFor(actor: string, requested: string) {
    if (requested !== draftId || typeof actor !== "string" || !actor)
      return null;
    try {
      const row = await readAdminDraft(actor, draftId);
      return row?.id === draftId &&
        row.kind === kind &&
        row.baseUrl === expectedBaseUrl &&
        /^[a-f0-9]{64}$/u.test(row.revision)
        ? row.revision
        : null;
    } catch {
      return null;
    }
  }

  async function checkProof(
    current: NonNullable<typeof proof>,
    actor: string,
    requested: string,
  ) {
    if (proof !== current || testing) return false;
    const revision = await revisionFor(actor, requested);
    const observedAt = now();
    if (proof !== current || testing) return false;
    if (
      revision !== current.revision ||
      !Number.isSafeInteger(observedAt) ||
      observedAt < current.expiresAt - validityMs ||
      observedAt >= current.expiresAt
    ) {
      proof = undefined;
      return false;
    }
    return true;
  }

  return {
    async validate(actor: string, requested: string) {
      // An unknown ID must neither start a probe nor clear another proof.
      if (requested !== draftId) return invalid;
      if (testing) return unavailable;
      testing = true;
      const signal = AbortSignal.timeout(3000);
      try {
        const revision = await revisionFor(actor, requested);
        if (revision === null) {
          if (proof?.actor === actor) proof = undefined;
          return invalid;
        }
        proof = undefined;
        const canContinue = async () =>
          !signal.aborted &&
          (await revisionFor(actor, requested)) === revision &&
          !signal.aborted;
        if (!(await canContinue()) || !(await probe({ signal, canContinue })))
          return unavailable;
        if (!(await canContinue())) return invalid;
        const observedAt = now();
        if (
          !Number.isSafeInteger(observedAt) ||
          observedAt < 0 ||
          observedAt > Number.MAX_SAFE_INTEGER - validityMs
        )
          return unavailable;
        proof = { actor, revision, expiresAt: observedAt + validityMs };
        return { state: "validated", sourceId } as const;
      } catch {
        return unavailable;
      } finally {
        testing = false;
      }
    },
    /** Private to the fixture runner, not to the Web or MCP transport. */
    async readValidatedBinding(actor: string, requested: string) {
      const current = proof;
      if (!current || current.actor !== actor || requested !== draftId)
        return null;
      try {
        return (await checkProof(current, actor, requested))
          ? current.revision
          : null;
      } catch {
        return null;
      }
    },
    async read(actor: string, requested: string) {
      const current = proof;
      if (
        current === undefined ||
        current.actor !== actor ||
        requested !== draftId
      )
        return invalid;
      const signal = AbortSignal.timeout(3000);
      const canContinue = async () =>
        !signal.aborted &&
        (await checkProof(current, actor, requested)) &&
        !signal.aborted;
      try {
        if (!(await canContinue())) return invalid;
        const result = await read({ signal, canContinue });
        if (!(await canContinue())) return invalid;
        const selected = result?.sources.find(
          (source) => source.id === sourceId && source.kind === kind,
        );
        if (selected?.status !== "available") return unavailable;
        const library: DemoLibraryResult = { sources: [selected] };
        return { state: "available", library } as const;
      } catch {
        return (await canContinue().catch(() => false)) ? unavailable : invalid;
      }
    },
  };
}
