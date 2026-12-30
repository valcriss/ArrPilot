import { createRoot } from "react-dom/client";
import {
  createLookupModel,
  emptyLookupState,
  nextLookupPage,
  type LookupAction,
  type LookupKind,
  type LookupState,
} from "./lookup-model";
import { LookupView } from "./lookup-view";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing lookup view root");
const mode = element.dataset.lookupKind;
if (mode !== "radarr" && mode !== "sonarr")
  throw Error("Invalid lookup view kind");
const kind: LookupKind = mode;
const model = createLookupModel(kind);
const root = createRoot(element);
mountReadOnlyApp<LookupState, LookupAction>({
  name:
    kind === "radarr" ? "ArrPilot movie metadata" : "ArrPilot series metadata",
  hostTool:
    kind === "radarr"
      ? "search_local_radarr_titles"
      : "search_local_sonarr_titles",
  timeout: 10000,
  empty: emptyLookupState,
  ...model,
  next: nextLookupPage,
  render(state, language, canNavigate, action) {
    root.render(
      <LookupView
        state={state}
        language={language}
        kind={kind}
        canNavigate={canNavigate}
        pageAction={action}
      />,
    );
  },
});
