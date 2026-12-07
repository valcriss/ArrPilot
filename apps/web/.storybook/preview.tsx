import type { Preview } from "@storybook/react-vite";
import "./preview.css";

export default {
  parameters: { layout: "fullscreen", a11y: { test: "error" } },
  globalTypes: {
    theme: {
      description: "Theme / Thème",
      toolbar: { title: "Theme", items: ["light", "dark"], dynamicTitle: true },
    },
  },
  initialGlobals: { theme: "light" },
  decorators: [
    (Story, { globals }) => (
      <div
        className="arr-ui-surface"
        data-theme={globals.theme === "dark" ? "dark" : "light"}
      >
        <Story />
      </div>
    ),
  ],
} satisfies Preview;
