import { Panel } from "@arrpilot/ui";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { copyFor, type Locale } from "../src/i18n";
import type { NotificationsView } from "../src/private-business-receipts-contract";
import { BusinessNotificationRows } from "../src/private-business-views";

type Args = { locale: Locale; empty: boolean; category: "health" | "calendar" };
const meta = {
  title: "Operational/Notifications",
  args: { locale: "fr", empty: false, category: "health" },
  argTypes: {
    locale: { control: "radio", options: ["fr", "en"] },
    category: { control: "radio", options: ["health", "calendar"] },
  },
} satisfies Meta<Args>;
export default meta;
type Story = StoryObj<Args>;
const date = Date.parse("2026-01-21T11:00:00Z");
function rows(category: Args["category"]): NotificationsView["rows"] {
  return category === "health"
    ? [
        {
          id: "synthetic-1",
          code: "native-health-error",
          transition: "opened",
          severity: "critical",
          observedAtMs: date - 60000,
          unread: true,
          label: null,
          before: null,
          after: null,
        },
        {
          id: "synthetic-2",
          code: "storage-warning",
          transition: "closed",
          severity: "info",
          observedAtMs: date - 120000,
          unread: false,
          label: null,
          before: null,
          after: null,
        },
      ]
    : [
        {
          id: "synthetic-calendar",
          code: "calendar-date-changed",
          transition: "available",
          severity: "info",
          observedAtMs: date - 60000,
          unread: true,
          label: "Le Signal d’Ambre",
          before: "2026-01-22",
          after: "2026-01-25",
        },
      ];
}
function Notifications({ locale, empty, category }: Args) {
  const t = copyFor(locale);
  const items = empty ? [] : rows(category);
  const view: NotificationsView = {
    rows: items,
    page: 1,
    nextPage: null,
    truncated: false,
    unread: items.filter((item) => item.unread).length,
    observedAtMs: date,
  };
  return (
    <div lang={locale}>
      <Panel
        title={t("businessNotifications")}
        note={locale === "fr" ? "Données fictives" : "Synthetic data"}
      >
        <BusinessNotificationRows view={view} t={t} locale={locale} />
      </Panel>
    </div>
  );
}

export const Health: Story = {
  render: (args) => <Notifications {...args} />,
};
export const Calendar: Story = {
  ...Health,
  args: { locale: "en", category: "calendar" },
  globals: { theme: "dark" },
};
export const Empty: Story = { ...Health, args: { empty: true } };
