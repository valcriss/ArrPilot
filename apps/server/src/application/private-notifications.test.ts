import { expect, test } from "vitest";
import {
  notificationEvent,
  matchesNotificationEvents,
} from "./private-notifications.js";
const source = "arr-abcdefab-1234-1234-1234-123456789abc",
  now = 1800000000000;
const event = {
  id: "bbb00000-1000-4000-8000-000000000001",
  source,
  category: "calendar",
  code: "calendar-date-changed",
  transition: "available",
  severity: "info",
  observedAtMs: now,
  candidateVersion: null,
  readAtMs: null,
  calendarDetail: {
    mediaKind: "episode",
    nativeId: 12,
    seriesId: 7,
    seasonNumber: 2,
    episodeNumber: 8,
    label: "Fixture episode",
    dateKind: "air",
    previousDate: "2027-01-15T10:00:00.000Z",
    currentDate: "2027-01-16T10:00:00.000Z",
  },
};
test("MCP and Web calendar output rejects false evidence, crossed source and noncalendar details", () => {
  const parsed = notificationEvent.parse(event);
  expect(matchesNotificationEvents([parsed], source, now)).toBe(true);
  expect(
    matchesNotificationEvents(
      [parsed],
      "arr-00000000-0000-0000-0000-000000000000",
      now,
    ),
  ).toBe(false);
  expect(matchesNotificationEvents([parsed], source, now - 1)).toBe(false);
  expect(matchesNotificationEvents([parsed, parsed], source, now)).toBe(false);
  for (const patch of [
    { category: "health" },
    { code: "native-health-warning" },
    { transition: "opened" },
    { calendarDetail: undefined },
    {
      calendarDetail: {
        ...event.calendarDetail,
        currentDate: event.calendarDetail.previousDate,
      },
    },
    { calendarDetail: { ...event.calendarDetail, dateKind: "cinema" } },
  ])
    expect(
      matchesNotificationEvents(
        [notificationEvent.parse({ ...event, ...patch })],
        source,
        now,
      ),
    ).toBe(false);
  expect(
    notificationEvent.safeParse({
      ...event,
      calendarDetail: { ...event.calendarDetail, label: "fixture\u0000" },
    }).success,
  ).toBe(false);
  expect(
    notificationEvent.safeParse({
      ...event,
      calendarDetail: { ...event.calendarDetail, seriesId: null },
    }).success,
  ).toBe(false);
  expect(
    notificationEvent.safeParse({
      ...event,
      calendarDetail: { ...event.calendarDetail, currentDate: "2027-02-31" },
    }).success,
  ).toBe(false);
  const file = notificationEvent.parse({
    ...event,
    code: "episode-file-available",
    calendarDetail: {
      ...event.calendarDetail,
      dateKind: null,
      previousDate: null,
      currentDate: null,
    },
  });
  expect(matchesNotificationEvents([file], source, now)).toBe(true);
  expect(
    matchesNotificationEvents(
      [notificationEvent.parse({ ...file, code: "movie-file-available" })],
      source,
      now,
    ),
  ).toBe(false);
});

test("security alert is scoped only to global system admin read, with no sensitive fields", () => {
  const security = notificationEvent.parse({
    id: event.id,
    source: null,
    category: "system",
    code: "web-password-throttled",
    transition: "opened",
    severity: "warning",
    observedAtMs: now,
    candidateVersion: null,
    readAtMs: null,
  });
  expect(matchesNotificationEvents([security], null, now)).toBe(true);
  expect(
    matchesNotificationEvents([{ ...security, source }], source, now),
  ).toBe(false);
  expect(
    matchesNotificationEvents([{ ...security, severity: "info" }], null, now),
  ).toBe(false);
});

test("download condition notifications cannot impersonate health recovery or expose calendar details", () => {
  const base = notificationEvent.parse({
    id: event.id,
    source,
    category: "download",
    code: "download-queue-blocked",
    transition: "condition-ended",
    severity: "info",
    observedAtMs: now,
    candidateVersion: null,
    readAtMs: null,
  });
  expect(matchesNotificationEvents([base], source, now)).toBe(true);
  for (const patch of [
    { category: "health" },
    { transition: "closed" },
    { severity: "warning" },
    { calendarDetail: event.calendarDetail },
    { code: "source-incident" },
  ])
    expect(
      matchesNotificationEvents(
        [notificationEvent.parse({ ...base, ...patch })],
        source,
        now,
      ),
    ).toBe(false);
});
