import { createHash } from "node:crypto";

const style = `
:root { color-scheme: light dark; font: 16px system-ui, sans-serif; }
body { margin: 0; min-height: 100dvh; display: grid; place-items: center; }
main { width: min(30rem, calc(100% - 3rem)); }
label, input { display: block; }
input { font: inherit; margin: .25rem 0 1rem; width: 100%; padding: .5rem; box-sizing: border-box; }
button, a { font: inherit; padding: .5rem .75rem; }
[hidden] { display: none !important; }
`;
const script = `
const el = (id) => document.getElementById(id);
const fr = navigator.language.toLowerCase().startsWith("fr");
const text = fr ? {
 title:"Invitation ArrPilot", intro:"Inscription réservée au destinataire d’une invitation valide.",
 loading:"Vérification de l’invitation…", failed:"Invitation indisponible ou expirée. Demande un nouveau lien à l’administrateur.",
 identity:"Compte invité :", role:"Rôle :", user:"Utilisateur", observer:"Observateur", administrator:"Administrateur",
 password:"Nouveau mot de passe (12 à 128 caractères)", repeat:"Confirmer le mot de passe", mismatch:"Les mots de passe doivent correspondre.",
 next:"Continuer", mfa:"Ajoute la clé à ton application d’authentification, puis saisis son code.",
 seed:"Clé de configuration privée", code:"Code de vérification", finish:"Créer mon compte", cancel:"Annuler",
 successWithoutMfa:"Compte créé. Connecte-toi avec ton mot de passe.",optionalMfa:"Créer ce compte sans second facteur pour le moment",success:"Compte créé. Connecte-toi avec ton mot de passe et un nouveau code de vérification.", login:"Se connecter",
 cancelled:"Inscription annulée. Tu peux reprendre avec le lien original, s’il est toujours valide.",
} : {
 title:"ArrPilot invitation", intro:"Only the intended recipient of a valid invitation can enroll.",
 loading:"Checking invitation…", failed:"Invitation unavailable or expired. Ask the administrator for a new link.",
 identity:"Invited account:", role:"Role:", user:"User", observer:"Observer", administrator:"Administrator",
 password:"New password (12–128 characters)", repeat:"Confirm password", mismatch:"The passwords must match.",
 next:"Continue", mfa:"Add the key to your authenticator app, then enter its verification code.",
 seed:"Private setup key", code:"Verification code", finish:"Create my account", cancel:"Cancel",
 successWithoutMfa:"Account created. Sign in with your password.",optionalMfa:"Create this account without a second factor for now",success:"Account created. Sign in with your password and a fresh verification code.", login:"Sign in",
 cancelled:"Enrollment cancelled. You can reopen the original link if it remains valid.",
};
document.documentElement.lang = fr ? "fr" : "en"; document.title = text.title;
for (const id of ["title","intro","identity","role","password","repeat","next","mfa","seed","code","finish","cancel","login"])
 el(id+"-label").textContent = text[id];
const status=el("status"), account=el("account"), factor=el("factor"), cancel=el("cancel-label");
el("optional-mfa-label").textContent=text.optionalMfa;
const email=el("recipient"), role=el("recipient-role"), password=el("password"), repeat=el("repeat"), seed=el("seed"), code=el("code");
let phase="admitting", busy=false, finished=false;
function clear() { password.value=""; repeat.value=""; seed.value=""; code.value=""; }
function stop(message, login=false) {
 finished=true; phase="closed"; clear(); account.hidden=factor.hidden=cancel.hidden=true;
 el("identity-box").hidden=true; status.textContent=message; el("login-label").hidden=!login;
}
async function post(operation, body) {
 const response=await fetch("/api/v1/invitation/"+operation, {method:"POST", credentials:"same-origin", cache:"no-store",
  headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)});
 if(response.status===204) return {};
 if(response.status!==200) throw Error("unavailable");
 return await response.json();
}
async function start() {
 status.textContent=text.loading;
 let token=window.location.hash.slice(1);
 window.history.replaceState(null,"","/invitation");
 if(token.length!==48||!/^ari1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(token))return stop(text.failed);
 try {
   const result=await post("begin",{token});
   token="";
   if(finished||typeof result.email!=="string"||!["user","observer","administrator"].includes(result.role))return stop(text.failed);
   email.textContent=result.email; role.textContent=text[result.role]; el("identity-box").hidden=false;
   el("mfa-optional").hidden=result.canSkipFactor!==true;
   phase="password"; account.hidden=cancel.hidden=false; status.textContent=""; password.focus();
 } catch { stop(text.failed); } finally { token=""; }
}
account.addEventListener("submit",async(event)=>{
 event.preventDefault(); if(busy||phase!=="password")return;
 if(password.value!==repeat.value){status.textContent=text.mismatch;return;}
 busy=true;el("next-label").disabled=true;
 try {
  const withoutMfa=!el("mfa-optional").hidden&&el("without-mfa").checked;
  const request=post("password",{password:password.value,...(withoutMfa?{withoutMfa:true}:{})});
  password.value=repeat.value="";
  const result=await request;
  if(finished)return;
  if(result.completed===true)return stop(text.successWithoutMfa,true);
  const uri=new URL(result.setupUri), value=uri.searchParams.get("secret");
  if(uri.protocol!=="otpauth:"||uri.hostname!=="totp"||!value||!/^[A-Z2-7]{32}$/.test(value))return stop(text.failed);
  seed.value=value; phase="confirm"; account.hidden=true;factor.hidden=false;status.textContent="";code.focus();
 } catch { stop(text.failed); } finally { busy=false; el("next-label").disabled=false; }
});
factor.addEventListener("submit",async(event)=>{
 event.preventDefault();if(busy||phase!=="confirm")return;
 busy=true;el("finish-label").disabled=true;
 try {
  const request=post("confirm",{code:code.value}); code.value=seed.value="";
  await request; if(!finished)stop(text.success,true);
 } catch { stop(text.failed,true); } finally { busy=false;el("finish-label").disabled=false; }
});
cancel.addEventListener("click",async()=>{
 if(finished)return;
 stop(text.cancelled);
 try { await post("cancel",{}); } catch { /* expiry revokes the private challenge */ }
});
window.addEventListener("pagehide",()=>{clear();});
void start();
`;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64");
export const webInvitationPage = Object.freeze({
  policy:
    "default-src 'none'; script-src 'sha256-" +
    hash(script) +
    "'; style-src 'sha256-" +
    hash(style) +
    "'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  html: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Invitation · ArrPilot</title><style>${style}</style></head>
<body><main><h1 id="title-label">Invitation ArrPilot</h1><p id="intro-label"></p>
<div id="identity-box" hidden><p><strong id="identity-label"></strong> <span id="recipient"></span></p><p><strong id="role-label"></strong> <span id="recipient-role"></span></p></div>
<form id="account" hidden><label id="password-label" for="password"></label><input id="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required>
<label id="repeat-label" for="repeat"></label><input id="repeat" type="password" autocomplete="new-password" minlength="12" maxlength="256" required><label id="mfa-optional" hidden><input type="checkbox" id="without-mfa"><span id="optional-mfa-label"></span></label><button id="next-label" type="submit"></button></form>
<form id="factor" hidden><p id="mfa-label"></p><label id="seed-label" for="seed"></label><input id="seed" readonly autocomplete="off" spellcheck="false">
<label id="code-label" for="code"></label><input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required><button id="finish-label" type="submit"></button></form>
<button id="cancel-label" type="button" hidden></button><p id="status" role="status"></p><a id="login-label" href="/login" hidden></a></main><script>${script}</script></body></html>`,
});
