import { Panel } from "@arrpilot/ui";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { DemoMediaRows } from "../src/demo-media-rows";
import { readDemo, type Scenario } from "../src/demo";
import { copyFor, type Locale } from "../src/i18n";

type Args = { locale: Locale; scenario: Scenario; mode: "queue" | "movies" };
const meta = {
  title: "Media/Rows (fixture)",
  args: { locale: "fr", scenario: "normal", mode: "queue" },
  argTypes: {
    locale: { control: "radio", options: ["fr", "en"] },
    scenario: { control: "radio", options: ["normal", "partial", "empty"] },
    mode: { control: "radio", options: ["queue", "movies"] },
  },
} satisfies Meta<Args>;
export default meta;
type Story = StoryObj<Args>;

function MediaCatalogue({ locale, scenario, mode }: Args) {
  const t = copyFor(locale);
  const french = locale === "fr";
  const [query, setQuery] = useState("");
  const view = readDemo(scenario);
  const rows = mode === "queue" ? view.queue : view.catalogue("movies", query);
  return (
    <Panel
      title={t(mode)}
      note={french ? "Tableau, données fictives" : "Table, synthetic data"}
    >
      {view.partial && (
        <div className="notice" role="status">
          {french
            ? "Résultats partiels : Radarr UHD indisponible."
            : "Partial results: Radarr UHD unavailable."}
        </div>
      )}
      {mode === "movies" && (
        <div className="demo-source-filter">
          <label>
            {french ? "Filtrer par titre" : "Filter by title"}{" "}
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
      )}
      <DemoMediaRows
        t={t}
        rows={rows}
        empty={
          mode === "queue"
            ? t("queueEmpty")
            : french
              ? "Aucun film correspondant."
              : "No matching movies."
        }
      />
    </Panel>
  );
}

export const Queue: Story = {
  render: (args) => (
    <div lang={args.locale}>
      <MediaCatalogue {...args} />
    </div>
  ),
};
export const Library: Story = { ...Queue, args: { mode: "movies" } };
export const Empty: Story = {
  ...Queue,
  args: { locale: "en", scenario: "empty" },
  globals: { theme: "dark" },
};
export const Partial: Story = {
  ...Queue,
  args: { scenario: "partial" },
  globals: { theme: "dark" },
};
