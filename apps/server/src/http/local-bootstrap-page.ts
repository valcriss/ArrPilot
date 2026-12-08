import { createHash } from "node:crypto";
import type { RequestListener } from "node:http";
import type { localBootstrapPath } from "./local-bootstrap-endpoint.js";

export const localSetupStyles = `
:root{color-scheme:light dark;--surface:#fff;--bg:#f4f6fa;--ink:#172033;--muted:#4e5e75;--line:#dce3ed;--blue:#184ec6;--tint:#eaf1ff;--on-blue:#fff}
@media(prefers-color-scheme:dark){:root{--surface:#19253a;--bg:#111a2b;--ink:#f4f7ff;--muted:#a9b8ce;--line:#34445e;--blue:#9fc4ff;--tint:#243a60;--on-blue:#101a2d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
header{background:#101a2d;color:white;padding:14px clamp(16px,4vw,48px);font-weight:700}
main{padding:clamp(16px,4vw,48px)}
article{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:clamp(16px,3vw,32px)}
h1{font-size:clamp(1.5rem,4vw,2rem);line-height:1.2;margin:.4rem 0}
p{margin:.5rem 0 1rem;color:var(--muted)}
small{display:inline-block;background:var(--tint);color:var(--blue);font-weight:650;border-radius:20px;padding:4px 10px}
form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:24px}
label,input{display:block;width:100%}
label{font-weight:650}
input{margin-top:5px;border:1px solid var(--muted);background:var(--surface);color:var(--ink);border-radius:8px;min-height:44px;padding:8px 12px;font:inherit}
input:focus-visible,button:focus-visible{outline:2px solid var(--blue);outline-offset:3px}
footer{grid-column:1/-1}
button{color:var(--on-blue);background:var(--blue);border:0;border-radius:8px;min-height:44px;padding:8px 16px;font:inherit;font-weight:650;cursor:pointer}
button:disabled{opacity:.6;cursor:default}
small,[role=status]{overflow-wrap:anywhere}
#status{margin:12px 0 0;font-weight:650;color:var(--ink)}
form[hidden]{display:none}
@media(max-width:640px){form{grid-template-columns:minmax(0,1fr)}button{width:100%}}
`;

const copy = {
  fr: {
    badge: "Installation locale",
    title: "Créer le premier administrateur",
    intro: "Saisis le jeton à usage unique fourni par la commande locale.",
    email: "Adresse e-mail",
    token: "Jeton d’installation",
    password: "Mot de passe",
    confirm: "Confirmer le mot de passe",
    hint: "Entre 12 et 128 caractères.",
    submit: "Créer le compte",
    noscript: "Active JavaScript pour terminer l’installation locale.",
    mismatch: "Les mots de passe ne correspondent pas.",
    rejected: "Vérifie le jeton, l’adresse e-mail et le mot de passe.",
    limited: "Trop de tentatives. Attends un moment avant de réessayer.",
    offline: "La session n’est plus disponible. Vérifie le terminal.",
    done: "Compte créé. La session d’installation est fermée.",
  },
  en: {
    badge: "Local setup",
    title: "Create the first administrator",
    intro: "Enter the one-time token provided by the local command.",
    email: "Email address",
    token: "Setup token",
    password: "Password",
    confirm: "Confirm password",
    hint: "Between 12 and 128 characters.",
    submit: "Create account",
    noscript: "Enable JavaScript to complete local setup.",
    mismatch: "The passwords do not match.",
    rejected: "Check the token, email address, and password.",
    limited: "Too many attempts. Wait a moment before trying again.",
    offline: "This setup session is unavailable. Check the terminal.",
    done: "Account created. The setup session has closed.",
  },
} as const;

const hash = (source: string) =>
  "'sha256-" + createHash("sha256").update(source).digest("base64") + "'";

export function createLocalBootstrapPage(
  path: typeof localBootstrapPath,
): RequestListener {
  const script = `
const form=document.querySelector("form"), button=document.querySelector("button");
const status=document.querySelector("#status");
const email=document.querySelector("#email"), token=document.querySelector("#token");
const password=document.querySelector("#password"), confirm=document.querySelector("#confirm");
function clearSecrets(){token.value="";password.value="";confirm.value=""}
window.addEventListener("pagehide",clearSecrets);
button.disabled=false;
form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(button.disabled)return;
  if(password.value!==confirm.value){
    status.textContent=form.dataset.mismatch;
    confirm.focus();
    return;
  }
  button.disabled=true;
  status.textContent="";
  try{
    const reply=await fetch(${JSON.stringify(path)},{
      method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({email:email.value,password:password.value,token:token.value.trim()}),
      cache:"no-store",credentials:"omit",redirect:"error",referrerPolicy:"no-referrer"
    });
    if(reply.status===204){
      clearSecrets();
      email.value="";
      form.hidden=true;
      status.textContent=form.dataset.done;
      status.focus();
      return;
    }
    status.textContent=reply.status===400?form.dataset.rejected:
      reply.status===429?form.dataset.limited:form.dataset.offline;
  }catch{status.textContent=form.dataset.offline}
  finally{clearSecrets();button.disabled=form.hidden}
});
`;
  const csp = [
    "default-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
    "connect-src 'self'",
    "style-src " + hash(localSetupStyles),
    "script-src " + hash(script),
  ].join("; ");
  return (req, res) => {
    if (req.url !== "/") {
      res.writeHead(404).end();
      return;
    }
    const lang = /^fr(?:[-,;]|$)/i.test(req.headers["accept-language"] ?? "fr")
      ? "fr"
      : "en";
    const t = copy[lang];
    // All interpolated values here are compiled constants, never request data.
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Language": lang,
      "Content-Security-Policy": csp,
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Cross-Origin-Resource-Policy": "same-origin",
    }).end(`<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${t.title} · ArrPilot</title>
<style>${localSetupStyles}</style></head>
<body><header>ArrPilot</header><main><article><small>${t.badge}</small><h1>${t.title}</h1><p>${t.intro}</p>
<noscript><p>${t.noscript}</p></noscript>
<form method="post" autocomplete="off" data-mismatch="${t.mismatch}" data-rejected="${t.rejected}" data-limited="${t.limited}" data-offline="${t.offline}" data-done="${t.done}">
<label>${t.email}<input id="email" type="text" inputmode="email" maxlength="1024" autocomplete="off" required></label>
<label>${t.token}<input id="token" type="password" maxlength="64" autocomplete="off" spellcheck="false" required></label>
<div><label>${t.password}<input id="password" type="password" minlength="12" maxlength="256" autocomplete="new-password" aria-describedby="hint" required></label><span id="hint">${t.hint}</span></div>
<label>${t.confirm}<input id="confirm" type="password" minlength="12" maxlength="256" autocomplete="new-password" required></label>
<footer><button disabled type="submit">${t.submit}</button></footer></form>
<p id="status" role="status" tabindex="-1"></p>
</article></main><script>${script}</script></body></html>`);
  };
}
