import { createHash } from "node:crypto";
import {
  productionPwaHead,
  productionPwaRegistration,
} from "./production-pwa.js";

const loginScript = (
  path: "/api/v1/demo/login/" | "/api/v1/session/",
  preserveLocalConsent: boolean | "production-oauth",
  recoveryEnabled = false,
  prolongedEnabled = false,
  passkeyEnabled = false,
  enrollmentEnabled = false,
) => `
const form = document.querySelector("form");
const account = document.querySelector("#account");
const second = document.querySelector("#second");
const status = document.querySelector("#status");
const email = document.querySelector("#email");
const password = document.querySelector("#password");
const code = document.querySelector("#code");
const button = document.querySelector('button[type="submit"]');
let recovering = false;
${
  recoveryEnabled
    ? `
const recoveryToggle = document.querySelector("#recovery-choice");
const recoveryFrench = navigator.language.toLowerCase().startsWith("fr");
recoveryToggle.textContent = recoveryFrench ? "Utiliser un code de secours" : "Use a recovery code";
recoveryToggle.addEventListener("click", () => {
  recovering = !recovering;
  code.value = "";
  code.inputMode = recovering ? "text" : "numeric";
  code.autocomplete = recovering ? "off" : "one-time-code";
  code.maxLength = recovering ? 27 : 6;
  if (recovering) code.removeAttribute("pattern"); else code.pattern = "[0-9]{6}";
  document.querySelector("#factor-label").textContent = recoveryFrench ? (recovering ? "Code de secours à usage unique" : "Code de vérification") : (recovering ? "Single-use recovery code" : "Verification code");
  recoveryToggle.textContent = recoveryFrench ? (recovering ? "Utiliser mon authentificateur" : "Utiliser un code de secours") : (recovering ? "Use my authenticator" : "Use a recovery code");
  code.focus();
});
`
    : ""
}
${
  prolongedEnabled
    ? `
const prolonged = document.querySelector("#prolonged");
document.querySelector("#prolonged-label").textContent=navigator.language.toLowerCase().startsWith("fr")?"Rester connecté (30 jours maximum, déconnexion après 24 h d’inactivité)":"Stay signed in (30 days maximum, sign out after 24 hours of inactivity)";
`
    : ""
}
function finishLogin(){
      ${
        preserveLocalConsent === "production-oauth"
          ? `const resume = /^#oauth-resume=([A-Za-z0-9_-]{1,128})$/.exec(window.location.hash);
      window.location.replace(resume ? "/private-interaction/" + resume[1] : "/");`
          : preserveLocalConsent
            ? `const handle = window.location.hash;
      window.location.replace("/" + (/^#oauth-consent=[a-f0-9]{32}$/.test(handle) ? handle : ""));`
            : 'window.location.replace("/");'
      }
}
let needsCode = false;
${
  passkeyEnabled
    ? `const passwordOnly=document.querySelector("#password-only-choice");
const passwordOnlyFrench=navigator.language.toLowerCase().startsWith("fr");
passwordOnly.textContent=passwordOnlyFrench?"Continuer sans second facteur":"Continue without second factor";
passwordOnly.addEventListener("click",async()=>{
  if(!needsCode||button.disabled||passwordOnly.hidden)return;
  button.disabled=true;passwordOnly.disabled=true;status.textContent="";
  try{
    const reply=await fetch("/api/v1/demo/login/password-only",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:"{}"});
    if(reply.status!==204)throw Error("Password-only admission unavailable");
    finishLogin();
  }catch{status.textContent=passwordOnlyFrench?"Tentative refusée. Recharge la page.":"Attempt rejected. Reload the page.";}
  finally{button.disabled=false;passwordOnly.disabled=false;}
});
const passkey = document.querySelector("#passkey-choice");
const passkeyFrench = navigator.language.toLowerCase().startsWith("fr");
passkey.textContent=passkeyFrench?"Utiliser une clé d’accès":"Use a passkey";
passkey.hidden=!(window.PublicKeyCredential&&typeof PublicKeyCredential.parseRequestOptionsFromJSON==="function"&&navigator.credentials);
passkey.addEventListener("click",async()=>{
  if(!needsCode||button.disabled)return;
  button.disabled=true;passkey.disabled=true;status.textContent="";
  try{
    const request=await fetch("/api/v1/demo/login/passkey/options",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:"{}"});
    if(!request.ok)throw Error("Passkey unavailable");
    const publicKey=PublicKeyCredential.parseRequestOptionsFromJSON(await request.json());
    const credential=await navigator.credentials.get({publicKey});
    if(!credential||typeof credential.toJSON!=="function")throw Error("Passkey unavailable");
    const result=await fetch("/api/v1/demo/login/passkey",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify(credential.toJSON())});
    if(result.status!==204)throw Error("Passkey rejected");
    finishLogin();
  }catch{status.textContent=passkeyFrench?"Clé indisponible ou refusée. Utilise ton authentificateur ou un code de secours.":"Passkey unavailable or rejected. Use your authenticator or a recovery code.";}
  finally{button.disabled=false;passkey.disabled=false;}
});
`
    : ""
}
${
  enrollmentEnabled
    ? `const enrollChoice=document.querySelector("#enrollment-choice");
const setup=document.querySelector("#enrollment-setup");
const setupUri=document.querySelector("#enrollment-uri");
const enrollFrench=navigator.language.toLowerCase().startsWith("fr");
let enrolling=false;
enrollChoice.textContent=enrollFrench?"Activer un authentificateur":"Set up an authenticator";
enrollChoice.addEventListener("click",async()=>{
  if(!needsCode||enrollChoice.hidden||enrollChoice.disabled)return;
  enrollChoice.disabled=true;passwordOnly.disabled=true;status.textContent="";
  try{
    const r=await fetch("/api/v1/demo/login/enroll/begin",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:"{}"});
    if(!r.ok)throw Error("Enrollment unavailable");
    const data=await r.json();if(typeof data.setupUri!=="string"||!data.setupUri.startsWith("otpauth://totp/"))throw Error("Enrollment unavailable");
    setupUri.textContent=data.setupUri;setup.hidden=false;enrollChoice.hidden=true;passwordOnly.hidden=true;enrolling=true;
    code.hidden=false;code.disabled=false;code.required=true;code.value="";document.querySelector("#factor-label").hidden=false;button.hidden=false;button.disabled=false;
    document.querySelector("#factor-label").textContent=enrollFrench?"Code du nouvel authentificateur":"New authenticator code";
    code.focus();window.setTimeout(()=>{if(enrolling){setupUri.textContent="";setup.hidden=true;code.disabled=true;button.disabled=true;status.textContent=enrollFrench?"Tentative expirée. Recharge la page.":"Attempt expired. Reload the page.";}},120000);
  }catch{status.textContent=enrollFrench?"Inscription refusée. Recharge la page.":"Enrollment rejected. Reload the page.";}
});
`
    : ""
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  status.textContent = "";
  try {
    const method = ${enrollmentEnabled ? 'enrolling ? "enroll/confirm" : ' : ""}needsCode ? (recovering ? "recovery" : "totp") : "password";
    const body = needsCode
      ? { code: code.value }
      : { email: email.value, password: password.value ${prolongedEnabled ? ", prolonged: prolonged.checked" : ""} };
    const response = await fetch(${JSON.stringify(path)} + method, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    ${enrollmentEnabled ? 'if(enrolling){setupUri.textContent="";setup.hidden=true;code.value="";enrolling=false;if(response.status===204){window.location.reload();return;} code.disabled=true;button.hidden=true;status.textContent=enrollFrench?"Code refusé. Recharge la page.":"Code rejected. Reload the page.";return;}' : ""}
    if (response.status !== 204) {
      status.textContent = needsCode
        ? "Code refusé ou tentative expirée. Recharge la page pour recommencer."
        : "Identifiants refusés. Réessaie.";
      return;
    }
    if (needsCode) {
      finishLogin();
      return;
    }
    needsCode = true;
    ${passkeyEnabled ? 'passwordOnly.hidden=response.headers.get("X-ArrPilot-Password-Only")!=="allowed";' : ""}
    account.hidden = true;
    email.disabled = true;
    password.value = "";
    password.disabled = true;
    second.hidden = false;
    code.disabled = false;
    ${enrollmentEnabled ? 'const disposition=response.headers.get("X-ArrPilot-Enrollment");if(disposition==="enrollment-required"||disposition==="password-only-permitted"){enrollChoice.hidden=false;code.disabled=true;code.hidden=true;document.querySelector("#factor-label").hidden=true;document.querySelector("#recovery-choice").hidden=true;passkey.hidden=true;button.hidden=true;enrollChoice.focus();return;}' : ""}
    ${passkeyEnabled ? 'if(!passwordOnly.hidden){code.disabled=true;code.hidden=true;document.querySelector("#factor-label").hidden=true;document.querySelector("#recovery-choice").hidden=true;passkey.hidden=true;button.hidden=true;passwordOnly.focus();return;}' : ""}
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
#enrollment-uri { overflow-wrap: anywhere; }
.prolonged { display: flex; align-items: flex-start; gap: .5rem; }
.prolonged input { width: auto; }
`;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64");

function loginPage(
  script: string,
  notice: string,
  productionPwa = false,
  recoveryEnabled = false,
  prolongedEnabled = false,
  passkeyEnabled = false,
  enrollmentEnabled = false,
) {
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
${prolongedEnabled ? '<label class="prolonged" for="prolonged"><input id="prolonged" type="checkbox" autocomplete="off"><span id="prolonged-label">Rester connecté (30 jours maximum)</span></label>' : ""}
</div>
<div id="second" hidden>
<label id="factor-label" for="code">Code de vérification</label><input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required disabled>
${recoveryEnabled ? '<button type="button" id="recovery-choice">Utiliser un code de secours</button>' : ""}
${passkeyEnabled ? '<button type="button" id="passkey-choice" hidden>Utiliser une clé d’accès</button>' : ""}
${passkeyEnabled ? '<button type="button" id="password-only-choice" hidden>Continuer sans second facteur</button>' : ""}
${enrollmentEnabled ? '<button type="button" id="enrollment-choice" hidden>Activer un authentificateur</button><div id="enrollment-setup" hidden><p>Copiez cette adresse dans votre application d’authentification.</p><code id="enrollment-uri"></code></div>' : ""}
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

export const productionWebRecoveryLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", true, true),
  "Connexion sécurisée à votre espace ArrPilot.",
  true,
  true,
);
export const productionOAuthRecoveryLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", "production-oauth", true),
  "Connexion sécurisée pour autoriser un client MCP.",
  true,
  true,
);

export const productionExtendedWebLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", true, true, true),
  "Connexion sécurisée à votre espace ArrPilot.",
  true,
  true,
  true,
);
export const productionExtendedOAuthLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", "production-oauth", true, true),
  "Connexion sécurisée pour autoriser un client MCP.",
  true,
  true,
  true,
);

export const productionPasskeyWebLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", true, true, true, true),
  "Connexion sécurisée à votre espace ArrPilot.",
  true,
  true,
  true,
  true,
);
export const productionPasskeyOAuthLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", "production-oauth", true, true, true),
  "Connexion sécurisée pour autoriser un client MCP.",
  true,
  true,
  true,
  true,
);

export const productionEnrollmentWebLoginPage = loginPage(
  loginScript("/api/v1/demo/login/", true, true, true, true, true),
  "Connexion sécurisée à votre espace ArrPilot.",
  true,
  true,
  true,
  true,
  true,
);
export const productionEnrollmentOAuthLoginPage = loginPage(
  loginScript(
    "/api/v1/demo/login/",
    "production-oauth",
    true,
    true,
    true,
    true,
  ),
  "Connexion sécurisée pour autoriser un client MCP.",
  true,
  true,
  true,
  true,
  true,
);
