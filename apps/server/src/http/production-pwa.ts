import { Buffer } from "node:buffer";
import { icon192, icon512 } from "./production-pwa-icons.js";

/** Only static application identity and a network-only worker. No account,
 * cookies, request body, runtime cache, credentials, or API response is stored. */
export const productionPwaHead =
  '<link rel="manifest" href="/pwa/manifest.webmanifest"><link rel="apple-touch-icon" href="/pwa/icon-192.png"><meta name="theme-color" content="#184ec6">';
export const productionPwaRegistration = `
if (globalThis.isSecureContext && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("/pwa-worker.js", {scope:"/",updateViaCache:"none"}).catch(() => undefined);
}
`;

const offline = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="robots" content="noindex"><title>ArrPilot · Hors connexion</title></head><body><main><h1>ArrPilot est hors connexion</h1><p>Aucune donnée personnelle n’est disponible hors ligne. Rétablissez la connexion et réessayez.</p><p lang="en">ArrPilot is offline. No private data is available offline. Reconnect and try again.</p><p><a href="/">Réessayer / Try again</a></p></main></body></html>`;

// Network-only for the two safe navigation URLs, and only on a real network
// failure. Never intercept POST, OAuth, MCP, API, health, SSE or any subpath.
// Never cache even a successful authenticated HTTP navigation.
const worker = `"use strict";
const OFFLINE = ${JSON.stringify(offline)};
self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", event => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.search || url.hash ||
      (url.pathname !== "/" && url.pathname !== "/login")) return;
  event.respondWith(fetch(request, {cache:"no-store"}).catch(() => new Response(OFFLINE,{
    status:503,
    headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}
  })));
});
`;
const manifest = JSON.stringify({
  id: "/",
  name: "ArrPilot",
  short_name: "ArrPilot",
  description: "Sonarr · Radarr",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#d9e7ff",
  theme_color: "#184ec6",
  icons: [
    {
      src: "/pwa/icon-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "any maskable",
    },
    {
      src: "/pwa/icon-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "any maskable",
    },
  ],
});
const assets = new Map([
  [
    "/pwa/manifest.webmanifest",
    {
      body: Buffer.from(manifest),
      contentType: "application/manifest+json; charset=utf-8",
    },
  ],
  [
    "/pwa/icon-192.png",
    { body: Buffer.from(icon192, "base64"), contentType: "image/png" },
  ],
  [
    "/pwa/icon-512.png",
    { body: Buffer.from(icon512, "base64"), contentType: "image/png" },
  ],
  [
    "/pwa/register.js",
    {
      body: Buffer.from(productionPwaRegistration),
      contentType: "text/javascript; charset=utf-8",
    },
  ],
  [
    "/pwa-worker.js",
    {
      body: Buffer.from(worker),
      contentType: "text/javascript; charset=utf-8",
      worker: true,
    },
  ],
]);
export function productionPwaAsset(path: string | undefined) {
  return path === undefined ? undefined : assets.get(path);
}
