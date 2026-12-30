import { createRoot } from "react-dom/client";
import { QualityView } from "./quality-view";
import {
  acceptQuality,
  emptyQualityState,
  nextQualitySelection,
  rejectQuality,
  selectQuality,
  type QualityAction,
} from "./quality-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing quality view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyQualityState>, QualityAction>({
  name: "ArrPilot native quality profiles",
  hostTool: "read_local_arr_quality_profiles",
  timeout: 10000,
  empty: emptyQualityState,
  select: selectQuality,
  accept: acceptQuality,
  reject: rejectQuality,
  next: nextQualitySelection,
  render(state, language, canNavigate, action) {
    root.render(
      <QualityView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
