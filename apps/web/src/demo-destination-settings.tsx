import { useState } from "react";
import {
  previewDemoDestinationSettings,
  type DemoDestinationCatalog,
} from "@arrpilot/core";
import type { Copy, Message } from "./i18n";

export function DemoDestinationSettings({
  source,
  t,
}: {
  source: string;
  t: Copy;
}) {
  const [profile, setProfile] = useState("");
  const [folder, setFolder] = useState("");
  const [preferred, setPreferred] = useState(false);
  // Fabricated solely for the selected visible fixture. Same native IDs in
  // every instance, with intentionally distinct labels. Never reads a path.
  const catalog: DemoDestinationCatalog = {
    source,
    profiles: [
      { id: 11, label: "HD · " + source },
      { id: 12, label: "UHD · " + source },
    ],
    folders: [
      { id: 31, label: "/demo/" + source + "/media" },
      { id: 32, label: "/demo/" + source + "/archive" },
    ],
  };
  const priorities = (
    selected: string,
    instanceDefault: number,
    alternate: number,
  ) => ({
    ...(selected ? { explicit: { source, id: Number(selected) } } : {}),
    ...(preferred ? { preference: { source, id: alternate } } : {}),
    instanceDefault: { source, id: instanceDefault },
  });
  const result = previewDemoDestinationSettings(source, catalog, {
    profile: priorities(profile, 11, 12),
    folder: priorities(folder, 31, 32),
  });
  if (result.state !== "preview")
    return <p>{t("demoDestinationSettingMissing")}</p>;
  const reasons = {
    explicit: "demoDestinationSettingExplicit",
    preference: "demoDestinationPreference",
    "instance-default": "demoDestinationSettingDefault",
  } satisfies Record<string, Message>;
  const { profile: profileDecision, folder: folderDecision } = result;
  function display(decision: typeof profileDecision): string {
    if (decision.state !== "selected")
      return t(
        decision.state === "explicit-unavailable"
          ? "demoDestinationSettingBlocked"
          : "demoDestinationSettingMissing",
      );
    return decision.option.label + " (" + t(reasons[decision.reason]) + ")";
  }
  function input(
    label: Message,
    options: DemoDestinationCatalog["profiles"],
    value: string,
    change: (value: string) => void,
  ) {
    return (
      <label>
        {t(label)}
        <select
          value={value}
          onChange={(event) => change(event.currentTarget.value)}
        >
          <option value="">{t("demoDestinationUnspecified")}</option>
          {options.map(({ id, label: name }) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <fieldset>
      <legend>{t("demoDestinationSettings")}</legend>
      <label>
        <input
          type="checkbox"
          checked={preferred}
          onChange={(event) => setPreferred(event.currentTarget.checked)}
        />
        {t("demoDestinationSettingUsePreference")}
      </label>
      {input(
        "demoDestinationSettingProfile",
        catalog.profiles,
        profile,
        setProfile,
      )}
      {input(
        "demoDestinationSettingFolder",
        catalog.folders,
        folder,
        setFolder,
      )}
      <dl aria-live="polite">
        <dt>{t("demoDestinationSettingProfileResult")}</dt>
        <dd>{display(profileDecision)}</dd>
        <dt>{t("demoDestinationSettingFolderResult")}</dt>
        <dd>{display(folderDecision)}</dd>
      </dl>
    </fieldset>
  );
}
