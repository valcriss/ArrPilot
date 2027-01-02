import { Panel, StatusBadge } from "@arrpilot/ui";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { copyFor, type Locale } from "../src/i18n";
import { ReadStatus } from "../src/private-business-views";

const meta = {
  title: "Operational/Read states",
  args: { locale: "fr" },
  argTypes: {
    locale: { control: "radio", options: ["fr", "en"] },
  },
} satisfies Meta<{ locale: Locale }>;
export default meta;
type Story = StoryObj<{ locale: Locale }>;

function ReadStates({ locale }: { locale: Locale }) {
  const t = copyFor(locale);
  const french = locale === "fr";
  const labels = french
    ? (["Disponible", "Partiel", "Indisponible"] as const)
    : (["Available", "Partial", "Unavailable"] as const);
  return (
    <Panel
      title={french ? "États de lecture" : "Read states"}
      note={
        french ? "Catalogue, données fictives" : "Catalogue, synthetic data"
      }
    >
      <div className="line">
        <StatusBadge tone="ok">{labels[0]}</StatusBadge>
        <StatusBadge>{labels[1]}</StatusBadge>
        <StatusBadge tone="warn">{labels[2]}</StatusBadge>
      </div>
      {(["idle", "loading", "unavailable", "error", "denied"] as const).map(
        (kind) => (
          <div className="notice" key={kind}>
            <ReadStatus state={{ kind }} t={t} />
          </div>
        ),
      )}
    </Panel>
  );
}

export const FrenchLight: Story = {
  render: ({ locale }) => (
    <div lang={locale}>
      <ReadStates locale={locale} />
    </div>
  ),
  globals: { theme: "light" },
};
export const EnglishDark: Story = {
  ...FrenchLight,
  args: { locale: "en" },
  globals: { theme: "dark" },
};
