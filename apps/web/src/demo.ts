import type { Message } from "./i18n";

export type Scenario = "normal" | "partial" | "empty";
export type Tone = "ok" | "warn" | "";
export type Category = "movies" | "series";
export type Media = {
  id: string;
  title: string;
  description: Message;
  instance: string;
  status: Message;
  tone: Tone;
  progress?: number;
};

const instances = [
  {
    id: "hd",
    label: "radarrHD",
    status: "operational",
    description: "profileHD",
    tone: "ok",
  },
  {
    id: "uhd",
    label: "radarrUHD",
    status: "attention",
    description: "freeSpace",
    tone: "warn",
  },
  {
    id: "series",
    label: "sonarr",
    status: "operational",
    description: "profileHD",
    tone: "ok",
  },
] as const;

const queue: Media[] = [
  {
    id: "signal",
    title: "Le Signal d’Ambre",
    description: "signalDesc",
    instance: "hd",
    status: "transfer",
    tone: "",
    progress: 64,
  },
  {
    id: "latitude",
    title: "Latitude Zéro",
    description: "latitudeDesc",
    instance: "series",
    status: "importPending",
    tone: "warn",
  },
  {
    id: "ville",
    title: "La Ville sous verre",
    description: "glassDesc",
    instance: "uhd",
    status: "available",
    tone: "ok",
  },
];

const catalogue: Record<Category, Media[]> = {
  movies: queue
    .filter((row) => row.instance !== "series")
    .concat([
      {
        id: "quai",
        title: "Le Dernier Quai",
        description: "quaiDesc",
        instance: "hd",
        status: "available",
        tone: "ok",
      },
    ]),
  series: queue
    .filter((row) => row.instance === "series")
    .concat([
      {
        id: "jardins",
        title: "Les Jardins du Nord",
        description: "jardinsDesc",
        instance: "series",
        status: "available",
        tone: "ok",
      },
      {
        id: "brume",
        title: "Après la brume",
        description: "brumeDesc",
        instance: "series",
        status: "available",
        tone: "ok",
      },
    ]),
};

export const matches = [
  { id: "demo-ambre-2025", title: "Le Signal d’Ambre", year: 2025 },
  { id: "demo-ambre-1989", title: "Le Signal d’Ambre", year: 1989 },
] as const;

function normalize(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("fr");
}

export function instanceLabel(id: string): Message {
  return instances.find((item) => item.id === id)?.label ?? "unknownInstance";
}

export function readDemo(scenario: Scenario, instance = "all") {
  const hasScope = (id: string) => instance === "all" || instance === id;
  const isOffline = (id: string) => scenario === "partial" && id === "uhd";
  const isVisible = (row: Media) =>
    scenario !== "empty" && hasScope(row.instance) && !isOffline(row.instance);
  return {
    instances:
      scenario === "empty"
        ? []
        : instances.map((item) =>
            isOffline(item.id)
              ? {
                  ...item,
                  status: "offline" as const,
                  description: "lastSeen" as const,
                }
              : item,
          ),
    partial: scenario === "partial" && hasScope("uhd"),
    unavailable: instance !== "all" && isOffline(instance),
    queue: queue.filter(isVisible),
    catalogue: (category: Category, query: string) =>
      catalogue[category].filter(
        (row) =>
          isVisible(row) && normalize(row.title).includes(normalize(query)),
      ),
  };
}
