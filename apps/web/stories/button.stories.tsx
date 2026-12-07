import { Button } from "@arrpilot/ui";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = { title: "Primitives/Button", component: Button } satisfies Meta<
  typeof Button
>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = { args: { children: "Afficher les détails" } };
export const Disabled: Story = {
  args: { children: "Unavailable", disabled: true },
};
export const Pressed: Story = {
  args: { children: "Thème sombre", "aria-pressed": true },
  globals: { theme: "dark" },
};
