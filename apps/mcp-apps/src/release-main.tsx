import { createRoot } from "react-dom/client";
import { ReleaseView } from "./release-view";
import {
  acceptRelease,
  emptyReleaseState,
  nextReleaseSelection,
  rejectRelease,
  selectRelease,
  type ReleaseAction,
  type ReleaseState,
} from "./release-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing release observation root");
const root = createRoot(element);
mountReadOnlyApp<ReleaseState, ReleaseAction>({
  name: "ArrPilot release observations",
  hostTool: "search_local_arr_release_page",
  timeout: 10000,
  empty: emptyReleaseState,
  select: selectRelease,
  accept: acceptRelease,
  reject: rejectRelease,
  next: nextReleaseSelection,
  render(state, language, canNavigate, action) {
    root.render(
      <ReleaseView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
