import { createRoot } from "react-dom/client";
import { ListsView } from "./lists-view";
import {
  acceptLists,
  emptyListsState,
  nextListsSelection,
  rejectLists,
  selectLists,
  type ListsAction,
} from "./lists-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing personal lists view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyListsState>, ListsAction>({
  name: "ArrPilot personal lists",
  hostTool: "read_personal_lists",
  timeout: 10000,
  empty: emptyListsState,
  select: selectLists,
  accept: acceptLists,
  reject: rejectLists,
  next: nextListsSelection,
  render(state, language, canNavigate, action) {
    root.render(
      <ListsView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
