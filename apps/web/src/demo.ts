export type Scenario = "normal" | "partial" | "empty";
export type Tone = "ok" | "warn" | "";
export type Category = "movies" | "series";
export type Media = {
  id: string;
  title: string;
  description: string;
  instance: string;
  status: string;
  tone: Tone;
  progress?: number;
};

const instances = [
  {
    id: "hd",
    label: "Radarr · Films HD",
    status: "Opérationnel",
    description: "Bibliothèque de démonstration · profil 1080p",
    tone: "ok",
  },
  {
    id: "uhd",
    label: "Radarr · Films 4K",
    status: "À surveiller",
    description: "Espace simulé : 8 % disponibles",
    tone: "warn",
  },
  {
    id: "series",
    label: "Sonarr · Séries",
    status: "Opérationnel",
    description: "Bibliothèque de démonstration · profil 1080p",
    tone: "ok",
  },
] as const;

const queue: Media[] = [
  {
    id: "signal",
    title: "Le Signal d’Ambre",
    description: "2025 · Science-fiction",
    instance: "hd",
    status: "Transfert",
    tone: "",
    progress: 64,
  },
  {
    id: "latitude",
    title: "Latitude Zéro",
    description: "S02E04 · La balise",
    instance: "series",
    status: "Import en attente",
    tone: "warn",
  },
  {
    id: "ville",
    title: "La Ville sous verre",
    description: "2024 · Polar",
    instance: "uhd",
    status: "Disponible",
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
        description: "2022 · Drame",
        instance: "hd",
        status: "Disponible",
        tone: "ok",
      },
    ]),
  series: queue
    .filter((row) => row.instance === "series")
    .concat([
      {
        id: "jardins",
        title: "Les Jardins du Nord",
        description: "2024 · 1 saison",
        instance: "series",
        status: "Disponible",
        tone: "ok",
      },
      {
        id: "brume",
        title: "Après la brume",
        description: "2021 · 3 saisons",
        instance: "series",
        status: "Disponible",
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

export function instanceLabel(id: string) {
  return instances.find((item) => item.id === id)?.label ?? "Instance inconnue";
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
                  status: "Inaccessible",
                  description: "Dernière observation simulée : 09 h 42.",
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
