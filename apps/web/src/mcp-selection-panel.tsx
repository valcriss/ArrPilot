import { Button, Panel } from "@arrpilot/ui";
import { useId, useRef, useState } from "react";
import type { Copy } from "./i18n";
import {
  matchLabel,
  previewSearch,
  previewSelection,
  searchNotice,
  textFallback,
  type SearchState,
} from "./mcp-selection";

export function McpSelectionPanel({ t }: { t: Copy }) {
  const group = useId();
  const scenarioSelect = useRef<HTMLSelectElement>(null);
  const [state, setState] = useState<SearchState>("ambiguous");
  const [id, setId] = useState<string>();
  const result = previewSearch(state);
  const picked = previewSelection(state, id);
  function restart(next: SearchState) {
    setId(undefined);
    setState(next);
  }
  return (
    <Panel title={t("mcpSelection")} note={t("mcpSelectionNote")}>
      <div className="selection">
        <div className="selection-controls">
          <label>
            {t("mcpScenario")}
            <select
              ref={scenarioSelect}
              value={state}
              onChange={(event) => {
                const next = event.target.value;
                if (
                  next === "ambiguous" ||
                  next === "partial" ||
                  next === "expired"
                )
                  restart(next);
              }}
            >
              <option value="ambiguous">{t("mcpTwoMatches")}</option>
              <option value="partial">{t("partial")}</option>
              <option value="expired">{t("mcpExpiredScenario")}</option>
            </select>
          </label>
          {state === "expired" && (
            <Button
              onClick={() => {
                scenarioSelect.current?.focus();
                restart("ambiguous");
              }}
            >
              {t("mcpRefresh")}
            </Button>
          )}
        </div>
        <p className="selection-message" role="status">
          {t(searchNotice[state])}
        </p>
        {result.data.matches.length > 0 && (
          <fieldset>
            <legend>{t("chooseMatch")}</legend>
            {result.data.matches.map((match) => (
              <label className="line" key={match.id}>
                <input
                  type="radio"
                  name={group}
                  checked={picked?.id === match.id}
                  onChange={() => setId(match.id)}
                />
                <span>{matchLabel(match, t)}</span>
              </label>
            ))}
          </fieldset>
        )}
        <output>
          {picked
            ? t("mcpPicked", { title: matchLabel(picked, t) })
            : t("notSelected")}
        </output>
        <details>
          <summary>{t("mcpText")}</summary>
          <pre>{textFallback(state, t, id)}</pre>
        </details>
        <details>
          <summary>{t("structured")}</summary>
          <pre>{JSON.stringify({ structuredContent: result }, null, 2)}</pre>
        </details>
      </div>
    </Panel>
  );
}
