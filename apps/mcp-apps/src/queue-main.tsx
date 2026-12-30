import { createRoot } from "react-dom/client";
import { QueueView } from "./queue-view";
import {
  acceptQueue,
  emptyQueueState,
  nextQueueSelection,
  rejectQueue,
  selectQueue,
  type QueueAction,
} from "./queue-model";
import { mountReadOnlyApp } from "./read-only-app";
import "./styles.css";
const element = document.getElementById("root");
if (!element) throw Error("Missing download queue view root");
const root = createRoot(element);
mountReadOnlyApp<ReturnType<typeof emptyQueueState>, QueueAction>({
  name: "ArrPilot download queue",
  hostTool: "read_local_arr_download_queue",
  timeout: 10000,
  empty: emptyQueueState,
  select: selectQueue,
  accept: acceptQueue,
  reject: rejectQueue,
  next: nextQueueSelection,
  render(state, language, canNavigate, action) {
    root.render(
      <QueueView
        state={state}
        language={language}
        canNavigate={canNavigate}
        action={action}
      />,
    );
  },
});
