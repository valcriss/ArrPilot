import { createHash } from "node:crypto";

const style = `
:root { color-scheme: light dark; font:16px system-ui,sans-serif; }
body { margin:0;min-height:100dvh;display:grid;place-items:center; }
main { width:min(30rem,calc(100% - 3rem)); }
label,input { display:block; } input { font:inherit;margin:.25rem 0 1rem;width:100%;padding:.5rem;box-sizing:border-box; }
button,a { font:inherit;padding:.5rem .75rem; } [hidden] {display:none!important;}
`;
const script = `
const el=id=>document.getElementById(id);
const fr=navigator.language.toLowerCase().startsWith("fr");
const text=fr?{
 title:"Réinitialiser le mot de passe",intro:"Utilise le lien fourni par ton administrateur et le code de ton authentificateur actuel, si tu en as configuré un.",
 password:"Nouveau mot de passe (12 à 128 caractères)",repeat:"Confirmer le mot de passe",code:"Code de ton authentificateur (laisser vide uniquement sans second facteur)",
 confirm:"Réinitialiser",cancel:"Annuler",login:"Se connecter",
 mismatch:"Les mots de passe doivent correspondre et comporter 12 à 128 caractères.",
 failed:"Lien ou preuve indisponible. Rouvre ton lien ou demande un nouveau lien à l’administrateur.",
 success:"Mot de passe réinitialisé. Tes anciennes sessions et autorisations MCP sont révoquées. Connecte-toi avec ton nouveau mot de passe et un nouveau code.",
 successWithoutFactor:"Mot de passe réinitialisé. Tes anciennes sessions et autorisations MCP sont révoquées. Connecte-toi avec ton nouveau mot de passe et inscris un authentificateur si nécessaire.",
 cancelled:"Réinitialisation annulée.",
}:{
 title:"Reset password",intro:"Use the link provided by your administrator and the code from your existing authenticator, if you have configured one.",
 password:"New password (12–128 characters)",repeat:"Confirm password",code:"Code from your authenticator (leave blank only if no second factor)",
 confirm:"Reset password",cancel:"Cancel",login:"Sign in",
 mismatch:"Passwords must match and contain 12–128 characters.",
 failed:"The link or proof is unavailable. Reopen your link or ask the administrator for another.",
 success:"Password reset. Your old sessions and MCP grants have been revoked. Sign in with your new password and a fresh code.",
 successWithoutFactor:"Password reset. Your old sessions and MCP grants have been revoked. Sign in with your new password and enroll an authenticator if required.",
 cancelled:"Password reset cancelled.",
};
document.documentElement.lang=fr?"fr":"en";document.title=text.title;
for(const id of ["title","intro","password","repeat","code","confirm","cancel","login"])el(id+"-label").textContent=text[id];
const form=el("reset"),status=el("status"),password=el("password"),repeat=el("repeat"),code=el("code");
let token=window.location.hash.slice(1),busy=false;
window.history.replaceState(null,"","/password-reset");
function clear(){token="";password.value=repeat.value=code.value="";}
function stop(message, login=true){clear();form.hidden=true;status.textContent=message;el("login-label").hidden=!login;}
if(token.length!==48||!/^apr1_[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(token))stop(text.failed);
else{form.hidden=false;password.focus();}
form.addEventListener("submit",async event=>{
 event.preventDefault();if(busy||!token)return;
 if(password.value!==repeat.value||Array.from(password.value).length<12||Array.from(password.value).length>128){status.textContent=text.mismatch;return;}
 busy=true;el("confirm-label").disabled=true;el("cancel-label").disabled=true;
 try{
  const suppliedFactor=code.value!=="";
  const request=fetch("/api/v1/password-reset",{method:"POST",credentials:"same-origin",cache:"no-store",
   headers:{"Content-Type":"application/json"},body:JSON.stringify({token,password:password.value,code:code.value})});
  clear();
  const response=await request;
  stop(response.status===204?(suppliedFactor?text.success:text.successWithoutFactor):text.failed);
 }catch{stop(text.failed);}
});
el("cancel-label").addEventListener("click",()=>{if(!busy)stop(text.cancelled);});
window.addEventListener("pagehide",clear);
`;
const hash = (value: string) =>
  createHash("sha256").update(value).digest("base64");
export const webPasswordResetPage = Object.freeze({
  policy:
    "default-src 'none'; script-src 'sha256-" +
    hash(script) +
    "'; style-src 'sha256-" +
    hash(style) +
    "'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  html: `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="referrer" content="no-referrer"><title>Réinitialiser le mot de passe · ArrPilot</title><style>${style}</style></head>
<body><main><h1 id="title-label">Réinitialiser le mot de passe</h1><p id="intro-label"></p>
<form id="reset" hidden><label id="password-label" for="password"></label><input id="password" type="password" autocomplete="new-password" minlength="12" maxlength="256" required>
<label id="repeat-label" for="repeat"></label><input id="repeat" type="password" autocomplete="new-password" minlength="12" maxlength="256" required>
<label id="code-label" for="code"></label><input id="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6">
<button id="confirm-label" type="submit"></button><button id="cancel-label" type="button"></button></form>
<p id="status" role="status"></p><a id="login-label" href="/login" hidden></a></main><script>${script}</script></body></html>`,
});
