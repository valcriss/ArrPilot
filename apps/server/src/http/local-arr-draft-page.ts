import { createHash } from "node:crypto";

export const localArrDraftPagePath = "/configuration/instances";
export const localArrDraftApiPath = "/api/v1/demo/instance-drafts";
export const localArrDraftProbePath =
  "/api/v1/demo/instance-drafts/test-connection";

const script = `
const form = document.querySelector("form");
const summary = document.querySelector("#summary");
const status = document.querySelector("#status");
const rows = document.querySelector("ul");
const submit = document.querySelector("button[type=submit]");
const probe = document.querySelector("#probe");
const probeStatus = document.querySelector("#probe-status");
const kindField = document.querySelector("#kind");
const key = document.querySelector("#api-key");
let csrf = "";
async function load() {
  const result = await fetch("${localArrDraftApiPath}", { cache: "no-store" });
  if (!result.ok) throw new Error("unavailable");
  const payload = await result.json();
  csrf = payload.csrf;
  document.querySelector("#probe-section").hidden = !payload.probeAvailable;
  rows.replaceChildren();
  for (const item of payload.items) {
    const row = document.createElement("li");
    const kind = item.kind === "sonarr" ? "Sonarr" : "Radarr";
    row.textContent = item.name + " · " + kind + " · Brouillon" +
      (item.baseUrl ? " · " + item.baseUrl : "") +
      (item.hasApiKey ? " · Clé enregistrée" : "");
    rows.append(row);
  }
  summary.textContent = payload.truncated
    ? "Les 100 premiers brouillons sont affichés."
    : payload.items.length === 0 ? "Aucun brouillon." : "";
}
load().then(() => { submit.disabled = false; }).catch(() => {
  status.textContent = "Les brouillons ne sont pas disponibles pour cette session.";
});
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!csrf || submit.disabled) return;
  submit.disabled = true;
  status.textContent = "";
  try {
    const result = await fetch("${localArrDraftApiPath}", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({
        kind: kindField.value,
        name: document.querySelector("#name").value,
        baseUrl: document.querySelector("#base-url").value,
        apiKey: key.value,
      }),
    });
    if (!result.ok) {
      status.textContent = result.status === 400
        ? "Vérifie le nom, l’adresse et la clé."
        : "Enregistrement refusé. Recharge la page avant de réessayer.";
      return;
    }
    form.reset();
    status.textContent = "Brouillon enregistré.";
    await load().catch(() => {
      status.textContent = "Brouillon enregistré. Recharge la page pour actualiser la liste.";
    });
  } catch {
    status.textContent = "Enregistrement non confirmé. Recharge la liste avant de réessayer.";
  } finally {
    key.value = "";
    submit.disabled = false;
  }
});
probe.addEventListener("click", async () => {
  if (!csrf || probe.disabled) return;
  const kind = kindField.value;
  const label = kind === "radarr" ? "Radarr" : "Sonarr";
  probe.disabled = true;
  probeStatus.textContent = "Vérification de la connexion de test…";
  try {
    const result = await fetch("${localArrDraftProbePath}", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-ArrPilot-Csrf": csrf },
      body: JSON.stringify({ kind }),
    });
    if (!result.ok) throw new Error("unavailable");
    const payload = await result.json();
    probeStatus.textContent = payload.state === "reachable"
      ? "Connexion de test " + label + " réussie (version fictive " + payload.version + ")."
      : "Connexion de test " + label + " indisponible.";
  } catch {
    probeStatus.textContent = "Le test de connexion est indisponible.";
  } finally {
    probe.disabled = false;
  }
});

`;

const style = `
:root { color-scheme: light dark; font: 16px system-ui, sans-serif; }
main { width: min(42rem, calc(100% - 2rem)); margin: 2rem auto; }
label, input, select { display: block; }
input, select { box-sizing: border-box; width: 100%; margin: .25rem 0 1rem; }
input, select, button { font: inherit; padding: .5rem; }
li { overflow-wrap: anywhere; margin: .4rem 0; }
`;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64");

export const localArrDraftPagePolicy =
  "default-src 'none'; script-src 'sha256-" +
  hash(script) +
  "'; style-src 'sha256-" +
  hash(style) +
  "'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";

export const localArrDraftPage = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Configurer une instance · ArrPilot</title><style>${style}</style></head>
<body><main><p><a href="/">Retour à la médiathèque</a></p>
<h1>Configurer une instance</h1>
<p>Le brouillon est enregistré localement. Aucune connexion ni activation n’est effectuée.</p>
<form>
<label for="kind">Type</label><select id="kind"><option value="sonarr">Sonarr</option><option value="radarr">Radarr</option></select>
<label for="name">Nom</label><input id="name" maxlength="120" required>
<label for="base-url">Adresse de base (facultative)</label><input id="base-url" type="url" maxlength="2048">
<label for="api-key">Clé API (facultative)</label><input id="api-key" type="password" maxlength="256" autocomplete="off">
<button type="submit" disabled>Enregistrer le brouillon</button>
<p id="status" role="status" aria-live="polite"></p>
</form>
<section id="probe-section" hidden>
<h2>Connexion de démonstration</h2>
<p>Seul le type sélectionné est utilisé. L’adresse et la clé du brouillon ne sont jamais envoyées au banc de test.</p>
<button type="button" id="probe">Tester la connexion de démonstration</button>
<p id="probe-status" role="status" aria-live="polite"></p>
</section>
<h2>Brouillons enregistrés</h2><p id="summary"></p><ul></ul>
</main><script>${script}</script></body></html>`;
