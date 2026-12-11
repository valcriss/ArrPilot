import { useEffect, useState, type ReactNode } from "react";
import {
  demoDestinationSettingsPath,
  demoDestinationFixtureDefaults,
  previewDemoDestinationSettings,
  readDemoDestinationCatalog,
  type DemoDestinationCatalog,
  type DemoMovieSettingsFacts,
} from "@arrpilot/core";
import type { Copy, Message } from "./i18n";

export function DemoDestinationSettings({
  source,
  t,
  renderDetail,
}: {
  source: string;
  t: Copy;
  renderDetail?: ((settings: DemoMovieSettingsFacts) => ReactNode) | undefined;
}) {
  const [profile, setProfile] = useState("");
  const [folder, setFolder] = useState("");
  const [preferred, setPreferred] = useState(false);
  const [catalog, setCatalog] = useState<DemoDestinationCatalog | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const current = new AbortController();
    async function read() {
      try {
        const response = await fetch(
          demoDestinationSettingsPath + "?source=" + encodeURIComponent(source),
          { cache: "no-store", signal: current.signal },
        );
        if (!response.ok) throw new Error("unavailable");
        const refs = readDemoDestinationCatalog(await response.json());
        if (refs?.source !== source) throw new Error("unavailable");
        if (!current.signal.aborted) setCatalog(refs);
      } catch {
        if (!current.signal.aborted) setFailed(true);
      }
    }
    void read();
    return () => current.abort();
  }, [source, attempt]);
  if (failed)
    return (
      <div>
        <p role="alert">{t("demoDestinationCatalogUnavailable")}</p>
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setAttempt((previous) => previous + 1);
          }}
        >
          {t("demoDestinationCatalogRetry")}
        </button>
        {renderDetail?.(null)}
      </div>
    );
  if (catalog?.source !== source)
    return <p>{t("demoDestinationCatalogLoading")}</p>;
  const priorities = (
    selected: string,
    instanceDefault: number,
    alternate: number,
  ) => ({
    ...(selected ? { explicit: { source, id: Number(selected) } } : {}),
    ...(preferred ? { preference: { source, id: alternate } } : {}),
    instanceDefault: { source, id: instanceDefault },
  });
  const defaults = demoDestinationFixtureDefaults;
  const result = previewDemoDestinationSettings(source, catalog, {
    profile: priorities(profile, defaults.profile, defaults.alternateProfile),
    folder: priorities(folder, defaults.folder, defaults.alternateFolder),
  });
  if (result.state !== "preview")
    return (
      <div>
        <p>{t("demoDestinationSettingMissing")}</p>
        {renderDetail?.(null)}
      </div>
    );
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
    empty: Message,
  ) {
    return (
      <label>
        {t(label)}
        <select
          value={value}
          disabled={options.length === 0}
          onChange={(event) => change(event.currentTarget.value)}
        >
          <option value="">
            {t(options.length === 0 ? empty : "demoDestinationUnspecified")}
          </option>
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
    <>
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
          "demoDestinationNoProfiles",
        )}
        {input(
          "demoDestinationSettingFolder",
          catalog.folders,
          folder,
          setFolder,
          "demoDestinationNoFolders",
        )}
        <dl aria-live="polite">
          <dt>{t("demoDestinationSettingProfileResult")}</dt>
          <dd>
            {catalog.profiles.length === 0
              ? t("demoDestinationNoProfiles")
              : display(profileDecision)}
          </dd>
          <dt>{t("demoDestinationSettingFolderResult")}</dt>
          <dd>
            {catalog.folders.length === 0
              ? t("demoDestinationNoFolders")
              : display(folderDecision)}
          </dd>
        </dl>
        {profileDecision.state !== "selected" ||
        folderDecision.state !== "selected" ? (
          <p>{t("demoDestinationSettingsIncomplete")}</p>
        ) : null}
      </fieldset>
      {renderDetail?.({
        profile: profileDecision.state === "selected",
        folder: folderDecision.state === "selected",
      })}
    </>
  );
}
