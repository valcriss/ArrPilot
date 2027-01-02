import type { Meta, StoryObj } from "@storybook/react-vite";
import { copyFor, type Locale } from "../src/i18n";
import { McpSelectionPanel } from "../src/mcp-selection-panel";

const meta = {
  title: "MCP/Selection (fixture)",
  args: { locale: "fr" },
  argTypes: { locale: { control: "radio", options: ["fr", "en"] } },
} satisfies Meta<{ locale: Locale }>;
export default meta;
type Story = StoryObj<{ locale: Locale }>;

export const FrenchLight: Story = {
  render: ({ locale }) => (
    <div lang={locale}>
      <McpSelectionPanel t={copyFor(locale)} />
    </div>
  ),
  globals: { theme: "light" },
};
export const EnglishDark: Story = {
  ...FrenchLight,
  args: { locale: "en" },
  globals: { theme: "dark" },
};
