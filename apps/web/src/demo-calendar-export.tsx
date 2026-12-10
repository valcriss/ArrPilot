import {
  demoCalendarPath,
  filterDemoCalendar,
  readDemoCalendar,
  serializeDemoCalendarIcs,
  type DemoCalendar,
  type DemoCalendarKind,
} from "@arrpilot/core";
import { useEffect, useRef, useState } from "react";
import type { Copy } from "./i18n";

export async function fetchDemoCalendar(
  signal: AbortSignal,
): Promise<DemoCalendar | null> {
  const reply = await fetch(demoCalendarPath, {
    signal,
    cache: "no-store",
    credentials: "same-origin",
    redirect: "error",
  });
  return reply.ok ? readDemoCalendar(await reply.json()) : null;
}

function download(content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/calendar;charset=utf-8" }),
  );
  const link = document.createElement("a");
  try {
    link.href = url;
    link.download = "arrpilot-agenda-demo.ics";
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

export function DemoCalendarExport({
  t,
  labels,
  selection,
  enabled,
}: {
  t: Copy;
  labels: Readonly<Record<DemoCalendarKind, string>>;
  selection: NonNullable<Parameters<typeof filterDemoCalendar>[1]>;
  enabled: boolean;
}) {
  const pending = useRef<AbortController | null>(null);
  const [state, setState] = useState<
    "working" | "empty" | "error" | "saved" | null
  >(null);
  useEffect(() => () => pending.current?.abort(), []);
  async function exportSelection() {
    if (pending.current !== null || !enabled) return;
    const controller = new AbortController();
    pending.current = controller;
    setState("working");
    try {
      // The visible rows may predate a grant change. A new authorized
      // observation is mandatory; the on-screen response is never exported.
      const current = await fetchDemoCalendar(controller.signal);
      if (controller.signal.aborted) return;
      if (current === null) {
        setState("error");
        return;
      }
      const result = serializeDemoCalendarIcs(
        filterDemoCalendar(current, selection),
        new Date().toISOString(),
        labels,
      );
      if (result === null) {
        setState("empty");
        return;
      }
      download(result);
      setState("saved");
    } catch {
      if (!controller.signal.aborted) setState("error");
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }
  return (
    <div className="demo-calendar-export">
      <button
        type="button"
        className="link"
        disabled={!enabled || state === "working"}
        onClick={() => void exportSelection()}
      >
        {t("demoCalendarExport")}
      </button>
      {state === "working" && (
        <p role="status">{t("demoCalendarExportChecking")}</p>
      )}
      {state === "saved" && (
        <p role="status">{t("demoCalendarExportStarted")}</p>
      )}
      {state === "empty" && <p role="status">{t("demoCalendarExportEmpty")}</p>}
      {state === "error" && <p role="alert">{t("demoCalendarExportError")}</p>}
    </div>
  );
}
