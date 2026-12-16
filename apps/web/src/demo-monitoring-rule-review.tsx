import {
  demoMonitoringRuleReviewPath,
  demoMonitoringRuleListPath,
  demoSourceIdPattern,
  validDemoPauseEpisodeSelection,
  type DemoEpisodePosition,
} from "@arrpilot/core";
import { useCallback, useEffect, useRef, useState } from "react";
import { useDemoMonitoringPreview } from "./use-demo-monitoring-preview";

type RecordedCondition =
  | { state: "unavailable" }
  | {
      state: "recorded";
      mode: "files-present" | "profile-cutoff";
      positions: DemoEpisodePosition[];
    };

function readCondition(value: unknown): RecordedCondition | null {
  if (typeof value !== "object" || value === null || !("state" in value))
    return null;
  if (value.state === "unavailable") return { state: value.state };
  if (
    value.state !== "recorded" ||
    !("mode" in value) ||
    (value.mode !== "files-present" && value.mode !== "profile-cutoff") ||
    !("positions" in value) ||
    !Array.isArray(value.positions) ||
    value.positions.length > 20
  )
    return null;
  const positions: DemoEpisodePosition[] = [];
  for (const candidate of value.positions as unknown[]) {
    if (
      typeof candidate !== "object" ||
      candidate === null ||
      !("season" in candidate) ||
      !("episode" in candidate) ||
      typeof candidate.season !== "number" ||
      typeof candidate.episode !== "number"
    )
      return null;
    positions.push({ season: candidate.season, episode: candidate.episode });
  }
  return validDemoPauseEpisodeSelection(positions)
    ? { state: value.state, mode: value.mode, positions }
    : null;
}

function ConditionSummary({
  condition,
  french,
}: {
  condition: RecordedCondition;
  french: boolean;
}) {
  if (condition.state === "unavailable")
    return (
      <p>
        {french
          ? "Condition enregistrée illisible."
          : "Saved condition unavailable."}
      </p>
    );
  const label =
    condition.mode === "profile-cutoff"
      ? french
        ? "Seuil du profil de qualité"
        : "Quality profile cutoff"
      : french
        ? "Présence des fichiers"
        : "Files present";
  const positions = condition.positions.map(
    ({ season, episode }) =>
      `S${String(season).padStart(2, "0")}E${String(episode).padStart(2, "0")}`,
  );
  return (
    <p>
      {french ? "Condition enregistrée : " : "Saved condition: "}
      {label} ({positions.join(", ")}).
    </p>
  );
}

type SuspendedReview = {
  state: "suspended";
  reason: "restored" | "operator";
  suspensionObservedAt: string | null;
  dueAt: string;
  initialMonitored: boolean;
  desiredMonitored: boolean;
  source: "disabled" | "enabled";
  access: "read-only-recorded" | "write-recorded";
  condition?: RecordedCondition;
};

type Review = { state: "not-visible" | "unavailable" } | SuspendedReview;
const isUtcInstant = (value: unknown): value is string =>
  typeof value === "string" &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

function readReview(value: unknown): Review | null {
  if (typeof value !== "object" || value === null || !("state" in value))
    return null;
  if (value.state === "not-visible" || value.state === "unavailable")
    return { state: value.state };
  if (
    value.state !== "suspended" ||
    !("suspensionObservedAt" in value) ||
    (value.suspensionObservedAt !== null &&
      !isUtcInstant(value.suspensionObservedAt)) ||
    !("dueAt" in value) ||
    !isUtcInstant(value.dueAt) ||
    !("initialMonitored" in value) ||
    typeof value.initialMonitored !== "boolean" ||
    !("desiredMonitored" in value) ||
    typeof value.desiredMonitored !== "boolean" ||
    !("reason" in value) ||
    (value.reason !== "restored" && value.reason !== "operator") ||
    !("source" in value) ||
    (value.source !== "disabled" && value.source !== "enabled") ||
    !("access" in value) ||
    (value.access !== "read-only-recorded" &&
      value.access !== "write-recorded") ||
    !("externalState" in value) ||
    value.externalState !== "not-checked"
  )
    return null;
  const condition =
    "condition" in value ? readCondition(value.condition) : undefined;
  if (condition === null) return null;
  return {
    ...(condition ? { condition } : {}),
    state: value.state,
    reason: value.reason,
    suspensionObservedAt: value.suspensionObservedAt,
    dueAt: value.dueAt,
    initialMonitored: value.initialMonitored,
    desiredMonitored: value.desiredMonitored,
    source: value.source,
    access: value.access,
  };
}

type Anchor = { dueMs: number; ruleId: string };
type InventoryRow = { ruleId: string; review: SuspendedReview };
type ListRequest = { source: string; after?: Anchor };
type ListResult =
  | { state: "not-visible" | "unavailable" }
  | { state: "listed"; rules: InventoryRow[]; next: Anchor | null };

const isRuleId = (id: unknown): id is string =>
  typeof id === "string" &&
  /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(id) &&
  !/\s/u.test(id);

function readList(value: unknown): ListResult | null {
  if (typeof value !== "object" || value === null || !("state" in value))
    return null;
  if (value.state === "not-visible" || value.state === "unavailable")
    return { state: value.state };
  if (
    value.state !== "listed" ||
    !("rules" in value) ||
    !Array.isArray(value.rules) ||
    value.rules.length > 20 ||
    !("next" in value)
  )
    return null;
  const rules: InventoryRow[] = [];
  const seen = new Set<string>();
  for (const row of value.rules as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      "condition" in row ||
      !("ruleId" in row) ||
      !isRuleId(row.ruleId) ||
      seen.has(row.ruleId)
    )
      return null;
    const review = readReview(row);
    if (review?.state !== "suspended") return null;
    seen.add(row.ruleId);
    rules.push({ ruleId: row.ruleId, review });
  }
  let next: Anchor | null = null;
  if (value.next !== null) {
    const last = rules.at(-1);
    const anchor = value.next;
    if (
      typeof anchor !== "object" ||
      !anchor ||
      !("ruleId" in anchor) ||
      !isRuleId(anchor.ruleId) ||
      !last ||
      anchor.ruleId !== last.ruleId ||
      !("dueMs" in anchor) ||
      typeof anchor.dueMs !== "number" ||
      !Number.isSafeInteger(anchor.dueMs) ||
      anchor.dueMs < 1 ||
      anchor.dueMs > 8_640_000_000_000_000 ||
      anchor.dueMs !== Date.parse(last.review.dueAt)
    )
      return null;
    next = { dueMs: anchor.dueMs, ruleId: anchor.ruleId };
  }
  return { state: "listed", rules, next };
}

function UtcTime({ value, french }: { value: string; french: boolean }) {
  return (
    <time dateTime={value}>
      {new Intl.DateTimeFormat(french ? "fr-FR" : "en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }).format(new Date(value))}{" "}
      UTC
    </time>
  );
}

function RuleReason({
  reason,
  french,
}: {
  reason: SuspendedReview["reason"];
  french: boolean;
}) {
  return reason === "restored"
    ? french
      ? "Suspendue après restauration."
      : "Suspended after restoration."
    : french
      ? "Suspendue par un opérateur."
      : "Suspended by an operator.";
}

function RuleDue({ value, french }: { value: string; french: boolean }) {
  return (
    <>
      {french ? "Échéance prévue : " : "Scheduled due time: "}
      <UtcTime value={value} french={french} />
    </>
  );
}

function RuleInventory({
  french,
  source,
  setSource,
  refreshRequired,
  onSelect,
  onReset,
}: {
  french: boolean;
  source: string;
  setSource: (source: string) => void;
  refreshRequired: boolean;
  onSelect: (id: string) => void;
  onReset: () => void;
}) {
  const sourceInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (refreshRequired) sourceInput.current?.focus();
  }, [refreshRequired]);
  const [previous, setPrevious] = useState<readonly (Anchor | null)[]>([]);
  const valid = demoSourceIdPattern.test(source) && !/\s/u.test(source);
  const { request, setRequest, current } = useDemoMonitoringPreview<
    ListRequest,
    ListResult
  >(demoMonitoringRuleListPath, readList);
  const list = current?.result;
  return (
    <section
      className="demo-works"
      aria-label={french ? "Règles suspendues" : "Suspended rules"}
    >
      <h2>
        {french ? "Retrouver les règles suspendues" : "Find suspended rules"}
      </h2>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (valid) {
            onReset();
            setPrevious([]);
            setRequest({ source });
          }
        }}
      >
        <label>
          {french ? "Identifiant de la source" : "Source ID"}{" "}
          <input
            ref={sourceInput}
            value={source}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setSource(event.target.value);
              setPrevious([]);
              setRequest(undefined);
              onReset();
            }}
          />
        </label>{" "}
        <button type="submit" disabled={!valid}>
          {french ? "Afficher les règles" : "Show rules"}
        </button>
      </form>
      <div role="status">
        {refreshRequired && !request && (
          <p>
            {french
              ? "La liste précédente a été masquée. Affiche de nouveau les règles pour vérifier l’accès."
              : "The previous list was hidden. Show the rules again to verify access."}
          </p>
        )}
        {request && !current && (french ? "Lecture en cours…" : "Reading…")}
        {current && (list === null || list?.state === "unavailable") && (
          <p>
            {french
              ? "Liste indisponible. Réessaie."
              : "List unavailable. Try again."}
          </p>
        )}
        {(list?.state === "not-visible" ||
          (list?.state === "listed" && list.rules.length === 0)) && (
          <p>
            {french
              ? "Aucune règle suspendue accessible."
              : "No accessible suspended rules."}
          </p>
        )}
      </div>
      {list?.state === "listed" && list.rules.length > 0 && (
        <ul>
          {list.rules.map(({ ruleId, review }) => (
            <li key={ruleId}>
              <button type="button" onClick={() => onSelect(ruleId)}>
                {ruleId}
              </button>
              <p>
                <RuleReason reason={review.reason} french={french} />{" "}
                <RuleDue value={review.dueAt} french={french} />
              </p>
            </li>
          ))}
        </ul>
      )}
      {previous.length > 0 && current && (
        <button
          type="button"
          onClick={() => {
            if (request?.source !== source) return;
            const after = previous.at(-1);
            onReset();
            setPrevious((stack) => stack.slice(0, -1));
            setRequest(after ? { source, after } : { source });
          }}
        >
          {french ? "Page précédente" : "Previous page"}
        </button>
      )}
      {list?.state === "listed" && list.next && (
        <button
          type="button"
          onClick={() => {
            if (list.next && request?.source === source) {
              onReset();
              setPrevious((stack) => [...stack, request.after ?? null]);
              setRequest({ source, after: list.next });
            }
          }}
        >
          {french ? "Page suivante" : "Next page"}
        </button>
      )}
    </section>
  );
}

type ReviewRequest = { ruleId: string };

export function DemoMonitoringRuleReview({ french }: { french: boolean }) {
  const [id, setId] = useState("");
  const [source, setSource] = useState("");
  const [inventoryRevision, setInventoryRevision] = useState(0);
  const fromInventory = useRef<ReviewRequest | undefined>(undefined);
  const onReviewSettled = useCallback(
    (completed: ReviewRequest, value: Review | null) => {
      if (completed !== fromInventory.current || value?.state === "suspended")
        return;
      fromInventory.current = undefined;
      setId("");
      setInventoryRevision((value) => value + 1);
    },
    [],
  );
  const { request, setRequest, current } = useDemoMonitoringPreview<
    ReviewRequest,
    Review
  >(demoMonitoringRuleReviewPath, readReview, onReviewSettled);
  const result = current?.result;
  const valid = isRuleId(id);
  return (
    <>
      <RuleInventory
        key={inventoryRevision}
        french={french}
        source={source}
        setSource={setSource}
        refreshRequired={inventoryRevision > 0}
        onSelect={(ruleId) => {
          const selected = { ruleId };
          fromInventory.current = selected;
          setId(ruleId);
          setRequest(selected);
        }}
        onReset={() => {
          fromInventory.current = undefined;
          setId("");
          setRequest(undefined);
        }}
      />
      <section
        className="demo-works"
        aria-label={french ? "Règle suspendue" : "Suspended rule"}
      >
        <h2>
          {french ? "Examiner une règle suspendue" : "Review a suspended rule"}
        </h2>
        <p>
          {french
            ? "Diagnostic de recette en lecture seule."
            : "Read-only fixture diagnostic."}
        </p>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) {
              const selected = { ruleId: id };
              if (fromInventory.current?.ruleId === id)
                fromInventory.current = selected;
              setRequest(selected);
            }
          }}
        >
          <label>
            {french ? "Identifiant exact de la règle" : "Exact rule ID"}{" "}
            <input
              value={id}
              maxLength={128}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                fromInventory.current = undefined;
                setRequest(undefined);
                setId(event.target.value);
              }}
            />
          </label>{" "}
          <button type="submit" disabled={!valid}>
            {french ? "Examiner" : "Review"}
          </button>
        </form>
        <div role="status">
          {request !== undefined &&
            current === undefined &&
            (french ? "Lecture en cours…" : "Reading…")}
          {current !== undefined &&
            (result === null || result?.state === "unavailable") && (
              <p>
                {french
                  ? "Diagnostic indisponible. Réessaie."
                  : "Review unavailable. Try again."}
              </p>
            )}
          {result?.state === "not-visible" && (
            <p>
              {french
                ? "Règle introuvable ou inaccessible."
                : "Rule not found or inaccessible."}
            </p>
          )}
          {result?.state === "suspended" && (
            <>
              <p>
                <RuleReason reason={result.reason} french={french} />
              </p>
              <p>
                <RuleDue value={result.dueAt} french={french} />
              </p>
              <p>
                {french
                  ? "Suivi enregistré à la création : "
                  : "Monitoring recorded at creation: "}
                {result.initialMonitored
                  ? french
                    ? "actif"
                    : "on"
                  : french
                    ? "inactif"
                    : "off"}
                {" · "}
                {french
                  ? "Suivi prévu par la règle : "
                  : "Monitoring intended by the rule: "}
                {result.desiredMonitored
                  ? french
                    ? "actif"
                    : "on"
                  : french
                    ? "inactif"
                    : "off"}
              </p>
              <p>
                {result.suspensionObservedAt === null ? (
                  french ? (
                    "Date de suspension inconnue."
                  ) : (
                    "Suspension date unknown."
                  )
                ) : (
                  <>
                    {french
                      ? "Suspension enregistrée le "
                      : "Suspension recorded on "}
                    <UtcTime
                      value={result.suspensionObservedAt}
                      french={french}
                    />
                  </>
                )}
              </p>
              {result.source === "disabled" && (
                <p>
                  {french
                    ? "La source est désactivée."
                    : "The source is disabled."}
                </p>
              )}
              {result.access === "read-only-recorded" && (
                <p>
                  {french
                    ? "Le droit actuel est limité à la lecture."
                    : "The current grant is read-only."}
                </p>
              )}
              {result.condition && (
                <ConditionSummary
                  condition={result.condition}
                  french={french}
                />
              )}
              <p>
                {french
                  ? "État externe non vérifié. Aucune reprise lancée."
                  : "External state not checked. Nothing was resumed."}
              </p>
            </>
          )}
        </div>
      </section>
    </>
  );
}
