import { createRoot } from "react-dom/client";
import { DiagnosticsView } from "./diagnostics-view";
import {
  acceptDiagnostics,
  emptyDiagnosticsState,
  nextDiagnosticsSelection,
  rejectDiagnostics,
  selectDiagnostics,
  type DiagnosticsAction,
} from "./diagnostics-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing diagnostics view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyDiagnosticsState>, DiagnosticsAction>({
  name: "ArrPilot diagnostics",
  hostTool: "diagnose_instances",
  timeout: 10000,
  empty: emptyDiagnosticsState,
  select: selectDiagnostics,
  accept: acceptDiagnostics,
  reject: rejectDiagnostics,
  next: nextDiagnosticsSelection,
  render(state, language, canNavigate, action) {
    root.render(
      <DiagnosticsView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
