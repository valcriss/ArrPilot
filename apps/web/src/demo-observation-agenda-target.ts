import {
  demoInboxItemKey,
  projectDemoObservationInbox,
  type DemoCalendarEvent,
} from "@arrpilot/core";
import type { DemoObservationReadView } from "./demo-observation-read-client";

export function resolveDemoObservationAgendaTarget(
  view: DemoObservationReadView,
  id: string,
) {
  const { calendar, marks } = view;
  const item = projectDemoObservationInbox(calendar, {
    kind: "schedule-changed",
    includeUnmonitored: true,
  }).items.find((row) => marks.get(demoInboxItemKey(row))?.id === id);
  if (item?.kind !== "schedule-changed") return null;
  let target: {
    event: DemoCalendarEvent;
    copy: DemoCalendarEvent["copies"][number];
  } | null = null;
  for (const event of calendar.events) {
    if (
      event.kind !== item.eventKind ||
      event.date !== item.after.date ||
      event.season !== item.season ||
      event.episode !== item.episode
    )
      continue;
    for (const copy of event.copies) {
      if (
        copy.source !== item.source ||
        copy.mediaId !== item.mediaId ||
        (copy.nativeEpisodeId ?? null) !== item.nativeEpisodeId ||
        copy.broadcastAt !== item.after.broadcastAt ||
        copy.previousSchedule?.date !== item.before.date ||
        copy.previousSchedule.broadcastAt !== item.before.broadcastAt
      )
        continue;
      if (target !== null) return null;
      target = { event, copy };
    }
  }
  if (target === null) return null;
  // Do not return the grouped event (other copies may share it).
  return {
    date: item.after.date,
    kind: target.event.kind,
    season: target.event.season,
    episode: target.event.episode,
    copy: target.copy,
  };
}
