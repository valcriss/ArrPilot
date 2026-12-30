import { createRoot } from "react-dom/client";
import { HealthView } from "./health-view";
import {
  acceptHealth,
  emptyHealthState,
  nextHealthSelection,
  rejectHealth,
  selectHealth,
  type HealthAction,
} from "./health-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing health view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyHealthState>, HealthAction>({
  name: "ArrPilot supervision",
  hostTool: "get_instance_health",
  timeout: 10000,
  empty: emptyHealthState,
  select: selectHealth,
  accept: acceptHealth,
  reject: rejectHealth,
  next: nextHealthSelection,
  render(state, language, canNavigate, action) {
    root.render(
      <HealthView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
