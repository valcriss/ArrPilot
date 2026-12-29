import { createRoot } from "react-dom/client";
import { LibraryView } from "./library-view";
import {
  acceptLibrary,
  emptyLibraryState,
  nextLibrarySelection,
  rejectLibrary,
  selectLibrary,
  type LocalAction,
} from "./library-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";

const element = document.getElementById("root");
if (!element) throw Error("Missing library view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyLibraryState>, LocalAction>({
  name: "ArrPilot library",
  hostTool: "get_library_summary",
  timeout: 14000,
  empty: emptyLibraryState,
  select: selectLibrary,
  accept: acceptLibrary,
  reject: rejectLibrary,
  next: nextLibrarySelection,
  render(state, language, canNavigate, action) {
    root.render(
      <LibraryView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
