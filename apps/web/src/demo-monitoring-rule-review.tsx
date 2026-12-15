import {
  demoMonitoringRuleReviewPath,
  demoMonitoringRuleListPath,
  demoSourceIdPattern,
} from "@arrpilot/core";
import { useState } from "react";
import { useDemoMonitoringPreview } from "./use-demo-monitoring-preview";

type Review =
  | { state: "not-visible" | "unavailable" }
  | {
      state: "suspended";
      reason: "restored" | "operator";
      suspensionObservedAt: string | null;
      source: "disabled" | "enabled";
      access: "read-only-recorded" | "write-recorded";
    };

function readReview(value: unknown): Review | null {
  if (typeof value !== "object" || value === null || !("state" in value))
    return null;
  if (value.state === "not-visible" || value.state === "unavailable")
    return { state: value.state };
  if (
    value.state !== "suspended" ||
    !("suspensionObservedAt" in value) ||
    (value.suspensionObservedAt !== null &&
      (typeof value.suspensionObservedAt !== "string" ||
        !Number.isFinite(Date.parse(value.suspensionObservedAt)) ||
        new Date(value.suspensionObservedAt).toISOString() !==
          value.suspensionObservedAt)) ||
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
  return {
    state: value.state,
    reason: value.reason,
    suspensionObservedAt: value.suspensionObservedAt,
    source: value.source,
    access: value.access,
  };
}

type Anchor = { dueMs: number; ruleId: string };
type ListRequest = { source: string; after?: Anchor };
type ListResult =
  | { state: "not-visible" | "unavailable" }
  | { state: "listed"; rules: string[]; next: Anchor | null };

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
  const rules: string[] = [];
  for (const row of value.rules as unknown[]) {
    if (
      typeof row !== "object" ||
      row === null ||
      !("ruleId" in row) ||
      !isRuleId(row.ruleId) ||
      readReview(row)?.state !== "suspended"
    )
      return null;
    rules.push(row.ruleId);
  }
  let next: Anchor | null = null;
  if (value.next !== null) {
    const anchor = value.next;
    if (
      typeof anchor !== "object" ||
      !anchor ||
      !("ruleId" in anchor) ||
      !isRuleId(anchor.ruleId) ||
      anchor.ruleId !== rules.at(-1) ||
      !("dueMs" in anchor) ||
      typeof anchor.dueMs !== "number" ||
      !Number.isSafeInteger(anchor.dueMs) ||
      anchor.dueMs < 1 ||
      anchor.dueMs > 8_640_000_000_000_000
    )
      return null;
    next = { dueMs: anchor.dueMs, ruleId: anchor.ruleId };
  }
  return { state: "listed", rules, next };
}

function RuleInventory({
  french,
  onSelect,
  onReset,
}: {
  french: boolean;
  onSelect: (id: string) => void;
  onReset: () => void;
}) {
  const [source, setSource] = useState("");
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
            setRequest({ source });
          }
        }}
      >
        <label>
          {french ? "Identifiant de la source" : "Source ID"}{" "}
          <input
            value={source}
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setSource(event.target.value);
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
          {list.rules.map((id) => (
            <li key={id}>
              <button type="button" onClick={() => onSelect(id)}>
                {id}
              </button>
            </li>
          ))}
        </ul>
      )}
      {list?.state === "listed" && list.next && (
        <button
          type="button"
          onClick={() => {
            if (list.next && request?.source === source) {
              onReset();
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

export function DemoMonitoringRuleReview({ french }: { french: boolean }) {
  const [id, setId] = useState("");
  const { request, setRequest, current } = useDemoMonitoringPreview(
    demoMonitoringRuleReviewPath,
    readReview,
  );
  const result = current?.result;
  const valid = isRuleId(id);
  return (
    <>
      <RuleInventory
        french={french}
        onSelect={(ruleId) => {
          setId(ruleId);
          setRequest({ ruleId });
        }}
        onReset={() => {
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
            if (valid) setRequest({ ruleId: id });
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
                {result.reason === "restored"
                  ? french
                    ? "Suspendue après restauration."
                    : "Suspended after restoration."
                  : french
                    ? "Suspendue par un opérateur."
                    : "Suspended by an operator."}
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
                    <time dateTime={result.suspensionObservedAt}>
                      {new Intl.DateTimeFormat(french ? "fr-FR" : "en-GB", {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "UTC",
                      }).format(new Date(result.suspensionObservedAt))}{" "}
                      UTC
                    </time>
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
