const stages = ["discovery", "protectedRead", "catalogueRead"] as const;
type Stage = (typeof stages)[number];

type Outcome = "passed" | "failed" | "not_run";
type Probe = () => Promise<boolean>;

/**
 * Summarizes an opt-in connection check supplied by a disposable fixture.
 * The caller owns the fixed test origin and the credentials; neither enters
 * the report. An incomplete local check never certifies a real host.
 */
export async function checkLocalFixtureMcpConnection(
  probes: Readonly<Record<Stage, Probe>>,
) {
  const results: { stage: Stage; outcome: Outcome }[] = [];
  let proceed = true;
  for (const stage of stages) {
    // Subsequent checks depend on the previous evidence. They are never called
    // after a failed prerequisite and therefore cannot be reported as passed.
    let outcome: Outcome = "not_run";
    if (proceed) {
      try {
        outcome = (await probes[stage]()) === true ? "passed" : "failed";
      } catch {
        outcome = "failed";
      }
    }
    proceed = outcome === "passed";
    results.push({ stage, outcome });
  }
  return {
    environment: "local_fixture" as const,
    realHost: "not_tested" as const,
    results,
  };
}
