import { useRef, useState, type ReactNode } from "react";
import {
  instanceLabel,
  matches,
  readDemo,
  type Media,
  type Scenario,
} from "./demo";

const pages = {
  overview: [
    "Vue d’ensemble",
    "Retrouve les transferts, l’état des instances et les points à surveiller.",
  ],
  movies: ["Films", "Consulte les films du catalogue fictif."],
  series: ["Séries", "Consulte les séries et leurs saisons fictives."],
  queue: [
    "File d’attente",
    "Suis séparément le transfert, l’importation et la disponibilité.",
  ],
  instances: [
    "Instances",
    "Consulte les connexions simulées, sans URL ni clé réelle.",
  ],
  mcp: [
    "Connexion MCP",
    "Aperçu de la connexion à Claude et ChatGPT, sans autorisation ni réseau.",
  ],
} as const;
type Page = keyof typeof pages;
const scenarioLabels: Record<Scenario, string> = {
  normal: "Normal",
  partial: "Panne partielle",
  empty: "Sans instance",
};
const navIcons: Record<Page, string> = {
  overview: "M3 3h7v7H3z m11 0h7v7h-7z M3 14h7v7H3z m11 0h7v7h-7z",
  movies: "M3 5h18v14H3z M7 5v14m10-14v14M3 9h4m10 0h4M3 15h4m10 0h4",
  series: "M3 6h18v13H3z m5-4 4 4 4-4",
  queue: "M5 5h14M5 12h14M5 19h8m3-2 2 2 3-3",
  instances: "M4 3h16v7H4z M4 14h16v7H4z M8 6.5h.01M8 17.5h.01",
  mcp: "m9 15 6-6m-7 11 3-3m2-10 3-3m-9 12-2-2a3 3 0 0 1 0-4l4-4a3 3 0 0 1 4 0m-2 12a3 3 0 0 0 4 0l4-4a3 3 0 0 0 0-4l-2-2",
};

function Tag({ children, tone = "" }: { children: ReactNode; tone?: string }) {
  return <span className={`tag ${tone}`}>{children}</span>;
}
function Panel({
  title,
  note,
  children,
  action,
}: {
  title: string;
  note: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>{title}</h2>
          <p className="sub">{note}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}
function Rows({ rows, empty }: { rows: Media[]; empty: string }) {
  if (rows.length === 0)
    return (
      <p className="empty" role="status">
        {empty}
      </p>
    );
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">Contenu</th>
          <th scope="col" className="wide">
            Instance
          </th>
          <th scope="col">État</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id}>
            <td>
              <strong>{row.title}</strong>
              <small>{row.description}</small>
            </td>
            <td className="wide">{instanceLabel(row.instance)}</td>
            <td>
              <Tag tone={row.tone}>{row.status}</Tag>
              {row.progress !== undefined && (
                <progress
                  className="progress"
                  max={100}
                  value={row.progress}
                  aria-label={`Progression : ${row.progress} %`}
                />
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function McpPanel() {
  const [picked, setPicked] = useState<(typeof matches)[number]>();
  return (
    <>
      <Panel title="Clients compatibles prévus" note="Aucune connexion réelle">
        {["Claude", "ChatGPT"].map((client) => (
          <div className="line" key={client}>
            <strong>{client}</strong>
            <Tag>Non connecté</Tag>
          </div>
        ))}
        <p className="notice">
          Dans l’application finale, OAuth ne transmettra pas les clés des
          instances Arr aux clients IA.
        </p>
      </Panel>
      <Panel
        title="Sélection MCP simulée"
        note="Deux correspondances fictives pour « Le Signal d’Ambre »."
      >
        <div className="selection">
          <fieldset>
            <legend>Choisir la bonne correspondance</legend>
            {matches.map((match) => (
              <label className="line" key={match.id}>
                <input
                  type="radio"
                  name="match"
                  checked={picked?.id === match.id}
                  onChange={() => setPicked(match)}
                />{" "}
                {match.title} ({match.year})
              </label>
            ))}
          </fieldset>
          <output>
            {picked
              ? `Sélection locale : ${picked.title} (${picked.year}). Aucune action déclenchée.`
              : "Aucune sélection. Aucun ajout ni transfert."}
          </output>
          <details>
            <summary>Voir le résultat structuré simulé</summary>
            <pre>
              {JSON.stringify(
                {
                  structuredContent: {
                    status: "ok",
                    requestId: "demo-01",
                    data: { matches },
                    warnings: [],
                    partial: false,
                    sideEffects: [],
                    metadata: { source: "fixture" },
                  },
                },
                null,
                2,
              )}
            </pre>
          </details>
        </div>
      </Panel>
    </>
  );
}

export function App() {
  const [page, setPage] = useState<Page>("overview");
  const [dark, setDark] = useState(false);
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [instance, setInstance] = useState("all");
  const [query, setQuery] = useState("");
  const content = useRef<HTMLElement>(null);
  const cataloguePage = page === "movies" || page === "series";
  const view = readDemo(scenario, cataloguePage ? "all" : instance);
  const scopedInstances = view.instances.filter(
    ({ id }) => instance === "all" || instance === id,
  );
  const queueEmpty =
    scenario === "empty"
      ? "La file sera disponible après la configuration d’une instance."
      : view.unavailable
        ? "La file de cette instance ne peut pas être consultée."
        : "Aucune activité pour cette instance.";

  function go(next: Page) {
    setPage(next);
    setQuery("");
    content.current?.focus();
  }
  function nav(caption: string, links: Page[]) {
    return (
      <nav aria-label={caption}>
        <h2>{caption}</h2>
        {links.map((key) => (
          <button
            type="button"
            className="nav"
            key={key}
            aria-current={page === key ? "page" : undefined}
            onClick={() => go(key)}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d={navIcons[key]} />
            </svg>
            {pages[key][0]}
          </button>
        ))}
      </nav>
    );
  }

  const instancePanel = (
    <Panel title="État des instances" note="Données de démonstration">
      {scopedInstances.length ? (
        scopedInstances.map((item) => (
          <div className="line" key={item.id}>
            <p>
              <strong>{item.label}</strong>
              <br />
              <small>{item.description}</small>
            </p>
            <Tag tone={item.tone}>{item.status}</Tag>
          </div>
        ))
      ) : (
        <p className="empty" role="status">
          Aucune instance configurée dans ce scénario.
        </p>
      )}
    </Panel>
  );
  const queueRows = <Rows rows={view.queue} empty={queueEmpty} />;
  const catalogue = cataloguePage ? view.catalogue(page, query) : [];

  return (
    <div className="shell" data-theme={dark ? "dark" : "light"}>
      <a className="skip" href="#content">
        Aller au contenu
      </a>
      <aside>
        <div className="brand">
          <div className="mark" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="9" />
              <path d="m15.5 8.5-2 5-5 2 2-5z" />
            </svg>
          </div>
          <div>
            <strong>ArrPilot</strong>
            <small>Sonarr · Radarr</small>
          </div>
        </div>
        {nav("Médiathèque", ["overview", "movies", "series", "queue"])}
        {nav("Administration", ["instances", "mcp"])}
        <div className="aside-foot">
          Maquette P1 · Toutes les données sont fictives.
        </div>
      </aside>
      <div className="wrap">
        <header className="top">
          <div className="crumb">
            ArrPilot / <strong>{pages[page][0]}</strong>
          </div>
          <div className="controls">
            <button
              type="button"
              className="button"
              aria-pressed={dark}
              onClick={() => setDark(!dark)}
            >
              {dark ? "Thème clair" : "Thème sombre"}
            </button>
          </div>
        </header>
        <main id="content" ref={content} tabIndex={-1}>
          <div className="intro">
            <div>
              <p className="eyebrow">Console média</p>
              <h1>{pages[page][0]}</h1>
              <p className="sub">{pages[page][1]}</p>
            </div>
            {scenario !== "empty" && !cataloguePage && page !== "mcp" && (
              <label htmlFor="instance">
                Instance{" "}
                <select
                  id="instance"
                  value={instance}
                  onChange={(event) => setInstance(event.target.value)}
                >
                  <option value="all">Toutes</option>
                  {view.instances.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <p className="demo">
            <strong>Interface de démonstration.</strong> Exemples fictifs,
            aucune connexion à Sonarr, Radarr ou MCP.
          </p>
          <div className="scenarios">
            <label htmlFor="scenario">Scénario de démonstration</label>
            <select
              id="scenario"
              value={scenario}
              onChange={(event) => {
                const value = event.target.value;
                if (
                  value === "normal" ||
                  value === "partial" ||
                  value === "empty"
                ) {
                  setScenario(value);
                  setInstance("all");
                }
              }}
            >
              {Object.entries(scenarioLabels).map(([id, label]) => (
                <option value={id} key={id}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {view.partial && page !== "mcp" && (
            <p className="notice" role="status">
              <strong>Données partielles.</strong> Radarr · Films 4K est
              inaccessible. Seules les données des instances joignables sont
              affichées. Dernière observation 4K : 09 h 42 (simulée).
            </p>
          )}
          {page === "overview" && (
            <>
              {scenario === "normal" && instance === "all" && (
                <div className="metrics" aria-label="Indicateurs fictifs">
                  {[
                    ["Films suivis", 248],
                    ["Séries suivies", 62],
                    ["En transfert", 1],
                    ["À surveiller", 1],
                  ].map(([label, count]) => (
                    <div className="metric" key={label}>
                      <small>{label}</small>
                      <b>{count}</b>
                    </div>
                  ))}
                </div>
              )}
              <div className="columns">
                <div>
                  <Panel
                    title="Activité récente"
                    note="Transferts et importations simulés"
                    action={
                      <button
                        type="button"
                        className="link"
                        onClick={() => go("queue")}
                      >
                        Voir la file →
                      </button>
                    }
                  >
                    {queueRows}
                  </Panel>
                </div>
                <div>
                  {instancePanel}
                  {scenario === "normal" &&
                    scopedInstances.some(({ tone }) => tone === "warn") && (
                      <Panel
                        title="À surveiller"
                        note="Un point dans cet exemple"
                      >
                        <div className="notice">
                          <strong>Stockage 4K presque plein</strong>
                          <p>
                            Le seuil est simulé. ArrPilot ne modifie ni les
                            volumes ni les fichiers.
                          </p>
                        </div>
                      </Panel>
                    )}
                </div>
              </div>
            </>
          )}
          {page === "queue" && (
            <Panel
              title="Transferts et importations"
              note="Aucune action de téléchargement dans cette démonstration"
            >
              {queueRows}
            </Panel>
          )}
          {page === "instances" && instancePanel}
          {page === "mcp" && <McpPanel />}
          {cataloguePage && (
            <>
              <div className="search">
                <label>
                  Filtrer les titres{" "}
                  <input
                    type="search"
                    autoComplete="off"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
              </div>
              <Panel
                title="Catalogue fictif"
                note={`${catalogue.length} résultat(s)`}
              >
                <Rows
                  rows={catalogue}
                  empty={
                    scenario === "empty"
                      ? "Aucune instance configurée dans ce scénario."
                      : "Aucun titre ne correspond au filtre."
                  }
                />
              </Panel>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
