// Écran de démarrage : jamais de page blanche. Script classique, chargé avant app.js et indépendant de lui.
// Tant que #chargement est dans la page, l'application n'a pas fini de s'ouvrir.
(function () {
  // Police : chargée sans bloquer l'affichage (un <link> dans la page peut laisser l'écran blanc si le réseau traîne)
  var police = document.createElement("link");
  police.rel = "stylesheet";
  police.href = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Noto+Sans+Arabic:wght@400;600&display=swap";
  document.head.appendChild(police);

  var detail = "";
  function ecran() { return document.getElementById("chargement"); }
  function montrer() {
    var e = ecran();
    if (!e) return;
    e.querySelector(".charge-attente").hidden = true;
    e.querySelector(".charge-aide").hidden = false;
    e.querySelector(".charge-detail").textContent = detail ? "Détail : " + detail : "";
  }
  function noter(m) { if (ecran()) { detail = String(m || "erreur inconnue").slice(0, 200); montrer(); } }
  addEventListener("error", function (e) {
    if (e.target && e.target.tagName === "SCRIPT") noter("fichier non chargé (" + String(e.target.src).split("/").pop() + ")");
    else if (e.message) noter(e.message);
  }, true);
  addEventListener("unhandledrejection", function (e) { noter((e.reason && e.reason.message) || e.reason); });
  setTimeout(montrer, 12000);

  document.addEventListener("click", function (e) {
    var id = e.target && e.target.id;
    if (id === "charge-reessayer") location.reload();
    if (id === "charge-reparer") {
      // Retire seulement les fichiers de l'application gardés sur le téléphone ; les opérations en attente (IndexedDB) restent
      e.target.disabled = true;
      var fin = function () { location.replace(location.pathname + "?r=" + Date.now()); };
      setTimeout(fin, 4000);
      Promise.all([
        window.caches ? caches.keys().then(function (l) { return Promise.all(l.map(function (k) { return caches.delete(k); })); }) : null,
        navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(function (l) { return Promise.all(l.map(function (r) { return r.unregister(); })); }) : null
      ]).then(fin, fin);
    }
  });
})();
