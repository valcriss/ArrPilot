import { useEffect, useRef, useState } from "react";
import type { Copy, Message } from "./i18n";

const steps = {
  discovery: "demoMcpCheckDiscovery",
  protectedRead: "demoMcpCheckProtected",
  catalogueRead: "demoMcpCheckCatalogue",
} as const satisfies Record<string, Message>;
const status = {
  passed: "demoMcpCheckPassed",
  failed: "demoMcpCheckFailed",
  not_run: "demoMcpCheckSkipped",
} as const satisfies Record<string, Message>;
type Step = keyof typeof steps;
type Outcome = keyof typeof status;
type Result = { stage: Step; outcome: Outcome };

function readSteps(input: unknown): Result[] {
  if (
    !input ||
    typeof input !== "object" ||
    !("environment" in input) ||
    input.environment !== "local_fixture" ||
    !("realHost" in input) ||
    input.realHost !== "not_tested" ||
    !("results" in input) ||
    !Array.isArray(input.results) ||
    input.results.length !== Object.keys(steps).length
  )
    throw new Error("Invalid local diagnostic");
  const rows: unknown[] = input.results;
  return (Object.keys(steps) as Step[]).map((stage, index) => {
    const row = rows[index];
    if (
      !row ||
      typeof row !== "object" ||
      !("stage" in row) ||
      row.stage !== stage ||
      !("outcome" in row) ||
      (row.outcome !== "passed" &&
        row.outcome !== "failed" &&
        row.outcome !== "not_run")
    )
      throw new Error("Invalid local diagnostic stage");
    return { stage, outcome: row.outcome };
  });
}

export function DemoMcpConnectionCheck({ t }: { t: Copy }) {
  const [results, setResults] = useState<Result[]>([]);
  const [state, setState] = useState<
    "idle" | "running" | "complete" | "unavailable"
  >("idle");
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  function run() {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setResults([]);
    setState("running");
    void fetch("/api/v1/demo/mcp/connection-check", {
      credentials: "same-origin",
      mode: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    })
      .then(async (reply) => {
        if (!reply.ok) throw new Error("Local diagnostic unavailable");
        const next = readSteps(await reply.json());
        if (!controller.signal.aborted) {
          setResults(next);
          setState("complete");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setState("unavailable");
      })
      .finally(() => {
        if (active.current === controller) active.current = null;
      });
  }

  return (
    <section
      className="arr-panel demo-oauth-grants"
      aria-labelledby="demo-mcp-check-heading"
    >
      <div className="arr-panel-head">
        <div>
          <h2 id="demo-mcp-check-heading">{t("demoMcpCheckTitle")}</h2>
          <p>{t("demoMcpCheckNotice")}</p>
        </div>
      </div>
      <button type="button" disabled={state === "running"} onClick={run}>
        {t("demoMcpCheckRun")}
      </button>
      {state === "running" && <p role="status">{t("demoOAuthLoading")}</p>}
      {state === "unavailable" && (
        <p role="alert">{t("demoMcpCheckUnavailable")}</p>
      )}
      {state === "complete" && (
        <ul aria-label={t("demoMcpCheckResults")} aria-live="polite">
          {results.map(({ stage, outcome }) => (
            <li key={stage}>
              {t(steps[stage])} : {t(status[outcome])}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
