import {
  demoInboxItemKey,
  demoInboxReadPath,
  projectDemoObservationInbox,
  readDemoCalendar,
  readDemoComparisonHistory,
  type DemoComparison,
  type DemoCalendar,
} from "@arrpilot/core";

type Mark = { id: string; read: boolean };
export type DemoObservationReadView = {
  csrf: string;
  calendar: DemoCalendar;
  marks: Map<string, Mark>;
  history: DemoComparison[] | null;
};
const token = /^[A-Za-z0-9_-]{43}$/u;
const fetchOptions = {
  credentials: "same-origin",
  cache: "no-store",
  redirect: "error",
  mode: "same-origin",
} as const;

export async function fetchDemoObservationReadView(
  signal: AbortSignal,
): Promise<DemoObservationReadView> {
  const response = await fetch(demoInboxReadPath, { ...fetchOptions, signal });
  if (!response.ok) throw new Error("Observation state unavailable");
  const value: unknown = await response.json();
  if (typeof value !== "object" || value === null)
    throw new Error("Invalid observation state");
  const {
    csrf,
    calendar: raw,
    marks: rows,
    history,
  } = value as Record<string, unknown>;
  const calendar = readDemoCalendar(raw);
  if (
    typeof csrf !== "string" ||
    !token.test(csrf) ||
    calendar === null ||
    !Array.isArray(rows)
  )
    throw new Error("Invalid observation state");
  const keySet = new Set(
    projectDemoObservationInbox(calendar, {
      includeUnmonitored: true,
    }).items.map(demoInboxItemKey),
  );
  if (rows.length !== keySet.size)
    throw new Error("Incomplete observation state");
  const marks = new Map<string, Mark>();
  const ids = new Set<string>();
  for (const row of rows as unknown[]) {
    if (typeof row !== "object" || row === null)
      throw new Error("Invalid observation mark");
    const { id, key, read } = row as Record<string, unknown>;
    if (
      typeof id !== "string" ||
      !token.test(id) ||
      ids.has(id) ||
      typeof key !== "string" ||
      !keySet.delete(key) ||
      typeof read !== "boolean"
    )
      throw new Error("Invalid observation mark");
    marks.set(key, { id, read });
    ids.add(id);
  }
  return { csrf, calendar, marks, history: readDemoComparisonHistory(history) };
}

export async function markDemoObservationRead(
  csrf: string,
  ids: readonly string[],
  signal: AbortSignal,
) {
  const response = await fetch(demoInboxReadPath, {
    ...fetchOptions,
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
    body: JSON.stringify(ids.length === 1 ? { id: ids[0] } : { ids }),
  });
  if (response.status !== 204) throw new Error("Observation cannot be marked");
}
