import {
  previewDemoSonarrIntent,
  type DemoSonarrIntentRequest,
} from "@arrpilot/core";
import { Panel } from "@arrpilot/ui";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { copyFor, type Locale } from "../src/i18n";
import {
  DemoSonarrIntentFields,
  DemoSonarrIntentSummary,
} from "../src/demo-sonarr-intent-fields";

type Args = {
  locale: Locale;
  initial: DemoSonarrIntentRequest;
  disabled: boolean;
  observation: "observed" | "unavailable";
};

const meta = {
  title: "Media/Series intent (fixture)",
  args: {
    locale: "fr",
    initial: {},
    disabled: false,
    observation: "observed",
  },
  argTypes: {
    locale: { control: "radio", options: ["fr", "en"] },
    observation: { control: "radio", options: ["observed", "unavailable"] },
  },
} satisfies Meta<Args>;
export default meta;
type Story = StoryObj<Args>;

function LocalIntent({ locale, initial, disabled, observation }: Args) {
  const t = copyFor(locale);
  const french = locale === "fr";
  const [intent, setIntent] = useState(initial);
  const preview = previewDemoSonarrIntent(
    { observation, preview: { state: "resolved" } },
    intent,
  );
  return (
    <Panel
      title={french ? "Intention de surveillance" : "Monitoring intention"}
      note={
        french
          ? "Composants de simulation uniquement, sans requête réseau."
          : "Simulation components only, without network requests."
      }
    >
      <fieldset className="demo-source-filter" disabled={disabled}>
        <legend>{t("demoSeasonScopeHeading")}</legend>
        <DemoSonarrIntentFields t={t} intent={intent} onChange={setIntent} />
      </fieldset>
      <div className="notice" role="status">
        {preview === undefined ? (
          <p>{t("demoSonarrIntentMissing")}</p>
        ) : (
          <DemoSonarrIntentSummary t={t} preview={preview} />
        )}
      </div>
    </Panel>
  );
}

export const Incomplete: Story = {
  render: (args) => (
    <div lang={args.locale}>
      <LocalIntent key={JSON.stringify(args.initial)} {...args} />
    </div>
  ),
  globals: { theme: "light" },
};
export const Conflict: Story = {
  ...Incomplete,
  args: { initial: { monitor: "none", search: "now" } },
};
export const ResolvedPreview: Story = {
  ...Incomplete,
  args: { locale: "en", initial: { monitor: "scope", search: "later" } },
  globals: { theme: "dark" },
};
export const Unavailable: Story = {
  ...Incomplete,
  args: {
    observation: "unavailable",
    initial: { monitor: "scope", search: "none" },
    disabled: true,
  },
};
