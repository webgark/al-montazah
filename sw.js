// Service worker : garde l'application sur le téléphone pour qu'elle s'ouvre sans internet.
// Les données (Supabase) ne passent pas par ici : elles sont gardées par l'application (IndexedDB).
const CACHE = "mz-app-v3";
const COQUILLE = ["./", "index.html", "css/style.css", "js/heure.js", "js/secours.js", "js/app.js", "js/config.js", "js/vendor/supabase-2.120.0.mjs"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(COQUILLE);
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
      // Bibliothèques : le numéro de version est dans le nom, la copie locale est toujours la bonne
      if (url.pathname.includes("/js/vendor/")) { const v = await cache.match(req); if (v) return v; }
      try {
        const r = await avecDelai(fetch(req), 6000);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);   // serveur en panne : plutôt la copie locale
        cache.put(req.mode === "navigate" ? "index.html" : url.origin + url.pathname, r.clone());
        return r;
      } catch {
        const local = req.mode === "navigate" ? await cache.match("index.html") : await cache.match(req, { ignoreSearch: true });
        return local || Response.error();
      }
    })());
    return;
  }

  // Polices : copie locale d'abord, mise à jour en arrière-plan
  if (["fonts.googleapis.com", "fonts.gstatic.com"].includes(url.hostname)) {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const local = await cache.match(req);
      const reseau = fetch(req).then((r) => { if (r.ok || r.type === "opaque") cache.put(req, r.clone()); return r; }).catch(() => null);
      return local || (await reseau) || Response.error();
    })());
  }
});

// Rappels « À faire » (iPhone) : affichés même quand l'application est fermée
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* message vide */ }
  e.waitUntil(self.registration.showNotification(d.titre || "À faire", {
    body: d.corps || "", icon: "android-app/icons/icon-192.png", tag: d.tache || "taches", data: { projet: d.projet },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil((async () => {
    const projet = e.notification.data?.projet;
    const [fenetre] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (fenetre) { fenetre.postMessage({ ouvrirTaches: true, projet }); return fenetre.focus(); }
    return self.clients.openWindow(`./?taches=${Number(projet) || ""}`);
  })());
});
