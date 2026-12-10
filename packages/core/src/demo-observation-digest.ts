import {
  demoInboxKinds,
  type DemoInboxKind,
  type DemoObservationInbox,
} from "./demo-observation-inbox.js";

export const defaultDemoDigestExamples = 2;
export const maxDemoDigestExamples = 8;
type Observation = DemoObservationInbox["items"][number];

type DigestGroup = {
  source: string;
  kind: DemoInboxKind;
  count: number;
  examples: Observation[];
};

export type DemoObservationDigest = {
  basis: "latest-comparable-pair";
  coverage: DemoObservationInbox["coverage"];
  sources: DemoObservationInbox["sources"];
  total: number | null;
  omittedExamples: number;
  groups: DigestGroup[];
};

/** Aggregate the already-authorized inbox, without assigning observations to
 * a historical interval or changing its observation/read state. */
export function summarizeDemoObservationDigest(
  inbox: DemoObservationInbox,
  exampleLimit = defaultDemoDigestExamples,
): DemoObservationDigest {
  const limit = Number.isSafeInteger(exampleLimit)
    ? Math.max(0, Math.min(exampleLimit, maxDemoDigestExamples))
    : defaultDemoDigestExamples;
  const { coverage, sources, items } = inbox;
  const base = { basis: "latest-comparable-pair" as const, coverage, sources };
  if (coverage !== "complete" && coverage !== "partial")
    return { ...base, total: null, omittedExamples: 0, groups: [] };
  const authorized = new Set(
    sources.filter((row) => row.compared).map(({ id }) => id),
  );
  const places = new Map<
    string,
    { group: DigestGroup; candidates: Observation[] }
  >();
  let total = 0;
  for (const item of items) {
    if (!authorized.has(item.source)) continue;
    const key = item.kind + ":" + item.source;
    let entry = places.get(key);
    if (entry === undefined) {
      entry = {
        group: { source: item.source, kind: item.kind, count: 0, examples: [] },
        candidates: [],
      };
      places.set(key, entry);
    }
    entry.group.count++;
    total++;
    if (entry.candidates.length < limit) entry.candidates.push(item);
  }
  const sorted = [...places.values()].sort((a, b) => {
    const order =
      demoInboxKinds.indexOf(a.group.kind) -
      demoInboxKinds.indexOf(b.group.kind);
    return (
      order ||
      (a.group.source < b.group.source
        ? -1
        : a.group.source > b.group.source
          ? 1
          : 0)
    );
  });
  // Take one example from each group before adding a second example to any.
  let shown = 0;
  for (let index = 0; index < limit && shown < limit; index++) {
    for (const { group, candidates } of sorted) {
      const item = candidates[index];
      if (item === undefined) continue;
      group.examples.push(item);
      if (++shown === limit) break;
    }
  }
  return {
    ...base,
    total,
    omittedExamples: total - shown,
    groups: sorted.map(({ group }) => group),
  };
}
