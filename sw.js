// Service worker : garde l'application sur le téléphone pour qu'elle s'ouvre sans internet.
// Les données (Supabase) ne passent pas par ici : elles sont gardées par l'application (IndexedDB).
const CACHE = "mz-app-v2";
const COQUILLE = ["./", "index.html", "css/style.css", "js/app.js", "js/config.js"];
const SUPABASE_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm";

// Met en cache un module jsdelivr et ses imports (/npm/...)
async function cacherModule(cache, url, vus = new Set(), profondeur = 0) {
  if (vus.has(url) || profondeur > 4) return;
  vus.add(url);
  const r = await fetch(url);
  if (!r.ok) return;
  await cache.put(url, r.clone());
  const txt = await r.text();
  const imports = [...txt.matchAll(/["'](\/npm\/[^"']+)["']/g)].map((m) => new URL(m[1], url).href);
  await Promise.all(imports.map((u) => cacherModule(cache, u, vus, profondeur + 1).catch(() => {})));
}

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(COQUILLE);
    await cacherModule(cache, SUPABASE_JS).catch(() => {});
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const avecDelai = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("délai")), ms))]);

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.hostname.endsWith("supabase.co")) return;              // données : jamais en cache ici
  if (url.pathname.endsWith("/version.json")) return;             // vérification de mise à jour : toujours le réseau

  // Fichiers du site : réseau d'abord (toujours la dernière version), sinon copie locale
  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const r = await avecDelai(fetch(req), 6000);
        if (r.ok) cache.put(req.mode === "navigate" ? "index.html" : url.origin + url.pathname, r.clone());
        return r;
      } catch {
        const local = req.mode === "navigate" ? await cache.match("index.html") : await cache.match(req, { ignoreSearch: true });
        return local || Response.error();
      }
    })());
    return;
  }

  // Bibliothèques et polices : copie locale d'abord, mise à jour en arrière-plan
  if (["cdn.jsdelivr.net", "fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const local = await cache.match(req);
      const reseau = fetch(req).then((r) => { if (r.ok || r.type === "opaque") cache.put(req, r.clone()); return r; }).catch(() => null);
      return local || (await reseau) || Response.error();
    })());
  }
});
