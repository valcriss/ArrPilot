import {
  demoSonarrMonitorChoices,
  demoSonarrSearchChoices,
  type DemoSonarrIntentPreview,
  type DemoSonarrIntentRequest,
} from "@arrpilot/core";
import type { Copy, Message } from "./i18n";

export function DemoSonarrIntentFields({
  t,
  intent,
  onChange,
}: {
  t: Copy;
  intent: DemoSonarrIntentRequest;
  onChange: (choice: DemoSonarrIntentRequest) => void;
}) {
  return (
    <>
      <label>
        {t("demoSonarrIntentMonitor")}{" "}
        <select
          value={intent.monitor ?? ""}
          onChange={(event) => {
            const monitor = demoSonarrMonitorChoices.find(
              (value) => value === event.target.value,
            );
            onChange({ ...intent, monitor });
          }}
        >
          <option value="">{t("demoSonarrIntentUnspecified")}</option>
          <option value="scope">{t("demoSonarrIntentScope")}</option>
          <option value="none">{t("demoSonarrIntentUnmonitored")}</option>
        </select>
      </label>
      <label>
        {t("demoSonarrIntentSearch")}{" "}
        <select
          value={intent.search ?? ""}
          onChange={(event) => {
            const search = demoSonarrSearchChoices.find(
              (value) => value === event.target.value,
            );
            onChange({ ...intent, search });
          }}
        >
          <option value="">{t("demoSonarrIntentUnspecified")}</option>
          <option value="now">{t("demoSonarrIntentNow")}</option>
          <option value="later">{t("demoSonarrIntentLater")}</option>
          <option value="none">{t("demoSonarrIntentNoSearch")}</option>
        </select>
      </label>
    </>
  );
}
const stateMessage = {
  conflict: "demoSonarrIntentConflict",
  "needs-intent": "demoSonarrIntentMissing",
  "needs-scope": "demoSonarrIntentScopeMissing",
  unavailable: "demoSonarrIntentUnavailable",
  consultative: "demoSonarrIntentConsultative",
} satisfies Record<DemoSonarrIntentPreview["state"], Message>;

export function DemoSonarrIntentSummary({
  t,
  preview,
}: {
  t: Copy;
  preview: DemoSonarrIntentPreview;
}) {
  return <p>{t(stateMessage[preview.state])}</p>;
}
