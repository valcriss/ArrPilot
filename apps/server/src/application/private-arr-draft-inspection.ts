import type { acquireStartupDatabase } from "@arrpilot/database";
import type { z } from "zod";
import {
  assessFixtureRegistration,
  type fixtureCandidateIdentity,
} from "./fixture-addition-registration.js";
import type { fixtureTitleSearchInput } from "./fixture-title-discovery-preview.js";
import type { createSecretEnvelope } from "@arrpilot/security";
import type { parsePrivateArrApproval } from "../infrastructure/private-arr-approval-file.js";
import { createLocalVerifiedArrChannel } from "../network/local-verified-arr-channel.js";
import {
  createVerifiedArrFixtureCatalogue,
  createVerifiedArrFixtureReferences,
  createVerifiedArrFixtureRegistration,
  createVerifiedArrFixturePresence,
  createVerifiedArrStatus,
  createVerifiedPrivateCatalogueRows,
} from "./verified-arr-status.js";

type Store = Pick<
  Extract<
    Awaited<ReturnType<typeof acquireStartupDatabase>>,
    { status: "verified" }
  >,
  "readPrivateArrDraftBinding" | "readApprovedArrDraftKey"
>;

type Permission = Readonly<{
  signal: AbortSignal;
  stillSignedIn: () => Promise<boolean>;
}>;

type PrivateReadOptions = {
  approval: ReturnType<typeof parsePrivateArrApproval>;
  store: Store;
  openEnvelope: ReturnType<typeof createSecretEnvelope>["open"];
  connect?: ReturnType<typeof createLocalVerifiedArrChannel>;
};

type ReadOptions = Parameters<typeof createVerifiedArrStatus>[0];
type ReadInput = Parameters<ReturnType<typeof createVerifiedArrStatus>>[0];
type ReadAdmission = NonNullable<
  Parameters<ReturnType<typeof createVerifiedArrStatus>>[1]
>;

/** Keep each group of observations on one exact stored draft revision. */
function createPrivateRead({
  approval,
  store,
  openEnvelope,
  connect = createLocalVerifiedArrChannel(),
}: PrivateReadOptions) {
  return async <T>(
    actor: string,
    draftId: string,
    permission: Permission,
    observe: (
      options: ReadOptions,
      input: ReadInput,
      permit: ReadAdmission,
      revision: string,
    ) => Promise<T | null>,
  ) => {
    const selected = approval.find(draftId);
    if (selected === null) return { state: "not-approved" } as const;
    const signal = AbortSignal.any([
      permission.signal,
      AbortSignal.timeout(6000),
    ]);
    const digest = Buffer.from(selected.keySha256, "hex");
    try {
      const binding = () =>
        store.readPrivateArrDraftBinding(
          actor,
          draftId,
          selected.baseUrl,
          digest,
          openEnvelope,
        );
      const snapshot = await binding();
      if (snapshot === null) return { state: "draft-changed" } as const;
      const permit = {
        signal,
        async canContinue() {
          return (
            !signal.aborted &&
            (await permission.stillSignedIn()) &&
            (await binding())?.revision === snapshot.revision &&
            !signal.aborted
          );
        },
      };
      if (!(await permit.canContinue()))
        return { state: "draft-changed" } as const;
      const options = {
        admit: approval.admit,
        connect,
        readKey: (id: string, readSignal: AbortSignal) =>
          id !== draftId || readSignal.aborted
            ? Promise.resolve(null)
            : store.readApprovedArrDraftKey(
                actor,
                draftId,
                selected.baseUrl,
                digest,
                openEnvelope,
                snapshot.revision,
              ),
      };
      const input = {
        kind:
          snapshot.kind === "sonarr"
            ? ("Sonarr" as const)
            : ("Radarr" as const),
        instanceId: draftId,
        storedBaseUrl: snapshot.baseUrl,
        addresses: [selected.address],
      };
      const value = await observe(options, input, permit, snapshot.revision);
      if (!(await permit.canContinue()))
        return { state: "draft-changed" } as const;
      return value === null
        ? ({ state: "unavailable" } as const)
        : ({ state: "available", value } as const);
    } catch {
      return { state: "unavailable" } as const;
    } finally {
      digest.fill(0);
    }
  };
}

/** Read-only, live inspection of an exact approved and still-disabled draft. */
export function createPrivateArrDraftInspection(
  options: PrivateReadOptions,
  contract: "fixture" | "private-web" = "fixture",
) {
  const withDraft = createPrivateRead(options);
  return async (actor: string, draftId: string, permission: Permission) => {
    const result = await withDraft(
      actor,
      draftId,
      permission,
      async (read, input, permit) => {
        const status = await createVerifiedArrStatus(read)(input, permit);
        if (status.state !== "reachable") return null;
        const catalogue = await createVerifiedArrFixtureCatalogue(
          read,
          contract,
        )(input, permit);
        return catalogue === null
          ? null
          : { version: status.version, ...catalogue };
      },
    );
    return result.state === "available"
      ? { state: result.state, ...result.value }
      : result;
  };
}

/** Preview-only observations: the same authority, key revision and current
 * permission guard protect all endpoints, with no external writes. */
export function createPrivateArrDraftAdditionEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return async (
    actor: string,
    source: string,
    kind: "sonarr" | "radarr",
    permission: Permission,
    includeRegistration = false,
  ) => {
    return withDraft(actor, source, permission, async (read, input, permit) => {
      if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind) return null;
      const references = await createVerifiedArrFixtureReferences(read)(
        input,
        permit,
      );
      if (references === null) return null;
      const rows = includeRegistration
        ? await createVerifiedArrFixtureRegistration(read)(input, permit)
        : null;
      return {
        references: { source, kind, ...references },
        registration: rows === null ? null : { source, kind, rows },
      };
    });
  };
}

export function createPrivateArrDraftCatalogueEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (
    actor: string,
    source: string,
    kind: "sonarr" | "radarr",
    permission: Permission,
    includeReferences = false,
  ) =>
    withDraft(actor, source, permission, async (read, input, permit) => {
      if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind) return null;
      const rows = await createVerifiedPrivateCatalogueRows(read)(
        input,
        permit,
      );
      if (rows === null) return null;
      const references = includeReferences
        ? await createVerifiedArrFixtureReferences(read)(input, permit)
        : null;
      return {
        rows,
        references:
          references === null ? null : { source, kind, ...references },
      };
    });
}

/** Publish no observation without the exact approved target revision. */
export function createPrivateArrDraftPresenceEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (
    actor: string,
    target: z.infer<typeof fixtureCandidateIdentity>,
    permission: Permission,
  ) =>
    withDraft(
      actor,
      target.source,
      permission,
      async (read, input, permit, revision) => {
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== target.kind)
          return null;
        const presence = await createVerifiedArrFixturePresence(read, target)(
          input,
          permit,
        );
        return {
          revision,
          presence: presence ?? { state: "unavailable" as const },
        };
      },
    );
}
/** Isolated Radarr registration snapshot shared by all collection members. */
export function createPrivateArrDraftMovieCollectionEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (actor: string, target: string, permission: Permission) =>
    withDraft(
      actor,
      target,
      permission,
      async (read, input, permit, revision) => {
        if (input.kind !== "Radarr") return null;
        const rows = await createVerifiedArrFixtureRegistration(read)(
          input,
          permit,
        );
        return { revision, rows };
      },
    );
}
export function createPrivateArrDraftMovieCollectionReferences(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (actor: string, target: string, permission: Permission) =>
    withDraft(
      actor,
      target,
      permission,
      async (read, input, permit, revision) => {
        if (input.kind !== "Radarr") return null;
        const refs = await createVerifiedArrFixtureReferences(read)(
          input,
          permit,
        );
        return {
          revision,
          references:
            refs === null
              ? null
              : { source: target, kind: "radarr" as const, ...refs },
        };
      },
    );
}
/** Capture registration, profiles and folders under one selected revision.
 * A duplicate or missing catalogue never triggers a settings read. */
export function createPrivateArrDraftDestinationEvidence(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return (
    actor: string,
    target: z.infer<typeof fixtureCandidateIdentity>,
    permission: Permission,
  ) =>
    withDraft(
      actor,
      target.source,
      permission,
      async (read, input, permit, revision) => {
        const { source, kind } = target;
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind)
          return null;
        const rows = await createVerifiedArrFixtureRegistration(read)(
          input,
          permit,
        );
        const registration = rows === null ? null : { source, kind, rows };
        const seen =
          registration && assessFixtureRegistration(target, registration);
        const refs =
          seen?.state === "not-observed" && (await permit.canContinue())
            ? await createVerifiedArrFixtureReferences(read)(input, permit)
            : null;
        return {
          revision,
          registration,
          references: refs === null ? null : { source, kind, ...refs },
        };
      },
    );
}
/** Injectable observation for a disposable recipe only. The lookup payload
 * comes from this recipe, never from the approved instance or its credentials.
 * Registration and references remain bound to the same draft revision. */
export type DisposableTitleLookup = (
  request: z.infer<typeof fixtureTitleSearchInput>,
  signal: AbortSignal,
) => Promise<unknown>;

export function createPrivateArrDraftTitleDiscoveryEvidence(
  options: PrivateReadOptions,
  fixtureLookup: DisposableTitleLookup,
) {
  const withDraft = createPrivateRead(options);
  return async (
    actor: string,
    request: z.infer<typeof fixtureTitleSearchInput>,
    permission: Permission,
    preview: boolean,
  ) => {
    const { source, kind } = request;
    const evidence = await withDraft(
      actor,
      source,
      permission,
      async (read, input, permit) => {
        if ((input.kind === "Sonarr" ? "sonarr" : "radarr") !== kind)
          return null;
        const lookup = await fixtureLookup(request, permit.signal);
        if (!preview || !(await permit.canContinue()))
          return { lookup, references: null, registration: null };
        const references = await createVerifiedArrFixtureReferences(read)(
          input,
          permit,
        );
        if (references === null)
          return { lookup, references: null, registration: null };
        const rows = await createVerifiedArrFixtureRegistration(read)(
          input,
          permit,
        );
        return {
          lookup,
          references: { source, kind, ...references },
          registration: rows === null ? null : { source, kind, rows },
        };
      },
    );
    if (evidence.state === "available")
      return { state: "available" as const, ...evidence.value };
    return evidence.state === "unavailable"
      ? { state: "unavailable" as const }
      : { state: "hidden" as const };
  };
}

/** Reads only the exact authorized revision; never contacts an Arr service. */
export function createPrivateArrDraftTitleRevision(
  options: PrivateReadOptions,
) {
  const withDraft = createPrivateRead(options);
  return async (
    actor: string,
    source: string,
    kind: "sonarr" | "radarr",
    permission: Permission,
  ) => {
    const snapshot = await withDraft(
      actor,
      source,
      permission,
      async (_read, input, _permit, revision) =>
        (input.kind === "Sonarr" ? "sonarr" : "radarr") === kind
          ? revision
          : null,
    );
    return snapshot.state === "available" ? snapshot.value : null;
  };
}

export function createPrivateArrDraftTitleVisibility(
  options: PrivateReadOptions,
) {
  const revision = createPrivateArrDraftTitleRevision(options);
  return async (...input: Parameters<typeof revision>) => {
    const exact = await revision(...input);
    return exact === null
      ? null
      : async () => (await revision(...input)) === exact;
  };
}
