import { createRoot } from "react-dom/client";
import {
  createPreparationModel,
  emptyPreparationState,
  type PreparationState,
  type PreparationSelection,
  type PreparationKind,
} from "./preparation-model";
import { PreparationView } from "./preparation-view";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing preparation view root");
const mode = element.dataset.preparationKind;
if (mode !== "movie" && mode !== "series")
  throw Error("Invalid preparation view kind");
const kind: PreparationKind = mode;
const root = createRoot(element);
mountReadOnlyApp<PreparationState, PreparationSelection>({
  name:
    kind === "movie"
      ? "ArrPilot movie preparation"
      : "ArrPilot series preparation",
  hostTool:
    kind === "movie" ? "prepare_movie_addition" : "prepare_series_addition",
  timeout: 30000,
  empty: emptyPreparationState,
  ...createPreparationModel(kind),
  render(state, language, canNavigate, action) {
    root.render(
      <PreparationView
        kind={kind}
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
