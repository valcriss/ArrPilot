import { createHash } from "node:crypto";
import {
  createFilmRehearsalProof,
  fixtureFilmRecorded,
  fixtureFilmRehearsalRequest,
  filmRehearsalOperation,
  projectFilmRehearsal,
} from "./fixture-film-rehearsal.js";
import {
  createSeriesRehearsalProof,
  fixtureSeriesBatchRehearsalRequest,
  fixtureSeriesRehearsalRead,
  fixtureSeriesRehearsalRequest,
  projectSeriesRehearsal,
  seriesRehearsalOperation,
} from "./fixture-series-rehearsal.js";
import {
  fixtureRehearsalNamespace,
  type FixtureRehearsalCatalogue,
} from "./fixture-rehearsal-catalogue.js";
import {
  assessFixtureMovieCollection,
  createFixtureMovieCollectionPreparation,
  fixtureMovieCollectionInput,
  fixtureMovieCollectionRecordInput,
  fixtureMovieCollectionRecorded,
  projectFixtureMovieCollection,
} from "./fixture-movie-collection.js";
import {
  createFixtureTitleDestination,
  fixtureTitleDestinationInput,
} from "./fixture-title-destination.js";
import {
  createFixtureTitleSearchSessions,
  fixtureTitlePagedSearchInput,
  fixtureTitlePageInput,
  fixtureTitleSessionDetailInput,
  fixtureTitleSessionPreviewInput,
} from "./fixture-title-search-sessions.js";
import { createFixtureTitleBatchRehearsal } from "./fixture-title-batch-rehearsal.js";
import {
  createFixtureTitleBatchPreview,
  type FixtureTitleBatchChoice,
} from "./fixture-title-discovery-batch.js";
import { z } from "zod";
import { fixtureTitlePresenceInput } from "./fixture-title-presence.js";
import { fixtureCandidateIdentity } from "./fixture-addition-registration.js";
import {
  createFixtureTitleDiscoveryPreview,
  fixtureTitleDetailInput,
} from "./fixture-title-discovery-preview.js";
import { createPrivateCatalogueSelection } from "./private-arr-catalogue-selection.js";
import { createPrivateAdditionSimulation } from "./private-arr-draft-simulation.js";
import { fixtureSourceReferencesSchema } from "./arr-default-references.js";
import {
  createFixtureAdditionPreview,
  fixtureAdditionChoiceSchema,
} from "./fixture-addition-preview.js";
import {
  createFixtureDestinationPreview,
  fixtureDestinationChoiceSchema,
} from "./fixture-destination-preview.js";
import {
  createPrivateArrDraftCatalogueEvidence,
  createPrivateArrDraftAdditionEvidence,
  createPrivateArrDraftTitleDiscoveryEvidence,
  createPrivateArrDraftTitleVisibility,
  createPrivateArrDraftTitleRevision,
  createPrivateArrDraftPresenceEvidence,
  createPrivateArrDraftMovieCollectionEvidence,
  createPrivateArrDraftMovieCollectionReferences,
  createPrivateArrDraftDestinationEvidence,
  type DisposableTitleLookup,
} from "./private-arr-draft-inspection.js";

export const privateAdditionReferenceQuery = fixtureSourceReferencesSchema.pick(
  {
    source: true,
    kind: true,
  },
);

/** Web and MCP share one captured observation per preview. Neither the
 * selected references nor the pre-existing media come from the caller.
 */
export function createPrivateArrDraftAddition(
  options: Parameters<typeof createPrivateArrDraftAdditionEvidence>[0],
  fixtureLookup?: DisposableTitleLookup,
  rehearsal?: FixtureRehearsalCatalogue,
) {
  const individual =
    fixtureLookup === undefined
      ? undefined
      : createFixtureTitleDiscoveryPreview(
          createPrivateArrDraftTitleDiscoveryEvidence(options, fixtureLookup),
        );
  const captureVisibility = createPrivateArrDraftTitleVisibility(options);
  const revision = createPrivateArrDraftTitleRevision(options);
  const sessions = createFixtureTitleSearchSessions();
  const readPresence = createPrivateArrDraftPresenceEvidence(options);
  const observeCollection =
    createPrivateArrDraftMovieCollectionEvidence(options);
  const collectionReferences =
    createPrivateArrDraftMovieCollectionReferences(options);
  const prepareCollection = createFixtureMovieCollectionPreparation();
  const observeDestination = createPrivateArrDraftDestinationEvidence(options);
  const inspectDestination = createFixtureTitleDestination();
  type DiscoveryPermission = Parameters<typeof revision>[3];
  async function withSelectedPage<
    T,
    C extends z.infer<typeof fixtureTitleDetailInput>,
  >(
    actor: string,
    data: C & { searchId: string },
    permission: DiscoveryPermission,
    scope: string,
    present: (choice: Omit<C, "searchId">) => Promise<T>,
  ) {
    const { searchId, ...choice } = data;
    const { source, kind } = choice;
    const rev = await revision(actor, source, kind, permission);
    if (rev === null) return null;
    const expired = { source, kind, state: "expired" as const };
    const query = { source, kind, ...choice.query };
    if (!sessions.canSelect(scope, rev, searchId, query, choice.selected))
      return expired;
    const result = await present(choice);
    const current = await revision(actor, source, kind, permission);
    if (current === null) return null;
    return sessions.canSelect(scope, current, searchId, query, choice.selected)
      ? result
      : expired;
  }
  async function previewPageSelection(
    actor: string,
    raw: unknown,
    permission: DiscoveryPermission,
    scope = actor,
  ) {
    const parsed = fixtureTitleSessionPreviewInput.safeParse(raw);
    if (!parsed.success || individual === undefined) return null;
    return withSelectedPage(actor, parsed.data, permission, scope, (choice) =>
      individual.preview(actor, choice, permission, true),
    );
  }
  const seriesCatalogue = rehearsal?.series;
  const seriesProof = createSeriesRehearsalProof();
  const filmReceiptAvailable = Boolean(
    rehearsal?.replayCollection && rehearsal.recordCollection && individual,
  );
  const filmProof = createFilmRehearsalProof();
  async function filmRehearsal(
    actor: string,
    raw: unknown,
    permission: DiscoveryPermission,
    session: string,
  ) {
    const input = fixtureFilmRehearsalRequest.safeParse(raw);
    if (
      !input.success ||
      !rehearsal?.replayCollection ||
      !rehearsal.recordCollection ||
      !individual ||
      !session
    )
      return null;
    const command = input.data;
    const { source, kind } =
      command.stage === "read" ? command.source : command.selection;
    const readRevision = () => revision(actor, source, kind, permission);
    const start = await readRevision();
    if (!start) return null;
    const current = async () =>
      (await readRevision()) === start && !permission.signal.aborted;
    const namespace = fixtureRehearsalNamespace(actor, source, start);
    const result = { source, kind, mode: "film-rehearsal" as const };
    if (command.stage === "read") {
      const rows = rehearsal.read(namespace);
      return rows && (await current())
        ? {
            ...result,
            state: "film-catalogue" as const,
            rows: rows.filter((row) => row.collectionId === null),
          }
        : null;
    }
    const { selection } = command;
    const operation =
      command.stage === "record"
        ? filmRehearsalOperation(session, namespace, selection, command.proof)
        : null;
    if (operation) {
      const previous = rehearsal.replayCollection(namespace, operation);
      if (!(await current())) return null;
      if (previous.state === "unavailable")
        return { ...result, state: "film-unavailable" as const };
      if (previous.state === "recorded") {
        const saved = fixtureFilmRecorded.safeParse(previous.row);
        const rows = rehearsal.read(namespace);
        if (
          !saved.success ||
          saved.data.source !== source ||
          saved.data.row.tmdbId !== selection.selected.id ||
          !rows?.some(
            (row) => JSON.stringify(row) === JSON.stringify(saved.data.row),
          )
        )
          return { ...result, state: "film-unavailable" as const };
        return saved.data;
      }
    }
    const observation = await previewPageSelection(
      actor,
      selection,
      permission,
    );
    if (!(await current())) return null;
    const plan = projectFilmRehearsal(selection, observation);
    if (!plan) return { ...result, state: "film-not-ready" as const };
    const proof = filmProof.sign(session, start, selection, plan);
    const rows = rehearsal.read(namespace);
    if (!rows) return { ...result, state: "film-unavailable" as const };
    if (command.stage === "review") {
      if (rows.some((row) => row.tmdbId === plan.row.tmdbId))
        return { ...result, state: "film-duplicate" as const };
      return { ...result, state: "film-review" as const, row: plan.row, proof };
    }
    if (!operation || !filmProof.matches(proof, command.proof))
      return { ...result, state: "film-stale" as const };
    const confirmed = {
      ...result,
      state: "film-recorded" as const,
      row: plan.row,
    };
    const saved = rehearsal.recordCollection(
      namespace,
      operation,
      [plan.row],
      confirmed,
    );
    return saved === "recorded"
      ? confirmed
      : {
          ...result,
          state:
            saved === "duplicate"
              ? ("film-duplicate" as const)
              : ("film-unavailable" as const),
        };
  }
  async function seriesRehearsalRead(
    actor: string,
    raw: unknown,
    permission: DiscoveryPermission,
  ) {
    const query = fixtureSeriesRehearsalRead.safeParse(raw);
    if (!query.success || seriesCatalogue === undefined || !individual)
      return null;
    const { source, kind } = query.data;
    const start = await revision(actor, source, kind, permission);
    if (!start) return null;
    const namespace = fixtureRehearsalNamespace(actor, source, start);
    const rows = seriesCatalogue.read(namespace);
    if (
      rows === null ||
      (await revision(actor, source, kind, permission)) !== start
    )
      return null;
    return {
      source,
      kind,
      state: "series-catalogue" as const,
      mode: "rehearsal-catalogue" as const,
      rows,
    };
  }
  async function seriesRehearsal(
    actor: string,
    raw: unknown,
    permission: DiscoveryPermission,
    session: string,
  ) {
    const parsed = fixtureSeriesRehearsalRequest.safeParse(raw);
    if (
      !parsed.success ||
      seriesCatalogue === undefined ||
      !individual ||
      !session
    )
      return null;
    const { selection } = parsed.data;
    const { source, kind } = selection;
    const currentRevision = () => revision(actor, source, kind, permission);
    const start = await currentRevision();
    if (!start) return null;
    const namespace = fixtureRehearsalNamespace(actor, source, start);
    const result = { source, kind, mode: "rehearsal-catalogue" as const };
    const operation =
      parsed.data.stage === "record"
        ? seriesRehearsalOperation(
            session,
            namespace,
            selection,
            parsed.data.proof,
          )
        : null;
    if (operation) {
      const previous = seriesCatalogue.replay(namespace, operation);
      if ((await currentRevision()) !== start || permission.signal.aborted)
        return null;
      if (previous.state === "recorded")
        return {
          ...result,
          state: "series-recorded" as const,
          row: previous.row,
        };
      if (previous.state === "unavailable")
        return { ...result, state: "series-unavailable" as const };
    }
    const observation = await previewPageSelection(
      actor,
      selection,
      permission,
    );
    if ((await currentRevision()) !== start || permission.signal.aborted)
      return null;
    const plan = projectSeriesRehearsal(selection, observation);
    if (plan === null) return { ...result, state: "series-not-ready" as const };
    const proof = seriesProof.sign(session, start, selection, plan);
    if (parsed.data.stage === "review") {
      const current = seriesCatalogue.read(namespace);
      if (current === null)
        return { ...result, state: "series-unavailable" as const };
      if (current.some(({ tvdbId }) => tvdbId === plan.row.tvdbId))
        return { ...result, state: "series-duplicate" as const };
      return {
        ...result,
        state: "series-review" as const,
        row: plan.row,
        proof,
      };
    }
    if (!operation || !seriesProof.matches(proof, parsed.data.proof))
      return { ...result, state: "series-stale" as const };
    const saved = seriesCatalogue.recordOnce(namespace, operation, plan.row);
    if (saved !== "recorded")
      return {
        ...result,
        state:
          saved === "duplicate"
            ? ("series-duplicate" as const)
            : ("series-unavailable" as const),
      };
    return { ...result, state: "series-recorded" as const, row: plan.row };
  }
  async function seriesBatchRehearsal(
    actor: string,
    raw: unknown,
    permission: DiscoveryPermission,
    session: string,
  ) {
    const input = fixtureSeriesBatchRehearsalRequest.safeParse(raw);
    if (!input.success || !seriesCatalogue || !individual || !session)
      return null;
    const candidateKey = ({ selection }: (typeof input.data.items)[number]) =>
      JSON.stringify([
        selection.source,
        selection.selected.service,
        selection.selected.id,
      ]);
    const counts = new Map<string, number>();
    for (const command of input.data.items) {
      const key = candidateKey(command);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const items: Array<{
      ordinal: number;
      report?: NonNullable<Awaited<ReturnType<typeof seriesRehearsal>>>;
      state: "duplicate-choice" | "not-visible" | "outcome";
      source?: string;
      revision?: string;
    }> = [];
    for (const [index, command] of input.data.items.entries()) {
      if (permission.signal.aborted || !(await permission.stillSignedIn()))
        return null;
      const ordinal = index + 1;
      if ((counts.get(candidateKey(command)) ?? 0) > 1) {
        items.push({ ordinal, state: "duplicate-choice" });
        continue;
      }
      const { source } = command.selection;
      const start = await revision(actor, source, "sonarr", permission);
      if (!start) {
        items.push({ ordinal, state: "not-visible" });
        continue;
      }
      const result = await seriesRehearsal(actor, command, permission, session);
      items.push(
        result
          ? {
              ordinal,
              state: "outcome",
              report: result,
              source,
              revision: start,
            }
          : { ordinal, state: "not-visible" },
      );
    }
    const visible = [];
    for (const { ordinal, state, report, source, revision: start } of items) {
      if (permission.signal.aborted || !(await permission.stillSignedIn()))
        return null;
      if (state !== "outcome") {
        visible.push({ ordinal, state });
        continue;
      }
      if (
        !source ||
        (await revision(actor, source, "sonarr", permission)) !== start
      ) {
        visible.push({ ordinal, state: "not-visible" as const });
        continue;
      }
      visible.push({ ordinal, state, report });
    }
    return permission.signal.aborted
      ? null
      : { mode: "series-batch-rehearsal" as const, items: visible };
  }

  const discovery = individual && {
    async search(
      actor: string,
      raw: unknown,
      permission: DiscoveryPermission,
      scope = actor,
    ) {
      const parsed = fixtureTitlePagedSearchInput.safeParse(raw);
      if (!parsed.success) return null;
      const { pageSize = 10, ...query } = parsed.data;
      const { source, kind } = query;
      const rev = await revision(actor, source, kind, permission);
      if (rev === null) return null;
      const result = await individual.all(actor, query, permission);
      if (!result || (await revision(actor, source, kind, permission)) !== rev)
        return null;
      return result.state === "observed"
        ? sessions.start(scope, rev, {
            query,
            pageSize,
            candidates: result.candidates,
            conflicting: result.conflicting,
          })
        : { source, kind, state: "unavailable" as const };
    },
    async page(
      actor: string,
      raw: unknown,
      permission: DiscoveryPermission,
      scope = actor,
    ) {
      const parsed = fixtureTitlePageInput.safeParse(raw);
      if (!parsed.success) return null;
      const { source, kind } = parsed.data;
      const rev = await revision(actor, source, kind, permission);
      return rev === null ? null : sessions.page(scope, rev, parsed.data);
    },
    preview: previewPageSelection,
    async detail(
      actor: string,
      raw: unknown,
      permission: DiscoveryPermission,
      scope = actor,
    ) {
      const parsed = fixtureTitleSessionDetailInput.safeParse(raw);
      if (!parsed.success) return null;
      return withSelectedPage(actor, parsed.data, permission, scope, (choice) =>
        individual.detail(actor, choice, permission),
      );
    },
    async presence(
      actor: string,
      raw: unknown,
      permission: DiscoveryPermission,
      scope = actor,
      canReadTarget: (source: string) => Promise<boolean> = async () => true,
    ) {
      const parsed = fixtureTitlePresenceInput.safeParse(raw);
      if (!parsed.success) return null;
      const { targets, ...selection } = parsed.data;
      return withSelectedPage(
        actor,
        selection,
        permission,
        scope,
        async (choice) => {
          const observed = await individual.detail(actor, choice, permission);
          if (!observed || observed.state !== "selected") return observed;
          const { source, kind, candidate } = observed;
          const provisional = [];
          for (const target of targets) {
            if (permission.signal.aborted) return null;
            const request = fixtureCandidateIdentity.safeParse({
              source: target,
              kind,
              candidate: { service: candidate.service, id: candidate.id },
            });
            if (!request.success) continue;
            const allowed = async () =>
              (await permission.stillSignedIn()) &&
              (await canReadTarget(target));
            if (!(await allowed())) continue;
            const targetPermission = {
              signal: permission.signal,
              stillSignedIn: allowed,
            };
            const comparison = await readPresence(
              actor,
              request.data,
              targetPermission,
            );
            if (comparison.state === "available")
              provisional.push({
                source: target,
                value: comparison.value,
                permission: targetPermission,
              });
          }
          const items = [];
          for (const {
            source: target,
            value,
            permission: targetPermission,
          } of provisional) {
            if (
              (await revision(actor, target, kind, targetPermission)) ===
              value.revision
            )
              items.push({ source: target, presence: value.presence });
          }
          return permission.signal.aborted
            ? null
            : {
                source,
                kind,
                state: "compared" as const,
                mode: "fixture-only" as const,
                items,
              };
        },
      );
    },
    async movieCollection(
      actor: string,
      raw: unknown,
      permission: DiscoveryPermission,
      scope = actor,
      canReadTarget: (source: string) => Promise<boolean> = async () => true,
      replaySession?: string,
    ) {
      const ordinary = fixtureMovieCollectionInput.safeParse(raw);
      const record = fixtureMovieCollectionRecordInput.safeParse(raw);
      if (!ordinary.success && (!record.success || rehearsal === undefined))
        return null;
      const parsed = ordinary.success ? ordinary.data : record.data;
      if (!parsed) return null;
      const {
        source,
        kind,
        target,
        selection,
        query,
        selected,
        searchId,
        preparation,
      } = parsed;
      if (preparation && !selection) return null;
      const targetPermission = {
        signal: permission.signal,
        stillSignedIn: async () =>
          (await permission.stillSignedIn()) && (await canReadTarget(target)),
      };
      const originRevision = () => revision(actor, source, kind, permission);
      const targetRevision = () =>
        revision(actor, target, kind, targetPermission);
      const anchorStart = record.success ? await originRevision() : undefined;
      if (anchorStart === null) return null;
      const start = await targetRevision();
      if (start === null) return null;
      const origin = { source, kind };
      const namespace = fixtureRehearsalNamespace(actor, target, start);
      const operation =
        record.success &&
        replaySession &&
        rehearsal?.replayCollection &&
        rehearsal.recordCollection
          ? createHash("sha256")
              .update(
                JSON.stringify([
                  "movie-collection-v1",
                  replaySession,
                  anchorStart,
                  namespace,
                  record.data,
                ]),
              )
              .digest("hex")
          : null;
      if (operation) {
        const previous = rehearsal?.replayCollection?.(namespace, operation);
        if (
          (await originRevision()) !== anchorStart ||
          (await targetRevision()) !== start ||
          permission.signal.aborted
        )
          return null;
        if (previous?.state === "unavailable")
          return { ...origin, state: "rehearsal-unavailable" as const };
        if (previous?.state === "recorded") {
          const saved = fixtureMovieCollectionRecorded.safeParse(previous.row);
          const rows = rehearsal?.read(namespace);
          const ids = (entries: readonly { tmdbId: number }[]) =>
            JSON.stringify(
              entries.map(({ tmdbId }) => tmdbId).sort((a, b) => a - b),
            );
          const expected = JSON.stringify(
            record.success
              ? [...record.data.selection.ids].sort((a, b) => a - b)
              : [],
          );
          if (
            !saved.success ||
            saved.data.source !== source ||
            saved.data.target !== target ||
            !saved.data.rehearsal.length ||
            !rows ||
            ids(saved.data.selected) !== expected ||
            ids(saved.data.rehearsal) !==
              ids(
                saved.data.selected.filter(
                  ({ preparation }) => preparation === "simulated",
                ),
              ) ||
            saved.data.rehearsal.some(
              (row) => row.collectionId !== saved.data.collectionId,
            ) ||
            !saved.data.rehearsal.every((entry) =>
              rows.some((row) => JSON.stringify(row) === JSON.stringify(entry)),
            )
          )
            return { ...origin, state: "rehearsal-unavailable" as const };
          return saved.data;
        }
      }
      let verifiedMetadata:
        ReturnType<typeof projectFixtureMovieCollection> | undefined;
      const result = await withSelectedPage(
        actor,
        { source, kind, query, selected, searchId },
        permission,
        scope,
        async (anchor) => {
          const metadata = await individual.movieCollection(
            actor,
            anchor,
            permission,
            projectFixtureMovieCollection,
          );
          if (!metadata || !("tmdbId" in metadata))
            return metadata && { source, kind, state: metadata.state };
          verifiedMetadata = metadata;
          const catalogue = await observeCollection(
            actor,
            target,
            targetPermission,
          );
          if (
            catalogue.state !== "available" ||
            catalogue.value.revision !== start
          )
            return null;
          const observed = assessFixtureMovieCollection(
            source,
            target,
            JSON.stringify([scope, searchId, selected.id]),
            start,
            metadata,
            catalogue.value.rows,
            selection,
          );
          if (
            observed.state !== "selection-preview" ||
            !selection ||
            !preparation
          )
            return observed;
          return prepareCollection(
            replaySession ?? scope,
            observed,
            selection,
            preparation.stage === "record"
              ? { ...preparation, stage: "simulate" }
              : preparation,
            async () => {
              const references = await collectionReferences(
                actor,
                target,
                targetPermission,
              );
              return references.state === "available" &&
                references.value.revision === start
                ? references.value.references
                : null;
            },
          );
        },
      );
      if ((await targetRevision()) !== start || result === null) return null;
      if (rehearsal === undefined) return result;
      if (result.state === "collection-observed") {
        const rows = rehearsal.read(namespace);
        return rows === null
          ? { ...origin, state: "rehearsal-unavailable" as const }
          : {
              ...result,
              rehearsal: rows.filter(
                (row) => row.collectionId === result.collection.tmdbId,
              ),
            };
      }
      if (!record.success || result.state !== "collection-simulated")
        return result;
      if (!verifiedMetadata || !selection) return null;

      // A verified, freshly authorized review is still required. Re-read the
      // fixture before committing, since registration can change while
      // destination references are being checked. No external write port.
      const current = await observeCollection(actor, target, targetPermission);
      if (
        current.state !== "available" ||
        current.value.revision !== start ||
        (await originRevision()) !== anchorStart ||
        (await targetRevision()) !== start ||
        permission.signal.aborted
      )
        return null;
      const checked = assessFixtureMovieCollection(
        source,
        target,
        JSON.stringify([scope, searchId, selected.id]),
        start,
        verifiedMetadata,
        current.value.rows,
        selection,
      );
      if (checked.state !== "selection-preview")
        return { ...origin, state: "selection-stale" as const };

      const { destination, collectionId } = result;
      if (
        destination.profile.state !== "confirmed" ||
        destination.folder.state !== "confirmed"
      )
        return { ...origin, state: "review-stale" as const };
      const profile = destination.profile.value;
      const folder = destination.folder.value;
      const planned = result.selected
        .filter((row) => row.preparation === "simulated")
        .map((row) => ({
          tmdbId: row.tmdbId,
          title: row.title,
          year: row.year,
          collectionId,
          profile,
          folder,
        }));
      const resultToStore = {
        ...result,
        state: "collection-recorded" as const,
        mode: "rehearsal-catalogue" as const,
        rehearsal: planned,
      };
      const saved = operation
        ? rehearsal.recordCollection?.(
            namespace,
            operation,
            planned,
            resultToStore,
          )
        : rehearsal.record(namespace, planned);
      if (saved !== "recorded")
        return {
          ...origin,
          state:
            saved === "duplicate"
              ? ("rehearsal-duplicate" as const)
              : ("rehearsal-unavailable" as const),
        };
      return resultToStore;
    },
    async destination(
      actor: string,
      raw: unknown,
      permission: DiscoveryPermission,
      scope = actor,
      canReadTarget: (source: string) => Promise<boolean> = async () => true,
    ) {
      const parsed = fixtureTitleDestinationInput.safeParse(raw);
      if (!parsed.success) return null;
      const { source, kind, target, query, selected, searchId } = parsed.data;
      if (!(await canReadTarget(target))) return null;
      return withSelectedPage(
        actor,
        { source, kind, query, selected, searchId },
        permission,
        scope,
        async (anchor) => {
          const observed = await individual.detail(actor, anchor, permission);
          if (!observed || observed.state !== "selected") return observed;
          const request = fixtureCandidateIdentity.safeParse({
            source: target,
            kind,
            candidate: { service: selected.service, id: selected.id },
          });
          if (!request.success) return null;
          const targetPermission = {
            signal: permission.signal,
            stillSignedIn: async () =>
              (await permission.stillSignedIn()) &&
              (await canReadTarget(target)),
          };
          const targetRevision = () =>
            revision(actor, target, kind, targetPermission);
          const result = await inspectDestination(
            scope,
            parsed.data,
            targetRevision,
            async () => {
              const evidence = await observeDestination(
                actor,
                request.data,
                targetPermission,
              );
              return evidence.state === "available" ? evidence.value : null;
            },
          );
          if (!(await targetPermission.stillSignedIn())) return null;
          if (!parsed.data.prepareBatch || result?.state !== "preview")
            return result;
          const changed = { source, kind, state: "target-changed" as const };
          const { choice, intent } = parsed.data;
          if (
            !choice ||
            result.destination.state !== "confirmed" ||
            intent?.kind !== "sonarr" ||
            result.intent?.kind !== "sonarr" ||
            result.intent.state !== "described" ||
            result.intent.numbers.length === 0
          )
            return changed;

          // The source search ID never travels with the destination entry.
          // Seed a new destination-scoped session only from matching fresh data.
          const targetQuery = { source: target, kind, ...query };
          const rev = await targetRevision();
          if (rev === null) return null;
          const lookup = await individual.all(
            actor,
            targetQuery,
            targetPermission,
          );
          if (!(await targetPermission.stillSignedIn())) return null;
          if (lookup?.state !== "observed" || (await targetRevision()) !== rev)
            return changed;
          const candidate = lookup.candidates.find(
            (row) =>
              row.id === selected.id &&
              JSON.stringify(row) === JSON.stringify(selected),
          );
          if (!candidate) return changed;
          const page = sessions.start(scope, rev, {
            query: targetQuery,
            candidates: [candidate],
            pageSize: 1,
            conflicting: 0,
          });
          if (page?.state !== "observed") return changed;
          const selection = {
            source: target,
            kind,
            query,
            selected: candidate,
            searchId: page.searchId,
            profile: choice.profile,
            folder: choice.folder,
            intent,
          };
          const preview = await previewPageSelection(
            actor,
            selection,
            targetPermission,
            scope,
          );
          if (!(await targetPermission.stillSignedIn())) return null;
          if (
            preview?.state !== "selected" ||
            preview.registration.state !== "not-observed" ||
            preview.destination.state !== "confirmed" ||
            JSON.stringify(preview.intent) !== JSON.stringify(result.intent) ||
            (await targetRevision()) !== rev
          )
            return changed;
          return {
            source,
            kind,
            target,
            mode: "preview-only" as const,
            state: "batch-choice" as const,
            selection,
          };
        },
      );
    },
    async prepareBatchItem(
      actor: string,
      choice: FixtureTitleBatchChoice,
      permission: DiscoveryPermission,
      scope = actor,
    ) {
      const stillVisible = await captureVisibility(
        actor,
        choice.source,
        choice.kind,
        permission,
      );
      if (stillVisible === null) return null;
      const report = await previewPageSelection(
        actor,
        choice,
        permission,
        scope,
      );
      if (report === null) return null;
      return { report, stillVisible };
    },
  };
  const batch =
    discovery &&
    ((
      actor: string,
      input: unknown,
      permission: Parameters<typeof captureVisibility>[3],
    ) =>
      createFixtureTitleBatchPreview((choice) =>
        discovery.prepareBatchItem(actor, choice, permission),
      )(input, permission.signal));
  const rehearse = createFixtureTitleBatchRehearsal();
  const rehearseBatch =
    batch &&
    ((
      actor: string,
      input: unknown,
      permission: Parameters<typeof captureVisibility>[3],
    ) =>
      rehearse(
        actor,
        input,
        async (choice) => {
          const current = await batch(actor, choice, permission);
          return (await permission.stillSignedIn()) ? current : null;
        },
        permission.signal,
      ));
  const simulateAddition = createPrivateAdditionSimulation();
  const library = createPrivateCatalogueSelection(
    createPrivateArrDraftCatalogueEvidence(options),
  );
  const observe = createPrivateArrDraftAdditionEvidence(options);
  type Permission = Parameters<typeof observe>[3];
  async function references(
    actor: string,
    raw: unknown,
    permission: Permission,
  ) {
    const query = privateAdditionReferenceQuery.safeParse(raw);
    if (!query.success) return null;
    const { source, kind } = query.data;
    const evidence = await observe(actor, source, kind, permission);
    return evidence.state === "available" ? evidence.value.references : null;
  }
  async function destination(
    actor: string,
    raw: unknown,
    permission: Permission,
  ) {
    const choice = fixtureDestinationChoiceSchema.safeParse(raw);
    if (!choice.success) return null;
    const { source, kind } = choice.data;
    return createFixtureDestinationPreview(() =>
      references(actor, { source, kind }, permission),
    )(actor, choice.data);
  }
  async function addition(actor: string, raw: unknown, permission: Permission) {
    const choice = fixtureAdditionChoiceSchema.safeParse(raw);
    if (!choice.success) return null;
    const { source, kind } = choice.data;
    return createFixtureAdditionPreview(async () => {
      const evidence = await observe(actor, source, kind, permission, true);
      return evidence.state === "available" ? evidence.value : null;
    })(actor, choice.data);
  }
  async function simulate(
    actor: string,
    raw: unknown,
    permission: Permission,
    scope = actor,
  ) {
    return simulateAddition(scope, raw, async (choice) => {
      const current = await addition(actor, choice, permission);
      return !permission.signal.aborted &&
        (await permission.stillSignedIn()) &&
        !permission.signal.aborted
        ? current
        : null;
    });
  }
  return {
    references,
    destination,
    addition,
    simulate,
    filmRehearsal,
    filmReceiptAvailable,
    seriesRehearsalRead,
    seriesRehearsal,
    seriesBatchRehearsal,
    seriesBatchRehearsalAvailable:
      seriesCatalogue !== undefined && Boolean(individual),
    catalogueSearch: library.search,
    cataloguePreview: library.preview,
    discovery,
    batch,
    rehearseBatch,
  };
}
