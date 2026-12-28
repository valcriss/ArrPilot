import { createHash } from "node:crypto";
import type { RequestListener } from "node:http";
import { localSetupStyles } from "./local-bootstrap-page.js";

const css =
  localSetupStyles +
  "\n#setup-key{overflow-wrap:anywhere;user-select:all}[hidden]{display:none!important}";
const copy = {
  fr: {
    badge: "Installation locale",
    title: "Activer la double authentification",
    intro:
      "Saisis le code affiché dans le terminal ArrPilot, puis confirme ton identité.",
    admission: "Code du terminal",
    next: "Continuer",
    email: "Adresse e-mail de l’administrateur",
    password: "Mot de passe",
    prepare: "Préparer mon application",
    key: "Clé à saisir dans ton application d’authentification",
    code: "Code à six chiffres",
    confirm: "Activer la double authentification",
    offline:
      "L’inscription a été interrompue. Relance la commande dans le terminal.",
    invalid: "Ce code n’a pas été accepté. Vérifie-le et réessaie.",
    limited: "Trop de tentatives. Attends un moment, puis réessaie.",
    done: "Double authentification activée. Tu peux fermer cet écran.",
    noscript: "Active JavaScript pour terminer l’inscription locale.",
  },
  en: {
    badge: "Local setup",
    title: "Enable two-factor authentication",
    intro:
      "Enter the code printed in the ArrPilot terminal, then verify your identity.",
    admission: "Terminal code",
    next: "Continue",
    email: "Administrator email address",
    password: "Password",
    prepare: "Set up my authenticator",
    key: "Setup key for your authenticator app",
    code: "Six-digit code",
    confirm: "Enable two-factor authentication",
    offline: "Enrollment was interrupted. Restart the command in the terminal.",
    invalid: "That code was not accepted. Check it and try again.",
    limited: "Too many attempts. Wait a moment, then try again.",
    done: "Two-factor authentication enabled. You can close this screen.",
    noscript: "Enable JavaScript to complete local enrollment.",
  },
} as const;

const hash = (source: string) =>
  "'sha256-" + createHash("sha256").update(source).digest("base64") + "'";

export function createLocalEnrollmentPage(
  paths: Readonly<{ admit: string; begin: string; confirm: string }>,
): RequestListener {
  const script = `
const el=id=>document.getElementById(id);
const admission=el("admission"), identity=el("identity"), confirmation=el("confirmation");
const token=el("terminal-code"), email=el("email"), password=el("password"), code=el("totp-code");
const key=el("setup-key"), status=el("status"), text=status.dataset;
let continuation="", ended=false;
function clear(){continuation="";token.value="";email.value="";password.value="";code.value="";key.textContent=""}
function stop(message, focus=true){
  ended=true;clear();
  for(const form of [admission,identity,confirmation]) form.hidden=true;
  status.textContent=message;
  if(focus)status.focus();
}
window.addEventListener("pagehide",()=>stop(text.offline,false));
function post(path,data){
  return fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(data),credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"});
}
function listen(form, execute){
  const button=form.querySelector("button");
  button.disabled=false;
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(ended||button.disabled||form.hidden)return;
    button.disabled=true;status.textContent="";
    try{await execute()}catch{if(!ended)stop(text.offline)}
    finally{button.disabled=ended||form.hidden}
  });
}
listen(admission,async()=>{
  const result=post(${JSON.stringify(paths.admit)},{code:token.value.trim()});token.value="";
  const response=await result;
  if(ended)return;
  if(response.status!==200){status.textContent=response.status===429?text.limited:text.invalid;token.focus();return}
  const data=await response.json();
  if(ended)return;
  if(typeof data.continuation!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(data.continuation))return stop(text.offline);
  continuation=data.continuation;admission.hidden=true;identity.hidden=false;email.focus();
});
listen(identity,async()=>{
  const result=post(${JSON.stringify(paths.begin)},{continuation,email:email.value,password:password.value});
  email.value="";password.value="";
  const response=await result;
  if(ended)return;
  if(response.status===429){status.textContent=text.limited;email.focus();return}
  if(response.status!==200)return stop(text.offline);
  const data=await response.json();
  if(ended)return;
  const uri=new URL(data.setupUri), seed=uri.searchParams.get("secret");
  if(uri.protocol!=="otpauth:"||uri.hostname!=="totp"||!seed||!/^[A-Z2-7]{32}$/.test(seed))return stop(text.offline);
  key.textContent=seed;identity.hidden=true;confirmation.hidden=false;code.focus();
});
listen(confirmation,async()=>{
  const result=post(${JSON.stringify(paths.confirm)},{continuation,code:code.value.trim()});code.value="";
  const response=await result;
  if(ended)return;
  if(response.status===204)return stop(text.done);
  if(response.status!==403&&response.status!==429)return stop(text.offline);
  status.textContent=response.status===429?text.limited:text.invalid;code.focus();
});
`;
  const csp = [
    "default-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'none'",
    "connect-src 'self'",
    "style-src " + hash(css),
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
<style>${css}</style></head>
<body><header>ArrPilot</header><main><article><small>${t.badge}</small><h1>${t.title}</h1><p>${t.intro}</p>
<noscript><p>${t.noscript}</p></noscript>
<form id="admission" method="post" autocomplete="off">
<label>${t.admission}<input id="terminal-code" type="password" maxlength="43" autocomplete="off" spellcheck="false" required></label>
<footer><button disabled type="submit">${t.next}</button></footer></form>
<form id="identity" method="post" autocomplete="off" hidden>
<label>${t.email}<input id="email" type="text" inputmode="email" maxlength="1024" autocomplete="off" spellcheck="false" required></label>
<label>${t.password}<input id="password" type="password" maxlength="256" autocomplete="off" required></label>
<footer><button disabled type="submit">${t.prepare}</button></footer></form>
<form id="confirmation" method="post" autocomplete="off" hidden>
<div><label id="key-label">${t.key}</label><output id="setup-key" aria-labelledby="key-label"></output></div>
<label>${t.code}<input id="totp-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required></label>
<footer><button disabled type="submit">${t.confirm}</button></footer></form>
<p id="status" role="status" tabindex="-1" data-offline="${t.offline}" data-invalid="${t.invalid}" data-limited="${t.limited}" data-done="${t.done}"></p>
</article></main><script>${script}</script></body></html>`);
  };
}
