import { createHash } from "node:crypto";
import {
  productionPwaHead,
  productionPwaRegistration,
} from "./production-pwa.js";

const loginScript = (
  path: "/api/v1/demo/login/" | "/api/v1/session/",
  preserveLocalConsent: boolean | "production-oauth",
) => `
const form = document.querySelector("form");
const account = document.querySelector("#account");
const second = document.querySelector("#second");
const status = document.querySelector("#status");
const email = document.querySelector("#email");
const password = document.querySelector("#password");
const code = document.querySelector("#code");
const button = document.querySelector("button");
let needsCode = false;
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  status.textContent = "";
  try {
    const method = needsCode ? "totp" : "password";
    const body = needsCode
      ? { code: code.value }
      : { email: email.value, password: password.value };
    const response = await fetch(${JSON.stringify(path)} + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status !== 204) {
      status.textContent = needsCode
        ? "Code refusé ou tentative expirée. Recharge la page pour recommencer."
        : "Identifiants refusés. Réessaie.";
      return;
    }
    if (needsCode) {
      ${
        preserveLocalConsent === "production-oauth"
          ? `const resume = /^#oauth-resume=([A-Za-z0-9_-]{1,128})$/.exec(window.location.hash);
      window.location.replace(resume ? "/private-interaction/" + resume[1] : "/");`
          : preserveLocalConsent
            ? `const handle = window.location.hash;
      window.location.replace("/" + (/^#oauth-consent=[a-f0-9]{32}$/.test(handle) ? handle : ""));`
            : 'window.location.replace("/");'
      }
      return;
    }
    needsCode = true;
    account.hidden = true;
    email.disabled = true;
    password.value = "";
    password.disabled = true;
    second.hidden = false;
    code.disabled = false;
    code.focus();
  } catch {
    status.textContent = "Connexion indisponible. Réessaie.";
  } finally {
    button.disabled = false;
  }
});
`;
const style = `
:root { color-scheme: light dark; font: 16px system-ui, sans-serif; }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; }
main { width: min(26rem, calc(100% - 3rem)); }
label, input { display: block; }
input { font: inherit; margin: .25rem 0 1rem; width: 100%; padding: .5rem; box-sizing: border-box; }
button { font: inherit; padding: .5rem 1rem; }
`;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64");

function loginPage(script: string, notice: string, productionPwa = false) {
  const fullScript = productionPwa
    ? script + productionPwaRegistration
    : script;
  const policy =
    "default-src 'none'; script-src 'sha256-" +
    hash(fullScript) +
    "'; style-src 'sha256-" +
    hash(style) +
    "'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'" +
    (productionPwa
      ? "; manifest-src 'self'; img-src 'self'; worker-src 'self'"
      : "");
  const html = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connexion · ArrPilot</title><style>${style}</style>${productionPwa ? productionPwaHead : ""}</head>
<body><main><h1>Connexion ArrPilot</h1><p>${notice}</p>
<form>
<div id="account">
<label for="email">Adresse e-mail</label><input id="email" type="text" inputmode="email" maxlength="1024" autocomplete="username" spellcheck="false" required>
<label for="password">Mot de passe</label><input id="password" type="password" autocomplete="current-password" required>
</div>
<div id="second" hidden>
<label for="code">Code de vérification</label><input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required disabled>
</div>
<button type="submit">Continuer</button><p id="status" role="status"></p>
</form>
</main><script>${fullScript}</script></body></html>`;

  return { html, policy } as const;
}

const localPage = loginPage(
  loginScript("/api/v1/demo/login/", true),
  "Démonstration locale, données fictives.",
);
export const localWebLoginPage = localPage.html;
export const localWebLoginPagePolicy = localPage.policy;

export const proxyWebLoginPage = loginPage(
  loginScript("/api/v1/session/", false),
  "Recette privée HTTPS, catalogue fictif en lecture seule.",
);

/** Production UI uses the existing authenticated Web route paths, while
 * explicitly not describing the user's data as a fixture. */
export const productionWebLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", true),
  "Connexion sécurisée à votre espace ArrPilot.",
  true,
);

export const productionOAuthLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", "production-oauth"),
  "Connexion sécurisée pour autoriser un client MCP.",
  true,
);
