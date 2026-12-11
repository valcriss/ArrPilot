import { useState, type ReactNode } from "react";
import {
  previewDemoDestination,
  type DemoHealthResult,
  type DemoMovieSettingsFacts,
} from "@arrpilot/core";
import type { Copy, Message } from "./i18n";
import { DemoDestinationSettings } from "./demo-destination-settings";

export function DemoDestinationPreview({
  snapshot,
  t,
  fixedKind,
  renderSourceDetail,
}: {
  snapshot: DemoHealthResult | null;
  t: Copy;
  fixedKind?: "radarr" | "sonarr";
  renderSourceDetail?: (
    source: string,
    settings: DemoMovieSettingsFacts,
  ) => ReactNode;
}) {
  const [draftKind, setKind] = useState<"sonarr" | "radarr">("sonarr");
  const kind = fixedKind ?? draftKind;
  const [explicit, setExplicit] = useState("");
  const [preference, setPreference] = useState("");
  const [installationDefault, setInstallationDefault] = useState("");
  const sources = snapshot?.sources.filter((row) => row.kind === kind) ?? [];
  const preview =
    snapshot &&
    previewDemoDestination(snapshot.sources, {
      kind,
      ...(explicit ? { explicit } : {}),
      ...(preference ? { preference } : {}),
      ...(installationDefault ? { installationDefault } : {}),
    });
  const reasons = {
    explicit: "demoDestinationExplicit",
    preference: "demoDestinationPreference",
    "installation-default": "demoDestinationDefault",
    only: "demoDestinationOnly",
  } satisfies Record<string, Message>;
  const outcomes = {
    "explicit-unavailable": "demoDestinationBlocked",
    choose: "demoDestinationChoose",
    none: "demoDestinationNone",
  } satisfies Record<string, Message>;

  function input(label: Message, value: string, change: (id: string) => void) {
    const missing = value !== "" && !sources.some(({ id }) => id === value);
    return (
      <label>
        {t(label)}
        <select
          value={missing ? ":missing" : value}
          onChange={(event) => change(event.currentTarget.value)}
        >
          <option value="">{t("demoDestinationUnspecified")}</option>
          {missing && (
            <option value=":missing" disabled>
              {t("demoHealthSourceNotVisible")}
            </option>
          )}
          {sources.map(({ id }) => (
            <option value={id} key={id}>
              {id}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <details
      className="demo-destination"
      open={fixedKind !== undefined || undefined}
    >
      <summary>{t("demoDestinationTitle")}</summary>
      <p>{t("demoDestinationNote")}</p>
      <fieldset disabled={snapshot === null}>
        <legend>{t("demoDestinationInputs")}</legend>
        {fixedKind === undefined && (
          <label>
            {t("demoDestinationKind")}
            <select
              value={kind}
              onChange={(event) => {
                setKind(
                  event.currentTarget.value === "radarr" ? "radarr" : "sonarr",
                );
                setExplicit("");
                setPreference("");
                setInstallationDefault("");
              }}
            >
              <option value="sonarr">Sonarr</option>
              <option value="radarr">Radarr</option>
            </select>
          </label>
        )}
        {input("demoDestinationExplicit", explicit, setExplicit)}
        {input("demoDestinationPreference", preference, setPreference)}
        {input(
          "demoDestinationDefault",
          installationDefault,
          setInstallationDefault,
        )}
      </fieldset>
      {preview && (
        <p role="status">
          {preview.state === "selected"
            ? t("demoDestinationSelected", { title: preview.id }) +
              " (" +
              t(reasons[preview.reason]) +
              ")"
            : t(outcomes[preview.state])}
        </p>
      )}
      {preview?.state === "selected" && (
        <DemoDestinationSettings
          key={preview.id}
          source={preview.id}
          t={t}
          renderDetail={
            renderSourceDetail === undefined
              ? undefined
              : (settings) => renderSourceDetail(preview.id, settings)
          }
        />
      )}
    </details>
  );
}
