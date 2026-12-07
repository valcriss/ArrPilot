import { Button, Panel, StatusBadge } from "@arrpilot/ui";
import type { Meta, StoryObj } from "@storybook/react-vite";

const meta = { title: "Primitives/Panel", component: Panel } satisfies Meta<
  typeof Panel
>;

export default meta;
type Story = StoryObj<typeof meta>;
export const Empty: Story = {
  args: {
    title: "File d’attente",
    note: "Jeu de données fictif",
    children: <p role="status">Aucune activité pour cette instance.</p>,
  },
};
export const Partial: Story = {
  args: {
    title: "Instance health",
    note: "Demonstration only",
    action: <Button>Read details</Button>,
    children: (
      <p>
        <StatusBadge tone="ok">Operational</StatusBadge>{" "}
        <StatusBadge tone="warn">Unreachable</StatusBadge>
      </p>
    ),
  },
};
