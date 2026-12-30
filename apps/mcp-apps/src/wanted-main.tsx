import { createRoot } from "react-dom/client";
import { WantedView } from "./wanted-view";
import {
  acceptWanted,
  emptyWantedState,
  nextWantedSelection,
  rejectWanted,
  selectWanted,
  type WantedAction,
} from "./wanted-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing wanted view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyWantedState>, WantedAction>({
  name: "ArrPilot wanted media",
  hostTool: "read_local_arr_wanted_page",
  timeout: 16000,
  empty: emptyWantedState,
  select: selectWanted,
  accept: acceptWanted,
  reject: rejectWanted,
  next: nextWantedSelection,
  render(state, language, canNavigate, action) {
    root.render(
      <WantedView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
