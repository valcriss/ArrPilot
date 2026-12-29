import { createRoot } from "react-dom/client";
import { CalendarView } from "./calendar-view";
import {
  acceptCalendar,
  emptyCalendarState,
  nextCalendarSelection,
  rejectCalendar,
  selectCalendar,
  type CalendarAction,
} from "./calendar-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";

const element = document.getElementById("root");
if (!element) throw Error("Missing calendar view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyCalendarState>, CalendarAction>({
  name: "ArrPilot calendar",
  hostTool: "get_grouped_calendar",
  timeout: 28000,
  empty: emptyCalendarState,
  select: selectCalendar,
  accept: acceptCalendar,
  reject: rejectCalendar,
  next: nextCalendarSelection,
  render(state, language, canNavigate, action) {
    root.render(
      <CalendarView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
