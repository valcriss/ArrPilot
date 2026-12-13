import { createHash } from "node:crypto";

const script = `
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
    const response = await fetch("/api/v1/demo/login/" + method, {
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
      const handle = window.location.hash;
      window.location.replace("/" + (/^#oauth-consent=[a-f0-9]{32}$/.test(handle) ? handle : ""));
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

export const localWebLoginPagePolicy =
  "default-src 'none'; script-src 'sha256-" +
  hash(script) +
  "'; style-src 'sha256-" +
  hash(style) +
  "'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'";

export const localWebLoginPage = `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connexion · ArrPilot</title><style>${style}</style></head>
<body><main><h1>Connexion ArrPilot</h1><p>Démonstration locale, données fictives.</p>
<form>
<div id="account">
<label for="email">Adresse e-mail</label><input id="email" type="email" autocomplete="username" required>
<label for="password">Mot de passe</label><input id="password" type="password" autocomplete="current-password" required>
</div>
<div id="second" hidden>
<label for="code">Code de vérification</label><input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required disabled>
</div>
<button type="submit">Continuer</button><p id="status" role="status"></p>
</form>
</main><script>${script}</script></body></html>`;
